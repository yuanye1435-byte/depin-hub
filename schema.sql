-- 用户设备表
CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  status TEXT DEFAULT 'online',
  earnings REAL DEFAULT 0,
  last_seen DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 插入一条初始测试数据 (把 user_id 换成你自己的 TG ID 也可以)
INSERT INTO devices (user_id, device_name, status, earnings) 
VALUES ('system', 'YuanYe-Flow-Z13', 'online', 0.88);