-- 用户表
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_id TEXT UNIQUE,
  username TEXT,
  balance REAL DEFAULT 0,
  is_pro INTEGER DEFAULT 0,
  referred_by TEXT,
  ton_wallet_address TEXT DEFAULT '',
  is_withdrawing INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 用户设备表
CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  status TEXT DEFAULT 'active',
  tier TEXT DEFAULT 'Basic',
  earnings REAL DEFAULT 0,
  hashrate REAL DEFAULT 1.0,
  mining_power REAL DEFAULT 0.1,
  last_seen DATETIME DEFAULT CURRENT_TIMESTAMP,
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
  type TEXT DEFAULT 'social',
  sponsor_name TEXT,
  status TEXT DEFAULT 'active',
  verification_type TEXT DEFAULT 'manual_review',
  cost_model TEXT DEFAULT 'cpa',
  budget REAL,
  unit_price REAL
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

-- 交易记录表（支付验证防重入 + claim 链上打款凭证/幂等锚）
-- type 取值: 'upgrade' (设备升级支付), 'claim' (收益提现链上打款)
-- status 取值: 'pending' (pre-chain 锚点/未闭环), 'confirmed' (已完成), 'failed' (链上失败), 'stale_failed' (超时标记需人工核验)
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tx_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  amount REAL NOT NULL,
  type TEXT DEFAULT 'upgrade',
  status TEXT DEFAULT 'confirmed',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 若现网 users 表已存在，请同步补齐以下字段（Cloudflare D1 不会因 CREATE TABLE IF NOT EXISTS 自动追加列）：
-- ALTER TABLE users ADD COLUMN tg_id TEXT;
-- ALTER TABLE users ADD COLUMN username TEXT;
-- ALTER TABLE users ADD COLUMN balance REAL DEFAULT 0;
-- ALTER TABLE users ADD COLUMN is_pro INTEGER DEFAULT 0;
-- ALTER TABLE users ADD COLUMN referred_by TEXT;
-- ALTER TABLE users ADD COLUMN ton_wallet_address TEXT DEFAULT '';
-- ALTER TABLE users ADD COLUMN is_withdrawing INTEGER DEFAULT 0;
--
-- 若现网 devices 表已存在，请同步补齐以下字段：
-- ALTER TABLE devices ADD COLUMN tier TEXT DEFAULT 'Basic';
-- ALTER TABLE devices ADD COLUMN earnings REAL DEFAULT 0;
-- ALTER TABLE devices ADD COLUMN hashrate REAL DEFAULT 1.0;
-- ALTER TABLE devices ADD COLUMN mining_power REAL DEFAULT 0.1;
-- ALTER TABLE devices ADD COLUMN last_seen DATETIME DEFAULT CURRENT_TIMESTAMP;
--
-- 若现网 tasks 表已存在，请同步补齐以下字段（Cloudflare D1 不会因 CREATE TABLE IF NOT EXISTS 自动追加列）：
-- ALTER TABLE tasks ADD COLUMN sponsor_name TEXT;
-- ALTER TABLE tasks ADD COLUMN status TEXT DEFAULT 'active';
-- ALTER TABLE tasks ADD COLUMN verification_type TEXT DEFAULT 'manual_review';
-- ALTER TABLE tasks ADD COLUMN cost_model TEXT DEFAULT 'cpa';
-- ALTER TABLE tasks ADD COLUMN budget REAL;
-- ALTER TABLE tasks ADD COLUMN unit_price REAL;

-- 佣金记录表（多级分销）
CREATE TABLE IF NOT EXISTS commission_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user_id TEXT NOT NULL,
  to_user_id TEXT NOT NULL,
  amount REAL NOT NULL,
  level INTEGER NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 收益发放日志表
CREATE TABLE IF NOT EXISTS earnings_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  amount REAL NOT NULL,
  device_id INTEGER,
  type TEXT DEFAULT 'mining',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 后台运营批量动作审计表（比 cache_store 近历史更 durable 的长历史存储）
CREATE TABLE IF NOT EXISTS admin_operator_audit_log (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  status_label TEXT NOT NULL,
  requested_at DATETIME NOT NULL,
  actor TEXT,
  message TEXT,
  summary_json TEXT NOT NULL,
  updated_tasks_json TEXT NOT NULL,
  missing_task_ids_json TEXT NOT NULL,
  reason_groups_json TEXT NOT NULL
);

-- 后台作业运行账本（比 cache latest/history 更 durable 的作业观测存储）
CREATE TABLE IF NOT EXISTS admin_job_runs (
  run_id TEXT PRIMARY KEY,
  job_key TEXT NOT NULL,
  executed_at DATETIME NOT NULL,
  trigger_source TEXT NOT NULL,
  status TEXT NOT NULL,
  error_message TEXT,
  durable_supported INTEGER NOT NULL DEFAULT 0,
  attempted INTEGER NOT NULL DEFAULT 0,
  repaired INTEGER NOT NULL DEFAULT 0,
  skipped INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  latest_repaired_requested_at DATETIME,
  payload_json TEXT NOT NULL
);

-- 提现对账队列表（链上成功但本地状态落账失败时的 durable 锚点）
-- 运维可查询 WHERE status='pending_review' 定位需人工核对的记录
CREATE TABLE IF NOT EXISTS withdrawal_reconciliation_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  withdrawal_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  amount REAL NOT NULL,
  error TEXT,
  status TEXT DEFAULT 'pending_review',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 链上结算记录表（用于 cron/settle 幂等保护）
-- status 取值: 'pending' (pre-chain 锚点/未闭环), 'confirmed' (已完成), 'failed' (链上失败), 'stale_failed' (超时标记需人工核验)
-- pending 超 30 分钟未闭环 → 标记 stale_failed 并阻塞打款，需人工核验链上结果
-- 不用 UNIQUE 约束：同设备后续合法结算金额可能相同
CREATE TABLE IF NOT EXISTS settlement_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  tx_hash TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
