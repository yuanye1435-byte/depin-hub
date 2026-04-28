import { verifyTelegramAuth, getInitDataFromRequest, getDebugKeyFromRequest } from './utils/auth';

export async function onRequestPost(context: any) {
  const { request, env } = context;
  try {
    const initData = getInitDataFromRequest(request);
    const debugKey = getDebugKeyFromRequest(request);
    
    if (!initData && !debugKey && !env.DEBUG_BYPASS) {
      return new Response(JSON.stringify({ error: "Missing X-Telegram-Init-Data header" }), { status: 401 });
    }

    const { user_id: invitee_id } = await verifyTelegramAuth(
      initData || '', 
      env.BOT_TOKEN, 
      env.DEBUG_BYPASS === 'true',
      debugKey || undefined
    );

    const body: any = await request.json();
    const { inviter_id } = body;

    if (!inviter_id || !invitee_id) {
      return new Response(JSON.stringify({ error: "缺少 inviter_id 或 invitee_id" }), { status: 400 });
    }

    if (inviter_id === invitee_id) {
      return new Response(JSON.stringify({ error: "不能邀请自己" }), { status: 400 });
    }

    const { results } = await env.DB.prepare(`
      SELECT id FROM referrals WHERE invitee_id = ?
    `).bind(invitee_id).all();

    if (results.length > 0) {
      return new Response(JSON.stringify({ success: true, message: "师徒关系已存在，无需重复绑定" }), {
        headers: { "Content-Type": "application/json" }
      });
    }

    await env.DB.prepare(`
      INSERT INTO referrals (inviter_id, invitee_id) VALUES (?, ?)
    `).bind(inviter_id, invitee_id).run();

    return new Response(JSON.stringify({ success: true, message: "师徒关系绑定成功" }), {
      headers: { "Content-Type": "application/json" }
    });

  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: err.message.includes('auth') ? 401 : 500 });
  }
}