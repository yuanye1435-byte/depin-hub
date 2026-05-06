import { HttpError, noStoreJsonResponse, unknownErrorToResponse } from '../utils/http';
import { authorizeAdminRequest } from '../utils/admin';
import { getMembershipStatusForTier } from '../utils/membership';
import { getTaskApprovalRecord, recordTaskApproval } from '../utils/task-approval';
import { getTaskPayoutRecord } from '../utils/task-payout';
import {
  buildTaskCommercialState,
  getTaskBudgetState,
  type TaskBudgetStatus,
  getTaskCostModel,
  getTaskLifecycleStatus,
  getTaskVerificationType,
  isTaskCostModel,
  isTaskLifecycleStatus,
  isTaskVerificationType,
} from '../utils/task-commercial';

function normalizeOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim();
  return normalized ? normalized : null;
}

function isTaskApprovalStatus(value: unknown): value is 'pending' | 'approved' | 'rejected' {
  return value === 'pending' || value === 'approved' || value === 'rejected';
}

function isTaskPayoutStatus(value: unknown): value is 'live' | 'paused' {
  return value === 'live' || value === 'paused';
}

function isTaskBudgetFilter(
  value: unknown,
): value is TaskBudgetStatus | 'alert_only' {
  return value === 'untracked'
    || value === 'healthy'
    || value === 'low'
    || value === 'depleted'
    || value === 'alert_only';
}

function isTaskWorkbenchView(value: unknown): value is 'all' | 'pending_review' | 'budget_alerts' {
  return value === 'all' || value === 'pending_review' || value === 'budget_alerts';
}

function parseTaskIdListFromQuery(value: string | null): number[] | null {
  if (value === null) {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    // Explicitly provided but empty => filter to none.
    return [];
  }

  const ids = trimmed
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => /^\d+$/.test(entry))
    .map((entry) => Number(entry))
    .filter((entry) => Number.isFinite(entry) && entry > 0);

  return Array.from(new Set(ids));
}

function normalizePositiveInteger(value: string | null, fallback: number, maximum: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return Math.min(Math.floor(parsed), maximum);
}

function normalizeNonNegativeInteger(value: string | null, fallback = 0): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }

  return Math.floor(parsed);
}

function getAudienceSummary() {
  const free = getMembershipStatusForTier('free');
  const pro = getMembershipStatusForTier('pro');

  return {
    free: {
      tier: free.tier,
      display_name: free.displayName,
      daily_task_limit: free.capabilities.dailyTaskLimit,
      reward_multiplier: free.capabilities.rewardMultiplier,
    },
    pro: {
      tier: pro.tier,
      display_name: pro.displayName,
      daily_task_limit: pro.capabilities.dailyTaskLimit,
      reward_multiplier: pro.capabilities.rewardMultiplier,
    },
  };
}

function buildWorkbenchSummary(tasks: Array<{
  approval_status: 'pending' | 'approved' | 'rejected';
  payout_status: 'live' | 'paused';
  budget_status: 'untracked' | 'healthy' | 'low' | 'depleted';
}>) {
  return {
    total_tasks: tasks.length,
    pending_review_tasks: tasks.filter((task) => task.approval_status === 'pending').length,
    approved_tasks: tasks.filter((task) => task.approval_status === 'approved').length,
    rejected_tasks: tasks.filter((task) => task.approval_status === 'rejected').length,
    payout_paused_tasks: tasks.filter((task) => task.payout_status === 'paused').length,
    budget_alert_tasks: tasks.filter((task) => task.budget_status === 'low' || task.budget_status === 'depleted').length,
    budget_depleted_tasks: tasks.filter((task) => task.budget_status === 'depleted').length,
  };
}

function matchesTaskFilters(
  task: {
    id: number;
    title: string;
    description: string;
    sponsor_name: string | null;
    type: string;
    approval_status: 'pending' | 'approved' | 'rejected';
    payout_status: 'live' | 'paused';
    budget_status: TaskBudgetStatus;
  },
  filters: {
    search: string | null;
    approval_status: 'pending' | 'approved' | 'rejected' | null;
    payout_status: 'live' | 'paused' | null;
    budget_status: TaskBudgetStatus | 'alert_only' | null;
    workbench_view: 'all' | 'pending_review' | 'budget_alerts';
  },
): boolean {
  if (filters.workbench_view === 'pending_review' && task.approval_status !== 'pending') {
    return false;
  }
  if (filters.workbench_view === 'budget_alerts' && task.budget_status !== 'low' && task.budget_status !== 'depleted') {
    return false;
  }
  if (filters.approval_status && task.approval_status !== filters.approval_status) {
    return false;
  }
  if (filters.payout_status && task.payout_status !== filters.payout_status) {
    return false;
  }
  if (filters.budget_status === 'alert_only') {
    if (task.budget_status !== 'low' && task.budget_status !== 'depleted') {
      return false;
    }
  } else if (filters.budget_status && task.budget_status !== filters.budget_status) {
    return false;
  }

  if (!filters.search) {
    return true;
  }

  const search = filters.search.toLowerCase();
  const searchSource = [
    task.title,
    task.description,
    task.sponsor_name || '',
    task.type,
    String(task.id),
  ].join(' ').toLowerCase();

  return searchSource.includes(search);
}

