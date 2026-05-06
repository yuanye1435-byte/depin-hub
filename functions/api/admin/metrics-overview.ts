import { noStoreJsonResponse, unknownErrorToResponse } from '../utils/http';
import { authorizeAdminRequest } from '../utils/admin';
import { getMembershipStatusForTier } from '../utils/membership';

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
    const freeMembership = getMembershipStatusForTier('free');
    const proMembership = getMembershipStatusForTier('pro');

    const usersSummary = await env.DB.prepare(`
      SELECT
        COUNT(*) as total_users,
        SUM(CASE WHEN COALESCE(is_pro, 0) = 1 THEN 1 ELSE 0 END) as pro_users,
        SUM(CASE WHEN COALESCE(is_pro, 0) = 0 THEN 1 ELSE 0 END) as free_users
      FROM users
    `).first();

    const taskSummary = await env.DB.prepare(`
      SELECT
        COUNT(*) as total_tasks,
        SUM(CASE WHEN type = 'internal' AND COALESCE(link, '') = '' THEN 1 ELSE 0 END) as claimable_tasks,
        AVG(COALESCE(reward_hashrate, 0)) as average_reward_hashrate
      FROM tasks
    `).first();

    const completionSummary = await env.DB.prepare(`
      SELECT
        COUNT(*) as total_completions,
        SUM(CASE WHEN date(completed_at) = date('now') THEN 1 ELSE 0 END) as completions_today
      FROM user_tasks
    `).first();

    const completionByTier = await env.DB.prepare(`
      SELECT
        SUM(CASE WHEN COALESCE(u.is_pro, 0) = 1 THEN 1 ELSE 0 END) as pro_completed_today,
        SUM(CASE WHEN COALESCE(u.is_pro, 0) = 0 THEN 1 ELSE 0 END) as free_completed_today
      FROM user_tasks ut
      LEFT JOIN users u ON u.id = (
        SELECT id FROM users WHERE tg_id = ut.user_id
        UNION ALL
        SELECT id FROM users WHERE CAST(id AS TEXT) = ut.user_id AND tg_id != ut.user_id
        LIMIT 1
      )
      WHERE date(ut.completed_at) = date('now')
    `).first();

    const claimCadenceSummary = await env.DB.prepare(`
      SELECT COUNT(*) as tracked_users
      FROM cache_store
      WHERE key LIKE 'claim_cadence:%'
    `).first();

    const totalUsers = toNumber(usersSummary?.total_users);
    const proUsers = toNumber(usersSummary?.pro_users);
    const freeUsers = toNumber(usersSummary?.free_users);

    return noStoreJsonResponse({
      users: {
        total: totalUsers,
        free: freeUsers,
        pro: proUsers,
        pro_conversion_rate: toRate(proUsers, totalUsers),
      },
      tasks: {
        total: toNumber(taskSummary?.total_tasks),
        claimable_now: toNumber(taskSummary?.claimable_tasks),
        average_reward_hashrate: Number(toNumber(taskSummary?.average_reward_hashrate).toFixed(4)),
        completions: {
          total: toNumber(completionSummary?.total_completions),
          today: toNumber(completionSummary?.completions_today),
          today_by_tier: {
            free: toNumber(completionByTier?.free_completed_today),
            pro: toNumber(completionByTier?.pro_completed_today),
          },
        },
      },
      perk_usage: {
        boosted_task_quota_users: proUsers,
        featured_leaderboard_users: proUsers,
        second_level_referral_eligible_users: proUsers,
        preferred_withdrawal_users: proUsers,
        claim_cadence_tracked_users: toNumber(claimCadenceSummary?.tracked_users),
      },
      membership_policy: {
        free: {
          tier: freeMembership.tier,
          daily_task_limit: freeMembership.capabilities.dailyTaskLimit,
          claim_cadence_hours: freeMembership.capabilities.claimCadenceHours,
          referral_depth: freeMembership.capabilities.referralDepth,
        },
        pro: {
          tier: proMembership.tier,
          daily_task_limit: proMembership.capabilities.dailyTaskLimit,
          claim_cadence_hours: proMembership.capabilities.claimCadenceHours,
          referral_depth: proMembership.capabilities.referralDepth,
        },
      },
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}
