'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

type ApiState = 'idle' | 'loading' | 'ready' | 'error';
type TaskApprovalFilter = 'all' | 'pending' | 'approved' | 'rejected';
type TaskBudgetFilter = 'all' | 'untracked' | 'healthy' | 'low' | 'depleted' | 'alert_only';
type TaskPayoutFilter = 'all' | 'live' | 'paused';
type TaskWorkbenchView = 'all' | 'pending_review' | 'budget_alerts' | 'selected';
type SavedTaskWorkbenchView = Exclude<TaskWorkbenchView, 'selected'>;
type BatchActionKind = 'approval' | 'payout' | 'budget_guard' | 'budget_alert_guard';
type OperatorHistoryFilter = 'all' | BatchActionKind;
type SavedTaskView = {
  id: string;
  name: string;
  search: string;
  approvalFilter: TaskApprovalFilter;
  budgetFilter: TaskBudgetFilter;
  payoutFilter: TaskPayoutFilter;
  workbenchView: SavedTaskWorkbenchView;
};
type BatchActionReasonGroup = {
  code: string;
  label: string;
  kind: 'success' | 'skipped' | 'missing';
  count: number;
  tasks: Array<{ id: number; title: string }>;
};
type BatchActionResult = {
  kind: BatchActionKind;
  title: string;
  statusLabel: string;
  requested: number;
  processed: number;
  updated: number;
  skipped: number;
  missing: number;
  updatedTasks: Array<{ id: number; title: string }>;
  missingTaskIds: string[];
  reasonGroups: BatchActionReasonGroup[];
  requestedAt: string;
};
type SelectedTaskPoolEntry = {
  id: number;
  title: string;
  approval_status: AdminTask['approval_status'];
  payout_status: AdminTask['payout_status'];
  budget_status: AdminTask['budget_status'];
  added_at: string;
};
type SelectedTaskPoolSort = 'latest' | 'risk' | 'approval';

const QUICK_TASK_VIEWS: Array<{
  id: string;
  label: string;
  approvalFilter: TaskApprovalFilter;
  budgetFilter: TaskBudgetFilter;
  payoutFilter: TaskPayoutFilter;
  workbenchView: SavedTaskWorkbenchView;
}> = [
  {
    id: 'pending-review',
    label: '待审核',
    approvalFilter: 'all',
    budgetFilter: 'all',
    payoutFilter: 'all',
    workbenchView: 'pending_review',
  },
  {
    id: 'budget-alerts',
    label: '预算告警',
    approvalFilter: 'all',
    budgetFilter: 'all',
    payoutFilter: 'all',
    workbenchView: 'budget_alerts',
  },
  {
    id: 'paused-payouts',
    label: '人工/停发',
    approvalFilter: 'all',
    budgetFilter: 'all',
    payoutFilter: 'paused',
    workbenchView: 'all',
  },
  {
    id: 'rejected',
    label: '已驳回',
    approvalFilter: 'rejected',
    budgetFilter: 'all',
    payoutFilter: 'all',
    workbenchView: 'all',
  },
];

type AdminTask = {
  id: number;
  title: string;
  description: string;
  reward_hashrate: number;
  type: string;
  link: string | null;
  sponsor_name: string | null;
  status: 'draft' | 'active' | 'paused' | 'archived';
  verification_type: 'server_verified' | 'link_redirect' | 'manual_review';
  cost_model: 'cpa' | 'fixed' | 'cpc';
  budget: number | null;
  unit_price: number | null;
  completion_count: number;
  completion_count_today: number;
  approval_status: 'pending' | 'approved' | 'rejected';
  approval_reviewed_at: string | null;
  approval_reason: string | null;
  approval_source: string;
  payout_status: 'live' | 'paused';
  payout_reviewed_at: string | null;
  payout_reason: string | null;
  payout_source: string;
  budget_status: 'untracked' | 'healthy' | 'low' | 'depleted';
  budget_status_reason: string;
  estimated_budget_spent: number | null;
  estimated_budget_remaining: number | null;
  claimability_status: string;
  claimability_reason: string;
  verification_mode: string;
};

type ApprovalDetail = {
  task: {
    id: number;
    title: string;
    type: string;
    link: string | null;
  };
  approval: {
    status: 'pending' | 'approved' | 'rejected';
    reviewed_at: string | null;
    reviewed_by: string | null;
    reason: string | null;
    source: string;
  };
  approval_history: Array<{
    status: 'pending' | 'approved' | 'rejected';
    previous_status: 'pending' | 'approved' | 'rejected' | null;
    reviewed_at: string;
    reviewed_by: string | null;
    reason: string | null;
  }>;
};

type PayoutTask = {
  id: number;
  title: string;
  description: string;
  type: string;
  link: string | null;
  sponsor_name: string | null;
  status: 'draft' | 'active' | 'paused' | 'archived';
  verification_type: 'server_verified' | 'link_redirect' | 'manual_review';
  cost_model: 'cpa' | 'fixed' | 'cpc';
  budget: number | null;
  unit_price: number | null;
  reward_hashrate: number;
  completion_count: number;
  completion_count_today: number;
  last_completed_at: string | null;
  approval_status: string;
  payout_status: 'live' | 'paused';
  payout_reason: string | null;
  payout_reviewed_at: string | null;
  payout_reviewed_by: string | null;
  payout_source: string;
  budget_status: 'untracked' | 'healthy' | 'low' | 'depleted';
  budget_status_reason: string;
  estimated_hashrate_issued: number;
  estimated_hashrate_issued_today: number;
  estimated_budget_spent: number | null;
  estimated_budget_remaining: number | null;
  payout_policy: {
    auto_budget_pause_applied: boolean;
    recommended_action: 'sync_budget_guard' | 'manual_resume_allowed' | 'manual_control';
  };
};

type MetricsOverview = {
  users: {
    total: number;
    free: number;
    pro: number;
    pro_conversion_rate: number;
  };
  tasks: {
    total: number;
    claimable_now: number;
    average_reward_hashrate: number;
    completions: {
      total: number;
      today: number;
      today_by_tier: {
        free: number;
        pro: number;
      };
    };
  };
  perk_usage: {
    boosted_task_quota_users: number;
    featured_leaderboard_users: number;
    second_level_referral_eligible_users: number;
    preferred_withdrawal_users: number;
    claim_cadence_tracked_users: number;
  };
  membership_policy: {
    free: {
      tier: string;
      daily_task_limit: number;
      claim_cadence_hours: number;
      referral_depth: number;
    };
    pro: {
      tier: string;
      daily_task_limit: number;
      claim_cadence_hours: number;
      referral_depth: number;
    };
  };
};

type MetricsGrowth = {
  users: {
    total: number;
    free: number;
    pro: number;
    pro_conversion_rate: number;
  };
  referrals: {
    total: number;
    today: number;
    referral_coverage_rate: number;
  };
  wallets: {
    total_bound: number;
    bound_today: number;
    wallet_binding_rate: number;
  };
  tasks: {
    total_completions: number;
    completions_today: number;
    users_with_completion: number;
  };
  activity: {
    active_device_users: number;
    active_devices: number;
    claim_cadence_tracked_users: number;
  };
};

type MetricsFinance = {
  revenue: {
    confirmed_upgrade_transactions: number;
    confirmed_upgrade_revenue: number;
  };
  withdrawals: {
    total: number;
    pending: number;
    completed: number;
    failed: number;
    refunded: number;
    gross_amount: number;
    actual_amount: number;
    fees: number;
  };
  commissions: {
    total_events: number;
    total_amount: number;
  };
  liabilities: {
    user_balances: number;
    unclaimed_device_earnings: number;
    total_exposure: number;
  };
};

type TasksResponse = {
  tasks: AdminTask[];
  workbench_summary: {
    total_tasks: number;
    pending_review_tasks: number;
    approved_tasks: number;
    rejected_tasks: number;
    payout_paused_tasks: number;
    budget_alert_tasks: number;
    budget_depleted_tasks: number;
  };
  filtered_summary: {
    total_tasks: number;
    pending_review_tasks: number;
    approved_tasks: number;
    rejected_tasks: number;
    payout_paused_tasks: number;
    budget_alert_tasks: number;
    budget_depleted_tasks: number;
  };
  pagination: {
    limit: number;
    offset: number;
    total_filtered: number;
    total_all: number;
    has_more: boolean;
    has_previous: boolean;
  };
  audience_summary: {
    free: {
      display_name: string;
      daily_task_limit: number;
      reward_multiplier: number;
    };
    pro: {
      display_name: string;
      daily_task_limit: number;
      reward_multiplier: number;
    };
  };
  schema_capabilities: {
    sponsor_fields_implemented: boolean;
    moderation_fields_implemented: boolean;
    budget_fields_implemented: boolean;
  };
};

type PayoutResponse = {
  tasks: PayoutTask[];
  policy_sync: {
    run_id: string;
    executed_at: string;
    trigger: 'cron' | 'admin';
    status: 'success' | 'error';
    error_message: string | null;
    total_tasks: number;
    depleted_budget_candidates: number;
    synced_budget_guard_pauses: number;
    synced_budget_guard_resumes: number;
    skipped_budget_not_depleted: number;
    skipped_resume_budget_not_healthy: number;
    skipped_already_budget_guard_paused: number;
    skipped_already_manually_paused: number;
  } | null;
  policy_sync_history: Array<{
    run_id: string;
    executed_at: string;
    trigger: 'cron' | 'admin';
    status: 'success' | 'error';
    error_message: string | null;
    total_tasks: number;
    depleted_budget_candidates: number;
    synced_budget_guard_pauses: number;
    synced_budget_guard_resumes: number;
    skipped_budget_not_depleted: number;
    skipped_resume_budget_not_healthy: number;
    skipped_already_budget_guard_paused: number;
    skipped_already_manually_paused: number;
  }>;
  policy_sync_runs: Array<{
    summary: {
      run_id: string;
      executed_at: string;
      trigger: 'cron' | 'admin';
      status: 'success' | 'error';
      error_message: string | null;
      total_tasks: number;
      depleted_budget_candidates: number;
      synced_budget_guard_pauses: number;
      synced_budget_guard_resumes: number;
      skipped_budget_not_depleted: number;
      skipped_resume_budget_not_healthy: number;
      skipped_already_budget_guard_paused: number;
      skipped_already_manually_paused: number;
    };
    outcomes: Array<{
      task_id: number;
      task_title: string;
      synced: boolean;
      action: string;
      message: string;
      budget_status: 'untracked' | 'healthy' | 'low' | 'depleted';
      budget_status_reason: string;
      estimated_budget_remaining: number | null;
      estimated_budget_spent: number | null;
      payout_status: 'live' | 'paused';
      payout_reason: string | null;
      payout_reviewed_at: string | null;
      payout_reviewed_by: string | null;
      payout_source: string;
    }>;
  }>;
  summary: {
    total_tasks: number;
    live_tasks: number;
    paused_tasks: number;
    depleted_budget_tasks: number;
    low_budget_tasks: number;
    total_estimated_hashrate_issued: number;
    total_estimated_hashrate_issued_today: number;
    total_estimated_budget_spent: number;
  };
};

type BatchActionApiPayload = {
  message?: string;
  summary?: {
    requested?: number;
    processed?: number;
    updated?: number;
    skipped?: number;
    missing?: number;
  };
  updated_tasks?: Array<{ id: number; title: string }>;
  missing_task_ids?: string[];
  reason_groups?: BatchActionReasonGroup[];
};

type OperatorHistoryEntry = {
  id: string;
  kind: BatchActionKind;
  title: string;
  status_label: string;
  requested_at: string;
  actor: string | null;
  message: string | null;
  summary: {
    requested: number;
    processed: number;
    updated: number;
    skipped: number;
    missing: number;
  };
  updated_tasks: Array<{ id: number; title: string }>;
  missing_task_ids: string[];
  reason_groups: BatchActionReasonGroup[];
};

type OperatorHistoryResponse = {
  history: OperatorHistoryEntry[];
  summary: {
    total_entries: number;
    by_kind: Record<BatchActionKind, number>;
    health: {
      durable_supported: boolean;
      durable_entries: number;
      cache_entries: number;
      merged_entries: number;
      cache_only_entries: number;
      mirrored_entries: number;
      durable_coverage_rate: number;
      latest_cache_only_requested_at: string | null;
      migration_state: 'durable_unavailable' | 'cache_only' | 'mixed' | 'mirrored';
    };
    repair_runs: {
      latest: {
        run_id: string;
        executed_at: string;
        trigger: 'cron' | 'admin';
        status: 'success' | 'error';
        error_message: string | null;
        durable_supported: boolean;
        attempted: number;
        repaired: number;
        skipped: number;
        failed: number;
        latest_repaired_requested_at: string | null;
      } | null;
      history: Array<{
        run_id: string;
        executed_at: string;
        trigger: 'cron' | 'admin';
        status: 'success' | 'error';
        error_message: string | null;
        durable_supported: boolean;
        attempted: number;
        repaired: number;
        skipped: number;
        failed: number;
        latest_repaired_requested_at: string | null;
      }>;
      storage: {
        durable_supported: boolean;
        durable_entries: number;
        cache_entries: number;
        mode: 'durable_unavailable' | 'cache_only' | 'mixed' | 'mirrored';
      };
      observability: {
        total_entries: number;
        success_entries: number;
        error_entries: number;
        latest_success_at: string | null;
        latest_error_at: string | null;
        latest_error_message: string | null;
        recent_failures: Array<{
          run_id: string;
          executed_at: string;
          trigger: 'cron' | 'admin';
          status: 'success' | 'error';
          error_message: string | null;
          durable_supported: boolean;
          attempted: number;
          repaired: number;
          skipped: number;
          failed: number;
          latest_repaired_requested_at: string | null;
        }>;
      };
    };
    job_runs: {
      durable_supported: boolean;
      total_entries: number;
      job_keys: string[];
      latest: {
        run_id: string;
        job_key: string;
        executed_at: string;
        trigger: string;
        status: string;
        error_message: string | null;
        durable_supported: boolean;
        attempted: number;
        repaired: number;
        skipped: number;
        failed: number;
        latest_repaired_requested_at: string | null;
      } | null;
      recent: Array<{
        run_id: string;
        job_key: string;
        executed_at: string;
        trigger: string;
        status: string;
        error_message: string | null;
        durable_supported: boolean;
        attempted: number;
        repaired: number;
        skipped: number;
        failed: number;
        latest_repaired_requested_at: string | null;
      }>;
      by_job_key: Array<{
        job_key: string;
        total_entries: number;
        success_entries: number;
        error_entries: number;
        recent_window_entries: number;
        recent_window_error_entries: number;
        recent_window_success_entries: number;
        previous_window_entries: number;
        previous_window_error_entries: number;
        long_window_entries: number;
        long_window_error_entries: number;
        long_window_error_rate: number;
        recurring_incident_count: number;
        recovery_flap_count: number;
        retention_state: 'stable' | 'watch' | 'flapping';
        error_trend: 'improving' | 'steady' | 'worsening' | 'insufficient';
        latest_executed_at: string | null;
        latest_success_at: string | null;
        latest_recovery_at: string | null;
        latest_recovery_duration_minutes: number | null;
        latest_status: string | null;
        latest_trigger: string | null;
        latest_error_at: string | null;
        latest_error_message: string | null;
        consecutive_error_count: number;
        needs_attention: boolean;
        backlog_state: 'clear' | 'active' | 'recovered';
        retry_pressure_level: 'low' | 'elevated' | 'high';
        alert_level: 'healthy' | 'warning' | 'critical';
        escalation_priority_score: number;
        escalation_priority_tier: 'urgent' | 'high' | 'medium' | 'low';
      }>;
      observability: {
        success_entries: number;
        error_entries: number;
        recent_window_total_entries: number;
        recent_window_error_entries: number;
        recent_window_error_rate: number;
        long_window_total_entries: number;
        long_window_error_entries: number;
        long_window_error_rate: number;
        improving_job_count: number;
        improving_job_keys: string[];
        worsening_job_count: number;
        worsening_job_keys: string[];
        flapping_job_count: number;
        flapping_job_keys: string[];
        watch_job_count: number;
        watch_job_keys: string[];
        recurring_incident_job_count: number;
        recurring_incident_job_keys: string[];
        attention_job_count: number;
        healthy_job_count: number;
        warning_job_count: number;
        critical_job_count: number;
        backlog_job_count: number;
        oldest_backlog_error_at: string | null;
        recovered_job_count: number;
        recovered_job_keys: string[];
        slow_recovery_job_count: number;
        slow_recovery_job_keys: string[];
        critical_recovery_job_count: number;
        critical_recovery_job_keys: string[];
        urgent_job_count: number;
        urgent_job_keys: string[];
        high_priority_job_count: number;
        high_priority_job_keys: string[];
        top_priority_job_key: string | null;
        prioritized_job_keys: string[];
        top_retention_job_key: string | null;
        retention_priority_job_keys: string[];
        longest_recovery_job_key: string | null;
        longest_recovery_duration_minutes: number | null;
        retry_hotspot_job_count: number;
        retry_hotspot_job_keys: string[];
        attention_job_keys: string[];
        escalation_job_keys: string[];
        latest_success_at: string | null;
        latest_error_at: string | null;
        latest_error_message: string | null;
        recent_failures: Array<{
          run_id: string;
          job_key: string;
          executed_at: string;
          trigger: string;
          status: string;
          error_message: string | null;
          durable_supported: boolean;
          attempted: number;
          repaired: number;
          skipped: number;
          failed: number;
          latest_repaired_requested_at: string | null;
        }>;
      };
    };
  };
};

