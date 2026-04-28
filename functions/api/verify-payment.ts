import { verifyTelegramAuth, getInitDataFromRequest, getDebugKeyFromRequest } from './utils/auth';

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

    const TON_API_KEY = env.TON_API_KEY || '';
    let txData;
    try {
      const response = await fetch(
        `https://toncenter.com/api/v2/getTransactionByHash?hash=${encodeURIComponent(hash)}&apikey=${TON_API_KEY}`,
        { method: 'GET' }
      );
      txData = await response.json();
    } catch (e) {
      return new Response(JSON.stringify({ success: false, error: '链上查询失败' }), { status: 500 });
    }

    if (!txData || txData.ok !== true) {
      return new Response(JSON.stringify({ success: false, error: '交易不存在' }), { status: 404 });
    }

    const transaction = txData.result;
    if (!transaction || transaction.status !== 'finalized') {
      return new Response(JSON.stringify({ success: false, error: '交易未确认' }), { status: 400 });
    }

    const toAddress = transaction.in_msg?.destination;
    const expectedAddress = env.MAINNET_WALLET_ADDRESS || 'UQDf6eK-x-Wi5MC4j6M_5xZBPkqkRvaP_5F6NqDqT5K4d9hM';
    
    if (!toAddress || toAddress !== expectedAddress) {
      return new Response(JSON.stringify({ success: false, error: '接收地址不匹配' }), { status: 403 });
    }

    const amount = transaction.in_msg?.value;
    const expectedAmount = '10000000';
    if (!amount || amount !== expectedAmount) {
      return new Response(JSON.stringify({ success: false, error: '金额不正确' }), { status: 400 });
    }

    const comment = transaction.in_msg?.message || '';
    const expectedComment = `upgrade:${user_id}:${device_id}`;
    
    if (comment !== expectedComment) {
      return new Response(JSON.stringify({ success: false, error: '备注不匹配' }), { status: 400 });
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
    } catch (dbError) {
      await env.DB.exec(`ROLLBACK`);
      throw dbError;
    }

    return new Response(JSON.stringify({ 
      success: true, 
      message: '支付验证成功，设备已升级' 
    }), { status: 200 });

  } catch (error: any) {
    console.error('支付验证失败:', error);
    return new Response(JSON.stringify({ 
      success: false, 
      error: error.message || '服务器内部错误' 
    }), { status: 500 });
  }
}