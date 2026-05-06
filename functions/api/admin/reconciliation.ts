import { noStoreJsonResponse, unknownErrorToResponse } from '../utils/http';
import { authorizeAdminRequest } from '../utils/admin';

export async function onRequestGet(context: any) {
  const { request, env } = context;
  const unauthorized = authorizeAdminRequest(request, env);
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const reconcileQueue = await env.DB.prepare(`
      SELECT
        q.id,
        q.withdrawal_id,
        q.user_id,
        q.amount,
        q.error,
        q.status,
        q.created_at,
        w.status as withdrawal_status,
        w.wallet_address
      FROM withdrawal_reconciliation_queue q
      LEFT JOIN withdrawals w ON w.id = q.withdrawal_id
      WHERE q.status = 'pending_review'
      ORDER BY q.created_at DESC
      LIMIT 50
    `).all();

    const claimStaleFailed = await env.DB.prepare(`
      SELECT
        id,
        tx_hash,
        user_id,
        amount,
        status,
        created_at
      FROM transactions
      WHERE type = 'claim' AND status = 'stale_failed'
      ORDER BY created_at DESC
      LIMIT 50
    `).all();

    const settlementPending = await env.DB.prepare(`
      SELECT
        id,
        device_id,
        amount,
        tx_hash,
        status,
        created_at
      FROM settlement_log
      WHERE status = 'pending'
      ORDER BY created_at DESC
      LIMIT 50
    `).all();

    const settlementStaleFailed = await env.DB.prepare(`
      SELECT
        id,
        device_id,
        amount,
        tx_hash,
        status,
        created_at
      FROM settlement_log
      WHERE status = 'stale_failed'
      ORDER BY created_at DESC
      LIMIT 50
    `).all();

    const counts = {
      withdraw_reconciliation_pending_review: reconcileQueue.results?.length ?? 0,
      claim_stale_failed: claimStaleFailed.results?.length ?? 0,
      settlement_pending: settlementPending.results?.length ?? 0,
      settlement_stale_failed: settlementStaleFailed.results?.length ?? 0,
    };

    return noStoreJsonResponse({
      counts,
      withdrawal_reconciliation_queue: reconcileQueue.results ?? [],
      claim_stale_failed: claimStaleFailed.results ?? [],
      settlement_pending: settlementPending.results ?? [],
      settlement_stale_failed: settlementStaleFailed.results ?? [],
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}
