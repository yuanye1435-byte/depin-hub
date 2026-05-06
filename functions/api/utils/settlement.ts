import { REFERRAL_REWARD_DEVICE_NAME } from './device';

const ONLINE_STATUSES = ['online'] as const;
const ACTIVE_STATUSES = ['active', 'online'] as const;

type RawQueryResult = Promise<{ results?: unknown[] }>;

type BindRunner = {
  all(): RawQueryResult;
  first(): Promise<unknown>;
  run(): Promise<{ meta?: { changes?: number } }>;
};

type PreparedStatement = {
  bind(...values: unknown[]): BindRunner;
  all?(): RawQueryResult;
  first?(): Promise<unknown>;
  run?(): Promise<{ meta?: { changes?: number } }>;
};

type SettlementDb = {
  prepare(query: string): PreparedStatement;
};

export type YieldDeviceRow = {
  id: number;
  user_id: string;
  mining_power: number;
  inviter_id?: string | null;
};

export type LeaderboardEntry = {
  rank: number;
  user_id: string;
  total_hashrate: number;
  device_count: number;
  display_name: string;
  is_featured: boolean;
};

function buildStatusPlaceholders(statuses: readonly string[]): string {
  return statuses.map(() => '?').join(', ');
}

export async function listYieldDevices(
  db: SettlementDb,
  statuses: readonly string[] = ONLINE_STATUSES,
): Promise<YieldDeviceRow[]> {
  const { results } = await db.prepare(`
    SELECT d.id,
           d.user_id,
           COALESCE(d.hashrate, d.mining_power, 1.0) as mining_power,
           r.inviter_id
    FROM devices d
    LEFT JOIN referrals r ON d.user_id = r.invitee_id
    WHERE d.status IN (${buildStatusPlaceholders(statuses)})
  `).bind(...statuses).all();

  return (results || []) as YieldDeviceRow[];
}

export type SettleableDeviceRow = {
  id: number;
  user_id: string;
  device_name: string;
  earnings: number;
  ton_wallet_address: string;
};

export async function getSettleableDevices(db: SettlementDb): Promise<SettleableDeviceRow[]> {
  const { results } = await db.prepare(`
    SELECT d.id,
           d.user_id,
           d.device_name,
           d.earnings,
           COALESCE(u.ton_wallet_address, '') as ton_wallet_address
    FROM devices d
    LEFT JOIN users u ON u.id = (
      SELECT id FROM users WHERE tg_id = d.user_id
      UNION ALL
      SELECT id FROM users WHERE CAST(id AS TEXT) = d.user_id AND tg_id != d.user_id
      LIMIT 1
    )
    WHERE d.earnings > 0
      AND COALESCE(u.ton_wallet_address, '') != ''
    ORDER BY d.created_at ASC
  `).bind().all();

  return (results || []) as SettleableDeviceRow[];
}

export async function incrementDeviceEarnings(
  db: SettlementDb,
  baseYield: number,
  statuses: readonly string[] = ONLINE_STATUSES,
): Promise<number> {
  const { meta } = await db.prepare(`
    UPDATE devices
    SET earnings = earnings + (? * COALESCE(hashrate, mining_power, 1.0)),
        last_seen = datetime('now')
    WHERE status IN (${buildStatusPlaceholders(statuses)})
  `).bind(baseYield, ...statuses).run();

  return Number(meta?.changes || 0);
}

export function collectReferralBonuses(
  devices: Array<Pick<YieldDeviceRow, 'inviter_id' | 'mining_power'>>,
  baseYield: number,
  referralRate: number,
): Map<string, number> {
  const bonuses = new Map<string, number>();

  for (const device of devices) {
    if (!device.inviter_id) {
      continue;
    }

    const yieldAmount = baseYield * Number(device.mining_power || 0);
    const bonus = yieldAmount * referralRate;
    bonuses.set(device.inviter_id, (bonuses.get(device.inviter_id) || 0) + bonus);
  }

  return bonuses;
}

export async function applyReferralRewardDevices(
  db: SettlementDb,
  bonuses: Map<string, number>,
): Promise<void> {
  for (const [inviterId, bonus] of bonuses.entries()) {
    await addEarningsToNamedDevice(db, inviterId, REFERRAL_REWARD_DEVICE_NAME, bonus, {
      status: 'online',
    });
  }
}

