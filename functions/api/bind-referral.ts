import { HttpError, jsonResponse, unknownErrorToResponse } from './utils/http';
import { requireTelegramUser } from './utils/telegram';
import { buildUserMatchClause, findUserByExternalId, getUserMatchBindings } from './utils/user';

export async function onRequestPost(context: any) {
  const { request, env } = context;
  try {
    const { user_id: invitee_id } = await requireTelegramUser(context);

    const body: any = await request.json();
    const { inviter_id } = body;

    if (!inviter_id || !invitee_id) {
      throw new HttpError(400, '缺少 inviter_id 或 invitee_id');
    }

    if (inviter_id === invitee_id) {
      throw new HttpError(400, '不能邀请自己');
    }

    const inviter = await findUserByExternalId(env.DB, String(inviter_id), '1');

    if (!inviter) {
      throw new HttpError(404, '邀请人不存在');
    }

    const { results } = await env.DB.prepare(`
      SELECT id FROM referrals WHERE invitee_id = ?
    `).bind(invitee_id).all();

    if (results.length > 0) {
      return jsonResponse({ success: true, message: '师徒关系已存在，无需重复绑定' });
    }

    await env.DB.prepare(`
      INSERT INTO referrals (inviter_id, invitee_id) VALUES (?, ?)
    `).bind(inviter_id, invitee_id).run();

    // Best-effort backfill for legacy queries still reading users.referred_by.
    await env.DB.prepare(`
      UPDATE users
      SET referred_by = ?
      WHERE ${buildUserMatchClause()} AND (referred_by IS NULL OR referred_by = '')
    `).bind(inviter_id, ...getUserMatchBindings(invitee_id)).run();

    return jsonResponse({ success: true, message: '师徒关系绑定成功' });

  } catch (err: any) {
    return unknownErrorToResponse(err);
  }
}
