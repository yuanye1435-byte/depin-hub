const API_KEY = process.env.API_KEY?.trim();
const RAW_API_URL = process.env.API_URL?.trim() || 'https://api.onestar.tech';
const MODEL = process.env.MODEL?.trim() || 'deepseekv4pro';
const MODELS = process.env.MODELS?.trim();
const PROMPT = process.env.PROMPT?.trim() || '请简短回复：API 联通成功。';

function resolveChatCompletionsUrl(apiUrl: string): string {
  const trimmed = apiUrl.replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed;
  }

  if (trimmed.endsWith('/v1')) {
    return `${trimmed}/chat/completions`;
  }

  return `${trimmed}/v1/chat/completions`;
}

function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 10) {
    return '***';
  }

  return `${apiKey.slice(0, 6)}...${apiKey.slice(-4)}`;
}

type ModelTestResult = {
  model: string;
  status: number;
  statusText: string;
  elapsedMs: number;
  ok: boolean;
  body: string;
  contentType: string;
};

async function testModel(apiUrl: string, apiKey: string, model: string): Promise<ModelTestResult> {
  const payload = {
    model,
    stream: false,
    messages: [
      {
        role: 'user',
        content: PROMPT,
      },
    ],
  };

  const startedAt = Date.now();
  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
  });
  const elapsedMs = Date.now() - startedAt;
  const contentType = response.headers.get('content-type') || '';
  const body = await response.text();

  return {
    model,
    status: response.status,
    statusText: response.statusText,
    elapsedMs,
    ok: response.ok,
    body,
    contentType,
  };
}

function getCandidateModels(): string[] {
  if (MODELS) {
    return MODELS
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }

  return [MODEL];
}

function printResponseBody(result: ModelTestResult) {
  if (result.contentType.includes('application/json')) {
    try {
      const json = JSON.parse(result.body);
      console.log(JSON.stringify(json, null, 2));
      return;
    } catch {
      // Fall through and print raw text.
    }
  }

  console.log(result.body);
}

async function main() {
  if (!API_KEY) {
    throw new Error('缺少 API_KEY 环境变量');
  }

  const apiUrl = resolveChatCompletionsUrl(RAW_API_URL);
  const candidateModels = getCandidateModels();

  console.log('开始测试 API...');
  console.log(`接口地址: ${apiUrl}`);
  console.log(`模型列表: ${candidateModels.join(', ')}`);
  console.log(`密钥: ${maskApiKey(API_KEY)}`);
  console.log('');

  const results: ModelTestResult[] = [];
  for (const model of candidateModels) {
    console.log(`测试模型: ${model}`);
    const result = await testModel(apiUrl, API_KEY, model);
    results.push(result);

    console.log(`HTTP 状态: ${result.status} ${result.statusText}`);
    console.log(`耗时: ${result.elapsedMs} ms`);
    console.log('响应内容:');
    printResponseBody(result);
    console.log('');
  }

  const successful = results.filter((item) => item.ok);
  console.log('汇总结果:');
  for (const result of results) {
    console.log(`- ${result.model}: ${result.status} ${result.statusText}`);
  }

  if (successful.length === 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`请求失败: ${message}`);
  process.exitCode = 1;
});
