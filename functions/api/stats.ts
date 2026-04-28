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

    const { results } = await env.DB.prepare(
      "SELECT * FROM devices WHERE user_id = ? ORDER BY id DESC"
    ).bind(user_id).all();

    return new Response(JSON.stringify(results), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 401 });
  }
}