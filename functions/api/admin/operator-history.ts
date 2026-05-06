import { authorizeAdminRequest } from '../utils/admin';
import { noStoreJsonResponse, unknownErrorToResponse } from '../utils/http';
import {
  getAdminJobRuns,
  getAdminOperatorHistory,
  getAdminOperatorHistoryHealthSummary,
  getAdminOperatorHistoryRepairRuns,
  recordAdminOperatorHistoryRepairRun,
  repairAdminOperatorHistoryDurableAudit,
} from '../utils/admin-operator-history';

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function onRequestGet(context: any) {
  const { request, env } = context;
  const unauthorized = authorizeAdminRequest(request, env);
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const history = await getAdminOperatorHistory(env.DB);
    const health = await getAdminOperatorHistoryHealthSummary(env.DB);
    const [repairRuns, jobRuns] = await Promise.all([
      getAdminOperatorHistoryRepairRuns(env.DB),
      getAdminJobRuns(env.DB),
    ]);
    return noStoreJsonResponse({
      history,
      summary: {
        total_entries: history.length,
        by_kind: {
          approval: history.filter((entry) => entry.kind === 'approval').length,
          payout: history.filter((entry) => entry.kind === 'payout').length,
          budget_guard: history.filter((entry) => entry.kind === 'budget_guard').length,
          budget_alert_guard: history.filter((entry) => entry.kind === 'budget_alert_guard').length,
        },
        health,
        repair_runs: repairRuns,
        job_runs: jobRuns,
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
    const payload = await request.json().catch(() => ({}));
    const action = payload && typeof payload === 'object'
      ? (payload as { action?: unknown }).action
      : undefined;

    if (action !== 'repair_durable_audit') {
      return noStoreJsonResponse({
        success: false,
        error: 'unsupported_operator_history_action',
      }, { status: 400 });
    }

    const repair = await repairAdminOperatorHistoryDurableAudit(env.DB);
    const repairRun = await recordAdminOperatorHistoryRepairRun(env.DB, {
      trigger: 'admin',
      status: 'success',
      error_message: null,
      durable_supported: repair.durable_supported,
      attempted: repair.attempted,
      repaired: repair.repaired,
      skipped: repair.skipped,
      failed: repair.failed,
      latest_repaired_requested_at: repair.latest_repaired_requested_at,
    });
    return noStoreJsonResponse({
      success: true,
      action,
      repair,
      repair_run: repairRun,
      message: repair.durable_supported
        ? `运营历史修复完成：尝试 ${repair.attempted} 条，补写 ${repair.repaired} 条，跳过 ${repair.skipped} 条${repair.failed ? `，失败 ${repair.failed} 条` : ''}`
        : '当前环境未启用 durable audit 存储，无法执行修复',
    });
  } catch (err: unknown) {
    try {
      await recordAdminOperatorHistoryRepairRun(env.DB, {
        trigger: 'admin',
        status: 'error',
        error_message: getErrorMessage(err),
        durable_supported: typeof env?.DB?.exec === 'function',
        attempted: 0,
        repaired: 0,
        skipped: 0,
        failed: 0,
        latest_repaired_requested_at: null,
      });
    } catch {
      // Preserve the original request failure even if job-run persistence also fails.
    }
    return unknownErrorToResponse(err);
  }
}
