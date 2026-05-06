import { getTaskBudgetState, type TaskBudgetStatus } from './task-commercial';

export type TaskPayoutStatus = 'live' | 'paused';
export type TaskPayoutPolicySyncTrigger = 'cron' | 'admin';
export const TASK_PAYOUT_BUDGET_GUARD_REVIEWER = 'budget-guard';

export type TaskPayoutRecord = {
  status: TaskPayoutStatus;
  reviewed_at: string | null;
  reviewed_by: string | null;
  reason: string | null;
  source: 'reviewed' | 'legacy_default';
};

type TaskPayoutDb = {
  prepare(query: string): {
    bind(...values: unknown[]): {
      first(): Promise<Record<string, any> | null>;
      run(): Promise<unknown>;
    };
  };
};

const TASK_PAYOUT_CACHE_KEY_PREFIX = 'task_payout:';
const TASK_PAYOUT_POLICY_SYNC_CACHE_KEY = 'task_payout_policy_sync:last';
const TASK_PAYOUT_POLICY_SYNC_HISTORY_CACHE_KEY = 'task_payout_policy_sync:history';
const TASK_PAYOUT_POLICY_SYNC_RUN_HISTORY_CACHE_KEY = 'task_payout_policy_sync:runs';
const TASK_PAYOUT_POLICY_SYNC_HISTORY_LIMIT = 10;
const TASK_PAYOUT_POLICY_SYNC_RUN_HISTORY_LIMIT = 5;

export type TaskBudgetGuardSyncAction =
  | 'skipped_budget_not_depleted'
  | 'skipped_resume_budget_not_healthy'
  | 'skipped_already_budget_guard_paused'
  | 'skipped_already_manually_paused'
  | 'synced_budget_guard_pause'
  | 'synced_budget_guard_resume';

export type TaskBudgetGuardSyncTaskInput = {
  id: number | string;
  title: string;
  budget?: unknown;
  unit_price?: unknown;
  completion_count?: unknown;
};

export type TaskBudgetGuardTaskSnapshot = {
  id: number;
  title: string;
  budget_status: TaskBudgetStatus;
  budget_status_reason: string;
  estimated_budget_remaining: number | null;
  estimated_budget_spent: number | null;
};

