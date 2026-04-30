import { verifyTelegramAuth, getInitDataFromRequest, getDebugKeyFromRequest } from './utils/auth';

export async function onRequest(context: any) {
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

    const userInfo = await env.DB.prepare("SELECT balance, is_pro, ton_wallet_address FROM users WHERE id = ?").bind(user_id).first();
    
    const commissionResult = await env.DB.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM commission_logs WHERE to_user_id = ?").bind(user_id).first();

    const { results } = await env.DB.prepare("SELECT * FROM devices WHERE user_id = ? ORDER BY id DESC").bind(user_id).all();

    const teamResult = await env.DB.prepare(`
      SELECT COUNT(*) as invitee_count, COALESCE(SUM(d.earnings), 0) as total_contributed
      FROM referrals r
      LEFT JOIN devices d ON r.invitee_id = d.user_id
      WHERE r.inviter_id = ?
    `).bind(user_id).all();

    const proReferralsResult = await env.DB.prepare("SELECT COUNT(*) as count FROM users WHERE referred_by = ? AND is_pro = 1").bind(user_id).first();

    const teamStats = teamResult.results[0] || { invitee_count: 0, total_contributed: 0 };

    return new Response(JSON.stringify({
      devices: results,
      team: teamStats,
      balance: userInfo?.balance || 0,
      is_pro: !!userInfo?.is_pro,
      ton_wallet_address: userInfo?.ton_wallet_address || '',
      pro_referrals: proReferralsResult?.count || 0,
      total_commissions: commissionResult?.total || 0
    }), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store, no-cache, must-revalidate"
      }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 401 });
  }
}
