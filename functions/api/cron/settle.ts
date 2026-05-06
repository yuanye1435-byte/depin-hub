import { HttpError } from '../utils/http';
import { getSettleableDevices } from '../utils/settlement';
import { getTonCenterApiKey, getTonCenterJsonRpcUrl, getTonNetwork } from '../utils/ton-network';
import { normalizeTonAddress } from '../utils/ton';

/**
 * /api/cron/settle - 链上 TON 打款
 *
 * 职责：将设备的 earnings 按 1% 比例打 TON 到用户钱包，成功后清零 earnings。
 *
 * 幂等保护（pre-chain anchor）：
 *   1. 链上打款前先 INSERT settlement_log(status='pending') 作为 durable 锚点
 *   2. 链上打款；若失败则标记 status='failed'（不阻塞后续重试）
 *   3. 清零 devices.earnings
 *   4. UPDATE settlement_log SET status='confirmed'
 *   - pending 按设备级拦截（不绑 amount，金额变化不会绕过）
 *   - confirmed 同设备+同金额+5分钟内拦截
 *   - stale_failed 设备级持续拦截（人工核验链上结果后需显式改状态才能恢复）
 *   - pending 超 30 分钟 → 标记 stale_failed 并阻塞（需人工核验链上结果后才能重试）
 */
const CONFIRMED_DEDUP_WINDOW_MINUTES = 5;
const SETTLE_PENDING_STALE_MS = 30 * 60 * 1000;

type SettleCheckResult = { blocked: false } | { blocked: true; reason: string };

async function checkAndBlockDeviceSettlement(db: any, deviceId: number, amount: number): Promise<SettleCheckResult> {
  const pendingRecord = await db.prepare(`
    SELECT id, created_at FROM settlement_log
    WHERE device_id = ? AND status = 'pending'
    ORDER BY created_at DESC LIMIT 1
  `).bind(deviceId).first();

  if (pendingRecord) {
    const age = Date.now() - new Date(pendingRecord.created_at + 'Z').getTime();
    if (age > SETTLE_PENDING_STALE_MS) {
      let staleMarked = false;
      try {
        await db.prepare(`UPDATE settlement_log SET status = 'stale_failed' WHERE id = ?`)
          .bind(pendingRecord.id).run();
        staleMarked = true;
      } catch (e: unknown) {
        console.error(`[CRITICAL] 标记 settlement_log stale_failed 失败 id=${pendingRecord.id}:`, e);
      }
      return { blocked: true, reason: 'stale_pending_blocked' };
    }
    return { blocked: true, reason: 'pending' };
  }

  const { results } = await db.prepare(`
    SELECT id FROM settlement_log
    WHERE device_id = ? AND amount = ? AND status = 'confirmed'
    AND created_at > datetime('now', ?)
    ORDER BY created_at DESC LIMIT 1
  `).bind(deviceId, amount, `-${CONFIRMED_DEDUP_WINDOW_MINUTES} minutes`).all();
  if (results && results.length > 0) {
    return { blocked: true, reason: 'confirmed_duplicate' };
  }

  const staleFailedRecord = await db.prepare(`
    SELECT id FROM settlement_log
    WHERE device_id = ? AND status = 'stale_failed'
    ORDER BY created_at DESC LIMIT 1
  `).bind(deviceId).first();
  if (staleFailedRecord) {
    return { blocked: true, reason: 'stale_failed' };
  }

  return { blocked: false };
}

async function recordSettlement(db: any, deviceId: number, amount: number, txRef: string, status = 'pending') {
  await db.prepare(`
    INSERT INTO settlement_log (device_id, amount, tx_hash, status, created_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
  `).bind(deviceId, amount, txRef, status).run();
}

async function markSettlementFailed(db: any, deviceId: number) {
  await db.prepare(`
    UPDATE settlement_log SET status = 'failed'
    WHERE device_id = ? AND status = 'pending'
    ORDER BY created_at DESC LIMIT 1
  `).bind(deviceId).run();
}

async function confirmSettlement(db: any, deviceId: number) {
  await db.prepare(`
    UPDATE settlement_log SET status = 'confirmed'
    WHERE device_id = ? AND status = 'pending'
  `).bind(deviceId).run();
}

