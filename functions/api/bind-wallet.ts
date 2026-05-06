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

    try {
      const existingWallet = await env.DB.prepare(`
        SELECT user_id FROM bound_wallets WHERE wallet_address = ?
      `).bind(normalizedAddress).first();

      if (existingWallet && existingWallet.user_id !== user_id) {
        throw new HttpError(400, '该钱包已被其他账号占用');
      }

      if (!existingWallet) {
        await env.DB.prepare(`
          INSERT INTO bound_wallets (wallet_address, user_id, created_at)
          VALUES (?, ?, datetime('now'))
        `).bind(normalizedAddress, user_id).run();
      }

      return noStoreJsonResponse({
        success: true,
        wallet_address: normalizedAddress,
        message: "✅ 钱包绑定成功"
      });
    } catch (dbError: any) {
      console.error('绑定钱包失败:', dbError);
      throw new HttpError(500, `绑定失败: ${dbError.message}`);
    }

  } catch (err: any) {
    console.error('绑定钱包失败:', err);
    return unknownErrorToResponse(err);
  }
}
