import { HttpError, jsonResponse, unknownErrorToResponse } from './utils/http';
import { requireTelegramUser } from './utils/telegram';
import { getTonReceiverWallet } from './utils/ton-network';
import { decodeTransactionHash, verifyTonTransactionOnChain } from './utils/ton-transactions';
import {
  buildDeviceUpgradeComment,
  UPGRADE_PAYMENT_AMOUNT_NANO,
} from '../../shared/ton-payments';

interface D1RunResult {
  meta?: {
    changes?: number;
  };
}

interface D1Statement {
  bind(...v: unknown[]): D1Statement;
  run(): Promise<D1RunResult>;
  first(): Promise<Record<string, any> | null>;
}

interface D1Binding {
  exec(query: string): Promise<unknown>;
  prepare(query: string): D1Statement;
}

interface EnvBindings {
  TON_NETWORK?: string;
  TONCENTER_API_KEY?: string;
  TON_API_KEY?: string;
  MAINNET_TON_API_KEY?: string;
  TESTNET_TON_API_KEY?: string;
  RECEIVER_WALLET?: string;
  BOT_TOKEN?: string;
  DB?: D1Binding;
}

export async function onRequestPost(context: { request: Request; env: EnvBindings }) {
  const { request, env } = context;

  try {
    const { verifiedUser } = await requireTelegramUser(context);
    const { boc, user_id, device_id } = await request.json() as { boc: string; user_id: string; device_id: string | number };

    if (!boc || !user_id || !device_id) {
      throw new HttpError(400, '参数不完整');
    }

    if (user_id !== verifiedUser.user_id) {
      throw new HttpError(403, '用户不匹配');
    }

    const db = env.DB;
    if (!db) {
      throw new Error('数据库未配置');
    }

    const txHash = decodeTransactionHash(boc);
    if (txHash.length < 32) {
      throw new HttpError(400, '无效的交易凭证');
    }

    const alreadyUsed = await db.prepare(
      'SELECT 1 FROM transactions WHERE tx_hash = ?'
    ).bind(txHash).first();
    if (alreadyUsed) {
      throw new HttpError(400, '该交易已被使用，请勿重复提交');
    }

    // 2. 检查设备归属和当前等级 (先于昂贵的链上轮询)
    const device = await db.prepare(
      'SELECT user_id, tier, hashrate FROM devices WHERE id = ?'
    ).bind(device_id).first();

    if (!device) {
      throw new HttpError(404, '设备不存在');
    }

    if (String(device.user_id) !== user_id) {
      throw new HttpError(403, '无权升级该设备');
    }

    const isAlreadyPro = String(device.tier || '').toLowerCase() === 'pro' || Number(device.hashrate || 0) >= 5;
    if (isAlreadyPro) {
      throw new HttpError(400, '该设备已是 PRO');
    }

    // 3. 轮询链上交易
    const expectedComment = buildDeviceUpgradeComment(user_id, device_id);
    const verifiedPayment = await verifyTonTransactionOnChain(env, {
      transactionBoc: boc,
      expectedAmount: UPGRADE_PAYMENT_AMOUNT_NANO,
      expectedComment,
      receiverWallet: getTonReceiverWallet(env),
      attempts: 4,
      pollDelayMs: 3000,
      timeoutSec: 86400,
      limit: 20,
    }).catch((e) => {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes('未找到') || msg.includes('无效的交易凭证')) {
        return null;
      }
      throw e;
    });

    if (!verifiedPayment) {
      throw new HttpError(404, '未找到与当前交易哈希匹配的收款记录，请确认链上支付已到账');
    }

    await db.exec('BEGIN');
    try {
      await db.prepare(
        "INSERT INTO transactions (tx_hash, user_id, amount, type, status, created_at) VALUES (?, ?, ?, 'upgrade', 'confirmed', datetime('now'))"
      ).bind(verifiedPayment.txHash, user_id, UPGRADE_PAYMENT_AMOUNT_NANO).run();

      const updateResult = await db.prepare(
        'UPDATE devices SET tier = ?, hashrate = ? WHERE id = ? AND user_id = ?'
      ).bind('Pro', 5.0, device_id, user_id).run();

      if (Number(updateResult?.meta?.changes || 0) === 0) {
        throw new Error('设备升级失败');
      }

      await db.exec('COMMIT');
    } catch (dbError) {
      await db.exec('ROLLBACK');
      throw dbError;
    }

    return jsonResponse({
      success: true,
      message: '支付验证成功，设备已升级'
    }, { status: 200 });
  } catch (error: unknown) {
    console.error('[Verify] 支付验证失败:', error);
    const response = unknownErrorToResponse(error);
    const payload = JSON.parse(await response.text()) as Record<string, unknown>;
    return jsonResponse({
      success: false,
      ...payload,
    }, { status: response.status });
  }
}
