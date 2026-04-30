const BASE_URL = "https://depin-hub.pages.dev";
const DEBUG_KEY = process.env.DEBUG_KEY || 'depin_dev_2026_secret_key';
const USER_ID = process.env.USER_ID || '8790610473';
// 直接用你自己的 W5 地址，左手倒右手！
const WALLET = "UQBx91a8jX2MHNxVGrtVAI0NCCt9X3F42dihso8P4FcxnDCM";
const AMOUNT = "1.0";

const body = {
  user_id: USER_ID,
  wallet_address: WALLET,
  amount: AMOUNT,
};

console.log(' 测试请求参数:');
console.log('  目标URL:', BASE_URL + '/api/withdraw');
console.log('  user_id:', USER_ID);
console.log('  wallet_address:', WALLET);
console.log('  amount:', AMOUNT);
console.log('');

try {
  const res = await fetch(BASE_URL + '/api/withdraw', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Debug-Key': DEBUG_KEY,
    },
    body: JSON.stringify(body),
  });

  const data = await res.json();

  console.log('📦 响应状态码:', res.status);
  console.log('📦 响应内容:');

  if (data.success) {
    console.log('\n  ✅ 提现成功!');
    for (const [k, v] of Object.entries(data)) {
      console.log(`  ${k}:`, v);
    }
  } else {
    console.log('\n  ❌ 提现失败!');
    for (const [k, v] of Object.entries(data)) {
      const marker = k === 'detail' ? '🔥' : ' ';
      console.log(`  ${marker} ${k}:`, v);
    }
  }

} catch (err) {
  console.log('💥 网络请求异常:', err.message);
}
