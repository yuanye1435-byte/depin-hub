import { authorizeCronRequest } from './utils/cron';
import { noStoreJsonResponse, unknownErrorToResponse } from './utils/http';
import {
  recordTaskPayoutPolicySyncFailure,
  runTaskBudgetGuardPolicySync,
} from './utils/task-payout';

type TaskBudgetSyncRow = {
  id: number | string;
  title: string;
  budget?: unknown;
  unit_price?: unknown;
  completion_count?: unknown;
};

export async function onRequestGet(context: any) {
  const { request, env } = context;

  const unauthorized = authorizeCronRequest(request, env);
  if (unauthorized) {
    return unauthorized;
  }

  try {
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

    const rows = (((result as any)?.results) || []) as TaskBudgetSyncRow[];
    const syncResult = await runTaskBudgetGuardPolicySync(env.DB, rows, {
      trigger: 'cron',
    });

    return noStoreJsonResponse({
      success: true,
      summary: syncResult.summary,
      audit_run: syncResult.audit_run,
      outcomes: syncResult.outcomes,
    });
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);

    try {
      await recordTaskPayoutPolicySyncFailure(env.DB, 'cron', errorMessage);
    } catch {
      // Ignore telemetry persistence failures and return the original policy error.
    }

    return unknownErrorToResponse(err);
  }
}

export const onRequestPost = onRequestGet;
