import { noStoreJsonResponse, unknownErrorToResponse } from './utils/http';
import { getClaimAvailability, getMembershipStatusFromUser } from './utils/membership';
import { requireTelegramUser } from './utils/telegram';
import { getLatestBoundWallet, findUserByExternalId } from './utils/user';

export async function onRequest(context: any) {
  const { env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);
    const userInfo = await findUserByExternalId(env.DB, user_id, 'balance, is_pro');
    const boundWallet = await getLatestBoundWallet(env.DB, user_id);
    const membership = getMembershipStatusFromUser(userInfo);
    const claimAvailability = await getClaimAvailability(env.DB, user_id, membership);
    
    const commissionResult = await env.DB.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM commission_logs WHERE to_user_id = ?").bind(user_id).first();

    const referralResult = await env.DB.prepare("SELECT COALESCE(SUM(amount), 0) as total_referral FROM earnings_log WHERE user_id = ? AND type = 'referral_reward'").bind(user_id).first();

    const { results } = await env.DB.prepare("SELECT * FROM devices WHERE user_id = ? ORDER BY id DESC").bind(user_id).all();

    const teamResult = await env.DB.prepare(`
      SELECT COUNT(*) as invitee_count
      FROM referrals r
      WHERE r.inviter_id = ?
    `).bind(user_id).all();

    const proReferralsResult = await env.DB.prepare(`
      SELECT COUNT(*) as count
      FROM referrals r
      JOIN users u ON u.id = (
        SELECT id FROM users WHERE tg_id = r.invitee_id
        UNION ALL
        SELECT id FROM users WHERE CAST(id AS TEXT) = r.invitee_id AND tg_id != r.invitee_id
        LIMIT 1
      )
      WHERE r.inviter_id = ? AND COALESCE(u.is_pro, 0) = 1
    `).bind(user_id).first();

    const teamStats = {
      invitee_count: (teamResult.results[0] as any)?.invitee_count || 0,
      total_contributed: referralResult?.total_referral || 0
    };

    return noStoreJsonResponse({
      devices: results,
      team: teamStats,
      balance: userInfo?.balance || 0,
      is_pro: userInfo?.is_pro === 1 || userInfo?.is_pro === '1' || userInfo?.is_pro === true,
      membership,
      claim_available_now: claimAvailability.claimAvailableNow,
      last_claim_at: claimAvailability.lastClaimAt,
      next_claim_available_at: claimAvailability.nextClaimAvailableAt,
      ton_wallet_address: boundWallet,
      pro_referrals: proReferralsResult?.count || 0,
      total_commissions: commissionResult?.total || 0,
      total_referral: referralResult?.total_referral || 0
    });
  } catch (err: any) {
    return unknownErrorToResponse(err);
  }
}
