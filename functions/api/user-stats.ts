import { verifyTelegramAuth, getInitDataFromRequest, getDebugKeyFromRequest } from './utils/auth';

export async function onRequestGet(context: any) {
  const { request, env } = context;

  try {
    const initData = getInitDataFromRequest(request);
    const debugKey = getDebugKeyFromRequest(request);

    if (!initData && !debugKey && !env.DEBUG_BYPASS) {
      return new Response(JSON.stringify({ error: "Missing X-Telegram-Init-Data header" }), { status: 401 });
    }

    const { user_id } = await verifyTelegramAuth(
      initData || '',
      env.BOT_TOKEN,
      env.DEBUG_BYPASS === 'true',
      debugKey || undefined
    );

    const userInfo = await env.DB.prepare(
      "SELECT balance, username, is_pro FROM users WHERE id = ?"
    ).bind(user_id).first();

    const commissionBalance = userInfo?.balance || 0;

    const { results: referrals } = await env.DB.prepare(
      "SELECT invitee_id FROM referrals WHERE inviter_id = ?"
    ).bind(user_id).all();

    let proReferralsCount = 0;
    if (referrals && referrals.length > 0) {
      const inviteeIds = (referrals as any[]).map(r => r.invitee_id);
      const placeholders = inviteeIds.map(() => '?').join(',');
      
      const { results: proCount } = await env.DB.prepare(
        `SELECT COUNT(*) as count FROM users WHERE id IN (${placeholders}) AND is_pro = 1`
      ).bind(...inviteeIds).first();
      
      proReferralsCount = (proCount as any)?.count || 0;
    }

    const { results: commissionLogs } = await env.DB.prepare(
      "SELECT COUNT(*) as total_commissions, COALESCE(SUM(amount), 0) as total_commission_amount FROM commission_logs WHERE to_user_id = ?"
    ).bind(user_id).first();

    const totalCommissions = (commissionLogs as any)?.total_commissions || 0;
    const totalCommissionAmount = (commissionLogs as any)?.total_commission_amount || 0;

    return new Response(JSON.stringify({
      commission_balance: commissionBalance,
      is_pro: !!userInfo?.is_pro,
      username: userInfo?.username || null,
      total_referrals: referrals?.length || 0,
      pro_referrals: proReferralsCount,
      total_commissions,
      total_commission_amount
    }), {
      headers: { "Content-Type": "application/json" }
    });

  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: err.message.includes('auth') ? 401 : 500 });
  }
}
