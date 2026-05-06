import { noStoreJsonResponse, unknownErrorToResponse } from './utils/http';
import { getMembershipStatusFromUser } from './utils/membership';
import { requireTelegramUser } from './utils/telegram';
import { findUserByExternalId } from './utils/user';

export async function onRequestGet(context: any) {
  const { env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);
    const userInfo = await findUserByExternalId(env.DB, user_id, 'is_pro');
    const membership = getMembershipStatusFromUser(userInfo);

    return noStoreJsonResponse({
      membership,
      tier: membership.tier,
      is_pro: membership.isPro,
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}
