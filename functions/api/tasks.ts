import { HttpError, jsonResponse, unknownErrorToResponse } from './utils/http';
import { getDailyCompletedTaskCount, getMembershipStatusFromUser } from './utils/membership';
import { issueTaskHashrateReward } from './utils/rewards';
import { getTaskApprovalRecord } from './utils/task-approval';
import { getTaskBudgetState, getTaskLifecycleStatus, isTaskDirectlyClaimableNow, isTaskVisibleToUsers } from './utils/task-commercial';
import { getTaskPayoutRecord } from './utils/task-payout';
import { requireTelegramUser } from './utils/telegram';
import { findUserByExternalId } from './utils/user';

export async function onRequestGet(context: any) {
  const { env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);
    const userInfo = await findUserByExternalId(env.DB, user_id, 'is_pro');
    const membership = getMembershipStatusFromUser(userInfo);
    const dailyCompletedTaskCount = await getDailyCompletedTaskCount(env.DB, user_id);
    const remainingTaskSlots = Math.max(0, membership.capabilities.dailyTaskLimit - dailyCompletedTaskCount);

    const tasksResult = await env.DB.prepare(`
      SELECT
             t.*,
             ut.completed_at,
             (
               SELECT COUNT(*)
               FROM user_tasks ut_all
               WHERE ut_all.task_id = t.id
             ) as completion_count,
             CASE WHEN ut.user_id IS NOT NULL THEN 1 ELSE 0 END as is_completed
      FROM tasks t
      LEFT JOIN user_tasks ut ON t.id = ut.task_id AND ut.user_id = ?
      ORDER BY t.id ASC
    `).bind(user_id).all();

    const approvedTasks = await Promise.all((tasksResult.results || []).map(async (task: any) => {
      const approval = await getTaskApprovalRecord(env.DB, task.id);
      const payout = approval.status === 'approved'
        ? await getTaskPayoutRecord(env.DB, task.id)
        : null;
      const budgetState = getTaskBudgetState(task);

      return {
        task,
        approval,
        payout,
        budgetState,
      };
    }));

    let availableIncompleteSlots = remainingTaskSlots;
    const tasks = approvedTasks
      .filter(({ task, approval, payout, budgetState }) =>
        approval.status === 'approved'
        && (payout?.status || 'live') === 'live'
        && isTaskVisibleToUsers(task.status)
        && isTaskDirectlyClaimableNow(task)
        && !budgetState.is_budget_depleted
      )
      .map(({ task }: any) => {
      const isCompleted = !!task.is_completed;
      const isMembershipLocked = !isCompleted && availableIncompleteSlots <= 0;
      if (!isCompleted && availableIncompleteSlots > 0) {
        availableIncompleteSlots -= 1;
      }

      return {
        ...task,
        is_membership_locked: isMembershipLocked,
      };
    });

    return jsonResponse({
      tasks,
      membership,
      daily_task_limit: membership.capabilities.dailyTaskLimit,
      daily_completed_tasks: dailyCompletedTaskCount,
      daily_remaining_tasks: remainingTaskSlots,
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}

export async function onRequestPost(context: any) {
  const { request, env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);
    const userInfo = await findUserByExternalId(env.DB, user_id, 'is_pro');
    const membership = getMembershipStatusFromUser(userInfo);

    const body: any = await request.json();
    const { task_id } = body;

    if (!task_id) {
      throw new HttpError(400, '缺少 task_id');
    }

    const dailyCompletedTaskCount = await getDailyCompletedTaskCount(env.DB, user_id);
    if (dailyCompletedTaskCount >= membership.capabilities.dailyTaskLimit) {
      throw new HttpError(403, `今日任务额度已用完，当前 ${membership.displayName} 每日可完成 ${membership.capabilities.dailyTaskLimit} 个任务`);
    }

    const existingTask = await env.DB.prepare(`
      SELECT * FROM user_tasks WHERE user_id = ? AND task_id = ?
    `).bind(user_id, task_id).all();

    if (existingTask.results && existingTask.results.length > 0) {
      throw new HttpError(400, '此任务已完成', { already_completed: true });
    }

    const task = await env.DB.prepare(`
      SELECT
        t.*,
        (
          SELECT COUNT(*)
          FROM user_tasks ut_all
          WHERE ut_all.task_id = t.id
        ) as completion_count
      FROM tasks t
      WHERE id = ?
    `).bind(task_id).all();

    if (!task.results || task.results.length === 0) {
      throw new HttpError(404, '任务不存在');
    }

    const taskData = task.results[0];
    const approval = await getTaskApprovalRecord(env.DB, task_id);

    if (approval.status !== 'approved') {
      throw new HttpError(403, '该任务尚未通过审核，暂不可领取');
    }

    const taskStatus = getTaskLifecycleStatus(taskData.status);
    if (taskStatus !== 'active') {
      throw new HttpError(403, '该任务当前未处于开放状态');
    }

    if (!isTaskDirectlyClaimableNow(taskData)) {
      throw new HttpError(403, '该任务缺少可验证凭据，领奖功能已暂时关闭');
    }

    const budgetState = getTaskBudgetState(taskData);
    if (budgetState.is_budget_depleted) {
      throw new HttpError(403, '该任务预算已耗尽，奖励暂不可领取');
    }

    const payout = await getTaskPayoutRecord(env.DB, task_id);
    if (payout.status !== 'live') {
      throw new HttpError(403, '该任务奖励已暂停发放');
    }

    const insertResult = await env.DB.prepare(`
      INSERT OR IGNORE INTO user_tasks (user_id, task_id, completed_at) VALUES (?, ?, datetime('now'))
    `).bind(user_id, task_id).run();

    if (Number(insertResult?.meta?.changes || 0) === 0) {
      throw new HttpError(400, '此任务已完成', { already_completed: true });
    }

    await issueTaskHashrateReward(env.DB, user_id, taskData.reward_hashrate);

    return jsonResponse({
      success: true,
      reward_hashrate: taskData.reward_hashrate,
      daily_remaining_tasks: Math.max(0, membership.capabilities.dailyTaskLimit - dailyCompletedTaskCount - 1),
      message: `🎉 任务完成！获得 +${taskData.reward_hashrate} 算力奖励`
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}
