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

    const trimmed = wallet_address.trim();

    if (trimmed.length <= 40) {
      return new Response(JSON.stringify({ error: "无效的钱包地址（地址过短）" }), { status: 400 });
    }

    try {
      const existingWallet = await env.DB.prepare(`
        SELECT user_id FROM bound_wallets WHERE wallet_address = ?
      `).bind(trimmed).first();

      if (existingWallet && existingWallet.user_id !== user_id) {
        return new Response(JSON.stringify({ error: "该钱包已被其他账号占用" }), { status: 400 });
      }

      if (!existingWallet) {
        await env.DB.prepare(`
          INSERT INTO bound_wallets (wallet_address, user_id, created_at)
          VALUES (?, ?, datetime('now'))
        `).bind(trimmed, user_id).run();
      }

      return new Response(JSON.stringify({
        success: true,
        wallet_address: trimmed,
        message: "✅ 钱包绑定成功"
      }), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store, no-cache, must-revalidate"
        }
      });
    } catch (dbError: any) {
      console.error('绑定钱包失败:', dbError);
      return new Response(JSON.stringify({ error: `绑定失败: ${dbError.message}` }), { status: 500 });
    }

  } catch (err: any) {
    console.error('绑定钱包失败:', err);
    return new Response(JSON.stringify({ error: err.message }), { status: err.message.includes('auth') ? 401 : 500 });
  }
}