export async function addEarningsToNamedDevice(
  db: SettlementDb,
  userId: string,
  deviceName: string,
  amount: number,
  options: {
    status?: string;
    hashrate?: number;
    updateLastSeen?: boolean;
  } = {},
): Promise<void> {
  const existingDevice = await db.prepare(`
    SELECT id
    FROM devices
    WHERE user_id = ? AND device_name = ?
    LIMIT 1
  `).bind(userId, deviceName).first();

  if (existingDevice && typeof existingDevice === 'object' && 'id' in existingDevice) {
    const updates = ['earnings = earnings + ?'];
    const bindings: unknown[] = [amount];

    if (options.status) {
      updates.push('status = ?');
      bindings.push(options.status);
    }

    if (options.updateLastSeen) {
      updates.push("last_seen = datetime('now')");
    }

    bindings.push((existingDevice as { id: number }).id);

    await db.prepare(`
      UPDATE devices
      SET ${updates.join(', ')}
      WHERE id = ?
    `).bind(...bindings).run();
    return;
  }

  if (typeof options.hashrate === 'number') {
    await db.prepare(`
      INSERT INTO devices (user_id, device_name, earnings, status, hashrate)
      VALUES (?, ?, ?, ?, ?)
    `).bind(
      userId,
      deviceName,
      amount,
      options.status || 'online',
      options.hashrate,
    ).run();
    return;
  }

  await db.prepare(`
    INSERT INTO devices (user_id, device_name, earnings, status)
    VALUES (?, ?, ?, ?)
  `).bind(
    userId,
    deviceName,
    amount,
    options.status || 'online',
  ).run();
}

export async function buildLeaderboard(db: SettlementDb): Promise<LeaderboardEntry[]> {
  const { results } = await db.prepare(`
    SELECT d.user_id,
           u.username,
           COALESCE(u.is_pro, 0) as is_pro,
           SUM(COALESCE(d.hashrate, d.mining_power, 0)) as total_hashrate,
           COUNT(d.id) as device_count
    FROM devices d
    LEFT JOIN users u ON u.id = (
      SELECT id FROM users WHERE tg_id = d.user_id
      UNION ALL
      SELECT id FROM users WHERE CAST(id AS TEXT) = d.user_id AND tg_id != d.user_id
      LIMIT 1
    )
    WHERE d.status IN (${buildStatusPlaceholders(ACTIVE_STATUSES)})
    GROUP BY d.user_id
    ORDER BY total_hashrate DESC
    LIMIT 50
  `).bind(...ACTIVE_STATUSES).all();

  return ((results || []) as Array<{
    user_id: string;
    username: string | null;
    is_pro: number;
    total_hashrate: number;
    device_count: number;
  }>).map((row, index) => ({
    rank: index + 1,
    user_id: row.user_id,
    total_hashrate: row.total_hashrate,
    device_count: row.device_count,
    display_name: row.username ? row.username : formatDisplayName(row.user_id),
    is_featured: Number(row.is_pro || 0) > 0,
  }));
}

export async function refreshLeaderboardCache(
  db: SettlementDb,
): Promise<{ leaderboard: LeaderboardEntry[]; cachedAt: number }> {
  const leaderboard = await buildLeaderboard(db);
  const cachedAt = Date.now();

  await db.prepare(`
    INSERT OR REPLACE INTO cache_store (key, value, updated_at)
    VALUES ('leaderboard', ?, datetime('now'))
  `).bind(JSON.stringify({ leaderboard, cached_at: cachedAt })).run();

  return { leaderboard, cachedAt };
}

export async function getUserRank(db: SettlementDb, userId: string): Promise<number | null> {
  const { results } = await db.prepare(`
    SELECT rank FROM (
      SELECT d.user_id,
             SUM(COALESCE(d.hashrate, d.mining_power, 0)) as total_hashrate,
             ROW_NUMBER() OVER (
               ORDER BY SUM(COALESCE(d.hashrate, d.mining_power, 0)) DESC
             ) as rank
      FROM devices d
      LEFT JOIN users u ON u.id = (
        SELECT id FROM users WHERE tg_id = d.user_id
        UNION ALL
        SELECT id FROM users WHERE CAST(id AS TEXT) = d.user_id AND tg_id != d.user_id
        LIMIT 1
      )
      WHERE d.status IN (${buildStatusPlaceholders(ACTIVE_STATUSES)})
      GROUP BY d.user_id
    ) WHERE user_id = ?
  `).bind(...ACTIVE_STATUSES, userId).all();

  const rows = (results || []) as Array<{ rank: number }>;
  return rows.length > 0 ? rows[0].rank : null;
}

function formatDisplayName(userId: string): string {
  if (userId.length <= 6) {
    return userId;
  }

  return `${userId.slice(0, 3)}***${userId.slice(-3)}`;
}
