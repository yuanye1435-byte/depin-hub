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

    const url = new URL(request.url);
    const addr = url.searchParams.get('addr');

    if (!addr) {
      return new Response(JSON.stringify({ ownership: 'none' }), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store, no-cache, must-revalidate"
        }
      });
    }

    try {
      const row = await env.DB.prepare(`
        SELECT user_id FROM bound_wallets WHERE wallet_address = ?
      `).bind(addr.trim()).first();

      let ownership: 'none' | 'self' | 'other' = 'none';
      if (row) {
        ownership = row.user_id === user_id ? 'self' : 'other';
      }

      return new Response(JSON.stringify({ ownership }), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store, no-cache, must-revalidate"
        }
      });
    } catch (dbError: any) {
      console.error('查询钱包归属失败:', dbError);
      return new Response(JSON.stringify({ ownership: 'none' }), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store, no-cache, must-revalidate"
        }
      });
    }

  } catch (err: any) {
    console.error('查询钱包归属失败:', err);
    return new Response(JSON.stringify({ error: err.message }), { status: err.message.includes('auth') ? 401 : 500 });
  }
}
