import { authorizeCronRequest } from './utils/cron';
import { noStoreJsonResponse, unknownErrorToResponse } from './utils/http';
import {
  recordAdminOperatorHistoryRepairRun,
  repairAdminOperatorHistoryDurableAudit,
} from './utils/admin-operator-history';

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function onRequestGet(context: any) {
  const { request, env } = context;

  const unauthorized = authorizeCronRequest(request, env);
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const repair = await repairAdminOperatorHistoryDurableAudit(env.DB);
    const repairRun = await recordAdminOperatorHistoryRepairRun(env.DB, {
      trigger: 'cron',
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
      trigger: 'cron',
      repair,
      repair_run: repairRun,
      message: repair.durable_supported
        ? `运营历史定向修复完成：尝试 ${repair.attempted} 条，补写 ${repair.repaired} 条，跳过 ${repair.skipped} 条${repair.failed ? `，失败 ${repair.failed} 条` : ''}`
        : '当前环境未启用 durable audit 存储，跳过运营历史修复',
    });
  } catch (err: unknown) {
    try {
      await recordAdminOperatorHistoryRepairRun(env.DB, {
        trigger: 'cron',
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
      // Preserve the original cron failure even if job-run persistence also fails.
    }
    return unknownErrorToResponse(err);
  }
}

export const onRequestPost = onRequestGet;
