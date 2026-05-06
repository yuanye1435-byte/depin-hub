-- ============================================================================
-- WARNING: 此文件是 D1 远程数据库的导出快照，由 `npm run sync` 自动生成。
-- 它不是完整的初始化 schema！不要用此文件替代 schema.sql 来初始化数据库。
-- 正确的初始化/迁移顺序：
--   1. 先执行 schema.sql（完整表结构定义）
--   2. 需要时再执行此文件导入远程数据
-- 注意：此文件中 devices.status 的 DEFAULT 值与 schema.sql 不一致：
--   schema.sql → DEFAULT 'active'（权威规范）
--   remote_data.sql → DEFAULT 'online'（导出快照残留，不代表初始化规范）
--   新设备的标准默认值以 schema.sql 为准。
-- ============================================================================
PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, tg_id TEXT UNIQUE, username TEXT, last_check DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE yields (id INTEGER PRIMARY KEY AUTOINCREMENT, tg_id TEXT NOT NULL, project_name TEXT NOT NULL, amount REAL DEFAULT 0, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  status TEXT DEFAULT 'online',
  earnings REAL DEFAULT 0,
  last_seen DATETIME DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "devices" ("id","user_id","device_name","status","earnings","last_seen") VALUES(1,'system','YuanYe-Flow-Z13','online',0.88,'2026-04-27 15:22:32');
INSERT INTO "devices" ("id","user_id","device_name","status","earnings","last_seen") VALUES(2,'8790610473','696','online',0,'2026-04-28 02:03:00');
INSERT INTO "devices" ("id","user_id","device_name","status","earnings","last_seen") VALUES(3,'8790610473','hj','online',0,'2026-04-28 02:03:00');
DELETE FROM sqlite_sequence;
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('devices',3);

-- 链上结算记录表（用于 cron/settle 幂等保护）
-- status 取值: 'pending' (pre-chain 锚点/未闭环), 'confirmed' (已完成), 'failed' (链上失败), 'stale_failed' (超时标记需人工核验)
-- pending 超 30 分钟未闭环 → 标记 stale_failed 并阻塞打款，需人工核验链上结果
-- 不用 UNIQUE 约束：同设备后续合法结算金额可能相同
-- 注意：此处 status DEFAULT 'confirmed' 为远程导出快照残留，以 schema.sql DEFAULT 'pending' 为权威
CREATE TABLE IF NOT EXISTS settlement_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  tx_hash TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'confirmed',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
