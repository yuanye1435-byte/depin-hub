export async function onRequestPost(context: any) {
  const { request, env } = context;

  const auth = request.headers.get('Authorization');
  if (auth !== 'Bearer CRON_SECRET_2026') {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }

  try {
    const { meta } = await env.DB.prepare(`
      UPDATE devices
      SET earnings = earnings + (0.0005 * COALESCE(hashrate, 1.0)),
          last_seen = datetime('now')
      WHERE status = 'online'
    `).run();

    return new Response(JSON.stringify({
      success: true,
      message: "全网清算完成",
      changes: meta.changes
    }), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
}

export async function onRequestGet(context: any) {
  return new Response(JSON.stringify({ error: "Use POST method" }), { status: 405 });
}