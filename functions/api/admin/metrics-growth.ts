import { noStoreJsonResponse, unknownErrorToResponse } from '../utils/http';
import { authorizeAdminRequest } from '../utils/admin';

function toNumber(value: unknown): number {
  return Number(value || 0);
}

function toRate(part: number, total: number): number {
  if (total <= 0) {
    return 0;
  }

  return Number((part / total).toFixed(4));
}

export async function onRequestGet(context: any) {
  const { request, env } = context;
  const unauthorized = authorizeAdminRequest(request, env);
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const usersSummary = await env.DB.prepare(`
      SELECT
        COUNT(*) as total_users,
        SUM(CASE WHEN COALESCE(is_pro, 0) = 1 THEN 1 ELSE 0 END) as pro_users,
        SUM(CASE WHEN COALESCE(is_pro, 0) = 0 THEN 1 ELSE 0 END) as free_users
      FROM users
    `).first();

    const referralSummary = await env.DB.prepare(`
      SELECT
        COUNT(*) as total_referrals,
        SUM(CASE WHEN date(created_at) = date('now') THEN 1 ELSE 0 END) as referrals_today
      FROM referrals
    `).first();

    const walletSummary = await env.DB.prepare(`
      SELECT
        COUNT(*) as total_bound_wallets,
        SUM(CASE WHEN date(created_at) = date('now') THEN 1 ELSE 0 END) as wallets_bound_today
      FROM bound_wallets
    `).first();

    const completionSummary = await env.DB.prepare(`
      SELECT
        COUNT(*) as total_task_completions,
        SUM(CASE WHEN date(completed_at) = date('now') THEN 1 ELSE 0 END) as task_completions_today,
        COUNT(DISTINCT user_id) as users_with_task_completion
      FROM user_tasks
    `).first();

    const activeGrowthSummary = await env.DB.prepare(`
      SELECT
        COUNT(DISTINCT user_id) as active_device_users,
        COUNT(*) as active_devices
      FROM devices
      WHERE status IN ('online', 'active')
    `).first();

    const claimCadenceSummary = await env.DB.prepare(`
      SELECT COUNT(*) as claim_cadence_tracked_users
      FROM cache_store
      WHERE key LIKE 'claim_cadence:%'
    `).first();

    const totalUsers = toNumber(usersSummary?.total_users);
    const proUsers = toNumber(usersSummary?.pro_users);
    const freeUsers = toNumber(usersSummary?.free_users);
    const totalReferrals = toNumber(referralSummary?.total_referrals);
    const totalWallets = toNumber(walletSummary?.total_bound_wallets);

    return noStoreJsonResponse({
      users: {
        total: totalUsers,
        free: freeUsers,
        pro: proUsers,
        pro_conversion_rate: toRate(proUsers, totalUsers),
      },
      referrals: {
        total: totalReferrals,
        today: toNumber(referralSummary?.referrals_today),
        referral_coverage_rate: toRate(totalReferrals, totalUsers),
      },
      wallets: {
        total_bound: totalWallets,
        bound_today: toNumber(walletSummary?.wallets_bound_today),
        wallet_binding_rate: toRate(totalWallets, totalUsers),
      },
      tasks: {
        total_completions: toNumber(completionSummary?.total_task_completions),
        completions_today: toNumber(completionSummary?.task_completions_today),
        users_with_completion: toNumber(completionSummary?.users_with_task_completion),
      },
      activity: {
        active_device_users: toNumber(activeGrowthSummary?.active_device_users),
        active_devices: toNumber(activeGrowthSummary?.active_devices),
        claim_cadence_tracked_users: toNumber(claimCadenceSummary?.claim_cadence_tracked_users),
      },
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}
