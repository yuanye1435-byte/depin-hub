export const DEFAULT_TON_RECEIVER_WALLET = 'UQBk8mmz7GOz_qYETaDNa-7qlbU6dCBbVr9hfqMVQI2T_MkS';
export const UPGRADE_PAYMENT_AMOUNT_NANO = '10000000';
export const UPGRADE_PAYMENT_AMOUNT_TON = 0.01;

export function buildMembershipUpgradeComment(userId: string | number): string {
  return `DEPIN_PRO_${String(userId)}`;
}

export function buildDeviceUpgradeComment(userId: string | number, deviceId: string | number): string {
  return `DEPIN_DEVICE_PRO_${String(userId)}_${String(deviceId)}`;
}
