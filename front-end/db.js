const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

function initDb(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");

  db.exec(`
    CREATE TABLE IF NOT EXISTS devices (
      device_id TEXT PRIMARY KEY,
      first_seen INTEGER NOT NULL,
      last_seen INTEGER NOT NULL,
      last_battery REAL,
      last_signal REAL,
      last_lat REAL,
      last_lon REAL,
      online INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT NOT NULL,
      ts INTEGER NOT NULL,
      latitude REAL, longitude REAL,
      speed REAL, altitude REAL,
      satellites INTEGER, valid INTEGER,
      gps_fixed INTEGER,
      battery REAL, signal REAL,
      accel_x REAL, accel_y REAL, accel_z REAL,
      gyro_x REAL, gyro_y REAL, gyro_z REAL,
      accel_mag REAL, gyro_mag REAL,
      temperature REAL, is_moving INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_loc_dev_ts ON locations(device_id, ts DESC);

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT NOT NULL,
      ts INTEGER NOT NULL,
      type TEXT NOT NULL,
      severity TEXT NOT NULL,
      message TEXT,
      meta TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_ev_dev_ts ON events(device_id, ts DESC);
  `);

  return db;
}

module.exports = { initDb };
