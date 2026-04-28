export async function onRequestPost(context: any) {
  const { env } = context;

  try {
    const baseYield = 0.0005 + Math.random() * 0.0002;

    const { meta } = await env.DB.prepare(`
      UPDATE devices
      SET
        earnings = earnings + (${baseYield} * COALESCE(hashrate, 1.0)),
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