export async function onRequestPost(context: any) {
  const { request, env } = context;

  const authHeader = request.headers.get('Authorization');
  if (authHeader !== `Bearer ${env.CRON_SECRET}`) {
    return new Response('Unauthorized', { status: 401 });
  }

  const WITHDRAW_MNEMONIC = env.WITHDRAW_MNEMONIC ?? env.HOT_WALLET_MNEMONIC;
  if (!WITHDRAW_MNEMONIC) {
    throw new HttpError(500, '服务器配置错误：缺少提现助记词');
  }

  const { mnemonicToWalletKey } = await import('@ton/crypto');
  const { WalletContractV4, TonClient, toNano, Address } = await import('@ton/ton');
  const { internal, comment } = await import('@ton/core');

  const devices = await getSettleableDevices(env.DB);

  if (devices.length === 0) {
    return new Response(JSON.stringify({ message: '没有需要结算的设备' }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const keyPair = await mnemonicToWalletKey(WITHDRAW_MNEMONIC.split(' '));
  const wallet = WalletContractV4.create({ publicKey: keyPair.publicKey, workchain: 0 });

  const network = getTonNetwork(env);
  const clientOptions: any = {
    endpoint: getTonCenterJsonRpcUrl(network),
    timeout: 30000
  };
  const apiKey = getTonCenterApiKey(env, network);
  if (apiKey) {
    clientOptions.apiKey = apiKey;
  }
  const client = new TonClient(clientOptions);
  const contract = client.open(wallet);

  let seqno = 0;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const seqnoPromise = contract.getSeqno();
      seqno = await Promise.race([
        seqnoPromise,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('seqno timeout')), 20000))
      ]);
      break;
    } catch (e) {
      if (attempt === 2) throw e;
      await new Promise(r => setTimeout(r, 1000));
    }
  }

  const results = [];

  for (const device of devices) {
    let chainSucceeded = false;
    try {
      const sendAmount = toNano((device.earnings * 0.01).toFixed(9));
      const amountNum = Number(sendAmount) / 1e9;

      // 幂等检查：pending（无条件）或 confirmed（5分钟内）则跳过
      const settleCheck = await checkAndBlockDeviceSettlement(env.DB, device.id, amountNum);
      if (settleCheck.blocked) {
        results.push({
          id: device.id,
          user_id: device.user_id,
          device_name: device.device_name,
          earnings: device.earnings,
          status: settleCheck.reason
        });
        continue;
      }

      const normalizedAddress = normalizeTonAddress(device.ton_wallet_address);
      const toAddress = Address.parse(normalizedAddress);

      const txRef = `settle-${device.id}-${seqno}-${Date.now()}`;
      await recordSettlement(env.DB, device.id, amountNum, txRef, 'pending');

      try {
        await contract.sendTransfer({
          secretKey: keyPair.secretKey,
          seqno: seqno,
          messages: [
            internal({
              to: toAddress,
              value: sendAmount,
              body: comment(`DePIN Hub Earning for ${device.device_name}`),
              bounce: false
            })
          ]
        });
      } catch (transferError) {
        await markSettlementFailed(env.DB, device.id).catch((markErr: unknown) => {
          console.error(`[CRITICAL] 标记 settlement_log pending→failed 失败 device=${device.id}:`, markErr);
        });
        throw transferError;
      }

      chainSucceeded = true;

      seqno++;

      await env.DB.prepare(`
        UPDATE devices SET earnings = 0, last_claim_at = CURRENT_TIMESTAMP WHERE id = ?
      `).bind(device.id).run();

      await confirmSettlement(env.DB, device.id);

      results.push({
        id: device.id,
        user_id: device.user_id,
        device_name: device.device_name,
        earnings: device.earnings,
        sent_ton: amountNum,
        status: 'success'
      });

    } catch (error) {
      if (chainSucceeded) {
        console.error(`[CRITICAL] 设备 ${device.id} 链上打款成功但本地落账失败，需人工审计:`, error);
      } else {
        console.error(`结算设备 ${device.id} 失败:`, error);
      }
      results.push({
        id: device.id,
        user_id: device.user_id,
        device_name: device.device_name,
        earnings: device.earnings,
        status: chainSucceeded ? 'chain_success_db_failed' : 'failed',
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return new Response(JSON.stringify({
    success: true,
    total: devices.length,
    results
  }), {
    headers: { 'Content-Type': 'application/json' },
  });
}
