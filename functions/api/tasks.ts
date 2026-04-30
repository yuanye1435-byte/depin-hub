import { verifyTelegramAuth, getInitDataFromRequest, getDebugKeyFromRequest } from './utils/auth';

export async function onRequestGet(context: any) {
  const { request, env } = context;

  try {
    const initData = getInitDataFromRequest(request);
    const debugKey = getDebugKeyFromRequest(request);

    if (!initData && !debugKey && !env.DEBUG_BYPASS) {
      return new Response(JSON.stringify({ error: "Missing X-Telegram-Init-Data header" }), { status: 401 });
    }

    const { user_id } = await verifyTelegramAuth(
      initData || '',
      env.BOT_TOKEN,
      env.DEBUG_BYPASS === 'true',
      debugKey || undefined
    );

    const tasksResult = await env.DB.prepare(`
      SELECT t.*, ut.completed_at,
             CASE WHEN ut.user_id IS NOT NULL THEN 1 ELSE 0 END as is_completed
      FROM tasks t
      LEFT JOIN user_tasks ut ON t.id = ut.task_id AND ut.user_id = ?
      ORDER BY t.id ASC
    `).bind(user_id).all();

    return new Response(JSON.stringify({
      tasks: tasksResult.results || []
    }), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
}

export async function onRequestPost(context: any) {
  const { request, env } = context;

  try {
    const initData = getInitDataFromRequest(request);
    const debugKey = getDebugKeyFromRequest(request);

    if (!initData && !debugKey && !env.DEBUG_BYPASS) {
      return new Response(JSON.stringify({ error: "Missing X-Telegram-Init-Data header" }), { status: 401 });
    }

    const { user_id } = await verifyTelegramAuth(
      initData || '',
      env.BOT_TOKEN,
      env.DEBUG_BYPASS === 'true',
      debugKey || undefined
    );

    const body: any = await request.json();
    const { task_id } = body;

    if (!task_id) {
      return new Response(JSON.stringify({ error: "缺少 task_id" }), { status: 400 });
    }

    const existingTask = await env.DB.prepare(`
      SELECT * FROM user_tasks WHERE user_id = ? AND task_id = ?
    `).bind(user_id, task_id).all();

    if (existingTask.results && existingTask.results.length > 0) {
      return new Response(JSON.stringify({ error: "此任务已完成", already_completed: true }), { status: 400 });
    }

    const task = await env.DB.prepare(`
      SELECT * FROM tasks WHERE id = ?
    `).bind(task_id).all();

    if (!task.results || task.results.length === 0) {
      return new Response(JSON.stringify({ error: "任务不存在" }), { status: 404 });
    }

    const taskData = task.results[0];

    await env.DB.prepare(`
      INSERT INTO user_tasks (user_id, task_id, completed_at) VALUES (?, ?, datetime('now'))
    `).bind(user_id, task_id).run();

    const onlineDevice = await env.DB.prepare(`
      SELECT id FROM devices WHERE user_id = ? AND status = 'online' ORDER BY id ASC LIMIT 1
    `).bind(user_id).all();

    if (onlineDevice.results && onlineDevice.results.length > 0) {
      await env.DB.prepare(`
        UPDATE devices SET hashrate = hashrate + ? WHERE id = ?
      `).bind(taskData.reward_hashrate, onlineDevice.results[0].id).run();
    } else {
      await env.DB.prepare(`
        INSERT INTO devices (user_id, device_name, status, earnings, hashrate) VALUES (?, '🎯 Task Reward', 'online', 0, ?)
      `).bind(user_id, taskData.reward_hashrate).run();
    }

    return new Response(JSON.stringify({
      success: true,
      reward_hashrate: taskData.reward_hashrate,
      message: `🎉 任务完成！获得 +${taskData.reward_hashrate} 算力奖励`
    }), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
}