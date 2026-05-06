export const REFERRAL_REWARD_DEVICE_NAME = '✨ Referral Reward';
export const TASK_REWARD_DEVICE_NAME = '🎯 Task Reward';
export const CLAIM_RESTORE_DEVICE_NAME = '⚠ Claim Restore';

const SPECIAL_DEVICE_NAMES = [
  REFERRAL_REWARD_DEVICE_NAME,
  TASK_REWARD_DEVICE_NAME,
  CLAIM_RESTORE_DEVICE_NAME,
] as const;

export function getSpecialDeviceBindings(): string[] {
  return [...SPECIAL_DEVICE_NAMES];
}

export function buildSpecialDeviceExclusionClause(column = 'device_name'): string {
  const placeholders = SPECIAL_DEVICE_NAMES.map(() => '?').join(', ');
  return `${column} NOT IN (${placeholders})`;
}
