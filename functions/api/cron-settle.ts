export async function onRequestGet(context: any) {
  const { env } = context;

  try {
    const { results: devices } = await env.DB.prepare(
      "SELECT user_id, mining_power, id FROM devices WHERE status = 'active'"
    ).all();

    if (devices.length === 0) {
      return new Response("没有找到活跃设备", { status: 200 });
    }

    for (const device of devices) {
      await env.DB.prepare("UPDATE users SET balance = balance + ? WHERE id = ?")
        .bind(device.mining_power, device.user_id).run();
      
      await env.DB.prepare("INSERT INTO earnings_log (user_id, amount, device_id) VALUES (?, ?, ?)")
        .bind(device.user_id, device.mining_power, device.id).run();
    }

    return new Response(`成功！已为 ${devices.length} 台设备发放收益。`, { status: 200 });
  } catch (err: any) {
    return new Response(`炸了: ${err.message}`, { status: 500 });
  }
}
