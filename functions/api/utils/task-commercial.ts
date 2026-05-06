export type TaskLifecycleStatus = 'draft' | 'active' | 'paused' | 'archived';
export type TaskVerificationType = 'server_verified' | 'link_redirect' | 'manual_review';
export type TaskCostModel = 'cpa' | 'fixed' | 'cpc';
export type TaskBudgetStatus = 'untracked' | 'healthy' | 'low' | 'depleted';

type TaskCommercialStateInput = {
  type?: unknown;
  link?: unknown;
  status?: unknown;
  verification_type?: unknown;
  approval_status?: unknown;
  payout_status?: unknown;
  budget?: unknown;
  unit_price?: unknown;
  completion_count?: unknown;
};

function normalizeOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim();
  return normalized ? normalized : null;
}

export function isTaskLifecycleStatus(value: unknown): value is TaskLifecycleStatus {
  return value === 'draft' || value === 'active' || value === 'paused' || value === 'archived';
}

export function isTaskVerificationType(value: unknown): value is TaskVerificationType {
  return value === 'server_verified' || value === 'link_redirect' || value === 'manual_review';
}

export function isTaskCostModel(value: unknown): value is TaskCostModel {
  return value === 'cpa' || value === 'fixed' || value === 'cpc';
}

export function getTaskLifecycleStatus(value: unknown): TaskLifecycleStatus {
  return isTaskLifecycleStatus(value) ? value : 'active';
}

export function getTaskVerificationType(value: unknown, task?: Pick<TaskCommercialStateInput, 'type' | 'link'>): TaskVerificationType {
  if (isTaskVerificationType(value)) {
    return value;
  }

  const type = typeof task?.type === 'string' ? task.type : '';
  const link = normalizeOptionalString(task?.link);
  if (type === 'internal' && !link) {
    return 'server_verified';
  }

  return link ? 'link_redirect' : 'manual_review';
}

export function getTaskCostModel(value: unknown): TaskCostModel {
  return isTaskCostModel(value) ? value : 'cpa';
}

export function isTaskVisibleToUsers(status: unknown): boolean {
  return getTaskLifecycleStatus(status) === 'active';
}

export function isTaskDirectlyClaimableNow(task: TaskCommercialStateInput): boolean {
  const type = typeof task.type === 'string' ? task.type : '';
  const link = normalizeOptionalString(task.link);
  const status = getTaskLifecycleStatus(task.status);
  const verificationType = getTaskVerificationType(task.verification_type, task);

  return status === 'active'
    && type === 'internal'
    && !link
    && verificationType === 'server_verified';
}

export function getEstimatedBudgetSpend(unitPrice: unknown, completionCount: unknown): number | null {
  const normalizedUnitPrice = Number(unitPrice);
  const parsedCompletionCount = Number(completionCount);
  const normalizedCompletionCount = Number.isFinite(parsedCompletionCount) ? parsedCompletionCount : 0;
  if (!Number.isFinite(normalizedUnitPrice) || normalizedUnitPrice < 0) {
    return null;
  }
  if (normalizedCompletionCount < 0) {
    return null;
  }

  return Number((normalizedUnitPrice * normalizedCompletionCount).toFixed(4));
}

export function getEstimatedBudgetRemaining(
  budget: unknown,
  unitPrice: unknown,
  completionCount: unknown,
): number | null {
  const normalizedBudget = Number(budget);
  if (!Number.isFinite(normalizedBudget) || normalizedBudget < 0) {
    return null;
  }

  const spend = getEstimatedBudgetSpend(unitPrice, completionCount);
  if (spend === null) {
    return null;
  }

  return Number(Math.max(0, normalizedBudget - spend).toFixed(4));
}

