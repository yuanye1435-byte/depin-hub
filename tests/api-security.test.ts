import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Address } from '@ton/core';
// --继续当前上下文执行！
import { onRequestPost as addDevicePost } from '../functions/api/add-device';
import { onRequestGet as adminMetricsFinanceGet } from '../functions/api/admin/metrics-finance';
import { onRequestGet as adminMetricsGrowthGet } from '../functions/api/admin/metrics-growth';
import { onRequestGet as adminMetricsOverviewGet } from '../functions/api/admin/metrics-overview';
import {
  onRequestGet as adminOperatorHistoryGet,
  onRequestPost as adminOperatorHistoryPost,
} from '../functions/api/admin/operator-history';
import { onRequestGet as adminTaskApprovalsGet } from '../functions/api/admin/task-approvals';
import { onRequestPost as adminTaskApprovalsPost } from '../functions/api/admin/task-approvals';
import { onRequestGet as adminTaskPayoutsGet } from '../functions/api/admin/task-payouts';
import { onRequestPost as adminTaskPayoutsPost } from '../functions/api/admin/task-payouts';
import { onRequestGet as adminTasksGet } from '../functions/api/admin/tasks';
import { onRequestPost as adminTasksPost } from '../functions/api/admin/tasks';
import { onRequestPost as claimPost } from '../functions/api/claim';
import { onRequestGet as cronOperatorHistoryRepairGet } from '../functions/api/cron-operator-history-repair';
import { onRequestPost as settlePost } from '../functions/api/settle';
import { onRequestGet as cronTaskPayoutPolicyGet } from '../functions/api/cron-task-payout-policy';
import { onRequestGet as leaderboardGet } from '../functions/api/leaderboard';
import { onRequestGet as membershipStatusGet } from '../functions/api/membership-status';
import { onRequest as statsRequest } from '../functions/api/stats';
import { onRequestGet as tasksGet } from '../functions/api/tasks';
import { onRequestPost as tasksPost } from '../functions/api/tasks';
import { onRequestPost as upgradePost } from '../functions/api/upgrade';
import { onRequestGet as userStatsGet } from '../functions/api/user-stats';
import { onRequestPost as verifyPaymentPost } from '../functions/api/verify-payment';
import { onRequestGet as walletInfoGet } from '../functions/api/wallet-info';
import { onRequestPost as withdrawPost } from '../functions/api/withdraw';
import { authorizeAdminRequest } from '../functions/api/utils/admin';
import { verifyTelegramAuth } from '../functions/api/utils/auth';
import { authorizeCronRequest } from '../functions/api/utils/cron';
import { getAdminOperatorHistory, recordAdminOperatorHistory } from '../functions/api/utils/admin-operator-history';
import { addEarningsToNamedDevice } from '../functions/api/utils/settlement';
import { buildSpecialDeviceExclusionClause } from '../functions/api/utils/device';
import { issueCommissionRewards, issueReferralReward, issueTaskHashrateReward } from '../functions/api/utils/rewards';
import { normalizeTonAddress } from '../functions/api/utils/ton';

const BOT_TOKEN = 'test-bot-token';
const ADMIN_API_TOKEN = 'test-admin-token';
const TON_ADDRESS = 'UQBk8mmz7GOz_qYETaDNa-7qlbU6dCBbVr9hfqMVQI2T_MkS';
const BROKEN_TRIMMABLE_MNEMONIC = {
  trim() {
    return {
      split() {
        throw new Error('mock mnemonic failure');
      },
    };
  },
};
const BROKEN_SPLIT_MNEMONIC = {
  split() {
    throw new Error('mock mnemonic failure');
  },
};

type MockStep = {
  queryIncludes?: string;
  first?: Record<string, any> | null;
  all?: { results: Array<Record<string, any>> };
  run?: { meta?: { changes?: number; last_row_id?: number } };
  error?: Error;
};

class MockDB {
  private steps: MockStep[];

  constructor(steps: MockStep[]) {
    this.steps = [...steps];
  }

  prepare(query: string) {
    const createRunner = (params: unknown[]) => {
      const step = this.steps.shift();
      assert.ok(step, `Unexpected query: ${query} with params ${JSON.stringify(params)}`);

      if (step.queryIncludes) {
        assert.ok(
          query.includes(step.queryIncludes),
          `Expected query containing "${step.queryIncludes}", got: ${query}`
        );
      }

      if (step.error) {
        throw step.error;
      }

      return {
        first: async () => step.first ?? null,
        all: async () => step.all ?? { results: [] },
        run: async () => step.run ?? { meta: { changes: 1 } },
      };
    };

    return {
      bind: (...params: unknown[]) => {
        return createRunner(params);
      },
      first: async () => createRunner([]).first(),
      all: async () => createRunner([]).all(),
      run: async () => createRunner([]).run(),
    };
  }

  async exec(query: string): Promise<unknown> {
    // 只有当 Mock 步骤显式包含当前 query 关键字时才消耗，否则视为静默执行 (兼容旧测试)
    const nextStep = this.steps[0];
    if (nextStep && nextStep.queryIncludes && query.includes(nextStep.queryIncludes)) {
      this.steps.shift();
      if (nextStep.error) throw nextStep.error;
      return undefined;
    }
    return undefined;
  }

  async batch(stmts: unknown[]) {
    return Promise.all((stmts as Array<{ run?: () => Promise<unknown> }>).map((stmt) => {
      if (stmt && typeof stmt.run === 'function') {
        return stmt.run();
      }
      return Promise.resolve(undefined);
    }));
  }

  assertDone() {
    assert.equal(this.steps.length, 0, `Unused DB steps: ${this.steps.length}`);
  }
}

class DurableMockDB extends MockDB {
  async exec(_query: string) {
    return { count: 0 };
  }
}

class StatefulAdminHistoryDB {
  private auditRows: Array<Record<string, any>>;

  private cacheStore: Map<string, string>;

  private jobRunRows: Array<Record<string, any>>;

  constructor(seed?: {
    auditRows?: Array<Record<string, any>>;
    cacheStore?: Record<string, string>;
    jobRunRows?: Array<Record<string, any>>;
  }) {
    this.auditRows = [...(seed?.auditRows || [])];
    this.cacheStore = new Map(Object.entries(seed?.cacheStore || {}));
    this.jobRunRows = [...(seed?.jobRunRows || [])];
  }

  prepare(query: string) {
    const execute = async (params: unknown[], mode: 'first' | 'all' | 'run') => {
      if (query.includes('SELECT value') && query.includes('FROM cache_store')) {
        const key = String(params[0] || '');
        const value = this.cacheStore.get(key);
        return mode === 'first'
          ? (typeof value === 'string' ? { value } : null)
          : { results: typeof value === 'string' ? [{ value }] : [] };
      }

      if (query.includes('INSERT OR REPLACE INTO cache_store')) {
        this.cacheStore.set(String(params[0] || ''), String(params[1] || ''));
        return { meta: { changes: 1 } };
      }

      if (query.includes('FROM admin_operator_audit_log') && query.includes('COUNT(*) as total_entries')) {
        return {
          total_entries: this.auditRows.length,
        };
      }

      if (query.includes('INSERT OR REPLACE INTO admin_operator_audit_log')) {
        const nextRow = {
          id: params[0],
          kind: params[1],
          title: params[2],
          status_label: params[3],
          requested_at: params[4],
          actor: params[5],
          message: params[6],
          summary_json: params[7],
          updated_tasks_json: params[8],
          missing_task_ids_json: params[9],
          reason_groups_json: params[10],
        } as Record<string, any>;
        this.auditRows = [
          nextRow,
          ...this.auditRows.filter((row) => row.id !== nextRow.id),
        ];
        return { meta: { changes: 1 } };
      }

      if (query.includes('FROM admin_operator_audit_log') && query.includes('ORDER BY requested_at DESC, id DESC')) {
        const limit = Number(params[0] || 0);
        const rows = [...this.auditRows]
          .sort((left, right) => {
            const timeDiff = new Date(right.requested_at).getTime() - new Date(left.requested_at).getTime();
            if (timeDiff !== 0) {
              return timeDiff;
            }
            return String(right.id).localeCompare(String(left.id));
          })
          .slice(0, limit || this.auditRows.length);
        return { results: rows };
      }

      if (query.includes('INSERT OR REPLACE INTO admin_job_runs')) {
        const nextRow = {
          run_id: params[0],
          job_key: params[1],
          executed_at: params[2],
          trigger_source: params[3],
          status: params[4],
          error_message: params[5],
          durable_supported: params[6],
          attempted: params[7],
          repaired: params[8],
          skipped: params[9],
          failed: params[10],
          latest_repaired_requested_at: params[11],
          payload_json: params[12],
        } as Record<string, any>;
        this.jobRunRows = [
          nextRow,
          ...this.jobRunRows.filter((row) => row.run_id !== nextRow.run_id),
        ];
        return { meta: { changes: 1 } };
      }

      if (query.includes('FROM admin_job_runs') && query.includes('GROUP BY job_key')) {
        const limit = Number(params[0] || 0);
        const rows = Array.from(new Set(this.jobRunRows.map((row) => String(row.job_key))))
          .map((jobKey) => {
            const jobRows = this.jobRunRows.filter((row) => row.job_key === jobKey);
            const latestExecuted = [...jobRows].sort((left, right) => {
              const timeDiff = new Date(String(right.executed_at)).getTime() - new Date(String(left.executed_at)).getTime();
              if (timeDiff !== 0) {
                return timeDiff;
              }
              return String(right.run_id).localeCompare(String(left.run_id));
            })[0] || null;
            const latestError = [...jobRows]
              .filter((row) => row.status === 'error')
              .sort((left, right) => {
                const timeDiff = new Date(String(right.executed_at)).getTime() - new Date(String(left.executed_at)).getTime();
                if (timeDiff !== 0) {
                  return timeDiff;
                }
                return String(right.run_id).localeCompare(String(left.run_id));
              })[0] || null;
            return {
              job_key: jobKey,
              total_entries: jobRows.length,
              success_entries: jobRows.filter((row) => row.status === 'success').length,
              error_entries: jobRows.filter((row) => row.status === 'error').length,
              latest_executed_at: latestExecuted?.executed_at || null,
              latest_success_at: [...jobRows]
                .filter((row) => row.status === 'success')
                .map((row) => String(row.executed_at))
                .sort()
                .pop() || null,
              latest_error_at: [...jobRows]
                .filter((row) => row.status === 'error')
                .map((row) => String(row.executed_at))
                .sort()
                .pop() || null,
              latest_error_message: latestError?.error_message || null,
            };
          })
          .sort((left, right) => {
            const timeDiff = new Date(String(right.latest_executed_at || 0)).getTime() - new Date(String(left.latest_executed_at || 0)).getTime();
            if (timeDiff !== 0) {
              return timeDiff;
            }
            return String(right.job_key).localeCompare(String(left.job_key));
          })
          .slice(0, limit || this.jobRunRows.length);
        return { results: rows };
      }

      if (query.includes('FROM admin_job_runs') && query.includes("WHERE status = 'error'")) {
        const limit = Number(params[0] || 0);
        const rows = [...this.jobRunRows]
          .filter((row) => row.status === 'error')
          .sort((left, right) => {
            const timeDiff = new Date(String(right.executed_at)).getTime() - new Date(String(left.executed_at)).getTime();
            if (timeDiff !== 0) {
              return timeDiff;
            }
            return String(right.run_id).localeCompare(String(left.run_id));
          })
          .slice(0, limit || this.jobRunRows.length);
        return { results: rows };
      }

      if (query.includes('FROM admin_job_runs') && query.includes("AND status = 'error'")) {
        const jobKey = String(params[0] || '');
        const limit = Number(params[1] || 0);
        const rows = [...this.jobRunRows]
          .filter((row) => row.job_key === jobKey && row.status === 'error')
          .sort((left, right) => {
            const timeDiff = new Date(String(right.executed_at)).getTime() - new Date(String(left.executed_at)).getTime();
            if (timeDiff !== 0) {
              return timeDiff;
            }
            return String(right.run_id).localeCompare(String(left.run_id));
          })
          .slice(0, limit || this.jobRunRows.length);
        return { results: rows };
      }

      if (query.includes('FROM admin_job_runs') && query.includes('WHERE job_key = ?') && query.includes('ORDER BY executed_at DESC, run_id DESC')) {
        const jobKey = String(params[0] || '');
        const limit = Number(params[1] || 0);
        const rows = [...this.jobRunRows]
          .filter((row) => row.job_key === jobKey)
          .sort((left, right) => {
            const timeDiff = new Date(String(right.executed_at)).getTime() - new Date(String(left.executed_at)).getTime();
            if (timeDiff !== 0) {
              return timeDiff;
            }
            return String(right.run_id).localeCompare(String(left.run_id));
          })
          .slice(0, limit || this.jobRunRows.length);
        return { results: rows };
      }

      if (query.includes('FROM admin_job_runs') && query.includes('ORDER BY executed_at DESC, run_id DESC')) {
        const limit = Number(params[0] || 0);
        const rows = [...this.jobRunRows]
          .sort((left, right) => {
            const timeDiff = new Date(String(right.executed_at)).getTime() - new Date(String(left.executed_at)).getTime();
            if (timeDiff !== 0) {
              return timeDiff;
            }
            return String(right.run_id).localeCompare(String(left.run_id));
          })
          .slice(0, limit || this.jobRunRows.length);
        return { results: rows };
      }

      if (query.includes('FROM admin_job_runs') && query.includes('WHERE job_key = ?') && query.includes('SUM(CASE WHEN status =')) {
        const jobKey = String(params[0] || '');
        const rows = this.jobRunRows.filter((row) => row.job_key === jobKey);
        return {
          total_entries: rows.length,
          success_entries: rows.filter((row) => row.status === 'success').length,
          error_entries: rows.filter((row) => row.status === 'error').length,
          latest_success_at: rows.filter((row) => row.status === 'success').map((row) => String(row.executed_at)).sort().pop() || null,
          latest_error_at: rows.filter((row) => row.status === 'error').map((row) => String(row.executed_at)).sort().pop() || null,
        };
      }

      if (query.includes('FROM admin_job_runs') && query.includes('WHERE job_key = ?') && query.includes('COUNT(*) as total_entries')) {
        const jobKey = String(params[0] || '');
        return {
          total_entries: this.jobRunRows.filter((row) => row.job_key === jobKey).length,
        };
      }

      if (query.includes('FROM admin_job_runs') && query.includes('SUM(CASE WHEN status =')) {
        return {
          total_entries: this.jobRunRows.length,
          success_entries: this.jobRunRows.filter((row) => row.status === 'success').length,
          error_entries: this.jobRunRows.filter((row) => row.status === 'error').length,
          latest_success_at: this.jobRunRows.filter((row) => row.status === 'success').map((row) => String(row.executed_at)).sort().pop() || null,
          latest_error_at: this.jobRunRows.filter((row) => row.status === 'error').map((row) => String(row.executed_at)).sort().pop() || null,
        };
      }

      if (query.includes('FROM admin_job_runs') && query.includes('COUNT(*) as total_entries')) {
        return {
          total_entries: this.jobRunRows.length,
        };
      }

      throw new Error(`Unsupported query in StatefulAdminHistoryDB: ${query}`);
    };

    return {
      bind: (...params: unknown[]) => ({
        first: async () => execute(params, 'first'),
        all: async () => execute(params, 'all'),
        run: async () => execute(params, 'run'),
      }),
      first: async () => execute([], 'first'),
      all: async () => execute([], 'all'),
      run: async () => execute([], 'run'),
    };
  }

  async exec(query: string): Promise<unknown> {
    if (query.includes('FROM admin_operator_audit_log') || query.includes('FROM admin_job_runs')) {
      return { count: 0 };
    }
    return undefined;
  }
}

async function withMockedFetch<T>(mock: typeof fetch, run: () => Promise<T>): Promise<T> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mock;
  try {
    return await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function withFixedDate<T>(isoString: string, run: () => Promise<T>): Promise<T> {
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(value?: string | number | Date) {
      if (typeof value === 'undefined') {
        super(isoString);
        return;
      }
      super(value);
    }

    static now() {
      return new RealDate(isoString).getTime();
    }
  }

  globalThis.Date = FixedDate as DateConstructor;
  try {
    return await run();
  } finally {
    globalThis.Date = RealDate;
  }
}

async function createTelegramInitData(userId = '123456'): Promise<string> {
  const authDate = Math.floor(Date.now() / 1000);
  const user = JSON.stringify({
    id: Number(userId),
    first_name: 'Test',
    username: 'tester',
  });

  const params = new URLSearchParams({
    auth_date: String(authDate),
    query_id: 'AAEAAAE',
    user,
  });

  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secretKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const secret = await crypto.subtle.sign(
    'HMAC',
    secretKey,
    new TextEncoder().encode(BOT_TOKEN)
  );

  const key = await crypto.subtle.importKey(
    'raw',
    secret,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(dataCheckString)
  );

  const hash = Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

  params.set('hash', hash);
  return params.toString();
}

function buildPostContext(path: string, initData: string, body: unknown, env: Record<string, any>) {
  return {
    request: new Request(`https://example.com${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Telegram-Init-Data': initData,
      },
      body: JSON.stringify(body),
    }),
    env,
  };
}

function buildGetContext(path: string, initData: string, env: Record<string, any>) {
  return {
    request: new Request(`https://example.com${path}`, {
      method: 'GET',
      headers: {
        'X-Telegram-Init-Data': initData,
      },
    }),
    env,
  };
}

function buildAdminGetContext(path: string, env: Record<string, any>) {
  return {
    request: new Request(`https://example.com${path}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${ADMIN_API_TOKEN}`,
      },
    }),
    env,
  };
}

