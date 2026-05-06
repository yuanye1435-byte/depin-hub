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
import { requireTelegramUser } from './utils/telegram';
import { normalizeTonAddress } from './utils/ton';
import { getTonWalletAndClient } from './utils/ton-client';

export async function onRequestPost(context: any) {
  const { request, env } = context;

  try {
    const { user_id } = await requireTelegramUser(context);

    const body: any = await request.json();
    const { wallet_address, amount } = body;

    if (!wallet_address) {
      throw new HttpError(400, '缺少钱包地址');
    }

    if (!amount || amount <= 0) {
      throw new HttpError(400, '提现金额必须大于 0');
    }

    const { Address } = await import('@ton/ton');
    const { internal, comment } = await import('@ton/core');
    const { toNano } = await import('@ton/ton');

    let normalizedAddress: string;
    try {
      normalizedAddress = normalizeTonAddress(wallet_address);
    } catch {
      throw new HttpError(400, '钱包地址无效');
    }

    const requestedAmount = Number(amount);
    const sendAmount = toNano((requestedAmount * 0.01).toFixed(9));

    const bound = await env.DB.prepare(
      'SELECT user_id FROM bound_wallets WHERE user_id = ? AND wallet_address = ?'
    ).bind(user_id, normalizedAddress).first();
    if (!bound) {
      throw new HttpError(403, '未绑定该钱包地址');
    }

    const balanceDeduction = await env.DB.prepare(
      'UPDATE users SET balance = balance - ? WHERE tg_id = ? AND balance >= ?'
    ).bind(requestedAmount, user_id, requestedAmount).run();

    if (Number(balanceDeduction?.meta?.changes || 0) === 0) {
      throw new HttpError(400, '余额不足');
    }

    let withdrawalId: number | null = null;
    try {
      const insert = await env.DB.prepare(
        "INSERT INTO withdrawals (user_id, amount, actual_amount, wallet_address, status, fee, created_at) VALUES (?, ?, ?, ?, 'processing', ?, datetime('now')) RETURNING id"
      ).bind(user_id, requestedAmount, Number(sendAmount) / 1e9, normalizedAddress, 0).first();
      if (insert && typeof insert === 'object' && 'id' in insert) {
        withdrawalId = Number((insert as any).id);
      }
    } catch {
      const fallbackInsert = await env.DB.prepare(
        "INSERT INTO withdrawals (user_id, amount, actual_amount, wallet_address, status, fee, created_at) VALUES (?, ?, ?, ?, 'processing', ?, datetime('now'))"
      ).bind(user_id, requestedAmount, Number(sendAmount) / 1e9, normalizedAddress, 0).run();
      withdrawalId = Number((fallbackInsert?.meta as any)?.last_row_id || 0) || null;
    }

    try {
      const { wallet, client, keyPair } = await getTonWalletAndClient(env);
      if (!keyPair?.secretKey) {
        throw new Error('Missing hot wallet keypair');
      }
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

      await contract.sendTransfer({
        secretKey: keyPair.secretKey,
        seqno,
        messages: [
          internal({
            to: toAddress,
            value: sendAmount,
            body: comment('DePIN Hub Withdrawal'),
            bounce: false,
          }),
        ],
      });
    } catch (error: unknown) {
      try {
        await env.DB.prepare('UPDATE users SET balance = balance + ? WHERE tg_id = ?')
          .bind(requestedAmount, user_id).run();
        if (withdrawalId) {
          await env.DB.prepare("UPDATE withdrawals SET status = 'refunded', error = ? WHERE id = ?")
            .bind(error instanceof Error ? error.message : String(error), withdrawalId).run();
        }
      } catch {
        if (withdrawalId) {
          await env.DB.prepare("UPDATE withdrawals SET status = 'failed', error = ? WHERE id = ?")
            .bind(error instanceof Error ? error.message : String(error), withdrawalId).run();
        }
      }

      throw new HttpError(500, '链上打款失败，余额已退回');
    }

    if (withdrawalId) {
      try {
        await env.DB.prepare("UPDATE withdrawals SET status = 'completed' WHERE id = ?")
          .bind(withdrawalId).run();
      } catch (e) {
        console.error(`[CRITICAL] 提现已链上成功但本地状态更新失败 withdrawalId=${withdrawalId}:`, e);
        try {
          await env.DB.prepare(
            "INSERT INTO withdrawal_reconciliation_queue (withdrawal_id, user_id, amount, error, created_at) VALUES (?, ?, ?, ?, datetime('now'))"
          ).bind(withdrawalId, user_id, requestedAmount, e instanceof Error ? e.message : String(e)).run();
        } catch {
          try {
            await env.DB.prepare("UPDATE withdrawals SET error = ? WHERE id = ?")
              .bind(`[CRITICAL] completed更新失败且对账队列写入失败: ${e instanceof Error ? e.message : String(e)}`, withdrawalId).run();
          } catch {
            // 连 withdrawals.error 也写不进去，只能靠日志
          }
        }
      }
    }

    return jsonResponse({
      success: true,
      amount_ton: Number(sendAmount) / 1e9,
      amount_depin: requestedAmount,
      message: '提现成功'
    });

  } catch (err: any) {
    console.error('提现失败:', err);
    return unknownErrorToResponse(err);
  }
}