export async function onRequestGet(context: any) {
  const { request, env } = context;
  const unauthorized = authorizeAdminRequest(request, env);
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const url = new URL(request.url);
    const taskIdsFilter = parseTaskIdListFromQuery(url.searchParams.get('task_ids'));
    const filters = {
      search: normalizeOptionalString(url.searchParams.get('search')),
      approval_status: isTaskApprovalStatus(url.searchParams.get('approval_status'))
        ? url.searchParams.get('approval_status')
        : null,
      payout_status: isTaskPayoutStatus(url.searchParams.get('payout_status'))
        ? url.searchParams.get('payout_status')
        : null,
      budget_status: isTaskBudgetFilter(url.searchParams.get('budget_status'))
        ? url.searchParams.get('budget_status')
        : null,
      workbench_view: isTaskWorkbenchView(url.searchParams.get('workbench_view'))
        ? url.searchParams.get('workbench_view')
        : 'all',
    } as {
      search: string | null;
      approval_status: 'pending' | 'approved' | 'rejected' | null;
      payout_status: 'live' | 'paused' | null;
      budget_status: TaskBudgetStatus | 'alert_only' | null;
      workbench_view: 'all' | 'pending_review' | 'budget_alerts';
    };
    const limit = normalizePositiveInteger(url.searchParams.get('limit'), 12, 100);
    const offset = normalizeNonNegativeInteger(url.searchParams.get('offset'), 0);

    const result = await env.DB.prepare(`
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
    `).all();

    const allTasks = await Promise.all((result.results || []).map(async (task: any) => {
      const approval = await getTaskApprovalRecord(env.DB, task.id);
      const payout = await getTaskPayoutRecord(env.DB, task.id);
      const completionCount = Number(task.completion_count || 0);
      const budgetState = getTaskBudgetState({
        budget: task.budget,
        unit_price: task.unit_price,
        completion_count: completionCount,
      });

      return {
        ...task,
        reward_hashrate: Number(task.reward_hashrate || 0),
        completion_count: completionCount,
        completion_count_today: Number(task.completion_count_today || 0),
        sponsor_name: normalizeOptionalString(task.sponsor_name),
        status: getTaskLifecycleStatus(task.status),
        verification_type: getTaskVerificationType(task.verification_type, task),
        cost_model: getTaskCostModel(task.cost_model),
        budget: task.budget == null ? null : Number(task.budget),
        unit_price: task.unit_price == null ? null : Number(task.unit_price),
        approval_status: approval.status,
        approval_reviewed_at: approval.reviewed_at,
        approval_reason: approval.reason,
        approval_source: approval.source,
        payout_status: payout.status,
        payout_reviewed_at: payout.reviewed_at,
        payout_reason: payout.reason,
        payout_source: payout.source,
        budget_status: budgetState.budget_status,
        budget_status_reason: budgetState.budget_status_reason,
        estimated_budget_spent: budgetState.estimated_budget_spent,
        estimated_budget_remaining: budgetState.estimated_budget_remaining,
        ...buildTaskCommercialState({
          ...task,
          completion_count: completionCount,
          approval_status: approval.status,
          payout_status: payout.status,
        }),
      };
    }));

    const taskIdsSet = taskIdsFilter ? new Set(taskIdsFilter) : null;
    const filteredTasks = allTasks
      .filter((task) => (taskIdsSet ? taskIdsSet.has(task.id) : true))
      .filter((task) => matchesTaskFilters(task, filters));
    const pagedTasks = filteredTasks.slice(offset, offset + limit);

    return noStoreJsonResponse({
      tasks: pagedTasks,
      workbench_summary: buildWorkbenchSummary(allTasks as Array<{
        approval_status: 'pending' | 'approved' | 'rejected';
        payout_status: 'live' | 'paused';
        budget_status: 'untracked' | 'healthy' | 'low' | 'depleted';
      }>),
      filtered_summary: buildWorkbenchSummary(filteredTasks as Array<{
        approval_status: 'pending' | 'approved' | 'rejected';
        payout_status: 'live' | 'paused';
        budget_status: 'untracked' | 'healthy' | 'low' | 'depleted';
      }>),
      pagination: {
        limit,
        offset,
        total_filtered: filteredTasks.length,
        total_all: allTasks.length,
        has_more: offset + limit < filteredTasks.length,
        has_previous: offset > 0,
      },
      audience_summary: getAudienceSummary(),
      schema_capabilities: {
        sponsor_fields_implemented: true,
        moderation_fields_implemented: false,
        budget_fields_implemented: true,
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
    const title = normalizeOptionalString(body?.title);
    const description = normalizeOptionalString(body?.description);
    const link = normalizeOptionalString(body?.link);
    const type = normalizeOptionalString(body?.type)?.toLowerCase() || 'internal';
    const sponsorName = normalizeOptionalString(body?.sponsor_name);
    const status = normalizeOptionalString(body?.status)?.toLowerCase() || 'draft';
    const verificationType = normalizeOptionalString(body?.verification_type)?.toLowerCase();
    const costModel = normalizeOptionalString(body?.cost_model)?.toLowerCase();
    const rewardHashrate = Number(body?.reward_hashrate ?? 0.5);
    const budget = body?.budget == null || body?.budget === '' ? null : Number(body?.budget);
    const unitPrice = body?.unit_price == null || body?.unit_price === '' ? null : Number(body?.unit_price);

    if (!title) {
      throw new HttpError(400, '任务标题不能为空');
    }
    if (!description) {
      throw new HttpError(400, '任务描述不能为空');
    }
    if (title.length > 120) {
      throw new HttpError(400, '任务标题不能超过 120 个字符');
    }
    if (description.length > 500) {
      throw new HttpError(400, '任务描述不能超过 500 个字符');
    }
    if (!Number.isFinite(rewardHashrate) || rewardHashrate <= 0) {
      throw new HttpError(400, 'reward_hashrate 必须为正数');
    }
    if (sponsorName && sponsorName.length > 80) {
      throw new HttpError(400, 'sponsor_name 不能超过 80 个字符');
    }
    if (!isTaskLifecycleStatus(status)) {
      throw new HttpError(400, 'status 必须是 draft、active、paused 或 archived');
    }
    if (verificationType && !isTaskVerificationType(verificationType)) {
      throw new HttpError(400, 'verification_type 必须是 server_verified、link_redirect 或 manual_review');
    }
    if (costModel && !isTaskCostModel(costModel)) {
      throw new HttpError(400, 'cost_model 必须是 cpa、fixed 或 cpc');
    }
    if (budget !== null && (!Number.isFinite(budget) || budget < 0)) {
      throw new HttpError(400, 'budget 必须是大于等于 0 的数字');
    }
    if (unitPrice !== null && (!Number.isFinite(unitPrice) || unitPrice < 0)) {
      throw new HttpError(400, 'unit_price 必须是大于等于 0 的数字');
    }

    const normalizedVerificationType = getTaskVerificationType(verificationType, { type, link });
    const normalizedCostModel = getTaskCostModel(costModel);

    if (normalizedVerificationType === 'server_verified' && (type !== 'internal' || link)) {
      throw new HttpError(400, 'server_verified 仅支持 internal 且无 link 的任务');
    }

    const insertResult = await env.DB.prepare(`
      INSERT INTO tasks (
        title,
        description,
        reward_hashrate,
        link,
        type,
        sponsor_name,
        status,
        verification_type,
        cost_model,
        budget,
        unit_price
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      title,
      description,
      rewardHashrate,
      link,
      type,
      sponsorName,
      status,
      normalizedVerificationType,
      normalizedCostModel,
      budget,
      unitPrice,
    ).run();

    const createdTaskId = Number((insertResult as { meta?: { last_row_id?: number } })?.meta?.last_row_id || 0);
    const approval = await recordTaskApproval(env.DB, createdTaskId, {
      status: 'pending',
      reviewedBy: 'admin-token',
      reason: '新建任务待审核',
    });

    const createdTask = {
      id: createdTaskId,
      title,
      description,
      reward_hashrate: rewardHashrate,
      link,
      type,
      sponsor_name: sponsorName,
      status,
      verification_type: normalizedVerificationType,
      cost_model: normalizedCostModel,
      budget,
      unit_price: unitPrice,
      approval_status: approval.status,
      approval_reviewed_at: approval.reviewed_at,
      approval_reason: approval.reason,
      approval_source: approval.source,
      payout_status: 'live',
      payout_reviewed_at: null,
      payout_reason: null,
      payout_source: 'legacy_default',
      ...buildTaskCommercialState({
        type,
        link,
        status,
        verification_type: normalizedVerificationType,
        approval_status: approval.status,
        payout_status: 'live',
      }),
    };

    return noStoreJsonResponse({
      success: true,
      task: createdTask,
      audience_summary: getAudienceSummary(),
      message: '任务已创建，当前默认为待审核；只有审核通过且任务状态为 active 时，才会进入用户任务墙',
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}