export function getTaskBudgetState(task: Pick<TaskCommercialStateInput, 'budget' | 'unit_price' | 'completion_count'>) {
  const estimatedBudgetSpent = getEstimatedBudgetSpend(task.unit_price, task.completion_count);
  const estimatedBudgetRemaining = getEstimatedBudgetRemaining(task.budget, task.unit_price, task.completion_count);
  const normalizedBudget = Number(task.budget);
  const normalizedUnitPrice = Number(task.unit_price);
  const hasBudgetLimit = Number.isFinite(normalizedBudget) && normalizedBudget >= 0
    && Number.isFinite(normalizedUnitPrice) && normalizedUnitPrice > 0;

  if (!hasBudgetLimit) {
    return {
      has_budget_limit: false,
      budget_status: 'untracked' as TaskBudgetStatus,
      budget_status_reason: '当前任务未配置完整预算或单价，暂不执行预算耗尽守卫',
      estimated_budget_spent: estimatedBudgetSpent,
      estimated_budget_remaining: estimatedBudgetRemaining,
      is_budget_depleted: false,
    };
  }

  if ((estimatedBudgetRemaining ?? 0) <= 0) {
    return {
      has_budget_limit: true,
      budget_status: 'depleted' as TaskBudgetStatus,
      budget_status_reason: '任务预算已耗尽，当前不应继续对外发放奖励',
      estimated_budget_spent: estimatedBudgetSpent,
      estimated_budget_remaining: 0,
      is_budget_depleted: true,
    };
  }

  const lowBudgetThreshold = Math.max(normalizedUnitPrice * 3, normalizedBudget * 0.2);
  if ((estimatedBudgetRemaining ?? 0) <= lowBudgetThreshold) {
    return {
      has_budget_limit: true,
      budget_status: 'low' as TaskBudgetStatus,
      budget_status_reason: '任务预算接近阈值，建议后台尽快补充预算或提前停发',
      estimated_budget_spent: estimatedBudgetSpent,
      estimated_budget_remaining: estimatedBudgetRemaining,
      is_budget_depleted: false,
    };
  }

  return {
    has_budget_limit: true,
    budget_status: 'healthy' as TaskBudgetStatus,
    budget_status_reason: '任务预算充足，当前仍可继续按既有策略发放',
    estimated_budget_spent: estimatedBudgetSpent,
    estimated_budget_remaining: estimatedBudgetRemaining,
    is_budget_depleted: false,
  };
}

export function isTaskBudgetAvailable(task: Pick<TaskCommercialStateInput, 'budget' | 'unit_price' | 'completion_count'>): boolean {
  return !getTaskBudgetState(task).is_budget_depleted;
}

export function buildTaskCommercialState(task: TaskCommercialStateInput) {
  const status = getTaskLifecycleStatus(task.status);
  const approvalStatus = typeof task.approval_status === 'string' ? task.approval_status : 'approved';
  const payoutStatus = typeof task.payout_status === 'string' ? task.payout_status : 'live';
  const verificationType = getTaskVerificationType(task.verification_type, task);
  const isClaimableNow = isTaskDirectlyClaimableNow(task);
  const budgetState = getTaskBudgetState(task);

  if (approvalStatus === 'pending') {
    return {
      verification_mode: verificationType,
      claimability_status: 'awaiting_approval',
      claimability_reason: '任务已创建，但仍需先通过后台审核后才会对用户可见',
    };
  }

  if (approvalStatus === 'rejected') {
    return {
      verification_mode: verificationType,
      claimability_status: 'rejected',
      claimability_reason: '任务已被驳回，当前不会对用户开放',
    };
  }

  if (status === 'draft') {
    return {
      verification_mode: verificationType,
      claimability_status: 'draft',
      claimability_reason: '任务仍处于草稿态，后台尚未将其投放到用户侧',
    };
  }

  if (status === 'paused') {
    return {
      verification_mode: verificationType,
      claimability_status: 'lifecycle_paused',
      claimability_reason: '任务已被后台暂停，当前不会对用户开放',
    };
  }

  if (status === 'archived') {
    return {
      verification_mode: verificationType,
      claimability_status: 'archived',
      claimability_reason: '任务已归档，当前不会继续开放',
    };
  }

  if (payoutStatus === 'paused') {
    return {
      verification_mode: verificationType,
      claimability_status: 'payout_paused',
      claimability_reason: '任务审核已通过，但当前奖励发放被后台暂停',
    };
  }

  if (budgetState.is_budget_depleted) {
    return {
      verification_mode: verificationType,
      claimability_status: 'budget_depleted',
      claimability_reason: budgetState.budget_status_reason,
    };
  }

  return {
    verification_mode: verificationType,
    claimability_status: isClaimableNow ? 'claimable_now' : 'verification_support_required',
    claimability_reason: isClaimableNow
      ? '当前任务可直接通过现有任务领奖流程发放奖励'
      : '当前产品只支持 server_verified 的任务直接领奖，其余任务仍需后续验证流支持',
  };
}
