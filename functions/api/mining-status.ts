import { verifyTelegramAuth, getInitDataFromRequest, getDebugKeyFromRequest } from './utils/auth';

export async function onRequestGet(context: any) {
  const { request, env } = context;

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

  try {
    const { results: devices } = await env.DB.prepare(
      "SELECT id, device_name, mining_power, status FROM devices WHERE user_id = ? AND status = 'active'"
    ).bind(user_id).all();

    const totalMiningPower = (devices || []).reduce((sum: number, d: any) => sum + (Number(d.mining_power) || 0), 0);
    const deviceCount = (devices || []).length;

    return new Response(JSON.stringify({
      total_mining_power: totalMiningPower,
      device_count: deviceCount,
      devices: devices || []
    }), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
}