export type TaskPayoutPolicySyncSummary = {
  run_id: string;
  executed_at: string;
  trigger: TaskPayoutPolicySyncTrigger;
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

export type TaskPayoutPolicySyncOutcomeRecord = {
  task_id: number;
  task_title: string;
  synced: boolean;
  action: TaskBudgetGuardSyncAction;
  message: string;
  budget_status: TaskBudgetStatus;
  budget_status_reason: string;
  estimated_budget_remaining: number | null;
  estimated_budget_spent: number | null;
  payout_status: TaskPayoutStatus;
  payout_reason: string | null;
  payout_reviewed_at: string | null;
  payout_reviewed_by: string | null;
  payout_source: TaskPayoutRecord['source'];
};

export type TaskPayoutPolicySyncRunRecord = {
  summary: TaskPayoutPolicySyncSummary;
  outcomes: TaskPayoutPolicySyncOutcomeRecord[];
};

export type TaskBudgetGuardSyncResult = {
  synced: boolean;
  action: TaskBudgetGuardSyncAction;
  task: TaskBudgetGuardTaskSnapshot;
  budget_guard: ReturnType<typeof getTaskBudgetState>;
  payout: TaskPayoutRecord;
  message: string;
};

function isTaskPayoutStatus(value: unknown): value is TaskPayoutStatus {
  return value === 'live' || value === 'paused';
}

export function getTaskPayoutCacheKey(taskId: string | number): string {
  return `${TASK_PAYOUT_CACHE_KEY_PREFIX}${String(taskId)}`;
}

function buildTaskPayoutPolicyRunId(
  trigger: TaskPayoutPolicySyncTrigger,
  executedAt: string,
): string {
  return `${trigger}:${executedAt}`;
}

async function persistCacheValue(
  db: TaskPayoutDb,
  key: string,
  value: unknown,
): Promise<void> {
  await db.prepare(`
    INSERT OR REPLACE INTO cache_store (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
  `).bind(key, JSON.stringify(value)).run();
}

export function getDefaultTaskPayoutRecord(): TaskPayoutRecord {
  return {
    status: 'live',
    reviewed_at: null,
    reviewed_by: null,
    reason: null,
    source: 'legacy_default',
  };
}

export function buildBudgetGuardPauseReason(remainingBudget?: number | null): string {
  if (typeof remainingBudget === 'number' && Number.isFinite(remainingBudget)) {
    return `预算守卫已触发自动停发，当前剩余预算 ${remainingBudget.toFixed(4)}`;
  }

  return '预算守卫已触发自动停发，当前任务预算已耗尽';
}

export function buildBudgetGuardResumeReason(remainingBudget?: number | null): string {
  if (typeof remainingBudget === 'number' && Number.isFinite(remainingBudget)) {
    return `预算守卫已解除自动停发，当前剩余预算 ${remainingBudget.toFixed(4)}`;
  }

  return '预算守卫已解除自动停发，当前任务预算已恢复到可继续发放状态';
}

export function isBudgetGuardPayoutRecord(record: Pick<TaskPayoutRecord, 'reviewed_by' | 'reason'> | null | undefined): boolean {
  return record?.reviewed_by === TASK_PAYOUT_BUDGET_GUARD_REVIEWER
    || (typeof record?.reason === 'string' && record.reason.includes('预算守卫'));
}

export function buildTaskBudgetGuardTaskSnapshot(task: TaskBudgetGuardSyncTaskInput) {
  const budgetState = getTaskBudgetState(task);

  return {
    id: Number(task.id),
    title: task.title,
    budget_status: budgetState.budget_status,
    budget_status_reason: budgetState.budget_status_reason,
    estimated_budget_remaining: budgetState.estimated_budget_remaining,
    estimated_budget_spent: budgetState.estimated_budget_spent,
  };
}

export function buildTaskPayoutPolicySyncOutcomeRecord(
  result: TaskBudgetGuardSyncResult,
): TaskPayoutPolicySyncOutcomeRecord {
  return {
    task_id: result.task.id,
    task_title: result.task.title,
    synced: result.synced,
    action: result.action,
    message: result.message,
    budget_status: result.task.budget_status,
    budget_status_reason: result.task.budget_status_reason,
    estimated_budget_remaining: result.task.estimated_budget_remaining,
    estimated_budget_spent: result.task.estimated_budget_spent,
    payout_status: result.payout.status,
    payout_reason: result.payout.reason,
    payout_reviewed_at: result.payout.reviewed_at,
    payout_reviewed_by: result.payout.reviewed_by,
    payout_source: result.payout.source,
  };
}

export function parseTaskPayoutPolicySyncSummary(rawValue: unknown): TaskPayoutPolicySyncSummary | null {
  if (typeof rawValue !== 'string' || !rawValue.trim()) {
    return null;
  }

  try {
    const parsed = JSON.parse(rawValue) as Record<string, unknown>;
    if (
      typeof parsed.executed_at !== 'string'
      || (parsed.trigger !== 'cron' && parsed.trigger !== 'admin')
    ) {
      return null;
    }

    const trigger = parsed.trigger as TaskPayoutPolicySyncTrigger;
    const executedAt = parsed.executed_at;

    return {
      run_id: typeof parsed.run_id === 'string' && parsed.run_id.trim()
        ? parsed.run_id
        : buildTaskPayoutPolicyRunId(trigger, executedAt),
      executed_at: executedAt,
      trigger,
      status: parsed.status === 'error' ? 'error' : 'success',
      error_message: typeof parsed.error_message === 'string' ? parsed.error_message : null,
      total_tasks: Number(parsed.total_tasks || 0),
      depleted_budget_candidates: Number(parsed.depleted_budget_candidates || 0),
      synced_budget_guard_pauses: Number(parsed.synced_budget_guard_pauses || 0),
      synced_budget_guard_resumes: Number(parsed.synced_budget_guard_resumes || 0),
      skipped_budget_not_depleted: Number(parsed.skipped_budget_not_depleted || 0),
      skipped_resume_budget_not_healthy: Number(parsed.skipped_resume_budget_not_healthy || 0),
      skipped_already_budget_guard_paused: Number(parsed.skipped_already_budget_guard_paused || 0),
      skipped_already_manually_paused: Number(parsed.skipped_already_manually_paused || 0),
    };
  } catch {
    return null;
  }
}

function parseTaskPayoutPolicySyncOutcomeRecord(
  rawValue: unknown,
): TaskPayoutPolicySyncOutcomeRecord | null {
  if (!rawValue || typeof rawValue !== 'object') {
    return null;
  }

  const parsed = rawValue as Record<string, unknown>;
  if (
    typeof parsed.task_id !== 'number'
    || typeof parsed.task_title !== 'string'
    || typeof parsed.action !== 'string'
    || typeof parsed.message !== 'string'
    || typeof parsed.budget_status !== 'string'
    || !isTaskPayoutStatus(parsed.payout_status)
  ) {
    return null;
  }

  return {
    task_id: parsed.task_id,
    task_title: parsed.task_title,
    synced: Boolean(parsed.synced),
    action: parsed.action as TaskBudgetGuardSyncAction,
    message: parsed.message,
    budget_status: parsed.budget_status as TaskBudgetStatus,
    budget_status_reason: typeof parsed.budget_status_reason === 'string' ? parsed.budget_status_reason : '',
    estimated_budget_remaining: typeof parsed.estimated_budget_remaining === 'number'
      ? parsed.estimated_budget_remaining
      : null,
    estimated_budget_spent: typeof parsed.estimated_budget_spent === 'number'
      ? parsed.estimated_budget_spent
      : null,
    payout_status: parsed.payout_status,
    payout_reason: typeof parsed.payout_reason === 'string' ? parsed.payout_reason : null,
    payout_reviewed_at: typeof parsed.payout_reviewed_at === 'string' ? parsed.payout_reviewed_at : null,
    payout_reviewed_by: typeof parsed.payout_reviewed_by === 'string' ? parsed.payout_reviewed_by : null,
    payout_source: parsed.payout_source === 'reviewed' ? 'reviewed' : 'legacy_default',
  };
}

export function parseTaskPayoutPolicySyncHistory(rawValue: unknown): TaskPayoutPolicySyncSummary[] {
  if (typeof rawValue !== 'string' || !rawValue.trim()) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .map((item) => parseTaskPayoutPolicySyncSummary(JSON.stringify(item)))
      .filter((item): item is TaskPayoutPolicySyncSummary => item !== null)
      .slice(0, TASK_PAYOUT_POLICY_SYNC_HISTORY_LIMIT);
  } catch {
    return [];
  }
}

