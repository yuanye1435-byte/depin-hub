export function buildUserMatchClause(columnPrefix = ''): string {
  const prefix = columnPrefix ? `${columnPrefix}.` : '';
  return `(${prefix}tg_id = ? OR CAST(${prefix}id AS TEXT) = ?)`;
}

export function getUserMatchBindings(userId: string): [string, string] {
  return [userId, userId];
}

const ALLOWED_FIELDS = new Set([
  '*',
  'is_pro',
  'balance, username, is_pro',
  'balance, is_pro',
  '1',
]);

function validateFields(fields: string): string {
  if (ALLOWED_FIELDS.has(fields)) {
    return fields;
  }
  throw new Error(`Rejected non-allowlisted fields argument: ${fields}`);
}

export async function findUserByExternalId(
  db: { prepare(query: string): { bind(...v: unknown[]): { first(): Promise<Record<string, any> | null> } } },
  userId: string,
  fields = '*'
): Promise<Record<string, any> | null> {
  const safeFields = validateFields(fields);
  return db.prepare(
    `SELECT ${safeFields} FROM users WHERE ${buildUserMatchClause()}`
  ).bind(...getUserMatchBindings(userId)).first();
}

export async function getLatestBoundWallet(
  db: { prepare(query: string): { bind(...v: unknown[]): { first(): Promise<Record<string, any> | null> } } },
  userId: string
): Promise<string> {
  const row = await db.prepare(`
    SELECT wallet_address
    FROM bound_wallets
    WHERE user_id = ?
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  `).bind(userId).first();

  return row?.wallet_address || '';
}

export async function getDirectInviter(
  db: { prepare(query: string): { bind(...v: unknown[]): { first(): Promise<Record<string, any> | null> } } },
  inviteeId: string
): Promise<string | null> {
  const row = await db.prepare(
    'SELECT inviter_id FROM referrals WHERE invitee_id = ?'
  ).bind(inviteeId).first();

  return row?.inviter_id || null;
}
