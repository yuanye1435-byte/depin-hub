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

import { verifyTelegramAuth, getInitDataFromRequest, getDebugKeyFromRequest } from './utils/auth';

export async function onRequestPost(context: any) {
  const { request, env } = context;

  try {
    const initData = getInitDataFromRequest(request);
    const debugKey = getDebugKeyFromRequest(request);

    if (!initData && !debugKey && !env.DEBUG_BYPASS) {
      return new Response(JSON.stringify({ error: "Missing X-Telegram-Init-Data header" }), { status: 401 });
    }

    const { user_id } = await verifyTelegramAuth(
      initData || '',
      env.BOT_TOKEN,
      env.DEBUG_BYPASS === 'true',
      debugKey || undefined
    );

    const body: any = await request.json();
    const { userAddress } = body;

    if (!userAddress) {
      return new Response(JSON.stringify({ error: "缺少用户收款地址", received: body }), { status: 400 });
    }

    const WITHDRAW_MNEMONIC = env.WITHDRAW_MNEMONIC;
    if (!WITHDRAW_MNEMONIC) {
      return new Response(JSON.stringify({ error: "服务器配置错误：缺少提现助记词" }), { status: 500 });
    }

    const { mnemonicToWalletKey } = await import('@ton/crypto');
    const { WalletContractV4, TonClient, toNano, Address } = await import('@ton/ton');
    const { internal, comment } = await import('@ton/core');

    const lockResult = await env.DB.prepare(`
      INSERT INTO claim_locks (user_id, locked_at)
      VALUES (?, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id) DO UPDATE SET locked_at = CURRENT_TIMESTAMP
    `).bind(user_id).run();

    if (!lockResult.success) {
      return new Response(JSON.stringify({ error: "获取提现锁失败" }), { status: 429 });
    }

    try {
      const lockCheck = await env.DB.prepare(`
        SELECT locked_at FROM claim_locks WHERE user_id = ?
      `).bind(user_id).all();

      if (lockCheck.results.length === 0) {
        await env.DB.prepare(`DELETE FROM claim_locks WHERE user_id = ?`).bind(user_id).run();
        return new Response(JSON.stringify({ error: "系统繁忙，请稍后重试" }), { status: 429 });
      }

      const { results: totalResult } = await env.DB.prepare(`
        SELECT SUM(earnings) as total FROM devices WHERE user_id = ?
      `).bind(user_id).all();

      const total = totalResult[0]?.total || 0;

      if (total <= 0) {
        await env.DB.prepare(`DELETE FROM claim_locks WHERE user_id = ?`).bind(user_id).run();
        return new Response(JSON.stringify({ error: "余额为 0，没钱可提" }), { status: 400 });
      }

      const sendAmount = toNano((total * 0.01).toFixed(9));

      try {
        const keyPair = await mnemonicToWalletKey(WITHDRAW_MNEMONIC.split(' '));
        const wallet = WalletContractV4.create({ publicKey: keyPair.publicKey, workchain: 0 });

        const clientOptions: any = {
          endpoint: 'https://testnet.toncenter.com/api/v2/jsonRPC',
          timeout: 30000
        };
        if (env.TONCENTER_API_KEY && env.TONCENTER_API_KEY.trim()) {
          clientOptions.apiKey = env.TONCENTER_API_KEY;
        }
        const client = new TonClient(clientOptions);

        const contract = client.open(wallet);
        
        console.log('准备获取钱包 seqno...');
        let seqno = 0;
        for (let attempt = 1; attempt <= 2; attempt++) {
          try {
            const seqnoPromise = contract.getSeqno();
            seqno = await Promise.race([
              seqnoPromise,
              new Promise<never>((_, reject) => setTimeout(() => reject(new Error('获取 seqno 超时')), 20000))
            ]);
            console.log(`获取 seqno 成功: ${seqno}`);
            break;
          } catch (e) {
            if (attempt === 2) throw e;
            console.log(`第 ${attempt} 次获取 seqno 失败，重试中...`);
            await new Promise(r => setTimeout(r, 1000));
          }
        }

        const toAddress = Address.parse(userAddress);
        console.log(`准备打款到地址: ${userAddress}, 金额: ${sendAmount}`);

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

        console.log('链上打款成功');

      } catch (error: any) {
        const errorDetail = `链上报错: ${error.message || '未知错误'} | 详情: ${JSON.stringify(error)}`;
        console.error('TON 打款细节错误:', error);
        
        await env.DB.prepare('DELETE FROM claim_locks WHERE user_id = ?').bind(user_id).run();
        
        return new Response(JSON.stringify({ error: errorDetail }), { status: 500 });
      }

      await env.DB.prepare(`
        UPDATE devices SET earnings = 0 WHERE user_id = ?
      `).bind(user_id).run();

      const referral = await env.DB.prepare(`
        SELECT inviter_id FROM referrals WHERE invitee_id = ?
      `).bind(user_id).all();

      let referralBonus = 0;
      if (referral.results && referral.results.length > 0) {
        const inviterId = referral.results[0].inviter_id;
        referralBonus = total * 0.1;

        const existingReward = await env.DB.prepare(`
          SELECT id, earnings FROM devices WHERE user_id = ? AND device_name = '✨ Referral Reward'
        `).bind(inviterId).all();

        if (existingReward.results && existingReward.results.length > 0) {
          await env.DB.prepare(`
            UPDATE devices SET earnings = earnings + ? WHERE user_id = ? AND device_name = '✨ Referral Reward'
          `).bind(referralBonus, inviterId).run();
        } else {
          await env.DB.prepare(`
            INSERT INTO devices (user_id, device_name, earnings, status) VALUES (?, '✨ Referral Reward', ?, 'online')
          `).bind(inviterId, referralBonus).run();
        }
      }

      await env.DB.prepare(`DELETE FROM claim_locks WHERE user_id = ?`).bind(user_id).run();

      return new Response(JSON.stringify({
        success: true,
        claimed: total,
        sent_ton: Number(sendAmount) / 1e9,
        referral_bonus: referralBonus,
        message: `成功提现 ${total.toFixed(4)} DEPIN，已打款 ${(total * 0.01).toFixed(6)} TON 至链上`
      }), {
        headers: { "Content-Type": "application/json" }
      });

    } catch (dbError: any) {
      await env.DB.prepare(`DELETE FROM claim_locks WHERE user_id = ?`).bind(user_id).run();
      console.error('数据库操作失败:', dbError);
      return new Response(JSON.stringify({ error: `数据库操作失败: ${dbError.message}` }), { status: 500 });
    }

  } catch (err: any) {
    console.error('提现失败:', err);
    return new Response(JSON.stringify({ error: err.message }), { status: err.message.includes('auth') ? 401 : 500 });
  }
}