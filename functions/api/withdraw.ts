import { verifyTelegramAuth, getInitDataFromRequest, getDebugKeyFromRequest } from './utils/auth';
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

import { getHttpEndpoint } from '@orbs-network/ton-access';
import { TonClient, WalletContractV4, internal } from '@ton/ton';
import { mnemonicToPrivateKey } from '@ton/crypto';
import { toNano, SendMode } from '@ton/core';

const FEE = 0.02;
const MIN_WITHDRAW = 0.1;

export async function onRequestPost(context: any) {
  const { request, env } = context;

  let user_id: string | undefined;
  let totalDeduction: number = 0;
  let hasDeducted: boolean = false;

  try {
    const initData = getInitDataFromRequest(request);
    const debugKey = getDebugKeyFromRequest(request);

    if (!initData && !debugKey && !env.DEBUG_BYPASS) {
      return new Response(JSON.stringify({ error: "Missing X-Telegram-Init-Data header" }), { status: 401 });
    }

    user_id = await verifyTelegramAuth(
      initData || '',
      env.BOT_TOKEN,
      env.DEBUG_BYPASS === 'true',
      debugKey || undefined
    ).then(r => r.user_id);

    const body = await request.json();
    const { wallet_address, amount } = body;

    const targetWallet = wallet_address?.trim();
    if (!user_id || !targetWallet || !amount) {
      return new Response(JSON.stringify({ error: "参数缺失" }), { status: 400 });
    }

    const ownership = await env.DB.prepare(`
      SELECT user_id FROM bound_wallets WHERE wallet_address = ?
    `).bind(targetWallet).first();

    if (!ownership) {
      return new Response(JSON.stringify({ error: "该钱包未绑定到当前账号，请先绑定" }), { status: 400 });
    }

    if (ownership.user_id !== user_id) {
      return new Response(JSON.stringify({ error: "该钱包不属于当前账号，无法提现" }), { status: 400 });
    }

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return new Response(JSON.stringify({ error: "提现金额格式无效" }), { status: 400 });
    }

    if (numAmount < MIN_WITHDRAW) {
      return new Response(JSON.stringify({ error: `单笔提现不能低于 ${MIN_WITHDRAW} TON` }), { status: 400 });
    }

    totalDeduction = numAmount + FEE;
    const nanoAmount = toNano(numAmount.toString());

    const user = await env.DB.prepare("SELECT balance FROM users WHERE id = ?").bind(user_id).first();
    if (!user || user.balance < totalDeduction) {
      return new Response(JSON.stringify({ error: "余额不足 (包含0.02手续费)" }), { status: 400 });
    }

    await env.DB.prepare("UPDATE users SET balance = balance - ? WHERE id = ?").bind(totalDeduction, user_id).run();
    hasDeducted = true;

    const result = await env.DB.prepare(
      `INSERT INTO withdrawals (user_id, amount, actual_amount, wallet_address, status, fee, created_at) VALUES (?, ?, ?, ?, 'processing', ?, datetime('now')) RETURNING id`
    ).bind(user_id, numAmount, numAmount, targetWallet, FEE).first();
    const withdrawalId = result.id;

    const mnemonicArray = env.HOT_WALLET_MNEMONIC.trim().split(/\s+/);
    const keyPair = await mnemonicToPrivateKey(mnemonicArray);
    const endpoint = await getHttpEndpoint({ network: 'testnet' });
    const client = new TonClient({ endpoint, timeout: 30000 });

    const walletContract = WalletContractV4.create({
      workchain: 0,
      publicKey: keyPair.publicKey,
    });

    const wallet = client.open(walletContract);
    const seqno = await wallet.getSeqno();

    await wallet.sendTransfer({
      seqno,
      secretKey: keyPair.secretKey,
      messages: [
        internal({
          to: targetWallet,
          value: nanoAmount,
          bounce: false,
          body: "Withdrawal",
        })
      ],
      sendMode: SendMode.PAY_GAS_SEPARATELY | SendMode.IGNORE_ERRORS,
    });

    await env.DB.prepare(`UPDATE withdrawals SET status = 'completed' WHERE id = ?`).bind(withdrawalId).run();

    return new Response(JSON.stringify({
      success: true,
      message: '提现成功',
      addr: targetWallet
    }));

  } catch (err: any) {
    if (hasDeducted && user_id && totalDeduction > 0) {
      try {
        await env.DB.prepare("UPDATE users SET balance = balance + ? WHERE id = ?")
          .bind(totalDeduction, user_id).run();
      } catch (refundErr) {
        console.error("退款暴毙:", refundErr);
      }
    }

    console.error('[Withdraw] 请求处理失败:', err);
    return new Response(JSON.stringify({
      error: "提现失败，余额已退回",
      detail: err.message
    }), { status: 500 });
  }
}
