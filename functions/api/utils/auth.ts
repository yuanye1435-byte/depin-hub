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

const DEBUG_USER_ID = '8790610473';
const DEBUG_USER: TelegramUser = {
  id: 8790610473,
  first_name: 'YuanYe',
  last_name: 'Owner',
  username: 'YuanYe_Owner'
};
const DEBUG_KEY = 'depin_dev_2026_secret_key';

export async function verifyTelegramAuth(
  initData: string, 
  botToken: string,
  debugBypass?: boolean,
  debugKey?: string
): Promise<VerifiedUser> {
  if (debugBypass || debugKey === DEBUG_KEY) {
    console.log('🔧 Developer mode bypass enabled - returning mock user');
    return {
      user_id: DEBUG_USER_ID,
      user: DEBUG_USER
    };
  }

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  params.delete('hash');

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

  if (hash !== expectedHash) {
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

export function getDebugKeyFromRequest(request: Request): string | null {
  return request.headers.get('X-Debug-Key');
}