export function parseTaskPayoutPolicySyncRunHistory(rawValue: unknown): TaskPayoutPolicySyncRunRecord[] {
  if (typeof rawValue !== 'string' || !rawValue.trim()) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .map((item) => {
        if (!item || typeof item !== 'object') {
          return null;
        }

        const summary = parseTaskPayoutPolicySyncSummary(JSON.stringify((item as Record<string, unknown>).summary));
        if (!summary) {
          return null;
        }

        const rawOutcomes = (item as Record<string, unknown>).outcomes;
        const outcomes = Array.isArray(rawOutcomes)
          ? rawOutcomes
            .map((entry) => parseTaskPayoutPolicySyncOutcomeRecord(entry))
            .filter((entry): entry is TaskPayoutPolicySyncOutcomeRecord => entry !== null)
          : [];

        return {
          summary,
          outcomes,
        };
      })
      .filter((item): item is TaskPayoutPolicySyncRunRecord => item !== null)
      .slice(0, TASK_PAYOUT_POLICY_SYNC_RUN_HISTORY_LIMIT);
  } catch {
    return [];
  }
}

export function parseTaskPayoutRecord(rawValue: unknown): TaskPayoutRecord {
  if (typeof rawValue !== 'string' || !rawValue.trim()) {
    return getDefaultTaskPayoutRecord();
  }

  try {
    const parsed = JSON.parse(rawValue) as Record<string, unknown>;
    if (!isTaskPayoutStatus(parsed.status)) {
      return getDefaultTaskPayoutRecord();
    }

    return {
      status: parsed.status,
      reviewed_at: typeof parsed.reviewed_at === 'string' ? parsed.reviewed_at : null,
      reviewed_by: typeof parsed.reviewed_by === 'string' ? parsed.reviewed_by : null,
      reason: typeof parsed.reason === 'string' ? parsed.reason : null,
      source: 'reviewed',
    };
  } catch {
    return getDefaultTaskPayoutRecord();
  }
}

