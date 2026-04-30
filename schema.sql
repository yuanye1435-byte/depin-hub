-- 用户设备表
CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  status TEXT DEFAULT 'active',
  mining_power REAL DEFAULT 0.1,
  last_claim_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 邀请关系表
CREATE TABLE IF NOT EXISTS referrals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inviter_id TEXT NOT NULL,
  invitee_id TEXT NOT NULL UNIQUE,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 提现锁表（防重入）
CREATE TABLE IF NOT EXISTS claim_locks (
  user_id TEXT PRIMARY KEY,
  locked_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 缓存表（用于排行榜等数据缓存）
CREATE TABLE IF NOT EXISTS cache_store (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 任务表（空投任务中心）
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  reward_hashrate REAL DEFAULT 0.5,
  link TEXT,
  type TEXT DEFAULT 'social'
);

-- 用户任务完成记录表
CREATE TABLE IF NOT EXISTS user_tasks (
  user_id TEXT NOT NULL,
  task_id INTEGER NOT NULL,
  completed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, task_id)
);

-- 提现记录表
CREATE TABLE IF NOT EXISTS withdrawals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  amount REAL NOT NULL,
  actual_amount REAL DEFAULT 0,
  wallet_address TEXT NOT NULL,
  status TEXT DEFAULT 'pending',
  fee REAL DEFAULT 0,
  error TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 用户-钱包 1对N 绑定表
CREATE TABLE IF NOT EXISTS bound_wallets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  wallet_address TEXT NOT NULL UNIQUE,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 交易记录表（用于支付验证和防重入）
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tx_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  amount REAL NOT NULL,
  type TEXT DEFAULT 'upgrade',
  status TEXT DEFAULT 'confirmed',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 注意：users 表需要以下字段（请手动添加到 Cloudflare D1）：
-- ALTER TABLE users ADD COLUMN is_pro INTEGER DEFAULT 0;
-- ALTER TABLE users ADD COLUMN balance REAL DEFAULT 0;
-- ALTER TABLE users ADD COLUMN username TEXT;
-- ALTER TABLE users ADD COLUMN referred_by TEXT;
-- ALTER TABLE users ADD COLUMN ton_wallet_address TEXT DEFAULT '';
-- ALTER TABLE users ADD COLUMN is_withdrawing INTEGER DEFAULT 0;

-- 佣金记录表（多级分销）
CREATE TABLE IF NOT EXISTS commission_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user_id TEXT NOT NULL,
  to_user_id TEXT NOT NULL,
  amount REAL NOT NULL,
  level INTEGER NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 插入一条初始测试数据 (把 user_id 换成你自己的 TG ID 也可以)
INSERT INTO devices (user_id, device_name, mining_power)
VALUES ('8790610473', 'RTX-DePIN-Alpha', 0.05);

-- 收益发放日志表
CREATE TABLE IF NOT EXISTS earnings_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  amount REAL NOT NULL,
  device_id INTEGER,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);