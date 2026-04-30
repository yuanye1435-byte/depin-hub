import { verifyTelegramAuth, getInitDataFromRequest, getDebugKeyFromRequest } from './utils/auth';

export async function onRequestGet(context: any) {
  const { request, env } = context;

  try {
    const initData = getInitDataFromRequest(request);
    const debugKey = getDebugKeyFromRequest(request);

    if (!initData && !debugKey && !env.DEBUG_BYPASS) {
      return new Response(JSON.stringify({ error: "Missing X-Telegram-Init-Data header" }), { status: 401 });
    }

    const { user_id } = await verifyTelegramAuth(
      initData || '',
      env.BOT_TOKEN,
      env.DEBUG_BYPASS === 'true',
      debugKey || undefined
    );

    const cachedResult = await env.DB.prepare(`
      SELECT value FROM cache_store WHERE key = 'leaderboard'
    `).all();

    if (cachedResult.results && cachedResult.results.length > 0) {
      const cached = JSON.parse(cachedResult.results[0].value);
      const myRankResult = await env.DB.prepare(`
        SELECT rank FROM (
          SELECT d.user_id, SUM(d.hashrate) as total_hashrate,
                 ROW_NUMBER() OVER (ORDER BY SUM(d.hashrate) DESC) as rank
          FROM devices d
          LEFT JOIN users u ON d.user_id = u.tg_id
          WHERE d.status = 'online'
          GROUP BY d.user_id
        ) WHERE user_id = ?
      `).bind(user_id).all();

      const myRank = myRankResult.results.length > 0 ? myRankResult.results[0].rank : null;

      return new Response(JSON.stringify({
        leaderboard: cached.leaderboard,
        my_rank: myRank,
        cached_at: cached.cached_at
      }), {
        headers: { "Content-Type": "application/json" }
      });
    }

    const leaderboardResult = await env.DB.prepare(`
      SELECT d.user_id, u.username, SUM(d.hashrate) as total_hashrate, COUNT(d.id) as device_count
      FROM devices d
      LEFT JOIN users u ON d.user_id = u.tg_id
      WHERE d.status = 'online'
      GROUP BY d.user_id
      ORDER BY total_hashrate DESC
      LIMIT 50
    `).all();

    const leaderboard = (leaderboardResult.results || []).map((row: any, index: number) => ({
      rank: index + 1,
      user_id: row.user_id,
      total_hashrate: row.total_hashrate,
      device_count: row.device_count,
      display_name: row.username ? row.username : formatDisplayName(row.user_id)
    }));

    const myRankResult = await env.DB.prepare(`
      SELECT rank FROM (
        SELECT d.user_id, SUM(d.hashrate) as total_hashrate,
               ROW_NUMBER() OVER (ORDER BY SUM(d.hashrate) DESC) as rank
        FROM devices d
        LEFT JOIN users u ON d.user_id = u.tg_id
        WHERE d.status = 'online'
        GROUP BY d.user_id
      ) WHERE user_id = ?
    `).bind(user_id).all();

    const myRank = myRankResult.results.length > 0 ? myRankResult.results[0].rank : null;

    await env.DB.prepare(`
      INSERT OR REPLACE INTO cache_store (key, value, updated_at)
      VALUES ('leaderboard', ?, datetime('now'))
    `).bind(JSON.stringify({ leaderboard, cached_at: Date.now() })).run();

    return new Response(JSON.stringify({
      leaderboard,
      my_rank: myRank,
      cached_at: Date.now()
    }), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
}

function formatDisplayName(userId: string): string {
  if (userId.length <= 6) return userId;
  return `${userId.slice(0, 3)}***${userId.slice(-3)}`;
}