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
    const { wallet_address } = body;

    if (!wallet_address || typeof wallet_address !== 'string') {
      return new Response(JSON.stringify({ error: "缺少钱包地址" }), { status: 400 });
    }

    const result = await env.DB.prepare(`
      DELETE FROM bound_wallets WHERE wallet_address = ? AND user_id = ?
    `).bind(wallet_address.trim(), user_id).run();

    if (result.meta?.changes === 0) {
      return new Response(JSON.stringify({ error: "未找到该绑定钱包" }), { status: 400 });
    }

    return new Response(JSON.stringify({
      success: true,
      message: "✅ 钱包已解绑"
    }), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store, no-cache, must-revalidate"
      }
    });

  } catch (err: any) {
    console.error('解绑钱包失败:', err);
    return new Response(JSON.stringify({ error: err.message }), { status: err.message.includes('auth') ? 401 : 500 });
  }
}
