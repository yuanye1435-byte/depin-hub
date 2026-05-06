import { HttpError, unknownErrorToResponse, jsonResponse } from './utils/http';
import { requireTelegramUser } from './utils/telegram';

export async function onRequestGet(context: any) {
  const { env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);

    const { results } = await env.DB.prepare(
      "SELECT id, amount, device_id, created_at FROM earnings_log WHERE user_id = ? ORDER BY created_at DESC LIMIT 20"
    ).bind(user_id).all();

    return jsonResponse(results || []);
  } catch (err: unknown) {
    if (err instanceof HttpError) {
      return unknownErrorToResponse(err);
    }
    return unknownErrorToResponse(new HttpError(500, err instanceof Error ? err.message : '未知错误'));
  }
}