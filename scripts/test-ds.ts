import * as https from 'https';
import { IncomingMessage } from 'http';

const API_KEY = 'sk-HWCe51a26kwihAn4Ps5625NocXcj165O44WLjDmVTgoJ3t0E'; 
const API_URL = 'https://openclawroot.com/v1/chat/completions'; 

const requestData = JSON.stringify({
  model: "deepseek-reasoner", 
  messages: [{ role: "user", content: "用 Python 写一个红黑树，并详细解释每一行代码。要求输出尽可能长。" }],
  stream: true
});

const options = {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${API_KEY}`
  }
};

console.log('🚀 发送请求，测试 DSV4 响应速度...\n');
const startTime = Date.now();
let firstTokenTime: number | null = null; // 明确声明类型
let tokenCount = 0;

const req = https.request(API_URL, options, (res: IncomingMessage) => { // 明确参数类型
console.log(`HTTP 状态码: ${res.statusCode}`); // 看看是不是 200
  res.on('data', (chunk: Buffer) => {
    const rawData = chunk.toString();
    console.log('\n--- 原始数据收悉 ---');
    console.log(rawData); 
    console.log('--- 结束 ---\n');
  });

  res.on('end', () => {
    const endTime = Date.now();
    const totalTime = (endTime - startTime) / 1000;
    console.log(`\n\n✅ 测试完成！`);
    console.log(`总耗时: ${totalTime.toFixed(2)} 秒`);
    console.log(`粗略速度估算: ${(tokenCount / totalTime).toFixed(2)} tokens/秒`);
  });
});

req.on('error', (e: Error) => { // 明确 e 为 Error
  console.error('\n❌ 请求报错了:', e.message);
  console.log('可能是接口地址不对，或者网站需要特殊代理。');
});

req.write(requestData);
req.end();