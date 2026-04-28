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

    const body: any = await request.json();
    const { device_name } = body;

    if (!device_name) {
      return new Response(JSON.stringify({ error: "缺少 device_name" }), { status: 400 });
    }

    await env.DB.prepare(
      "INSERT INTO devices (user_id, device_name, tier, hashrate) VALUES (?, ?, 'Basic', 1.0)"
    ).bind(user_id, device_name).run();

    return new Response(JSON.stringify({ success: true, message: '设备激活成功' }), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: err.message.includes('auth') ? 401 : 500 });
  }
}