export async function getTaskPayoutRecord(
  db: TaskPayoutDb,
  taskId: string | number,
): Promise<TaskPayoutRecord> {
  const row = await db.prepare(`
    SELECT value
    FROM cache_store
    WHERE key = ?
    LIMIT 1
  `).bind(getTaskPayoutCacheKey(taskId)).first();

  return parseTaskPayoutRecord(row?.value);
}

export async function getLastTaskPayoutPolicySyncSummary(
  db: TaskPayoutDb,
): Promise<TaskPayoutPolicySyncSummary | null> {
  const row = await db.prepare(`
    SELECT value
    FROM cache_store
    WHERE key = ?
    LIMIT 1
  `).bind(TASK_PAYOUT_POLICY_SYNC_CACHE_KEY).first();

  return parseTaskPayoutPolicySyncSummary(row?.value);
}

export async function getTaskPayoutPolicySyncHistory(
  db: TaskPayoutDb,
): Promise<TaskPayoutPolicySyncSummary[]> {
  const row = await db.prepare(`
    SELECT value
    FROM cache_store
    WHERE key = ?
    LIMIT 1
  `).bind(TASK_PAYOUT_POLICY_SYNC_HISTORY_CACHE_KEY).first();

  return parseTaskPayoutPolicySyncHistory(row?.value);
}

export async function getTaskPayoutPolicySyncRunHistory(
  db: TaskPayoutDb,
): Promise<TaskPayoutPolicySyncRunRecord[]> {
  const row = await db.prepare(`
    SELECT value
    FROM cache_store
    WHERE key = ?
    LIMIT 1
  `).bind(TASK_PAYOUT_POLICY_SYNC_RUN_HISTORY_CACHE_KEY).first();

  return parseTaskPayoutPolicySyncRunHistory(row?.value);
}

export async function recordTaskPayout(
  db: TaskPayoutDb,
  taskId: string | number,
  payload: {
    status: TaskPayoutStatus;
    reviewedBy?: string | null;
    reason?: string | null;
  },
): Promise<TaskPayoutRecord> {
  const record = {
    status: payload.status,
    reviewed_at: new Date().toISOString(),
    reviewed_by: payload.reviewedBy || null,
    reason: payload.reason || null,
  };

  await persistCacheValue(db, getTaskPayoutCacheKey(taskId), record);

  return {
    ...record,
    source: 'reviewed',
  };
}

