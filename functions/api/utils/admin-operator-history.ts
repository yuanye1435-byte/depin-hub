export type AdminOperatorHistoryReasonGroupKind = 'success' | 'skipped' | 'missing';

export type AdminOperatorHistoryReasonGroup = {
  code: string;
  label: string;
  kind: AdminOperatorHistoryReasonGroupKind;
  count: number;
  tasks: Array<{ id: number; title: string }>;
};

export type AdminOperatorHistoryActionKind =
  | 'approval'
  | 'payout'
  | 'budget_guard'
  | 'budget_alert_guard';

export type AdminOperatorHistoryEntry = {
  id: string;
  kind: AdminOperatorHistoryActionKind;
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
  reason_groups: AdminOperatorHistoryReasonGroup[];
};

export type AdminOperatorHistoryHealthSummary = {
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

export type AdminOperatorHistoryRepairSummary = {
  durable_supported: boolean;
  attempted: number;
  repaired: number;
  skipped: number;
  failed: number;
  latest_repaired_requested_at: string | null;
  health: AdminOperatorHistoryHealthSummary;
};

export type AdminOperatorHistoryRepairRunSummary = {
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
};

export type AdminOperatorHistoryRepairRunStorageSummary = {
  durable_supported: boolean;
  durable_entries: number;
  cache_entries: number;
  mode: 'durable_unavailable' | 'cache_only' | 'mixed' | 'mirrored';
};

export type AdminOperatorHistoryRepairRunObservabilitySummary = {
  total_entries: number;
  success_entries: number;
  error_entries: number;
  latest_success_at: string | null;
  latest_error_at: string | null;
  latest_error_message: string | null;
  recent_failures: AdminOperatorHistoryRepairRunSummary[];
};

export type AdminJobRunSummary = {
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
};

export type AdminJobRunByKeySummary = {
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
};

export type AdminJobRunsObservabilitySummary = {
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
  recent_failures: AdminJobRunSummary[];
};

export type AdminJobRunsSummary = {
  durable_supported: boolean;
  total_entries: number;
  job_keys: string[];
  latest: AdminJobRunSummary | null;
  recent: AdminJobRunSummary[];
  by_job_key: AdminJobRunByKeySummary[];
  observability: AdminJobRunsObservabilitySummary;
};

type AdminOperatorHistoryDb = {
  prepare(query: string): {
    bind(...values: unknown[]): {
      first(): Promise<Record<string, any> | null>;
      all(): Promise<{ results?: Array<Record<string, any>> } | Record<string, any>>;
      run(): Promise<unknown>;
    };
    first(): Promise<Record<string, any> | null>;
    all(): Promise<{ results?: Array<Record<string, any>> } | Record<string, any>>;
  };
  exec?(query: string): Promise<unknown>;
};

const ADMIN_OPERATOR_HISTORY_CACHE_KEY = 'admin_operator_history';
const ADMIN_OPERATOR_HISTORY_LIMIT = 12;
const ADMIN_OPERATOR_HISTORY_AUDIT_TABLE = 'admin_operator_audit_log';
const ADMIN_JOB_RUNS_TABLE = 'admin_job_runs';
const ADMIN_OPERATOR_HISTORY_REPAIR_JOB_KEY = 'operator_history_repair';
const ADMIN_OPERATOR_HISTORY_REPAIR_LATEST_CACHE_KEY = 'admin_operator_history_repair_latest';
const ADMIN_OPERATOR_HISTORY_REPAIR_HISTORY_CACHE_KEY = 'admin_operator_history_repair_history';
const ADMIN_OPERATOR_HISTORY_REPAIR_HISTORY_LIMIT = 10;
const ADMIN_OPERATOR_HISTORY_REPAIR_FAILURE_LIMIT = 3;
const ADMIN_JOB_RUNS_RECENT_LIMIT = 12;
const ADMIN_JOB_RUNS_GROUP_LIMIT = 6;
const ADMIN_JOB_RUNS_FAILURE_LIMIT = 5;
const ADMIN_JOB_RUNS_TREND_WINDOW_SIZE = 3;
const ADMIN_JOB_RUNS_LONG_RETENTION_LIMIT = 36;
const ADMIN_JOB_RUNS_SLOW_RECOVERY_MINUTES = 60;
const ADMIN_JOB_RUNS_CRITICAL_RECOVERY_MINUTES = 180;

function getRetentionStatePriority(state: AdminJobRunByKeySummary['retention_state']): number {
  if (state === 'flapping') {
    return 2;
  }
  if (state === 'watch') {
    return 1;
  }
  return 0;
}
const durableAuditSupportCache = new WeakMap<object, boolean>();
const durableJobRunSupportCache = new WeakMap<object, boolean>();

async function persistCacheValue(
  db: AdminOperatorHistoryDb,
  key: string,
  value: unknown,
): Promise<void> {
  await db.prepare(`
    INSERT OR REPLACE INTO cache_store (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
  `).bind(key, JSON.stringify(value)).run();
}

function parseReasonGroup(rawValue: unknown): AdminOperatorHistoryReasonGroup | null {
  if (!rawValue || typeof rawValue !== 'object') {
    return null;
  }

  const parsed = rawValue as Record<string, unknown>;
  if (
    typeof parsed.code !== 'string'
    || typeof parsed.label !== 'string'
    || (parsed.kind !== 'success' && parsed.kind !== 'skipped' && parsed.kind !== 'missing')
  ) {
    return null;
  }

  const rawTasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
  const tasks = rawTasks
    .map((task) => {
      if (!task || typeof task !== 'object') {
        return null;
      }

      const taskRecord = task as Record<string, unknown>;
      if (typeof taskRecord.id !== 'number' || typeof taskRecord.title !== 'string') {
        return null;
      }

      return {
        id: taskRecord.id,
        title: taskRecord.title,
      };
    })
    .filter((task): task is { id: number; title: string } => task !== null);

  return {
    code: parsed.code,
    label: parsed.label,
    kind: parsed.kind,
    count: typeof parsed.count === 'number' ? parsed.count : tasks.length,
    tasks,
  };
}

function parseJsonValue(rawValue: unknown): unknown {
  if (typeof rawValue !== 'string') {
    return rawValue;
  }

  try {
    return JSON.parse(rawValue);
  } catch {
    return rawValue;
  }
}

function parseRepairRunSummary(rawValue: unknown): AdminOperatorHistoryRepairRunSummary | null {
  if (!rawValue || typeof rawValue !== 'object') {
    return null;
  }

  const parsed = rawValue as Record<string, unknown>;
  if (
    typeof parsed.run_id !== 'string'
    || typeof parsed.executed_at !== 'string'
    || (parsed.trigger !== 'cron' && parsed.trigger !== 'admin')
    || (parsed.status !== 'success' && parsed.status !== 'error')
  ) {
    return null;
  }

  return {
    run_id: parsed.run_id,
    executed_at: parsed.executed_at,
    trigger: parsed.trigger,
    status: parsed.status,
    error_message: typeof parsed.error_message === 'string' ? parsed.error_message : null,
    durable_supported: Boolean(parsed.durable_supported),
    attempted: Number(parsed.attempted || 0),
    repaired: Number(parsed.repaired || 0),
    skipped: Number(parsed.skipped || 0),
    failed: Number(parsed.failed || 0),
    latest_repaired_requested_at: typeof parsed.latest_repaired_requested_at === 'string'
      ? parsed.latest_repaired_requested_at
      : null,
  };
}

function parseAdminJobRunSummary(rawValue: unknown): AdminJobRunSummary | null {
  if (!rawValue || typeof rawValue !== 'object') {
    return null;
  }

  const parsed = rawValue as Record<string, unknown>;
  const trigger = typeof parsed.trigger === 'string'
    ? parsed.trigger
    : (typeof parsed.trigger_source === 'string' ? parsed.trigger_source : null);
  if (
    typeof parsed.run_id !== 'string'
    || typeof parsed.job_key !== 'string'
    || typeof parsed.executed_at !== 'string'
    || typeof trigger !== 'string'
    || typeof parsed.status !== 'string'
  ) {
    return null;
  }

  return {
    run_id: parsed.run_id,
    job_key: parsed.job_key,
    executed_at: parsed.executed_at,
    trigger,
    status: parsed.status,
    error_message: typeof parsed.error_message === 'string' ? parsed.error_message : null,
    durable_supported: Boolean(parsed.durable_supported),
    attempted: Number(parsed.attempted || 0),
    repaired: Number(parsed.repaired || 0),
    skipped: Number(parsed.skipped || 0),
    failed: Number(parsed.failed || 0),
    latest_repaired_requested_at: typeof parsed.latest_repaired_requested_at === 'string'
      ? parsed.latest_repaired_requested_at
      : null,
  };
}

function parseHistoryEntry(rawValue: unknown): AdminOperatorHistoryEntry | null {
  if (!rawValue || typeof rawValue !== 'object') {
    return null;
  }

  const parsed = rawValue as Record<string, unknown>;
  if (
    typeof parsed.id !== 'string'
    || typeof parsed.title !== 'string'
    || typeof parsed.status_label !== 'string'
    || typeof parsed.requested_at !== 'string'
    || (parsed.kind !== 'approval' && parsed.kind !== 'payout' && parsed.kind !== 'budget_guard' && parsed.kind !== 'budget_alert_guard')
  ) {
    return null;
  }

  const summaryObject = parsed.summary && typeof parsed.summary === 'object'
    ? parsed.summary as Record<string, unknown>
    : {};
  const updatedTasks = Array.isArray(parsed.updated_tasks)
    ? parsed.updated_tasks
      .map((task) => {
        if (!task || typeof task !== 'object') {
          return null;
        }
        const taskRecord = task as Record<string, unknown>;
        if (typeof taskRecord.id !== 'number' || typeof taskRecord.title !== 'string') {
          return null;
        }
        return {
          id: taskRecord.id,
          title: taskRecord.title,
        };
      })
      .filter((task): task is { id: number; title: string } => task !== null)
    : [];

  const missingTaskIds = Array.isArray(parsed.missing_task_ids)
    ? parsed.missing_task_ids.filter((id): id is string => typeof id === 'string')
    : [];
  const reasonGroups = Array.isArray(parsed.reason_groups)
    ? parsed.reason_groups
      .map((group) => parseReasonGroup(group))
      .filter((group): group is AdminOperatorHistoryReasonGroup => group !== null)
    : [];

  return {
    id: parsed.id,
    kind: parsed.kind,
    title: parsed.title,
    status_label: parsed.status_label,
    requested_at: parsed.requested_at,
    actor: typeof parsed.actor === 'string' ? parsed.actor : null,
    message: typeof parsed.message === 'string' ? parsed.message : null,
    summary: {
      requested: Number(summaryObject.requested || 0),
      processed: Number(summaryObject.processed || 0),
      updated: Number(summaryObject.updated || 0),
      skipped: Number(summaryObject.skipped || 0),
      missing: Number(summaryObject.missing || 0),
    },
    updated_tasks: updatedTasks,
    missing_task_ids: missingTaskIds,
    reason_groups: reasonGroups,
  };
}

function normalizeHistoryEntries(entries: AdminOperatorHistoryEntry[]): AdminOperatorHistoryEntry[] {
  const entryMap = new Map<string, AdminOperatorHistoryEntry>();
  entries.forEach((entry) => {
    if (!entryMap.has(entry.id)) {
      entryMap.set(entry.id, entry);
    }
  });

  return Array.from(entryMap.values())
    .sort((left, right) => {
      const timeDiff = new Date(right.requested_at).getTime() - new Date(left.requested_at).getTime();
      if (timeDiff !== 0) {
        return timeDiff;
      }
      return right.id.localeCompare(left.id);
    })
    .slice(0, ADMIN_OPERATOR_HISTORY_LIMIT);
}

async function supportsDurableAdminOperatorHistory(db: AdminOperatorHistoryDb): Promise<boolean> {
  if (!db || typeof db !== 'object') {
    return false;
  }

  const cacheKey = db as object;
  if (durableAuditSupportCache.has(cacheKey)) {
    return durableAuditSupportCache.get(cacheKey) === true;
  }

  if (typeof db.exec !== 'function') {
    durableAuditSupportCache.set(cacheKey, false);
    return false;
  }

  try {
    const result = await db.exec(`
      SELECT 1
      FROM ${ADMIN_OPERATOR_HISTORY_AUDIT_TABLE}
      LIMIT 1
    `);
    const supported = typeof result !== 'undefined';
    durableAuditSupportCache.set(cacheKey, supported);
    return supported;
  } catch {
    durableAuditSupportCache.set(cacheKey, false);
    return false;
  }
}

async function supportsDurableAdminJobRuns(db: AdminOperatorHistoryDb): Promise<boolean> {
  if (!db || typeof db !== 'object') {
    return false;
  }

  const cacheKey = db as object;
  if (durableJobRunSupportCache.has(cacheKey)) {
    return durableJobRunSupportCache.get(cacheKey) === true;
  }

  if (typeof db.exec !== 'function') {
    durableJobRunSupportCache.set(cacheKey, false);
    return false;
  }

  try {
    const result = await db.exec(`
      SELECT 1
      FROM ${ADMIN_JOB_RUNS_TABLE}
      LIMIT 1
    `);
    const supported = typeof result !== 'undefined';
    durableJobRunSupportCache.set(cacheKey, supported);
    return supported;
  } catch {
    durableJobRunSupportCache.set(cacheKey, false);
    return false;
  }
}

async function getDurableAdminOperatorHistoryRepairRuns(
  db: AdminOperatorHistoryDb,
): Promise<AdminOperatorHistoryRepairRunSummary[]> {
  if (!(await supportsDurableAdminJobRuns(db))) {
    return [];
  }

  try {
    const result = await db.prepare(`
      SELECT
        run_id,
        executed_at,
        trigger_source,
        status,
        error_message,
        durable_supported,
        attempted,
        repaired,
        skipped,
        failed,
        latest_repaired_requested_at,
        payload_json
      FROM ${ADMIN_JOB_RUNS_TABLE}
      WHERE job_key = ?
      ORDER BY executed_at DESC, run_id DESC
      LIMIT ?
    `).bind(
      ADMIN_OPERATOR_HISTORY_REPAIR_JOB_KEY,
      ADMIN_OPERATOR_HISTORY_REPAIR_HISTORY_LIMIT,
    ).all();
    const rows = Array.isArray((result as { results?: Array<Record<string, any>> })?.results)
      ? (result as { results: Array<Record<string, any>> }).results
      : (Array.isArray(result) ? result as Array<Record<string, any>> : []);

    return rows
      .map((row) => parseRepairRunSummary({
        run_id: row.run_id,
        executed_at: row.executed_at,
        trigger: row.trigger_source,
        status: row.status,
        error_message: row.error_message,
        durable_supported: Boolean(row.durable_supported),
        attempted: row.attempted,
        repaired: row.repaired,
        skipped: row.skipped,
        failed: row.failed,
        latest_repaired_requested_at: row.latest_repaired_requested_at,
        ...(typeof row.payload_json === 'string' ? (parseJsonValue(row.payload_json) as Record<string, unknown> || {}) : {}),
      }))
      .filter((entry): entry is AdminOperatorHistoryRepairRunSummary => entry !== null);
  } catch {
    return [];
  }
}

async function getDurableAdminOperatorHistoryRepairRunCount(db: AdminOperatorHistoryDb): Promise<number> {
  if (!(await supportsDurableAdminJobRuns(db))) {
    return 0;
  }

  try {
    const row = await db.prepare(`
      SELECT COUNT(*) as total_entries
      FROM ${ADMIN_JOB_RUNS_TABLE}
      WHERE job_key = ?
    `).bind(ADMIN_OPERATOR_HISTORY_REPAIR_JOB_KEY).first();
    return Number((row as Record<string, unknown> | null)?.total_entries || 0);
  } catch {
    return 0;
  }
}

async function getDurableAdminOperatorHistoryRepairRunStats(
  db: AdminOperatorHistoryDb,
): Promise<{
  total_entries: number;
  success_entries: number;
  error_entries: number;
  latest_success_at: string | null;
  latest_error_at: string | null;
}> {
  if (!(await supportsDurableAdminJobRuns(db))) {
    return {
      total_entries: 0,
      success_entries: 0,
      error_entries: 0,
      latest_success_at: null,
      latest_error_at: null,
    };
  }

  try {
    const row = await db.prepare(`
      SELECT
        COUNT(*) as total_entries,
        SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success_entries,
        SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) as error_entries,
        MAX(CASE WHEN status = 'success' THEN executed_at ELSE NULL END) as latest_success_at,
        MAX(CASE WHEN status = 'error' THEN executed_at ELSE NULL END) as latest_error_at
      FROM ${ADMIN_JOB_RUNS_TABLE}
      WHERE job_key = ?
    `).bind(ADMIN_OPERATOR_HISTORY_REPAIR_JOB_KEY).first();

    return {
      total_entries: Number((row as Record<string, unknown> | null)?.total_entries || 0),
      success_entries: Number((row as Record<string, unknown> | null)?.success_entries || 0),
      error_entries: Number((row as Record<string, unknown> | null)?.error_entries || 0),
      latest_success_at: typeof (row as Record<string, unknown> | null)?.latest_success_at === 'string'
        ? (row as Record<string, unknown>).latest_success_at as string
        : null,
      latest_error_at: typeof (row as Record<string, unknown> | null)?.latest_error_at === 'string'
        ? (row as Record<string, unknown>).latest_error_at as string
        : null,
    };
  } catch {
    return {
      total_entries: 0,
      success_entries: 0,
      error_entries: 0,
      latest_success_at: null,
      latest_error_at: null,
    };
  }
}

async function getDurableAdminOperatorHistoryRepairFailureRuns(
  db: AdminOperatorHistoryDb,
): Promise<AdminOperatorHistoryRepairRunSummary[]> {
  if (!(await supportsDurableAdminJobRuns(db))) {
    return [];
  }

  try {
    const result = await db.prepare(`
      SELECT
        run_id,
        executed_at,
        trigger_source,
        status,
        error_message,
        durable_supported,
        attempted,
        repaired,
        skipped,
        failed,
        latest_repaired_requested_at,
        payload_json
      FROM ${ADMIN_JOB_RUNS_TABLE}
      WHERE job_key = ?
        AND status = 'error'
      ORDER BY executed_at DESC, run_id DESC
      LIMIT ?
    `).bind(
      ADMIN_OPERATOR_HISTORY_REPAIR_JOB_KEY,
      ADMIN_OPERATOR_HISTORY_REPAIR_FAILURE_LIMIT,
    ).all();
    const rows = Array.isArray((result as { results?: Array<Record<string, any>> })?.results)
      ? (result as { results: Array<Record<string, any>> }).results
      : (Array.isArray(result) ? result as Array<Record<string, any>> : []);

    return rows
      .map((row) => parseRepairRunSummary({
        run_id: row.run_id,
        executed_at: row.executed_at,
        trigger: row.trigger_source,
        status: row.status,
        error_message: row.error_message,
        durable_supported: Boolean(row.durable_supported),
        attempted: row.attempted,
        repaired: row.repaired,
        skipped: row.skipped,
        failed: row.failed,
        latest_repaired_requested_at: row.latest_repaired_requested_at,
        ...(typeof row.payload_json === 'string' ? (parseJsonValue(row.payload_json) as Record<string, unknown> || {}) : {}),
      }))
      .filter((entry): entry is AdminOperatorHistoryRepairRunSummary => entry !== null);
  } catch {
    return [];
  }
}

async function persistDurableAdminOperatorHistoryRepairRun(
  db: AdminOperatorHistoryDb,
  summary: AdminOperatorHistoryRepairRunSummary,
): Promise<boolean> {
  if (!(await supportsDurableAdminJobRuns(db))) {
    return false;
  }

  try {
    await db.prepare(`
      INSERT OR REPLACE INTO ${ADMIN_JOB_RUNS_TABLE} (
        run_id,
        job_key,
        executed_at,
        trigger_source,
        status,
        error_message,
        durable_supported,
        attempted,
        repaired,
        skipped,
        failed,
        latest_repaired_requested_at,
        payload_json
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      summary.run_id,
      ADMIN_OPERATOR_HISTORY_REPAIR_JOB_KEY,
      summary.executed_at,
      summary.trigger,
      summary.status,
      summary.error_message,
      summary.durable_supported ? 1 : 0,
      summary.attempted,
      summary.repaired,
      summary.skipped,
      summary.failed,
      summary.latest_repaired_requested_at,
      JSON.stringify(summary),
    ).run();
    return true;
  } catch {
    return false;
  }
}

async function getDurableAdminOperatorHistory(
  db: AdminOperatorHistoryDb,
): Promise<AdminOperatorHistoryEntry[]> {
  if (!(await supportsDurableAdminOperatorHistory(db))) {
    return [];
  }

  try {
    const result = await db.prepare(`
      SELECT
        id,
        kind,
        title,
        status_label,
        requested_at,
        actor,
        message,
        summary_json,
        updated_tasks_json,
        missing_task_ids_json,
        reason_groups_json
      FROM ${ADMIN_OPERATOR_HISTORY_AUDIT_TABLE}
      ORDER BY requested_at DESC, id DESC
      LIMIT ?
    `).bind(ADMIN_OPERATOR_HISTORY_LIMIT).all();
    const rows = Array.isArray((result as { results?: Array<Record<string, any>> })?.results)
      ? (result as { results: Array<Record<string, any>> }).results
      : (Array.isArray(result) ? result as Array<Record<string, any>> : []);

    return rows
      .map((row) => parseHistoryEntry({
        id: row.id,
        kind: row.kind,
        title: row.title,
        status_label: row.status_label,
        requested_at: row.requested_at,
        actor: row.actor,
        message: row.message,
        summary: parseJsonValue(row.summary_json),
        updated_tasks: parseJsonValue(row.updated_tasks_json),
        missing_task_ids: parseJsonValue(row.missing_task_ids_json),
        reason_groups: parseJsonValue(row.reason_groups_json),
      }))
      .filter((entry): entry is AdminOperatorHistoryEntry => entry !== null);
  } catch {
    return [];
  }
}

async function getDurableAdminOperatorHistoryCount(db: AdminOperatorHistoryDb): Promise<number> {
  if (!(await supportsDurableAdminOperatorHistory(db))) {
    return 0;
  }

  try {
    const row = await db.prepare(`
      SELECT COUNT(*) as total_entries
      FROM ${ADMIN_OPERATOR_HISTORY_AUDIT_TABLE}
    `).first();
    return Number((row as Record<string, unknown> | null)?.total_entries || 0);
  } catch {
    return 0;
  }
}

async function persistDurableAdminOperatorHistory(
  db: AdminOperatorHistoryDb,
  entry: AdminOperatorHistoryEntry,
): Promise<boolean> {
  if (!(await supportsDurableAdminOperatorHistory(db))) {
    return false;
  }

  try {
    await db.prepare(`
      INSERT OR REPLACE INTO ${ADMIN_OPERATOR_HISTORY_AUDIT_TABLE} (
        id,
        kind,
        title,
        status_label,
        requested_at,
        actor,
        message,
        summary_json,
        updated_tasks_json,
        missing_task_ids_json,
        reason_groups_json
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      entry.id,
      entry.kind,
      entry.title,
      entry.status_label,
      entry.requested_at,
      entry.actor,
      entry.message,
      JSON.stringify(entry.summary),
      JSON.stringify(entry.updated_tasks),
      JSON.stringify(entry.missing_task_ids),
      JSON.stringify(entry.reason_groups),
    ).run();
    return true;
  } catch {
    return false;
  }
}

async function backfillCacheHistoryIntoDurable(
  db: AdminOperatorHistoryDb,
  durableHistory: AdminOperatorHistoryEntry[],
  cacheHistory: AdminOperatorHistoryEntry[],
) : Promise<{
  attempted: number;
  repaired: number;
  skipped: number;
  failed: number;
  latest_repaired_requested_at: string | null;
}> {
  if (!cacheHistory.length || !(await supportsDurableAdminOperatorHistory(db))) {
    return {
      attempted: 0,
      repaired: 0,
      skipped: 0,
      failed: 0,
      latest_repaired_requested_at: null,
    };
  }

  const existingIds = new Set(durableHistory.map((entry) => entry.id));
  let repaired = 0;
  let skipped = 0;
  let failed = 0;
  let latestRepairedRequestedAt: string | null = null;
  for (const entry of cacheHistory) {
    if (existingIds.has(entry.id)) {
      skipped += 1;
      continue;
    }

    const persisted = await persistDurableAdminOperatorHistory(db, entry);
    if (persisted) {
      existingIds.add(entry.id);
      repaired += 1;
      if (!latestRepairedRequestedAt) {
        latestRepairedRequestedAt = entry.requested_at;
      }
    } else {
      failed += 1;
    }
  }

  return {
    attempted: cacheHistory.length,
    repaired,
    skipped,
    failed,
    latest_repaired_requested_at: latestRepairedRequestedAt,
  };
}

export function parseAdminOperatorHistory(rawValue: unknown): AdminOperatorHistoryEntry[] {
  if (typeof rawValue !== 'string' || !rawValue.trim()) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .map((entry) => parseHistoryEntry(entry))
      .filter((entry): entry is AdminOperatorHistoryEntry => entry !== null)
      .slice(0, ADMIN_OPERATOR_HISTORY_LIMIT);
  } catch {
    return [];
  }
}

function parseAdminOperatorHistoryRepairRuns(rawValue: unknown): AdminOperatorHistoryRepairRunSummary[] {
  const parsedValue = parseJsonValue(rawValue);
  if (!Array.isArray(parsedValue)) {
    return [];
  }

  return parsedValue
    .map((entry) => parseRepairRunSummary(entry))
    .filter((entry): entry is AdminOperatorHistoryRepairRunSummary => entry !== null)
    .sort((left, right) => new Date(right.executed_at).getTime() - new Date(left.executed_at).getTime())
    .slice(0, ADMIN_OPERATOR_HISTORY_REPAIR_HISTORY_LIMIT);
}

function normalizeRepairRunHistory(entries: AdminOperatorHistoryRepairRunSummary[]): AdminOperatorHistoryRepairRunSummary[] {
  const runMap = new Map<string, AdminOperatorHistoryRepairRunSummary>();
  entries.forEach((entry) => {
    if (!runMap.has(entry.run_id)) {
      runMap.set(entry.run_id, entry);
    }
  });

  return Array.from(runMap.values())
    .sort((left, right) => {
      const timeDiff = new Date(right.executed_at).getTime() - new Date(left.executed_at).getTime();
      if (timeDiff !== 0) {
        return timeDiff;
      }
      return right.run_id.localeCompare(left.run_id);
    })
    .slice(0, ADMIN_OPERATOR_HISTORY_REPAIR_HISTORY_LIMIT);
}

function normalizeAdminJobRunHistory(entries: AdminJobRunSummary[]): AdminJobRunSummary[] {
  const runMap = new Map<string, AdminJobRunSummary>();
  entries.forEach((entry) => {
    if (!runMap.has(entry.run_id)) {
      runMap.set(entry.run_id, entry);
    }
  });

  return Array.from(runMap.values())
    .sort((left, right) => {
      const timeDiff = new Date(right.executed_at).getTime() - new Date(left.executed_at).getTime();
      if (timeDiff !== 0) {
        return timeDiff;
      }
      return right.run_id.localeCompare(left.run_id);
    });
}

async function getDurableAdminJobRuns(
  db: AdminOperatorHistoryDb,
  limit = ADMIN_JOB_RUNS_RECENT_LIMIT,
): Promise<AdminJobRunSummary[]> {
  if (!(await supportsDurableAdminJobRuns(db))) {
    return [];
  }

  try {
    const result = await db.prepare(`
      SELECT
        run_id,
        job_key,
        executed_at,
        trigger_source,
        status,
        error_message,
        durable_supported,
        attempted,
        repaired,
        skipped,
        failed,
        latest_repaired_requested_at,
        payload_json
      FROM ${ADMIN_JOB_RUNS_TABLE}
      ORDER BY executed_at DESC, run_id DESC
      LIMIT ?
    `).bind(limit).all();
    const rows = Array.isArray((result as { results?: Array<Record<string, any>> })?.results)
      ? (result as { results: Array<Record<string, any>> }).results
      : (Array.isArray(result) ? result as Array<Record<string, any>> : []);

    return rows
      .map((row) => parseAdminJobRunSummary({
        run_id: row.run_id,
        job_key: row.job_key,
        executed_at: row.executed_at,
        trigger: row.trigger_source,
        status: row.status,
        error_message: row.error_message,
        durable_supported: Boolean(row.durable_supported),
        attempted: row.attempted,
        repaired: row.repaired,
        skipped: row.skipped,
        failed: row.failed,
        latest_repaired_requested_at: row.latest_repaired_requested_at,
        ...(typeof row.payload_json === 'string' ? (parseJsonValue(row.payload_json) as Record<string, unknown> || {}) : {}),
      }))
      .filter((entry): entry is AdminJobRunSummary => entry !== null);
  } catch {
    return [];
  }
}

async function getDurableAdminJobRunCount(
  db: AdminOperatorHistoryDb,
): Promise<number> {
  if (!(await supportsDurableAdminJobRuns(db))) {
    return 0;
  }

  try {
    const row = await db.prepare(`
      SELECT COUNT(*) as total_entries
      FROM ${ADMIN_JOB_RUNS_TABLE}
    `).first();
    return Number((row as Record<string, unknown> | null)?.total_entries || 0);
  } catch {
    return 0;
  }
}

async function getDurableAdminJobRunStats(
  db: AdminOperatorHistoryDb,
): Promise<{
  total_entries: number;
  success_entries: number;
  error_entries: number;
  latest_success_at: string | null;
  latest_error_at: string | null;
}> {
  if (!(await supportsDurableAdminJobRuns(db))) {
    return {
      total_entries: 0,
      success_entries: 0,
      error_entries: 0,
      latest_success_at: null,
      latest_error_at: null,
    };
  }

  try {
    const row = await db.prepare(`
      SELECT
        COUNT(*) as total_entries,
        SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success_entries,
        SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) as error_entries,
        MAX(CASE WHEN status = 'success' THEN executed_at ELSE NULL END) as latest_success_at,
        MAX(CASE WHEN status = 'error' THEN executed_at ELSE NULL END) as latest_error_at
      FROM ${ADMIN_JOB_RUNS_TABLE}
    `).first();
    return {
      total_entries: Number((row as Record<string, unknown> | null)?.total_entries || 0),
      success_entries: Number((row as Record<string, unknown> | null)?.success_entries || 0),
      error_entries: Number((row as Record<string, unknown> | null)?.error_entries || 0),
      latest_success_at: typeof (row as Record<string, unknown> | null)?.latest_success_at === 'string'
        ? (row as Record<string, unknown>).latest_success_at as string
        : null,
      latest_error_at: typeof (row as Record<string, unknown> | null)?.latest_error_at === 'string'
        ? (row as Record<string, unknown>).latest_error_at as string
        : null,
    };
  } catch {
    return {
      total_entries: 0,
      success_entries: 0,
      error_entries: 0,
      latest_success_at: null,
      latest_error_at: null,
    };
  }
}

async function getDurableAdminJobRunFailureRuns(
  db: AdminOperatorHistoryDb,
): Promise<AdminJobRunSummary[]> {
  if (!(await supportsDurableAdminJobRuns(db))) {
    return [];
  }

  try {
    const result = await db.prepare(`
      SELECT
        run_id,
        job_key,
        executed_at,
        trigger_source,
        status,
        error_message,
        durable_supported,
        attempted,
        repaired,
        skipped,
        failed,
        latest_repaired_requested_at,
        payload_json
      FROM ${ADMIN_JOB_RUNS_TABLE}
      WHERE status = 'error'
      ORDER BY executed_at DESC, run_id DESC
      LIMIT ?
    `).bind(ADMIN_JOB_RUNS_FAILURE_LIMIT).all();
    const rows = Array.isArray((result as { results?: Array<Record<string, any>> })?.results)
      ? (result as { results: Array<Record<string, any>> }).results
      : (Array.isArray(result) ? result as Array<Record<string, any>> : []);

    return rows
      .map((row) => parseAdminJobRunSummary({
        run_id: row.run_id,
        job_key: row.job_key,
        executed_at: row.executed_at,
        trigger: row.trigger_source,
        status: row.status,
        error_message: row.error_message,
        durable_supported: Boolean(row.durable_supported),
        attempted: row.attempted,
        repaired: row.repaired,
        skipped: row.skipped,
        failed: row.failed,
        latest_repaired_requested_at: row.latest_repaired_requested_at,
        ...(typeof row.payload_json === 'string' ? (parseJsonValue(row.payload_json) as Record<string, unknown> || {}) : {}),
      }))
      .filter((entry): entry is AdminJobRunSummary => entry !== null);
  } catch {
    return [];
  }
}

async function getDurableAdminJobRunCountsByKey(
  db: AdminOperatorHistoryDb,
): Promise<Array<{
  job_key: string;
  total_entries: number;
  success_entries: number;
  error_entries: number;
  latest_executed_at: string | null;
  latest_success_at: string | null;
  latest_error_at: string | null;
  latest_error_message: string | null;
}>> {
  if (!(await supportsDurableAdminJobRuns(db))) {
    return [];
  }

  try {
    const result = await db.prepare(`
      SELECT
        job_key,
        COUNT(*) as total_entries,
        SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success_entries,
        SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) as error_entries,
        MAX(executed_at) as latest_executed_at,
        MAX(CASE WHEN status = 'success' THEN executed_at ELSE NULL END) as latest_success_at,
        MAX(CASE WHEN status = 'error' THEN executed_at ELSE NULL END) as latest_error_at,
        (
          SELECT failures.error_message
          FROM ${ADMIN_JOB_RUNS_TABLE} failures
          WHERE failures.job_key = ${ADMIN_JOB_RUNS_TABLE}.job_key
            AND failures.status = 'error'
          ORDER BY failures.executed_at DESC, failures.run_id DESC
          LIMIT 1
        ) as latest_error_message
      FROM ${ADMIN_JOB_RUNS_TABLE}
      GROUP BY job_key
      ORDER BY latest_executed_at DESC, job_key DESC
      LIMIT ?
    `).bind(ADMIN_JOB_RUNS_GROUP_LIMIT).all();
    const rows = Array.isArray((result as { results?: Array<Record<string, any>> })?.results)
      ? (result as { results: Array<Record<string, any>> }).results
      : (Array.isArray(result) ? result as Array<Record<string, any>> : []);

    return rows
      .filter((row) => typeof row.job_key === 'string')
      .map((row) => ({
        job_key: row.job_key,
        total_entries: Number(row.total_entries || 0),
        success_entries: Number(row.success_entries || 0),
        error_entries: Number(row.error_entries || 0),
        latest_executed_at: typeof row.latest_executed_at === 'string' ? row.latest_executed_at : null,
        latest_success_at: typeof row.latest_success_at === 'string' ? row.latest_success_at : null,
        latest_error_at: typeof row.latest_error_at === 'string' ? row.latest_error_at : null,
        latest_error_message: typeof row.latest_error_message === 'string' ? row.latest_error_message : null,
      }));
  } catch {
    return [];
  }
}

export async function getAdminOperatorHistory(
  db: AdminOperatorHistoryDb,
): Promise<AdminOperatorHistoryEntry[]> {
  const durableHistory = await getDurableAdminOperatorHistory(db);
  const row = await db.prepare(`
    SELECT value
    FROM cache_store
    WHERE key = ?
    LIMIT 1
  `).bind(ADMIN_OPERATOR_HISTORY_CACHE_KEY).first();
  const cacheHistory = parseAdminOperatorHistory(row?.value);

  if (!durableHistory.length) {
    await backfillCacheHistoryIntoDurable(db, durableHistory, cacheHistory);
    return cacheHistory;
  }

  await backfillCacheHistoryIntoDurable(db, durableHistory, cacheHistory);
  return normalizeHistoryEntries([...durableHistory, ...cacheHistory]);
}

export async function getAdminOperatorHistoryHealthSummary(
  db: AdminOperatorHistoryDb,
): Promise<AdminOperatorHistoryHealthSummary> {
  const durableSupported = await supportsDurableAdminOperatorHistory(db);
  const durableHistory = await getDurableAdminOperatorHistory(db);
  const durableEntries = durableSupported
    ? Math.max(durableHistory.length, await getDurableAdminOperatorHistoryCount(db))
    : 0;
  const row = await db.prepare(`
    SELECT value
    FROM cache_store
    WHERE key = ?
    LIMIT 1
  `).bind(ADMIN_OPERATOR_HISTORY_CACHE_KEY).first();
  const cacheHistory = parseAdminOperatorHistory(row?.value);
  const mergedHistory = normalizeHistoryEntries([...durableHistory, ...cacheHistory]);
  const durableIds = new Set(durableHistory.map((entry) => entry.id));
  const cacheOnlyEntries = cacheHistory.filter((entry) => !durableIds.has(entry.id));
  const mirroredEntries = cacheHistory.length - cacheOnlyEntries.length;
  const migrationState = !durableSupported
    ? 'durable_unavailable'
    : durableEntries === 0 && cacheHistory.length > 0
      ? 'cache_only'
      : cacheOnlyEntries.length > 0
        ? 'mixed'
        : 'mirrored';

  return {
    durable_supported: durableSupported,
    durable_entries: durableEntries,
    cache_entries: cacheHistory.length,
    merged_entries: mergedHistory.length,
    cache_only_entries: cacheOnlyEntries.length,
    mirrored_entries: mirroredEntries,
    durable_coverage_rate: cacheHistory.length
      ? Number(((mirroredEntries / cacheHistory.length) * 100).toFixed(2))
      : (durableSupported ? 100 : 0),
    latest_cache_only_requested_at: cacheOnlyEntries[0]?.requested_at || null,
    migration_state: migrationState,
  };
}

export async function getAdminOperatorHistoryRepairRuns(
  db: AdminOperatorHistoryDb,
): Promise<{
  latest: AdminOperatorHistoryRepairRunSummary | null;
  history: AdminOperatorHistoryRepairRunSummary[];
  storage: AdminOperatorHistoryRepairRunStorageSummary;
  observability: AdminOperatorHistoryRepairRunObservabilitySummary;
}> {
  const [durableHistory, durableCount, durableStats, durableFailures, latestRow, historyRow] = await Promise.all([
    getDurableAdminOperatorHistoryRepairRuns(db),
    getDurableAdminOperatorHistoryRepairRunCount(db),
    getDurableAdminOperatorHistoryRepairRunStats(db),
    getDurableAdminOperatorHistoryRepairFailureRuns(db),
    db.prepare(`
      SELECT value
      FROM cache_store
      WHERE key = ?
      LIMIT 1
    `).bind(ADMIN_OPERATOR_HISTORY_REPAIR_LATEST_CACHE_KEY).first(),
    db.prepare(`
      SELECT value
      FROM cache_store
      WHERE key = ?
      LIMIT 1
    `).bind(ADMIN_OPERATOR_HISTORY_REPAIR_HISTORY_CACHE_KEY).first(),
  ]);

  const latestParsed = parseRepairRunSummary(parseJsonValue(latestRow?.value));
  const cacheHistory = parseAdminOperatorHistoryRepairRuns(historyRow?.value);
  const durableSupported = await supportsDurableAdminJobRuns(db);
  const normalizedHistory = normalizeRepairRunHistory([
    ...(latestParsed ? [latestParsed] : []),
    ...durableHistory,
    ...cacheHistory,
  ]);
  const latest = normalizedHistory[0] || latestParsed || durableHistory[0] || cacheHistory[0] || null;
  const durableRunIds = new Set(durableHistory.map((entry) => entry.run_id));
  const cacheOnlyEntries = cacheHistory.filter((entry) => !durableRunIds.has(entry.run_id));
  const derivedFailures = normalizeRepairRunHistory([
    ...durableFailures,
    ...normalizedHistory.filter((entry) => entry.status === 'error'),
  ]).filter((entry) => entry.status === 'error').slice(0, ADMIN_OPERATOR_HISTORY_REPAIR_FAILURE_LIMIT);
  const mode = !durableSupported
    ? 'durable_unavailable'
    : durableCount === 0 && cacheHistory.length > 0
      ? 'cache_only'
      : cacheOnlyEntries.length > 0
        ? 'mixed'
        : 'mirrored';

  return {
    latest,
    history: normalizedHistory,
    storage: {
      durable_supported: durableSupported,
      durable_entries: durableSupported ? Math.max(durableHistory.length, durableCount) : 0,
      cache_entries: cacheHistory.length,
      mode,
    },
    observability: {
      total_entries: durableSupported
        ? Math.max(durableStats.total_entries, normalizedHistory.length)
        : normalizedHistory.length,
      success_entries: durableSupported
        ? durableStats.success_entries
        : normalizedHistory.filter((entry) => entry.status === 'success').length,
      error_entries: durableSupported
        ? durableStats.error_entries
        : normalizedHistory.filter((entry) => entry.status === 'error').length,
      latest_success_at: durableSupported
        ? durableStats.latest_success_at
        : (normalizedHistory.find((entry) => entry.status === 'success')?.executed_at || null),
      latest_error_at: durableSupported
        ? durableStats.latest_error_at
        : (derivedFailures[0]?.executed_at || null),
      latest_error_message: derivedFailures[0]?.error_message || null,
      recent_failures: derivedFailures,
    },
  };
}

export async function getAdminJobRuns(
  db: AdminOperatorHistoryDb,
): Promise<AdminJobRunsSummary> {
  const durableSupported = await supportsDurableAdminJobRuns(db);
  if (!durableSupported) {
    return {
      durable_supported: false,
      total_entries: 0,
      job_keys: [],
      latest: null,
      recent: [],
      by_job_key: [],
      observability: {
        success_entries: 0,
        error_entries: 0,
        recent_window_total_entries: 0,
        recent_window_error_entries: 0,
        recent_window_error_rate: 0,
        long_window_total_entries: 0,
        long_window_error_entries: 0,
        long_window_error_rate: 0,
        improving_job_count: 0,
        improving_job_keys: [],
        worsening_job_count: 0,
        worsening_job_keys: [],
        flapping_job_count: 0,
        flapping_job_keys: [],
        watch_job_count: 0,
        watch_job_keys: [],
        recurring_incident_job_count: 0,
        recurring_incident_job_keys: [],
        attention_job_count: 0,
        healthy_job_count: 0,
        warning_job_count: 0,
        critical_job_count: 0,
        backlog_job_count: 0,
        oldest_backlog_error_at: null,
        recovered_job_count: 0,
        recovered_job_keys: [],
        slow_recovery_job_count: 0,
        slow_recovery_job_keys: [],
        critical_recovery_job_count: 0,
        critical_recovery_job_keys: [],
        urgent_job_count: 0,
        urgent_job_keys: [],
        high_priority_job_count: 0,
        high_priority_job_keys: [],
        top_priority_job_key: null,
        prioritized_job_keys: [],
        top_retention_job_key: null,
        retention_priority_job_keys: [],
        longest_recovery_job_key: null,
        longest_recovery_duration_minutes: null,
        retry_hotspot_job_count: 0,
        retry_hotspot_job_keys: [],
        attention_job_keys: [],
        escalation_job_keys: [],
        latest_success_at: null,
        latest_error_at: null,
        latest_error_message: null,
        recent_failures: [],
      },
    };
  }

  const longRetentionRuns = await getDurableAdminJobRuns(db, ADMIN_JOB_RUNS_LONG_RETENTION_LIMIT);
  const totalEntries = await getDurableAdminJobRunCount(db);
  const stats = await getDurableAdminJobRunStats(db);
  const failureRuns = await getDurableAdminJobRunFailureRuns(db);
  const groupedCounts = await getDurableAdminJobRunCountsByKey(db);
  const normalizedLongRetention = normalizeAdminJobRunHistory(longRetentionRuns)
    .slice(0, ADMIN_JOB_RUNS_LONG_RETENTION_LIMIT);
  const normalizedRecent = normalizedLongRetention.slice(0, ADMIN_JOB_RUNS_RECENT_LIMIT);
  const normalizedFailures = normalizeAdminJobRunHistory(failureRuns)
    .filter((entry) => entry.status === 'error')
    .slice(0, ADMIN_JOB_RUNS_FAILURE_LIMIT);
  const latestByJobKey = new Map<string, AdminJobRunSummary>();
  const recentByJobKey = new Map<string, AdminJobRunSummary[]>();
  const retentionByJobKey = new Map<string, AdminJobRunSummary[]>();
  normalizedRecent.forEach((entry) => {
    if (!latestByJobKey.has(entry.job_key)) {
      latestByJobKey.set(entry.job_key, entry);
    }
    recentByJobKey.set(entry.job_key, [...(recentByJobKey.get(entry.job_key) || []), entry]);
  });
  normalizedLongRetention.forEach((entry) => {
    retentionByJobKey.set(entry.job_key, [...(retentionByJobKey.get(entry.job_key) || []), entry]);
  });
  const byJobKey = groupedCounts.map((entry) => {
    const recentEntries = recentByJobKey.get(entry.job_key) || [];
    const retentionEntries = retentionByJobKey.get(entry.job_key) || recentEntries;
    const recentWindowErrorEntries = recentEntries.filter((recentEntry) => recentEntry.status === 'error').length;
    const recentWindowSuccessEntries = recentEntries.filter((recentEntry) => recentEntry.status === 'success').length;
    const longWindowErrorEntries = retentionEntries.filter((retentionEntry) => retentionEntry.status === 'error').length;
    const latestTrendEntries = recentEntries.slice(0, ADMIN_JOB_RUNS_TREND_WINDOW_SIZE);
    const previousTrendEntries = recentEntries.slice(
      ADMIN_JOB_RUNS_TREND_WINDOW_SIZE,
      ADMIN_JOB_RUNS_TREND_WINDOW_SIZE * 2,
    );
    const latestTrendErrorEntries = latestTrendEntries.filter((recentEntry) => recentEntry.status === 'error').length;
    const previousTrendErrorEntries = previousTrendEntries.filter((recentEntry) => recentEntry.status === 'error').length;
    let consecutiveErrorCount = 0;
    for (const recentEntry of recentEntries) {
      if (recentEntry.status === 'error') {
        consecutiveErrorCount += 1;
        continue;
      }
      break;
    }
    const latestStatus = latestByJobKey.get(entry.job_key)?.status || null;
    const needsAttention = latestStatus === 'error' || consecutiveErrorCount > 0;
    const latestRecoveryAt = latestStatus === 'success' && recentWindowErrorEntries > 0
      ? (entry.latest_success_at || latestByJobKey.get(entry.job_key)?.executed_at || null)
      : null;
    const latestRecoveryDurationMinutes = latestRecoveryAt && entry.latest_error_at
      ? Math.max(
        Math.round(
          (new Date(latestRecoveryAt).getTime() - new Date(entry.latest_error_at).getTime()) / 60000,
        ),
        0,
      )
      : null;
    const backlogState: AdminJobRunByKeySummary['backlog_state'] = needsAttention
      ? 'active'
      : latestRecoveryAt
        ? 'recovered'
        : 'clear';
    const retryPressureLevel: AdminJobRunByKeySummary['retry_pressure_level'] = consecutiveErrorCount >= 2 || recentWindowErrorEntries >= 2
      ? 'high'
      : (recentWindowErrorEntries > 0 || latestRecoveryAt)
        ? 'elevated'
        : 'low';
    const alertLevel: AdminJobRunByKeySummary['alert_level'] = latestStatus === 'error' && (consecutiveErrorCount >= 2 || recentWindowErrorEntries >= 2)
      ? 'critical'
      : needsAttention
        ? 'warning'
        : 'healthy';
    const errorTrend: AdminJobRunByKeySummary['error_trend'] = previousTrendEntries.length === 0
      ? 'insufficient'
      : latestTrendErrorEntries > previousTrendErrorEntries
        ? 'worsening'
        : latestTrendErrorEntries < previousTrendErrorEntries
          ? 'improving'
          : 'steady';
    let recurringIncidentCount = 0;
    let recoveryFlapCount = 0;
    let seenRecovery = false;
    for (let index = retentionEntries.length - 1; index >= 0; index -= 1) {
      const currentEntry = retentionEntries[index];
      const previousEntry = retentionEntries[index - 1];
      if (currentEntry.status === 'error' && (!previousEntry || previousEntry.status !== 'error')) {
        recurringIncidentCount += 1;
        if (seenRecovery) {
          recoveryFlapCount += 1;
        }
      }
      if (currentEntry.status === 'success') {
        seenRecovery = true;
      }
    }
    const retentionState: AdminJobRunByKeySummary['retention_state'] = recoveryFlapCount >= 2
      ? 'flapping'
      : (recurringIncidentCount >= 2 || longWindowErrorEntries >= 3)
        ? 'watch'
        : 'stable';
    let escalationPriorityScore = 0;
    if (alertLevel === 'critical') {
      escalationPriorityScore += 100;
    } else if (alertLevel === 'warning') {
      escalationPriorityScore += 70;
    } else if (backlogState === 'recovered') {
      escalationPriorityScore += 35;
    } else {
      escalationPriorityScore += 10;
    }
    if (backlogState === 'active') {
      escalationPriorityScore += 30;
    }
    if (retryPressureLevel === 'high') {
      escalationPriorityScore += 20;
    } else if (retryPressureLevel === 'elevated') {
      escalationPriorityScore += 10;
    }
    if (errorTrend === 'worsening') {
      escalationPriorityScore += 15;
    } else if (errorTrend === 'steady') {
      escalationPriorityScore += 5;
    } else if (errorTrend === 'improving') {
      escalationPriorityScore -= 10;
    }
    escalationPriorityScore += Math.min(consecutiveErrorCount * 5, 15);
    if (typeof latestRecoveryDurationMinutes === 'number') {
      if (latestRecoveryDurationMinutes >= ADMIN_JOB_RUNS_CRITICAL_RECOVERY_MINUTES) {
        escalationPriorityScore += 20;
      } else if (latestRecoveryDurationMinutes >= ADMIN_JOB_RUNS_SLOW_RECOVERY_MINUTES) {
        escalationPriorityScore += 10;
      }
    }
    if (retentionState === 'flapping') {
      escalationPriorityScore += 25;
    } else if (retentionState === 'watch') {
      escalationPriorityScore += 10;
    }
    const escalationPriorityTier: AdminJobRunByKeySummary['escalation_priority_tier'] = escalationPriorityScore >= 130
      ? 'urgent'
      : escalationPriorityScore >= 90
        ? 'high'
        : escalationPriorityScore >= 50
          ? 'medium'
          : 'low';
    return {
      job_key: entry.job_key,
      total_entries: entry.total_entries,
      success_entries: entry.success_entries,
      error_entries: entry.error_entries,
      recent_window_entries: recentEntries.length,
      recent_window_error_entries: recentWindowErrorEntries,
      recent_window_success_entries: recentWindowSuccessEntries,
      previous_window_entries: previousTrendEntries.length,
      previous_window_error_entries: previousTrendErrorEntries,
      long_window_entries: retentionEntries.length,
      long_window_error_entries: longWindowErrorEntries,
      long_window_error_rate: retentionEntries.length
        ? Number(((longWindowErrorEntries / retentionEntries.length) * 100).toFixed(2))
        : 0,
      recurring_incident_count: recurringIncidentCount,
      recovery_flap_count: recoveryFlapCount,
      retention_state: retentionState,
      error_trend: errorTrend,
      latest_executed_at: entry.latest_executed_at,
      latest_success_at: entry.latest_success_at,
      latest_recovery_at: latestRecoveryAt,
      latest_recovery_duration_minutes: latestRecoveryDurationMinutes,
      latest_status: latestStatus,
      latest_trigger: latestByJobKey.get(entry.job_key)?.trigger || null,
      latest_error_at: entry.latest_error_at,
      latest_error_message: entry.latest_error_message,
      consecutive_error_count: consecutiveErrorCount,
      needs_attention: needsAttention,
      backlog_state: backlogState,
      retry_pressure_level: retryPressureLevel,
      alert_level: alertLevel,
      escalation_priority_score: escalationPriorityScore,
      escalation_priority_tier: escalationPriorityTier,
    };
  });
  const prioritizedEntries = [...byJobKey].sort((left, right) => {
    const scoreDiff = right.escalation_priority_score - left.escalation_priority_score;
    if (scoreDiff !== 0) {
      return scoreDiff;
    }
    const timeDiff = new Date(right.latest_executed_at || 0).getTime() - new Date(left.latest_executed_at || 0).getTime();
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return left.job_key.localeCompare(right.job_key);
  });
  const retentionPrioritizedEntries = byJobKey
    .filter((entry) => (
      entry.retention_state !== 'stable'
      || entry.long_window_error_entries > 0
      || typeof entry.latest_recovery_duration_minutes === 'number'
    ))
    .sort((left, right) => {
      const retentionDiff = getRetentionStatePriority(right.retention_state) - getRetentionStatePriority(left.retention_state);
      if (retentionDiff !== 0) {
        return retentionDiff;
      }
      const scoreDiff = right.escalation_priority_score - left.escalation_priority_score;
      if (scoreDiff !== 0) {
        return scoreDiff;
      }
      const recoveryDiff = (right.latest_recovery_duration_minutes || 0) - (left.latest_recovery_duration_minutes || 0);
      if (recoveryDiff !== 0) {
        return recoveryDiff;
      }
      const longWindowErrorRateDiff = right.long_window_error_rate - left.long_window_error_rate;
      if (longWindowErrorRateDiff !== 0) {
        return longWindowErrorRateDiff;
      }
      const recurringDiff = right.recurring_incident_count - left.recurring_incident_count;
      if (recurringDiff !== 0) {
        return recurringDiff;
      }
      const flapDiff = right.recovery_flap_count - left.recovery_flap_count;
      if (flapDiff !== 0) {
        return flapDiff;
      }
      const timeDiff = new Date(right.latest_executed_at || 0).getTime() - new Date(left.latest_executed_at || 0).getTime();
      if (timeDiff !== 0) {
        return timeDiff;
      }
      return left.job_key.localeCompare(right.job_key);
    });
  const attentionJobKeys = byJobKey.filter((entry) => entry.needs_attention).map((entry) => entry.job_key);
  const criticalJobKeys = byJobKey.filter((entry) => entry.alert_level === 'critical').map((entry) => entry.job_key);
  const warningJobKeys = byJobKey.filter((entry) => entry.alert_level === 'warning').map((entry) => entry.job_key);
  const improvingJobKeys = byJobKey.filter((entry) => entry.error_trend === 'improving').map((entry) => entry.job_key);
  const worseningJobKeys = byJobKey.filter((entry) => entry.error_trend === 'worsening').map((entry) => entry.job_key);
  const flappingJobKeys = byJobKey.filter((entry) => entry.retention_state === 'flapping').map((entry) => entry.job_key);
  const watchJobKeys = byJobKey.filter((entry) => entry.retention_state === 'watch').map((entry) => entry.job_key);
  const recurringIncidentJobKeys = byJobKey.filter((entry) => entry.recurring_incident_count >= 2).map((entry) => entry.job_key);
  const recoveredJobKeys = byJobKey.filter((entry) => entry.backlog_state === 'recovered').map((entry) => entry.job_key);
  const slowRecoveryJobKeys = byJobKey
    .filter((entry) => typeof entry.latest_recovery_duration_minutes === 'number'
      && entry.latest_recovery_duration_minutes >= ADMIN_JOB_RUNS_SLOW_RECOVERY_MINUTES
      && entry.latest_recovery_duration_minutes < ADMIN_JOB_RUNS_CRITICAL_RECOVERY_MINUTES)
    .map((entry) => entry.job_key);
  const criticalRecoveryJobKeys = byJobKey
    .filter((entry) => typeof entry.latest_recovery_duration_minutes === 'number'
      && entry.latest_recovery_duration_minutes >= ADMIN_JOB_RUNS_CRITICAL_RECOVERY_MINUTES)
    .map((entry) => entry.job_key);
  const urgentJobKeys = prioritizedEntries
    .filter((entry) => entry.escalation_priority_tier === 'urgent')
    .map((entry) => entry.job_key);
  const highPriorityJobKeys = prioritizedEntries
    .filter((entry) => entry.escalation_priority_tier === 'high')
    .map((entry) => entry.job_key);
  const retryHotspotJobKeys = byJobKey.filter((entry) => entry.retry_pressure_level === 'high').map((entry) => entry.job_key);
  const recentWindowErrorEntries = normalizedRecent.filter((entry) => entry.status === 'error').length;
  const longWindowErrorEntries = normalizedLongRetention.filter((entry) => entry.status === 'error').length;
  const oldestBacklogErrorAt = byJobKey
    .filter((entry) => entry.backlog_state === 'active' && entry.latest_error_at)
    .map((entry) => entry.latest_error_at as string)
    .sort()[0] || null;
  const longestRecovery = byJobKey
    .filter((entry) => typeof entry.latest_recovery_duration_minutes === 'number')
    .sort((left, right) => (right.latest_recovery_duration_minutes || 0) - (left.latest_recovery_duration_minutes || 0))[0] || null;

  return {
    durable_supported: true,
    total_entries: Math.max(totalEntries, normalizedRecent.length),
    job_keys: groupedCounts.map((entry) => entry.job_key),
    latest: normalizedRecent[0] || null,
    recent: normalizedRecent,
    by_job_key: byJobKey,
    observability: {
      success_entries: stats.success_entries,
      error_entries: stats.error_entries,
      recent_window_total_entries: normalizedRecent.length,
      recent_window_error_entries: recentWindowErrorEntries,
      recent_window_error_rate: normalizedRecent.length
        ? Number(((recentWindowErrorEntries / normalizedRecent.length) * 100).toFixed(2))
        : 0,
      long_window_total_entries: normalizedLongRetention.length,
      long_window_error_entries: longWindowErrorEntries,
      long_window_error_rate: normalizedLongRetention.length
        ? Number(((longWindowErrorEntries / normalizedLongRetention.length) * 100).toFixed(2))
        : 0,
      improving_job_count: improvingJobKeys.length,
      improving_job_keys: improvingJobKeys,
      worsening_job_count: worseningJobKeys.length,
      worsening_job_keys: worseningJobKeys,
      flapping_job_count: flappingJobKeys.length,
      flapping_job_keys: flappingJobKeys,
      watch_job_count: watchJobKeys.length,
      watch_job_keys: watchJobKeys,
      recurring_incident_job_count: recurringIncidentJobKeys.length,
      recurring_incident_job_keys: recurringIncidentJobKeys,
      attention_job_count: attentionJobKeys.length,
      healthy_job_count: Math.max(byJobKey.length - attentionJobKeys.length, 0),
      warning_job_count: warningJobKeys.length,
      critical_job_count: criticalJobKeys.length,
      backlog_job_count: attentionJobKeys.length,
      oldest_backlog_error_at: oldestBacklogErrorAt,
      recovered_job_count: recoveredJobKeys.length,
      recovered_job_keys: recoveredJobKeys,
      slow_recovery_job_count: slowRecoveryJobKeys.length,
      slow_recovery_job_keys: slowRecoveryJobKeys,
      critical_recovery_job_count: criticalRecoveryJobKeys.length,
      critical_recovery_job_keys: criticalRecoveryJobKeys,
      urgent_job_count: urgentJobKeys.length,
      urgent_job_keys: urgentJobKeys,
      high_priority_job_count: highPriorityJobKeys.length,
      high_priority_job_keys: highPriorityJobKeys,
      top_priority_job_key: prioritizedEntries[0]?.job_key || null,
      prioritized_job_keys: prioritizedEntries.map((entry) => entry.job_key),
      top_retention_job_key: retentionPrioritizedEntries[0]?.job_key || null,
      retention_priority_job_keys: retentionPrioritizedEntries.map((entry) => entry.job_key),
      longest_recovery_job_key: longestRecovery?.job_key || null,
      longest_recovery_duration_minutes: longestRecovery?.latest_recovery_duration_minutes || null,
      retry_hotspot_job_count: retryHotspotJobKeys.length,
      retry_hotspot_job_keys: retryHotspotJobKeys,
      attention_job_keys: attentionJobKeys,
      escalation_job_keys: [...criticalJobKeys, ...warningJobKeys],
      latest_success_at: stats.latest_success_at,
      latest_error_at: stats.latest_error_at,
      latest_error_message: normalizedFailures[0]?.error_message || null,
      recent_failures: normalizedFailures,
    },
  };
}

export async function recordAdminOperatorHistoryRepairRun(
  db: AdminOperatorHistoryDb,
  payload: Omit<AdminOperatorHistoryRepairRunSummary, 'run_id' | 'executed_at'> & {
    run_id?: string;
    executed_at?: string;
  },
): Promise<AdminOperatorHistoryRepairRunSummary> {
  const executedAt = payload.executed_at || new Date().toISOString();
  const summary: AdminOperatorHistoryRepairRunSummary = {
    run_id: payload.run_id || `operator-history-repair:${payload.trigger}:${executedAt}`,
    executed_at: executedAt,
    trigger: payload.trigger,
    status: payload.status,
    error_message: payload.error_message || null,
    durable_supported: payload.durable_supported,
    attempted: Number(payload.attempted || 0),
    repaired: Number(payload.repaired || 0),
    skipped: Number(payload.skipped || 0),
    failed: Number(payload.failed || 0),
    latest_repaired_requested_at: payload.latest_repaired_requested_at || null,
  };

  const currentRuns = await getAdminOperatorHistoryRepairRuns(db);
  const nextHistory = [
    summary,
    ...currentRuns.history.filter((entry) => entry.run_id !== summary.run_id),
  ].slice(0, ADMIN_OPERATOR_HISTORY_REPAIR_HISTORY_LIMIT);

  await persistDurableAdminOperatorHistoryRepairRun(db, summary);
  await persistCacheValue(db, ADMIN_OPERATOR_HISTORY_REPAIR_LATEST_CACHE_KEY, summary);
  await persistCacheValue(db, ADMIN_OPERATOR_HISTORY_REPAIR_HISTORY_CACHE_KEY, nextHistory);

  return summary;
}

export async function repairAdminOperatorHistoryDurableAudit(
  db: AdminOperatorHistoryDb,
): Promise<AdminOperatorHistoryRepairSummary> {
  const durableSupported = await supportsDurableAdminOperatorHistory(db);
  if (!durableSupported) {
    return {
      durable_supported: false,
      attempted: 0,
      repaired: 0,
      skipped: 0,
      failed: 0,
      latest_repaired_requested_at: null,
      health: await getAdminOperatorHistoryHealthSummary(db),
    };
  }

  const durableHistory = await getDurableAdminOperatorHistory(db);
  const row = await db.prepare(`
    SELECT value
    FROM cache_store
    WHERE key = ?
    LIMIT 1
  `).bind(ADMIN_OPERATOR_HISTORY_CACHE_KEY).first();
  const cacheHistory = parseAdminOperatorHistory(row?.value);
  const result = await backfillCacheHistoryIntoDurable(db, durableHistory, cacheHistory);

  return {
    durable_supported: true,
    ...result,
    health: await getAdminOperatorHistoryHealthSummary(db),
  };
}

export async function recordAdminOperatorHistory(
  db: AdminOperatorHistoryDb,
  payload: Omit<AdminOperatorHistoryEntry, 'id' | 'requested_at'> & {
    id?: string;
    requested_at?: string;
  },
): Promise<AdminOperatorHistoryEntry> {
  const requestedAt = payload.requested_at || new Date().toISOString();
  const entry: AdminOperatorHistoryEntry = {
    id: payload.id || `${payload.kind}:${requestedAt}`,
    kind: payload.kind,
    title: payload.title,
    status_label: payload.status_label,
    requested_at: requestedAt,
    actor: payload.actor || null,
    message: payload.message || null,
    summary: {
      requested: Number(payload.summary.requested || 0),
      processed: Number(payload.summary.processed || 0),
      updated: Number(payload.summary.updated || 0),
      skipped: Number(payload.summary.skipped || 0),
      missing: Number(payload.summary.missing || 0),
    },
    updated_tasks: Array.isArray(payload.updated_tasks) ? payload.updated_tasks : [],
    missing_task_ids: Array.isArray(payload.missing_task_ids) ? payload.missing_task_ids : [],
    reason_groups: Array.isArray(payload.reason_groups) ? payload.reason_groups : [],
  };

  await persistDurableAdminOperatorHistory(db, entry);

  const currentHistory = await getAdminOperatorHistory(db);
  const nextHistory = normalizeHistoryEntries([entry, ...currentHistory]);
  await persistCacheValue(db, ADMIN_OPERATOR_HISTORY_CACHE_KEY, nextHistory);

  return entry;
}
