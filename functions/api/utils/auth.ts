export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}

export interface VerifiedUser {
  user_id: string;
  user: TelegramUser;
}

const MAX_INIT_DATA_AGE_SECONDS = 24 * 60 * 60;

function timingSafeEqualHex(left: string, right: string): boolean {
  if (left.length !== right.length) {
    return false;
  }

  let diff = 0;
  for (let i = 0; i < left.length; i++) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }

  return diff === 0;
}

export async function verifyTelegramAuth(
  initData: string,
  botToken: string,
): Promise<VerifiedUser> {
  if (!botToken?.trim()) {
    throw new Error('Missing Telegram bot token');
  }

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  const authDateRaw = params.get('auth_date');
  params.delete('hash');

  if (!hash) {
    throw new Error('Missing Telegram hash');
  }

  const authDate = Number(authDateRaw);
  if (!Number.isFinite(authDate) || authDate <= 0) {
    throw new Error('Missing Telegram auth_date');
  }

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - authDate) > MAX_INIT_DATA_AGE_SECONDS) {
    throw new Error('Telegram authentication expired');
  }

  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secretKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const secret = await crypto.subtle.sign(
    'HMAC',
    secretKey,
    new TextEncoder().encode(botToken)
  );

  const key = await crypto.subtle.importKey(
    'raw',
    secret,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(dataCheckString)
  );

  const expectedHash = Array.from(new Uint8Array(signature))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  if (!timingSafeEqualHex(hash, expectedHash)) {
    throw new Error('Invalid Telegram authentication');
  }

  const userParam = params.get('user');
  if (!userParam) {
    throw new Error('Missing user data in initData');
  }

  const user: TelegramUser = JSON.parse(userParam);

  return {
    user_id: String(user.id),
    user
  };
}

export function getInitDataFromRequest(request: Request): string | null {
  return request.headers.get('X-Telegram-Init-Data');
}