type OperatorHistoryRepairResponse = {
  success: boolean;
  action: 'repair_durable_audit';
  message?: string;
  repair: {
    durable_supported: boolean;
    attempted: number;
    repaired: number;
    skipped: number;
    failed: number;
    latest_repaired_requested_at: string | null;
    health: OperatorHistoryResponse['summary']['health'];
  };
  repair_run: OperatorHistoryResponse['summary']['repair_runs']['latest'];
};

const TOKEN_STORAGE_KEY = 'depin_admin_token';
const TASK_VIEW_STORAGE_KEY = 'depin_admin_task_views';

const pageStyle: React.CSSProperties = {
  minHeight: '100vh',
  background: '#050505',
  color: '#f5f5f5',
  padding: '24px',
  fontFamily: 'Arial, Helvetica, sans-serif',
};

const panelStyle: React.CSSProperties = {
  background: '#101010',
  border: '1px solid #232323',
  borderRadius: '16px',
  padding: '16px',
  boxShadow: '0 16px 48px rgba(0, 0, 0, 0.25)',
};

const sectionTitleStyle: React.CSSProperties = {
  margin: '0 0 12px 0',
  fontSize: '1rem',
  fontWeight: 700,
  color: '#ffffff',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  marginBottom: '6px',
  fontSize: '0.78rem',
  color: '#a3a3a3',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: '#0b0b0b',
  color: '#f5f5f5',
  border: '1px solid #2f2f2f',
  borderRadius: '10px',
  padding: '12px',
  fontSize: '0.9rem',
  boxSizing: 'border-box',
};

const smallButtonStyle: React.CSSProperties = {
  background: '#1c1c1c',
  color: '#f5f5f5',
  border: '1px solid #353535',
  borderRadius: '10px',
  padding: '10px 12px',
  cursor: 'pointer',
  fontSize: '0.82rem',
};

function formatDateTime(value: string | null | undefined): string {
  if (!value) {
    return '-';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString('zh-CN', { hour12: false });
}

function formatRate(value: number | null | undefined): string {
  return `${Number(value || 0).toFixed(2)}%`;
}

function formatDurationMinutes(value: number | null | undefined): string {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return '-';
  }

  if (value < 60) {
    return `${value} 分钟`;
  }

  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  return minutes > 0 ? `${hours} 小时 ${minutes} 分钟` : `${hours} 小时`;
}

function formatTonLike(value: number | null | undefined): string {
  return Number(value || 0).toFixed(4);
}

function extractErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === 'object') {
    const error = (payload as { error?: unknown }).error;
    const message = (payload as { message?: unknown }).message;
    if (typeof error === 'string' && error.trim()) {
      return error;
    }
    if (typeof message === 'string' && message.trim()) {
      return message;
    }
  }

  return fallback;
}

function normalizeSearchValue(value: string): string {
  return value.trim().toLowerCase();
}

function buildSelectedTaskPoolEntry(task: Pick<AdminTask, 'id' | 'title' | 'approval_status' | 'payout_status' | 'budget_status'>): SelectedTaskPoolEntry {
  return {
    id: task.id,
    title: task.title,
    approval_status: task.approval_status,
    payout_status: task.payout_status,
    budget_status: task.budget_status,
    added_at: new Date().toISOString(),
  };
}

function getSelectedTaskPoolRiskScore(task: Pick<SelectedTaskPoolEntry, 'approval_status' | 'payout_status' | 'budget_status'>): number {
  let score = 0;
  if (task.budget_status === 'depleted') score += 50;
  if (task.budget_status === 'low') score += 30;
  if (task.payout_status === 'paused') score += 20;
  if (task.approval_status === 'pending') score += 10;
  if (task.approval_status === 'rejected') score += 5;
  return score;
}

function getPoolBadgeStyle(kind: 'approval' | 'payout' | 'budget', value: string): React.CSSProperties {
  const base: React.CSSProperties = {
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: '999px',
    fontSize: '0.72rem',
    border: '1px solid transparent',
  };

  if (kind === 'budget') {
    if (value === 'depleted') return { ...base, color: '#fecaca', background: '#450a0a', borderColor: '#7f1d1d' };
    if (value === 'low') return { ...base, color: '#fde68a', background: '#451a03', borderColor: '#92400e' };
    if (value === 'healthy') return { ...base, color: '#bbf7d0', background: '#052e16', borderColor: '#166534' };
    return { ...base, color: '#d1d5db', background: '#111827', borderColor: '#374151' };
  }

  if (kind === 'payout') {
    if (value === 'paused') return { ...base, color: '#e9d5ff', background: '#3b0764', borderColor: '#6b21a8' };
    return { ...base, color: '#bbf7d0', background: '#052e16', borderColor: '#166534' };
  }

  if (value === 'pending') return { ...base, color: '#fde68a', background: '#451a03', borderColor: '#92400e' };
  if (value === 'rejected') return { ...base, color: '#fecaca', background: '#450a0a', borderColor: '#7f1d1d' };
  return { ...base, color: '#bfdbfe', background: '#172554', borderColor: '#1d4ed8' };
}

function getBatchReasonGroupStyle(kind: BatchActionReasonGroup['kind']): React.CSSProperties {
  if (kind === 'success') {
    return {
      background: '#052e16',
      border: '1px solid #166534',
      color: '#bbf7d0',
    };
  }
  if (kind === 'missing') {
    return {
      background: '#450a0a',
      border: '1px solid #7f1d1d',
      color: '#fecaca',
    };
  }
  return {
    background: '#1f2937',
    border: '1px solid #374151',
    color: '#e5e7eb',
  };
}

function getDefaultBatchSuccessLabel(kind: BatchActionResult['kind'], statusLabel: string): string {
  if (kind === 'approval') {
    return `审核已更新为 ${statusLabel}`;
  }
  if (kind === 'payout') {
    return `发放已更新为 ${statusLabel}`;
  }
  if (kind === 'budget_alert_guard') {
    return '预算告警任务已处理';
  }
  return '预算守卫任务已处理';
}

function getOperatorHistoryKindLabel(kind: BatchActionKind): string {
  if (kind === 'approval') {
    return '审核';
  }
  if (kind === 'payout') {
    return '发放';
  }
  if (kind === 'budget_alert_guard') {
    return '预算告警';
  }
  return '预算守卫';
}

function getOperatorHistoryMigrationStateLabel(state: OperatorHistoryResponse['summary']['health']['migration_state']): string {
  if (state === 'mirrored') {
    return '已镜像';
  }
  if (state === 'mixed') {
    return '迁移中';
  }
  if (state === 'cache_only') {
    return '仅 cache';
  }
  return 'durable 不可用';
}

function getAdminJobKeyLabel(jobKey: string): string {
  if (jobKey === 'operator_history_repair') {
    return '运营历史修复';
  }
  return jobKey;
}

function getRetentionStateLabel(state: 'stable' | 'watch' | 'flapping'): string {
  if (state === 'flapping') {
    return '抖动';
  }
  if (state === 'watch') {
    return '观察';
  }
  return '稳定';
}

function collectTasksFromHistoryGroups(groups: BatchActionReasonGroup[]): Array<{ id: number; title: string }> {
  const taskMap = new Map<number, { id: number; title: string }>();
  groups.forEach((group) => {
    (group.tasks || []).forEach((task) => {
      if (!Number.isFinite(task.id) || task.id <= 0 || taskMap.has(task.id)) {
        return;
      }
      taskMap.set(task.id, { id: task.id, title: task.title });
    });
  });
  return Array.from(taskMap.values());
}

function collectTasksFromHistoryEntry(entry: Pick<OperatorHistoryEntry, 'reason_groups' | 'updated_tasks'>): Array<{ id: number; title: string }> {
  const taskMap = new Map<number, { id: number; title: string }>();
  collectTasksFromHistoryGroups(entry.reason_groups || []).forEach((task) => {
    taskMap.set(task.id, task);
  });
  (entry.updated_tasks || []).forEach((task) => {
    if (!Number.isFinite(task.id) || task.id <= 0 || taskMap.has(task.id)) {
      return;
    }
    taskMap.set(task.id, { id: task.id, title: task.title });
  });
  return Array.from(taskMap.values());
}

function normalizeBatchReasonGroups(input: {
  kind: BatchActionResult['kind'];
  statusLabel: string;
  reason_groups?: BatchActionReasonGroup[];
  updated_tasks?: Array<{ id: number; title: string }>;
  missing_task_ids?: string[];
}): BatchActionReasonGroup[] {
  const groups = (input.reason_groups || []).map((group) => ({
    code: group.code,
    label: group.label,
    kind: group.kind,
    count: group.count || group.tasks.length,
    tasks: group.tasks || [],
  }));

  if (!groups.some((group) => group.kind === 'success') && (input.updated_tasks || []).length) {
    groups.unshift({
      code: 'updated_tasks',
      label: getDefaultBatchSuccessLabel(input.kind, input.statusLabel),
      kind: 'success',
      count: (input.updated_tasks || []).length,
      tasks: input.updated_tasks || [],
    });
  }

  if (!groups.some((group) => group.code === 'missing_task' && group.kind === 'missing') && (input.missing_task_ids || []).length) {
    groups.push({
      code: 'missing_task',
      label: '任务不存在',
      kind: 'missing',
      count: (input.missing_task_ids || []).length,
      tasks: (input.missing_task_ids || []).map((id) => ({
        id: Number(id),
        title: `任务 #${id}`,
      })),
    });
  }

  return groups;
}

function buildAdminTasksQueryString(input: {
  search?: string;
  approvalFilter?: TaskApprovalFilter;
  budgetFilter?: TaskBudgetFilter;
  payoutFilter?: TaskPayoutFilter;
  workbenchView?: TaskWorkbenchView;
  taskIds?: number[];
  limit: number;
  offset: number;
}): string {
  const params = new URLSearchParams();
  const search = normalizeSearchValue(input.search || '');
  if (search) {
    params.set('search', search);
  }
  if ((input.workbenchView || 'all') === 'selected') {
    params.set('task_ids', (input.taskIds || []).join(','));
  }
  if (input.workbenchView && input.workbenchView !== 'all' && input.workbenchView !== 'selected') {
    params.set('workbench_view', input.workbenchView);
  }
  if (input.approvalFilter && input.approvalFilter !== 'all') {
    params.set('approval_status', input.approvalFilter);
  }
  if (input.payoutFilter && input.payoutFilter !== 'all') {
    params.set('payout_status', input.payoutFilter);
  }
  if (input.budgetFilter && input.budgetFilter !== 'all') {
    params.set('budget_status', input.budgetFilter);
  }
  params.set('limit', String(input.limit));
  params.set('offset', String(input.offset));
  return params.toString();
}

function parseSavedTaskViews(rawValue: string | null): SavedTaskView[] {
  if (!rawValue) {
    return [];
  }
  try {
    const parsed = JSON.parse(rawValue);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is SavedTaskView => {
      if (!item || typeof item !== 'object') {
        return false;
      }
      const view = item as Record<string, unknown>;
      return typeof view.id === 'string'
        && typeof view.name === 'string'
        && typeof view.search === 'string'
        && (view.approvalFilter === 'all' || view.approvalFilter === 'pending' || view.approvalFilter === 'approved' || view.approvalFilter === 'rejected')
        && (view.budgetFilter === 'all' || view.budgetFilter === 'untracked' || view.budgetFilter === 'healthy' || view.budgetFilter === 'low' || view.budgetFilter === 'depleted' || view.budgetFilter === 'alert_only')
        && (view.payoutFilter === 'all' || view.payoutFilter === 'live' || view.payoutFilter === 'paused')
        && (view.workbenchView === 'all' || view.workbenchView === 'pending_review' || view.workbenchView === 'budget_alerts');
    });
  } catch {
    return [];
  }
}

