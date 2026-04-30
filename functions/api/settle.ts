export async function onRequestPost(context: any) {
  const { env } = context;

  try {
    const baseYield = 0.0005 + Math.random() * 0.0002;

    const devices = await env.DB.prepare(`
      SELECT d.id, d.user_id, d.earnings, d.status, d.hashrate, r.inviter_id
      FROM devices d
      LEFT JOIN referrals r ON d.user_id = r.invitee_id
      WHERE d.status = 'online'
    `).all();

    if (!devices.results || devices.results.length === 0) {
      return new Response(JSON.stringify({
        success: true,
        message: "无在线设备，跳过清算",
        changes: 0
      }), {
        headers: { "Content-Type": "application/json" }
      });
    }

    let totalChanges = 0;
    const referrerBonuses = new Map();

    for (const device of devices.results) {
      const deviceId = device.id;
      const userId = device.user_id;
      const hashrate = device.hashrate || 1.0;
      const inviterId = device.inviter_id;
      const yieldAmount = baseYield * hashrate;

      await env.DB.prepare(`
        UPDATE devices
        SET earnings = earnings + ?,
            last_seen = datetime('now')
        WHERE id = ?
      `).bind(yieldAmount, deviceId).run();

      totalChanges++;

      if (inviterId) {
        const bonus = yieldAmount * 0.1;
        referrerBonuses.set(inviterId, (referrerBonuses.get(inviterId) || 0) + bonus);
      }
    }

    for (const [inviterId, bonus] of referrerBonuses.entries()) {
      const existingReward = await env.DB.prepare(`
        SELECT id, earnings FROM devices
        WHERE user_id = ? AND device_name = '✨ Referral Reward'
      `).bind(inviterId).all();

      if (existingReward.results && existingReward.results.length > 0) {
        await env.DB.prepare(`
          UPDATE devices SET earnings = earnings + ?
          WHERE user_id = ? AND device_name = '✨ Referral Reward'
        `).bind(bonus, inviterId).run();
      } else {
        await env.DB.prepare(`
          INSERT INTO devices (user_id, device_name, earnings, status)
          VALUES (?, '✨ Referral Reward', ?, 'online')
        `).bind(inviterId, bonus).run();
      }
    }

    try {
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

      await env.DB.prepare(`
        INSERT OR REPLACE INTO cache_store (key, value, updated_at)
        VALUES ('leaderboard', ?, datetime('now'))
      `).bind(JSON.stringify({ leaderboard, cached_at: Date.now() })).run();
    } catch (cacheErr) {
      console.error('排行榜缓存刷新失败:', cacheErr);
    }

    return new Response(JSON.stringify({
      success: true,
      message: "全网清算完成",
      changes: totalChanges,
      referrer_count: referrerBonuses.size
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