import { noStoreJsonResponse, unknownErrorToResponse } from './utils/http';
import { requireTelegramUser } from './utils/telegram';
import { normalizeTonAddress } from './utils/ton';

export async function onRequestGet(context: any) {
  const { request, env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);

    const url = new URL(request.url);
    const addr = url.searchParams.get('addr');

    if (!addr) {
      return noStoreJsonResponse({ ownership: 'none' });
    }

    try {
      const normalizedAddress = normalizeTonAddress(addr);

      const row = await env.DB.prepare(`
        SELECT user_id FROM bound_wallets WHERE wallet_address = ?
      `).bind(normalizedAddress).first();

      let ownership: 'none' | 'self' | 'other' = 'none';
      if (row) {
        ownership = row.user_id === user_id ? 'self' : 'other';
      }

      return noStoreJsonResponse({ ownership });
    } catch (dbError: any) {
      console.error('查询钱包归属失败:', dbError);
      return noStoreJsonResponse({ ownership: 'none' });
    }

  } catch (err: any) {
    console.error('查询钱包归属失败:', err);
    return unknownErrorToResponse(err);
  }
}
