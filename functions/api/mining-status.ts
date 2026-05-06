import { jsonResponse, unknownErrorToResponse } from './utils/http';
import { requireTelegramUser } from './utils/telegram';

export async function onRequestGet(context: any) {
  const { env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);

    const { results: devices } = await env.DB.prepare(
      `SELECT id, device_name,
              COALESCE(hashrate, mining_power, 0) as mining_power,
              status
       FROM devices
       WHERE user_id = ? AND status IN ('active', 'online')`
    ).bind(user_id).all();

    const totalMiningPower = (devices || []).reduce((sum: number, d: any) => sum + (Number(d.mining_power) || 0), 0);
    const deviceCount = (devices || []).length;

    return jsonResponse({
      total_mining_power: totalMiningPower,
      device_count: deviceCount,
      devices: devices || []
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}
