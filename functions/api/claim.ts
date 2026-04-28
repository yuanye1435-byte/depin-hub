import { verifyTelegramAuth, getInitDataFromRequest, getDebugKeyFromRequest } from './utils/auth';

export async function onRequestPost(context: any) {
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

    const { results } = await env.DB.prepare(`
      SELECT SUM(earnings) as total FROM devices WHERE user_id = ?
    `).bind(user_id).all();

    const total = results[0]?.total || 0;

    if (total <= 0) {
      return new Response(JSON.stringify({ error: "余额为 0，没钱可提" }), { status: 400 });
    }

    await env.DB.prepare(`
      UPDATE devices SET earnings = 0 WHERE user_id = ?
    `).bind(user_id).run();

    const referral = await env.DB.prepare(`
      SELECT inviter_id FROM referrals WHERE invitee_id = ?
    `).bind(user_id).all();

    if (referral.results && referral.results.length > 0) {
      const inviterId = referral.results[0].inviter_id;
      const bonus = total * 0.1;

      const existingReward = await env.DB.prepare(`
        SELECT id, earnings FROM devices WHERE user_id = ? AND device_name = '✨ Referral Reward'
      `).bind(inviterId).all();

      if (existingReward.results && existingReward.results.length > 0) {
        await env.DB.prepare(`
          UPDATE devices SET earnings = earnings + ? WHERE user_id = ? AND device_name = '✨ Referral Reward'
        `).bind(bonus, inviterId).run();
      } else {
        await env.DB.prepare(`
          INSERT INTO devices (user_id, device_name, earnings, status) VALUES (?, '✨ Referral Reward', ?, 'online')
        `).bind(inviterId, bonus).run();
      }
    }

    return new Response(JSON.stringify({
      success: true,
      claimed: total,
      referral_bonus: referral.results && referral.results.length > 0 ? total * 0.1 : 0,
      message: `成功提现 ${total.toFixed(4)} DEPIN`
    }), {
      headers: { "Content-Type": "application/json" }
    });

  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: err.message.includes('auth') ? 401 : 500 });
  }
}