import { jsonResponse, unknownErrorToResponse } from './utils/http';
import { getMembershipStatusFromUser } from './utils/membership';
import { requireTelegramUser } from './utils/telegram';
import { findUserByExternalId } from './utils/user';

export async function onRequestGet(context: any) {
  const { env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);
    const userInfo = await findUserByExternalId(env.DB, user_id, 'balance, username, is_pro');
    const membership = getMembershipStatusFromUser(userInfo);

    const commissionBalance = userInfo?.balance || 0;

    const { results: referrals } = await env.DB.prepare(
      "SELECT invitee_id FROM referrals WHERE inviter_id = ?"
    ).bind(user_id).all();

    let proReferralsCount = 0;
    if (referrals && referrals.length > 0) {
      const inviteeIds = (referrals as any[]).map(r => r.invitee_id);
      const placeholders = inviteeIds.map(() => '?').join(',');
      
      const proCount = await env.DB.prepare(
        `SELECT COUNT(*) as count
         FROM users
         WHERE is_pro = 1
           AND (tg_id IN (${placeholders}) OR CAST(id AS TEXT) IN (${placeholders}))`
      ).bind(...inviteeIds, ...inviteeIds).first();
      
      proReferralsCount = (proCount as any)?.count || 0;
    }

    const commissionLogs = await env.DB.prepare(
      "SELECT COUNT(*) as total_commissions, COALESCE(SUM(amount), 0) as total_commission_amount FROM commission_logs WHERE to_user_id = ?"
    ).bind(user_id).first();

    const totalCommissions = (commissionLogs as any)?.total_commissions || 0;
    const totalCommissionAmount = (commissionLogs as any)?.total_commission_amount || 0;

    return jsonResponse({
      commission_balance: commissionBalance,
      is_pro: userInfo?.is_pro === 1 || userInfo?.is_pro === '1' || userInfo?.is_pro === true,
      membership,
      eligible_referral_levels: membership.capabilities.referralDepth,
      second_level_referral_enabled: membership.capabilities.referralDepth > 1,
      username: userInfo?.username || null,
      total_referrals: referrals?.length || 0,
      pro_referrals: proReferralsCount,
      total_commissions: totalCommissions,
      total_commission_amount: totalCommissionAmount
    });

  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}