export async function recordTaskPayoutPolicySyncSummary(
  db: TaskPayoutDb,
  payload: Omit<TaskPayoutPolicySyncSummary, 'executed_at' | 'run_id'> & {
    executed_at?: string;
    run_id?: string;
    outcomes?: TaskPayoutPolicySyncOutcomeRecord[];
  },
): Promise<TaskPayoutPolicySyncSummary> {
  const executedAt = payload.executed_at || new Date().toISOString();
  const trigger = payload.trigger === 'admin' ? 'admin' : 'cron';
  const summary: TaskPayoutPolicySyncSummary = {
    run_id: payload.run_id || buildTaskPayoutPolicyRunId(trigger, executedAt),
    executed_at: executedAt,
    trigger,
    status: payload.status === 'error' ? 'error' : 'success',
    error_message: typeof payload.error_message === 'string' ? payload.error_message : null,
    total_tasks: Number(payload.total_tasks || 0),
    depleted_budget_candidates: Number(payload.depleted_budget_candidates || 0),
    synced_budget_guard_pauses: Number(payload.synced_budget_guard_pauses || 0),
    synced_budget_guard_resumes: Number(payload.synced_budget_guard_resumes || 0),
    skipped_budget_not_depleted: Number(payload.skipped_budget_not_depleted || 0),
    skipped_resume_budget_not_healthy: Number(payload.skipped_resume_budget_not_healthy || 0),
    skipped_already_budget_guard_paused: Number(payload.skipped_already_budget_guard_paused || 0),
    skipped_already_manually_paused: Number(payload.skipped_already_manually_paused || 0),
  };

  await persistCacheValue(db, TASK_PAYOUT_POLICY_SYNC_CACHE_KEY, summary);

  const currentHistory = await getTaskPayoutPolicySyncHistory(db);
  const nextHistory = [summary, ...currentHistory].slice(0, TASK_PAYOUT_POLICY_SYNC_HISTORY_LIMIT);

  await persistCacheValue(db, TASK_PAYOUT_POLICY_SYNC_HISTORY_CACHE_KEY, nextHistory);

  const normalizedOutcomes = Array.isArray(payload.outcomes) ? payload.outcomes : [];
  const currentRunHistory = await getTaskPayoutPolicySyncRunHistory(db);
  const nextRunHistory = [
    {
      summary,
      outcomes: normalizedOutcomes,
    },
    ...currentRunHistory,
  ].slice(0, TASK_PAYOUT_POLICY_SYNC_RUN_HISTORY_LIMIT);

  await persistCacheValue(db, TASK_PAYOUT_POLICY_SYNC_RUN_HISTORY_CACHE_KEY, nextRunHistory);

  return summary;
}

export async function recordTaskPayoutPolicySyncFailure(
  db: TaskPayoutDb,
  trigger: TaskPayoutPolicySyncTrigger,
  errorMessage: string,
): Promise<TaskPayoutPolicySyncSummary> {
  return recordTaskPayoutPolicySyncSummary(db, {
    trigger,
    status: 'error',
    error_message: errorMessage,
    total_tasks: 0,
    depleted_budget_candidates: 0,
    synced_budget_guard_pauses: 0,
    synced_budget_guard_resumes: 0,
    skipped_budget_not_depleted: 0,
    skipped_resume_budget_not_healthy: 0,
    skipped_already_budget_guard_paused: 0,
    skipped_already_manually_paused: 0,
    outcomes: [],
  });
}

