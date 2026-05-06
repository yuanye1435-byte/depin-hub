import { jsonResponse, unknownErrorToResponse } from './utils/http';
import { requireTelegramUser } from './utils/telegram';

export async function onRequestGet(context: any) {
  const { env } = context;
  try {
    const { user_id } = await requireTelegramUser(context);

    const { results } = await env.DB.prepare(`
      SELECT invitee_id, created_at FROM referrals WHERE inviter_id = ? ORDER BY created_at DESC
    `).bind(user_id).all();

    return jsonResponse({
      success: true,
      referrals: results,
      total: results.length
    });

  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}
