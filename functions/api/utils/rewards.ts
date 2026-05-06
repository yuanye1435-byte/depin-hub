import {
  CLAIM_RESTORE_DEVICE_NAME,
  REFERRAL_REWARD_DEVICE_NAME,
  TASK_REWARD_DEVICE_NAME,
} from './device';
import { addEarningsToNamedDevice } from './settlement';
import { buildUserMatchClause, getUserMatchBindings } from './user';

type RewardsDb = {
  prepare(query: string): {
    bind(...values: unknown[]): {
      first(): Promise<unknown>;
      all(): Promise<{ results?: unknown[] }>;
      run(): Promise<unknown>;
    };
  };
  batch?: (statements: unknown[]) => Promise<unknown>;
};

type CommissionDb = {
  prepare(query: string): {
    bind(...values: unknown[]): {
      run(): Promise<unknown>;
    };
  };
};

type CommissionReward = {
  toUserId: string;
  amount: number;
  level: number;
};

export async function issueReferralReward(
  db: RewardsDb,
  inviterId: string,
  amount: number,
): Promise<void> {
  await addEarningsToNamedDevice(db as any, inviterId, REFERRAL_REWARD_DEVICE_NAME, amount, {
    status: 'online',
  });
}

export async function issueReferralBonuses(
  db: RewardsDb,
  bonuses: Map<string, number>,
): Promise<void> {
  for (const [inviterId, amount] of bonuses.entries()) {
    await issueReferralReward(db, inviterId, amount);
  }
}

export async function restoreClaimReward(
  db: RewardsDb,
  userId: string,
  amount: number,
): Promise<void> {
  await addEarningsToNamedDevice(db as any, userId, CLAIM_RESTORE_DEVICE_NAME, amount, {
    status: 'online',
    hashrate: 0,
    updateLastSeen: true,
  });
}

export async function issueTaskHashrateReward(
  db: RewardsDb,
  userId: string,
  rewardHashrate: number,
): Promise<void> {
  const onlineDevice = await db.prepare(`
    SELECT id
    FROM devices
    WHERE user_id = ? AND status = 'online'
    ORDER BY id ASC
    LIMIT 1
  `).bind(userId).all();

  if (onlineDevice.results && onlineDevice.results.length > 0) {
    const firstDevice = onlineDevice.results[0] as { id: number };
    await db.prepare(`
      UPDATE devices
      SET hashrate = hashrate + ?
      WHERE id = ?
    `).bind(rewardHashrate, firstDevice.id).run();
    return;
  }

  await db.prepare(`
    INSERT INTO devices (user_id, device_name, status, earnings, hashrate)
    VALUES (?, ?, 'online', 0, ?)
  `).bind(userId, TASK_REWARD_DEVICE_NAME, rewardHashrate).run();
}

export async function issueCommissionRewards(
  db: CommissionDb,
  fromUserId: string,
  rewards: CommissionReward[],
): Promise<void> {
  const validRewards = rewards.filter((reward) => (
    reward.toUserId &&
    reward.toUserId !== fromUserId &&
    reward.amount > 0
  ));

  if (validRewards.length === 0) {
    return;
  }

  const batch = (db as { batch?: (statements: unknown[]) => Promise<unknown> }).batch;

  if (typeof batch === 'function') {
    const statements: unknown[] = [];
    for (const reward of validRewards) {
      statements.push(
        db.prepare(
          `UPDATE users SET balance = balance + ? WHERE ${buildUserMatchClause()}`
        ).bind(reward.amount, ...getUserMatchBindings(String(reward.toUserId))),
        db.prepare(
          "INSERT INTO commission_logs (from_user_id, to_user_id, amount, level, created_at) VALUES (?, ?, ?, ?, datetime('now'))"
        ).bind(fromUserId, reward.toUserId, reward.amount, reward.level),
      );
    }
    await batch(statements);
    return;
  }

  for (const reward of validRewards) {
    await db.prepare(
      `UPDATE users SET balance = balance + ? WHERE ${buildUserMatchClause()}`
    ).bind(reward.amount, ...getUserMatchBindings(String(reward.toUserId))).run();
    await db.prepare(
      "INSERT INTO commission_logs (from_user_id, to_user_id, amount, level, created_at) VALUES (?, ?, ?, ?, datetime('now'))"
    ).bind(fromUserId, reward.toUserId, reward.amount, reward.level).run();
  }
}
