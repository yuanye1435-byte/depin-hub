import { noStoreJsonResponse, unknownErrorToResponse } from '../utils/http';
import { authorizeAdminRequest } from '../utils/admin';

function toNumber(value: unknown): number {
  return Number(value || 0);
}

export async function onRequestGet(context: any) {
  const { request, env } = context;
  const unauthorized = authorizeAdminRequest(request, env);
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const upgradeRevenue = await env.DB.prepare(`
      SELECT
        COUNT(*) as confirmed_upgrade_transactions,
        COALESCE(SUM(amount), 0) as confirmed_upgrade_revenue
      FROM transactions
      WHERE type = 'upgrade' AND status = 'confirmed'
    `).first();

    const withdrawalSummary = await env.DB.prepare(`
      SELECT
        COUNT(*) as total_withdrawals,
        SUM(CASE WHEN status IN ('pending', 'processing') THEN 1 ELSE 0 END) as pending_withdrawals,
        SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END) as processing_withdrawals,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed_withdrawals,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed_withdrawals,
        SUM(CASE WHEN status = 'refunded' THEN 1 ELSE 0 END) as refunded_withdrawals,
        COALESCE(SUM(amount), 0) as gross_withdraw_amount,
        COALESCE(SUM(actual_amount), 0) as actual_withdraw_amount,
        COALESCE(SUM(fee), 0) as total_withdraw_fees
      FROM withdrawals
    `).first();

    const commissionSummary = await env.DB.prepare(`
      SELECT
        COUNT(*) as total_commission_events,
        COALESCE(SUM(amount), 0) as total_commission_amount
      FROM commission_logs
    `).first();

    const balanceLiability = await env.DB.prepare(`
      SELECT COALESCE(SUM(balance), 0) as total_user_balance
      FROM users
    `).first();

    const deviceLiability = await env.DB.prepare(`
      SELECT COALESCE(SUM(earnings), 0) as total_unclaimed_device_earnings
      FROM devices
    `).first();

    const withdrawReconciliationPending = await env.DB.prepare(`
      SELECT COUNT(*) as total
      FROM withdrawal_reconciliation_queue
      WHERE status = 'pending_review'
    `).first();

    const claimStaleFailed = await env.DB.prepare(`
      SELECT COUNT(*) as total
      FROM transactions
      WHERE type = 'claim' AND status = 'stale_failed'
    `).first();

    const settlementPending = await env.DB.prepare(`
      SELECT COUNT(*) as total
      FROM settlement_log
      WHERE status = 'pending'
    `).first();

    const settlementStaleFailed = await env.DB.prepare(`
      SELECT COUNT(*) as total
      FROM settlement_log
      WHERE status = 'stale_failed'
    `).first();

    return noStoreJsonResponse({
      revenue: {
        confirmed_upgrade_transactions: toNumber(upgradeRevenue?.confirmed_upgrade_transactions),
        confirmed_upgrade_revenue: toNumber(upgradeRevenue?.confirmed_upgrade_revenue),
      },
      withdrawals: {
        total: toNumber(withdrawalSummary?.total_withdrawals),
        pending: toNumber(withdrawalSummary?.pending_withdrawals),
        processing: toNumber(withdrawalSummary?.processing_withdrawals),
        completed: toNumber(withdrawalSummary?.completed_withdrawals),
        failed: toNumber(withdrawalSummary?.failed_withdrawals),
        refunded: toNumber(withdrawalSummary?.refunded_withdrawals),
        gross_amount: toNumber(withdrawalSummary?.gross_withdraw_amount),
        actual_amount: toNumber(withdrawalSummary?.actual_withdraw_amount),
        fees: toNumber(withdrawalSummary?.total_withdraw_fees),
      },
      commissions: {
        total_events: toNumber(commissionSummary?.total_commission_events),
        total_amount: toNumber(commissionSummary?.total_commission_amount),
      },
      liabilities: {
        user_balances: toNumber(balanceLiability?.total_user_balance),
        unclaimed_device_earnings: toNumber(deviceLiability?.total_unclaimed_device_earnings),
        total_exposure: toNumber(balanceLiability?.total_user_balance) + toNumber(deviceLiability?.total_unclaimed_device_earnings),
      },
      anomalies: {
        withdraw_reconciliation_pending_review: toNumber(withdrawReconciliationPending?.total),
        claim_stale_failed: toNumber(claimStaleFailed?.total),
        settlement_pending: toNumber(settlementPending?.total),
        settlement_stale_failed: toNumber(settlementStaleFailed?.total),
      },
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}
