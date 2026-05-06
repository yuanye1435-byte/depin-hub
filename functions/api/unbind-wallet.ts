import { HttpError, noStoreJsonResponse, unknownErrorToResponse } from './utils/http';
import { requireTelegramUser } from './utils/telegram';
import { normalizeTonAddress } from './utils/ton';

export async function onRequestPost(context: any) {
  const { request, env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);

    const body: any = await request.json();
    const { wallet_address } = body;

    if (!wallet_address || typeof wallet_address !== 'string') {
      throw new HttpError(400, '缺少钱包地址');
    }

    let normalizedAddress: string;
    try {
      normalizedAddress = normalizeTonAddress(wallet_address);
    } catch {
      throw new HttpError(400, '无效的钱包地址');
    }

    const result = await env.DB.prepare(`
      DELETE FROM bound_wallets WHERE wallet_address = ? AND user_id = ?
    `).bind(normalizedAddress, user_id).run();

    if (result.meta?.changes === 0) {
      throw new HttpError(400, '未找到该绑定钱包');
    }

    return noStoreJsonResponse({
      success: true,
      message: "✅ 钱包已解绑"
    });

  } catch (err: unknown) {
    console.error('解绑钱包失败:', err);
    return unknownErrorToResponse(err);
  }
}
