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

    try {
      const userInfo = await env.DB.prepare(`
        SELECT ton_wallet_address FROM users WHERE id = ?
      `).bind(user_id).first();

      return new Response(JSON.stringify({
        wallet_address: userInfo?.ton_wallet_address || ''
      }), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store, no-cache, must-revalidate"
        }
      });
    } catch (dbError: any) {
      console.error('查询钱包地址失败:', dbError);
      return new Response(JSON.stringify({ wallet_address: '' }), {
        headers: { "Content-Type": "application/json" }
      });
    }

  } catch (err: any) {
    console.error('查询钱包地址失败:', err);
    return new Response(JSON.stringify({ error: err.message }), { status: err.message.includes('auth') ? 401 : 500 });
  }
}
