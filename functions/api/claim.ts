import { Buffer } from 'node:buffer';
if (typeof globalThis.Buffer === 'undefined') {
  (globalThis as any).Buffer = Buffer;
}
if (typeof globalThis.window === 'undefined') {
  (globalThis as any).window = globalThis;
}
if (typeof globalThis.self === 'undefined') {
  (globalThis as any).self = globalThis;
}

import { HttpError, jsonResponse, unknownErrorToResponse } from './utils/http';
import { getClaimAvailability, getMembershipStatusFromUser, recordSuccessfulClaimAt } from './utils/membership';
import { issueReferralReward } from './utils/rewards';
import { requireTelegramUser } from './utils/telegram';
import { getTonCenterApiKey, getTonCenterJsonRpcUrl, getTonNetwork } from './utils/ton-network';
import { normalizeTonAddress } from './utils/ton';
import { findUserByExternalId, getDirectInviter } from './utils/user';

const CLAIM_LOCK_TIMEOUT_SECONDS = 300;

async function acquireClaimLock(db: any, userId: string): Promise<boolean> {
  await db.prepare(`
    DELETE FROM claim_locks
    WHERE user_id = ?
      AND locked_at <= datetime('now', ?)
  `).bind(userId, `-${CLAIM_LOCK_TIMEOUT_SECONDS} seconds`).run();

  const result = await db.prepare(`
    INSERT OR IGNORE INTO claim_locks (user_id, locked_at)
    VALUES (?, CURRENT_TIMESTAMP)
  `).bind(userId).run();

  return Number(result?.meta?.changes || 0) > 0;
}

async function releaseClaimLock(db: any, userId: string): Promise<void> {
  await db.prepare(`DELETE FROM claim_locks WHERE user_id = ?`).bind(userId).run();
}

