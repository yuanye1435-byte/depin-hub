import { HttpError, jsonResponse, unknownErrorToResponse } from './utils/http';
import { buildSpecialDeviceExclusionClause, getSpecialDeviceBindings } from './utils/device';
import { requireTelegramUser } from './utils/telegram';

const MAX_DEVICE_NAME_LENGTH = 64;

export async function onRequestPost(context: any) {
  const { request, env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);

    const body: any = await request.json();
    const { device_name } = body;

    if (!device_name || typeof device_name !== 'string') {
      throw new HttpError(400, '缺少 device_name');
    }

    const normalizedName = device_name.trim();
    if (!normalizedName) {
      throw new HttpError(400, '设备名称不能为空');
    }

    if (normalizedName.length > MAX_DEVICE_NAME_LENGTH) {
      throw new HttpError(400, `设备名称不能超过 ${MAX_DEVICE_NAME_LENGTH} 个字符`);
    }

    const hasWallet = await env.DB.prepare(
      "SELECT 1 FROM bound_wallets WHERE user_id = ? LIMIT 1"
    ).bind(user_id).first();

    if (!hasWallet) {
      throw new HttpError(400, '请先绑定钱包后再激活设备');
    }

    const existingDevice = await env.DB.prepare(`
      SELECT id
      FROM devices
      WHERE user_id = ?
        AND ${buildSpecialDeviceExclusionClause()}
      LIMIT 1
    `).bind(user_id, ...getSpecialDeviceBindings()).first();

    if (existingDevice) {
      throw new HttpError(400, '每个账号当前仅允许激活 1 台主设备');
    }

    await env.DB.prepare(
      "INSERT INTO devices (user_id, device_name, tier, hashrate) VALUES (?, ?, 'Basic', 1.0)"
    ).bind(user_id, normalizedName).run();

    return jsonResponse({ success: true, message: '设备激活成功' });
  } catch (err: any) {
    return unknownErrorToResponse(err);
  }
}
