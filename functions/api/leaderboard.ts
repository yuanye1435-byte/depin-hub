import { jsonResponse, unknownErrorToResponse } from './utils/http';
import { getMembershipStatusFromUser } from './utils/membership';
import { getUserRank, refreshLeaderboardCache } from './utils/settlement';
import { requireTelegramUser } from './utils/telegram';
import { findUserByExternalId } from './utils/user';

export async function onRequestGet(context: any) {
  const { env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);
    const userInfo = await findUserByExternalId(env.DB, user_id, 'is_pro');
    const membership = getMembershipStatusFromUser(userInfo);

    const cachedResult = await env.DB.prepare(`
      SELECT value FROM cache_store WHERE key = 'leaderboard'
    `).all();

    if (cachedResult.results && cachedResult.results.length > 0) {
      try {
        const cached = JSON.parse(cachedResult.results[0].value);
        if (Array.isArray(cached?.leaderboard)) {
          return jsonResponse({
            leaderboard: cached.leaderboard,
            my_rank: await getUserRank(env.DB, user_id),
            cached_at: cached.cached_at,
            membership,
          });
        }
      } catch {
        // Ignore corrupted cache and rebuild from source tables.
      }
    }

    const { leaderboard, cachedAt } = await refreshLeaderboardCache(env.DB);

    return jsonResponse({
      leaderboard,
      my_rank: await getUserRank(env.DB, user_id),
      cached_at: cachedAt,
      membership,
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}