export async function onRequestPost(context: any) {
  const { request, env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);

    const body: any = await request.json();
    const { userAddress } = body;

    if (!userAddress) {
      throw new HttpError(400, '缺少用户收款地址', { received: body });
    }

    const userInfo = await findUserByExternalId(env.DB, user_id, 'is_pro');
    const membership = getMembershipStatusFromUser(userInfo);

    let normalizedAddress: string;
    try {
      normalizedAddress = normalizeTonAddress(userAddress);
    } catch {
      throw new HttpError(400, '收款地址无效');
    }

    const claimAvailability = await getClaimAvailability(env.DB, user_id, membership);
    if (!claimAvailability.claimAvailableNow && claimAvailability.nextClaimAvailableAt) {
      throw new HttpError(
        429,
        `${membership.displayName} 提现间隔为 ${membership.capabilities.claimCadenceHours} 小时，请稍后再试`,
        {
          next_claim_available_at: claimAvailability.nextClaimAvailableAt,
          claim_cadence_hours: membership.capabilities.claimCadenceHours,
        }
      );
    }

    const WITHDRAW_MNEMONIC = env.WITHDRAW_MNEMONIC ?? env.HOT_WALLET_MNEMONIC;
    if (!WITHDRAW_MNEMONIC) {
      throw new HttpError(500, '服务器配置错误：缺少提现助记词');
    }

    const { mnemonicToWalletKey } = await import('@ton/crypto');
    const { WalletContractV4, TonClient, toNano, Address } = await import('@ton/ton');
    const { internal, comment } = await import('@ton/core');

    const lockAcquired = await acquireClaimLock(env.DB, user_id);
    if (!lockAcquired) {
      throw new HttpError(429, '已有提现请求处理中，请稍后再试');
    }

    try {
      const { results: totalResult } = await env.DB.prepare(`
        SELECT SUM(earnings) as total FROM devices WHERE user_id = ?
      `).bind(user_id).all();

      const total = totalResult[0]?.total || 0;

      if (total <= 0) {
        throw new HttpError(400, '余额为 0，没钱可提');
      }

      const sendAmount = toNano((total * 0.01).toFixed(9));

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
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('获取 seqno 超时')), 20000))
          ]);
          break;
        } catch (e) {
          if (attempt === 2) throw e;
          await new Promise(r => setTimeout(r, 1000));
        }
      }

      const toAddress = Address.parse(normalizedAddress);

      const CLAIM_PENDING_STALE_MS = 10 * 60 * 1000;

      const pendingRecord = await env.DB.prepare(`
        SELECT tx_hash, created_at FROM transactions
        WHERE user_id = ? AND type = 'claim' AND status = 'pending'
        ORDER BY created_at DESC LIMIT 1
      `).bind(user_id).first();

      if (pendingRecord) {
        const age = Date.now() - new Date(pendingRecord.created_at + 'Z').getTime();
        if (age > CLAIM_PENDING_STALE_MS) {
          let staleMarked = false;
          try {
            await env.DB.prepare(`UPDATE transactions SET status = 'stale_failed' WHERE tx_hash = ?`)
              .bind(pendingRecord.tx_hash).run();
            staleMarked = true;
          } catch (e: unknown) {
            console.error(`[CRITICAL] 标记 claim pending stale_failed 失败 tx_hash=${pendingRecord.tx_hash}:`, e);
          }
          throw new HttpError(429, `上一笔提现状态异常（${staleMarked ? '已标记为需人工核查' : '无法标记，需紧急排查'}），请联系客服确认链上到账后再试`);
        }
        throw new HttpError(429, '提现请求已处理，请稍后查看链上到账');
      }

      const staleFailedRecord = await env.DB.prepare(`
        SELECT tx_hash FROM transactions
        WHERE user_id = ? AND type = 'claim' AND status = 'stale_failed'
        ORDER BY created_at DESC LIMIT 1
      `).bind(user_id).first();
      if (staleFailedRecord) {
        throw new HttpError(429, '上一笔提现状态异常（需人工核查），请联系客服确认链上到账后再试');
      }

      const recentConfirmed = await env.DB.prepare(`
        SELECT 1 FROM transactions
        WHERE user_id = ? AND type = 'claim' AND status = 'confirmed'
        AND created_at > datetime('now', '-5 minutes')
        LIMIT 1
      `).bind(user_id).first();

      if (recentConfirmed) {
        throw new HttpError(429, '提现请求已处理，请稍后查看链上到账');
      }

      const claimRef = `claim-${user_id}-${Date.now()}`;
      await env.DB.prepare(`
        INSERT INTO transactions (tx_hash, user_id, amount, type, status, created_at)
        VALUES (?, ?, ?, 'claim', 'pending', datetime('now'))
      `).bind(claimRef, user_id, total).run();

      try {
        await contract.sendTransfer({
          secretKey: keyPair.secretKey,
          seqno: seqno,
          messages: [
            internal({
              to: toAddress,
              value: sendAmount,
              body: comment('DePIN Hub Withdrawal'),
              bounce: false
            })
          ]
        });
      } catch (transferError) {
        await env.DB.prepare(`
          UPDATE transactions SET status = 'failed'
          WHERE tx_hash = ? AND status = 'pending'
        `).bind(claimRef).run().catch((markErr: unknown) => {
          console.error(`[CRITICAL] 标记 claim pending→failed 失败 claimRef=${claimRef}:`, markErr);
        });
        throw transferError;
      }

      await env.DB.prepare(`
        UPDATE devices SET earnings = 0 WHERE user_id = ? AND earnings > 0
      `).bind(user_id).run();

      await env.DB.prepare(`
        UPDATE transactions SET status = 'confirmed'
        WHERE tx_hash = ? AND status = 'pending'
      `).bind(claimRef).run();

      let referralBonus = 0;
      const inviterId = await getDirectInviter(env.DB, user_id);
      if (inviterId) {
        referralBonus = total * 0.1;
        await issueReferralReward(env.DB, inviterId, referralBonus);
      }

      await recordSuccessfulClaimAt(env.DB, user_id);

      return jsonResponse({
        success: true,
        claimed: total,
        sent_ton: Number(sendAmount) / 1e9,
        referral_bonus: referralBonus,
        next_claim_cadence_hours: membership.capabilities.claimCadenceHours,
        message: `成功提现 ${total.toFixed(4)} DEPIN，已打款 ${(total * 0.01).toFixed(6)} TON 至链上`
      });

    } catch (error: unknown) {
      console.error('操作失败:', error);
      if (error instanceof HttpError) throw error;
      throw new HttpError(500, '操作失败，请稍后重试');
    } finally {
      await releaseClaimLock(env.DB, user_id);
    }

  } catch (err: unknown) {
    console.error('提现失败:', err);
    return unknownErrorToResponse(err);
  }
}
