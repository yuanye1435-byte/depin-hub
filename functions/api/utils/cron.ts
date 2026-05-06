export function authorizeCronRequest(
  request: Request,
  env: { CRON_SECRET?: string }
): Response | null {
  const expectedSecret = env.CRON_SECRET?.trim();
  if (!expectedSecret) {
    return new Response(JSON.stringify({ error: 'CRON_SECRET 未配置' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const auth = request.headers.get('Authorization');
  if (auth !== `Bearer ${expectedSecret}`) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return null;
}
