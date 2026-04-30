import { verifyTelegramAuth, getInitDataFromRequest, getDebugKeyFromRequest } from './utils/auth';

const FETCH_TIMEOUT = 15000;

function fetchWithTimeout(url: string, options: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
  
  return fetch(url, {
    ...options,
    signal: controller.signal
  }).finally(() => clearTimeout(timeoutId));
}

async function processPaymentVerification(
  env: any,
  hash: string,
  user_id: string,
  device_id: number
): Promise<void> {
  const TON_API_KEY = env.TON_API_KEY || '';
  const TON_API_URL = 'https://testnet.toncenter.com/api/v2/getTransactionByHash';
  let txData: any = null;
  let attempts = 0;
  const maxAttempts = 5;
  const retryDelay = 3000;

  while (attempts < maxAttempts) {
    try {
      const response = await fetchWithTimeout(
        `${TON_API_URL}?hash=${encodeURIComponent(hash)}&apikey=${TON_API_KEY}`,
        { method: 'GET' }
      );
      txData = await response.json();
      
      if (txData && txData.ok === true) {
        break;
      }
    } catch (e) {
      console.log(`链上查询第 ${attempts + 1} 次失败:`, e);
    }
    
    attempts++;
    if (attempts < maxAttempts) {
      await new Promise(resolve => setTimeout(resolve, retryDelay));
    }
  }

  if (!txData || txData.ok !== true) {
    console.log('链上查询失败，稍后重试');
    return;
  }

  const transaction = txData.result;
  if (!transaction || transaction.status !== 'finalized') {
    console.log('交易未确认');
    return;
  }

  const toAddress = transaction.in_msg?.destination;
  const expectedAddress = env.TESTNET_WALLET_ADDRESS || '0QB-xdrab9UjchXqnlWSGec_ZxiX_jwI50qCOAyucNtJEtdq';
  
  if (!toAddress || toAddress !== expectedAddress) {
    console.log('接收地址不匹配');
    return;
  }

  const amount = transaction.in_msg?.value;
  const expectedAmount = '10000000';
  if (!amount || amount !== expectedAmount) {
    console.log('金额不正确');
    return;
  }

  await env.DB.exec(`BEGIN`);
  try {
    await env.DB.prepare(
      'INSERT INTO payments (tx_hash, user_id, device_id, amount, created_at) VALUES (?, ?, ?, ?, datetime(?))'
    ).bind(hash, user_id, device_id, amount, 'now').run();

    await env.DB.prepare(
      'UPDATE devices SET tier = ?, hashrate = ? WHERE id = ?'
    ).bind('Pro', 5.0, device_id).run();

    await env.DB.exec(`COMMIT`);
    console.log('支付验证成功，设备已升级');
  } catch (dbError) {
    await env.DB.exec(`ROLLBACK`);
    console.error('数据库操作失败:', dbError);
  }
}

export async function onRequestPost(context: any) {
  const { request, env } = context;
  
  try {
    const initData = getInitDataFromRequest(request);
    const debugKey = getDebugKeyFromRequest(request);
    
    if (!initData && !debugKey && !env.DEBUG_BYPASS) {
      return new Response(JSON.stringify({ success: false, error: '缺少授权' }), { status: 401 });
    }

    const verifiedUser = await verifyTelegramAuth(
      initData || '', 
      env.BOT_TOKEN, 
      env.DEBUG_BYPASS === 'true',
      debugKey || undefined
    );

    const { boc, user_id, device_id } = await request.json();
    
    if (!boc || !user_id || !device_id) {
      return new Response(JSON.stringify({ success: false, error: '参数不完整' }), { status: 400 });
    }

    if (user_id !== verifiedUser.user_id) {
      return new Response(JSON.stringify({ success: false, error: '用户不匹配' }), { status: 403 });
    }

    const hash = boc;

    const existing = await env.DB.prepare(
      'SELECT * FROM payments WHERE tx_hash = ?'
    ).bind(hash).first();

    if (existing) {
      return new Response(JSON.stringify({ success: false, error: '该交易已处理过' }), { status: 409 });
    }

    if (env.DEBUG_BYPASS === 'true' || debugKey) {
      await env.DB.exec(`BEGIN`);
      try {
        await env.DB.prepare(
          'INSERT INTO payments (tx_hash, user_id, device_id, amount, created_at) VALUES (?, ?, ?, ?, datetime(?))'
        ).bind(hash, user_id, device_id, '10000000', 'now').run();

        await env.DB.prepare(
          'UPDATE devices SET tier = ?, hashrate = ? WHERE id = ?'
        ).bind('Pro', 5.0, device_id).run();

        await env.DB.exec(`COMMIT`);

        return new Response(JSON.stringify({ 
          success: true, 
          message: '开发者模式：支付验证成功，设备已升级' 
        }), { status: 200 });
      } catch (dbError) {
        await env.DB.exec(`ROLLBACK`);
        throw dbError;
      }
    }

    if (context.waitUntil) {
      context.waitUntil(processPaymentVerification(env, hash, user_id, device_id));
    } else {
      processPaymentVerification(env, hash, user_id, device_id).catch(console.error);
    }

    return new Response(JSON.stringify({ 
      success: true, 
      message: '正在后台核实，请稍后刷新' 
    }), { status: 202 });

  } catch (error: any) {
    console.error('支付验证失败:', error);
    return new Response(JSON.stringify({ 
      success: false, 
      error: error.message || '服务器内部错误' 
    }), { status: 500 });
  }
}
