export type TaskApprovalStatus = 'pending' | 'approved' | 'rejected';

export type TaskApprovalRecord = {
  status: TaskApprovalStatus;
  reviewed_at: string | null;
  reviewed_by: string | null;
  reason: string | null;
  source: 'reviewed' | 'legacy_default';
};

export type TaskApprovalHistoryEntry = {
  status: TaskApprovalStatus;
  previous_status: TaskApprovalStatus | null;
  reviewed_at: string;
  reviewed_by: string | null;
  reason: string | null;
};

type TaskApprovalDb = {
  prepare(query: string): {
    bind(...values: unknown[]): {
      first(): Promise<Record<string, any> | null>;
      run(): Promise<unknown>;
    };
  };
};

const TASK_APPROVAL_CACHE_KEY_PREFIX = 'task_approval:';
const TASK_APPROVAL_HISTORY_CACHE_KEY_PREFIX = 'task_approval_history:';
const TASK_APPROVAL_HISTORY_LIMIT = 10;

function isTaskApprovalStatus(value: unknown): value is TaskApprovalStatus {
  return value === 'pending' || value === 'approved' || value === 'rejected';
}

export function getTaskApprovalCacheKey(taskId: string | number): string {
  return `${TASK_APPROVAL_CACHE_KEY_PREFIX}${String(taskId)}`;
}

export function getTaskApprovalHistoryCacheKey(taskId: string | number): string {
  return `${TASK_APPROVAL_HISTORY_CACHE_KEY_PREFIX}${String(taskId)}`;
}

async function persistCacheValue(
  db: TaskApprovalDb,
  key: string,
  value: unknown,
): Promise<void> {
  await db.prepare(`
    INSERT OR REPLACE INTO cache_store (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
  `).bind(key, JSON.stringify(value)).run();
}

export function getDefaultTaskApprovalRecord(): TaskApprovalRecord {
  return {
    status: 'approved',
    reviewed_at: null,
    reviewed_by: null,
    reason: null,
    source: 'legacy_default',
  };
}

export function parseTaskApprovalRecord(rawValue: unknown): TaskApprovalRecord {
  if (typeof rawValue !== 'string' || !rawValue.trim()) {
    return getDefaultTaskApprovalRecord();
  }

  try {
    const parsed = JSON.parse(rawValue) as Record<string, unknown>;
    if (!isTaskApprovalStatus(parsed.status)) {
      return getDefaultTaskApprovalRecord();
    }

    return {
      status: parsed.status,
      reviewed_at: typeof parsed.reviewed_at === 'string' ? parsed.reviewed_at : null,
      reviewed_by: typeof parsed.reviewed_by === 'string' ? parsed.reviewed_by : null,
      reason: typeof parsed.reason === 'string' ? parsed.reason : null,
      source: 'reviewed',
    };
  } catch {
    return getDefaultTaskApprovalRecord();
  }
}

function parseTaskApprovalHistoryEntry(rawValue: unknown): TaskApprovalHistoryEntry | null {
  if (!rawValue || typeof rawValue !== 'object') {
    return null;
  }

  const parsed = rawValue as Record<string, unknown>;
  if (
    !isTaskApprovalStatus(parsed.status)
    || typeof parsed.reviewed_at !== 'string'
  ) {
    return null;
  }

  return {
    status: parsed.status,
    previous_status: isTaskApprovalStatus(parsed.previous_status) ? parsed.previous_status : null,
    reviewed_at: parsed.reviewed_at,
    reviewed_by: typeof parsed.reviewed_by === 'string' ? parsed.reviewed_by : null,
    reason: typeof parsed.reason === 'string' ? parsed.reason : null,
  };
}

export function parseTaskApprovalHistory(rawValue: unknown): TaskApprovalHistoryEntry[] {
  if (typeof rawValue !== 'string' || !rawValue.trim()) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .map((item) => parseTaskApprovalHistoryEntry(item))
      .filter((item): item is TaskApprovalHistoryEntry => item !== null)
      .slice(0, TASK_APPROVAL_HISTORY_LIMIT);
  } catch {
    return [];
  }
}

export async function getTaskApprovalRecord(
  db: TaskApprovalDb,
  taskId: string | number,
): Promise<TaskApprovalRecord> {
  const row = await db.prepare(`
    SELECT value
    FROM cache_store
    WHERE key = ?
    LIMIT 1
  `).bind(getTaskApprovalCacheKey(taskId)).first();

  return parseTaskApprovalRecord(row?.value);
}

export async function getTaskApprovalHistory(
  db: TaskApprovalDb,
  taskId: string | number,
): Promise<TaskApprovalHistoryEntry[]> {
  const row = await db.prepare(`
    SELECT value
    FROM cache_store
    WHERE key = ?
    LIMIT 1
  `).bind(getTaskApprovalHistoryCacheKey(taskId)).first();

  return parseTaskApprovalHistory(row?.value);
}

export async function recordTaskApproval(
  db: TaskApprovalDb,
  taskId: string | number,
  payload: {
    status: TaskApprovalStatus;
    reviewedBy?: string | null;
    reason?: string | null;
  },
): Promise<TaskApprovalRecord> {
  const previousRecord = await getTaskApprovalRecord(db, taskId);
  const reviewedAt = new Date().toISOString();
  const record = {
    status: payload.status,
    reviewed_at: reviewedAt,
    reviewed_by: payload.reviewedBy || null,
    reason: payload.reason || null,
  };

  await persistCacheValue(db, getTaskApprovalCacheKey(taskId), record);

  const currentHistory = await getTaskApprovalHistory(db, taskId);
  const historyEntry: TaskApprovalHistoryEntry = {
    status: payload.status,
    previous_status: previousRecord.status,
    reviewed_at: reviewedAt,
    reviewed_by: payload.reviewedBy || null,
    reason: payload.reason || null,
  };
  const nextHistory = [historyEntry, ...currentHistory].slice(0, TASK_APPROVAL_HISTORY_LIMIT);

  await persistCacheValue(db, getTaskApprovalHistoryCacheKey(taskId), nextHistory);

  return {
    ...record,
    source: 'reviewed',
  };
}
