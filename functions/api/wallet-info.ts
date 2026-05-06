import { noStoreJsonResponse, unknownErrorToResponse } from './utils/http';
import { requireTelegramUser } from './utils/telegram';
import { getLatestBoundWallet } from './utils/user';

export async function onRequestGet(context: any) {
  const { env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);
    const wallet_address = await getLatestBoundWallet(env.DB, user_id);
    return noStoreJsonResponse({ wallet_address });
  } catch (err: unknown) {
    console.error('查询钱包地址失败:', err);
    return unknownErrorToResponse(err);
  }
}
