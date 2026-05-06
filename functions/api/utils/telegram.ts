import {
  getInitDataFromRequest,
  verifyTelegramAuth,
  type VerifiedUser,
} from './auth';
import { HttpError } from './http';

export async function requireTelegramUser<TEnv extends { BOT_TOKEN?: string }>(
  context: { request: Request; env: TEnv }
): Promise<{ verifiedUser: VerifiedUser; user_id: string }> {
  const initData = getInitDataFromRequest(context.request);
  if (!initData) {
    throw new HttpError(401, '缺少授权');
  }

  const verifiedUser = await verifyTelegramAuth(initData, context.env.BOT_TOKEN || '');
  return {
    verifiedUser,
    user_id: verifiedUser.user_id,
  };
}
