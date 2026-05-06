import { HttpError, noStoreJsonResponse, unknownErrorToResponse } from '../utils/http';
import { authorizeAdminRequest } from '../utils/admin';
import { recordAdminOperatorHistory } from '../utils/admin-operator-history';
import { getTaskApprovalRecord } from '../utils/task-approval';
import {
  getTaskPayoutPolicySyncRunHistory,
  getTaskPayoutRecord,
  getLastTaskPayoutPolicySyncSummary,
  getTaskPayoutPolicySyncHistory,
  isBudgetGuardPayoutRecord,
  recordTaskPayout,
  recordTaskPayoutPolicySyncFailure,
  runTaskBudgetGuardPolicySync,
  syncTaskBudgetGuardPolicy,
  type TaskPayoutStatus,
} from '../utils/task-payout';
import {
  getEstimatedBudgetRemaining,
  getEstimatedBudgetSpend,
  getTaskBudgetState,
  getTaskCostModel,
  getTaskLifecycleStatus,
  getTaskVerificationType,
} from '../utils/task-commercial';

function normalizeOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim();
  return normalized ? normalized : null;
}

function isTaskPayoutStatus(value: unknown): value is TaskPayoutStatus {
  return value === 'live' || value === 'paused';
}

function isBudgetGuardAction(value: unknown): value is 'sync_budget_guard' {
  return value === 'sync_budget_guard';
}

function isRunFullPolicyAction(value: unknown): value is 'run_full_policy_sync' {
  return value === 'run_full_policy_sync';
}

function normalizeTaskIdList(value: unknown): number[] {
  if (Array.isArray(value)) {
    const ids = value
      .map((v) => (typeof v === 'string' || typeof v === 'number') ? Number(v) : NaN)
      .filter((n) => Number.isFinite(n) && n > 0)
      .map((n) => Math.floor(n));
    return Array.from(new Set(ids));
  }
  if (typeof value === 'string') {
    const ids = value
      .split(',')
      .map((part) => part.trim())
      .filter((part) => /^\d+$/.test(part))
      .map((part) => Number(part));
    return Array.from(new Set(ids));
  }
  return [];
}

type BulkReasonGroupKind = 'success' | 'skipped' | 'missing';

type BulkReasonGroup = {
  code: string;
  label: string;
  kind: BulkReasonGroupKind;
  tasks: Array<{ id: number; title: string }>;
};

function getBulkReasonLabel(code: string): string {
  switch (code) {
    case 'synced_budget_guard_pause':
      return '已触发预算守卫停发';
    case 'synced_budget_guard_resume':
      return '已自动恢复发放';
    case 'skipped_budget_not_depleted':
      return '预算未耗尽，跳过同步';
    case 'skipped_resume_budget_not_healthy':
      return '预算未恢复健康，跳过自动恢复';
    case 'skipped_already_budget_guard_paused':
      return '已处于预算守卫停发';
    case 'skipped_already_manually_paused':
      return '已人工停发，未覆盖';
    case 'payout_updated_live':
      return '已恢复为 live';
    case 'payout_updated_paused':
      return '已更新为 paused';
    case 'skipped_budget_depleted_restore':
      return '预算已耗尽，跳过恢复 live';
    case 'missing_task':
      return '任务不存在';
    default:
      return code;
  }
}

function groupBulkOutcomeTasks(
  groups: BulkReasonGroup[],
  kind: BulkReasonGroupKind,
  code: string,
  task: { id: number; title: string },
) {
  const existing = groups.find((group) => group.code === code && group.kind === kind);
  if (existing) {
    existing.tasks.push(task);
    return;
  }

  groups.push({
    code,
    label: getBulkReasonLabel(code),
    kind,
    tasks: [task],
  });
}

function buildBulkReasonGroupsResponse(groups: BulkReasonGroup[]) {
  return groups.map((group) => ({
    code: group.code,
    label: group.label,
    kind: group.kind,
    count: group.tasks.length,
    tasks: group.tasks,
  }));
}

