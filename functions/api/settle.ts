/**
 * /api/settle - 账内收益发放
 *
 * 职责：将设备 mining_power 按 1% 比例发放为用户余额（users.balance + earnings_log）。
 * 与 /api/cron/settle 的区别：
 *   - /api/settle = 账内收益发放（users.balance + earnings_log）
 *   - /api/cron/settle = 链上 TON 打款（TON transfer + 清零 devices.earnings）
 *
 * 注意：此路由仅处理账本记录，不涉及链上转账。
 */

import { authorizeCronRequest } from './utils/cron';
import { buildUserMatchClause, getUserMatchBindings } from './utils/user';
import { textResponse } from './utils/http';
import { listYieldDevices } from './utils/settlement';

export async function onRequestPost(context: any) {
  const { request, env } = context;

  const unauthorized = authorizeCronRequest(request, env);
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const devices = await listYieldDevices(env.DB, ['active', 'online']);

    if (devices.length === 0) {
      return textResponse('没有活跃设备', { status: 200 });
    }

    for (const device of devices) {
      await env.DB.prepare(
        `UPDATE users SET balance = balance + ? WHERE ${buildUserMatchClause()}`
      ).bind(device.mining_power, ...getUserMatchBindings(device.user_id)).run();

      await env.DB.prepare("INSERT INTO earnings_log (user_id, amount, device_id, type) VALUES (?, ?, ?, 'mining')")
        .bind(device.user_id, device.mining_power, device.id).run();

      if (device.inviter_id) {
        const referralReward = device.mining_power * 0.1;
        await env.DB.prepare(
          `UPDATE users SET balance = balance + ? WHERE ${buildUserMatchClause()}`
        ).bind(referralReward, ...getUserMatchBindings(device.inviter_id)).run();

        await env.DB.prepare(
          "INSERT INTO earnings_log (user_id, amount, device_id, type) VALUES (?, ?, ?, 'referral_reward')"
        ).bind(device.inviter_id, referralReward, device.id).run();
      }
    }

    return textResponse(`成功！已为 ${devices.length} 台设备发放收益。`, { status: 200 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return textResponse(`服务异常: ${msg}`, { status: 500 });
  }
}
