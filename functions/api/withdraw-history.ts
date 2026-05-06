import { HttpError, unknownErrorToResponse, jsonResponse } from './utils/http';
import { requireTelegramUser } from './utils/telegram';

export async function onRequestGet(context: any) {
  const { env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);

    const { results } = await env.DB.prepare(
      'SELECT * FROM withdrawals WHERE user_id = ? ORDER BY created_at DESC'
    ).bind(user_id).all();
    
    return jsonResponse({ success: true, withdrawals: results });
  } catch (err: unknown) {
    if (err instanceof HttpError) {
      return unknownErrorToResponse(err);
    }
    return unknownErrorToResponse(new HttpError(500, err instanceof Error ? err.message : '未知错误'));
  }
}
