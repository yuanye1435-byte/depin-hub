export type MembershipTier = 'free' | 'pro';

export type MembershipCapabilities = {
  dailyTaskLimit: number;
  rewardMultiplier: number;
  claimCadenceHours: number;
  referralDepth: number;
  leaderboardFeatured: boolean;
  withdrawalPriority: 'standard' | 'preferred';
};

export type MembershipStatus = {
  tier: MembershipTier;
  displayName: string;
  isPro: boolean;
  upgradePriceTon: number;
  capabilities: MembershipCapabilities;
  benefits: string[];
};

type MembershipDb = {
  prepare(query: string): {
    bind(...values: unknown[]): {
      first(): Promise<Record<string, any> | null>;
      run(): Promise<unknown>;
    };
  };
};

const MEMBERSHIP_POLICIES: Record<MembershipTier, MembershipStatus> = {
  free: {
    tier: 'free',
    displayName: 'Free',
    isPro: false,
    upgradePriceTon: 0.01,
    capabilities: {
      dailyTaskLimit: 3,
      rewardMultiplier: 1,
      claimCadenceHours: 24,
      referralDepth: 1,
      leaderboardFeatured: false,
      withdrawalPriority: 'standard',
    },
    benefits: [
      '基础任务额度',
      '标准奖励速度',
      '每日一次提现节奏',
      '一级邀请关系',
    ],
  },
  pro: {
    tier: 'pro',
    displayName: 'PRO',
    isPro: true,
    upgradePriceTon: 0.01,
    capabilities: {
      dailyTaskLimit: 10,
      rewardMultiplier: 1.5,
      claimCadenceHours: 12,
      referralDepth: 2,
      leaderboardFeatured: true,
      withdrawalPriority: 'preferred',
    },
    benefits: [
      '更多任务额度',
      '1.5x 成长奖励倍率',
      '更快的提现节奏',
      '二级邀请收益资格',
      '排行榜展示加成',
    ],
  },
};

export function getMembershipTierFromUser(user: { is_pro?: unknown } | null | undefined): MembershipTier {
  const raw = user?.is_pro;
  const isPro = raw === 1 || raw === '1' || raw === true;
  return isPro ? 'pro' : 'free';
}

export function getMembershipStatusForTier(tier: MembershipTier): MembershipStatus {
  return MEMBERSHIP_POLICIES[tier];
}

export function getMembershipStatusFromUser(user: { is_pro?: unknown } | null | undefined): MembershipStatus {
  return getMembershipStatusForTier(getMembershipTierFromUser(user));
}

export async function getDailyCompletedTaskCount(db: MembershipDb, userId: string): Promise<number> {
  const result = await db.prepare(`
    SELECT COUNT(*) as count
    FROM user_tasks
    WHERE user_id = ?
      AND date(completed_at) = date('now')
  `).bind(userId).first();

  return Number(result?.count || 0);
}

export function getClaimCadenceCacheKey(userId: string): string {
  return `claim_cadence:${userId}`;
}

export async function getLastSuccessfulClaimAt(db: MembershipDb, userId: string): Promise<string | null> {
  const row = await db.prepare(`
    SELECT value
    FROM cache_store
    WHERE key = ?
    LIMIT 1
  `).bind(getClaimCadenceCacheKey(userId)).first();

  return typeof row?.value === 'string' ? row.value : null;
}

export async function recordSuccessfulClaimAt(db: MembershipDb, userId: string): Promise<void> {
  await db.prepare(`
    INSERT OR REPLACE INTO cache_store (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
  `).bind(getClaimCadenceCacheKey(userId), new Date().toISOString()).run();
}

export async function getClaimAvailability(
  db: MembershipDb,
  userId: string,
  membership: Pick<MembershipStatus, 'capabilities'>,
): Promise<{
  claimAvailableNow: boolean;
  lastClaimAt: string | null;
  nextClaimAvailableAt: string | null;
}> {
  const lastClaimAt = await getLastSuccessfulClaimAt(db, userId);
  if (!lastClaimAt) {
    return {
      claimAvailableNow: true,
      lastClaimAt: null,
      nextClaimAvailableAt: null,
    };
  }

  const lastClaimTime = new Date(lastClaimAt);
  if (Number.isNaN(lastClaimTime.getTime())) {
    return {
      claimAvailableNow: true,
      lastClaimAt,
      nextClaimAvailableAt: null,
    };
  }

  const nextClaimTime = new Date(
    lastClaimTime.getTime() + (membership.capabilities.claimCadenceHours * 60 * 60 * 1000)
  );

  return {
    claimAvailableNow: nextClaimTime.getTime() <= Date.now(),
    lastClaimAt,
    nextClaimAvailableAt: nextClaimTime.toISOString(),
  };
}
