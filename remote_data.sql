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