export async function onRequestGet(context: any) {
  const { request, env } = context;
  const unauthorized = authorizeAdminRequest(request, env);
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const url = new URL(request.url);
    const requestedTaskId = url.searchParams.get('task_id');
    const query = `
      SELECT
        t.id,
        t.title,
        t.description,
        t.reward_hashrate,
        t.link,
        t.type,
        t.sponsor_name,
        t.status,
        t.verification_type,
        t.cost_model,
        t.budget,
        t.unit_price,
        COUNT(ut.user_id) as completion_count,
        SUM(CASE WHEN date(ut.completed_at) = date('now') THEN 1 ELSE 0 END) as completion_count_today,
        MAX(ut.completed_at) as last_completed_at
      FROM tasks t
      LEFT JOIN user_tasks ut ON ut.task_id = t.id
      ${requestedTaskId ? 'WHERE t.id = ?' : ''}
      GROUP BY
        t.id,
        t.title,
        t.description,
        t.reward_hashrate,
        t.link,
        t.type,
        t.sponsor_name,
        t.status,
        t.verification_type,
        t.cost_model,
        t.budget,
        t.unit_price
      ORDER BY t.id DESC
    `;
    const statement = env.DB.prepare(query);
    const result = requestedTaskId
      ? await statement.bind(requestedTaskId).all()
      : await statement.all();

    const tasks = await Promise.all((((result as any)?.results) || []).map(async (task: any) => {
      const approval = await getTaskApprovalRecord(env.DB, task.id);
      const payout = await getTaskPayoutRecord(env.DB, task.id);
      const completionCount = Number(task.completion_count || 0);
      const completionCountToday = Number(task.completion_count_today || 0);
      const rewardHashrate = Number(task.reward_hashrate || 0);
      const budgetState = getTaskBudgetState({
        budget: task.budget,
        unit_price: task.unit_price,
        completion_count: completionCount,
      });
      const estimatedBudgetSpent = getEstimatedBudgetSpend(task.unit_price, completionCount);
      const estimatedBudgetRemaining = getEstimatedBudgetRemaining(task.budget, task.unit_price, completionCount);

      return {
        id: Number(task.id),
        title: task.title,
        description: task.description,
        type: task.type,
        link: task.link ?? null,
        sponsor_name: normalizeOptionalString(task.sponsor_name),
        status: getTaskLifecycleStatus(task.status),
        verification_type: getTaskVerificationType(task.verification_type, task),
        cost_model: getTaskCostModel(task.cost_model),
        budget: task.budget == null ? null : Number(task.budget),
        unit_price: task.unit_price == null ? null : Number(task.unit_price),
        reward_hashrate: rewardHashrate,
        completion_count: completionCount,
        completion_count_today: completionCountToday,
        last_completed_at: task.last_completed_at || null,
        approval_status: approval.status,
        payout_status: payout.status,
        payout_reason: payout.reason,
        payout_reviewed_at: payout.reviewed_at,
        payout_reviewed_by: payout.reviewed_by,
        payout_source: payout.source,
        estimated_hashrate_issued: Number((rewardHashrate * completionCount).toFixed(4)),
        estimated_hashrate_issued_today: Number((rewardHashrate * completionCountToday).toFixed(4)),
        budget_status: budgetState.budget_status,
        budget_status_reason: budgetState.budget_status_reason,
        estimated_budget_spent: estimatedBudgetSpent,
        estimated_budget_remaining: estimatedBudgetRemaining,
        payout_policy: {
          auto_budget_pause_applied: budgetState.is_budget_depleted && payout.status === 'paused' && isBudgetGuardPayoutRecord(payout),
          recommended_action: budgetState.is_budget_depleted
            ? 'sync_budget_guard'
            : (payout.status === 'paused' && isBudgetGuardPayoutRecord(payout) && budgetState.budget_status !== 'depleted'
              ? 'manual_resume_allowed'
              : 'manual_control'),
        },
      };
    }));
    const policySync = await getLastTaskPayoutPolicySyncSummary(env.DB);
    const policySyncHistory = await getTaskPayoutPolicySyncHistory(env.DB);
    const policySyncRuns = await getTaskPayoutPolicySyncRunHistory(env.DB);

    return noStoreJsonResponse({
      tasks,
      policy_sync: policySync,
      policy_sync_history: policySyncHistory,
      policy_sync_runs: policySyncRuns,
      summary: {
        total_tasks: tasks.length,
        live_tasks: tasks.filter((task) => task.payout_status === 'live').length,
        paused_tasks: tasks.filter((task) => task.payout_status === 'paused').length,
        depleted_budget_tasks: tasks.filter((task) => task.budget_status === 'depleted').length,
        low_budget_tasks: tasks.filter((task) => task.budget_status === 'low').length,
        total_estimated_hashrate_issued: Number(tasks.reduce((sum, task) => sum + task.estimated_hashrate_issued, 0).toFixed(4)),
        total_estimated_hashrate_issued_today: Number(tasks.reduce((sum, task) => sum + task.estimated_hashrate_issued_today, 0).toFixed(4)),
        total_estimated_budget_spent: Number(tasks.reduce((sum, task) => sum + Number(task.estimated_budget_spent || 0), 0).toFixed(4)),
      },
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}

export async function onRequestPost(context: any) {
  const { request, env } = context;
  const unauthorized = authorizeAdminRequest(request, env);
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const body = await request.json();
    const taskId = body?.task_id;
    const action = normalizeOptionalString(body?.action)?.toLowerCase();
    const status = normalizeOptionalString(body?.status)?.toLowerCase();
    const reason = normalizeOptionalString(body?.reason);
    const taskIds = normalizeTaskIdList(body?.task_ids);

    if (isRunFullPolicyAction(action)) {
      const result = await env.DB.prepare(`
        SELECT
          t.id,
          t.title,
          t.budget,
          t.unit_price,
          (
            SELECT COUNT(*)
            FROM user_tasks ut_all
            WHERE ut_all.task_id = t.id
          ) as completion_count
        FROM tasks t
        ORDER BY t.id ASC
      `).all();

      const rows = (((result as any)?.results) || []) as Array<{
        id: number | string;
        title: string;
        budget?: unknown;
        unit_price?: unknown;
        completion_count?: unknown;
      }>;

      try {
        const syncResult = await runTaskBudgetGuardPolicySync(env.DB, rows, {
          trigger: 'admin',
        });

        return noStoreJsonResponse({
          success: true,
          action: 'run_full_policy_sync',
          summary: syncResult.summary,
          audit_run: syncResult.audit_run,
          outcomes: syncResult.outcomes,
          message: `已完成 ${rows.length} 个任务的预算守卫全量同步`,
        });
      } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        try {
          await recordTaskPayoutPolicySyncFailure(env.DB, 'admin', errorMessage);
        } catch {
          // Ignore telemetry persistence failures and return the original policy error.
        }

        throw err;
      }
    }

    if (taskIds.length > 0) {
      if (isBudgetGuardAction(action)) {
        const updatedTasks: Array<{ id: number; title: string }> = [];
        const missingTaskIds: number[] = [];
        const reasonGroups: BulkReasonGroup[] = [];
        let skippedCount = 0;
        for (const id of taskIds) {
          const row = await env.DB.prepare(`
            SELECT
              t.id,
              t.title,
              t.budget,
              t.unit_price,
              (
                SELECT COUNT(*)
                FROM user_tasks ut_all
                WHERE ut_all.task_id = t.id
              ) as completion_count
            FROM tasks t
            WHERE t.id = ?
            LIMIT 1
          `).bind(id).first();
          if (!row) {
            missingTaskIds.push(id);
            groupBulkOutcomeTasks(reasonGroups, 'missing', 'missing_task', {
              id,
              title: `任务 #${id}`,
            });
            continue;
          }

          const syncResult = await syncTaskBudgetGuardPolicy(env.DB, {
            id: row.id,
            title: row.title,
            budget: row.budget,
            unit_price: row.unit_price,
            completion_count: (row as any).completion_count,
          });
          const taskSummary = { id: Number(row.id), title: String(row.title) };
          groupBulkOutcomeTasks(
            reasonGroups,
            syncResult.synced ? 'success' : 'skipped',
            syncResult.action,
            taskSummary,
          );
          if (syncResult.synced) {
            updatedTasks.push(taskSummary);
          } else {
            skippedCount += 1;
          }
        }
        const responsePayload = {
          success: true,
          bulk: true,
          action: 'sync_budget_guard',
          updated_tasks: updatedTasks,
          missing_task_ids: missingTaskIds.map(String),
          reason_groups: buildBulkReasonGroupsResponse(reasonGroups),
          summary: {
            requested: taskIds.length,
            updated: updatedTasks.length,
            skipped: skippedCount,
            missing: missingTaskIds.length,
            processed: taskIds.length - missingTaskIds.length,
          },
          message: `预算守卫批量同步完成：已写入 ${updatedTasks.length} 个任务${skippedCount ? `，跳过 ${skippedCount} 个任务` : ''}${missingTaskIds.length ? `，缺失 ${missingTaskIds.length} 个任务` : ''}`,
        };

        await recordAdminOperatorHistory(env.DB, {
          kind: 'budget_guard',
          title: '批量预算守卫同步结果',
          status_label: 'sync_budget_guard',
          actor: 'admin-token',
          message: responsePayload.message,
          summary: responsePayload.summary,
          updated_tasks: responsePayload.updated_tasks,
          missing_task_ids: responsePayload.missing_task_ids,
          reason_groups: responsePayload.reason_groups,
        });

        return noStoreJsonResponse(responsePayload);
      }

      if (!isTaskPayoutStatus(status)) {
        throw new HttpError(400, 'status 必须是 live 或 paused');
      }

      const updatedTasks: Array<{ id: number; title: string }> = [];
      const missingTaskIds: number[] = [];
      const reasonGroups: BulkReasonGroup[] = [];
      let skippedCount = 0;
      for (const id of taskIds) {
        const row = await env.DB.prepare(`
          SELECT
            t.id,
            t.title,
            t.budget,
            t.unit_price,
            (
              SELECT COUNT(*)
              FROM user_tasks ut_all
              WHERE ut_all.task_id = t.id
            ) as completion_count
          FROM tasks t
          WHERE t.id = ?
          LIMIT 1
        `).bind(id).first();
        if (!row) {
          missingTaskIds.push(id);
          groupBulkOutcomeTasks(reasonGroups, 'missing', 'missing_task', {
            id,
            title: `任务 #${id}`,
          });
          continue;
        }
        const taskSummary = { id: Number(row.id), title: String(row.title) };
        const budgetState = getTaskBudgetState(row as any);
        if (status === 'live' && budgetState.is_budget_depleted) {
          skippedCount += 1;
          groupBulkOutcomeTasks(reasonGroups, 'skipped', 'skipped_budget_depleted_restore', taskSummary);
          continue;
        }
        await recordTaskPayout(env.DB, id, {
          status,
          reason,
          reviewedBy: 'admin-token',
        });
        updatedTasks.push(taskSummary);
        groupBulkOutcomeTasks(reasonGroups, 'success', `payout_updated_${status}`, taskSummary);
      }

      const responsePayload = {
        success: true,
        bulk: true,
        status,
        updated_tasks: updatedTasks,
        missing_task_ids: missingTaskIds.map(String),
        reason_groups: buildBulkReasonGroupsResponse(reasonGroups),
        summary: {
          requested: taskIds.length,
          updated: updatedTasks.length,
          skipped: skippedCount,
          missing: missingTaskIds.length,
          processed: taskIds.length - missingTaskIds.length,
        },
        message: `批量发放控制完成：已更新 ${updatedTasks.length} 个任务${skippedCount ? `，跳过 ${skippedCount} 个任务` : ''}${missingTaskIds.length ? `，缺失 ${missingTaskIds.length} 个任务` : ''}`,
      };

      await recordAdminOperatorHistory(env.DB, {
        kind: 'payout',
        title: '批量发放控制结果',
        status_label: status,
        actor: 'admin-token',
        message: responsePayload.message,
        summary: responsePayload.summary,
        updated_tasks: responsePayload.updated_tasks,
        missing_task_ids: responsePayload.missing_task_ids,
        reason_groups: responsePayload.reason_groups,
      });

      return noStoreJsonResponse(responsePayload);
    }

    if (!taskId) {
      throw new HttpError(400, '缺少 task_id');
    }

    const task = await env.DB.prepare(`
      SELECT
        t.id,
        t.title,
        t.budget,
        t.unit_price,
        (
          SELECT COUNT(*)
          FROM user_tasks ut_all
          WHERE ut_all.task_id = t.id
        ) as completion_count
      FROM tasks t
      WHERE t.id = ?
      LIMIT 1
    `).bind(taskId).first();

    if (!task) {
      throw new HttpError(404, '任务不存在');
    }

    const budgetState = getTaskBudgetState(task as any);

    if (isBudgetGuardAction(action)) {
      const syncResult = await syncTaskBudgetGuardPolicy(env.DB, {
        id: task.id,
        title: task.title,
        budget: task.budget,
        unit_price: task.unit_price,
        completion_count: (task as any).completion_count,
      });

      return noStoreJsonResponse({
        success: true,
        synced: syncResult.synced,
        action: syncResult.action,
        task: syncResult.task,
        payout: syncResult.payout,
        budget_guard: syncResult.budget_guard,
        message: syncResult.message,
      });
    }

    if (!isTaskPayoutStatus(status)) {
      throw new HttpError(400, 'status 必须是 live 或 paused');
    }
    if (status === 'live' && budgetState.is_budget_depleted) {
      throw new HttpError(400, '当前任务预算已耗尽，补充预算前不可恢复为 live');
    }

    const payout = await recordTaskPayout(env.DB, taskId, {
      status,
      reason,
      reviewedBy: 'admin-token',
    });

    return noStoreJsonResponse({
      success: true,
      task: {
        id: Number(task.id),
        title: task.title,
      },
      payout,
      message: `任务发放状态已更新为 ${status}`,
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}