function buildAdminPostContext(path: string, body: unknown, env: Record<string, any>) {
  return {
    request: new Request(`https://example.com${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ADMIN_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    }),
    env,
  };
}

test('verifyTelegramAuth accepts fresh signed initData', async () => {
  const initData = await createTelegramInitData('8790610473');
  const verified = await verifyTelegramAuth(initData, BOT_TOKEN);

  assert.equal(verified.user_id, '8790610473');
  assert.equal(verified.user.first_name, 'Test');
});

test('verifyTelegramAuth rejects expired initData', async () => {
  const fresh = await createTelegramInitData('8790610473');
  const params = new URLSearchParams(fresh);
  params.set('auth_date', String(Math.floor(Date.now() / 1000) - 3 * 24 * 60 * 60));

  await assert.rejects(
    () => verifyTelegramAuth(params.toString(), BOT_TOKEN),
    /expired/i
  );
});

test('authorizeCronRequest rejects missing secret and accepts correct header', async () => {
  const request = new Request('https://example.com/api/cron/settle', {
    method: 'POST',
    headers: { Authorization: 'Bearer secret-1' },
  });

  const missingSecret = authorizeCronRequest(request, {});
  assert.ok(missingSecret);
  assert.equal(missingSecret.status, 500);

  const authorized = authorizeCronRequest(request, { CRON_SECRET: 'secret-1' });
  assert.equal(authorized, null);
});

test('authorizeAdminRequest rejects missing token and accepts correct bearer header', () => {
  const request = new Request('https://example.com/api/admin/metrics-overview', {
    method: 'GET',
    headers: { Authorization: `Bearer ${ADMIN_API_TOKEN}` },
  });

  const missingToken = authorizeAdminRequest(request, {});
  assert.ok(missingToken);
  assert.equal(missingToken.status, 500);

  const authorized = authorizeAdminRequest(request, { ADMIN_API_TOKEN });
  assert.equal(authorized, null);
});

test('settle credits active devices and inviter rewards through shared settlement query', async () => {
  const db = new MockDB([
    {
      queryIncludes: "COALESCE(d.hashrate, d.mining_power, 1.0) as mining_power",
      all: { results: [{ user_id: '123456', mining_power: 2, id: 9, inviter_id: '654321' }] },
    },
    { queryIncludes: 'UPDATE users SET balance = balance + ?', run: { meta: { changes: 1 } } },
    {
      queryIncludes: "INSERT INTO earnings_log (user_id, amount, device_id, type) VALUES (?, ?, ?, 'mining')",
      run: { meta: { changes: 1 } },
    },
    { queryIncludes: 'UPDATE users SET balance = balance + ?', run: { meta: { changes: 1 } } },
    {
      queryIncludes: "INSERT INTO earnings_log (user_id, amount, device_id, type) VALUES (?, ?, ?, 'referral_reward')",
      run: { meta: { changes: 1 } },
    },
  ]);

  const response = await settlePost({
    request: new Request('https://example.com/api/settle', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer secret-1',
      },
    }),
    env: {
      CRON_SECRET: 'secret-1',
      DB: db,
    },
  });

  assert.equal(response.status, 200);
  assert.match(await response.text(), /已为 1 台设备发放收益/);
  db.assertDone();
});

test('cron-task-payout-policy auto-pauses depleted live tasks and skips healthy or already-paused ones', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'FROM tasks t',
      all: {
        results: [
          { id: 31, title: 'Healthy Task', budget: 10, unit_price: 1, completion_count: 2 },
          { id: 32, title: 'Depleted Live Task', budget: 3, unit_price: 1, completion_count: 3 },
          { id: 33, title: 'Depleted Guarded Task', budget: 2, unit_price: 1, completion_count: 2 },
          { id: 34, title: 'Depleted Manual Pause', budget: 1, unit_price: 1, completion_count: 1 },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    {
      queryIncludes: 'FROM cache_store',
      first: { value: JSON.stringify({ status: 'paused', reviewed_at: '2026-05-04T10:00:00.000Z', reviewed_by: 'budget-guard', reason: '预算守卫已触发自动停发' }) },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: { value: JSON.stringify({ status: 'paused', reviewed_at: '2026-05-04T11:00:00.000Z', reviewed_by: 'admin-token', reason: 'manual pause' }) },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await cronTaskPayoutPolicyGet({
    request: new Request('https://example.com/api/cron-task-payout-policy', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer secret-1',
      },
    }),
    env: {
      CRON_SECRET: 'secret-1',
      DB: db,
    },
  });

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.summary.total_tasks, 4);
  assert.equal(payload.summary.depleted_budget_candidates, 3);
  assert.equal(payload.summary.synced_budget_guard_pauses, 1);
  assert.equal(payload.summary.synced_budget_guard_resumes, 0);
  assert.equal(payload.summary.skipped_budget_not_depleted, 1);
  assert.equal(payload.summary.skipped_resume_budget_not_healthy, 0);
  assert.equal(payload.summary.skipped_already_budget_guard_paused, 1);
  assert.equal(payload.summary.skipped_already_manually_paused, 1);
  assert.equal(payload.summary.trigger, 'cron');
  assert.ok(payload.summary.run_id);
  assert.ok(payload.summary.executed_at);
  assert.equal(payload.audit_run.summary.run_id, payload.summary.run_id);
  assert.equal(payload.audit_run.outcomes.length, 4);
  assert.equal(payload.outcomes[1].action, 'synced_budget_guard_pause');
  assert.equal(payload.outcomes[1].payout.reviewed_by, 'budget-guard');
  db.assertDone();
});

test('cron-task-payout-policy rejects requests with an invalid cron bearer secret', async () => {
  const response = await cronTaskPayoutPolicyGet({
    request: new Request('https://example.com/api/cron-task-payout-policy', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer wrong-secret',
      },
    }),
    env: {
      CRON_SECRET: 'secret-1',
      DB: new MockDB([]),
    },
  });

  assert.equal(response.status, 401);
  const payload = await response.json();
  assert.match(payload.error, /Unauthorized/);
});

test('cron-task-payout-policy persists failure telemetry when policy execution throws', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'FROM tasks t',
      error: new Error('policy sync exploded'),
    },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await cronTaskPayoutPolicyGet({
    request: new Request('https://example.com/api/cron-task-payout-policy', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer secret-1',
      },
    }),
    env: {
      CRON_SECRET: 'secret-1',
      DB: db,
    },
  });

  assert.equal(response.status, 500);
  const payload = await response.json();
  assert.match(payload.error, /policy sync exploded/);
  db.assertDone();
});

test('cron-task-payout-policy auto-resumes a budget-guard-paused task only after budget returns healthy', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'FROM tasks t',
      all: {
        results: [
          { id: 41, title: 'Recovered Healthy Task', budget: 20, unit_price: 1, completion_count: 5 },
          { id: 42, title: 'Still Low Budget Task', budget: 7, unit_price: 1, completion_count: 5 },
          { id: 43, title: 'Manual Pause Task', budget: 20, unit_price: 1, completion_count: 5 },
        ],
      },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: { value: JSON.stringify({ status: 'paused', reviewed_at: '2026-05-04T10:00:00.000Z', reviewed_by: 'budget-guard', reason: '预算守卫已触发自动停发' }) },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    {
      queryIncludes: 'FROM cache_store',
      first: { value: JSON.stringify({ status: 'paused', reviewed_at: '2026-05-04T10:10:00.000Z', reviewed_by: 'budget-guard', reason: '预算守卫已触发自动停发' }) },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: { value: JSON.stringify({ status: 'paused', reviewed_at: '2026-05-04T10:20:00.000Z', reviewed_by: 'admin-token', reason: 'manual pause' }) },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await cronTaskPayoutPolicyGet({
    request: new Request('https://example.com/api/cron-task-payout-policy', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer secret-1',
      },
    }),
    env: {
      CRON_SECRET: 'secret-1',
      DB: db,
    },
  });

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.summary.total_tasks, 3);
  assert.equal(payload.summary.depleted_budget_candidates, 0);
  assert.equal(payload.summary.synced_budget_guard_pauses, 0);
  assert.equal(payload.summary.synced_budget_guard_resumes, 1);
  assert.equal(payload.summary.skipped_resume_budget_not_healthy, 1);
  assert.equal(payload.summary.skipped_already_manually_paused, 1);
  assert.equal(payload.outcomes[0].action, 'synced_budget_guard_resume');
  assert.equal(payload.outcomes[0].payout.status, 'live');
  assert.equal(payload.outcomes[1].action, 'skipped_resume_budget_not_healthy');
  db.assertDone();
});

test('cron-operator-history-repair repairs cache-only operator history through cron auth', async () => {
  const db = new DurableMockDB([
    {
      queryIncludes: 'FROM admin_operator_audit_log',
      all: {
        results: [
          {
            id: 'approval:2026-05-05T08:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T08:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary_json: JSON.stringify({
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            }),
            updated_tasks_json: JSON.stringify([{ id: 61, title: 'Task Existing Durable' }]),
            missing_task_ids_json: JSON.stringify([]),
            reason_groups_json: JSON.stringify([
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 61, title: 'Task Existing Durable' }],
              },
            ]),
          },
        ],
      },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            id: 'payout:2026-05-05T09:00:00.000Z',
            kind: 'payout',
            title: '批量发放控制结果',
            status_label: 'paused',
            requested_at: '2026-05-05T09:00:00.000Z',
            actor: 'admin-token',
            message: '批量发放控制完成：已更新 1 个任务',
            summary: {
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [{ id: 62, title: 'Task Needs Cron Repair' }],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'payout_updated_paused',
                label: '已更新为 paused',
                kind: 'success',
                count: 1,
                tasks: [{ id: 62, title: 'Task Needs Cron Repair' }],
              },
            ],
          },
          {
            id: 'approval:2026-05-05T08:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T08:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary: {
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [{ id: 61, title: 'Task Existing Durable' }],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 61, title: 'Task Existing Durable' }],
              },
            ],
          },
        ]),
      },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO admin_operator_audit_log', run: { meta: { changes: 1 } } },
    {
      queryIncludes: 'FROM admin_operator_audit_log',
      all: {
        results: [
          {
            id: 'approval:2026-05-05T08:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T08:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary_json: JSON.stringify({
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            }),
            updated_tasks_json: JSON.stringify([{ id: 61, title: 'Task Existing Durable' }]),
            missing_task_ids_json: JSON.stringify([]),
            reason_groups_json: JSON.stringify([
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 61, title: 'Task Existing Durable' }],
              },
            ]),
          },
          {
            id: 'payout:2026-05-05T09:00:00.000Z',
            kind: 'payout',
            title: '批量发放控制结果',
            status_label: 'paused',
            requested_at: '2026-05-05T09:00:00.000Z',
            actor: 'admin-token',
            message: '批量发放控制完成：已更新 1 个任务',
            summary_json: JSON.stringify({
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            }),
            updated_tasks_json: JSON.stringify([{ id: 62, title: 'Task Needs Cron Repair' }]),
            missing_task_ids_json: JSON.stringify([]),
            reason_groups_json: JSON.stringify([
              {
                code: 'payout_updated_paused',
                label: '已更新为 paused',
                kind: 'success',
                count: 1,
                tasks: [{ id: 62, title: 'Task Needs Cron Repair' }],
              },
            ]),
          },
        ],
      },
    },
    {
      queryIncludes: 'COUNT(*) as total_entries',
      first: { total_entries: 2 },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            id: 'payout:2026-05-05T09:00:00.000Z',
            kind: 'payout',
            title: '批量发放控制结果',
            status_label: 'paused',
            requested_at: '2026-05-05T09:00:00.000Z',
            actor: 'admin-token',
            message: '批量发放控制完成：已更新 1 个任务',
            summary: {
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [{ id: 62, title: 'Task Needs Cron Repair' }],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'payout_updated_paused',
                label: '已更新为 paused',
                kind: 'success',
                count: 1,
                tasks: [{ id: 62, title: 'Task Needs Cron Repair' }],
              },
            ],
          },
          {
            id: 'approval:2026-05-05T08:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T08:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary: {
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [{ id: 61, title: 'Task Existing Durable' }],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 61, title: 'Task Existing Durable' }],
              },
            ],
          },
        ]),
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    {
      queryIncludes: 'FROM admin_job_runs',
      all: { results: [] },
    },
    {
      queryIncludes: 'COUNT(*) as total_entries',
      first: { total_entries: 0 },
    },
    {
      queryIncludes: "SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END)",
      first: {
        total_entries: 0,
        success_entries: 0,
        error_entries: 0,
        latest_success_at: null,
        latest_error_at: null,
      },
    },
    {
      queryIncludes: "AND status = 'error'",
      all: { results: [] },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO admin_job_runs', run: { meta: { changes: 1 } } },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await cronOperatorHistoryRepairGet({
    request: new Request('https://example.com/api/cron-operator-history-repair', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer secret-1',
      },
    }),
    env: {
      CRON_SECRET: 'secret-1',
      DB: db,
    },
  });

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.trigger, 'cron');
  assert.equal(payload.repair.durable_supported, true);
  assert.equal(payload.repair.attempted, 2);
  assert.equal(payload.repair.repaired, 1);
  assert.equal(payload.repair.skipped, 1);
  assert.equal(payload.repair.failed, 0);
  assert.equal(payload.repair.health.migration_state, 'mirrored');
  assert.equal(payload.repair_run.trigger, 'cron');
  assert.equal(payload.repair_run.status, 'success');
  db.assertDone();
});

test('cron-operator-history-repair rejects requests with an invalid cron bearer secret', async () => {
  const response = await cronOperatorHistoryRepairGet({
    request: new Request('https://example.com/api/cron-operator-history-repair', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer wrong-secret',
      },
    }),
    env: {
      CRON_SECRET: 'secret-1',
      DB: new DurableMockDB([]),
    },
  });

  assert.equal(response.status, 401);
  const payload = await response.json();
  assert.match(payload.error, /Unauthorized/);
});

test('addEarningsToNamedDevice updates an existing special device with status and last_seen', async () => {
  const db = new MockDB([
    { queryIncludes: 'WHERE user_id = ? AND device_name = ?', first: { id: 7 } },
    {
      queryIncludes: "SET earnings = earnings + ?, status = ?, last_seen = datetime('now')",
      run: { meta: { changes: 1 } },
    },
  ]);

  await addEarningsToNamedDevice(db as any, '123456', '⚠ Claim Restore', 3.5, {
    status: 'online',
    updateLastSeen: true,
  });

  db.assertDone();
});

test('buildSpecialDeviceExclusionClause covers all reserved reward devices', () => {
  assert.equal(
    buildSpecialDeviceExclusionClause(),
    'device_name NOT IN (?, ?, ?)'
  );
});

test('issueTaskHashrateReward creates a task reward device when user has no online device', async () => {
  const db = new MockDB([
    {
      queryIncludes: "WHERE user_id = ? AND status = 'online'",
      all: { results: [] },
    },
    {
      queryIncludes: 'INSERT INTO devices (user_id, device_name, status, earnings, hashrate)',
      run: { meta: { changes: 1 } },
    },
  ]);

  await issueTaskHashrateReward(db as any, '123456', 0.8);

  db.assertDone();
});

test('issueReferralReward writes through the named device reward bucket', async () => {
  const db = new MockDB([
    { queryIncludes: 'WHERE user_id = ? AND device_name = ?', first: null },
    {
      queryIncludes: 'INSERT INTO devices (user_id, device_name, earnings, status)',
      run: { meta: { changes: 1 } },
    },
  ]);

  await issueReferralReward(db as any, '654321', 1.2);

  db.assertDone();
});

test('issueCommissionRewards writes inviter commissions through the shared reward service', async () => {
  const db = new MockDB([
    { queryIncludes: 'UPDATE users SET balance = balance + ?', run: { meta: { changes: 1 } } },
    { queryIncludes: 'INSERT INTO commission_logs', run: { meta: { changes: 1 } } },
    { queryIncludes: 'UPDATE users SET balance = balance + ?', run: { meta: { changes: 1 } } },
    { queryIncludes: 'INSERT INTO commission_logs', run: { meta: { changes: 1 } } },
  ]);

  await issueCommissionRewards(db as any, '123456', [
    { toUserId: '654321', amount: 0.002, level: 1 },
    { toUserId: '777777', amount: 0.0005, level: 2 },
  ]);

  db.assertDone();
});

test('tasks endpoint blocks unverifiable external reward claims', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'SELECT COUNT(*) as count', first: { count: 0 } },
    { queryIncludes: 'FROM user_tasks', all: { results: [] } },
    {
      queryIncludes: 'FROM tasks',
      all: {
        results: [
          { id: 1, type: 'social', link: 'https://x.com/example', reward_hashrate: 0.5 },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
  ]);

  const response = await tasksPost(buildPostContext('/api/tasks', initData, { task_id: 1 }, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 403);
  const payload = await response.json();
  assert.match(payload.error, /暂时关闭/);
  db.assertDone();
});

test('tasks endpoint enforces daily free-tier task limit', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'SELECT COUNT(*) as count', first: { count: 3 } },
  ]);

  const response = await tasksPost(buildPostContext('/api/tasks', initData, { task_id: 1 }, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 403);
  const payload = await response.json();
  assert.match(payload.error, /今日任务额度已用完/);
  db.assertDone();
});

test('tasks endpoint exposes membership quota metadata and locks extra incomplete tasks', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'SELECT COUNT(*) as count', first: { count: 2 } },
    {
      queryIncludes: 'FROM tasks t',
      all: {
        results: [
          { id: 1, title: 'Done', type: 'internal', link: null, status: 'active', verification_type: 'server_verified', is_completed: 1, completed_at: '2026-05-04 10:00:00' },
          { id: 2, title: 'Open A', type: 'internal', link: null, status: 'active', verification_type: 'server_verified', is_completed: 0, completed_at: null },
          { id: 3, title: 'Open B', type: 'internal', link: null, status: 'active', verification_type: 'server_verified', is_completed: 0, completed_at: null },
          { id: 4, title: 'Open C', type: 'internal', link: null, status: 'active', verification_type: 'server_verified', is_completed: 0, completed_at: null },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
  ]);

  const response = await tasksGet(buildGetContext('/api/tasks', initData, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.membership.tier, 'free');
  assert.equal(payload.daily_task_limit, 3);
  assert.equal(payload.daily_completed_tasks, 2);
  assert.equal(payload.daily_remaining_tasks, 1);
  assert.equal(payload.tasks[1].is_membership_locked, false);
  assert.equal(payload.tasks[2].is_membership_locked, true);
  assert.equal(payload.tasks[3].is_membership_locked, true);
  db.assertDone();
});

test('tasks endpoint hides pending tasks from the user task wall', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'SELECT COUNT(*) as count', first: { count: 0 } },
    {
      queryIncludes: 'FROM tasks t',
      all: {
        results: [
          { id: 1, title: 'Legacy Approved', type: 'internal', link: null, status: 'active', verification_type: 'server_verified', is_completed: 0, completed_at: null },
          { id: 2, title: 'Pending Review', type: 'internal', link: null, status: 'active', verification_type: 'server_verified', is_completed: 0, completed_at: null },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: { value: JSON.stringify({ status: 'pending', reviewed_at: '2026-05-04T10:00:00.000Z' }) } },
    { queryIncludes: 'FROM cache_store', first: null },
  ]);

  const response = await tasksGet(buildGetContext('/api/tasks', initData, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.tasks.length, 1);
  assert.equal(payload.tasks[0].title, 'Legacy Approved');
  db.assertDone();
});

test('tasks endpoint hides payout-paused tasks from the user task wall', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'SELECT COUNT(*) as count', first: { count: 0 } },
    {
      queryIncludes: 'FROM tasks t',
      all: {
        results: [
          { id: 1, title: 'Live Task', type: 'internal', link: null, status: 'active', verification_type: 'server_verified', is_completed: 0, completed_at: null },
          { id: 2, title: 'Paused Task', type: 'internal', link: null, status: 'active', verification_type: 'server_verified', is_completed: 0, completed_at: null },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: { value: JSON.stringify({ status: 'paused', reviewed_at: '2026-05-04T10:00:00.000Z', reason: '预算观察' }) } },
  ]);

  const response = await tasksGet(buildGetContext('/api/tasks', initData, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.tasks.length, 1);
  assert.equal(payload.tasks[0].title, 'Live Task');
  db.assertDone();
});

test('tasks endpoint hides draft tasks from the user task wall', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'SELECT COUNT(*) as count', first: { count: 0 } },
    {
      queryIncludes: 'FROM tasks t',
      all: {
        results: [
          { id: 1, title: 'Active Task', type: 'internal', link: null, status: 'active', verification_type: 'server_verified', is_completed: 0, completed_at: null },
          { id: 2, title: 'Draft Task', type: 'internal', link: null, status: 'draft', verification_type: 'server_verified', is_completed: 0, completed_at: null },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
  ]);

  const response = await tasksGet(buildGetContext('/api/tasks', initData, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.tasks.length, 1);
  assert.equal(payload.tasks[0].title, 'Active Task');
  db.assertDone();
});

test('tasks endpoint hides budget-depleted tasks from the user task wall', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'SELECT COUNT(*) as count', first: { count: 0 } },
    {
      queryIncludes: 'FROM tasks t',
      all: {
        results: [
          { id: 1, title: 'Healthy Budget', type: 'internal', link: null, status: 'active', verification_type: 'server_verified', unit_price: 1, budget: 5, completion_count: 2, is_completed: 0, completed_at: null },
          { id: 2, title: 'Depleted Budget', type: 'internal', link: null, status: 'active', verification_type: 'server_verified', unit_price: 1, budget: 2, completion_count: 2, is_completed: 0, completed_at: null },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
  ]);

  const response = await tasksGet(buildGetContext('/api/tasks', initData, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.tasks.length, 1);
  assert.equal(payload.tasks[0].title, 'Healthy Budget');
  db.assertDone();
});

test('admin tasks endpoint lists task completion metrics and claimability state', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'LEFT JOIN user_tasks ut ON ut.task_id = t.id',
      all: {
        results: [
          {
            id: 3,
            title: 'Join Channel',
            description: 'Follow sponsor',
            reward_hashrate: 0.8,
            type: 'social',
            link: 'https://t.me/example',
            sponsor_name: 'TG Sponsor',
            status: 'active',
            verification_type: 'link_redirect',
            cost_model: 'cpa',
            budget: 100,
            unit_price: 1.5,
            completion_count: 18,
            completion_count_today: 5,
            last_completed_at: '2026-05-04 08:00:00',
          },
          {
            id: 2,
            title: 'Daily Check',
            description: 'Internal proof task',
            reward_hashrate: 0.5,
            type: 'internal',
            link: null,
            sponsor_name: null,
            status: 'active',
            verification_type: 'server_verified',
            cost_model: 'fixed',
            budget: 50,
            unit_price: 0.25,
            completion_count: 30,
            completion_count_today: 7,
            last_completed_at: '2026-05-04 10:00:00',
          },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: { value: JSON.stringify({ status: 'rejected', reviewed_at: '2026-05-04T08:10:00.000Z', reason: '缺少预算' }) } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: { value: JSON.stringify({ status: 'paused', reviewed_at: '2026-05-04T10:20:00.000Z', reason: '预算观察' }) } },
  ]);

  const response = await adminTasksGet(buildAdminGetContext('/api/admin/tasks', {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.tasks.length, 2);
  assert.equal(payload.tasks[0].approval_status, 'rejected');
  assert.equal(payload.tasks[0].claimability_status, 'rejected');
  assert.equal(payload.tasks[0].sponsor_name, 'TG Sponsor');
  assert.equal(payload.tasks[0].verification_type, 'link_redirect');
  assert.equal(payload.tasks[1].approval_status, 'approved');
  assert.equal(payload.tasks[1].payout_status, 'paused');
  assert.equal(payload.tasks[1].claimability_status, 'payout_paused');
  assert.equal(payload.tasks[1].cost_model, 'fixed');
  assert.equal(payload.tasks[1].budget_status, 'healthy');
  assert.equal(payload.workbench_summary.total_tasks, 2);
  assert.equal(payload.workbench_summary.pending_review_tasks, 0);
  assert.equal(payload.workbench_summary.approved_tasks, 1);
  assert.equal(payload.workbench_summary.rejected_tasks, 1);
  assert.equal(payload.workbench_summary.payout_paused_tasks, 1);
  assert.equal(payload.workbench_summary.budget_alert_tasks, 0);
  assert.equal(payload.audience_summary.free.daily_task_limit, 3);
  assert.equal(payload.audience_summary.pro.daily_task_limit, 10);
  assert.equal(payload.schema_capabilities.sponsor_fields_implemented, true);
  assert.equal(payload.schema_capabilities.budget_fields_implemented, true);
  db.assertDone();
});

test('admin tasks endpoint reports budget-depleted claimability state', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'LEFT JOIN user_tasks ut ON ut.task_id = t.id',
      all: {
        results: [
          {
            id: 8,
            title: 'Budget Exhausted',
            description: 'Internal task with no remaining budget',
            reward_hashrate: 0.5,
            type: 'internal',
            link: null,
            sponsor_name: 'Sponsor A',
            status: 'active',
            verification_type: 'server_verified',
            cost_model: 'cpa',
            budget: 5,
            unit_price: 1,
            completion_count: 5,
            completion_count_today: 1,
            last_completed_at: '2026-05-04 10:00:00',
          },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
  ]);

  const response = await adminTasksGet(buildAdminGetContext('/api/admin/tasks', {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.tasks[0].budget_status, 'depleted');
  assert.equal(payload.tasks[0].claimability_status, 'budget_depleted');
  assert.equal(payload.workbench_summary.budget_alert_tasks, 1);
  assert.equal(payload.workbench_summary.budget_depleted_tasks, 1);
  db.assertDone();
});

test('admin tasks endpoint supports server-side filtering and pagination metadata', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'LEFT JOIN user_tasks ut ON ut.task_id = t.id',
      all: {
        results: [
          {
            id: 3,
            title: 'Approved A',
            description: 'First approved task',
            reward_hashrate: 0.8,
            type: 'internal',
            link: null,
            sponsor_name: null,
            status: 'active',
            verification_type: 'server_verified',
            cost_model: 'fixed',
            budget: 20,
            unit_price: 1,
            completion_count: 3,
            completion_count_today: 1,
            last_completed_at: '2026-05-04 08:00:00',
          },
          {
            id: 2,
            title: 'Pending Review',
            description: 'Needs moderation',
            reward_hashrate: 0.5,
            type: 'internal',
            link: null,
            sponsor_name: 'Sponsor X',
            status: 'active',
            verification_type: 'server_verified',
            cost_model: 'fixed',
            budget: 10,
            unit_price: 1,
            completion_count: 1,
            completion_count_today: 0,
            last_completed_at: '2026-05-04 07:00:00',
          },
          {
            id: 1,
            title: 'Approved B',
            description: 'Second approved task',
            reward_hashrate: 0.6,
            type: 'internal',
            link: null,
            sponsor_name: null,
            status: 'active',
            verification_type: 'server_verified',
            cost_model: 'fixed',
            budget: 30,
            unit_price: 1,
            completion_count: 2,
            completion_count_today: 0,
            last_completed_at: '2026-05-04 06:00:00',
          },
        ],
      },
    },
    // Approvals for all tasks (defaults to approved when missing).
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: { value: JSON.stringify({ status: 'pending', reviewed_at: '2026-05-04T09:00:00.000Z', reason: 'awaiting review' }) } },
    { queryIncludes: 'FROM cache_store', first: null },
    // Payouts for all tasks (defaults to live when missing).
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
  ]);

  const response = await adminTasksGet(buildAdminGetContext('/api/admin/tasks?approval_status=approved&limit=1&offset=0', {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.tasks.length, 1);
  assert.equal(payload.tasks[0].approval_status, 'approved');
  assert.equal(payload.filtered_summary.total_tasks, 2);
  assert.equal(payload.filtered_summary.approved_tasks, 2);
  assert.equal(payload.pagination.total_filtered, 2);
  assert.equal(payload.pagination.total_all, 3);
  assert.equal(payload.pagination.has_more, true);
  assert.equal(payload.pagination.has_previous, false);
  db.assertDone();
});

test('admin tasks endpoint can filter by task_ids list', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'LEFT JOIN user_tasks ut ON ut.task_id = t.id',
      all: {
        results: [
          {
            id: 12,
            title: 'Task 12',
            description: 'Batch selection sample',
            reward_hashrate: 0.5,
            type: 'internal',
            link: null,
            sponsor_name: null,
            status: 'active',
            verification_type: 'server_verified',
            cost_model: 'fixed',
            budget: 10,
            unit_price: 1,
            completion_count: 1,
            completion_count_today: 0,
            last_completed_at: '2026-05-04 08:00:00',
          },
          {
            id: 11,
            title: 'Task 11',
            description: 'Batch selection sample',
            reward_hashrate: 0.5,
            type: 'internal',
            link: null,
            sponsor_name: null,
            status: 'active',
            verification_type: 'server_verified',
            cost_model: 'fixed',
            budget: 10,
            unit_price: 1,
            completion_count: 1,
            completion_count_today: 0,
            last_completed_at: '2026-05-04 08:00:00',
          },
        ],
      },
    },
    // Approvals for all tasks.
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    // Payouts for all tasks.
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
  ]);

  const response = await adminTasksGet(buildAdminGetContext('/api/admin/tasks?task_ids=11,999&limit=50&offset=0', {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.tasks.length, 1);
  assert.equal(payload.tasks[0].id, 11);
  assert.equal(payload.pagination.total_filtered, 1);
  assert.equal(payload.pagination.total_all, 2);
  db.assertDone();
});

test('admin tasks endpoint creates a pending internal task that awaits approval', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'INSERT INTO tasks',
      run: { meta: { changes: 1, last_row_id: 11 } },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    {
      queryIncludes: 'INSERT OR REPLACE INTO cache_store',
      run: { meta: { changes: 1 } },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    {
      queryIncludes: 'INSERT OR REPLACE INTO cache_store',
      run: { meta: { changes: 1 } },
    },
  ]);

  const response = await adminTasksPost(buildAdminPostContext('/api/admin/tasks', {
    title: 'Daily Quiz',
    description: 'Answer one internal question',
    sponsor_name: 'House Campaign',
    reward_hashrate: 0.6,
    status: 'draft',
    verification_type: 'server_verified',
    cost_model: 'fixed',
    budget: 20,
    unit_price: 0.6,
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.task.id, 11);
  assert.equal(payload.task.approval_status, 'pending');
  assert.equal(payload.task.claimability_status, 'awaiting_approval');
  assert.equal(payload.task.sponsor_name, 'House Campaign');
  assert.equal(payload.task.status, 'draft');
  assert.equal(payload.task.cost_model, 'fixed');
  db.assertDone();
});

test('admin tasks endpoint rejects invalid server_verified external tasks', async () => {
  const response = await adminTasksPost(buildAdminPostContext('/api/admin/tasks', {
    title: 'External Follow',
    description: 'Go to a link',
    reward_hashrate: 1,
    type: 'social',
    link: 'https://x.com/example',
    verification_type: 'server_verified',
  }, {
    ADMIN_API_TOKEN,
    DB: new MockDB([]),
  }));

  assert.equal(response.status, 400);
  const payload = await response.json();
  assert.match(payload.error, /server_verified/);
});

test('admin task approvals endpoint returns the current approval state for a task', async () => {
  const db = new MockDB([
    { queryIncludes: 'FROM tasks', first: { id: 9, title: 'Daily Quiz', type: 'internal', link: null } },
    { queryIncludes: 'FROM cache_store', first: { value: JSON.stringify({ status: 'approved', reviewed_at: '2026-05-04T10:00:00.000Z', reviewed_by: 'admin-token' }) } },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            status: 'approved',
            previous_status: 'pending',
            reviewed_at: '2026-05-04T10:00:00.000Z',
            reviewed_by: 'admin-token',
            reason: '审核通过',
          },
        ]),
      },
    },
  ]);

  const response = await adminTaskApprovalsGet(buildAdminGetContext('/api/admin/task-approvals?task_id=9', {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.task.id, 9);
  assert.equal(payload.approval.status, 'approved');
  assert.equal(payload.approval_history.length, 1);
  assert.equal(payload.approval_history[0].previous_status, 'pending');
  db.assertDone();
});

test('admin task approvals endpoint updates approval status through cache_store', async () => {
  const db = new MockDB([
    { queryIncludes: 'FROM tasks', first: { id: 11, title: 'Daily Quiz' } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            status: 'approved',
            previous_status: 'approved',
            reviewed_at: '2026-05-04T10:00:00.000Z',
            reviewed_by: 'admin-token',
            reason: '内容有效',
          },
        ]),
      },
    },
  ]);

  const response = await adminTaskApprovalsPost(buildAdminPostContext('/api/admin/task-approvals', {
    task_id: 11,
    status: 'approved',
    reason: '内容有效',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.approval.status, 'approved');
  assert.equal(payload.task.id, 11);
  assert.equal(payload.approval_history.length, 1);
  db.assertDone();
});

test('admin task approvals endpoint can bulk update multiple tasks and report missing ids', async () => {
  const db = new MockDB([
    { queryIncludes: 'FROM tasks', first: { id: 11, title: 'Task A' } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM tasks', first: { id: 12, title: 'Task B' } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM tasks', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await adminTaskApprovalsPost(buildAdminPostContext('/api/admin/task-approvals', {
    task_ids: [11, 12, 999],
    status: 'approved',
    reason: '批量通过',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.bulk, true);
  assert.equal(payload.status, 'approved');
  assert.equal(payload.summary.requested, 3);
  assert.equal(payload.summary.processed, 2);
  assert.equal(payload.summary.updated, 2);
  assert.equal(payload.summary.skipped, 0);
  assert.equal(payload.summary.missing, 1);
  assert.equal(payload.updated_tasks.length, 2);
  assert.equal(payload.updated_tasks[0].id, 11);
  assert.equal(payload.updated_tasks[1].id, 12);
  assert.equal(payload.missing_task_ids[0], '999');
  assert.equal(payload.reason_groups.length, 2);
  assert.equal(payload.reason_groups[0].code, 'approval_updated_approved');
  assert.equal(payload.reason_groups[0].count, 2);
  assert.equal(payload.reason_groups[1].code, 'missing_task');
  assert.equal(payload.reason_groups[1].count, 1);
  db.assertDone();
});

test('admin task approvals endpoint skips bulk updates when status and reason are unchanged', async () => {
  const db = new MockDB([
    { queryIncludes: 'FROM tasks', first: { id: 21, title: 'Task Same Approval' } },
    {
      queryIncludes: 'FROM cache_store',
      first: { value: JSON.stringify({ status: 'rejected', reviewed_at: '2026-05-05T10:00:00.000Z', reason: '风险内容', reviewed_by: 'admin-token' }) },
    },
    { queryIncludes: 'FROM tasks', first: { id: 22, title: 'Task Needs Update' } },
    {
      queryIncludes: 'FROM cache_store',
      first: { value: JSON.stringify({ status: 'pending', reviewed_at: '2026-05-05T09:00:00.000Z', reason: '待看', reviewed_by: 'admin-token' }) },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: { value: JSON.stringify({ status: 'pending', reviewed_at: '2026-05-05T09:00:00.000Z', reason: '待看', reviewed_by: 'admin-token' }) },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM tasks', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await adminTaskApprovalsPost(buildAdminPostContext('/api/admin/task-approvals', {
    task_ids: [21, 22, 999],
    status: 'rejected',
    reason: '风险内容',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.bulk, true);
  assert.equal(payload.status, 'rejected');
  assert.equal(payload.summary.requested, 3);
  assert.equal(payload.summary.processed, 2);
  assert.equal(payload.summary.updated, 1);
  assert.equal(payload.summary.skipped, 1);
  assert.equal(payload.summary.missing, 1);
  assert.equal(payload.updated_tasks.length, 1);
  assert.equal(payload.updated_tasks[0].id, 22);
  assert.equal(payload.reason_groups.length, 3);
  assert.equal(payload.reason_groups[0].code, 'skipped_same_status_and_reason');
  assert.equal(payload.reason_groups[0].count, 1);
  assert.equal(payload.reason_groups[1].code, 'approval_updated_rejected');
  assert.equal(payload.reason_groups[1].count, 1);
  assert.equal(payload.reason_groups[2].code, 'missing_task');
  assert.equal(payload.reason_groups[2].count, 1);
  db.assertDone();
});

test('recordTaskApproval appends recent approval history entries in reverse chronological order', async () => {
  const { getTaskApprovalHistory, recordTaskApproval } = await import('../functions/api/utils/task-approval');

  const db = new MockDB([
    {
      queryIncludes: 'FROM cache_store',
      first: { value: JSON.stringify({ status: 'pending', reviewed_at: '2026-05-04T09:00:00.000Z', reviewed_by: 'admin-token' }) },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            status: 'pending',
            previous_status: 'approved',
            reviewed_at: '2026-05-04T09:00:00.000Z',
            reviewed_by: 'admin-token',
            reason: '等待补充素材',
          },
        ]),
      },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            status: 'approved',
            previous_status: 'pending',
            reviewed_at: '2026-05-04T10:00:00.000Z',
            reviewed_by: 'admin-token',
            reason: '素材已补全',
          },
          {
            status: 'pending',
            previous_status: 'approved',
            reviewed_at: '2026-05-04T09:00:00.000Z',
            reviewed_by: 'admin-token',
            reason: '等待补充素材',
          },
        ]),
      },
    },
  ]);

  const approval = await recordTaskApproval(db as any, 41, {
    status: 'approved',
    reviewedBy: 'admin-token',
    reason: '素材已补全',
  });

  const history = await getTaskApprovalHistory(db as any, 41);

  assert.equal(approval.status, 'approved');
  assert.equal(history.length, 2);
  assert.equal(history[0].status, 'approved');
  assert.equal(history[0].previous_status, 'pending');
  assert.equal(history[1].status, 'pending');
  db.assertDone();
});

test('admin task payouts endpoint lists payout exposure and task statuses', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'LEFT JOIN user_tasks ut ON ut.task_id = t.id',
      all: {
        results: [
          {
            id: 2,
            title: 'Daily Check',
            description: 'Internal proof task',
            reward_hashrate: 0.5,
            type: 'internal',
            link: null,
            sponsor_name: 'House Campaign',
            status: 'active',
            verification_type: 'server_verified',
            cost_model: 'fixed',
            budget: 20,
            unit_price: 0.6,
            completion_count: 30,
            completion_count_today: 7,
            last_completed_at: '2026-05-04 10:00:00',
          },
          {
            id: 3,
            title: 'Join Channel',
            description: 'Follow sponsor',
            reward_hashrate: 0.8,
            type: 'social',
            link: 'https://t.me/example',
            sponsor_name: 'TG Sponsor',
            status: 'active',
            verification_type: 'link_redirect',
            cost_model: 'cpa',
            budget: 100,
            unit_price: 1.5,
            completion_count: 18,
            completion_count_today: 5,
            last_completed_at: '2026-05-04 08:00:00',
          },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: { value: JSON.stringify({ status: 'paused', reviewed_at: '2026-05-04T10:20:00.000Z', reason: '预算观察' }) } },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify({
          executed_at: '2026-05-04T12:00:00.000Z',
          run_id: 'cron:2026-05-04T12:00:00.000Z',
          trigger: 'cron',
          total_tasks: 2,
          depleted_budget_candidates: 1,
          synced_budget_guard_pauses: 1,
          synced_budget_guard_resumes: 0,
          skipped_budget_not_depleted: 1,
          skipped_resume_budget_not_healthy: 0,
          skipped_already_budget_guard_paused: 0,
          skipped_already_manually_paused: 0,
        }),
      },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            executed_at: '2026-05-04T12:00:00.000Z',
            run_id: 'cron:2026-05-04T12:00:00.000Z',
            trigger: 'cron',
            total_tasks: 2,
            depleted_budget_candidates: 1,
            synced_budget_guard_pauses: 1,
            synced_budget_guard_resumes: 0,
            skipped_budget_not_depleted: 1,
            skipped_resume_budget_not_healthy: 0,
            skipped_already_budget_guard_paused: 0,
            skipped_already_manually_paused: 0,
          },
        ]),
      },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            summary: {
              executed_at: '2026-05-04T12:00:00.000Z',
              run_id: 'cron:2026-05-04T12:00:00.000Z',
              trigger: 'cron',
              total_tasks: 2,
              depleted_budget_candidates: 1,
              synced_budget_guard_pauses: 1,
              synced_budget_guard_resumes: 0,
              skipped_budget_not_depleted: 1,
              skipped_resume_budget_not_healthy: 0,
              skipped_already_budget_guard_paused: 0,
              skipped_already_manually_paused: 0,
            },
            outcomes: [
              {
                task_id: 2,
                task_title: 'Daily Check',
                synced: false,
                action: 'skipped_budget_not_depleted',
                message: '当前预算状态无需自动调整发放策略',
                budget_status: 'low',
                budget_status_reason: '任务预算接近阈值，建议后台尽快补充预算或提前停发',
                estimated_budget_remaining: 2,
                estimated_budget_spent: 18,
                payout_status: 'live',
                payout_reason: null,
                payout_reviewed_at: null,
                payout_reviewed_by: null,
                payout_source: 'legacy_default',
              },
            ],
          },
        ]),
      },
    },
  ]);

  const response = await adminTaskPayoutsGet(buildAdminGetContext('/api/admin/task-payouts', {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.tasks.length, 2);
  assert.equal(payload.tasks[0].payout_status, 'live');
  assert.equal(payload.tasks[1].payout_status, 'paused');
  assert.equal(payload.tasks[0].budget_status, 'low');
  assert.equal(payload.tasks[1].budget_status, 'healthy');
  assert.equal(payload.tasks[0].estimated_budget_spent, 18);
  assert.equal(payload.tasks[1].estimated_budget_remaining, 73);
  assert.equal(payload.summary.live_tasks, 1);
  assert.equal(payload.summary.paused_tasks, 1);
  assert.equal(payload.summary.low_budget_tasks, 1);
  assert.equal(payload.summary.depleted_budget_tasks, 0);
  assert.equal(payload.summary.total_estimated_hashrate_issued, 29.4);
  assert.equal(payload.summary.total_estimated_budget_spent, 45);
  assert.equal(payload.policy_sync.trigger, 'cron');
  assert.equal(payload.policy_sync.status, 'success');
  assert.equal(payload.policy_sync.run_id, 'cron:2026-05-04T12:00:00.000Z');
  assert.equal(payload.policy_sync.synced_budget_guard_pauses, 1);
  assert.equal(payload.policy_sync.synced_budget_guard_resumes, 0);
  assert.equal(payload.policy_sync_history.length, 1);
  assert.equal(payload.policy_sync_history[0].trigger, 'cron');
  assert.equal(payload.policy_sync_history[0].status, 'success');
  assert.equal(payload.policy_sync_runs.length, 1);
  assert.equal(payload.policy_sync_runs[0].summary.run_id, 'cron:2026-05-04T12:00:00.000Z');
  assert.equal(payload.policy_sync_runs[0].outcomes[0].task_id, 2);
  db.assertDone();
});

test('admin task payouts endpoint surfaces failed policy sync telemetry and history', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'LEFT JOIN user_tasks ut ON ut.task_id = t.id',
      all: {
        results: [
          {
            id: 5,
            title: 'Failure Sample Task',
            description: 'Internal task',
            reward_hashrate: 0.5,
            type: 'internal',
            link: null,
            sponsor_name: 'House Campaign',
            status: 'active',
            verification_type: 'server_verified',
            cost_model: 'fixed',
            budget: 20,
            unit_price: 1,
            completion_count: 5,
            completion_count_today: 1,
            last_completed_at: '2026-05-04 10:00:00',
          },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify({
          executed_at: '2026-05-04T13:00:00.000Z',
          run_id: 'cron:2026-05-04T13:00:00.000Z',
          trigger: 'cron',
          status: 'error',
          error_message: 'policy sync exploded',
          total_tasks: 0,
          depleted_budget_candidates: 0,
          synced_budget_guard_pauses: 0,
          synced_budget_guard_resumes: 0,
          skipped_budget_not_depleted: 0,
          skipped_resume_budget_not_healthy: 0,
          skipped_already_budget_guard_paused: 0,
          skipped_already_manually_paused: 0,
        }),
      },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            executed_at: '2026-05-04T13:00:00.000Z',
            run_id: 'cron:2026-05-04T13:00:00.000Z',
            trigger: 'cron',
            status: 'error',
            error_message: 'policy sync exploded',
            total_tasks: 0,
            depleted_budget_candidates: 0,
            synced_budget_guard_pauses: 0,
            synced_budget_guard_resumes: 0,
            skipped_budget_not_depleted: 0,
            skipped_resume_budget_not_healthy: 0,
            skipped_already_budget_guard_paused: 0,
            skipped_already_manually_paused: 0,
          },
        ]),
      },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            summary: {
              executed_at: '2026-05-04T13:00:00.000Z',
              run_id: 'cron:2026-05-04T13:00:00.000Z',
              trigger: 'cron',
              status: 'error',
              error_message: 'policy sync exploded',
              total_tasks: 0,
              depleted_budget_candidates: 0,
              synced_budget_guard_pauses: 0,
              synced_budget_guard_resumes: 0,
              skipped_budget_not_depleted: 0,
              skipped_resume_budget_not_healthy: 0,
              skipped_already_budget_guard_paused: 0,
              skipped_already_manually_paused: 0,
            },
            outcomes: [],
          },
        ]),
      },
    },
  ]);

  const response = await adminTaskPayoutsGet(buildAdminGetContext('/api/admin/task-payouts', {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.policy_sync.status, 'error');
  assert.equal(payload.policy_sync.error_message, 'policy sync exploded');
  assert.equal(payload.policy_sync_history.length, 1);
  assert.equal(payload.policy_sync_history[0].status, 'error');
  assert.equal(payload.policy_sync_history[0].error_message, 'policy sync exploded');
  assert.equal(payload.policy_sync_runs.length, 1);
  assert.equal(payload.policy_sync_runs[0].summary.status, 'error');
  db.assertDone();
});

test('admin task payouts endpoint can run a full policy sync and persist admin-triggered audit history', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'FROM tasks t',
      all: {
        results: [
          { id: 61, title: 'Healthy Task', budget: 10, unit_price: 1, completion_count: 2 },
          { id: 62, title: 'Depleted Task', budget: 2, unit_price: 1, completion_count: 2 },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await adminTaskPayoutsPost(buildAdminPostContext('/api/admin/task-payouts', {
    action: 'run_full_policy_sync',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.action, 'run_full_policy_sync');
  assert.equal(payload.summary.trigger, 'admin');
  assert.equal(payload.summary.total_tasks, 2);
  assert.equal(payload.summary.synced_budget_guard_pauses, 1);
  assert.equal(payload.audit_run.summary.run_id, payload.summary.run_id);
  assert.equal(payload.audit_run.outcomes.length, 2);
  assert.equal(payload.audit_run.outcomes[1].task_id, 62);
  assert.equal(payload.audit_run.outcomes[1].payout_status, 'paused');
  db.assertDone();
});

test('admin task payouts endpoint updates payout status through cache_store', async () => {
  const db = new MockDB([
    { queryIncludes: 'FROM tasks', first: { id: 11, title: 'Daily Quiz' } },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await adminTaskPayoutsPost(buildAdminPostContext('/api/admin/task-payouts', {
    task_id: 11,
    status: 'paused',
    reason: '预算用尽',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.payout.status, 'paused');
  assert.equal(payload.task.id, 11);
  db.assertDone();
});

test('admin task payouts endpoint can auto-pause a depleted budget task through sync_budget_guard', async () => {
  const db = new MockDB([
    { queryIncludes: 'FROM tasks t', first: { id: 21, title: 'Budget Task', budget: 5, unit_price: 1, completion_count: 5 } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await adminTaskPayoutsPost(buildAdminPostContext('/api/admin/task-payouts', {
    task_id: 21,
    action: 'sync_budget_guard',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.synced, true);
  assert.equal(payload.payout.status, 'paused');
  assert.equal(payload.payout.reviewed_by, 'budget-guard');
  assert.match(payload.message, /预算守卫/);
  db.assertDone();
});

test('admin task payouts endpoint skips redundant sync when depleted task is already budget-guard paused', async () => {
  const db = new MockDB([
    { queryIncludes: 'FROM tasks t', first: { id: 23, title: 'Already Guarded', budget: 4, unit_price: 1, completion_count: 4 } },
    {
      queryIncludes: 'FROM cache_store',
      first: { value: JSON.stringify({ status: 'paused', reviewed_at: '2026-05-04T10:00:00.000Z', reviewed_by: 'budget-guard', reason: '预算守卫已触发自动停发' }) },
    },
  ]);

  const response = await adminTaskPayoutsPost(buildAdminPostContext('/api/admin/task-payouts', {
    task_id: 23,
    action: 'sync_budget_guard',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.synced, false);
  assert.equal(payload.action, 'skipped_already_budget_guard_paused');
  assert.equal(payload.payout.status, 'paused');
  assert.equal(payload.payout.reviewed_by, 'budget-guard');
  db.assertDone();
});

test('admin task payouts endpoint can auto-resume a healthy task that was paused by budget guard', async () => {
  const db = new MockDB([
    { queryIncludes: 'FROM tasks t', first: { id: 24, title: 'Recovered Task', budget: 20, unit_price: 1, completion_count: 5 } },
    {
      queryIncludes: 'FROM cache_store',
      first: { value: JSON.stringify({ status: 'paused', reviewed_at: '2026-05-04T10:00:00.000Z', reviewed_by: 'budget-guard', reason: '预算守卫已触发自动停发' }) },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await adminTaskPayoutsPost(buildAdminPostContext('/api/admin/task-payouts', {
    task_id: 24,
    action: 'sync_budget_guard',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.synced, true);
  assert.equal(payload.action, 'synced_budget_guard_resume');
  assert.equal(payload.payout.status, 'live');
  assert.equal(payload.payout.reviewed_by, 'budget-guard');
  assert.match(payload.message, /自动恢复/);
  db.assertDone();
});

test('admin task payouts endpoint can bulk update payout status and report missing ids', async () => {
  const db = new MockDB([
    // Task 11 found
    {
      queryIncludes: 'FROM tasks t',
      first: { id: 11, title: 'Task A', budget: 10, unit_price: 1, completion_count: 3 },
    },
    // record payout for 11
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    // Task 12 found
    {
      queryIncludes: 'FROM tasks t',
      first: { id: 12, title: 'Task B', budget: 10, unit_price: 1, completion_count: 3 },
    },
    // record payout for 12
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    // Task 999 missing
    {
      queryIncludes: 'FROM tasks t',
      first: null,
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await adminTaskPayoutsPost(buildAdminPostContext('/api/admin/task-payouts', {
    task_ids: [11, 12, 999],
    status: 'paused',
    reason: '运营批量停发',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.bulk, true);
  assert.equal(payload.status, 'paused');
  assert.equal(payload.summary.requested, 3);
  assert.equal(payload.summary.processed, 2);
  assert.equal(payload.summary.updated, 2);
  assert.equal(payload.summary.skipped, 0);
  assert.equal(payload.summary.missing, 1);
  assert.equal(payload.updated_tasks.length, 2);
  assert.equal(payload.missing_task_ids[0], '999');
  assert.equal(payload.reason_groups.length, 2);
  assert.equal(payload.reason_groups[0].code, 'payout_updated_paused');
  assert.equal(payload.reason_groups[0].count, 2);
  assert.equal(payload.reason_groups[1].code, 'missing_task');
  assert.equal(payload.reason_groups[1].count, 1);
  db.assertDone();
});

test('admin task payouts endpoint groups skipped depleted live restores in bulk mode', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'FROM tasks t',
      first: { id: 31, title: 'Healthy Restore', budget: 10, unit_price: 1, completion_count: 3 },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    {
      queryIncludes: 'FROM tasks t',
      first: { id: 32, title: 'Depleted Restore', budget: 3, unit_price: 1, completion_count: 3 },
    },
    {
      queryIncludes: 'FROM tasks t',
      first: null,
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await adminTaskPayoutsPost(buildAdminPostContext('/api/admin/task-payouts', {
    task_ids: [31, 32, 999],
    status: 'live',
    reason: '运营尝试批量恢复',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.bulk, true);
  assert.equal(payload.status, 'live');
  assert.equal(payload.summary.requested, 3);
  assert.equal(payload.summary.processed, 2);
  assert.equal(payload.summary.updated, 1);
  assert.equal(payload.summary.skipped, 1);
  assert.equal(payload.summary.missing, 1);
  assert.equal(payload.updated_tasks.length, 1);
  assert.equal(payload.updated_tasks[0].id, 31);
  assert.equal(payload.reason_groups.length, 3);
  assert.equal(payload.reason_groups[0].code, 'payout_updated_live');
  assert.equal(payload.reason_groups[0].count, 1);
  assert.equal(payload.reason_groups[1].code, 'skipped_budget_depleted_restore');
  assert.equal(payload.reason_groups[1].count, 1);
  assert.equal(payload.reason_groups[2].code, 'missing_task');
  assert.equal(payload.reason_groups[2].count, 1);
  db.assertDone();
});

test('admin task payouts endpoint can bulk sync budget guard for multiple tasks', async () => {
  const db = new MockDB([
    // Task 21 healthy => skipped_budget_not_depleted
    {
      queryIncludes: 'FROM tasks t',
      first: { id: 21, title: 'Healthy 21', budget: 20, unit_price: 1, completion_count: 5 },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    // Task 22 depleted => will pause
    {
      queryIncludes: 'FROM tasks t',
      first: { id: 22, title: 'Depleted 22', budget: 5, unit_price: 1, completion_count: 5 },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    // Task 999 missing
    {
      queryIncludes: 'FROM tasks t',
      first: null,
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await adminTaskPayoutsPost(buildAdminPostContext('/api/admin/task-payouts', {
    task_ids: [21, 22, 999],
    action: 'sync_budget_guard',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.bulk, true);
  assert.equal(payload.action, 'sync_budget_guard');
  assert.equal(payload.summary.requested, 3);
  assert.equal(payload.summary.processed, 2);
  assert.equal(payload.summary.updated, 1);
  assert.equal(payload.summary.skipped, 1);
  assert.equal(payload.summary.missing, 1);
  assert.equal(payload.updated_tasks.length, 1);
  assert.equal(payload.updated_tasks[0].id, 22);
  assert.equal(payload.missing_task_ids[0], '999');
  assert.equal(payload.reason_groups.length, 3);
  assert.equal(payload.reason_groups[0].code, 'skipped_budget_not_depleted');
  assert.equal(payload.reason_groups[0].count, 1);
  assert.equal(payload.reason_groups[1].code, 'synced_budget_guard_pause');
  assert.equal(payload.reason_groups[1].count, 1);
  assert.equal(payload.reason_groups[2].code, 'missing_task');
  assert.equal(payload.reason_groups[2].count, 1);
  db.assertDone();
});

test('admin operator history endpoint returns persisted shared batch action history', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            id: 'payout:2026-05-05T11:00:00.000Z',
            kind: 'payout',
            title: '批量发放控制结果',
            status_label: 'paused',
            requested_at: '2026-05-05T11:00:00.000Z',
            actor: 'admin-token',
            message: '批量发放控制完成：已更新 1 个任务',
            summary: {
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [
              { id: 3, title: 'Task C' },
            ],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'payout_updated_paused',
                label: '已更新为 paused',
                kind: 'success',
                count: 1,
                tasks: [
                  { id: 3, title: 'Task C' },
                ],
              },
            ],
          },
          {
            id: 'approval:2026-05-05T10:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T10:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 2 个任务',
            summary: {
              requested: 2,
              processed: 2,
              updated: 2,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [
              { id: 1, title: 'Task A' },
              { id: 2, title: 'Task B' },
            ],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 2,
                tasks: [
                  { id: 1, title: 'Task A' },
                  { id: 2, title: 'Task B' },
                ],
              },
            ],
          },
        ]),
      },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            id: 'payout:2026-05-05T11:00:00.000Z',
            kind: 'payout',
            title: '批量发放控制结果',
            status_label: 'paused',
            requested_at: '2026-05-05T11:00:00.000Z',
            actor: 'admin-token',
            message: '批量发放控制完成：已更新 1 个任务',
            summary: {
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [
              { id: 3, title: 'Task C' },
            ],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'payout_updated_paused',
                label: '已更新为 paused',
                kind: 'success',
                count: 1,
                tasks: [
                  { id: 3, title: 'Task C' },
                ],
              },
            ],
          },
          {
            id: 'approval:2026-05-05T10:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T10:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 2 个任务',
            summary: {
              requested: 2,
              processed: 2,
              updated: 2,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [
              { id: 1, title: 'Task A' },
              { id: 2, title: 'Task B' },
            ],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 2,
                tasks: [
                  { id: 1, title: 'Task A' },
                  { id: 2, title: 'Task B' },
                ],
              },
            ],
          },
        ]),
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
  ]);

  const response = await adminOperatorHistoryGet(buildAdminGetContext('/api/admin/operator-history', {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.summary.total_entries, 2);
  assert.equal(payload.summary.by_kind.approval, 1);
  assert.equal(payload.summary.by_kind.payout, 1);
  assert.equal(payload.summary.by_kind.budget_guard, 0);
  assert.equal(payload.summary.by_kind.budget_alert_guard, 0);
  assert.equal(payload.summary.health.durable_supported, false);
  assert.equal(payload.summary.health.cache_entries, 2);
  assert.equal(payload.summary.health.cache_only_entries, 2);
  assert.equal(payload.summary.health.migration_state, 'durable_unavailable');
  assert.equal(payload.summary.repair_runs.latest, null);
  assert.equal(payload.summary.repair_runs.history.length, 0);
  assert.equal(payload.summary.repair_runs.storage.durable_supported, false);
  assert.equal(payload.summary.repair_runs.storage.durable_entries, 0);
  assert.equal(payload.summary.repair_runs.storage.cache_entries, 0);
  assert.equal(payload.summary.repair_runs.storage.mode, 'durable_unavailable');
  assert.equal(payload.summary.repair_runs.observability.total_entries, 0);
  assert.equal(payload.summary.repair_runs.observability.success_entries, 0);
  assert.equal(payload.summary.repair_runs.observability.error_entries, 0);
  assert.equal(payload.summary.repair_runs.observability.latest_success_at, null);
  assert.equal(payload.summary.repair_runs.observability.latest_error_at, null);
  assert.equal(payload.summary.repair_runs.observability.latest_error_message, null);
  assert.equal(payload.summary.repair_runs.observability.recent_failures.length, 0);
  assert.equal(payload.summary.job_runs.durable_supported, false);
  assert.equal(payload.summary.job_runs.total_entries, 0);
  assert.equal(payload.summary.job_runs.job_keys.length, 0);
  assert.equal(payload.summary.job_runs.latest, null);
  assert.equal(payload.summary.job_runs.recent.length, 0);
  assert.equal(payload.summary.job_runs.by_job_key.length, 0);
  assert.equal(payload.summary.job_runs.observability.success_entries, 0);
  assert.equal(payload.summary.job_runs.observability.error_entries, 0);
  assert.equal(payload.summary.job_runs.observability.attention_job_count, 0);
  assert.equal(payload.summary.job_runs.observability.healthy_job_count, 0);
  assert.equal(payload.summary.job_runs.observability.attention_job_keys.length, 0);
  assert.equal(payload.summary.job_runs.observability.latest_success_at, null);
  assert.equal(payload.summary.job_runs.observability.latest_error_at, null);
  assert.equal(payload.summary.job_runs.observability.latest_error_message, null);
  assert.equal(payload.summary.job_runs.observability.recent_failures.length, 0);
  assert.equal(payload.history.length, 2);
  assert.equal(payload.history[0].kind, 'payout');
  assert.equal(payload.history[0].summary.updated, 1);
  assert.equal(payload.history[0].reason_groups[0].code, 'payout_updated_paused');
  assert.equal(payload.history[1].kind, 'approval');
  assert.equal(payload.history[1].summary.updated, 2);
  assert.equal(payload.history[1].reason_groups[0].code, 'approval_updated_approved');
  db.assertDone();
});

test('recordAdminOperatorHistory mirrors durable audit writes into cache history', async () => {
  const db = new DurableMockDB([
    { queryIncludes: 'INSERT OR REPLACE INTO admin_operator_audit_log', run: { meta: { changes: 1 } } },
    {
      queryIncludes: 'FROM admin_operator_audit_log',
      all: {
        results: [
          {
            id: 'approval:2026-05-05T12:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T12:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary_json: JSON.stringify({
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            }),
            updated_tasks_json: JSON.stringify([{ id: 5, title: 'Task Durable' }]),
            missing_task_ids_json: JSON.stringify([]),
            reason_groups_json: JSON.stringify([
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 5, title: 'Task Durable' }],
              },
            ]),
          },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    {
      queryIncludes: 'FROM admin_operator_audit_log',
      all: {
        results: [
          {
            id: 'approval:2026-05-05T12:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T12:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary_json: JSON.stringify({
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            }),
            updated_tasks_json: JSON.stringify([{ id: 5, title: 'Task Durable' }]),
            missing_task_ids_json: JSON.stringify([]),
            reason_groups_json: JSON.stringify([
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 5, title: 'Task Durable' }],
              },
            ]),
          },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
  ]);

  const entry = await recordAdminOperatorHistory(db as any, {
    kind: 'approval',
    title: '批量审核结果',
    status_label: 'approved',
    actor: 'admin-token',
    message: '批量审核完成：已更新 1 个任务',
    summary: {
      requested: 1,
      processed: 1,
      updated: 1,
      skipped: 0,
      missing: 0,
    },
    updated_tasks: [{ id: 5, title: 'Task Durable' }],
    missing_task_ids: [],
    reason_groups: [
      {
        code: 'approval_updated_approved',
        label: '已更新为 approved',
        kind: 'success',
        count: 1,
        tasks: [{ id: 5, title: 'Task Durable' }],
      },
    ],
    requested_at: '2026-05-05T12:00:00.000Z',
  });

  const history = await getAdminOperatorHistory(db as any);
  assert.equal(entry.id, 'approval:2026-05-05T12:00:00.000Z');
  assert.equal(history.length, 1);
  assert.equal(history[0].id, entry.id);
  assert.equal(history[0].reason_groups[0].code, 'approval_updated_approved');
  db.assertDone();
});

test('admin operator history endpoint prefers durable audit rows and merges cache compatibility history', async () => {
  const db = new DurableMockDB([
    {
      queryIncludes: 'FROM admin_operator_audit_log',
      all: {
        results: [
          {
            id: 'payout:2026-05-05T12:30:00.000Z',
            kind: 'payout',
            title: '批量发放控制结果',
            status_label: 'paused',
            requested_at: '2026-05-05T12:30:00.000Z',
            actor: 'admin-token',
            message: '批量发放控制完成：已更新 1 个任务',
            summary_json: JSON.stringify({
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            }),
            updated_tasks_json: JSON.stringify([{ id: 9, title: 'Task Durable Payout' }]),
            missing_task_ids_json: JSON.stringify([]),
            reason_groups_json: JSON.stringify([
              {
                code: 'payout_updated_paused',
                label: '已更新为 paused',
                kind: 'success',
                count: 1,
                tasks: [{ id: 9, title: 'Task Durable Payout' }],
              },
            ]),
          },
        ],
      },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            id: 'approval:2026-05-05T11:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T11:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary: {
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [{ id: 8, title: 'Task Cache Approval' }],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 8, title: 'Task Cache Approval' }],
              },
            ],
          },
        ]),
      },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO admin_operator_audit_log', run: { meta: { changes: 1 } } },
    {
      queryIncludes: 'FROM admin_operator_audit_log',
      all: {
        results: [
          {
            id: 'payout:2026-05-05T12:30:00.000Z',
            kind: 'payout',
            title: '批量发放控制结果',
            status_label: 'paused',
            requested_at: '2026-05-05T12:30:00.000Z',
            actor: 'admin-token',
            message: '批量发放控制完成：已更新 1 个任务',
            summary_json: JSON.stringify({
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            }),
            updated_tasks_json: JSON.stringify([{ id: 9, title: 'Task Durable Payout' }]),
            missing_task_ids_json: JSON.stringify([]),
            reason_groups_json: JSON.stringify([
              {
                code: 'payout_updated_paused',
                label: '已更新为 paused',
                kind: 'success',
                count: 1,
                tasks: [{ id: 9, title: 'Task Durable Payout' }],
              },
            ]),
          },
          {
            id: 'approval:2026-05-05T11:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T11:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary_json: JSON.stringify({
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            }),
            updated_tasks_json: JSON.stringify([{ id: 8, title: 'Task Cache Approval' }]),
            missing_task_ids_json: JSON.stringify([]),
            reason_groups_json: JSON.stringify([
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 8, title: 'Task Cache Approval' }],
              },
            ]),
          },
        ],
      },
    },
    {
      queryIncludes: 'COUNT(*) as total_entries',
      first: { total_entries: 2 },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            id: 'approval:2026-05-05T11:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T11:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary: {
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [{ id: 8, title: 'Task Cache Approval' }],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 8, title: 'Task Cache Approval' }],
              },
            ],
          },
        ]),
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    {
      queryIncludes: `SELECT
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
      FROM admin_job_runs
      WHERE job_key = ?
      ORDER BY executed_at DESC, run_id DESC
      LIMIT ?`,
      all: {
        results: [
          {
            run_id: 'operator-history-repair:cron:2026-05-05T12:30:00.000Z',
            job_key: 'operator_history_repair',
            executed_at: '2026-05-05T12:30:00.000Z',
            trigger_source: 'cron',
            status: 'success',
            error_message: null,
            durable_supported: 1,
            attempted: 1,
            repaired: 1,
            skipped: 0,
            failed: 0,
            latest_repaired_requested_at: '2026-05-05T11:00:00.000Z',
            payload_json: JSON.stringify({
              run_id: 'operator-history-repair:cron:2026-05-05T12:30:00.000Z',
              job_key: 'operator_history_repair',
              executed_at: '2026-05-05T12:30:00.000Z',
              trigger: 'cron',
              status: 'success',
              durable_supported: true,
              attempted: 1,
              repaired: 1,
              skipped: 0,
              failed: 0,
              latest_repaired_requested_at: '2026-05-05T11:00:00.000Z',
            }),
          },
          {
            run_id: 'operator-history-repair:admin:2026-05-05T11:30:00.000Z',
            job_key: 'operator_history_repair',
            executed_at: '2026-05-05T11:30:00.000Z',
            trigger_source: 'admin',
            status: 'success',
            error_message: null,
            durable_supported: 1,
            attempted: 1,
            repaired: 0,
            skipped: 1,
            failed: 0,
            latest_repaired_requested_at: null,
            payload_json: JSON.stringify({
              run_id: 'operator-history-repair:admin:2026-05-05T11:30:00.000Z',
              job_key: 'operator_history_repair',
              executed_at: '2026-05-05T11:30:00.000Z',
              trigger: 'admin',
              status: 'success',
              durable_supported: true,
              attempted: 1,
              repaired: 0,
              skipped: 1,
              failed: 0,
              latest_repaired_requested_at: null,
            }),
          },
          {
            run_id: 'operator-history-repair:cron:2026-05-05T10:30:00.000Z',
            job_key: 'operator_history_repair',
            executed_at: '2026-05-05T10:30:00.000Z',
            trigger_source: 'cron',
            status: 'error',
            error_message: 'cron repair failed',
            durable_supported: 1,
            attempted: 0,
            repaired: 0,
            skipped: 0,
            failed: 0,
            latest_repaired_requested_at: null,
            payload_json: JSON.stringify({
              run_id: 'operator-history-repair:cron:2026-05-05T10:30:00.000Z',
              job_key: 'operator_history_repair',
              executed_at: '2026-05-05T10:30:00.000Z',
              trigger: 'cron',
              status: 'error',
              error_message: 'cron repair failed',
              durable_supported: true,
              attempted: 0,
              repaired: 0,
              skipped: 0,
              failed: 0,
              latest_repaired_requested_at: null,
            }),
          },
        ],
      },
    },
    {
      queryIncludes: `SELECT COUNT(*) as total_entries
      FROM admin_job_runs
      WHERE job_key = ?`,
      first: { total_entries: 3 },
    },
    {
      queryIncludes: `SELECT
        COUNT(*) as total_entries,
        SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success_entries,
        SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) as error_entries,
        MAX(CASE WHEN status = 'success' THEN executed_at ELSE NULL END) as latest_success_at,
        MAX(CASE WHEN status = 'error' THEN executed_at ELSE NULL END) as latest_error_at
      FROM admin_job_runs
      WHERE job_key = ?`,
      first: {
        total_entries: 3,
        success_entries: 2,
        error_entries: 1,
        latest_success_at: '2026-05-05T12:30:00.000Z',
        latest_error_at: '2026-05-05T10:30:00.000Z',
      },
    },
    {
      queryIncludes: "AND status = 'error'",
      all: {
        results: [
          {
            run_id: 'operator-history-repair:cron:2026-05-05T10:30:00.000Z',
            job_key: 'operator_history_repair',
            executed_at: '2026-05-05T10:30:00.000Z',
            trigger_source: 'cron',
            status: 'error',
            error_message: 'cron repair failed',
            durable_supported: 1,
            attempted: 0,
            repaired: 0,
            skipped: 0,
            failed: 0,
            latest_repaired_requested_at: null,
            payload_json: JSON.stringify({
              run_id: 'operator-history-repair:cron:2026-05-05T10:30:00.000Z',
              executed_at: '2026-05-05T10:30:00.000Z',
              trigger: 'cron',
              status: 'error',
              error_message: 'cron repair failed',
              durable_supported: true,
              attempted: 0,
              repaired: 0,
              skipped: 0,
              failed: 0,
              latest_repaired_requested_at: null,
            }),
          },
        ],
      },
    },
    {
      queryIncludes: `SELECT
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
      FROM admin_job_runs
      ORDER BY executed_at DESC, run_id DESC
      LIMIT ?`,
      all: {
        results: [
          {
            run_id: 'operator-history-repair:cron:2026-05-05T12:30:00.000Z',
            job_key: 'operator_history_repair',
            executed_at: '2026-05-05T12:30:00.000Z',
            trigger_source: 'cron',
            status: 'success',
            error_message: null,
            durable_supported: 1,
            attempted: 1,
            repaired: 1,
            skipped: 0,
            failed: 0,
            latest_repaired_requested_at: '2026-05-05T11:00:00.000Z',
            payload_json: JSON.stringify({
              run_id: 'operator-history-repair:cron:2026-05-05T12:30:00.000Z',
              job_key: 'operator_history_repair',
              executed_at: '2026-05-05T12:30:00.000Z',
              trigger: 'cron',
              status: 'success',
              durable_supported: true,
              attempted: 1,
              repaired: 1,
              skipped: 0,
              failed: 0,
              latest_repaired_requested_at: '2026-05-05T11:00:00.000Z',
            }),
          },
          {
            run_id: 'operator-history-repair:admin:2026-05-05T11:30:00.000Z',
            job_key: 'operator_history_repair',
            executed_at: '2026-05-05T11:30:00.000Z',
            trigger_source: 'admin',
            status: 'success',
            error_message: null,
            durable_supported: 1,
            attempted: 1,
            repaired: 0,
            skipped: 1,
            failed: 0,
            latest_repaired_requested_at: null,
            payload_json: JSON.stringify({
              run_id: 'operator-history-repair:admin:2026-05-05T11:30:00.000Z',
              job_key: 'operator_history_repair',
              executed_at: '2026-05-05T11:30:00.000Z',
              trigger: 'admin',
              status: 'success',
              durable_supported: true,
              attempted: 1,
              repaired: 0,
              skipped: 1,
              failed: 0,
              latest_repaired_requested_at: null,
            }),
          },
          {
            run_id: 'operator-history-repair:cron:2026-05-05T10:30:00.000Z',
            job_key: 'operator_history_repair',
            executed_at: '2026-05-05T10:30:00.000Z',
            trigger_source: 'cron',
            status: 'error',
            error_message: 'cron repair failed',
            durable_supported: 1,
            attempted: 0,
            repaired: 0,
            skipped: 0,
            failed: 0,
            latest_repaired_requested_at: null,
            payload_json: JSON.stringify({
              run_id: 'operator-history-repair:cron:2026-05-05T10:30:00.000Z',
              job_key: 'operator_history_repair',
              executed_at: '2026-05-05T10:30:00.000Z',
              trigger: 'cron',
              status: 'error',
              error_message: 'cron repair failed',
              durable_supported: true,
              attempted: 0,
              repaired: 0,
              skipped: 0,
              failed: 0,
              latest_repaired_requested_at: null,
            }),
          },
          {
            run_id: 'scheduler-probe:cron:2026-05-05T10:45:00.000Z',
            job_key: 'scheduler_probe',
            executed_at: '2026-05-05T10:45:00.000Z',
            trigger_source: 'cron',
            status: 'error',
            error_message: 'scheduler probe failed',
            durable_supported: 1,
            attempted: 0,
            repaired: 0,
            skipped: 0,
            failed: 1,
            latest_repaired_requested_at: null,
            payload_json: JSON.stringify({
              run_id: 'scheduler-probe:cron:2026-05-05T10:45:00.000Z',
              job_key: 'scheduler_probe',
              executed_at: '2026-05-05T10:45:00.000Z',
              trigger: 'cron',
              status: 'error',
              error_message: 'scheduler probe failed',
              durable_supported: true,
              attempted: 0,
              repaired: 0,
              skipped: 0,
              failed: 1,
              latest_repaired_requested_at: null,
            }),
          },
          {
            run_id: 'scheduler-probe:cron:2026-05-05T10:40:00.000Z',
            job_key: 'scheduler_probe',
            executed_at: '2026-05-05T10:40:00.000Z',
            trigger_source: 'cron',
            status: 'error',
            error_message: 'scheduler probe failed again',
            durable_supported: 1,
            attempted: 0,
            repaired: 0,
            skipped: 0,
            failed: 1,
            latest_repaired_requested_at: null,
            payload_json: JSON.stringify({
              run_id: 'scheduler-probe:cron:2026-05-05T10:40:00.000Z',
              job_key: 'scheduler_probe',
              executed_at: '2026-05-05T10:40:00.000Z',
              trigger: 'cron',
              status: 'error',
              error_message: 'scheduler probe failed again',
              durable_supported: true,
              attempted: 0,
              repaired: 0,
              skipped: 0,
              failed: 1,
              latest_repaired_requested_at: null,
            }),
          },
        ],
      },
    },
    {
      queryIncludes: `SELECT COUNT(*) as total_entries
      FROM admin_job_runs`,
      first: { total_entries: 5 },
    },
    {
      queryIncludes: `SELECT
        COUNT(*) as total_entries,
        SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success_entries,
        SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) as error_entries,
        MAX(CASE WHEN status = 'success' THEN executed_at ELSE NULL END) as latest_success_at,
        MAX(CASE WHEN status = 'error' THEN executed_at ELSE NULL END) as latest_error_at
      FROM admin_job_runs`,
      first: {
        total_entries: 5,
        success_entries: 2,
        error_entries: 3,
        latest_success_at: '2026-05-05T12:30:00.000Z',
        latest_error_at: '2026-05-05T10:45:00.000Z',
      },
    },
    {
      queryIncludes: 'WHERE status = \'error\'',
      all: {
        results: [
          {
            run_id: 'scheduler-probe:cron:2026-05-05T10:45:00.000Z',
            job_key: 'scheduler_probe',
            executed_at: '2026-05-05T10:45:00.000Z',
            trigger_source: 'cron',
            status: 'error',
            error_message: 'scheduler probe failed',
            durable_supported: 1,
            attempted: 0,
            repaired: 0,
            skipped: 0,
            failed: 1,
            latest_repaired_requested_at: null,
            payload_json: JSON.stringify({
              run_id: 'scheduler-probe:cron:2026-05-05T10:45:00.000Z',
              job_key: 'scheduler_probe',
              executed_at: '2026-05-05T10:45:00.000Z',
              trigger: 'cron',
              status: 'error',
              error_message: 'scheduler probe failed',
              durable_supported: true,
              attempted: 0,
              repaired: 0,
              skipped: 0,
              failed: 1,
              latest_repaired_requested_at: null,
            }),
          },
          {
            run_id: 'operator-history-repair:cron:2026-05-05T10:30:00.000Z',
            job_key: 'operator_history_repair',
            executed_at: '2026-05-05T10:30:00.000Z',
            trigger_source: 'cron',
            status: 'error',
            error_message: 'cron repair failed',
            durable_supported: 1,
            attempted: 0,
            repaired: 0,
            skipped: 0,
            failed: 0,
            latest_repaired_requested_at: null,
            payload_json: JSON.stringify({
              run_id: 'operator-history-repair:cron:2026-05-05T10:30:00.000Z',
              job_key: 'operator_history_repair',
              executed_at: '2026-05-05T10:30:00.000Z',
              trigger: 'cron',
              status: 'error',
              error_message: 'cron repair failed',
              durable_supported: true,
              attempted: 0,
              repaired: 0,
              skipped: 0,
              failed: 0,
              latest_repaired_requested_at: null,
            }),
          },
          {
            run_id: 'scheduler-probe:cron:2026-05-05T10:40:00.000Z',
            job_key: 'scheduler_probe',
            executed_at: '2026-05-05T10:40:00.000Z',
            trigger_source: 'cron',
            status: 'error',
            error_message: 'scheduler probe failed again',
            durable_supported: 1,
            attempted: 0,
            repaired: 0,
            skipped: 0,
            failed: 1,
            latest_repaired_requested_at: null,
            payload_json: JSON.stringify({
              run_id: 'scheduler-probe:cron:2026-05-05T10:40:00.000Z',
              job_key: 'scheduler_probe',
              executed_at: '2026-05-05T10:40:00.000Z',
              trigger: 'cron',
              status: 'error',
              error_message: 'scheduler probe failed again',
              durable_supported: true,
              attempted: 0,
              repaired: 0,
              skipped: 0,
              failed: 1,
              latest_repaired_requested_at: null,
            }),
          },
        ],
      },
    },
    {
      queryIncludes: 'GROUP BY job_key',
      all: {
        results: [
          {
            job_key: 'operator_history_repair',
            total_entries: 3,
            success_entries: 2,
            error_entries: 1,
            latest_executed_at: '2026-05-05T12:30:00.000Z',
            latest_success_at: '2026-05-05T12:30:00.000Z',
            latest_error_at: '2026-05-05T10:30:00.000Z',
            latest_error_message: 'cron repair failed',
          },
          {
            job_key: 'scheduler_probe',
            total_entries: 2,
            success_entries: 0,
            error_entries: 2,
            latest_executed_at: '2026-05-05T10:45:00.000Z',
            latest_success_at: null,
            latest_error_at: '2026-05-05T10:45:00.000Z',
            latest_error_message: 'scheduler probe failed',
          },
        ],
      },
    },
  ]);

  const response = await adminOperatorHistoryGet(buildAdminGetContext('/api/admin/operator-history', {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.summary.total_entries, 2);
  assert.equal(payload.summary.by_kind.payout, 1);
  assert.equal(payload.summary.by_kind.approval, 1);
  assert.equal(payload.summary.health.durable_supported, true);
  assert.equal(payload.summary.health.durable_entries, 2);
  assert.equal(payload.summary.health.cache_entries, 1);
  assert.equal(payload.summary.health.cache_only_entries, 0);
  assert.equal(payload.summary.health.migration_state, 'mirrored');
  assert.equal(payload.summary.repair_runs.latest?.run_id, 'operator-history-repair:cron:2026-05-05T12:30:00.000Z');
  assert.equal(payload.summary.repair_runs.latest?.status, 'success');
  assert.equal(payload.summary.repair_runs.history.length, 3);
  assert.equal(payload.summary.repair_runs.storage.durable_supported, true);
  assert.equal(payload.summary.repair_runs.storage.durable_entries, 3);
  assert.equal(payload.summary.repair_runs.storage.cache_entries, 0);
  assert.equal(payload.summary.repair_runs.storage.mode, 'mirrored');
  assert.equal(payload.summary.repair_runs.observability.total_entries, 3);
  assert.equal(payload.summary.repair_runs.observability.success_entries, 2);
  assert.equal(payload.summary.repair_runs.observability.error_entries, 1);
  assert.equal(payload.summary.repair_runs.observability.latest_success_at, '2026-05-05T12:30:00.000Z');
  assert.equal(payload.summary.repair_runs.observability.latest_error_at, '2026-05-05T10:30:00.000Z');
  assert.equal(payload.summary.repair_runs.observability.latest_error_message, 'cron repair failed');
  assert.equal(payload.summary.repair_runs.observability.recent_failures.length, 1);
  assert.equal(payload.summary.repair_runs.observability.recent_failures[0].status, 'error');
  assert.equal(payload.summary.job_runs.durable_supported, true);
  assert.equal(payload.summary.job_runs.total_entries, 5);
  assert.equal(payload.summary.job_runs.job_keys.length, 2);
  assert.equal(payload.summary.job_runs.job_keys[0], 'operator_history_repair');
  assert.equal(payload.summary.job_runs.job_keys[1], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.latest?.job_key, 'operator_history_repair');
  assert.equal(payload.summary.job_runs.latest?.status, 'success');
  assert.equal(payload.summary.job_runs.recent.length, 5);
  assert.equal(payload.summary.job_runs.by_job_key.length, 2);
  assert.equal(payload.summary.job_runs.by_job_key[0].job_key, 'operator_history_repair');
  assert.equal(payload.summary.job_runs.by_job_key[0].total_entries, 3);
  assert.equal(payload.summary.job_runs.by_job_key[0].success_entries, 2);
  assert.equal(payload.summary.job_runs.by_job_key[0].error_entries, 1);
  assert.equal(payload.summary.job_runs.by_job_key[0].recent_window_success_entries, 2);
  assert.equal(payload.summary.job_runs.by_job_key[0].previous_window_entries, 0);
  assert.equal(payload.summary.job_runs.by_job_key[0].previous_window_error_entries, 0);
  assert.equal(payload.summary.job_runs.by_job_key[0].error_trend, 'insufficient');
  assert.equal(payload.summary.job_runs.by_job_key[0].latest_success_at, '2026-05-05T12:30:00.000Z');
  assert.equal(payload.summary.job_runs.by_job_key[0].latest_recovery_at, '2026-05-05T12:30:00.000Z');
  assert.equal(payload.summary.job_runs.by_job_key[0].latest_recovery_duration_minutes, 120);
  assert.equal(payload.summary.job_runs.by_job_key[0].latest_status, 'success');
  assert.equal(payload.summary.job_runs.by_job_key[0].latest_trigger, 'cron');
  assert.equal(payload.summary.job_runs.by_job_key[0].latest_error_at, '2026-05-05T10:30:00.000Z');
  assert.equal(payload.summary.job_runs.by_job_key[0].latest_error_message, 'cron repair failed');
  assert.equal(payload.summary.job_runs.by_job_key[0].consecutive_error_count, 0);
  assert.equal(payload.summary.job_runs.by_job_key[0].needs_attention, false);
  assert.equal(payload.summary.job_runs.by_job_key[0].backlog_state, 'recovered');
  assert.equal(payload.summary.job_runs.by_job_key[0].retry_pressure_level, 'elevated');
  assert.equal(payload.summary.job_runs.by_job_key[1].job_key, 'scheduler_probe');
  assert.equal(payload.summary.job_runs.by_job_key[1].total_entries, 2);
  assert.equal(payload.summary.job_runs.by_job_key[1].success_entries, 0);
  assert.equal(payload.summary.job_runs.by_job_key[1].error_entries, 2);
  assert.equal(payload.summary.job_runs.by_job_key[1].recent_window_entries, 2);
  assert.equal(payload.summary.job_runs.by_job_key[1].recent_window_error_entries, 2);
  assert.equal(payload.summary.job_runs.by_job_key[1].recent_window_success_entries, 0);
  assert.equal(payload.summary.job_runs.by_job_key[1].previous_window_entries, 0);
  assert.equal(payload.summary.job_runs.by_job_key[1].previous_window_error_entries, 0);
  assert.equal(payload.summary.job_runs.by_job_key[1].error_trend, 'insufficient');
  assert.equal(payload.summary.job_runs.by_job_key[1].latest_success_at, null);
  assert.equal(payload.summary.job_runs.by_job_key[1].latest_recovery_at, null);
  assert.equal(payload.summary.job_runs.by_job_key[1].latest_recovery_duration_minutes, null);
  assert.equal(payload.summary.job_runs.by_job_key[1].latest_status, 'error');
  assert.equal(payload.summary.job_runs.by_job_key[1].latest_trigger, 'cron');
  assert.equal(payload.summary.job_runs.by_job_key[1].latest_error_at, '2026-05-05T10:45:00.000Z');
  assert.equal(payload.summary.job_runs.by_job_key[1].latest_error_message, 'scheduler probe failed');
  assert.equal(payload.summary.job_runs.by_job_key[1].consecutive_error_count, 2);
  assert.equal(payload.summary.job_runs.by_job_key[1].needs_attention, true);
  assert.equal(payload.summary.job_runs.by_job_key[1].backlog_state, 'active');
  assert.equal(payload.summary.job_runs.by_job_key[1].retry_pressure_level, 'high');
  assert.equal(payload.summary.job_runs.by_job_key[1].alert_level, 'critical');
  assert.equal(payload.summary.job_runs.by_job_key[0].recent_window_entries, 3);
  assert.equal(payload.summary.job_runs.by_job_key[0].recent_window_error_entries, 1);
  assert.equal(payload.summary.job_runs.by_job_key[0].alert_level, 'healthy');
  assert.equal(payload.summary.job_runs.observability.success_entries, 2);
  assert.equal(payload.summary.job_runs.observability.error_entries, 3);
  assert.equal(payload.summary.job_runs.observability.recent_window_total_entries, 5);
  assert.equal(payload.summary.job_runs.observability.recent_window_error_entries, 3);
  assert.equal(payload.summary.job_runs.observability.recent_window_error_rate, 60);
  assert.equal(payload.summary.job_runs.observability.improving_job_count, 0);
  assert.equal(payload.summary.job_runs.observability.worsening_job_count, 0);
  assert.equal(payload.summary.job_runs.observability.attention_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.healthy_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.warning_job_count, 0);
  assert.equal(payload.summary.job_runs.observability.critical_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.backlog_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.oldest_backlog_error_at, '2026-05-05T10:45:00.000Z');
  assert.equal(payload.summary.job_runs.observability.recovered_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.recovered_job_keys.length, 1);
  assert.equal(payload.summary.job_runs.observability.recovered_job_keys[0], 'operator_history_repair');
  assert.equal(payload.summary.job_runs.observability.slow_recovery_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.slow_recovery_job_keys[0], 'operator_history_repair');
  assert.equal(payload.summary.job_runs.observability.longest_recovery_job_key, 'operator_history_repair');
  assert.equal(payload.summary.job_runs.observability.longest_recovery_duration_minutes, 120);
  assert.equal(payload.summary.job_runs.observability.retry_hotspot_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.retry_hotspot_job_keys.length, 1);
  assert.equal(payload.summary.job_runs.observability.retry_hotspot_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.attention_job_keys.length, 1);
  assert.equal(payload.summary.job_runs.observability.attention_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.escalation_job_keys.length, 1);
  assert.equal(payload.summary.job_runs.observability.escalation_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.latest_success_at, '2026-05-05T12:30:00.000Z');
  assert.equal(payload.summary.job_runs.observability.latest_error_at, '2026-05-05T10:45:00.000Z');
  assert.equal(payload.summary.job_runs.observability.latest_error_message, 'scheduler probe failed');
  assert.equal(payload.summary.job_runs.observability.recent_failures.length, 3);
  assert.equal(payload.summary.job_runs.observability.recent_failures[0].job_key, 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.recent_failures[1].job_key, 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.recent_failures[2].job_key, 'operator_history_repair');
  assert.equal(payload.history[0].id, 'payout:2026-05-05T12:30:00.000Z');
  assert.equal(payload.history[1].id, 'approval:2026-05-05T11:00:00.000Z');
  db.assertDone();
});

test('cron-operator-history-repair records a failed run when repair execution throws', async () => {
  const db = new DurableMockDB([
    {
      queryIncludes: 'FROM admin_operator_audit_log',
      all: { results: [] },
    },
    {
      queryIncludes: 'FROM cache_store',
      error: new Error('cache read failed'),
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    {
      queryIncludes: 'FROM admin_job_runs',
      all: { results: [] },
    },
    {
      queryIncludes: 'COUNT(*) as total_entries',
      first: { total_entries: 0 },
    },
    {
      queryIncludes: "SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END)",
      first: {
        total_entries: 0,
        success_entries: 0,
        error_entries: 0,
        latest_success_at: null,
        latest_error_at: null,
      },
    },
    {
      queryIncludes: "AND status = 'error'",
      all: { results: [] },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO admin_job_runs', run: { meta: { changes: 1 } } },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await cronOperatorHistoryRepairGet({
    request: new Request('https://example.com/api/cron-operator-history-repair', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer secret-1',
      },
    }),
    env: {
      CRON_SECRET: 'secret-1',
      DB: db,
    },
  });

  assert.equal(response.status, 500);
  const payload = await response.json();
  assert.match(payload.error, /cache read failed/);
  db.assertDone();
});

test('getAdminOperatorHistory backfills cache-only history into durable audit storage when durable rows are empty', async () => {
  const db = new DurableMockDB([
    {
      queryIncludes: 'FROM admin_operator_audit_log',
      all: { results: [] },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            id: 'budget_guard:2026-05-05T09:00:00.000Z',
            kind: 'budget_guard',
            title: '批量预算守卫同步结果',
            status_label: 'sync_budget_guard',
            requested_at: '2026-05-05T09:00:00.000Z',
            actor: 'admin-token',
            message: '预算守卫批量同步完成：已写入 2 个任务',
            summary: {
              requested: 2,
              processed: 2,
              updated: 2,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [
              { id: 30, title: 'Task Backfill A' },
              { id: 31, title: 'Task Backfill B' },
            ],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'synced_budget_guard_pause',
                label: '已触发预算守卫停发',
                kind: 'success',
                count: 2,
                tasks: [
                  { id: 30, title: 'Task Backfill A' },
                  { id: 31, title: 'Task Backfill B' },
                ],
              },
            ],
          },
        ]),
      },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO admin_operator_audit_log', run: { meta: { changes: 1 } } },
  ]);

  const history = await getAdminOperatorHistory(db as any);

  assert.equal(history.length, 1);
  assert.equal(history[0].id, 'budget_guard:2026-05-05T09:00:00.000Z');
  assert.equal(history[0].kind, 'budget_guard');
  assert.equal(history[0].reason_groups[0].code, 'synced_budget_guard_pause');
  db.assertDone();
});

test('admin operator history endpoint can explicitly retry durable audit repair', async () => {
  const db = new DurableMockDB([
    {
      queryIncludes: 'FROM admin_operator_audit_log',
      all: {
        results: [
          {
            id: 'approval:2026-05-05T08:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T08:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary_json: JSON.stringify({
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            }),
            updated_tasks_json: JSON.stringify([{ id: 50, title: 'Task Existing Durable' }]),
            missing_task_ids_json: JSON.stringify([]),
            reason_groups_json: JSON.stringify([
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 50, title: 'Task Existing Durable' }],
              },
            ]),
          },
        ],
      },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            id: 'payout:2026-05-05T09:00:00.000Z',
            kind: 'payout',
            title: '批量发放控制结果',
            status_label: 'paused',
            requested_at: '2026-05-05T09:00:00.000Z',
            actor: 'admin-token',
            message: '批量发放控制完成：已更新 1 个任务',
            summary: {
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [{ id: 51, title: 'Task Needs Repair' }],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'payout_updated_paused',
                label: '已更新为 paused',
                kind: 'success',
                count: 1,
                tasks: [{ id: 51, title: 'Task Needs Repair' }],
              },
            ],
          },
          {
            id: 'approval:2026-05-05T08:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T08:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary: {
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [{ id: 50, title: 'Task Existing Durable' }],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 50, title: 'Task Existing Durable' }],
              },
            ],
          },
        ]),
      },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO admin_operator_audit_log', run: { meta: { changes: 1 } } },
    {
      queryIncludes: 'FROM admin_operator_audit_log',
      all: {
        results: [
          {
            id: 'approval:2026-05-05T08:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T08:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary_json: JSON.stringify({
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            }),
            updated_tasks_json: JSON.stringify([{ id: 50, title: 'Task Existing Durable' }]),
            missing_task_ids_json: JSON.stringify([]),
            reason_groups_json: JSON.stringify([
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 50, title: 'Task Existing Durable' }],
              },
            ]),
          },
          {
            id: 'payout:2026-05-05T09:00:00.000Z',
            kind: 'payout',
            title: '批量发放控制结果',
            status_label: 'paused',
            requested_at: '2026-05-05T09:00:00.000Z',
            actor: 'admin-token',
            message: '批量发放控制完成：已更新 1 个任务',
            summary_json: JSON.stringify({
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            }),
            updated_tasks_json: JSON.stringify([{ id: 51, title: 'Task Needs Repair' }]),
            missing_task_ids_json: JSON.stringify([]),
            reason_groups_json: JSON.stringify([
              {
                code: 'payout_updated_paused',
                label: '已更新为 paused',
                kind: 'success',
                count: 1,
                tasks: [{ id: 51, title: 'Task Needs Repair' }],
              },
            ]),
          },
        ],
      },
    },
    {
      queryIncludes: 'COUNT(*) as total_entries',
      first: { total_entries: 2 },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            id: 'payout:2026-05-05T09:00:00.000Z',
            kind: 'payout',
            title: '批量发放控制结果',
            status_label: 'paused',
            requested_at: '2026-05-05T09:00:00.000Z',
            actor: 'admin-token',
            message: '批量发放控制完成：已更新 1 个任务',
            summary: {
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [{ id: 51, title: 'Task Needs Repair' }],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'payout_updated_paused',
                label: '已更新为 paused',
                kind: 'success',
                count: 1,
                tasks: [{ id: 51, title: 'Task Needs Repair' }],
              },
            ],
          },
          {
            id: 'approval:2026-05-05T08:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T08:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary: {
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [{ id: 50, title: 'Task Existing Durable' }],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 50, title: 'Task Existing Durable' }],
              },
            ],
          },
        ]),
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    {
      queryIncludes: 'FROM admin_job_runs',
      all: { results: [] },
    },
    {
      queryIncludes: 'COUNT(*) as total_entries',
      first: { total_entries: 0 },
    },
    {
      queryIncludes: "SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END)",
      first: {
        total_entries: 0,
        success_entries: 0,
        error_entries: 0,
        latest_success_at: null,
        latest_error_at: null,
      },
    },
    {
      queryIncludes: "AND status = 'error'",
      all: { results: [] },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO admin_job_runs', run: { meta: { changes: 1 } } },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);
  const response = await adminOperatorHistoryPost(buildAdminPostContext('/api/admin/operator-history', {
    action: 'repair_durable_audit',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.action, 'repair_durable_audit');
  assert.equal(payload.repair.durable_supported, true);
  assert.equal(payload.repair.attempted, 2);
  assert.equal(payload.repair.repaired, 1);
  assert.equal(payload.repair.skipped, 1);
  assert.equal(payload.repair.failed, 0);
  assert.equal(payload.repair.health.migration_state, 'mirrored');
  assert.equal(payload.repair_run?.trigger, 'admin');
  assert.equal(payload.repair_run?.status, 'success');
  db.assertDone();
});

test('admin operator history repair smoke chains admin repair, cron repair, and dashboard summary together', async () => {
  const db = new StatefulAdminHistoryDB({
    auditRows: [
      {
        id: 'approval:2026-05-05T08:00:00.000Z',
        kind: 'approval',
        title: '批量审核结果',
        status_label: 'approved',
        requested_at: '2026-05-05T08:00:00.000Z',
        actor: 'admin-token',
        message: '批量审核完成：已更新 1 个任务',
        summary_json: JSON.stringify({
          requested: 1,
          processed: 1,
          updated: 1,
          skipped: 0,
          missing: 0,
        }),
        updated_tasks_json: JSON.stringify([{ id: 50, title: 'Task Existing Durable' }]),
        missing_task_ids_json: JSON.stringify([]),
        reason_groups_json: JSON.stringify([
          {
            code: 'approval_updated_approved',
            label: '已更新为 approved',
            kind: 'success',
            count: 1,
            tasks: [{ id: 50, title: 'Task Existing Durable' }],
          },
        ]),
      },
    ],
    cacheStore: {
      admin_operator_history: JSON.stringify([
        {
          id: 'payout:2026-05-05T09:00:00.000Z',
          kind: 'payout',
          title: '批量发放控制结果',
          status_label: 'paused',
          requested_at: '2026-05-05T09:00:00.000Z',
          actor: 'admin-token',
          message: '批量发放控制完成：已更新 1 个任务',
          summary: {
            requested: 1,
            processed: 1,
            updated: 1,
            skipped: 0,
            missing: 0,
          },
          updated_tasks: [{ id: 51, title: 'Task Needs Repair' }],
          missing_task_ids: [],
          reason_groups: [
            {
              code: 'payout_updated_paused',
              label: '已更新为 paused',
              kind: 'success',
              count: 1,
              tasks: [{ id: 51, title: 'Task Needs Repair' }],
            },
          ],
        },
        {
          id: 'approval:2026-05-05T08:00:00.000Z',
          kind: 'approval',
          title: '批量审核结果',
          status_label: 'approved',
          requested_at: '2026-05-05T08:00:00.000Z',
          actor: 'admin-token',
          message: '批量审核完成：已更新 1 个任务',
          summary: {
            requested: 1,
            processed: 1,
            updated: 1,
            skipped: 0,
            missing: 0,
          },
          updated_tasks: [{ id: 50, title: 'Task Existing Durable' }],
          missing_task_ids: [],
          reason_groups: [
            {
              code: 'approval_updated_approved',
              label: '已更新为 approved',
              kind: 'success',
              count: 1,
              tasks: [{ id: 50, title: 'Task Existing Durable' }],
            },
          ],
        },
      ]),
    },
  });

  const adminRepairResponse = await withFixedDate('2026-05-05T10:00:00.000Z', async () => (
    adminOperatorHistoryPost(buildAdminPostContext('/api/admin/operator-history', {
      action: 'repair_durable_audit',
    }, {
      ADMIN_API_TOKEN,
      DB: db,
    }))
  ));
  assert.equal(adminRepairResponse.status, 200);
  const adminRepairPayload = await adminRepairResponse.json();
  assert.equal(adminRepairPayload.success, true);
  assert.equal(adminRepairPayload.repair.repaired, 1);
  assert.equal(adminRepairPayload.repair.skipped, 1);
  assert.equal(adminRepairPayload.repair_run?.trigger, 'admin');
  assert.equal(adminRepairPayload.repair_run?.run_id, 'operator-history-repair:admin:2026-05-05T10:00:00.000Z');

  const cronRepairResponse = await withFixedDate('2026-05-05T10:30:00.000Z', async () => (
    cronOperatorHistoryRepairGet({
      request: new Request('https://example.com/api/cron-operator-history-repair', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer smoke-cron-secret',
        },
      }),
      env: {
        CRON_SECRET: 'smoke-cron-secret',
        DB: db,
      },
    })
  ));
  assert.equal(cronRepairResponse.status, 200);
  const cronRepairPayload = await cronRepairResponse.json();
  assert.equal(cronRepairPayload.success, true);
  assert.equal(cronRepairPayload.trigger, 'cron');
  assert.equal(cronRepairPayload.repair.repaired, 0);
  assert.equal(cronRepairPayload.repair.skipped, 2);
  assert.equal(cronRepairPayload.repair_run?.run_id, 'operator-history-repair:cron:2026-05-05T10:30:00.000Z');

  const summaryResponse = await adminOperatorHistoryGet(buildAdminGetContext('/api/admin/operator-history', {
    ADMIN_API_TOKEN,
    DB: db,
  }));
  assert.equal(summaryResponse.status, 200);
  const summaryPayload = await summaryResponse.json();
  assert.equal(summaryPayload.summary.total_entries, 2);
  assert.equal(summaryPayload.summary.health.durable_supported, true);
  assert.equal(summaryPayload.summary.health.cache_only_entries, 0);
  assert.equal(summaryPayload.summary.health.migration_state, 'mirrored');
  assert.equal(summaryPayload.summary.repair_runs.history.length, 2);
  assert.equal(summaryPayload.summary.repair_runs.latest?.trigger, 'cron');
  assert.equal(summaryPayload.summary.repair_runs.observability.success_entries, 2);
  assert.equal(summaryPayload.summary.repair_runs.observability.error_entries, 0);
  assert.equal(summaryPayload.summary.job_runs.total_entries, 2);
  assert.equal(summaryPayload.summary.job_runs.job_keys.length, 1);
  assert.equal(summaryPayload.summary.job_runs.job_keys[0], 'operator_history_repair');
  assert.equal(summaryPayload.summary.job_runs.by_job_key.length, 1);
  assert.equal(summaryPayload.summary.job_runs.by_job_key[0].job_key, 'operator_history_repair');
  assert.equal(summaryPayload.summary.job_runs.by_job_key[0].success_entries, 2);
  assert.equal(summaryPayload.summary.job_runs.by_job_key[0].error_entries, 0);
  assert.equal(summaryPayload.summary.job_runs.by_job_key[0].recent_window_success_entries, 2);
  assert.equal(summaryPayload.summary.job_runs.by_job_key[0].backlog_state, 'clear');
  assert.equal(summaryPayload.summary.job_runs.by_job_key[0].retry_pressure_level, 'low');
  assert.equal(summaryPayload.summary.job_runs.by_job_key[0].latest_recovery_at, null);
  assert.equal(summaryPayload.summary.job_runs.observability.backlog_job_count, 0);
  assert.equal(summaryPayload.summary.job_runs.observability.recovered_job_count, 0);
  assert.equal(summaryPayload.summary.job_runs.observability.retry_hotspot_job_count, 0);
  assert.equal(summaryPayload.summary.job_runs.observability.critical_job_count, 0);
  assert.equal(summaryPayload.summary.job_runs.observability.warning_job_count, 0);
  assert.equal(summaryPayload.summary.job_runs.observability.healthy_job_count, 1);
  assert.equal(summaryPayload.summary.job_runs.observability.latest_success_at, '2026-05-05T10:30:00.000Z');
  assert.equal(summaryPayload.summary.job_runs.observability.latest_error_at, null);
  assert.equal(summaryPayload.summary.job_runs.observability.latest_error_message, null);
});

test('generalized job smoke chains scheduler backlog with repair recovery into one dashboard summary', async () => {
  const db = new StatefulAdminHistoryDB({
    auditRows: [
      {
        id: 'approval:2026-05-05T08:00:00.000Z',
        kind: 'approval',
        title: '批量审核结果',
        status_label: 'approved',
        requested_at: '2026-05-05T08:00:00.000Z',
        actor: 'admin-token',
        message: '批量审核完成：已更新 1 个任务',
        summary_json: JSON.stringify({
          requested: 1,
          processed: 1,
          updated: 1,
          skipped: 0,
          missing: 0,
        }),
        updated_tasks_json: JSON.stringify([{ id: 50, title: 'Task Existing Durable' }]),
        missing_task_ids_json: JSON.stringify([]),
        reason_groups_json: JSON.stringify([]),
      },
    ],
    cacheStore: {
      admin_operator_history: JSON.stringify([
        {
          id: 'payout:2026-05-05T09:00:00.000Z',
          kind: 'payout',
          title: '批量发放控制结果',
          status_label: 'paused',
          requested_at: '2026-05-05T09:00:00.000Z',
          actor: 'admin-token',
          message: '批量发放控制完成：已更新 1 个任务',
          summary: {
            requested: 1,
            processed: 1,
            updated: 1,
            skipped: 0,
            missing: 0,
          },
          updated_tasks: [{ id: 51, title: 'Task Needs Repair' }],
          missing_task_ids: [],
          reason_groups: [],
        },
        {
          id: 'approval:2026-05-05T08:00:00.000Z',
          kind: 'approval',
          title: '批量审核结果',
          status_label: 'approved',
          requested_at: '2026-05-05T08:00:00.000Z',
          actor: 'admin-token',
          message: '批量审核完成：已更新 1 个任务',
          summary: {
            requested: 1,
            processed: 1,
            updated: 1,
            skipped: 0,
            missing: 0,
          },
          updated_tasks: [{ id: 50, title: 'Task Existing Durable' }],
          missing_task_ids: [],
          reason_groups: [],
        },
      ]),
    },
    jobRunRows: [
      {
        run_id: 'scheduler-probe:cron:2026-05-05T09:50:00.000Z',
        job_key: 'scheduler_probe',
        executed_at: '2026-05-05T09:50:00.000Z',
        trigger_source: 'cron',
        status: 'error',
        error_message: 'scheduler probe failed',
        durable_supported: 1,
        attempted: 0,
        repaired: 0,
        skipped: 0,
        failed: 1,
        latest_repaired_requested_at: null,
        payload_json: JSON.stringify({
          run_id: 'scheduler-probe:cron:2026-05-05T09:50:00.000Z',
          job_key: 'scheduler_probe',
          executed_at: '2026-05-05T09:50:00.000Z',
          trigger: 'cron',
          status: 'error',
          error_message: 'scheduler probe failed',
          durable_supported: true,
          attempted: 0,
          repaired: 0,
          skipped: 0,
          failed: 1,
          latest_repaired_requested_at: null,
        }),
      },
      {
        run_id: 'scheduler-probe:cron:2026-05-05T09:45:00.000Z',
        job_key: 'scheduler_probe',
        executed_at: '2026-05-05T09:45:00.000Z',
        trigger_source: 'cron',
        status: 'error',
        error_message: 'scheduler probe failed again',
        durable_supported: 1,
        attempted: 0,
        repaired: 0,
        skipped: 0,
        failed: 1,
        latest_repaired_requested_at: null,
        payload_json: JSON.stringify({
          run_id: 'scheduler-probe:cron:2026-05-05T09:45:00.000Z',
          job_key: 'scheduler_probe',
          executed_at: '2026-05-05T09:45:00.000Z',
          trigger: 'cron',
          status: 'error',
          error_message: 'scheduler probe failed again',
          durable_supported: true,
          attempted: 0,
          repaired: 0,
          skipped: 0,
          failed: 1,
          latest_repaired_requested_at: null,
        }),
      },
      {
        run_id: 'operator-history-repair:cron:2026-05-05T09:30:00.000Z',
        job_key: 'operator_history_repair',
        executed_at: '2026-05-05T09:30:00.000Z',
        trigger_source: 'cron',
        status: 'error',
        error_message: 'cron repair failed',
        durable_supported: 1,
        attempted: 0,
        repaired: 0,
        skipped: 0,
        failed: 1,
        latest_repaired_requested_at: null,
        payload_json: JSON.stringify({
          run_id: 'operator-history-repair:cron:2026-05-05T09:30:00.000Z',
          job_key: 'operator_history_repair',
          executed_at: '2026-05-05T09:30:00.000Z',
          trigger: 'cron',
          status: 'error',
          error_message: 'cron repair failed',
          durable_supported: true,
          attempted: 0,
          repaired: 0,
          skipped: 0,
          failed: 1,
          latest_repaired_requested_at: null,
        }),
      },
    ],
  });

  const adminRepairResponse = await withFixedDate('2026-05-05T10:00:00.000Z', async () => (
    adminOperatorHistoryPost(buildAdminPostContext('/api/admin/operator-history', {
      action: 'repair_durable_audit',
    }, {
      ADMIN_API_TOKEN,
      DB: db,
    }))
  ));
  assert.equal(adminRepairResponse.status, 200);

  const cronRepairResponse = await withFixedDate('2026-05-05T10:30:00.000Z', async () => (
    cronOperatorHistoryRepairGet({
      request: new Request('https://example.com/api/cron-operator-history-repair', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer smoke-cron-secret',
        },
      }),
      env: {
        CRON_SECRET: 'smoke-cron-secret',
        DB: db,
      },
    })
  ));
  assert.equal(cronRepairResponse.status, 200);

  const summaryResponse = await adminOperatorHistoryGet(buildAdminGetContext('/api/admin/operator-history', {
    ADMIN_API_TOKEN,
    DB: db,
  }));
  assert.equal(summaryResponse.status, 200);
  const payload = await summaryResponse.json();

  assert.equal(payload.summary.repair_runs.history.length, 3);
  assert.equal(payload.summary.repair_runs.latest?.trigger, 'cron');
  assert.equal(payload.summary.repair_runs.observability.success_entries, 2);
  assert.equal(payload.summary.repair_runs.observability.error_entries, 1);
  assert.equal(payload.summary.job_runs.total_entries, 5);
  assert.equal(payload.summary.job_runs.job_keys.length, 2);
  assert.equal(payload.summary.job_runs.job_keys[0], 'operator_history_repair');
  assert.equal(payload.summary.job_runs.job_keys[1], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.by_job_key.length, 2);
  assert.equal(payload.summary.job_runs.by_job_key[0].job_key, 'operator_history_repair');
  assert.equal(payload.summary.job_runs.by_job_key[0].backlog_state, 'recovered');
  assert.equal(payload.summary.job_runs.by_job_key[0].retry_pressure_level, 'elevated');
  assert.equal(payload.summary.job_runs.by_job_key[0].latest_recovery_at, '2026-05-05T10:30:00.000Z');
  assert.equal(payload.summary.job_runs.by_job_key[0].recent_window_success_entries, 2);
  assert.equal(payload.summary.job_runs.by_job_key[1].job_key, 'scheduler_probe');
  assert.equal(payload.summary.job_runs.by_job_key[1].backlog_state, 'active');
  assert.equal(payload.summary.job_runs.by_job_key[1].retry_pressure_level, 'high');
  assert.equal(payload.summary.job_runs.by_job_key[1].consecutive_error_count, 2);
  assert.equal(payload.summary.job_runs.by_job_key[1].alert_level, 'critical');
  assert.equal(payload.summary.job_runs.observability.recovered_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.recovered_job_keys[0], 'operator_history_repair');
  assert.equal(payload.summary.job_runs.observability.backlog_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.retry_hotspot_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.retry_hotspot_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.critical_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.warning_job_count, 0);
  assert.equal(payload.summary.job_runs.observability.oldest_backlog_error_at, '2026-05-05T09:50:00.000Z');
  assert.equal(payload.summary.job_runs.observability.latest_error_message, 'scheduler probe failed');
});

test('tri-state job smoke surfaces critical warning and recovered queues together', async () => {
  const db = new StatefulAdminHistoryDB({
    auditRows: [
      {
        id: 'approval:2026-05-05T08:00:00.000Z',
        kind: 'approval',
        title: '批量审核结果',
        status_label: 'approved',
        requested_at: '2026-05-05T08:00:00.000Z',
        actor: 'admin-token',
        message: '批量审核完成：已更新 1 个任务',
        summary_json: JSON.stringify({
          requested: 1,
          processed: 1,
          updated: 1,
          skipped: 0,
          missing: 0,
        }),
        updated_tasks_json: JSON.stringify([{ id: 50, title: 'Task Existing Durable' }]),
        missing_task_ids_json: JSON.stringify([]),
        reason_groups_json: JSON.stringify([]),
      },
    ],
    cacheStore: {
      admin_operator_history: JSON.stringify([
        {
          id: 'payout:2026-05-05T09:00:00.000Z',
          kind: 'payout',
          title: '批量发放控制结果',
          status_label: 'paused',
          requested_at: '2026-05-05T09:00:00.000Z',
          actor: 'admin-token',
          message: '批量发放控制完成：已更新 1 个任务',
          summary: {
            requested: 1,
            processed: 1,
            updated: 1,
            skipped: 0,
            missing: 0,
          },
          updated_tasks: [{ id: 51, title: 'Task Needs Repair' }],
          missing_task_ids: [],
          reason_groups: [],
        },
        {
          id: 'approval:2026-05-05T08:00:00.000Z',
          kind: 'approval',
          title: '批量审核结果',
          status_label: 'approved',
          requested_at: '2026-05-05T08:00:00.000Z',
          actor: 'admin-token',
          message: '批量审核完成：已更新 1 个任务',
          summary: {
            requested: 1,
            processed: 1,
            updated: 1,
            skipped: 0,
            missing: 0,
          },
          updated_tasks: [{ id: 50, title: 'Task Existing Durable' }],
          missing_task_ids: [],
          reason_groups: [],
        },
      ]),
    },
    jobRunRows: [
      {
        run_id: 'scheduler-probe:cron:2026-05-05T10:20:00.000Z',
        job_key: 'scheduler_probe',
        executed_at: '2026-05-05T10:20:00.000Z',
        trigger_source: 'cron',
        status: 'error',
        error_message: 'scheduler probe failed',
        durable_supported: 1,
        attempted: 0,
        repaired: 0,
        skipped: 0,
        failed: 1,
        latest_repaired_requested_at: null,
        payload_json: JSON.stringify({
          run_id: 'scheduler-probe:cron:2026-05-05T10:20:00.000Z',
          job_key: 'scheduler_probe',
          executed_at: '2026-05-05T10:20:00.000Z',
          trigger: 'cron',
          status: 'error',
          error_message: 'scheduler probe failed',
          durable_supported: true,
          attempted: 0,
          repaired: 0,
          skipped: 0,
          failed: 1,
          latest_repaired_requested_at: null,
        }),
      },
      {
        run_id: 'scheduler-probe:cron:2026-05-05T10:15:00.000Z',
        job_key: 'scheduler_probe',
        executed_at: '2026-05-05T10:15:00.000Z',
        trigger_source: 'cron',
        status: 'error',
        error_message: 'scheduler probe failed again',
        durable_supported: 1,
        attempted: 0,
        repaired: 0,
        skipped: 0,
        failed: 1,
        latest_repaired_requested_at: null,
        payload_json: JSON.stringify({
          run_id: 'scheduler-probe:cron:2026-05-05T10:15:00.000Z',
          job_key: 'scheduler_probe',
          executed_at: '2026-05-05T10:15:00.000Z',
          trigger: 'cron',
          status: 'error',
          error_message: 'scheduler probe failed again',
          durable_supported: true,
          attempted: 0,
          repaired: 0,
          skipped: 0,
          failed: 1,
          latest_repaired_requested_at: null,
        }),
      },
      {
        run_id: 'payout-sync:cron:2026-05-05T10:10:00.000Z',
        job_key: 'payout_policy_sync',
        executed_at: '2026-05-05T10:10:00.000Z',
        trigger_source: 'cron',
        status: 'error',
        error_message: 'payout policy paused on depleted budget',
        durable_supported: 1,
        attempted: 3,
        repaired: 0,
        skipped: 2,
        failed: 1,
        latest_repaired_requested_at: null,
        payload_json: JSON.stringify({
          run_id: 'payout-sync:cron:2026-05-05T10:10:00.000Z',
          job_key: 'payout_policy_sync',
          executed_at: '2026-05-05T10:10:00.000Z',
          trigger: 'cron',
          status: 'error',
          error_message: 'payout policy paused on depleted budget',
          durable_supported: true,
          attempted: 3,
          repaired: 0,
          skipped: 2,
          failed: 1,
          latest_repaired_requested_at: null,
        }),
      },
      {
        run_id: 'operator-history-repair:cron:2026-05-05T09:30:00.000Z',
        job_key: 'operator_history_repair',
        executed_at: '2026-05-05T09:30:00.000Z',
        trigger_source: 'cron',
        status: 'error',
        error_message: 'cron repair failed',
        durable_supported: 1,
        attempted: 0,
        repaired: 0,
        skipped: 0,
        failed: 1,
        latest_repaired_requested_at: null,
        payload_json: JSON.stringify({
          run_id: 'operator-history-repair:cron:2026-05-05T09:30:00.000Z',
          job_key: 'operator_history_repair',
          executed_at: '2026-05-05T09:30:00.000Z',
          trigger: 'cron',
          status: 'error',
          error_message: 'cron repair failed',
          durable_supported: true,
          attempted: 0,
          repaired: 0,
          skipped: 0,
          failed: 1,
          latest_repaired_requested_at: null,
        }),
      },
    ],
  });

  const adminRepairResponse = await withFixedDate('2026-05-05T10:00:00.000Z', async () => (
    adminOperatorHistoryPost(buildAdminPostContext('/api/admin/operator-history', {
      action: 'repair_durable_audit',
    }, {
      ADMIN_API_TOKEN,
      DB: db,
    }))
  ));
  assert.equal(adminRepairResponse.status, 200);

  const cronRepairResponse = await withFixedDate('2026-05-05T10:30:00.000Z', async () => (
    cronOperatorHistoryRepairGet({
      request: new Request('https://example.com/api/cron-operator-history-repair', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer smoke-cron-secret',
        },
      }),
      env: {
        CRON_SECRET: 'smoke-cron-secret',
        DB: db,
      },
    })
  ));
  assert.equal(cronRepairResponse.status, 200);

  const summaryResponse = await adminOperatorHistoryGet(buildAdminGetContext('/api/admin/operator-history', {
    ADMIN_API_TOKEN,
    DB: db,
  }));
  assert.equal(summaryResponse.status, 200);
  const payload = await summaryResponse.json();

  assert.equal(payload.summary.repair_runs.history.length, 3);
  assert.equal(payload.summary.repair_runs.latest?.trigger, 'cron');
  assert.equal(payload.summary.repair_runs.observability.success_entries, 2);
  assert.equal(payload.summary.repair_runs.observability.error_entries, 1);
  assert.equal(payload.summary.job_runs.total_entries, 6);
  assert.equal(payload.summary.job_runs.job_keys.length, 3);
  assert.equal(payload.summary.job_runs.job_keys[0], 'operator_history_repair');
  assert.equal(payload.summary.job_runs.job_keys[1], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.job_keys[2], 'payout_policy_sync');
  assert.equal(payload.summary.job_runs.by_job_key.length, 3);
  assert.equal(payload.summary.job_runs.by_job_key[0].job_key, 'operator_history_repair');
  assert.equal(payload.summary.job_runs.by_job_key[0].backlog_state, 'recovered');
  assert.equal(payload.summary.job_runs.by_job_key[0].retry_pressure_level, 'elevated');
  assert.equal(payload.summary.job_runs.by_job_key[0].alert_level, 'healthy');
  assert.equal(payload.summary.job_runs.by_job_key[0].latest_recovery_at, '2026-05-05T10:30:00.000Z');
  assert.equal(payload.summary.job_runs.by_job_key[0].latest_recovery_duration_minutes, 60);
  assert.equal(payload.summary.job_runs.by_job_key[0].error_trend, 'insufficient');
  assert.equal(payload.summary.job_runs.by_job_key[1].job_key, 'scheduler_probe');
  assert.equal(payload.summary.job_runs.by_job_key[1].backlog_state, 'active');
  assert.equal(payload.summary.job_runs.by_job_key[1].retry_pressure_level, 'high');
  assert.equal(payload.summary.job_runs.by_job_key[1].consecutive_error_count, 2);
  assert.equal(payload.summary.job_runs.by_job_key[1].alert_level, 'critical');
  assert.equal(payload.summary.job_runs.by_job_key[1].error_trend, 'insufficient');
  assert.equal(payload.summary.job_runs.by_job_key[2].job_key, 'payout_policy_sync');
  assert.equal(payload.summary.job_runs.by_job_key[2].backlog_state, 'active');
  assert.equal(payload.summary.job_runs.by_job_key[2].retry_pressure_level, 'elevated');
  assert.equal(payload.summary.job_runs.by_job_key[2].consecutive_error_count, 1);
  assert.equal(payload.summary.job_runs.by_job_key[2].alert_level, 'warning');
  assert.equal(payload.summary.job_runs.by_job_key[2].error_trend, 'insufficient');
  assert.equal(payload.summary.job_runs.observability.attention_job_count, 2);
  assert.equal(payload.summary.job_runs.observability.healthy_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.recovered_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.recovered_job_keys[0], 'operator_history_repair');
  assert.equal(payload.summary.job_runs.observability.backlog_job_count, 2);
  assert.equal(payload.summary.job_runs.observability.improving_job_count, 0);
  assert.equal(payload.summary.job_runs.observability.worsening_job_count, 0);
  assert.equal(payload.summary.job_runs.observability.slow_recovery_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.slow_recovery_job_keys[0], 'operator_history_repair');
  assert.equal(payload.summary.job_runs.observability.longest_recovery_job_key, 'operator_history_repair');
  assert.equal(payload.summary.job_runs.observability.longest_recovery_duration_minutes, 60);
  assert.equal(payload.summary.job_runs.observability.retry_hotspot_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.retry_hotspot_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.critical_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.warning_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.attention_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.attention_job_keys[1], 'payout_policy_sync');
  assert.equal(payload.summary.job_runs.observability.escalation_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.escalation_job_keys[1], 'payout_policy_sync');
  assert.equal(payload.summary.job_runs.observability.oldest_backlog_error_at, '2026-05-05T10:10:00.000Z');
  assert.equal(payload.summary.job_runs.observability.latest_error_message, 'scheduler probe failed');
});

test('ultimate job smoke combines worsening trends, multi-tier slow recovery, and tri-state alerts into one durable summary', async () => {
  const db = new StatefulAdminHistoryDB({
    jobRunRows: [
      // scheduler_probe: worsening trend (3 errors in recent vs 0 in previous)
      { run_id: 'probe:1', job_key: 'scheduler_probe', executed_at: '2026-05-05T12:00:00.000Z', status: 'error', trigger_source: 'cron' },
      { run_id: 'probe:2', job_key: 'scheduler_probe', executed_at: '2026-05-05T11:50:00.000Z', status: 'error', trigger_source: 'cron' },
      { run_id: 'probe:3', job_key: 'scheduler_probe', executed_at: '2026-05-05T11:40:00.000Z', status: 'error', trigger_source: 'cron' },
      { run_id: 'probe:4', job_key: 'scheduler_probe', executed_at: '2026-05-05T11:00:00.000Z', status: 'success', trigger_source: 'cron' },
      { run_id: 'probe:5', job_key: 'scheduler_probe', executed_at: '2026-05-05T10:50:00.000Z', status: 'success', trigger_source: 'cron' },
      { run_id: 'probe:6', job_key: 'scheduler_probe', executed_at: '2026-05-05T10:40:00.000Z', status: 'success', trigger_source: 'cron' },

      // payout_sync: critical slow recovery (>180m latency)
      { run_id: 'payout:1', job_key: 'payout_policy_sync', executed_at: '2026-05-05T13:00:00.000Z', status: 'success', trigger_source: 'cron' },
      { run_id: 'payout:2', job_key: 'payout_policy_sync', executed_at: '2026-05-05T10:00:00.000Z', status: 'error', trigger_source: 'cron' },

      // operator_history_repair: improving trend (0 error in recent vs 1 in previous)
      { run_id: 'repair:1', job_key: 'operator_history_repair', executed_at: '2026-05-05T12:00:00.000Z', status: 'success', trigger_source: 'cron' },
      { run_id: 'repair:2', job_key: 'operator_history_repair', executed_at: '2026-05-05T11:50:00.000Z', status: 'success', trigger_source: 'cron' },
      { run_id: 'repair:3', job_key: 'operator_history_repair', executed_at: '2026-05-05T11:40:00.000Z', status: 'success', trigger_source: 'cron' },
      { run_id: 'repair:4', job_key: 'operator_history_repair', executed_at: '2026-05-05T11:00:00.000Z', status: 'error', trigger_source: 'cron' },
    ],
  });

  const response = await adminOperatorHistoryGet(buildAdminGetContext('/api/admin/operator-history', {
    ADMIN_API_TOKEN,
    DB: db,
  }));
  assert.equal(response.status, 200);
  const payload = await response.json();

  const probe = payload.summary.job_runs.by_job_key.find((j: any) => j.job_key === 'scheduler_probe');
  assert.equal(probe.error_trend, 'worsening');
  assert.equal(probe.alert_level, 'critical');
  assert.equal(probe.escalation_priority_tier, 'urgent');

  const payout = payload.summary.job_runs.by_job_key.find((j: any) => j.job_key === 'payout_policy_sync');
  assert.equal(payout.latest_recovery_duration_minutes, 180);
  assert.equal(payout.backlog_state, 'recovered');
  assert.equal(payout.escalation_priority_tier, 'medium');

  const repair = payload.summary.job_runs.by_job_key.find((j: any) => j.job_key === 'operator_history_repair');
  assert.equal(repair.error_trend, 'improving');
  assert.equal(repair.escalation_priority_tier, 'low');

  assert.equal(payload.summary.job_runs.observability.worsening_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.improving_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.critical_recovery_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.slow_recovery_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.urgent_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.urgent_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.high_priority_job_count, 0);
  assert.equal(payload.summary.job_runs.observability.top_priority_job_key, 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.prioritized_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.longest_recovery_job_key, 'payout_policy_sync');
  assert.equal(payload.summary.job_runs.observability.longest_recovery_duration_minutes, 180);
});

test('job observability tracks window trends and recovery duration across mixed histories', async () => {
  const createJobRunRow = (
    runId: string,
    jobKey: string,
    executedAt: string,
    status: 'success' | 'error',
    errorMessage: string | null,
    trigger = 'cron',
  ) => ({
    run_id: runId,
    job_key: jobKey,
    executed_at: executedAt,
    trigger_source: trigger,
    status,
    error_message: errorMessage,
    durable_supported: 1,
    attempted: 0,
    repaired: 0,
    skipped: 0,
    failed: status === 'error' ? 1 : 0,
    latest_repaired_requested_at: null,
    payload_json: JSON.stringify({
      run_id: runId,
      job_key: jobKey,
      executed_at: executedAt,
      trigger,
      status,
      error_message: errorMessage,
      durable_supported: true,
      attempted: 0,
      repaired: 0,
      skipped: 0,
      failed: status === 'error' ? 1 : 0,
      latest_repaired_requested_at: null,
    }),
  });

  const db = new StatefulAdminHistoryDB({
    jobRunRows: [
      createJobRunRow('operator-history-repair:cron:2026-05-05T12:30:00.000Z', 'operator_history_repair', '2026-05-05T12:30:00.000Z', 'success', null),
      createJobRunRow('scheduler-probe:cron:2026-05-05T12:20:00.000Z', 'scheduler_probe', '2026-05-05T12:20:00.000Z', 'error', 'scheduler probe failed'),
      createJobRunRow('scheduler-probe:cron:2026-05-05T12:15:00.000Z', 'scheduler_probe', '2026-05-05T12:15:00.000Z', 'error', 'scheduler probe failed again'),
      createJobRunRow('operator-history-repair:admin:2026-05-05T12:00:00.000Z', 'operator_history_repair', '2026-05-05T12:00:00.000Z', 'success', null, 'admin'),
      createJobRunRow('scheduler-probe:cron:2026-05-05T12:10:00.000Z', 'scheduler_probe', '2026-05-05T12:10:00.000Z', 'success', null),
      createJobRunRow('operator-history-repair:cron:2026-05-05T11:30:00.000Z', 'operator_history_repair', '2026-05-05T11:30:00.000Z', 'error', 'cron repair failed'),
      createJobRunRow('scheduler-probe:cron:2026-05-05T12:05:00.000Z', 'scheduler_probe', '2026-05-05T12:05:00.000Z', 'success', null),
      createJobRunRow('scheduler-probe:cron:2026-05-05T12:00:00.000Z', 'scheduler_probe', '2026-05-05T12:00:00.000Z', 'success', null),
      createJobRunRow('scheduler-probe:cron:2026-05-05T11:55:00.000Z', 'scheduler_probe', '2026-05-05T11:55:00.000Z', 'success', null),
      createJobRunRow('operator-history-repair:cron:2026-05-05T11:00:00.000Z', 'operator_history_repair', '2026-05-05T11:00:00.000Z', 'error', 'cron repair failed earlier'),
      createJobRunRow('operator-history-repair:cron:2026-05-05T10:30:00.000Z', 'operator_history_repair', '2026-05-05T10:30:00.000Z', 'error', 'cron repair failed again'),
      createJobRunRow('operator-history-repair:cron:2026-05-05T10:00:00.000Z', 'operator_history_repair', '2026-05-05T10:00:00.000Z', 'error', 'cron repair failed oldest'),
    ],
  });

  const response = await adminOperatorHistoryGet(buildAdminGetContext('/api/admin/operator-history', {
    ADMIN_API_TOKEN,
    DB: db,
  }));
  assert.equal(response.status, 200);
  const payload = await response.json();

  assert.equal(payload.summary.job_runs.total_entries, 12);
  assert.equal(payload.summary.job_runs.by_job_key.length, 2);
  assert.equal(payload.summary.job_runs.by_job_key[0].job_key, 'operator_history_repair');
  assert.equal(payload.summary.job_runs.by_job_key[0].recent_window_error_entries, 4);
  assert.equal(payload.summary.job_runs.by_job_key[0].previous_window_entries, 3);
  assert.equal(payload.summary.job_runs.by_job_key[0].previous_window_error_entries, 3);
  assert.equal(payload.summary.job_runs.by_job_key[0].error_trend, 'improving');
  assert.equal(payload.summary.job_runs.by_job_key[0].latest_recovery_at, '2026-05-05T12:30:00.000Z');
  assert.equal(payload.summary.job_runs.by_job_key[0].latest_recovery_duration_minutes, 60);
  assert.equal(payload.summary.job_runs.by_job_key[0].escalation_priority_tier, 'medium');
  assert.equal(payload.summary.job_runs.by_job_key[1].job_key, 'scheduler_probe');
  assert.equal(payload.summary.job_runs.by_job_key[1].recent_window_error_entries, 2);
  assert.equal(payload.summary.job_runs.by_job_key[1].previous_window_entries, 3);
  assert.equal(payload.summary.job_runs.by_job_key[1].previous_window_error_entries, 0);
  assert.equal(payload.summary.job_runs.by_job_key[1].error_trend, 'worsening');
  assert.equal(payload.summary.job_runs.by_job_key[1].latest_recovery_duration_minutes, null);
  assert.equal(payload.summary.job_runs.by_job_key[1].escalation_priority_tier, 'urgent');
  assert.equal(payload.summary.job_runs.observability.improving_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.improving_job_keys[0], 'operator_history_repair');
  assert.equal(payload.summary.job_runs.observability.worsening_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.worsening_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.slow_recovery_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.slow_recovery_job_keys[0], 'operator_history_repair');
  assert.equal(payload.summary.job_runs.observability.longest_recovery_job_key, 'operator_history_repair');
  assert.equal(payload.summary.job_runs.observability.longest_recovery_duration_minutes, 60);
  assert.equal(payload.summary.job_runs.observability.urgent_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.urgent_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.high_priority_job_count, 0);
  assert.equal(payload.summary.job_runs.observability.top_priority_job_key, 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.prioritized_job_keys[0], 'scheduler_probe');
});

test('heavy mixed-job smoke keeps tri-state alerts, long-retention recurrence, and disposition order aligned in one durable summary', async () => {
  const createJobRunRow = (
    runId: string,
    jobKey: string,
    executedAt: string,
    status: 'success' | 'error',
    errorMessage: string | null,
  ) => ({
    run_id: runId,
    job_key: jobKey,
    executed_at: executedAt,
    trigger_source: 'cron',
    status,
    error_message: errorMessage,
    durable_supported: 1,
    attempted: 0,
    repaired: 0,
    skipped: 0,
    failed: status === 'error' ? 1 : 0,
    latest_repaired_requested_at: null,
    payload_json: JSON.stringify({
      run_id: runId,
      job_key: jobKey,
      executed_at: executedAt,
      trigger: 'cron',
      status,
      error_message: errorMessage,
      durable_supported: true,
      attempted: 0,
      repaired: 0,
      skipped: 0,
      failed: status === 'error' ? 1 : 0,
      latest_repaired_requested_at: null,
    }),
  });

  const db = new StatefulAdminHistoryDB({
    jobRunRows: [
      createJobRunRow('probe-1', 'scheduler_probe', '2026-05-05T12:00:00.000Z', 'error', 'probe failed latest'),
      createJobRunRow('probe-2', 'scheduler_probe', '2026-05-05T11:50:00.000Z', 'success', null),
      createJobRunRow('probe-3', 'scheduler_probe', '2026-05-05T11:40:00.000Z', 'error', 'probe failed again'),
      createJobRunRow('probe-4', 'scheduler_probe', '2026-05-05T11:30:00.000Z', 'success', null),
      createJobRunRow('probe-5', 'scheduler_probe', '2026-05-05T11:20:00.000Z', 'error', 'probe failed third'),
      createJobRunRow('probe-6', 'scheduler_probe', '2026-05-05T11:10:00.000Z', 'success', null),

      createJobRunRow('payout-1', 'payout_policy_sync', '2026-05-05T12:25:00.000Z', 'error', 'payout policy failed latest'),
      createJobRunRow('payout-2', 'payout_policy_sync', '2026-05-05T12:15:00.000Z', 'success', null),
      createJobRunRow('payout-3', 'payout_policy_sync', '2026-05-05T12:05:00.000Z', 'success', null),
      createJobRunRow('payout-4', 'payout_policy_sync', '2026-05-05T11:55:00.000Z', 'success', null),
      createJobRunRow('payout-5', 'payout_policy_sync', '2026-05-05T08:25:00.000Z', 'error', 'payout policy failed older'),
      createJobRunRow('payout-6', 'payout_policy_sync', '2026-05-05T08:15:00.000Z', 'error', 'payout policy failed older again'),
      createJobRunRow('payout-7', 'payout_policy_sync', '2026-05-05T08:05:00.000Z', 'error', 'payout policy failed oldest'),

      createJobRunRow('repair-1', 'operator_history_repair', '2026-05-05T12:30:00.000Z', 'success', null),
      createJobRunRow('repair-2', 'operator_history_repair', '2026-05-05T09:00:00.000Z', 'error', 'repair failed long ago'),
      createJobRunRow('repair-3', 'operator_history_repair', '2026-05-05T08:50:00.000Z', 'success', null),
      createJobRunRow('repair-4', 'operator_history_repair', '2026-05-05T08:40:00.000Z', 'success', null),
      createJobRunRow('repair-5', 'operator_history_repair', '2026-05-05T08:30:00.000Z', 'success', null),
      createJobRunRow('repair-6', 'operator_history_repair', '2026-05-05T08:20:00.000Z', 'success', null),
    ],
  });

  const response = await adminOperatorHistoryGet(buildAdminGetContext('/api/admin/operator-history', {
    ADMIN_API_TOKEN,
    DB: db,
  }));
  assert.equal(response.status, 200);
  const payload = await response.json();

  const probe = payload.summary.job_runs.by_job_key.find((entry: any) => entry.job_key === 'scheduler_probe');
  assert.equal(probe.alert_level, 'critical');
  assert.equal(probe.error_trend, 'worsening');
  assert.equal(probe.retention_state, 'flapping');
  assert.equal(probe.recurring_incident_count, 3);
  assert.equal(probe.recovery_flap_count, 3);
  assert.equal(probe.escalation_priority_tier, 'urgent');

  const payout = payload.summary.job_runs.by_job_key.find((entry: any) => entry.job_key === 'payout_policy_sync');
  assert.equal(payout.alert_level, 'warning');
  assert.equal(payout.error_trend, 'worsening');
  assert.equal(payout.retention_state, 'watch');
  assert.equal(payout.recurring_incident_count, 2);
  assert.equal(payout.recovery_flap_count, 1);
  assert.equal(payout.escalation_priority_tier, 'urgent');

  const repair = payload.summary.job_runs.by_job_key.find((entry: any) => entry.job_key === 'operator_history_repair');
  assert.equal(repair.alert_level, 'healthy');
  assert.equal(repair.backlog_state, 'recovered');
  assert.equal(repair.latest_recovery_duration_minutes, 210);
  assert.equal(repair.retention_state, 'stable');
  assert.equal(repair.escalation_priority_tier, 'medium');

  assert.equal(payload.summary.job_runs.total_entries, 19);
  assert.equal(payload.summary.job_runs.observability.critical_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.warning_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.healthy_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.recovered_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.critical_recovery_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.critical_recovery_job_keys[0], 'operator_history_repair');
  assert.equal(payload.summary.job_runs.observability.flapping_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.flapping_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.watch_job_count, 1);
  assert.equal(payload.summary.job_runs.observability.watch_job_keys[0], 'payout_policy_sync');
  assert.equal(payload.summary.job_runs.observability.recurring_incident_job_count, 2);
  assert.deepEqual(
    [...payload.summary.job_runs.observability.recurring_incident_job_keys].sort(),
    ['payout_policy_sync', 'scheduler_probe'],
  );
  assert.equal(payload.summary.job_runs.observability.long_window_total_entries, 19);
  assert.equal(payload.summary.job_runs.observability.long_window_error_entries, 8);
  assert.equal(payload.summary.job_runs.observability.long_window_error_rate, 42.11);
  assert.equal(payload.summary.job_runs.observability.urgent_job_count, 2);
  assert.equal(payload.summary.job_runs.observability.urgent_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.urgent_job_keys[1], 'payout_policy_sync');
  assert.equal(payload.summary.job_runs.observability.top_priority_job_key, 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.prioritized_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.prioritized_job_keys[1], 'payout_policy_sync');
  assert.equal(payload.summary.job_runs.observability.prioritized_job_keys[2], 'operator_history_repair');
  assert.equal(payload.summary.job_runs.observability.top_retention_job_key, 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.retention_priority_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.retention_priority_job_keys[1], 'payout_policy_sync');
  assert.equal(payload.summary.job_runs.observability.retention_priority_job_keys[2], 'operator_history_repair');
});

test('job observability tracks long retention flapping and recurring incidents', async () => {
  const createJobRunRow = (
    runId: string,
    jobKey: string,
    executedAt: string,
    status: 'success' | 'error',
    errorMessage: string | null,
  ) => ({
    run_id: runId,
    job_key: jobKey,
    executed_at: executedAt,
    trigger_source: 'cron',
    status,
    error_message: errorMessage,
    durable_supported: 1,
    attempted: 0,
    repaired: 0,
    skipped: 0,
    failed: status === 'error' ? 1 : 0,
    latest_repaired_requested_at: null,
    payload_json: JSON.stringify({
      run_id: runId,
      job_key: jobKey,
      executed_at: executedAt,
      trigger: 'cron',
      status,
      error_message: errorMessage,
      durable_supported: true,
      attempted: 0,
      repaired: 0,
      skipped: 0,
      failed: status === 'error' ? 1 : 0,
      latest_repaired_requested_at: null,
    }),
  });

  const db = new StatefulAdminHistoryDB({
    jobRunRows: [
      createJobRunRow('probe-1', 'scheduler_probe', '2026-05-05T12:00:00.000Z', 'error', 'probe failed latest'),
      createJobRunRow('probe-2', 'scheduler_probe', '2026-05-05T11:50:00.000Z', 'success', null),
      createJobRunRow('probe-3', 'scheduler_probe', '2026-05-05T11:40:00.000Z', 'error', 'probe failed again'),
      createJobRunRow('probe-4', 'scheduler_probe', '2026-05-05T11:30:00.000Z', 'success', null),
      createJobRunRow('probe-5', 'scheduler_probe', '2026-05-05T11:20:00.000Z', 'error', 'probe failed third'),
      createJobRunRow('probe-6', 'scheduler_probe', '2026-05-05T11:10:00.000Z', 'success', null),
      createJobRunRow('repair-1', 'operator_history_repair', '2026-05-05T12:05:00.000Z', 'success', null),
      createJobRunRow('repair-2', 'operator_history_repair', '2026-05-05T11:55:00.000Z', 'success', null),
      createJobRunRow('repair-3', 'operator_history_repair', '2026-05-05T11:45:00.000Z', 'error', 'repair failed latest'),
      createJobRunRow('repair-4', 'operator_history_repair', '2026-05-05T11:35:00.000Z', 'success', null),
      createJobRunRow('repair-5', 'operator_history_repair', '2026-05-05T11:25:00.000Z', 'error', 'repair failed earlier'),
      createJobRunRow('repair-6', 'operator_history_repair', '2026-05-05T11:15:00.000Z', 'success', null),
    ],
  });

  const response = await adminOperatorHistoryGet(buildAdminGetContext('/api/admin/operator-history', {
    ADMIN_API_TOKEN,
    DB: db,
  }));
  assert.equal(response.status, 200);
  const payload = await response.json();

  const probe = payload.summary.job_runs.by_job_key.find((entry: any) => entry.job_key === 'scheduler_probe');
  assert.equal(probe.long_window_entries, 6);
  assert.equal(probe.long_window_error_entries, 3);
  assert.equal(probe.long_window_error_rate, 50);
  assert.equal(probe.recurring_incident_count, 3);
  assert.equal(probe.recovery_flap_count, 3);
  assert.equal(probe.retention_state, 'flapping');

  const repair = payload.summary.job_runs.by_job_key.find((entry: any) => entry.job_key === 'operator_history_repair');
  assert.equal(repair.long_window_entries, 6);
  assert.equal(repair.long_window_error_entries, 2);
  assert.equal(repair.recurring_incident_count, 2);
  assert.equal(repair.recovery_flap_count, 2);
  assert.equal(repair.retention_state, 'flapping');

  assert.equal(payload.summary.job_runs.observability.long_window_total_entries, 12);
  assert.equal(payload.summary.job_runs.observability.long_window_error_entries, 5);
  assert.equal(payload.summary.job_runs.observability.long_window_error_rate, 41.67);
  assert.equal(payload.summary.job_runs.observability.flapping_job_count, 2);
  assert.deepEqual(
    [...payload.summary.job_runs.observability.flapping_job_keys].sort(),
    ['operator_history_repair', 'scheduler_probe'],
  );
  assert.equal(payload.summary.job_runs.observability.watch_job_count, 0);
  assert.deepEqual(payload.summary.job_runs.observability.watch_job_keys, []);
  assert.equal(payload.summary.job_runs.observability.recurring_incident_job_count, 2);
  assert.deepEqual(
    [...payload.summary.job_runs.observability.recurring_incident_job_keys].sort(),
    ['operator_history_repair', 'scheduler_probe'],
  );
  assert.equal(payload.summary.job_runs.observability.top_retention_job_key, 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.retention_priority_job_keys[0], 'scheduler_probe');
  assert.equal(payload.summary.job_runs.observability.retention_priority_job_keys[1], 'operator_history_repair');
});

test('admin operator history repair reports when durable audit is unavailable', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'FROM cache_store',
      first: {
        value: JSON.stringify([
          {
            id: 'approval:2026-05-05T07:00:00.000Z',
            kind: 'approval',
            title: '批量审核结果',
            status_label: 'approved',
            requested_at: '2026-05-05T07:00:00.000Z',
            actor: 'admin-token',
            message: '批量审核完成：已更新 1 个任务',
            summary: {
              requested: 1,
              processed: 1,
              updated: 1,
              skipped: 0,
              missing: 0,
            },
            updated_tasks: [{ id: 52, title: 'Task Cache Only' }],
            missing_task_ids: [],
            reason_groups: [
              {
                code: 'approval_updated_approved',
                label: '已更新为 approved',
                kind: 'success',
                count: 1,
                tasks: [{ id: 52, title: 'Task Cache Only' }],
              },
            ],
          },
        ]),
      },
    },
    {
      queryIncludes: 'FROM cache_store',
      first: null,
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await adminOperatorHistoryPost(buildAdminPostContext('/api/admin/operator-history', {
    action: 'repair_durable_audit',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  assert.equal(payload.repair.durable_supported, false);
  assert.equal(payload.repair.attempted, 0);
  assert.equal(payload.repair.repaired, 0);
  assert.equal(payload.repair.health.migration_state, 'durable_unavailable');
  assert.equal(payload.repair_run?.trigger, 'admin');
  assert.equal(payload.repair_run?.status, 'success');
  db.assertDone();
});

test('admin operator history repair records a failed run when repair execution throws', async () => {
  const db = new DurableMockDB([
    {
      queryIncludes: 'FROM admin_operator_audit_log',
      all: { results: [] },
    },
    {
      queryIncludes: 'FROM cache_store',
      error: new Error('cache read failed'),
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: null },
    {
      queryIncludes: 'FROM admin_job_runs',
      all: { results: [] },
    },
    {
      queryIncludes: 'COUNT(*) as total_entries',
      first: { total_entries: 0 },
    },
    {
      queryIncludes: "SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END)",
      first: {
        total_entries: 0,
        success_entries: 0,
        error_entries: 0,
        latest_success_at: null,
        latest_error_at: null,
      },
    },
    {
      queryIncludes: "AND status = 'error'",
      all: { results: [] },
    },
    { queryIncludes: 'INSERT OR REPLACE INTO admin_job_runs', run: { meta: { changes: 1 } } },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
    { queryIncludes: 'INSERT OR REPLACE INTO cache_store', run: { meta: { changes: 1 } } },
  ]);

  const response = await adminOperatorHistoryPost(buildAdminPostContext('/api/admin/operator-history', {
    action: 'repair_durable_audit',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 500);
  const payload = await response.json();
  assert.match(payload.error, /cache read failed/);
  db.assertDone();
});

test('admin task payouts endpoint rejects restoring live when budget is still depleted', async () => {
  const db = new MockDB([
    { queryIncludes: 'FROM tasks t', first: { id: 22, title: 'Still Depleted', budget: 3, unit_price: 1, completion_count: 3 } },
  ]);

  const response = await adminTaskPayoutsPost(buildAdminPostContext('/api/admin/task-payouts', {
    task_id: 22,
    status: 'live',
    reason: 'manual restore attempt',
  }, {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 400);
  const payload = await response.json();
  assert.match(payload.error, /补充预算前不可恢复为 live/);
  db.assertDone();
});

test('tasks endpoint rejects claiming a task that is still pending approval', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'SELECT COUNT(*) as count', first: { count: 0 } },
    { queryIncludes: 'FROM user_tasks', all: { results: [] } },
    {
      queryIncludes: 'FROM tasks',
      all: {
        results: [
          { id: 12, type: 'internal', link: null, status: 'active', verification_type: 'server_verified', reward_hashrate: 0.5 },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: { value: JSON.stringify({ status: 'pending', reviewed_at: '2026-05-04T10:00:00.000Z' }) } },
  ]);

  const response = await tasksPost(buildPostContext('/api/tasks', initData, { task_id: 12 }, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 403);
  const payload = await response.json();
  assert.match(payload.error, /尚未通过审核/);
  db.assertDone();
});

test('tasks endpoint rejects claiming a task whose payout is paused', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'SELECT COUNT(*) as count', first: { count: 0 } },
    { queryIncludes: 'FROM user_tasks', all: { results: [] } },
    {
      queryIncludes: 'FROM tasks',
      all: {
        results: [
          { id: 13, type: 'internal', link: null, status: 'active', verification_type: 'server_verified', reward_hashrate: 0.5 },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'FROM cache_store', first: { value: JSON.stringify({ status: 'paused', reviewed_at: '2026-05-04T10:00:00.000Z' }) } },
  ]);

  const response = await tasksPost(buildPostContext('/api/tasks', initData, { task_id: 13 }, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 403);
  const payload = await response.json();
  assert.match(payload.error, /奖励已暂停发放/);
  db.assertDone();
});

test('tasks endpoint rejects claiming a task whose budget is depleted', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'SELECT COUNT(*) as count', first: { count: 0 } },
    { queryIncludes: 'FROM user_tasks', all: { results: [] } },
    {
      queryIncludes: 'FROM tasks t',
      all: {
        results: [
          { id: 14, type: 'internal', link: null, status: 'active', verification_type: 'server_verified', budget: 3, unit_price: 1, completion_count: 3, reward_hashrate: 0.5 },
        ],
      },
    },
    { queryIncludes: 'FROM cache_store', first: null },
  ]);

  const response = await tasksPost(buildPostContext('/api/tasks', initData, { task_id: 14 }, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 403);
  const payload = await response.json();
  assert.match(payload.error, /预算已耗尽/);
  db.assertDone();
});

test('withdraw rejects invalid TON wallet address before any balance operation', async () => {
  const initData = await createTelegramInitData();
  const response = await withdrawPost(buildPostContext('/api/withdraw', initData, {
    wallet_address: 'not-a-wallet',
    amount: 1,
  }, {
    BOT_TOKEN,
    DB: {},
  }));

  assert.equal(response.status, 400);
  const payload = await response.json();
  assert.match(payload.error, /钱包地址无效/);
});

test('withdraw refuses when conditional balance deduction does not affect any row', async () => {
  const initData = await createTelegramInitData();
  const normalizedWallet = normalizeTonAddress(TON_ADDRESS);
  const db = new MockDB([
    {
      queryIncludes: 'FROM bound_wallets',
      first: { user_id: '123456' },
    },
    {
      queryIncludes: 'UPDATE users SET balance = balance - ?',
      run: { meta: { changes: 0 } },
    },
  ]);

  const response = await withdrawPost(buildPostContext('/api/withdraw', initData, {
    wallet_address: normalizedWallet,
    amount: 1,
  }, {
    BOT_TOKEN,
    DB: db,
    HOT_WALLET_MNEMONIC: 'word '.repeat(24).trim(),
  }));

  assert.equal(response.status, 400);
  const payload = await response.json();
  assert.match(payload.error, /余额不足/);
  db.assertDone();
});

test('withdraw refunds balance and marks withdrawal refunded when transfer setup fails', async () => {
  const initData = await createTelegramInitData();
  const normalizedWallet = normalizeTonAddress(TON_ADDRESS);
  const db = new MockDB([
    { queryIncludes: 'FROM bound_wallets', first: { user_id: '123456' } },
    { queryIncludes: 'UPDATE users SET balance = balance - ?', run: { meta: { changes: 1 } } },
    { queryIncludes: "INSERT INTO withdrawals (user_id, amount, actual_amount, wallet_address, status, fee, created_at) VALUES (?, ?, ?, ?, 'processing', ?, datetime('now'))", first: { id: 88 } },
    { queryIncludes: 'UPDATE users SET balance = balance + ?', run: { meta: { changes: 1 } } },
    { queryIncludes: "UPDATE withdrawals SET status = 'refunded'", run: { meta: { changes: 1 } } },
  ]);

  const response = await withdrawPost(buildPostContext('/api/withdraw', initData, {
    wallet_address: normalizedWallet,
    amount: 1,
  }, {
    BOT_TOKEN,
    DB: db,
    HOT_WALLET_MNEMONIC: BROKEN_TRIMMABLE_MNEMONIC,
  }));

  assert.equal(response.status, 500);
  const payload = await response.json();
  assert.match(payload.error, /余额已退回/);
  db.assertDone();
});

test('withdraw correctly refunds total amount on network failure', async () => {
  const initData = await createTelegramInitData();
  const normalizedWallet = normalizeTonAddress(TON_ADDRESS);
  const db = new MockDB([
    { queryIncludes: 'FROM bound_wallets', first: { user_id: '123456' } },
    { queryIncludes: 'UPDATE users SET balance = balance - ?', run: { meta: { changes: 1 } } },
    { queryIncludes: "INSERT INTO withdrawals (user_id, amount, actual_amount, wallet_address, status, fee, created_at) VALUES (?, ?, ?, ?, 'processing', ?, datetime('now'))", first: { id: 101 } },
    { queryIncludes: 'UPDATE users SET balance = balance + ?', run: { meta: { changes: 1 } } },
    { queryIncludes: "UPDATE withdrawals SET status = 'refunded'", run: { meta: { changes: 1 } } },
  ]);

  const response = await withdrawPost(buildPostContext('/api/withdraw', initData, {
    wallet_address: normalizedWallet,
    amount: 1,
  }, {
    BOT_TOKEN,
    DB: db,
    HOT_WALLET_MNEMONIC: 'word '.repeat(24).trim(),
  }));

  assert.equal(response.status, 500);
  const payload = await response.json();
  assert.match(payload.error, /余额已退回/);
  db.assertDone();
});

test('withdraw marks withdrawal failed when refund itself fails', async () => {
  const initData = await createTelegramInitData();
  const normalizedWallet = normalizeTonAddress(TON_ADDRESS);
  const db = new MockDB([
    { queryIncludes: 'FROM bound_wallets', first: { user_id: '123456' } },
    { queryIncludes: 'UPDATE users SET balance = balance - ?', run: { meta: { changes: 1 } } },
    { queryIncludes: "INSERT INTO withdrawals (user_id, amount, actual_amount, wallet_address, status, fee, created_at) VALUES (?, ?, ?, ?, 'processing', ?, datetime('now'))", first: { id: 99 } },
    { queryIncludes: 'UPDATE users SET balance = balance + ?', error: new Error('refund update failed') },
    { queryIncludes: "UPDATE withdrawals SET status = 'failed'", run: { meta: { changes: 1 } } },
  ]);

  const response = await withdrawPost(buildPostContext('/api/withdraw', initData, {
    wallet_address: normalizedWallet,
    amount: 1,
  }, {
    BOT_TOKEN,
    DB: db,
    HOT_WALLET_MNEMONIC: BROKEN_TRIMMABLE_MNEMONIC,
  }));

  assert.equal(response.status, 500);
  const payload = await response.json();
  assert.match(payload.error, /余额已退回/);
  db.assertDone();
});

test('verify-payment blocks upgrading devices that do not belong to current user', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'FROM transactions', first: null },
    { queryIncludes: 'FROM devices', first: { user_id: 'someone-else', tier: 'Basic', hashrate: 1 } },
  ]);

  const mockedFetch = async () => new Response(JSON.stringify({ result: [] }), { status: 200 });

  const response = await withMockedFetch(mockedFetch as typeof fetch, async () =>
    verifyPaymentPost(buildPostContext('/api/verify-payment', initData, {
      boc: 'a'.repeat(64),
      user_id: '123456',
      device_id: 7,
    }, {
      BOT_TOKEN,
      DB: db,
    }))
  );

  assert.equal(response.status, 403);
  const payload = await response.json();
  assert.match(payload.error, /无权升级该设备/);
  db.assertDone();
});

test('verify-payment rejects duplicate transaction hash before device upgrade', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'FROM transactions', first: { id: 1 } },
  ]);

  const mockedFetch = async () => new Response(JSON.stringify({ result: [] }), { status: 200 });

  const response = await withMockedFetch(mockedFetch as typeof fetch, async () =>
    verifyPaymentPost(buildPostContext('/api/verify-payment', initData, {
      boc: 'b'.repeat(64),
      user_id: '123456',
      device_id: 7,
    }, {
      BOT_TOKEN,
      DB: db,
    }))
  );

  assert.equal(response.status, 400);
  const payload = await response.json();
  assert.match(payload.error, /该交易已被使用/);
  db.assertDone();
});

test('verify-payment rejects upgrading an already Pro device', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'FROM transactions', first: null },
    { queryIncludes: 'FROM devices', first: { user_id: '123456', tier: 'Pro', hashrate: 5 } },
  ]);

  const mockedFetch = async () => new Response(JSON.stringify({ result: [] }), { status: 200 });

  const response = await withMockedFetch(mockedFetch as typeof fetch, async () =>
    verifyPaymentPost(buildPostContext('/api/verify-payment', initData, {
      boc: 'd'.repeat(64),
      user_id: '123456',
      device_id: 7,
    }, {
      BOT_TOKEN,
      DB: db,
    }))
  );

  assert.equal(response.status, 400);
  const payload = await response.json();
  assert.match(payload.error, /已是 PRO/);
  db.assertDone();
});

test('verify-payment successful path verifies on-chain, records transaction, and upgrades device', async () => {
  const initData = await createTelegramInitData();
  const txHash = 'g'.repeat(64);
  const deviceId = 7;
  const userId = '123456';
  
  const mockedFetch = async () =>
    new Response(JSON.stringify({
      result: [
        {
          hash: txHash,
          utime: Math.floor(Date.now() / 1000),
          in_msg: {
            value: '10000000',
            message: `DEPIN_DEVICE_PRO_${userId}_${deviceId}`,
          },
        },
      ],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  const db = new MockDB([
    { queryIncludes: 'FROM transactions', first: null },
    { queryIncludes: 'FROM devices', first: { user_id: userId, tier: 'Basic', hashrate: 1 } },
    { queryIncludes: 'BEGIN', run: { meta: {} } },
    { queryIncludes: 'INSERT INTO transactions', run: { meta: { changes: 1 } } },
    { queryIncludes: 'UPDATE devices', run: { meta: { changes: 1 } } },
    { queryIncludes: 'COMMIT', run: { meta: {} } },
  ]);

  const response = await withMockedFetch(mockedFetch as typeof fetch, async () => 
    verifyPaymentPost(buildPostContext('/api/verify-payment', initData, {
      boc: txHash,
      user_id: userId,
      device_id: deviceId,
    }, {
      BOT_TOKEN,
      DB: db,
    }))
  );

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  db.assertDone();
});

test('claim rejects concurrent requests when claim lock is already held', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'DELETE FROM claim_locks', run: { meta: { changes: 0 } } },
    { queryIncludes: 'INSERT OR IGNORE INTO claim_locks', run: { meta: { changes: 0 } } },
  ]);

  const response = await claimPost(buildPostContext('/api/claim', initData, {
    userAddress: TON_ADDRESS,
  }, {
    BOT_TOKEN,
    DB: db,
    WITHDRAW_MNEMONIC: 'word '.repeat(24).trim(),
  }));

  assert.equal(response.status, 429);
  const payload = await response.json();
  assert.match(payload.error, /处理中/);
  db.assertDone();
});

test('claim enforces membership claim cadence based on the last successful claim', async () => {
  const initData = await createTelegramInitData();
  const recentClaimAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'FROM cache_store', first: { value: recentClaimAt } },
  ]);

  const response = await claimPost(buildPostContext('/api/claim', initData, {
    userAddress: TON_ADDRESS,
  }, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 429);
  const payload = await response.json();
  assert.match(payload.error, /提现间隔为 24 小时/);
  assert.ok(payload.next_claim_available_at);
  db.assertDone();
});

test('claim restores earnings when chain transfer setup fails after zeroing balance', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'FROM cache_store', first: null },
    { queryIncludes: 'DELETE FROM claim_locks', run: { meta: { changes: 0 } } },
    { queryIncludes: 'INSERT OR IGNORE INTO claim_locks', run: { meta: { changes: 1 } } },
    { queryIncludes: 'SELECT SUM(earnings) as total FROM devices', all: { results: [{ total: 12.5 }] } },
    { queryIncludes: 'DELETE FROM claim_locks WHERE user_id = ?', run: { meta: { changes: 1 } } },
  ]);

  const response = await claimPost(buildPostContext('/api/claim', initData, {
    userAddress: TON_ADDRESS,
  }, {
    BOT_TOKEN,
    DB: db,
    WITHDRAW_MNEMONIC: BROKEN_SPLIT_MNEMONIC,
  }));

  assert.equal(response.status, 500);
  const payload = await response.json();
  assert.match(payload.error, /操作失败/);
  db.assertDone();
});

test('upgrade rejects duplicate transaction hash after on-chain verification', async () => {
  const initData = await createTelegramInitData();
  const txHash = 'c'.repeat(64);
  const mockedFetch = async () =>
    new Response(JSON.stringify({
      result: [
        {
          hash: txHash,
          utime: Math.floor(Date.now() / 1000),
          in_msg: {
            value: '10000000',
            message: 'DEPIN_PRO_123456',
          },
        },
      ],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  const db = new MockDB([
    { queryIncludes: 'FROM transactions', first: { id: 5 } },
  ]);

  const upgradeContext: Parameters<typeof upgradePost>[0] = buildPostContext('/api/upgrade', initData, {
    tg_id: '123456',
    transaction_boc: txHash,
    amount: '10000000',
  }, {
    BOT_TOKEN,
    DB: db,
    RECEIVER_WALLET: TON_ADDRESS,
    TON_API_KEY: '',
  }) as Parameters<typeof upgradePost>[0];

  const response = await withMockedFetch(mockedFetch as typeof fetch, async () => upgradePost(upgradeContext));

  assert.equal(response.status, 400);
  const payload = await response.json();
  assert.match(payload.error, /该交易已被使用/);
  db.assertDone();
});

test('upgrade skips second-level commission when that inviter has no PRO referral depth', async () => {
  const initData = await createTelegramInitData();
  const txHash = 'f'.repeat(64);
  const mockedFetch = async () =>
    new Response(JSON.stringify({
      result: [
        {
          hash: txHash,
          utime: Math.floor(Date.now() / 1000),
          in_msg: {
            value: '10000000',
            message: 'DEPIN_PRO_123456',
          },
        },
      ],
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  const db = new MockDB([
    { queryIncludes: 'FROM transactions', first: null },
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'INSERT INTO transactions', run: { meta: { changes: 1 } } },
    { queryIncludes: 'UPDATE users SET is_pro = 1', run: { meta: { changes: 1 } } },
    { queryIncludes: 'SELECT inviter_id FROM referrals', first: { inviter_id: '654321' } },
    { queryIncludes: 'SELECT inviter_id FROM referrals', first: { inviter_id: '777777' } },
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: 'UPDATE users SET balance = balance + ?', run: { meta: { changes: 1 } } },
    { queryIncludes: 'INSERT INTO commission_logs', run: { meta: { changes: 1 } } },
  ]);

  const upgradeContext: Parameters<typeof upgradePost>[0] = buildPostContext('/api/upgrade', initData, {
    tg_id: '123456',
    transaction_boc: txHash,
    amount: '10000000',
  }, {
    BOT_TOKEN,
    DB: db,
    RECEIVER_WALLET: TON_ADDRESS,
    TON_API_KEY: '',
  }) as Parameters<typeof upgradePost>[0];

  const response = await withMockedFetch(mockedFetch as typeof fetch, async () => upgradePost(upgradeContext));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.success, true);
  db.assertDone();
});

test('upgrade rejects mismatched payment amount before any chain verification', async () => {
  const initData = await createTelegramInitData();
  const response = await upgradePost(buildPostContext('/api/upgrade', initData, {
    tg_id: '123456',
    transaction_boc: 'e'.repeat(64),
    amount: '999',
  }, {
    BOT_TOKEN,
    DB: new MockDB([]),
    RECEIVER_WALLET: TON_ADDRESS,
    TON_API_KEY: '',
  }) as Parameters<typeof upgradePost>[0]);

  assert.equal(response.status, 400);
  const payload = await response.json();
  assert.match(payload.error, /支付金额不匹配/);
});

test('upgrade rejects mismatched Telegram user before any chain verification', async () => {
  const initData = await createTelegramInitData('123456');
  const response = await upgradePost(buildPostContext('/api/upgrade', initData, {
    tg_id: '654321',
    transaction_boc: 'e'.repeat(64),
    amount: '10000000',
  }, {
    BOT_TOKEN,
    DB: new MockDB([]),
    RECEIVER_WALLET: TON_ADDRESS,
    TON_API_KEY: '',
  }) as Parameters<typeof upgradePost>[0]);

  assert.equal(response.status, 403);
  const payload = await response.json();
  assert.match(payload.error, /用户不匹配/);
});

test('add-device blocks creating another main device for the same account', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'FROM bound_wallets', first: { user_id: '123456' } },
    { queryIncludes: 'FROM devices', first: { id: 99 } },
  ]);

  const response = await addDevicePost(buildPostContext('/api/add-device', initData, {
    device_name: 'My Rig',
  }, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 400);
  const payload = await response.json();
  assert.match(payload.error, /仅允许激活 1 台主设备/);
  db.assertDone();
});

test('add-device rejects activation when no wallet is bound', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'FROM bound_wallets', first: null },
  ]);

  const response = await addDevicePost(buildPostContext('/api/add-device', initData, {
    device_name: 'My Rig',
  }, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 400);
  const payload = await response.json();
  assert.match(payload.error, /请先绑定钱包/);
  db.assertDone();
});

test('add-device rejects blank and overlong device names', async () => {
  const initData = await createTelegramInitData();

  const blankResponse = await addDevicePost(buildPostContext('/api/add-device', initData, {
    device_name: '   ',
  }, {
    BOT_TOKEN,
    DB: new MockDB([]),
  }));

  assert.equal(blankResponse.status, 400);
  const blankPayload = await blankResponse.json();
  assert.match(blankPayload.error, /不能为空/);

  const longResponse = await addDevicePost(buildPostContext('/api/add-device', initData, {
    device_name: 'x'.repeat(65),
  }, {
    BOT_TOKEN,
    DB: new MockDB([]),
  }));

  assert.equal(longResponse.status, 400);
  const longPayload = await longResponse.json();
  assert.match(longPayload.error, /不能超过 64/);
});

test('stats returns wallet from bound_wallets and supports tg_id lookup', async () => {
  const initData = await createTelegramInitData();
  const recentClaimAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const db = new MockDB([
    { queryIncludes: 'SELECT balance, is_pro FROM users', first: { balance: 3.5, is_pro: 1 } },
    { queryIncludes: 'FROM bound_wallets', first: { wallet_address: TON_ADDRESS } },
    { queryIncludes: 'FROM cache_store', first: { value: recentClaimAt } },
    { queryIncludes: 'FROM commission_logs', first: { total: 1.2 } },
    { queryIncludes: 'FROM earnings_log', first: { total_referral: 0.5 } },
    { queryIncludes: 'SELECT * FROM devices', all: { results: [{ id: 1, user_id: '123456' }] } },
    { queryIncludes: 'FROM referrals r', all: { results: [{ invitee_count: 4 }] } },
    { queryIncludes: 'FROM referrals r\n      JOIN users u', first: { count: 2 } },
  ]);

  const response = await statsRequest(buildGetContext('/api/stats', initData, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.balance, 3.5);
  assert.equal(payload.is_pro, true);
  assert.equal(payload.membership?.tier, 'pro');
  assert.equal(payload.claim_available_now, false);
  assert.ok(payload.next_claim_available_at);
  assert.equal(payload.ton_wallet_address, TON_ADDRESS);
  assert.equal(payload.pro_referrals, 2);
  assert.equal(payload.team.invitee_count, 4);
  db.assertDone();
});

test('membership-status exposes shared membership policy for the current user', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 1 } },
  ]);

  const response = await membershipStatusGet(buildGetContext('/api/membership-status', initData, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.tier, 'pro');
  assert.equal(payload.membership.displayName, 'PRO');
  assert.equal(payload.membership.capabilities.dailyTaskLimit, 10);
  db.assertDone();
});

test('wallet-info returns the latest bound wallet address', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'FROM bound_wallets', first: { wallet_address: TON_ADDRESS } },
  ]);

  const response = await walletInfoGet(buildGetContext('/api/wallet-info', initData, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.wallet_address, TON_ADDRESS);
  db.assertDone();
});

test('user-stats returns commission aggregates and compatible user lookup', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT balance, username, is_pro FROM users', first: { balance: 8, username: 'tester', is_pro: 1 } },
    { queryIncludes: 'SELECT invitee_id FROM referrals', all: { results: [{ invitee_id: '11' }, { invitee_id: '22' }] } },
    { queryIncludes: 'FROM users\n         WHERE is_pro = 1', first: { count: 1 } },
    { queryIncludes: 'FROM commission_logs WHERE to_user_id = ?', first: { total_commissions: 6, total_commission_amount: 0.025 } },
  ]);

  const response = await userStatsGet(buildGetContext('/api/user-stats', initData, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.commission_balance, 8);
  assert.equal(payload.pro_referrals, 1);
  assert.equal(payload.total_commissions, 6);
  assert.equal(payload.total_commission_amount, 0.025);
  assert.equal(payload.eligible_referral_levels, 2);
  assert.equal(payload.second_level_referral_enabled, true);
  db.assertDone();
});

test('leaderboard ignores corrupted cache and rebuilds from source tables', async () => {
  const initData = await createTelegramInitData();
  const db = new MockDB([
    { queryIncludes: 'SELECT is_pro FROM users', first: { is_pro: 0 } },
    { queryIncludes: "SELECT value FROM cache_store WHERE key = 'leaderboard'", all: { results: [{ value: '{bad json' }] } },
    {
      queryIncludes: 'SUM(COALESCE(d.hashrate, d.mining_power, 0)) as total_hashrate',
      all: { results: [{ user_id: '123456', username: 'tester', total_hashrate: 5, device_count: 1 }] },
    },
    {
      queryIncludes: "INSERT OR REPLACE INTO cache_store",
      run: { meta: { changes: 1 } },
    },
    {
      queryIncludes: 'ROW_NUMBER() OVER (',
      all: { results: [{ rank: 1 }] },
    },
  ]);

  const response = await leaderboardGet(buildGetContext('/api/leaderboard', initData, {
    BOT_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.leaderboard.length, 1);
  assert.equal(payload.leaderboard[0].display_name, 'tester');
  assert.equal(payload.leaderboard[0].is_featured, false);
  assert.equal(payload.my_rank, 1);
  assert.equal(payload.membership.tier, 'free');
  db.assertDone();
});

test('admin metrics overview reports membership conversion and perk usage', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'COUNT(*) as total_users',
      first: { total_users: 20, pro_users: 5, free_users: 15 },
    },
    {
      queryIncludes: 'COUNT(*) as total_tasks',
      first: { total_tasks: 6, claimable_tasks: 4, average_reward_hashrate: 0.75 },
    },
    {
      queryIncludes: 'COUNT(*) as total_completions',
      first: { total_completions: 120, completions_today: 9 },
    },
    {
      queryIncludes: 'pro_completed_today',
      first: { pro_completed_today: 4, free_completed_today: 5 },
    },
    {
      queryIncludes: "key LIKE 'claim_cadence:%'",
      first: { tracked_users: 7 },
    },
  ]);

  const response = await adminMetricsOverviewGet(buildAdminGetContext('/api/admin/metrics-overview', {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.users.pro_conversion_rate, 0.25);
  assert.equal(payload.tasks.claimable_now, 4);
  assert.equal(payload.tasks.completions.today_by_tier.pro, 4);
  assert.equal(payload.perk_usage.claim_cadence_tracked_users, 7);
  assert.equal(payload.membership_policy.pro.claim_cadence_hours, 12);
  db.assertDone();
});

test('admin metrics growth reports referral, wallet, task, and activity funnels', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'COUNT(*) as total_users',
      first: { total_users: 20, pro_users: 5, free_users: 15 },
    },
    {
      queryIncludes: 'COUNT(*) as total_referrals',
      first: { total_referrals: 8, referrals_today: 3 },
    },
    {
      queryIncludes: 'COUNT(*) as total_bound_wallets',
      first: { total_bound_wallets: 12, wallets_bound_today: 2 },
    },
    {
      queryIncludes: 'COUNT(*) as total_task_completions',
      first: { total_task_completions: 40, task_completions_today: 6, users_with_task_completion: 9 },
    },
    {
      queryIncludes: 'COUNT(DISTINCT user_id) as active_device_users',
      first: { active_device_users: 7, active_devices: 11 },
    },
    {
      queryIncludes: "key LIKE 'claim_cadence:%'",
      first: { claim_cadence_tracked_users: 4 },
    },
  ]);

  const response = await adminMetricsGrowthGet(buildAdminGetContext('/api/admin/metrics-growth', {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.users.pro_conversion_rate, 0.25);
  assert.equal(payload.referrals.referral_coverage_rate, 0.4);
  assert.equal(payload.wallets.wallet_binding_rate, 0.6);
  assert.equal(payload.tasks.completions_today, 6);
  assert.equal(payload.activity.active_devices, 11);
  db.assertDone();
});

test('admin metrics finance reports revenue, withdrawals, commissions, and exposure', async () => {
  const db = new MockDB([
    {
      queryIncludes: 'confirmed_upgrade_transactions',
      first: { confirmed_upgrade_transactions: 6, confirmed_upgrade_revenue: 0.06 },
    },
    {
      queryIncludes: 'COUNT(*) as total_withdrawals',
      first: {
        total_withdrawals: 10,
        pending_withdrawals: 2,
        completed_withdrawals: 5,
        failed_withdrawals: 1,
        refunded_withdrawals: 2,
        gross_withdraw_amount: 14.5,
        actual_withdraw_amount: 13.8,
        total_withdraw_fees: 0.7,
      },
    },
    {
      queryIncludes: 'COUNT(*) as total_commission_events',
      first: { total_commission_events: 9, total_commission_amount: 0.021 },
    },
    {
      queryIncludes: 'SUM(balance)',
      first: { total_user_balance: 18.5 },
    },
    {
      queryIncludes: 'SUM(earnings)',
      first: { total_unclaimed_device_earnings: 7.25 },
    },
    {
      queryIncludes: 'withdrawal_reconciliation_queue',
      first: { total: 0 },
    },
    {
      queryIncludes: "type = 'claim' AND status = 'stale_failed'",
      first: { total: 0 },
    },
    {
      queryIncludes: "settlement_log",
      first: { total: 0 },
    },
    {
      queryIncludes: "settlement_log",
      first: { total: 0 },
    },
  ]);

  const response = await adminMetricsFinanceGet(buildAdminGetContext('/api/admin/metrics-finance', {
    ADMIN_API_TOKEN,
    DB: db,
  }));

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.revenue.confirmed_upgrade_transactions, 6);
  assert.equal(payload.withdrawals.pending, 2);
  assert.equal(payload.commissions.total_events, 9);
  assert.equal(payload.liabilities.total_exposure, 25.75);
  db.assertDone();
});

test('normalizeTonAddress canonicalizes equivalent TON address forms', () => {
  const bounceable = Address.parse(TON_ADDRESS).toString({
    urlSafe: true,
    bounceable: true,
    testOnly: false,
  });

  assert.equal(normalizeTonAddress(bounceable), normalizeTonAddress(TON_ADDRESS));
});
