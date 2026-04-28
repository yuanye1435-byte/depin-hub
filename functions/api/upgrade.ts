import { verifyTelegramAuth, getInitDataFromRequest, getDebugKeyFromRequest } from './utils/auth';

export async function onRequestPost(context: any) {
  const { request, env } = context;
  try {
    const initData = getInitDataFromRequest(request);
    const debugKey = getDebugKeyFromRequest(request);
    
    if (!initData && !debugKey && !env.DEBUG_BYPASS) {
      return new Response(JSON.stringify({ error: "Missing X-Telegram-Init-Data header" }), { status: 401 });
    }

    await verifyTelegramAuth(
      initData || '', 
      env.BOT_TOKEN, 
      env.DEBUG_BYPASS === 'true',
      debugKey || undefined
    );

    const body: any = await request.json();
    const { device_id } = body;

    if (!device_id) {
      return new Response(JSON.stringify({ error: "缺少 device_id" }), { status: 400 });
    }

    const { meta } = await env.DB.prepare(`
      UPDATE devices SET tier = 'Pro', hashrate = 5.0 WHERE id = ?
    `).bind(device_id).run();

    if (meta.changes === 0) {
      return new Response(JSON.stringify({ error: "设备不存在" }), { status: 404 });
    }

    return new Response(JSON.stringify({
      success: true,
      message: "升级成功，设备已提升为 PRO 算力"
    }), {
      headers: { "Content-Type": "application/json" }
    });

  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: err.message.includes('auth') ? 401 : 500 });
  }
}