export default function AdminPage() {
  const [adminToken, setAdminToken] = useState('');
  const [apiState, setApiState] = useState<ApiState>('idle');
  const [pageError, setPageError] = useState('');
  const [flashMessage, setFlashMessage] = useState('');

  const [overview, setOverview] = useState<MetricsOverview | null>(null);
  const [growth, setGrowth] = useState<MetricsGrowth | null>(null);
  const [finance, setFinance] = useState<MetricsFinance | null>(null);
  const [tasksResponse, setTasksResponse] = useState<TasksResponse | null>(null);
  const [payoutResponse, setPayoutResponse] = useState<PayoutResponse | null>(null);
  const [operatorHistoryResponse, setOperatorHistoryResponse] = useState<OperatorHistoryResponse | null>(null);
  const [approvalDetail, setApprovalDetail] = useState<ApprovalDetail | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [selectedTaskPool, setSelectedTaskPool] = useState<SelectedTaskPoolEntry[]>([]);
  const [selectedTaskPoolSort, setSelectedTaskPoolSort] = useState<SelectedTaskPoolSort>('risk');
  const [operatorHistoryKindFilter, setOperatorHistoryKindFilter] = useState<OperatorHistoryFilter>('all');
  const [taskSearch, setTaskSearch] = useState('');
  const [taskApprovalFilter, setTaskApprovalFilter] = useState<TaskApprovalFilter>('all');
  const [taskBudgetFilter, setTaskBudgetFilter] = useState<TaskBudgetFilter>('all');
  const [taskPayoutFilter, setTaskPayoutFilter] = useState<TaskPayoutFilter>('all');
  const [taskWorkbenchView, setTaskWorkbenchView] = useState<TaskWorkbenchView>('all');
  const [tasksPageOffset, setTasksPageOffset] = useState(0);
  const [tasksPageLimit, setTasksPageLimit] = useState(12);
  const [savedTaskViews, setSavedTaskViews] = useState<SavedTaskView[]>([]);
  const [taskViewDraftName, setTaskViewDraftName] = useState('');
  const [lastBatchActionResult, setLastBatchActionResult] = useState<BatchActionResult | null>(null);

  const [createForm, setCreateForm] = useState({
    title: '',
    description: '',
    sponsor_name: '',
    link: '',
    type: 'internal',
    status: 'draft',
    verification_type: 'server_verified',
    cost_model: 'cpa',
    budget: '',
    unit_price: '',
    reward_hashrate: '0.5',
  });
  const [createPending, setCreatePending] = useState(false);

  const [approvalForm, setApprovalForm] = useState({
    status: 'approved',
    reason: '',
  });
  const [approvalPending, setApprovalPending] = useState(false);
  const [bulkApprovalPending, setBulkApprovalPending] = useState(false);

  const [payoutForm, setPayoutForm] = useState({
    status: 'live',
    reason: '',
  });
  const [payoutPending, setPayoutPending] = useState(false);
  const [budgetSyncPending, setBudgetSyncPending] = useState(false);
  const [fullPolicySyncPending, setFullPolicySyncPending] = useState(false);
  const [bulkPayoutPending, setBulkPayoutPending] = useState(false);
  const [bulkGuardPending, setBulkGuardPending] = useState(false);
  const [budgetAlertsGuardPending, setBudgetAlertsGuardPending] = useState(false);
  const [poolRiskGuardPending, setPoolRiskGuardPending] = useState(false);
  const [operatorHistoryRepairPending, setOperatorHistoryRepairPending] = useState(false);

  useEffect(() => {
    const storedToken = window.sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
    if (storedToken) {
      setAdminToken(storedToken);
    }
    // Drop legacy persistent token storage once the session model is active.
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    setSavedTaskViews(parseSavedTaskViews(window.localStorage.getItem(TASK_VIEW_STORAGE_KEY)));
  }, []);

  useEffect(() => {
    if (!flashMessage) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setFlashMessage('');
    }, 2500);

    return () => window.clearTimeout(timer);
  }, [flashMessage]);

  const apiFetch = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const token = adminToken.trim();
    if (!token) {
      throw new Error('请先输入 Admin Token');
    }

    const response = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init?.headers || {}),
      },
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(extractErrorMessage(payload, `请求失败: ${response.status}`));
    }

    return payload as T;
  }, [adminToken]);

  const refreshApprovalDetail = useCallback(async (taskId: number) => {
    const detail = await apiFetch<ApprovalDetail>(`/api/admin/task-approvals?task_id=${taskId}`);
    setApprovalDetail(detail);
    setSelectedTaskId(taskId);
    setApprovalForm((current) => ({
      ...current,
      status: detail.approval.status === 'rejected' ? 'rejected' : detail.approval.status,
      reason: detail.approval.reason || '',
    }));
  }, [apiFetch]);

  const buildTasksQueryString = useCallback(() => {
    return buildAdminTasksQueryString({
      search: taskSearch,
      approvalFilter: taskApprovalFilter,
      budgetFilter: taskBudgetFilter,
      payoutFilter: taskPayoutFilter,
      workbenchView: taskWorkbenchView,
      taskIds: selectedTaskPool.map((task) => task.id),
      limit: tasksPageLimit,
      offset: tasksPageOffset,
    });
  }, [
    selectedTaskPool,
    taskApprovalFilter,
    taskBudgetFilter,
    taskPayoutFilter,
    taskSearch,
    taskWorkbenchView,
    tasksPageLimit,
    tasksPageOffset,
  ]);

  const refreshDashboard = useCallback(async (taskIdToRefresh?: number | null) => {
    setApiState('loading');
    setPageError('');

    try {
      const tasksQuery = buildTasksQueryString();
      const [
        overviewPayload,
        growthPayload,
        financePayload,
        tasksPayload,
        payoutPayload,
        operatorHistoryPayload,
      ] = await Promise.all([
        apiFetch<MetricsOverview>('/api/admin/metrics-overview'),
        apiFetch<MetricsGrowth>('/api/admin/metrics-growth'),
        apiFetch<MetricsFinance>('/api/admin/metrics-finance'),
        apiFetch<TasksResponse>(`/api/admin/tasks${tasksQuery ? `?${tasksQuery}` : ''}`),
        apiFetch<PayoutResponse>('/api/admin/task-payouts'),
        apiFetch<OperatorHistoryResponse>('/api/admin/operator-history'),
      ]);

      setOverview(overviewPayload);
      setGrowth(growthPayload);
      setFinance(financePayload);
      setTasksResponse(tasksPayload);
      setPayoutResponse(payoutPayload);
      setOperatorHistoryResponse(operatorHistoryPayload);

      const targetTaskId = taskIdToRefresh ?? selectedTaskId;
      if (targetTaskId) {
        await refreshApprovalDetail(targetTaskId);
      } else {
        setApprovalDetail(null);
      }

      setApiState('ready');
    } catch (error) {
      setApiState('error');
      setPageError(error instanceof Error ? error.message : '后台数据加载失败');
    }
  }, [apiFetch, buildTasksQueryString, refreshApprovalDetail, selectedTaskId]);

  const selectedTask = useMemo(() => {
    return tasksResponse?.tasks.find((task) => task.id === selectedTaskId) || null;
  }, [selectedTaskId, tasksResponse]);

  const selectedPayoutTask = useMemo(() => {
    return payoutResponse?.tasks.find((task) => task.id === selectedTaskId) || null;
  }, [payoutResponse, selectedTaskId]);

  const selectedBulkTasks = useMemo(() => {
    const tasks = [...selectedTaskPool];
    if (selectedTaskPoolSort === 'latest') {
      return tasks.sort((a, b) => new Date(b.added_at).getTime() - new Date(a.added_at).getTime());
    }
    if (selectedTaskPoolSort === 'approval') {
      const approvalRank = { pending: 0, rejected: 1, approved: 2 } as const;
      return tasks.sort((a, b) => {
        const approvalDiff = approvalRank[a.approval_status] - approvalRank[b.approval_status];
        if (approvalDiff !== 0) {
          return approvalDiff;
        }
        return getSelectedTaskPoolRiskScore(b) - getSelectedTaskPoolRiskScore(a);
      });
    }
    return tasks.sort((a, b) => {
      const scoreDiff = getSelectedTaskPoolRiskScore(b) - getSelectedTaskPoolRiskScore(a);
      if (scoreDiff !== 0) {
        return scoreDiff;
      }
      return new Date(b.added_at).getTime() - new Date(a.added_at).getTime();
    });
  }, [selectedTaskPool, selectedTaskPoolSort]);

  const bulkSelectedTaskIds = useMemo(() => {
    return selectedTaskPool.map((task) => task.id);
  }, [selectedTaskPool]);

  const selectedTaskPoolSummary = useMemo(() => {
    const riskTaskIds = selectedTaskPool
      .filter((task) => getSelectedTaskPoolRiskScore(task) > 0)
      .map((task) => task.id);
    const budgetRiskTaskIds = selectedTaskPool
      .filter((task) => task.budget_status === 'low' || task.budget_status === 'depleted')
      .map((task) => task.id);
    return {
      total: selectedTaskPool.length,
      pending: selectedTaskPool.filter((task) => task.approval_status === 'pending').length,
      approved: selectedTaskPool.filter((task) => task.approval_status === 'approved').length,
      rejected: selectedTaskPool.filter((task) => task.approval_status === 'rejected').length,
      payoutPaused: selectedTaskPool.filter((task) => task.payout_status === 'paused').length,
      budgetLow: selectedTaskPool.filter((task) => task.budget_status === 'low').length,
      budgetDepleted: selectedTaskPool.filter((task) => task.budget_status === 'depleted').length,
      riskyTaskIds: riskTaskIds,
      budgetRiskTaskIds,
      healthy: selectedTaskPool.length - riskTaskIds.length,
    };
  }, [selectedTaskPool]);

  const pendingTaskIdsOnPage = useMemo(() => {
    return (tasksResponse?.tasks || [])
      .filter((task) => task.approval_status === 'pending')
      .map((task) => task.id);
  }, [tasksResponse]);

  useEffect(() => {
    if (!tasksResponse?.tasks?.length) {
      return;
    }

    // Keep pool labels/statuses fresh when a selected task is visible on the current page.
    setSelectedTaskPool((current) => {
      const pageMap = new Map((tasksResponse.tasks || []).map((task) => [task.id, task] as const));
      let changed = false;
      const next = current.map((entry) => {
        const task = pageMap.get(entry.id);
        if (!task) {
          return entry;
        }
        const title = task.title;
        const approval_status = task.approval_status;
        const payout_status = task.payout_status;
        const budget_status = task.budget_status;
        if (
          title === entry.title
          && approval_status === entry.approval_status
          && payout_status === entry.payout_status
          && budget_status === entry.budget_status
        ) {
          return entry;
        }
        changed = true;
        return {
          ...entry,
          title,
          approval_status,
          payout_status,
          budget_status,
        };
      });
      return changed ? next : current;
    });
  }, [tasksResponse]);

  const latestPolicyRun = payoutResponse?.policy_sync_runs?.[0] || null;

  const filteredOperatorHistory = useMemo(() => {
    const history = operatorHistoryResponse?.history || [];
    if (operatorHistoryKindFilter === 'all') {
      return history;
    }
    return history.filter((entry) => entry.kind === operatorHistoryKindFilter);
  }, [operatorHistoryKindFilter, operatorHistoryResponse]);

  const longRetentionKillboardJobs = useMemo(() => {
    const jobs = operatorHistoryResponse?.summary.job_runs.by_job_key || [];
    const jobMap = new Map(jobs.map((job) => [job.job_key, job]));
    return (operatorHistoryResponse?.summary.job_runs.observability.retention_priority_job_keys || [])
      .map((jobKey) => jobMap.get(jobKey))
      .filter((job): job is NonNullable<typeof job> => Boolean(job));
  }, [operatorHistoryResponse]);

  const refreshTasksOnly = useCallback(async () => {
    const query = buildTasksQueryString();
    const tasksPayload = await apiFetch<TasksResponse>(`/api/admin/tasks${query ? `?${query}` : ''}`);
    setTasksResponse(tasksPayload);
  }, [apiFetch, buildTasksQueryString]);

  const fetchTasksByIds = useCallback(async (taskIds: number[]): Promise<AdminTask[]> => {
    const uniqueTaskIds = Array.from(new Set(taskIds.filter((taskId) => Number.isFinite(taskId) && taskId > 0)));
    if (!uniqueTaskIds.length) {
      return [];
    }

    const fetchedTasks: AdminTask[] = [];
    for (let index = 0; index < uniqueTaskIds.length; index += 100) {
      const chunk = uniqueTaskIds.slice(index, index + 100);
      const query = buildAdminTasksQueryString({
        workbenchView: 'selected',
        taskIds: chunk,
        limit: chunk.length,
        offset: 0,
      });
      const payload = await apiFetch<TasksResponse>(`/api/admin/tasks?${query}`);
      fetchedTasks.push(...payload.tasks);
    }

    const taskMap = new Map<number, AdminTask>();
    fetchedTasks.forEach((task) => {
      taskMap.set(task.id, task);
    });
    return uniqueTaskIds
      .map((taskId) => taskMap.get(taskId))
      .filter((task): task is AdminTask => Boolean(task));
  }, [apiFetch]);

  const mergeTasksIntoSelectionPool = useCallback((tasks: Array<Pick<AdminTask, 'id' | 'title' | 'approval_status' | 'payout_status' | 'budget_status'>>) => {
    let addedCount = 0;
    let refreshedCount = 0;

    setSelectedTaskPool((current) => {
      const next = [...current];
      const currentIndexById = new Map(current.map((entry, index) => [entry.id, index] as const));

      tasks.forEach((task) => {
        const nextEntry = buildSelectedTaskPoolEntry(task);
        const existingIndex = currentIndexById.get(task.id);
        if (existingIndex == null) {
          next.push(nextEntry);
          addedCount += 1;
          return;
        }

        const existingEntry = current[existingIndex];
        if (
          existingEntry.title === nextEntry.title
          && existingEntry.approval_status === nextEntry.approval_status
          && existingEntry.payout_status === nextEntry.payout_status
          && existingEntry.budget_status === nextEntry.budget_status
        ) {
          return;
        }

        next[existingIndex] = {
          ...existingEntry,
          title: nextEntry.title,
          approval_status: nextEntry.approval_status,
          payout_status: nextEntry.payout_status,
          budget_status: nextEntry.budget_status,
        };
        refreshedCount += 1;
      });

      return addedCount || refreshedCount ? next : current;
    });

    return { addedCount, refreshedCount };
  }, []);

  const upsertTaskIntoVisibleList = useCallback((task: AdminTask) => {
    setTasksResponse((current) => {
      if (!current) {
        return current;
      }

      const existingIndex = current.tasks.findIndex((entry) => entry.id === task.id);
      if (existingIndex === -1) {
        return {
          ...current,
          tasks: [task, ...current.tasks],
        };
      }

      const nextTasks = [...current.tasks];
      nextTasks[existingIndex] = task;
      return {
        ...current,
        tasks: nextTasks,
      };
    });
  }, []);

  const handlePersistToken = () => {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, adminToken.trim());
    setFlashMessage('Token 已保存在当前会话 (关闭浏览器后失效)');
  };

  const persistSavedTaskViews = useCallback((views: SavedTaskView[]) => {
    setSavedTaskViews(views);
    window.localStorage.setItem(TASK_VIEW_STORAGE_KEY, JSON.stringify(views));
  }, []);

  const handleRefresh = async () => {
    await refreshDashboard();
  };

  const recordBatchActionResult = useCallback((payload: {
    kind: BatchActionResult['kind'];
    title: string;
    statusLabel: string;
    summary?: { requested?: number; processed?: number; updated?: number; skipped?: number; missing?: number };
    updated_tasks?: Array<{ id: number; title: string }>;
    missing_task_ids?: string[];
    reason_groups?: BatchActionReasonGroup[];
  }) => {
    const reasonGroups = normalizeBatchReasonGroups({
      kind: payload.kind,
      statusLabel: payload.statusLabel,
      reason_groups: payload.reason_groups,
      updated_tasks: payload.updated_tasks,
      missing_task_ids: payload.missing_task_ids,
    });
    setLastBatchActionResult({
      kind: payload.kind,
      title: payload.title,
      statusLabel: payload.statusLabel,
      requested: payload.summary?.requested || 0,
      processed: payload.summary?.processed || ((payload.summary?.updated || 0) + (payload.summary?.skipped || 0)),
      updated: payload.summary?.updated || 0,
      skipped: payload.summary?.skipped || 0,
      missing: payload.summary?.missing || 0,
      updatedTasks: payload.updated_tasks || [],
      missingTaskIds: payload.missing_task_ids || [],
      reasonGroups,
      requestedAt: new Date().toISOString(),
    });
  }, []);

  const applyQuickTaskView = useCallback((preset: {
    search?: string;
    approvalFilter: TaskApprovalFilter;
    budgetFilter: TaskBudgetFilter;
    payoutFilter: TaskPayoutFilter;
    workbenchView: SavedTaskWorkbenchView;
  }) => {
    setTaskSearch(preset.search || '');
    setTaskApprovalFilter(preset.approvalFilter);
    setTaskBudgetFilter(preset.budgetFilter);
    setTaskPayoutFilter(preset.payoutFilter);
    setTaskWorkbenchView(preset.workbenchView);
    setTasksPageOffset(0);
  }, []);

  const openTaskForReview = useCallback((task: AdminTask) => {
    setPayoutForm({
      status: task.payout_status,
      reason: task.payout_reason || '',
    });
    refreshApprovalDetail(task.id).catch((error: unknown) => {
      setPageError(error instanceof Error ? error.message : '读取任务审核详情失败');
    });
  }, [refreshApprovalDetail]);

  const toggleBulkTaskSelection = useCallback((task: Pick<AdminTask, 'id' | 'title' | 'approval_status' | 'payout_status' | 'budget_status'>) => {
    setSelectedTaskPool((current) => (
      current.some((entry) => entry.id === task.id)
        ? current.filter((entry) => entry.id !== task.id)
        : [...current, buildSelectedTaskPoolEntry(task)]
    ));
  }, []);

  const clearBulkTaskSelection = useCallback(() => {
    setSelectedTaskPool([]);
  }, []);

  const removeSelectedTaskFromPool = useCallback((taskId: number) => {
    setSelectedTaskPool((current) => current.filter((entry) => entry.id !== taskId));
  }, []);

  const selectAllPendingTasksOnPage = useCallback(() => {
    setSelectedTaskPool((current) => {
      const next = [...current];
      const existingIds = new Set(current.map((entry) => entry.id));
      (tasksResponse?.tasks || [])
        .filter((task) => pendingTaskIdsOnPage.includes(task.id))
        .forEach((task) => {
          if (!existingIds.has(task.id)) {
            existingIds.add(task.id);
            next.push(buildSelectedTaskPoolEntry(task));
          }
        });
      return next;
    });
  }, [pendingTaskIdsOnPage, tasksResponse]);

  const addVisibleTasksToSelection = useCallback(() => {
    setSelectedTaskPool((current) => {
      const next = [...current];
      const existingIds = new Set(current.map((entry) => entry.id));
      (tasksResponse?.tasks || []).forEach((task) => {
        if (!existingIds.has(task.id)) {
          existingIds.add(task.id);
          next.push(buildSelectedTaskPoolEntry(task));
        }
      });
      return next;
    });
  }, [tasksResponse]);

  const removeVisibleTasksFromSelection = useCallback(() => {
    const visibleIds = new Set((tasksResponse?.tasks || []).map((task) => task.id));
    setSelectedTaskPool((current) => current.filter((entry) => !visibleIds.has(entry.id)));
  }, [tasksResponse]);

  const openSelectedPoolTask = useCallback(async (taskId: number) => {
    const currentTask = (tasksResponse?.tasks || []).find((task) => task.id === taskId);
    if (currentTask) {
      openTaskForReview(currentTask);
      return;
    }

    try {
      const query = buildAdminTasksQueryString({
        workbenchView: 'selected',
        taskIds: [taskId],
        limit: 1,
        offset: 0,
      });
      const payload = await apiFetch<TasksResponse>(`/api/admin/tasks?${query}`);
      const targetTask = payload.tasks[0];
      if (!targetTask) {
        setPageError(`任务 #${taskId} 当前无法打开，可能已不存在`);
        return;
      }
      setTasksResponse((current) => current ? {
        ...current,
        tasks: current.tasks.some((task) => task.id === targetTask.id)
          ? current.tasks
          : [targetTask, ...current.tasks],
      } : payload);
      setSelectedTaskPool((current) => current.map((entry) => (
        entry.id === targetTask.id
          ? {
            ...entry,
            title: targetTask.title,
            approval_status: targetTask.approval_status,
            payout_status: targetTask.payout_status,
            budget_status: targetTask.budget_status,
          }
          : entry
      )));
      openTaskForReview(targetTask);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '读取选中池任务失败');
    }
  }, [apiFetch, openTaskForReview, tasksResponse]);

  const handleImportHistoryTasksToPool = useCallback(async (
    tasksToImport: Array<{ id: number; title: string }>,
    sourceLabel: string,
  ) => {
    const uniqueTaskIds = Array.from(new Set(tasksToImport.map((task) => task.id).filter((taskId) => Number.isFinite(taskId) && taskId > 0)));
    if (!uniqueTaskIds.length) {
      setFlashMessage(`${sourceLabel} 当前没有可导回的有效任务`);
      return;
    }

    setPageError('');
    try {
      const fetchedTasks = await fetchTasksByIds(uniqueTaskIds);
      if (!fetchedTasks.length) {
        setPageError(`${sourceLabel} 中的任务当前无法导回，可能都已不存在`);
        return;
      }

      const { addedCount, refreshedCount } = mergeTasksIntoSelectionPool(fetchedTasks);
      const unavailableCount = uniqueTaskIds.length - fetchedTasks.length;
      setFlashMessage(
        `${sourceLabel} 已导回 ${fetchedTasks.length} 个任务`
        + (addedCount ? `，新增 ${addedCount}` : '')
        + (refreshedCount ? `，刷新 ${refreshedCount}` : '')
        + (unavailableCount ? `，跳过 ${unavailableCount} 个不可用任务` : ''),
      );
    } catch (error) {
      setPageError(error instanceof Error ? error.message : `${sourceLabel} 导回失败`);
    }
  }, [fetchTasksByIds, mergeTasksIntoSelectionPool]);

  const handleOpenHistoryTask = useCallback(async (taskId: number) => {
    setPageError('');
    try {
      const fetchedTasks = await fetchTasksByIds([taskId]);
      const targetTask = fetchedTasks[0];
      if (!targetTask) {
        setPageError(`任务 #${taskId} 当前无法打开，可能已不存在`);
        return;
      }

      mergeTasksIntoSelectionPool([targetTask]);
      upsertTaskIntoVisibleList(targetTask);
      openTaskForReview(targetTask);
      setFlashMessage(`已打开历史任务 #${taskId}`);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '打开历史任务失败');
    }
  }, [fetchTasksByIds, mergeTasksIntoSelectionPool, openTaskForReview, upsertTaskIntoVisibleList]);

  const handleRepairOperatorHistoryAudit = useCallback(async () => {
    setOperatorHistoryRepairPending(true);
    setPageError('');
    try {
      const payload = await apiFetch<OperatorHistoryRepairResponse>('/api/admin/operator-history', {
        method: 'POST',
        body: JSON.stringify({
          action: 'repair_durable_audit',
        }),
      });
      setFlashMessage(payload.message || '运营历史修复已完成');
      await refreshDashboard(selectedTaskId);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '运营历史修复失败');
    } finally {
      setOperatorHistoryRepairPending(false);
    }
  }, [apiFetch, refreshDashboard, selectedTaskId]);

  useEffect(() => {
    if (!adminToken.trim()) {
      return;
    }

    // Any filter change resets pagination and refreshes the server-side task slice.
    setTasksPageOffset(0);
  }, [adminToken, taskApprovalFilter, taskBudgetFilter, taskPayoutFilter, taskSearch, taskWorkbenchView, tasksPageLimit]);

  useEffect(() => {
    if (!adminToken.trim()) {
      return;
    }

    // Server-side filtering/pagination for task workbench.
    refreshTasksOnly().catch((error: unknown) => {
      setPageError(error instanceof Error ? error.message : '任务列表加载失败');
    });
  }, [adminToken, refreshTasksOnly, tasksPageLimit, tasksPageOffset]);

  const handleCreateTask = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreatePending(true);
    setPageError('');

    try {
      await apiFetch('/api/admin/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: createForm.title,
          description: createForm.description,
          sponsor_name: createForm.sponsor_name,
          link: createForm.link || null,
          type: createForm.type,
          status: createForm.status,
          verification_type: createForm.verification_type,
          cost_model: createForm.cost_model,
          budget: createForm.budget === '' ? null : Number(createForm.budget),
          unit_price: createForm.unit_price === '' ? null : Number(createForm.unit_price),
          reward_hashrate: Number(createForm.reward_hashrate || '0'),
        }),
      });

      setCreateForm({
        title: '',
        description: '',
        sponsor_name: '',
        link: '',
        type: 'internal',
        status: 'draft',
        verification_type: 'server_verified',
        cost_model: 'cpa',
        budget: '',
        unit_price: '',
        reward_hashrate: '0.5',
      });
      setFlashMessage('任务已创建，默认进入待审核状态');
      await refreshDashboard();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '创建任务失败');
    } finally {
      setCreatePending(false);
    }
  };

  const handleApprovalUpdate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTaskId) {
      setPageError('请先选择一个任务');
      return;
    }

    setApprovalPending(true);
    setPageError('');

    try {
      await apiFetch('/api/admin/task-approvals', {
        method: 'POST',
        body: JSON.stringify({
          task_id: selectedTaskId,
          status: approvalForm.status,
          reason: approvalForm.reason,
        }),
      });

      setFlashMessage('审核状态已更新');
      await refreshDashboard(selectedTaskId);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '更新审核状态失败');
    } finally {
      setApprovalPending(false);
    }
  };

  const handleBulkApprovalUpdate = useCallback(async () => {
    if (!bulkSelectedTaskIds.length) {
      setPageError('请先勾选至少一个任务');
      return;
    }

    setBulkApprovalPending(true);
    setPageError('');

    try {
      const payload = await apiFetch<BatchActionApiPayload>('/api/admin/task-approvals', {
        method: 'POST',
        body: JSON.stringify({
          task_ids: bulkSelectedTaskIds,
          status: approvalForm.status,
          reason: approvalForm.reason,
        }),
      });

      recordBatchActionResult({
        kind: 'approval',
        title: '批量审核结果',
        statusLabel: approvalForm.status,
        summary: payload.summary,
        updated_tasks: payload.updated_tasks,
        missing_task_ids: payload.missing_task_ids,
        reason_groups: payload.reason_groups,
      });
      setFlashMessage(payload.message || `已批量更新 ${payload.summary?.updated || 0} 个任务`);
      setSelectedTaskPool([]);
      await refreshDashboard(selectedTaskId);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '批量更新审核状态失败');
    } finally {
      setBulkApprovalPending(false);
    }
  }, [apiFetch, approvalForm.reason, approvalForm.status, bulkSelectedTaskIds, recordBatchActionResult, refreshDashboard, selectedTaskId]);

  const handlePayoutUpdate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTaskId) {
      setPageError('请先选择一个任务');
      return;
    }

    setPayoutPending(true);
    setPageError('');

    try {
      await apiFetch('/api/admin/task-payouts', {
        method: 'POST',
        body: JSON.stringify({
          task_id: selectedTaskId,
          status: payoutForm.status,
          reason: payoutForm.reason,
        }),
      });

      setFlashMessage('发放状态已更新');
      await refreshDashboard(selectedTaskId);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '更新发放状态失败');
    } finally {
      setPayoutPending(false);
    }
  };

  const handleBulkBudgetGuardSyncForSelected = useCallback(async () => {
    if (!bulkSelectedTaskIds.length) {
      setPageError('请先勾选至少一个任务');
      return;
    }
    setBulkGuardPending(true);
    setPageError('');
    try {
      const payload = await apiFetch<BatchActionApiPayload>('/api/admin/task-payouts', {
        method: 'POST',
        body: JSON.stringify({
          task_ids: bulkSelectedTaskIds,
          action: 'sync_budget_guard',
        }),
      });
      recordBatchActionResult({
        kind: 'budget_guard',
        title: '批量预算守卫同步结果',
        statusLabel: 'sync_budget_guard',
        summary: payload.summary,
        updated_tasks: payload.updated_tasks,
        missing_task_ids: payload.missing_task_ids,
        reason_groups: payload.reason_groups,
      });
      setFlashMessage(payload.message || `已为 ${payload.summary?.updated || 0} 个任务同步预算守卫`);
      setSelectedTaskPool([]);
      await refreshDashboard(selectedTaskId);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '批量同步预算守卫失败');
    } finally {
      setBulkGuardPending(false);
    }
  }, [apiFetch, bulkSelectedTaskIds, recordBatchActionResult, refreshDashboard, selectedTaskId]);

  const handleSaveCurrentTaskView = useCallback(() => {
    const normalizedName = taskViewDraftName.trim();
    if (!normalizedName) {
      setPageError('请先输入视图名称');
      return;
    }
    const nextView: SavedTaskView = {
      id: `${Date.now()}`,
      name: normalizedName,
      search: taskSearch,
      approvalFilter: taskApprovalFilter,
      budgetFilter: taskBudgetFilter,
      payoutFilter: taskPayoutFilter,
      workbenchView: taskWorkbenchView === 'selected' ? 'all' : taskWorkbenchView,
    };
    const nextViews = [nextView, ...savedTaskViews].slice(0, 8);
    persistSavedTaskViews(nextViews);
    setTaskViewDraftName('');
    setFlashMessage(`已保存视图：${normalizedName}`);
  }, [
    persistSavedTaskViews,
    savedTaskViews,
    taskApprovalFilter,
    taskBudgetFilter,
    taskPayoutFilter,
    taskSearch,
    taskViewDraftName,
    taskWorkbenchView,
  ]);

  const handleApplySavedTaskView = useCallback((view: SavedTaskView) => {
    setTaskSearch(view.search);
    setTaskApprovalFilter(view.approvalFilter);
    setTaskBudgetFilter(view.budgetFilter);
    setTaskPayoutFilter(view.payoutFilter);
    setTaskWorkbenchView(view.workbenchView);
    setTasksPageOffset(0);
    setFlashMessage(`已套用视图：${view.name}`);
  }, []);

  const handleDeleteSavedTaskView = useCallback((viewId: string) => {
    const nextViews = savedTaskViews.filter((view) => view.id !== viewId);
    persistSavedTaskViews(nextViews);
    setFlashMessage('已删除保存视图');
  }, [persistSavedTaskViews, savedTaskViews]);

  const handleRunBudgetAlertGuardForAll = useCallback(async () => {
    setBudgetAlertsGuardPending(true);
    setPageError('');
    try {
      const collectedIds: number[] = [];
      let offset = 0;
      let hasMore = true;
      while (hasMore) {
        const query = buildAdminTasksQueryString({
          search: '',
          approvalFilter: 'all',
          budgetFilter: 'all',
          payoutFilter: 'all',
          workbenchView: 'budget_alerts',
          limit: 100,
          offset,
        });
        const payload = await apiFetch<TasksResponse>(`/api/admin/tasks?${query}`);
        collectedIds.push(...payload.tasks.map((task) => task.id));
        hasMore = payload.pagination.has_more;
        offset += payload.pagination.limit;
      }

      const uniqueIds = Array.from(new Set(collectedIds));
      if (!uniqueIds.length) {
        setFlashMessage('当前没有预算告警任务，无需批量同步');
        return;
      }

      const payload = await apiFetch<BatchActionApiPayload>('/api/admin/task-payouts', {
        method: 'POST',
        body: JSON.stringify({
          task_ids: uniqueIds,
          action: 'sync_budget_guard',
        }),
      });
      recordBatchActionResult({
        kind: 'budget_alert_guard',
        title: '预算告警一键同步结果',
        statusLabel: 'budget_alerts',
        summary: payload.summary,
        updated_tasks: payload.updated_tasks,
        missing_task_ids: payload.missing_task_ids,
        reason_groups: payload.reason_groups,
      });
      setFlashMessage(payload.message || `已为 ${payload.summary?.updated || 0} 个预算告警任务同步预算守卫`);
      await refreshDashboard(selectedTaskId);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '批量同步预算告警任务失败');
    } finally {
      setBudgetAlertsGuardPending(false);
    }
  }, [apiFetch, recordBatchActionResult, refreshDashboard, selectedTaskId]);

  const handleRunBudgetGuardForRiskyPool = useCallback(async () => {
    const riskyTaskIds = selectedTaskPoolSummary.budgetRiskTaskIds;
    if (!riskyTaskIds.length) {
      setFlashMessage('选中池中没有 low/depleted 风险任务，无需同步预算守卫');
      return;
    }

    setPoolRiskGuardPending(true);
    setPageError('');
    try {
      const payload = await apiFetch<BatchActionApiPayload>('/api/admin/task-payouts', {
        method: 'POST',
        body: JSON.stringify({
          task_ids: riskyTaskIds,
          action: 'sync_budget_guard',
        }),
      });
      recordBatchActionResult({
        kind: 'budget_guard',
        title: '选中池风险任务同步结果',
        statusLabel: 'pool_risky_budget_guard',
        summary: payload.summary,
        updated_tasks: payload.updated_tasks,
        missing_task_ids: payload.missing_task_ids,
        reason_groups: payload.reason_groups,
      });
      setFlashMessage(payload.message || `已为 ${payload.summary?.updated || 0} 个池内风险任务同步预算守卫`);
      await refreshDashboard(selectedTaskId);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '同步选中池风险任务失败');
    } finally {
      setPoolRiskGuardPending(false);
    }
  }, [apiFetch, recordBatchActionResult, refreshDashboard, selectedTaskId, selectedTaskPoolSummary.budgetRiskTaskIds]);

  const handleKeepOnlyRiskyTasksInPool = useCallback(() => {
    let removedCount = 0;
    setSelectedTaskPool((current) => {
      const next = current.filter((task) => getSelectedTaskPoolRiskScore(task) > 0);
      removedCount = current.length - next.length;
      return next;
    });
    setFlashMessage(removedCount ? `已从选中池移除 ${removedCount} 个健康任务` : '选中池当前已全部是风险任务');
  }, []);

  const handleRemoveHealthyTasksFromPool = useCallback(() => {
    let removedCount = 0;
    setSelectedTaskPool((current) => {
      const next = current.filter((task) => getSelectedTaskPoolRiskScore(task) > 0);
      removedCount = current.length - next.length;
      return next;
    });
    setFlashMessage(removedCount ? `已清理 ${removedCount} 个健康任务` : '选中池中没有可清理的健康任务');
  }, []);

  const handleBulkPayoutUpdate = useCallback(async () => {
    if (!bulkSelectedTaskIds.length) {
      setPageError('请先勾选至少一个任务');
      return;
    }
    setBulkPayoutPending(true);
    setPageError('');
    try {
      const payload = await apiFetch<BatchActionApiPayload>('/api/admin/task-payouts', {
        method: 'POST',
        body: JSON.stringify({
          task_ids: bulkSelectedTaskIds,
          status: payoutForm.status,
          reason: payoutForm.reason,
        }),
      });
      recordBatchActionResult({
        kind: 'payout',
        title: '批量发放控制结果',
        statusLabel: payoutForm.status,
        summary: payload.summary,
        updated_tasks: payload.updated_tasks,
        missing_task_ids: payload.missing_task_ids,
        reason_groups: payload.reason_groups,
      });
      setFlashMessage(payload.message || `已批量更新 ${payload.summary?.updated || 0} 个任务发放状态`);
      setSelectedTaskPool([]);
      await refreshDashboard(selectedTaskId);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '批量更新发放状态失败');
    } finally {
      setBulkPayoutPending(false);
    }
  }, [apiFetch, bulkSelectedTaskIds, payoutForm.reason, payoutForm.status, recordBatchActionResult, refreshDashboard, selectedTaskId]);

  const handleBudgetGuardSync = async () => {
    if (!selectedTaskId) {
      setPageError('请先选择一个任务');
      return;
    }

    setBudgetSyncPending(true);
    setPageError('');

    try {
      const payload = await apiFetch<{ message?: string }>('/api/admin/task-payouts', {
        method: 'POST',
        body: JSON.stringify({
          task_id: selectedTaskId,
          action: 'sync_budget_guard',
        }),
      });

      setFlashMessage(payload.message || '预算守卫策略同步完成');
      await refreshDashboard(selectedTaskId);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '预算守卫策略同步失败');
    } finally {
      setBudgetSyncPending(false);
    }
  };

  const handleFullPolicySync = async () => {
    setFullPolicySyncPending(true);
    setPageError('');

    try {
      const payload = await apiFetch<{ message?: string }>('/api/admin/task-payouts', {
        method: 'POST',
        body: JSON.stringify({
          action: 'run_full_policy_sync',
        }),
      });

      setFlashMessage(payload.message || '全量预算守卫策略同步完成');
      await refreshDashboard(selectedTaskId);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : '全量预算守卫策略同步失败');
    } finally {
      setFullPolicySyncPending(false);
    }
  };

  return (
    <main style={pageStyle}>
      <div style={{ maxWidth: '1360px', margin: '0 auto' }}>
        <div style={{ marginBottom: '20px' }}>
          <div style={{ color: '#7dd3fc', fontSize: '0.78rem', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            DePIN Hub Admin
          </div>
          <h1 style={{ margin: '8px 0', fontSize: '2rem' }}>后台运营面板</h1>
          <p style={{ margin: 0, color: '#9ca3af', lineHeight: 1.6 }}>
            只消费现有 admin API，不改主站用户流。当前支持总览指标、增长/财务观察、任务创建、审核、奖励发放控制。
          </p>
        </div>

        <div style={{ ...panelStyle, marginBottom: '20px' }}>
          <h2 style={sectionTitleStyle}>连接后台</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto auto', gap: '12px', alignItems: 'end' }}>
            <div>
              <label style={labelStyle}>Admin Bearer Token</label>
              <input
                value={adminToken}
                onChange={(event) => setAdminToken(event.target.value)}
                placeholder="输入 ADMIN_API_TOKEN"
                style={inputStyle}
                type="password"
              />
            </div>
            <button onClick={handlePersistToken} style={smallButtonStyle} type="button">
              保存 Token
            </button>
            <button onClick={handleRefresh} style={{ ...smallButtonStyle, background: '#2563eb', borderColor: '#2563eb' }} type="button">
              {apiState === 'loading' ? '加载中...' : '刷新面板'}
            </button>
          </div>

          {flashMessage ? (
            <div style={{ marginTop: '12px', color: '#4ade80', fontSize: '0.82rem' }}>{flashMessage}</div>
          ) : null}
          {pageError ? (
            <div style={{ marginTop: '12px', color: '#f87171', fontSize: '0.82rem' }}>{pageError}</div>
          ) : null}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '16px', marginBottom: '20px' }}>
          <div style={panelStyle}>
            <h2 style={sectionTitleStyle}>概览指标</h2>
            <div style={{ color: '#d4d4d4', fontSize: '0.92rem', lineHeight: 1.8 }}>
              <div>总用户: {overview?.users.total ?? '-'}</div>
              <div>PRO 转化: {formatRate((overview?.users.pro_conversion_rate || 0) * 100)}</div>
              <div>任务总数: {overview?.tasks.total ?? '-'}</div>
              <div>可直领任务: {overview?.tasks.claimable_now ?? '-'}</div>
              <div>今日完成: {overview?.tasks.completions.today ?? '-'}</div>
            </div>
          </div>

          <div style={panelStyle}>
            <h2 style={sectionTitleStyle}>增长指标</h2>
            <div style={{ color: '#d4d4d4', fontSize: '0.92rem', lineHeight: 1.8 }}>
              <div>总邀请: {growth?.referrals.total ?? '-'}</div>
              <div>今日邀请: {growth?.referrals.today ?? '-'}</div>
              <div>钱包绑定率: {formatRate((growth?.wallets.wallet_binding_rate || 0) * 100)}</div>
              <div>活跃设备用户: {growth?.activity.active_device_users ?? '-'}</div>
              <div>领取节奏追踪用户: {growth?.activity.claim_cadence_tracked_users ?? '-'}</div>
            </div>
          </div>

          <div style={panelStyle}>
            <h2 style={sectionTitleStyle}>财务指标</h2>
            <div style={{ color: '#d4d4d4', fontSize: '0.92rem', lineHeight: 1.8 }}>
              <div>升级确认收入: {formatTonLike(finance?.revenue.confirmed_upgrade_revenue)}</div>
              <div>提现总量: {finance?.withdrawals.total ?? '-'}</div>
              <div>提现手续费: {formatTonLike(finance?.withdrawals.fees)}</div>
              <div>佣金累计: {formatTonLike(finance?.commissions.total_amount)}</div>
              <div>总敞口: {formatTonLike(finance?.liabilities.total_exposure)}</div>
              <div>任务预算消耗估算: {formatTonLike(payoutResponse?.summary.total_estimated_budget_spent)}</div>
              <div>预算告警任务: {(payoutResponse?.summary.low_budget_tasks ?? 0) + (payoutResponse?.summary.depleted_budget_tasks ?? 0)}</div>
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.05fr) minmax(360px, 0.95fr)', gap: '16px', marginBottom: '20px' }}>
          <div style={panelStyle}>
            <h2 style={sectionTitleStyle}>创建任务</h2>
            <form onSubmit={handleCreateTask}>
              <div style={{ marginBottom: '12px' }}>
                <label style={labelStyle}>标题</label>
                <input
                  value={createForm.title}
                  onChange={(event) => setCreateForm((current) => ({ ...current, title: event.target.value }))}
                  style={inputStyle}
                  placeholder="例如：每日签到任务"
                />
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label style={labelStyle}>描述</label>
                <textarea
                  value={createForm.description}
                  onChange={(event) => setCreateForm((current) => ({ ...current, description: event.target.value }))}
                  style={{ ...inputStyle, minHeight: '100px', resize: 'vertical' }}
                  placeholder="描述用户完成路径和奖励说明"
                />
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label style={labelStyle}>Sponsor</label>
                <input
                  value={createForm.sponsor_name}
                  onChange={(event) => setCreateForm((current) => ({ ...current, sponsor_name: event.target.value }))}
                  style={inputStyle}
                  placeholder="例如：Example Channel"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', marginBottom: '12px' }}>
                <div>
                  <label style={labelStyle}>任务类型</label>
                  <select
                    value={createForm.type}
                    onChange={(event) => setCreateForm((current) => ({ ...current, type: event.target.value }))}
                    style={inputStyle}
                  >
                    <option value="internal">internal</option>
                    <option value="social">social</option>
                    <option value="campaign">campaign</option>
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>生命周期</label>
                  <select
                    value={createForm.status}
                    onChange={(event) => setCreateForm((current) => ({ ...current, status: event.target.value }))}
                    style={inputStyle}
                  >
                    <option value="draft">draft</option>
                    <option value="active">active</option>
                    <option value="paused">paused</option>
                    <option value="archived">archived</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', marginBottom: '12px' }}>
                <div>
                  <label style={labelStyle}>验证模式</label>
                  <select
                    value={createForm.verification_type}
                    onChange={(event) => setCreateForm((current) => ({ ...current, verification_type: event.target.value }))}
                    style={inputStyle}
                  >
                    <option value="server_verified">server_verified</option>
                    <option value="link_redirect">link_redirect</option>
                    <option value="manual_review">manual_review</option>
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>计费模型</label>
                  <select
                    value={createForm.cost_model}
                    onChange={(event) => setCreateForm((current) => ({ ...current, cost_model: event.target.value }))}
                    style={inputStyle}
                  >
                    <option value="cpa">cpa</option>
                    <option value="fixed">fixed</option>
                    <option value="cpc">cpc</option>
                  </select>
                </div>
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label style={labelStyle}>跳转链接</label>
                <input
                  value={createForm.link}
                  onChange={(event) => setCreateForm((current) => ({ ...current, link: event.target.value }))}
                  style={inputStyle}
                  placeholder="可为空；若为 server_verified 则必须留空"
                />
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label style={labelStyle}>奖励算力</label>
                <input
                  value={createForm.reward_hashrate}
                  onChange={(event) => setCreateForm((current) => ({ ...current, reward_hashrate: event.target.value }))}
                  style={inputStyle}
                  inputMode="decimal"
                  placeholder="0.5"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', marginBottom: '12px' }}>
                <div>
                  <label style={labelStyle}>预算</label>
                  <input
                    value={createForm.budget}
                    onChange={(event) => setCreateForm((current) => ({ ...current, budget: event.target.value }))}
                    style={inputStyle}
                    inputMode="decimal"
                    placeholder="例如：120"
                  />
                </div>
                <div>
                  <label style={labelStyle}>单价</label>
                  <input
                    value={createForm.unit_price}
                    onChange={(event) => setCreateForm((current) => ({ ...current, unit_price: event.target.value }))}
                    style={inputStyle}
                    inputMode="decimal"
                    placeholder="例如：0.8"
                  />
                </div>
              </div>

              <div style={{ color: '#9ca3af', fontSize: '0.8rem', lineHeight: 1.6, marginBottom: '12px' }}>
                当前只有 `active + approved + live + server_verified` 的任务会进入用户任务墙。其余任务可先作为商业任务在后台建模和管控。
              </div>

              <button
                type="submit"
                disabled={createPending}
                style={{ ...smallButtonStyle, background: '#16a34a', borderColor: '#16a34a', width: '100%' }}
              >
                {createPending ? '创建中...' : '创建任务'}
              </button>
            </form>
          </div>

          <div style={panelStyle}>
            <h2 style={sectionTitleStyle}>当前策略快照</h2>
            <div style={{ color: '#d4d4d4', fontSize: '0.88rem', lineHeight: 1.8 }}>
              <div>工作台总任务: {tasksResponse?.workbench_summary.total_tasks ?? '-'}</div>
              <div>待审核任务: {tasksResponse?.workbench_summary.pending_review_tasks ?? '-'}</div>
              <div>已驳回任务: {tasksResponse?.workbench_summary.rejected_tasks ?? '-'}</div>
              <div>Free 日任务上限: {tasksResponse?.audience_summary.free.daily_task_limit ?? '-'}</div>
              <div>PRO 日任务上限: {tasksResponse?.audience_summary.pro.daily_task_limit ?? '-'}</div>
              <div>Free 奖励倍率: {tasksResponse?.audience_summary.free.reward_multiplier ?? '-'}</div>
              <div>PRO 奖励倍率: {tasksResponse?.audience_summary.pro.reward_multiplier ?? '-'}</div>
              <div>预算字段: {tasksResponse?.schema_capabilities.budget_fields_implemented ? '已实现' : '未实现'}</div>
              <div>赞助字段: {tasksResponse?.schema_capabilities.sponsor_fields_implemented ? '已实现' : '未实现'}</div>
              <div>审核字段: {tasksResponse?.schema_capabilities.moderation_fields_implemented ? '已实现' : '未实现'}</div>
              <div>发放暂停任务: {tasksResponse?.workbench_summary.payout_paused_tasks ?? payoutResponse?.summary.paused_tasks ?? '-'}</div>
              <div>预算告警任务: {tasksResponse?.workbench_summary.budget_alert_tasks ?? ((payoutResponse?.summary.low_budget_tasks ?? 0) + (payoutResponse?.summary.depleted_budget_tasks ?? 0))}</div>
              <div>耗尽预算任务: {tasksResponse?.workbench_summary.budget_depleted_tasks ?? payoutResponse?.summary.depleted_budget_tasks ?? '-'}</div>
              <div>最近策略同步: {formatDateTime(payoutResponse?.policy_sync?.executed_at)}</div>
              <div>最近同步状态: {payoutResponse?.policy_sync?.status ?? '-'}</div>
              <div>最近触发来源: {payoutResponse?.policy_sync?.trigger ?? '-'}</div>
              <div>最近自动停发: {payoutResponse?.policy_sync?.synced_budget_guard_pauses ?? '-'}</div>
              <div>最近自动恢复: {payoutResponse?.policy_sync?.synced_budget_guard_resumes ?? '-'}</div>
              <div>累计估算发放算力: {formatTonLike(payoutResponse?.summary.total_estimated_hashrate_issued)}</div>
              <div>累计预算消耗估算: {formatTonLike(payoutResponse?.summary.total_estimated_budget_spent)}</div>
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(380px, 0.9fr)', gap: '16px' }}>
          <div style={panelStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '12px', flexWrap: 'wrap' }}>
              <h2 style={{ ...sectionTitleStyle, marginBottom: 0 }}>任务列表</h2>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ color: '#9ca3af', fontSize: '0.8rem' }}>
                  本页 {tasksResponse?.tasks.length ?? 0} / 筛选后 {tasksResponse?.pagination.total_filtered ?? '-'} / 总 {tasksResponse?.pagination.total_all ?? '-'} · 已勾选 {bulkSelectedTaskIds.length}
                </div>
                <button
                  type="button"
                  onClick={selectAllPendingTasksOnPage}
                  disabled={!pendingTaskIdsOnPage.length}
                  style={smallButtonStyle}
                >
                  加入待审核
                </button>
                <button
                  type="button"
                  onClick={addVisibleTasksToSelection}
                  disabled={!(tasksResponse?.tasks || []).length}
                  style={smallButtonStyle}
                >
                  加入可见任务
                </button>
                <button
                  type="button"
                  onClick={removeVisibleTasksFromSelection}
                  disabled={!(tasksResponse?.tasks || []).length}
                  style={smallButtonStyle}
                >
                  移除可见任务
                </button>
                <button
                  type="button"
                  onClick={clearBulkTaskSelection}
                  disabled={!bulkSelectedTaskIds.length}
                  style={smallButtonStyle}
                >
                  清空勾选
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px', marginBottom: '12px' }}>
              <button
                type="button"
                onClick={() => setTaskWorkbenchView('all')}
                style={{ ...smallButtonStyle, background: taskWorkbenchView === 'all' ? '#1d4ed8' : '#1c1c1c', borderColor: taskWorkbenchView === 'all' ? '#1d4ed8' : '#353535' }}
              >
                全部任务 {tasksResponse?.workbench_summary.total_tasks ?? 0}
              </button>
              <button
                type="button"
                onClick={() => setTaskWorkbenchView('pending_review')}
                style={{ ...smallButtonStyle, background: taskWorkbenchView === 'pending_review' ? '#b45309' : '#1c1c1c', borderColor: taskWorkbenchView === 'pending_review' ? '#b45309' : '#353535' }}
              >
                待审核 {tasksResponse?.workbench_summary.pending_review_tasks ?? 0}
              </button>
              <button
                type="button"
                onClick={() => setTaskWorkbenchView('budget_alerts')}
                style={{ ...smallButtonStyle, background: taskWorkbenchView === 'budget_alerts' ? '#b91c1c' : '#1c1c1c', borderColor: taskWorkbenchView === 'budget_alerts' ? '#b91c1c' : '#353535' }}
              >
                预算告警 {tasksResponse?.workbench_summary.budget_alert_tasks ?? 0}
              </button>
              <button
                type="button"
                onClick={() => setTaskWorkbenchView('selected')}
                style={{ ...smallButtonStyle, background: taskWorkbenchView === 'selected' ? '#0f766e' : '#1c1c1c', borderColor: taskWorkbenchView === 'selected' ? '#0f766e' : '#353535' }}
              >
                已勾选 {bulkSelectedTaskIds.length}
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) repeat(3, minmax(140px, 1fr))', gap: '8px', marginBottom: '12px' }}>
              <input
                value={taskSearch}
                onChange={(event) => setTaskSearch(event.target.value)}
                placeholder="搜索标题、描述、Sponsor、ID"
                style={inputStyle}
              />
              <select
                value={taskApprovalFilter}
                onChange={(event) => setTaskApprovalFilter(event.target.value as TaskApprovalFilter)}
                style={inputStyle}
              >
                <option value="all">审核: 全部</option>
                <option value="pending">审核: pending</option>
                <option value="approved">审核: approved</option>
                <option value="rejected">审核: rejected</option>
              </select>
              <select
                value={taskPayoutFilter}
                onChange={(event) => setTaskPayoutFilter(event.target.value as TaskPayoutFilter)}
                style={inputStyle}
              >
                <option value="all">发放: 全部</option>
                <option value="live">发放: live</option>
                <option value="paused">发放: paused</option>
              </select>
              <select
                value={taskBudgetFilter}
                onChange={(event) => setTaskBudgetFilter(event.target.value as TaskBudgetFilter)}
                style={inputStyle}
              >
                <option value="all">预算: 全部</option>
                <option value="alert_only">预算: 告警</option>
                <option value="healthy">预算: healthy</option>
                <option value="low">预算: low</option>
                <option value="depleted">预算: depleted</option>
                <option value="untracked">预算: untracked</option>
              </select>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 0.9fr) auto auto', gap: '8px', marginBottom: '12px', alignItems: 'center' }}>
              <input
                value={taskViewDraftName}
                onChange={(event) => setTaskViewDraftName(event.target.value)}
                placeholder="保存当前筛选为命名视图"
                style={inputStyle}
              />
              <button
                type="button"
                onClick={handleSaveCurrentTaskView}
                style={smallButtonStyle}
              >
                保存视图
              </button>
              <button
                type="button"
                onClick={handleRunBudgetAlertGuardForAll}
                disabled={budgetAlertsGuardPending || apiState === 'loading'}
                style={{ ...smallButtonStyle, background: '#991b1b', borderColor: '#991b1b' }}
              >
                {budgetAlertsGuardPending ? '同步告警中...' : '一键同步全部预算告警'}
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px', marginBottom: '12px' }}>
              {QUICK_TASK_VIEWS.map((view) => (
                <button
                  key={view.id}
                  type="button"
                  onClick={() => applyQuickTaskView(view)}
                  style={{ ...smallButtonStyle, background: '#111827', borderColor: '#1f2937' }}
                >
                  快捷: {view.label}
                </button>
              ))}
            </div>

            {savedTaskViews.length ? (
              <div style={{ display: 'grid', gap: '8px', marginBottom: '12px' }}>
                {savedTaskViews.map((view) => (
                  <div
                    key={view.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      background: '#0b0b0b',
                      border: '1px solid #222',
                      borderRadius: '12px',
                      padding: '8px 10px',
                    }}
                  >
                    <div style={{ color: '#d4d4d4', fontSize: '0.8rem', lineHeight: 1.5 }}>
                      {view.name} · {view.workbenchView} · 审核 {view.approvalFilter} · 发放 {view.payoutFilter} · 预算 {view.budgetFilter}
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => handleApplySavedTaskView(view)}
                        style={{ ...smallButtonStyle, padding: '6px 10px', fontSize: '0.76rem' }}
                      >
                        套用
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedTaskView(view.id)}
                        style={{ ...smallButtonStyle, padding: '6px 10px', fontSize: '0.76rem' }}
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            <div style={{ color: '#9ca3af', fontSize: '0.8rem', lineHeight: 1.6, marginBottom: '12px' }}>
              当前视图: {taskWorkbenchView}；筛选后可直接批量审核，适合先处理待审核任务，再切到预算告警任务做联动检查。
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
              <div style={{ color: '#9ca3af', fontSize: '0.8rem' }}>
                offset {tasksResponse?.pagination.offset ?? 0} · limit {tasksResponse?.pagination.limit ?? tasksPageLimit} · filtered {tasksResponse?.pagination.total_filtered ?? 0}
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <select
                  value={tasksPageLimit}
                  onChange={(event) => setTasksPageLimit(Number(event.target.value))}
                  style={{ ...inputStyle, width: 'auto', padding: '10px 12px' }}
                >
                  <option value={12}>12 / 页</option>
                  <option value={24}>24 / 页</option>
                  <option value={50}>50 / 页</option>
                </select>
                <button
                  type="button"
                  onClick={() => setTasksPageOffset((current) => Math.max(0, current - tasksPageLimit))}
                  disabled={!tasksResponse?.pagination.has_previous}
                  style={smallButtonStyle}
                >
                  上一页
                </button>
                <button
                  type="button"
                  onClick={() => setTasksPageOffset((current) => current + tasksPageLimit)}
                  disabled={!tasksResponse?.pagination.has_more}
                  style={smallButtonStyle}
                >
                  下一页
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gap: '12px' }}>
              {(tasksResponse?.tasks || []).map((task) => (
                <div
                  key={task.id}
                  style={{
                    background: selectedTaskId === task.id ? '#151f34' : '#0b0b0b',
                    border: selectedTaskId === task.id ? '1px solid #3b82f6' : '1px solid #222',
                    borderRadius: '14px',
                    padding: '14px',
                    color: '#f5f5f5',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', marginBottom: '8px' }}>
                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center', minWidth: 0 }}>
                      <input
                        type="checkbox"
                        checked={bulkSelectedTaskIds.includes(task.id)}
                        onChange={() => toggleBulkTaskSelection(task)}
                      />
                      <div style={{ fontWeight: 700, minWidth: 0 }}>{task.title}</div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <div style={{ color: '#9ca3af', fontSize: '0.78rem' }}>#{task.id}</div>
                      <button
                        type="button"
                        onClick={() => openTaskForReview(task)}
                        style={{ ...smallButtonStyle, padding: '6px 10px', fontSize: '0.76rem' }}
                      >
                        打开
                      </button>
                    </div>
                  </div>
                  <div
                    onClick={() => openTaskForReview(task)}
                    style={{ cursor: 'pointer' }}
                  >
                    <div style={{ color: '#a3a3a3', fontSize: '0.82rem', lineHeight: 1.6, marginBottom: '8px' }}>
                      {task.description}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px', color: '#d4d4d4', fontSize: '0.8rem' }}>
                      <div>生命周期: {task.status}</div>
                      <div>验证: {task.verification_type}</div>
                      <div>审核: {task.approval_status}</div>
                      <div>发放: {task.payout_status}</div>
                      <div>预算状态: {task.budget_status}</div>
                      <div>预算剩余: {task.estimated_budget_remaining == null ? '-' : formatTonLike(task.estimated_budget_remaining)}</div>
                      <div>累计完成: {task.completion_count}</div>
                      <div>今日完成: {task.completion_count_today}</div>
                      <div>奖励算力: {formatTonLike(task.reward_hashrate)}</div>
                      <div>可领状态: {task.claimability_status}</div>
                    </div>
                    <div style={{ marginTop: '8px', color: '#d4d4d4', fontSize: '0.78rem', lineHeight: 1.5 }}>
                      Sponsor: {task.sponsor_name || '-'} · 预算: {task.budget == null ? '-' : formatTonLike(task.budget)} · 单价: {task.unit_price == null ? '-' : formatTonLike(task.unit_price)}
                    </div>
                    <div style={{ marginTop: '6px', color: task.budget_status === 'depleted' ? '#f87171' : task.budget_status === 'low' ? '#facc15' : '#9ca3af', fontSize: '0.76rem', lineHeight: 1.5 }}>
                      {task.budget_status_reason}
                    </div>
                    <div style={{ marginTop: '8px', color: '#9ca3af', fontSize: '0.76rem', lineHeight: 1.5 }}>
                      {task.claimability_reason}
                    </div>
                  </div>
                </div>
              ))}
              {!(tasksResponse?.tasks || []).length ? (
                <div style={{ color: '#9ca3af', fontSize: '0.84rem', lineHeight: 1.6, padding: '12px 4px' }}>
                  当前筛选条件下暂无任务。
                </div>
              ) : null}
            </div>
          </div>

          <div style={{ display: 'grid', gap: '16px' }}>
            <div style={panelStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                <h2 style={{ ...sectionTitleStyle, marginBottom: 0 }}>选中池</h2>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    value={selectedTaskPoolSort}
                    onChange={(event) => setSelectedTaskPoolSort(event.target.value as SelectedTaskPoolSort)}
                    style={{ ...inputStyle, width: 'auto', padding: '8px 10px', fontSize: '0.8rem' }}
                  >
                    <option value="risk">按风险排序</option>
                    <option value="latest">按最新加入</option>
                    <option value="approval">按审核状态</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setTaskWorkbenchView('selected')}
                    disabled={!bulkSelectedTaskIds.length}
                    style={smallButtonStyle}
                  >
                    只看选中
                  </button>
                  <button
                    type="button"
                    onClick={clearBulkTaskSelection}
                    disabled={!bulkSelectedTaskIds.length}
                    style={smallButtonStyle}
                  >
                    清空选中池
                  </button>
                </div>
              </div>
              <div style={{ color: '#9ca3af', fontSize: '0.8rem', lineHeight: 1.6, marginBottom: '10px' }}>
                当前累计 {bulkSelectedTaskIds.length} 个任务，可跨分页保留并直接用于批量审核/发放操作。高风险任务会优先显示预算耗尽、预算告警和停发项。
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px', marginBottom: '10px' }}>
                <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.78rem' }}>
                  待审核 {selectedTaskPoolSummary.pending}
                </div>
                <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.78rem' }}>
                  已停发 {selectedTaskPoolSummary.payoutPaused}
                </div>
                <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.78rem' }}>
                  预算 low {selectedTaskPoolSummary.budgetLow}
                </div>
                <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.78rem' }}>
                  预算 depleted {selectedTaskPoolSummary.budgetDepleted}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                <button
                  type="button"
                  onClick={handleKeepOnlyRiskyTasksInPool}
                  disabled={!bulkSelectedTaskIds.length || !selectedTaskPoolSummary.healthy}
                  style={smallButtonStyle}
                >
                  只保留风险任务
                </button>
                <button
                  type="button"
                  onClick={handleRemoveHealthyTasksFromPool}
                  disabled={!bulkSelectedTaskIds.length || !selectedTaskPoolSummary.healthy}
                  style={smallButtonStyle}
                >
                  移除健康任务
                </button>
                <button
                  type="button"
                  onClick={handleRunBudgetGuardForRiskyPool}
                  disabled={poolRiskGuardPending || !selectedTaskPoolSummary.budgetRiskTaskIds.length}
                  style={{ ...smallButtonStyle, background: '#991b1b', borderColor: '#991b1b' }}
                >
                  {poolRiskGuardPending ? '同步风险中...' : `只同步池内风险任务 (${selectedTaskPoolSummary.budgetRiskTaskIds.length})`}
                </button>
              </div>
              <div style={{ display: 'grid', gap: '8px' }}>
                {selectedBulkTasks.length ? selectedBulkTasks.map((task) => (
                  <div
                    key={`pool-${task.id}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      background: '#0b0b0b',
                      border: '1px solid #222',
                      borderRadius: '12px',
                      padding: '8px 10px',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ color: '#d4d4d4', fontSize: '0.8rem', lineHeight: 1.5, marginBottom: '6px' }}>
                        #{task.id} · {task.title}
                      </div>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <span style={getPoolBadgeStyle('approval', task.approval_status)}>
                          审核 {task.approval_status}
                        </span>
                        <span style={getPoolBadgeStyle('payout', task.payout_status)}>
                          发放 {task.payout_status}
                        </span>
                        <span style={getPoolBadgeStyle('budget', task.budget_status)}>
                          预算 {task.budget_status}
                        </span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => openSelectedPoolTask(task.id)}
                        style={{ ...smallButtonStyle, padding: '6px 10px', fontSize: '0.76rem' }}
                      >
                        打开
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSelectedTaskFromPool(task.id)}
                        style={{ ...smallButtonStyle, padding: '6px 10px', fontSize: '0.76rem' }}
                      >
                        移除
                      </button>
                    </div>
                  </div>
                )) : (
                  <div style={{ color: '#9ca3af', fontSize: '0.84rem', lineHeight: 1.6 }}>
                    还没有加入选中池的任务。左侧勾选后可跨分页累计。
                  </div>
                )}
              </div>
            </div>

            <div style={panelStyle}>
              <h2 style={sectionTitleStyle}>选中任务</h2>
              {selectedTask ? (
                <div style={{ color: '#d4d4d4', fontSize: '0.88rem', lineHeight: 1.8 }}>
                  <div>任务: {selectedTask.title}</div>
                  <div>Sponsor: {selectedTask.sponsor_name || '-'}</div>
                  <div>类型: {selectedTask.type}</div>
                  <div>生命周期: {selectedTask.status}</div>
                  <div>验证模式: {selectedTask.verification_type}</div>
                  <div>计费模型: {selectedTask.cost_model}</div>
                  <div>预算状态: {selectedTask.budget_status}</div>
                  <div>预算: {selectedTask.budget == null ? '-' : formatTonLike(selectedTask.budget)}</div>
                  <div>单价: {selectedTask.unit_price == null ? '-' : formatTonLike(selectedTask.unit_price)}</div>
                  <div>预算提示: {selectedTask.budget_status_reason}</div>
                  <div>审核来源: {approvalDetail?.approval.source || selectedTask.approval_source}</div>
                  <div>审核时间: {formatDateTime(approvalDetail?.approval.reviewed_at || selectedTask.approval_reviewed_at)}</div>
                  <div>发放时间: {formatDateTime(selectedPayoutTask?.payout_reviewed_at || selectedTask.payout_reviewed_at)}</div>
                  <div>发放操作者: {selectedPayoutTask?.payout_reviewed_by || selectedTask.payout_source || '-'}</div>
                  <div>上次完成: {formatDateTime(selectedPayoutTask?.last_completed_at)}</div>
                  <div>估算累计发放: {formatTonLike(selectedPayoutTask?.estimated_hashrate_issued)}</div>
                  <div>估算今日发放: {formatTonLike(selectedPayoutTask?.estimated_hashrate_issued_today)}</div>
                  <div>预算已消耗估算: {selectedPayoutTask?.estimated_budget_spent == null ? '-' : formatTonLike(selectedPayoutTask.estimated_budget_spent)}</div>
                  <div>预算剩余估算: {selectedPayoutTask?.estimated_budget_remaining == null ? '-' : formatTonLike(selectedPayoutTask.estimated_budget_remaining)}</div>
                  <div>策略建议: {selectedPayoutTask?.payout_policy.recommended_action || '-'}</div>
                </div>
              ) : (
                <div style={{ color: '#9ca3af', fontSize: '0.84rem' }}>从左侧选择任务后，可直接执行审核与发放操作。</div>
              )}
            </div>

            <div style={panelStyle}>
              <h2 style={sectionTitleStyle}>最近批量操作</h2>
              {lastBatchActionResult ? (
                <div style={{ display: 'grid', gap: '8px' }}>
                  <div style={{ color: '#d4d4d4', fontSize: '0.84rem', lineHeight: 1.7 }}>
                    <div>{lastBatchActionResult.title}</div>
                    <div>时间: {formatDateTime(lastBatchActionResult.requestedAt)}</div>
                    <div>状态/动作: {lastBatchActionResult.statusLabel}</div>
                    <div>请求 {lastBatchActionResult.requested} · 已处理 {lastBatchActionResult.processed} · 成功 {lastBatchActionResult.updated} · 跳过 {lastBatchActionResult.skipped} · 缺失 {lastBatchActionResult.missing}</div>
                  </div>
                  <div style={{ display: 'grid', gap: '6px' }}>
                    {lastBatchActionResult.reasonGroups.length ? lastBatchActionResult.reasonGroups.map((group) => (
                      <div
                        key={`batch-group-${group.kind}-${group.code}`}
                        style={{
                          ...getBatchReasonGroupStyle(group.kind),
                          borderRadius: '10px',
                          padding: '8px 10px',
                          fontSize: '0.78rem',
                          lineHeight: 1.6,
                        }}
                      >
                        <div style={{ fontWeight: 700, marginBottom: '6px' }}>{group.label} · {group.count}</div>
                        <div style={{ display: 'grid', gap: '4px' }}>
                          {group.tasks.length ? group.tasks.map((task) => (
                            <div key={`batch-group-task-${group.code}-${task.id}`}>
                              #{task.id} · {task.title}
                            </div>
                          )) : (
                            <div>本组暂无任务明细。</div>
                          )}
                        </div>
                      </div>
                    )) : (
                      <div style={{ color: '#9ca3af', fontSize: '0.78rem' }}>本次没有可展示的分组结果。</div>
                    )}
                  </div>
                </div>
              ) : (
                <div style={{ color: '#9ca3af', fontSize: '0.84rem', lineHeight: 1.6 }}>
                  这里会显示最近一次批量审核、批量发放或批量预算守卫同步的结果明细。
                </div>
              )}
            </div>

            <div style={panelStyle}>
              <h2 style={sectionTitleStyle}>最近运营历史</h2>
              <div style={{ display: 'grid', gap: '8px', marginBottom: '12px' }}>
                <div style={{ color: '#9ca3af', fontSize: '0.8rem', lineHeight: 1.6 }}>
                  共 {operatorHistoryResponse?.summary.total_entries ?? 0} 条，可按动作筛选并把历史任务重新导回选中池。
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    迁移状态: {getOperatorHistoryMigrationStateLabel(operatorHistoryResponse?.summary.health.migration_state || 'durable_unavailable')}
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    durable 覆盖率: {Number(operatorHistoryResponse?.summary.health.durable_coverage_rate || 0).toFixed(2)}%
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    cache-only 剩余: {operatorHistoryResponse?.summary.health.cache_only_entries ?? 0}
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    durable 总条数: {operatorHistoryResponse?.summary.health.durable_entries ?? 0}
                  </div>
                </div>
                <div style={{ color: '#9ca3af', fontSize: '0.76rem', lineHeight: 1.6 }}>
                  durable: {operatorHistoryResponse?.summary.health.durable_supported ? '可用' : '不可用'} ·
                  cache 近历史 {operatorHistoryResponse?.summary.health.cache_entries ?? 0} ·
                  已镜像 {operatorHistoryResponse?.summary.health.mirrored_entries ?? 0} ·
                  合并可见 {operatorHistoryResponse?.summary.health.merged_entries ?? 0} ·
                  最近待迁移时间 {formatDateTime(operatorHistoryResponse?.summary.health.latest_cache_only_requested_at)}
                </div>
                {operatorHistoryResponse?.summary.repair_runs.latest ? (
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    最近修复: {formatDateTime(operatorHistoryResponse.summary.repair_runs.latest.executed_at)} ·
                    {operatorHistoryResponse.summary.repair_runs.latest.trigger} ·
                    {operatorHistoryResponse.summary.repair_runs.latest.status} ·
                    尝试 {operatorHistoryResponse.summary.repair_runs.latest.attempted} ·
                    补写 {operatorHistoryResponse.summary.repair_runs.latest.repaired} ·
                    跳过 {operatorHistoryResponse.summary.repair_runs.latest.skipped} ·
                    失败 {operatorHistoryResponse.summary.repair_runs.latest.failed}
                  </div>
                ) : null}
                <div style={{ color: '#9ca3af', fontSize: '0.76rem', lineHeight: 1.6 }}>
                  修复账本: {getOperatorHistoryMigrationStateLabel(operatorHistoryResponse?.summary.repair_runs.storage.mode || 'durable_unavailable')} ·
                  durable {operatorHistoryResponse?.summary.repair_runs.storage.durable_entries ?? 0} ·
                  cache {operatorHistoryResponse?.summary.repair_runs.storage.cache_entries ?? 0}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    修复运行总条数: {operatorHistoryResponse?.summary.repair_runs.observability.total_entries ?? 0}
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    成功运行: {operatorHistoryResponse?.summary.repair_runs.observability.success_entries ?? 0}
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    失败运行: {operatorHistoryResponse?.summary.repair_runs.observability.error_entries ?? 0}
                  </div>
                </div>
                <div style={{ color: '#9ca3af', fontSize: '0.76rem', lineHeight: 1.6 }}>
                  最近成功 {formatDateTime(operatorHistoryResponse?.summary.repair_runs.observability.latest_success_at)} ·
                  最近失败 {formatDateTime(operatorHistoryResponse?.summary.repair_runs.observability.latest_error_at)} ·
                  最近失败原因 {operatorHistoryResponse?.summary.repair_runs.observability.latest_error_message || '-'}
                </div>
                {(operatorHistoryResponse?.summary.repair_runs.observability.recent_failures || []).length ? (
                  <div style={{ display: 'grid', gap: '6px' }}>
                    {(operatorHistoryResponse?.summary.repair_runs.observability.recent_failures || []).map((run) => (
                      <div
                        key={`repair-failure-${run.run_id}`}
                        style={{
                          background: '#140f0f',
                          border: '1px solid #3f1d1d',
                          borderRadius: '10px',
                          padding: '8px 10px',
                          color: '#f5d0d0',
                          fontSize: '0.75rem',
                          lineHeight: 1.6,
                        }}
                      >
                        <div>最近失败 {formatDateTime(run.executed_at)} · {run.trigger} · {run.status}</div>
                        <div>错误 {run.error_message || '-'} · 尝试 {run.attempted} · 补写 {run.repaired} · 跳过 {run.skipped}</div>
                      </div>
                    ))}
                  </div>
                ) : null}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    通用作业账本: {operatorHistoryResponse?.summary.job_runs.durable_supported ? '可用' : '不可用'}
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    作业总条数: {operatorHistoryResponse?.summary.job_runs.total_entries ?? 0}
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    作业类型数: {operatorHistoryResponse?.summary.job_runs.job_keys.length ?? 0}
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    作业成功数: {operatorHistoryResponse?.summary.job_runs.observability.success_entries ?? 0}
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    作业失败数: {operatorHistoryResponse?.summary.job_runs.observability.error_entries ?? 0}
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    最近失败数列: {(operatorHistoryResponse?.summary.job_runs.observability.recent_failures || []).length}
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    近窗口作业数: {operatorHistoryResponse?.summary.job_runs.observability.recent_window_total_entries ?? 0}
                  </div>
                  <div style={{ background: '#140f0f', border: '1px solid #3f1d1d', borderRadius: '10px', padding: '8px 10px', color: '#f5d0d0', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    近窗口失败数: {operatorHistoryResponse?.summary.job_runs.observability.recent_window_error_entries ?? 0}
                  </div>
                  <div style={{ background: '#140f0f', border: '1px solid #3f1d1d', borderRadius: '10px', padding: '8px 10px', color: '#f5d0d0', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    近窗口失败率: {operatorHistoryResponse?.summary.job_runs.observability.recent_window_error_rate ?? 0}%
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                  <div style={{ background: '#140f0f', border: '1px solid #3f1d1d', borderRadius: '10px', padding: '8px 10px', color: '#f5d0d0', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    需关注作业: {operatorHistoryResponse?.summary.job_runs.observability.attention_job_count ?? 0}
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    健康作业: {operatorHistoryResponse?.summary.job_runs.observability.healthy_job_count ?? 0}
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    告警清单: {(operatorHistoryResponse?.summary.job_runs.observability.attention_job_keys || []).map(getAdminJobKeyLabel).join(' / ') || '-'}
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                  <div style={{ background: '#3a0f0f', border: '1px solid #7f1d1d', borderRadius: '10px', padding: '8px 10px', color: '#fecaca', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    严重作业: {operatorHistoryResponse?.summary.job_runs.observability.critical_job_count ?? 0}
                  </div>
                  <div style={{ background: '#2a1a0a', border: '1px solid #92400e', borderRadius: '10px', padding: '8px 10px', color: '#fde68a', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    预警作业: {operatorHistoryResponse?.summary.job_runs.observability.warning_job_count ?? 0}
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    升级队列: {(operatorHistoryResponse?.summary.job_runs.observability.escalation_job_keys || []).map(getAdminJobKeyLabel).join(' / ') || '-'}
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                  <div style={{ background: '#3a0f0f', border: '1px solid #7f1d1d', borderRadius: '10px', padding: '8px 10px', color: '#fecaca', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    紧急处置: {operatorHistoryResponse?.summary.job_runs.observability.urgent_job_count ?? 0}
                  </div>
                  <div style={{ background: '#2a1a0a', border: '1px solid #92400e', borderRadius: '10px', padding: '8px 10px', color: '#fde68a', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    高优先级: {operatorHistoryResponse?.summary.job_runs.observability.high_priority_job_count ?? 0}
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    先砍目标: {operatorHistoryResponse?.summary.job_runs.observability.top_priority_job_key ? getAdminJobKeyLabel(operatorHistoryResponse.summary.job_runs.observability.top_priority_job_key) : '-'}
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                  <div style={{ background: '#0a1f18', border: '1px solid #065f46', borderRadius: '10px', padding: '8px 10px', color: '#a7f3d0', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    趋势改善: {operatorHistoryResponse?.summary.job_runs.observability.improving_job_count ?? 0}
                  </div>
                  <div style={{ background: '#2a1a0a', border: '1px solid #92400e', borderRadius: '10px', padding: '8px 10px', color: '#fde68a', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    趋势恶化: {operatorHistoryResponse?.summary.job_runs.observability.worsening_job_count ?? 0}
                  </div>
                  <div style={{ background: '#3a0f0f', border: '1px solid #7f1d1d', borderRadius: '10px', padding: '8px 10px', color: '#fecaca', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    恢复抖动: {operatorHistoryResponse?.summary.job_runs.observability.flapping_job_count ?? 0}
                  </div>
                  <div style={{ background: '#3a0f0f', border: '1px solid #7f1d1d', borderRadius: '10px', padding: '8px 10px', color: '#fecaca', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    严重慢恢复: {operatorHistoryResponse?.summary.job_runs.observability.critical_recovery_job_count ?? 0}
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    长窗口作业数: {operatorHistoryResponse?.summary.job_runs.observability.long_window_total_entries ?? 0}
                  </div>
                  <div style={{ background: '#140f0f', border: '1px solid #3f1d1d', borderRadius: '10px', padding: '8px 10px', color: '#f5d0d0', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    长窗口失败数: {operatorHistoryResponse?.summary.job_runs.observability.long_window_error_entries ?? 0}
                  </div>
                  <div style={{ background: '#140f0f', border: '1px solid #3f1d1d', borderRadius: '10px', padding: '8px 10px', color: '#f5d0d0', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    长窗口失败率: {operatorHistoryResponse?.summary.job_runs.observability.long_window_error_rate ?? 0}%
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                  <div style={{ background: '#3a0f0f', border: '1px solid #7f1d1d', borderRadius: '10px', padding: '8px 10px', color: '#fecaca', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    长保留先杀: {operatorHistoryResponse?.summary.job_runs.observability.top_retention_job_key ? getAdminJobKeyLabel(operatorHistoryResponse.summary.job_runs.observability.top_retention_job_key) : '-'}
                  </div>
                  <div style={{ background: '#2a1a0a', border: '1px solid #92400e', borderRadius: '10px', padding: '8px 10px', color: '#fde68a', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    先杀状态: {longRetentionKillboardJobs[0] ? getRetentionStateLabel(longRetentionKillboardJobs[0].retention_state) : '-'}
                  </div>
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    长保留榜单: {longRetentionKillboardJobs.length}
                  </div>
                </div>
                <div style={{ color: '#9ca3af', fontSize: '0.76rem', lineHeight: 1.6 }}>
                  处置顺序 {(operatorHistoryResponse?.summary.job_runs.observability.prioritized_job_keys || []).map(getAdminJobKeyLabel).join(' -> ') || '-'}
                </div>
                <div style={{ color: '#9ca3af', fontSize: '0.76rem', lineHeight: 1.6 }}>
                  长保留先杀顺序 {longRetentionKillboardJobs.map((job) => `${getAdminJobKeyLabel(job.job_key)}(${getRetentionStateLabel(job.retention_state)})`).join(' -> ') || '-'}
                </div>
                <div style={{ color: '#9ca3af', fontSize: '0.76rem', lineHeight: 1.6 }}>
                  趋势改善 {(operatorHistoryResponse?.summary.job_runs.observability.improving_job_keys || []).map(getAdminJobKeyLabel).join(' / ') || '-'} ·
                  趋势恶化 {(operatorHistoryResponse?.summary.job_runs.observability.worsening_job_keys || []).map(getAdminJobKeyLabel).join(' / ') || '-'} ·
                  恢复抖动 {(operatorHistoryResponse?.summary.job_runs.observability.flapping_job_keys || []).map(getAdminJobKeyLabel).join(' / ') || '-'} ·
                  观察队列 {(operatorHistoryResponse?.summary.job_runs.observability.watch_job_keys || []).map(getAdminJobKeyLabel).join(' / ') || '-'} ·
                  反复发病 {(operatorHistoryResponse?.summary.job_runs.observability.recurring_incident_job_keys || []).map(getAdminJobKeyLabel).join(' / ') || '-'} ·
                  慢恢复队列 {(operatorHistoryResponse?.summary.job_runs.observability.slow_recovery_job_keys || []).map(getAdminJobKeyLabel).join(' / ') || '-'} ·
                  严重慢恢复 {(operatorHistoryResponse?.summary.job_runs.observability.critical_recovery_job_keys || []).map(getAdminJobKeyLabel).join(' / ') || '-'}
                </div>
                <div style={{ color: '#9ca3af', fontSize: '0.76rem', lineHeight: 1.6 }}>
                  最长恢复 {operatorHistoryResponse?.summary.job_runs.observability.longest_recovery_job_key
                    ? `${getAdminJobKeyLabel(operatorHistoryResponse.summary.job_runs.observability.longest_recovery_job_key)} · ${formatDurationMinutes(operatorHistoryResponse.summary.job_runs.observability.longest_recovery_duration_minutes)}`
                    : '-'}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                  <div style={{ background: '#1f1208', border: '1px solid #78350f', borderRadius: '10px', padding: '8px 10px', color: '#fdba74', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    backlog 作业: {operatorHistoryResponse?.summary.job_runs.observability.backlog_job_count ?? 0}
                  </div>
                  <div style={{ background: '#0a1f18', border: '1px solid #065f46', borderRadius: '10px', padding: '8px 10px', color: '#a7f3d0', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    已恢复作业: {operatorHistoryResponse?.summary.job_runs.observability.recovered_job_count ?? 0}
                  </div>
                  <div style={{ background: '#2a1a0a', border: '1px solid #92400e', borderRadius: '10px', padding: '8px 10px', color: '#fde68a', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    重试热点: {operatorHistoryResponse?.summary.job_runs.observability.retry_hotspot_job_count ?? 0}
                  </div>
                </div>
                <div style={{ color: '#9ca3af', fontSize: '0.76rem', lineHeight: 1.6 }}>
                  最近成功 {formatDateTime(operatorHistoryResponse?.summary.job_runs.observability.latest_success_at)} ·
                  最近失败 {formatDateTime(operatorHistoryResponse?.summary.job_runs.observability.latest_error_at)} ·
                  最近失败原因 {operatorHistoryResponse?.summary.job_runs.observability.latest_error_message || '-'}
                </div>
                <div style={{ color: '#9ca3af', fontSize: '0.76rem', lineHeight: 1.6 }}>
                  backlog 最早失败 {formatDateTime(operatorHistoryResponse?.summary.job_runs.observability.oldest_backlog_error_at)} ·
                  已恢复队列 {(operatorHistoryResponse?.summary.job_runs.observability.recovered_job_keys || []).map(getAdminJobKeyLabel).join(' / ') || '-'} ·
                  重试热点 {(operatorHistoryResponse?.summary.job_runs.observability.retry_hotspot_job_keys || []).map(getAdminJobKeyLabel).join(' / ') || '-'}
                </div>
                {operatorHistoryResponse?.summary.job_runs.latest ? (
                  <div style={{ background: '#0b0b0b', border: '1px solid #222', borderRadius: '10px', padding: '8px 10px', color: '#d4d4d4', fontSize: '0.76rem', lineHeight: 1.6 }}>
                    最近作业: {getAdminJobKeyLabel(operatorHistoryResponse.summary.job_runs.latest.job_key)} ·
                    {formatDateTime(operatorHistoryResponse.summary.job_runs.latest.executed_at)} ·
                    {operatorHistoryResponse.summary.job_runs.latest.trigger} ·
                    {operatorHistoryResponse.summary.job_runs.latest.status}
                  </div>
                ) : null}
                {(operatorHistoryResponse?.summary.job_runs.by_job_key || []).length ? (
                  <div style={{ display: 'grid', gap: '6px' }}>
                    {longRetentionKillboardJobs.length ? (
                      <div style={{ display: 'grid', gap: '6px', marginBottom: '6px' }}>
                        {longRetentionKillboardJobs.slice(0, 3).map((job, index) => (
                          <div
                            key={`job-killboard-${job.job_key}`}
                            style={{
                              background: job.retention_state === 'flapping'
                                ? '#3a0f0f'
                                : (job.retention_state === 'watch' ? '#2a1a0a' : '#0b0b0b'),
                              border: `1px solid ${job.retention_state === 'flapping'
                                ? '#7f1d1d'
                                : (job.retention_state === 'watch' ? '#92400e' : '#222')}`,
                              borderRadius: '10px',
                              padding: '8px 10px',
                              color: job.retention_state === 'flapping'
                                ? '#fecaca'
                                : (job.retention_state === 'watch' ? '#fde68a' : '#d4d4d4'),
                              fontSize: '0.75rem',
                              lineHeight: 1.6,
                            }}
                          >
                            <div>长保留先杀榜 #{index + 1} · {getAdminJobKeyLabel(job.job_key)} · {getRetentionStateLabel(job.retention_state)} · 分数 {job.escalation_priority_score}</div>
                            <div>长窗口失败率 {job.long_window_error_rate}% · 反复发病 {job.recurring_incident_count} · 抖动 {job.recovery_flap_count}</div>
                            <div>恢复耗时 {formatDurationMinutes(job.latest_recovery_duration_minutes)} · 趋势 {job.error_trend === 'worsening' ? '恶化' : (job.error_trend === 'improving' ? '改善' : (job.error_trend === 'steady' ? '持平' : '历史不足'))} · 最近执行 {formatDateTime(job.latest_executed_at)}</div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {(operatorHistoryResponse?.summary.job_runs.by_job_key || [])
                      .slice()
                      .sort((left, right) => {
                        const scoreDiff = right.escalation_priority_score - left.escalation_priority_score;
                        if (scoreDiff !== 0) {
                          return scoreDiff;
                        }
                        return String(left.job_key).localeCompare(String(right.job_key));
                      })
                      .map((job) => (
                      <div
                        key={`job-key-summary-${job.job_key}`}
                        style={{
                          background: job.alert_level === 'critical'
                            ? '#3a0f0f'
                            : (job.alert_level === 'warning' ? '#2a1a0a' : '#0b0b0b'),
                          border: `1px solid ${job.alert_level === 'critical'
                            ? '#7f1d1d'
                            : (job.alert_level === 'warning' ? '#92400e' : '#222')}`,
                          borderRadius: '10px',
                          padding: '8px 10px',
                          color: job.alert_level === 'critical'
                            ? '#fecaca'
                            : (job.alert_level === 'warning' ? '#fde68a' : '#d4d4d4'),
                          fontSize: '0.75rem',
                          lineHeight: 1.6,
                        }}
                      >
                        <div>{getAdminJobKeyLabel(job.job_key)} · 共 {job.total_entries} 条 · {job.alert_level === 'critical' ? '严重' : (job.alert_level === 'warning' ? '预警' : '健康')} · 优先级 {job.escalation_priority_tier === 'urgent' ? '紧急' : (job.escalation_priority_tier === 'high' ? '高' : (job.escalation_priority_tier === 'medium' ? '中' : '低'))} · 分数 {job.escalation_priority_score}</div>
                        <div>成功 {job.success_entries} · 失败 {job.error_entries} · 最近执行 {formatDateTime(job.latest_executed_at)} · {job.latest_trigger || '-'} · {job.latest_status || '-'}</div>
                        <div>最近成功 {formatDateTime(job.latest_success_at)} · 最近恢复 {formatDateTime(job.latest_recovery_at)} · 恢复耗时 {formatDurationMinutes(job.latest_recovery_duration_minutes)}</div>
                        <div>近窗口成功 {job.recent_window_success_entries} · 近窗口失败 {job.recent_window_error_entries}/{job.recent_window_entries} · backlog {job.backlog_state === 'active' ? '积压中' : (job.backlog_state === 'recovered' ? '已恢复' : '清空')}</div>
                        <div>前窗口失败 {job.previous_window_error_entries}/{job.previous_window_entries} · 趋势 {job.error_trend === 'worsening' ? '恶化' : (job.error_trend === 'improving' ? '改善' : (job.error_trend === 'steady' ? '持平' : '历史不足'))} · 连续失败 {job.consecutive_error_count}</div>
                        <div>长窗口失败 {job.long_window_error_entries}/{job.long_window_entries} · 长窗口失败率 {job.long_window_error_rate}% · 反复发病 {job.recurring_incident_count} · 抖动 {job.recovery_flap_count}</div>
                        <div>长保留状态 {job.retention_state === 'flapping' ? '抖动' : (job.retention_state === 'watch' ? '观察' : '稳定')}</div>
                        <div>重试压力 {job.retry_pressure_level === 'high' ? '高' : (job.retry_pressure_level === 'elevated' ? '抬升' : '低')} · 最近失败 {formatDateTime(job.latest_error_at)} · {job.latest_error_message || '-'}</div>
                      </div>
                    ))}
                  </div>
                ) : null}
                {(operatorHistoryResponse?.summary.job_runs.observability.recent_failures || []).length ? (
                  <div style={{ display: 'grid', gap: '6px' }}>
                    {(operatorHistoryResponse?.summary.job_runs.observability.recent_failures || []).map((run) => (
                      <div
                        key={`job-run-failure-${run.run_id}`}
                        style={{
                          background: '#140f0f',
                          border: '1px solid #3f1d1d',
                          borderRadius: '10px',
                          padding: '8px 10px',
                          color: '#f5d0d0',
                          fontSize: '0.75rem',
                          lineHeight: 1.6,
                        }}
                      >
                        <div>{getAdminJobKeyLabel(run.job_key)} · {formatDateTime(run.executed_at)} · {run.trigger} · {run.status}</div>
                        <div>错误 {run.error_message || '-'} · 尝试 {run.attempted} · 补写 {run.repaired} · 跳过 {run.skipped}</div>
                      </div>
                    ))}
                  </div>
                ) : null}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={handleRepairOperatorHistoryAudit}
                    disabled={operatorHistoryRepairPending || !operatorHistoryResponse?.summary.health.durable_supported}
                    style={{ ...smallButtonStyle, background: '#7c3aed', borderColor: '#7c3aed' }}
                  >
                    {operatorHistoryRepairPending ? '修复中...' : '重试 durable 修复'}
                  </button>
                </div>
                {(operatorHistoryResponse?.summary.repair_runs.history || []).length ? (
                  <div style={{ display: 'grid', gap: '6px' }}>
                    {(operatorHistoryResponse?.summary.repair_runs.history || []).slice(0, 5).map((run) => (
                      <div
                        key={run.run_id}
                        style={{
                          background: '#0b0b0b',
                          border: '1px solid #222',
                          borderRadius: '10px',
                          padding: '8px 10px',
                          color: '#d4d4d4',
                          fontSize: '0.75rem',
                          lineHeight: 1.6,
                        }}
                      >
                        <div>{formatDateTime(run.executed_at)} · {run.trigger} · {run.status}</div>
                        <div>尝试 {run.attempted} · 补写 {run.repaired} · 跳过 {run.skipped} · 失败 {run.failed}</div>
                        <div>最近补写到 {formatDateTime(run.latest_repaired_requested_at)} · 错误 {run.error_message || '-'}</div>
                      </div>
                    ))}
                  </div>
                ) : null}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setOperatorHistoryKindFilter('all')}
                    style={{ ...smallButtonStyle, background: operatorHistoryKindFilter === 'all' ? '#1d4ed8' : '#1c1c1c', borderColor: operatorHistoryKindFilter === 'all' ? '#1d4ed8' : '#353535' }}
                  >
                    全部 {operatorHistoryResponse?.summary.total_entries ?? 0}
                  </button>
                  {(['approval', 'payout', 'budget_guard', 'budget_alert_guard'] as BatchActionKind[]).map((kind) => (
                    <button
                      key={`history-filter-${kind}`}
                      type="button"
                      onClick={() => setOperatorHistoryKindFilter(kind)}
                      style={{ ...smallButtonStyle, background: operatorHistoryKindFilter === kind ? '#0f766e' : '#1c1c1c', borderColor: operatorHistoryKindFilter === kind ? '#0f766e' : '#353535' }}
                    >
                      {getOperatorHistoryKindLabel(kind)} {operatorHistoryResponse?.summary.by_kind?.[kind] ?? 0}
                    </button>
                  ))}
                </div>
              </div>
              {filteredOperatorHistory.length ? (
                <div style={{ display: 'grid', gap: '10px' }}>
                  {filteredOperatorHistory.map((entry) => {
                    const entryTasks = collectTasksFromHistoryEntry(entry);
                    return (
                      <div
                        key={entry.id}
                        style={{
                          background: '#0b0b0b',
                          border: '1px solid #222',
                          borderRadius: '12px',
                          padding: '10px 12px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', marginBottom: '8px', flexWrap: 'wrap' }}>
                          <div style={{ color: '#d4d4d4', fontSize: '0.8rem', lineHeight: 1.6 }}>
                            <div>{entry.title}</div>
                            <div>{formatDateTime(entry.requested_at)} · {getOperatorHistoryKindLabel(entry.kind)} · {entry.status_label}</div>
                            <div>请求 {entry.summary.requested} · 已处理 {entry.summary.processed} · 成功 {entry.summary.updated} · 跳过 {entry.summary.skipped} · 缺失 {entry.summary.missing}</div>
                            <div>操作者: {entry.actor || '-'} · 说明: {entry.message || '-'}</div>
                          </div>
                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
                            <button
                              type="button"
                              onClick={() => handleImportHistoryTasksToPool(entryTasks, `历史记录「${entry.title}」`)}
                              disabled={!entryTasks.length}
                              style={{ ...smallButtonStyle, padding: '6px 10px', fontSize: '0.76rem' }}
                            >
                              导回选中池
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenHistoryTask(entryTasks[0].id)}
                              disabled={!entryTasks.length}
                              style={{ ...smallButtonStyle, padding: '6px 10px', fontSize: '0.76rem' }}
                            >
                              打开首个任务
                            </button>
                          </div>
                        </div>
                        <div style={{ display: 'grid', gap: '6px' }}>
                          {(entry.reason_groups || []).map((group) => {
                            const groupTasks = collectTasksFromHistoryGroups([group]);
                            return (
                              <div
                                key={`${entry.id}-${group.code}`}
                                style={{
                                  ...getBatchReasonGroupStyle(group.kind),
                                  borderRadius: '10px',
                                  padding: '8px 10px',
                                  fontSize: '0.76rem',
                                  lineHeight: 1.6,
                                }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginBottom: '4px', flexWrap: 'wrap' }}>
                                  <div style={{ fontWeight: 700 }}>{group.label} · {group.count}</div>
                                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                    <button
                                      type="button"
                                      onClick={() => handleImportHistoryTasksToPool(groupTasks, `分组「${group.label}」`)}
                                      disabled={!groupTasks.length}
                                      style={{ ...smallButtonStyle, padding: '4px 8px', fontSize: '0.72rem' }}
                                    >
                                      导回本组
                                    </button>
                                  </div>
                                </div>
                                <div style={{ display: 'grid', gap: '4px' }}>
                                  {group.tasks.length ? group.tasks.slice(0, 6).map((task) => (
                                    <div
                                      key={`${entry.id}-${group.code}-${task.id}`}
                                      style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center' }}
                                    >
                                      <div>#{task.id} · {task.title}</div>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenHistoryTask(task.id)}
                                        style={{ ...smallButtonStyle, padding: '4px 8px', fontSize: '0.72rem' }}
                                      >
                                        打开
                                      </button>
                                    </div>
                                  )) : (
                                    <div>本组暂无任务明细。</div>
                                  )}
                                  {group.tasks.length > 6 ? (
                                    <div>... 另有 {group.tasks.length - 6} 个任务</div>
                                  ) : null}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ color: '#9ca3af', fontSize: '0.84rem', lineHeight: 1.6 }}>
                  {(operatorHistoryResponse?.history || []).length
                    ? '当前筛选条件下没有对应的历史记录。'
                    : '共享运营历史暂为空。后续批量审核、批量发放、批量预算守卫都会持久记录在这里。'}
                </div>
              )}
            </div>

            <div style={panelStyle}>
              <h2 style={sectionTitleStyle}>策略同步观测</h2>
              <button
                type="button"
                onClick={handleFullPolicySync}
                disabled={fullPolicySyncPending || apiState === 'loading'}
                style={{ ...smallButtonStyle, background: '#0f766e', borderColor: '#0f766e', width: '100%', marginBottom: '12px' }}
              >
                {fullPolicySyncPending ? '全量同步中...' : '后台触发全量预算策略同步'}
              </button>
              {payoutResponse?.policy_sync ? (
                <div>
                  <div style={{ color: '#d4d4d4', fontSize: '0.88rem', lineHeight: 1.8, marginBottom: '12px' }}>
                    <div>运行 ID: {payoutResponse.policy_sync.run_id}</div>
                    <div>最近执行: {formatDateTime(payoutResponse.policy_sync.executed_at)}</div>
                    <div>触发方式: {payoutResponse.policy_sync.trigger}</div>
                    <div>执行状态: {payoutResponse.policy_sync.status}</div>
                    <div>最近错误: {payoutResponse.policy_sync.error_message || '-'}</div>
                    <div>扫描任务数: {payoutResponse.policy_sync.total_tasks}</div>
                    <div>耗尽预算候选: {payoutResponse.policy_sync.depleted_budget_candidates}</div>
                    <div>自动停发数: {payoutResponse.policy_sync.synced_budget_guard_pauses}</div>
                    <div>自动恢复数: {payoutResponse.policy_sync.synced_budget_guard_resumes}</div>
                    <div>跳过健康预算: {payoutResponse.policy_sync.skipped_budget_not_depleted}</div>
                    <div>跳过待恢复预算: {payoutResponse.policy_sync.skipped_resume_budget_not_healthy}</div>
                    <div>跳过已预算停发: {payoutResponse.policy_sync.skipped_already_budget_guard_paused}</div>
                    <div>跳过人工暂停: {payoutResponse.policy_sync.skipped_already_manually_paused}</div>
                  </div>

                  <div style={{ color: '#9ca3af', fontSize: '0.78rem', marginBottom: '8px' }}>
                    最近策略历史
                  </div>
                  <div style={{ display: 'grid', gap: '8px' }}>
                    {(payoutResponse.policy_sync_history || []).map((entry) => (
                      <div
                        key={entry.executed_at}
                        style={{
                          background: '#0b0b0b',
                          border: '1px solid #222',
                          borderRadius: '12px',
                          padding: '10px 12px',
                          color: '#d4d4d4',
                          fontSize: '0.8rem',
                          lineHeight: 1.6,
                        }}
                      >
                        <div>{formatDateTime(entry.executed_at)} · {entry.trigger} · {entry.status}</div>
                        <div>扫描 {entry.total_tasks} · 候选 {entry.depleted_budget_candidates} · 停发 {entry.synced_budget_guard_pauses} · 恢复 {entry.synced_budget_guard_resumes}</div>
                        <div>跳过健康 {entry.skipped_budget_not_depleted} · 跳过待恢复 {entry.skipped_resume_budget_not_healthy} · 跳过人工 {entry.skipped_already_manually_paused}</div>
                        <div>错误: {entry.error_message || '-'}</div>
                      </div>
                    ))}
                  </div>

                  <div style={{ color: '#9ca3af', fontSize: '0.78rem', margin: '14px 0 8px 0' }}>
                    最近一次运行明细
                  </div>
                  {latestPolicyRun ? (
                    <div style={{ display: 'grid', gap: '8px' }}>
                      <div style={{ color: '#d4d4d4', fontSize: '0.8rem', lineHeight: 1.6 }}>
                        {formatDateTime(latestPolicyRun.summary.executed_at)} · {latestPolicyRun.summary.trigger} · {latestPolicyRun.summary.status} · run `{latestPolicyRun.summary.run_id}`
                      </div>
                      {latestPolicyRun.outcomes.length ? latestPolicyRun.outcomes.map((outcome) => (
                        <div
                          key={`${latestPolicyRun.summary.run_id}-${outcome.task_id}`}
                          style={{
                            background: '#0b0b0b',
                            border: '1px solid #222',
                            borderRadius: '12px',
                            padding: '10px 12px',
                            color: '#d4d4d4',
                            fontSize: '0.8rem',
                            lineHeight: 1.6,
                          }}
                        >
                          <div>#{outcome.task_id} · {outcome.task_title} · {outcome.action} · {outcome.synced ? '已写入' : '仅观察'}</div>
                          <div>预算: {outcome.budget_status} · 剩余 {outcome.estimated_budget_remaining == null ? '-' : formatTonLike(outcome.estimated_budget_remaining)} · 已花 {outcome.estimated_budget_spent == null ? '-' : formatTonLike(outcome.estimated_budget_spent)}</div>
                          <div>发放: {outcome.payout_status} · 操作者: {outcome.payout_reviewed_by || '-'} · 原因: {outcome.payout_reason || '-'}</div>
                          <div>{outcome.message}</div>
                        </div>
                      )) : (
                        <div style={{ color: '#9ca3af', fontSize: '0.8rem', lineHeight: 1.6 }}>
                          最近一次运行没有记录到任务级明细。
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div style={{ color: '#9ca3af', fontSize: '0.84rem', lineHeight: 1.6 }}>
                  暂无最近一次 cron 策略同步记录。执行一次 `cron-task-payout-policy` 后会在这里展示最新摘要。
                </div>
              )}
            </div>

            <div style={panelStyle}>
              <h2 style={sectionTitleStyle}>审核操作</h2>
              <form onSubmit={handleApprovalUpdate}>
                <div style={{ marginBottom: '12px' }}>
                  <label style={labelStyle}>审核状态</label>
                  <select
                    value={approvalForm.status}
                    onChange={(event) => setApprovalForm((current) => ({ ...current, status: event.target.value }))}
                    style={inputStyle}
                  >
                    <option value="pending">pending</option>
                    <option value="approved">approved</option>
                    <option value="rejected">rejected</option>
                  </select>
                </div>

                <div style={{ marginBottom: '12px' }}>
                  <label style={labelStyle}>审核备注</label>
                  <textarea
                    value={approvalForm.reason}
                    onChange={(event) => setApprovalForm((current) => ({ ...current, reason: event.target.value }))}
                    style={{ ...inputStyle, minHeight: '88px', resize: 'vertical' }}
                    placeholder="例如：文案需要调整 / 审核通过 / 存在风险"
                  />
                </div>

                <div style={{ color: '#9ca3af', fontSize: '0.8rem', lineHeight: 1.6, marginBottom: '12px' }}>
                  当前状态: {approvalDetail?.approval.status || selectedTask?.approval_status || '-'}，原因: {approvalDetail?.approval.reason || selectedTask?.approval_reason || '-'}
                </div>

                <button
                  type="submit"
                  disabled={approvalPending || !selectedTaskId}
                  style={{ ...smallButtonStyle, background: '#ca8a04', borderColor: '#ca8a04', width: '100%' }}
                >
                  {approvalPending ? '提交中...' : '更新审核状态'}
                </button>
              </form>

              <div style={{ color: '#9ca3af', fontSize: '0.8rem', lineHeight: 1.6, marginTop: '12px', marginBottom: '12px' }}>
                选中池任务: {selectedBulkTasks.length ? selectedBulkTasks.map((task) => `#${task.id} ${task.title}`).join('；') : '暂无'}
              </div>
              <button
                type="button"
                onClick={handleBulkApprovalUpdate}
                disabled={bulkApprovalPending || !bulkSelectedTaskIds.length}
                style={{ ...smallButtonStyle, background: '#a16207', borderColor: '#a16207', width: '100%', marginBottom: '14px' }}
              >
                {bulkApprovalPending ? '批量提交中...' : `批量更新 ${bulkSelectedTaskIds.length} 个任务审核状态`}
              </button>

              <div style={{ marginTop: '14px', color: '#9ca3af', fontSize: '0.78rem', marginBottom: '8px' }}>
                最近审核历史
              </div>
              <div style={{ display: 'grid', gap: '8px' }}>
                {(approvalDetail?.approval_history || []).length ? (approvalDetail?.approval_history || []).map((entry, index) => (
                  <div
                    key={`${entry.reviewed_at}-${index}`}
                    style={{
                      background: '#0b0b0b',
                      border: '1px solid #222',
                      borderRadius: '12px',
                      padding: '10px 12px',
                      color: '#d4d4d4',
                      fontSize: '0.8rem',
                      lineHeight: 1.6,
                    }}
                  >
                    <div>{formatDateTime(entry.reviewed_at)} · {`${entry.previous_status || 'none'} -> ${entry.status}`}</div>
                    <div>操作者: {entry.reviewed_by || '-'} · 原因: {entry.reason || '-'}</div>
                  </div>
                )) : (
                  <div style={{ color: '#9ca3af', fontSize: '0.8rem', lineHeight: 1.6 }}>
                    当前任务还没有审核历史记录。
                  </div>
                )}
              </div>
            </div>

            <div style={panelStyle}>
              <h2 style={sectionTitleStyle}>发放控制</h2>
              <form onSubmit={handlePayoutUpdate}>
                <div style={{ marginBottom: '12px' }}>
                  <label style={labelStyle}>发放状态</label>
                  <select
                    value={payoutForm.status}
                    onChange={(event) => setPayoutForm((current) => ({ ...current, status: event.target.value }))}
                    style={inputStyle}
                  >
                    <option value="live">live</option>
                    <option value="paused">paused</option>
                  </select>
                </div>

                <div style={{ marginBottom: '12px' }}>
                  <label style={labelStyle}>发放备注</label>
                  <textarea
                    value={payoutForm.reason}
                    onChange={(event) => setPayoutForm((current) => ({ ...current, reason: event.target.value }))}
                    style={{ ...inputStyle, minHeight: '88px', resize: 'vertical' }}
                    placeholder="例如：预算观察中 / 临时停发 / 已恢复"
                  />
                </div>

                <div style={{ color: '#9ca3af', fontSize: '0.8rem', lineHeight: 1.6, marginBottom: '12px' }}>
                  当前状态: {selectedPayoutTask?.payout_status || selectedTask?.payout_status || '-'}，原因: {selectedPayoutTask?.payout_reason || selectedTask?.payout_reason || '-'}
                </div>

                <button
                  type="button"
                  disabled={budgetSyncPending || !selectedTaskId}
                  onClick={handleBudgetGuardSync}
                  style={{ ...smallButtonStyle, background: '#b91c1c', borderColor: '#b91c1c', width: '100%', marginBottom: '8px' }}
                >
                  {budgetSyncPending ? '同步中...' : '同步预算守卫策略'}
                </button>

                <button
                  type="submit"
                  disabled={payoutPending || !selectedTaskId}
                  style={{ ...smallButtonStyle, background: '#9333ea', borderColor: '#9333ea', width: '100%' }}
                >
                  {payoutPending ? '提交中...' : '更新发放状态'}
                </button>
              </form>

              <div style={{ marginTop: '16px', color: '#9ca3af', fontSize: '0.8rem', lineHeight: 1.6 }}>
                选中池任务: {selectedBulkTasks.length ? selectedBulkTasks.map((task) => `#${task.id} ${task.title}`).join('；') : '暂无'}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px', marginTop: '8px' }}>
                <button
                  type="button"
                  onClick={handleBulkBudgetGuardSyncForSelected}
                  disabled={bulkGuardPending || !bulkSelectedTaskIds.length}
                  style={{ ...smallButtonStyle, background: '#b91c1c', borderColor: '#b91c1c' }}
                >
                  {bulkGuardPending ? '批量同步中...' : '批量同步预算守卫'}
                </button>
                <button
                  type="button"
                  onClick={handleBulkPayoutUpdate}
                  disabled={bulkPayoutPending || !bulkSelectedTaskIds.length}
                  style={{ ...smallButtonStyle, background: '#7c3aed', borderColor: '#7c3aed' }}
                >
                  {bulkPayoutPending ? '批量提交中...' : '批量更新发放状态'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
