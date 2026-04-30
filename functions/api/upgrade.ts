import { Cell } from '@ton/core';

export async function onRequestPost(context: any) {
  const { request, env } = context;

  try {
    const body: any = await request.json();
    const { tg_id, transaction_boc, amount } = body;

    if (!tg_id || !transaction_boc || !amount) {
      return new Response(JSON.stringify({ error: "缺少必要参数" }), { status: 400 });
    }

    const expectedAmount = '10000000';
    if (String(amount) !== expectedAmount) {
      return new Response(JSON.stringify({ error: "支付金额不匹配" }), { status: 400 });
    }

    const expectedComment = `DEPIN_PRO_${tg_id}`;
    const txHash = await decodeTransactionHash(transaction_boc);

    const isPaid = await verifyTransactionOnChain(txHash, env.RECEIVER_WALLET, expectedAmount, expectedComment, env.TON_API_KEY);

    if (!isPaid) {
      return new Response(JSON.stringify({ error: "未在链上找到匹配的支付交易" }), { status: 400 });
    }

    const alreadyUsed = await env.DB.prepare(`
      SELECT 1 FROM transactions WHERE tx_hash = ?
    `).bind(txHash).first();

    if (alreadyUsed) {
      return new Response(JSON.stringify({ error: "该交易已被使用，请勿重复提交" }), { status: 400 });
    }

    const userInfo = await env.DB.prepare(`
      SELECT is_pro FROM users WHERE id = ?
    `).bind(tg_id).first();

    if (userInfo?.is_pro) {
      return new Response(JSON.stringify({ error: "您已经是 PRO 用户" }), { status: 400 });
    }

    const results = await env.DB.batch([
      env.DB.prepare("UPDATE users SET is_pro = 1 WHERE id = ?").bind(tg_id),
      env.DB.prepare("SELECT referred_by FROM users WHERE id = ?").bind(tg_id),
    ]);

    const referredBy = results[1]?.results?.[0]?.referred_by || null;

    if (referredBy && referredBy !== tg_id) {
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET balance = balance + 0.002 WHERE id = ?").bind(referredBy),
        env.DB.prepare("INSERT INTO commission_logs (from_user_id, to_user_id, amount, level, created_at) VALUES (?, ?, 0.002, 1, datetime('now'))").bind(tg_id, referredBy),
      ]);

      const refB = await env.DB.prepare("SELECT referred_by FROM users WHERE id = ?").bind(referredBy).first();
      const referredByB = refB?.referred_by || null;

      if (referredByB && referredByB !== tg_id && referredByB !== referredBy) {
        await env.DB.batch([
          env.DB.prepare("UPDATE users SET balance = balance + 0.0005 WHERE id = ?").bind(referredByB),
          env.DB.prepare("INSERT INTO commission_logs (from_user_id, to_user_id, amount, level, created_at) VALUES (?, ?, 0.0005, 2, datetime('now'))").bind(tg_id, referredByB),
        ]);
      }
    }

    await env.DB.prepare(`
      INSERT INTO transactions (tx_hash, user_id, amount, type, status, created_at)
      VALUES (?, ?, ?, 'upgrade', 'confirmed', datetime('now'))
    `).bind(txHash, tg_id, amount).run();

    return new Response(JSON.stringify({
      success: true,
      message: "升级成功！PRO 权益已永久保存至数据库，分红已发放到师傅账上。"
    }), {
      headers: { "Content-Type": "application/json" }
    });

  } catch (err: any) {
    console.error('升级失败:', err);
    return new Response(JSON.stringify({ error: err.message }), { status: err.message.includes('auth') ? 401 : 500 });
  }
}

async function decodeTransactionHash(boc: string): Promise<string> {
  try {
    const cell = Cell.fromBase64(boc);
    const hash = cell.hash();
    return hash.toString('hex');
  } catch (e: any) {
    console.error('解析 BOC 失败:', e);
    return boc.substring(0, 64);
  }
}

function decodeCommentFromBoc(base64Data: string): string | null {
  try {
    const cell = Cell.fromBase64(base64Data);
    const slice = cell.beginParse();
    
    const opcode = slice.loadUint(32);
    
    if (opcode === 0) {
      return slice.loadStringTail();
    }
    
    return null;
  } catch (e: any) {
    console.error('BOC 解码失败:', e.message);
    return null;
  }
}

async function verifyTransactionOnChain(
  txHash: string,
  receiverWallet: string,
  expectedAmount: string,
  expectedComment: string,
  apiKey: string
): Promise<boolean> {
  const baseUrl = 'https://toncenter.com/api/v2/getTransactions';

  try {
    const response = await fetch(`${baseUrl}?address=${receiverWallet}&limit=20`, {
      headers: {
        'X-Toncenter-Apikey': apiKey || '',
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) {
      console.error(`TON API 返回: ${response.status}`);
      return false;
    }

    const data = await response.json();
    const transactions = data?.result || [];
    
    console.log(`找到 ${transactions.length} 条交易记录，开始解析...`);

    for (const tx of transactions) {
      const inMsg = tx?.in_msg;
      if (!inMsg) continue;

      const txAmount = String(inMsg?.value || '0');
      if (txAmount !== expectedAmount) continue;

      const now = Math.floor(Date.now() / 1000);
      const txTime = tx?.utime || tx?.now || 0;
      const timeDiff = Math.abs(now - txTime);

      if (timeDiff > 3600) continue;

      const msgData = inMsg?.msg_data;
      
      if (msgData && typeof msgData === 'string') {
        const decodedComment = decodeCommentFromBoc(msgData);
        
        if (decodedComment) {
          console.log(`成功解码备注: ${decodedComment}`);
          if (decodedComment === expectedComment) {
            return true;
          }
        } else {
          console.error(`[DEBUG] 无法从 msg_data 解码备注，原始数据: ${msgData}`);
        }
      } else {
        const msgBody = inMsg?.message || inMsg?.body || '';
        if (msgBody) {
          console.log(`找到明文备注: ${msgBody}`);
          if (msgBody === expectedComment) {
            return true;
          }
        } else {
          console.error(`[DEBUG] msg_data 为空或格式未知，交易数据: ${JSON.stringify(inMsg)}`);
        }
      }

      const txHashInChain = tx?.hash || '';
      if (txHashInChain.includes(txHash.substring(0, 16))) {
        return true;
      }
    }

    console.log(`未找到匹配的交易，检查了 ${transactions.length} 条记录`);
    return false;

  } catch (e: any) {
    console.error('验证链上交易失败:', e);
    return false;
  }
}