export async function syncTaskBudgetGuardPolicy(
  db: TaskPayoutDb,
  task: TaskBudgetGuardSyncTaskInput,
): Promise<TaskBudgetGuardSyncResult> {
  const budgetState = getTaskBudgetState(task);
  const taskSnapshot = buildTaskBudgetGuardTaskSnapshot(task);
  const currentPayout = await getTaskPayoutRecord(db, task.id);

  if (currentPayout.status === 'paused' && !isBudgetGuardPayoutRecord(currentPayout)) {
    return {
      synced: false,
      action: 'skipped_already_manually_paused',
      task: taskSnapshot,
      budget_guard: budgetState,
      payout: currentPayout,
      message: '任务当前已被人工暂停，自动策略不会覆盖人工发放控制',
    };
  }

  if (budgetState.is_budget_depleted) {
    if (currentPayout.status === 'paused' && isBudgetGuardPayoutRecord(currentPayout)) {
      return {
        synced: false,
        action: 'skipped_already_budget_guard_paused',
        task: taskSnapshot,
        budget_guard: budgetState,
        payout: currentPayout,
        message: '预算守卫已生效，无需重复停发',
      };
    }

    const payout = await recordTaskPayout(db, task.id, {
      status: 'paused',
      reason: buildBudgetGuardPauseReason(budgetState.estimated_budget_remaining),
      reviewedBy: TASK_PAYOUT_BUDGET_GUARD_REVIEWER,
    });

    return {
      synced: true,
      action: 'synced_budget_guard_pause',
      task: taskSnapshot,
      budget_guard: budgetState,
      payout,
      message: '预算守卫已触发自动停发',
    };
  }

  if (currentPayout.status === 'paused' && isBudgetGuardPayoutRecord(currentPayout)) {
    if (budgetState.budget_status !== 'healthy') {
      return {
        synced: false,
        action: 'skipped_resume_budget_not_healthy',
        task: taskSnapshot,
        budget_guard: budgetState,
        payout: currentPayout,
        message: '预算尚未恢复到健康区间，自动恢复发放仍将继续等待',
      };
    }

    const payout = await recordTaskPayout(db, task.id, {
      status: 'live',
      reason: buildBudgetGuardResumeReason(budgetState.estimated_budget_remaining),
      reviewedBy: TASK_PAYOUT_BUDGET_GUARD_REVIEWER,
    });

    return {
      synced: true,
      action: 'synced_budget_guard_resume',
      task: taskSnapshot,
      budget_guard: budgetState,
      payout,
      message: '预算守卫已确认预算恢复，任务发放已自动恢复为 live',
    };
  }

  return {
    synced: false,
    action: 'skipped_budget_not_depleted',
    task: taskSnapshot,
    budget_guard: budgetState,
    payout: currentPayout,
    message: '当前预算状态无需自动调整发放策略',
  };
}

export function summarizeTaskBudgetGuardSyncResults(
  results: Array<{ action: TaskBudgetGuardSyncAction }>,
) {
  return {
    synced_budget_guard_pauses: results.filter((item) => item.action === 'synced_budget_guard_pause').length,
    synced_budget_guard_resumes: results.filter((item) => item.action === 'synced_budget_guard_resume').length,
    skipped_budget_not_depleted: results.filter((item) => item.action === 'skipped_budget_not_depleted').length,
    skipped_resume_budget_not_healthy: results.filter((item) => item.action === 'skipped_resume_budget_not_healthy').length,
    skipped_already_budget_guard_paused: results.filter((item) => item.action === 'skipped_already_budget_guard_paused').length,
    skipped_already_manually_paused: results.filter((item) => item.action === 'skipped_already_manually_paused').length,
  };
}

export async function runTaskBudgetGuardPolicySync(
  db: TaskPayoutDb,
  tasks: TaskBudgetGuardSyncTaskInput[],
  options: {
    trigger: TaskPayoutPolicySyncTrigger;
  },
): Promise<{
  summary: TaskPayoutPolicySyncSummary;
  outcomes: TaskBudgetGuardSyncResult[];
  audit_run: TaskPayoutPolicySyncRunRecord;
}> {
  const outcomes: TaskBudgetGuardSyncResult[] = [];

  for (const task of tasks) {
    outcomes.push(await syncTaskBudgetGuardPolicy(db, task));
  }

  const summaryCounts = summarizeTaskBudgetGuardSyncResults(outcomes);
  const auditOutcomes = outcomes.map((result) => buildTaskPayoutPolicySyncOutcomeRecord(result));
  const summary = await recordTaskPayoutPolicySyncSummary(db, {
    trigger: options.trigger,
    status: 'success',
    error_message: null,
    total_tasks: tasks.length,
    depleted_budget_candidates: outcomes.filter((item) => item.budget_guard.is_budget_depleted).length,
    ...summaryCounts,
    outcomes: auditOutcomes,
  });

  return {
    summary,
    outcomes,
    audit_run: {
      summary,
      outcomes: auditOutcomes,
    },
  };
}
