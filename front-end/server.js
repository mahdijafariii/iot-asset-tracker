const fs = require("fs");
const path = require("path");
const http = require("http");
const express = require("express");
const mqtt = require("mqtt");
const { WebSocketServer } = require("ws");
const { initDb } = require("./db");

const CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, "config.json"), "utf8"));
const db = initDb(CONFIG.storage.dbPath);

const stmt = {
  upsertDevice: db.prepare(`
    INSERT INTO devices (device_id, first_seen, last_seen, last_battery, last_signal, last_lat, last_lon, online)
    VALUES (@device_id, @ts, @ts, @battery, @signal, @lat, @lon, 1)
    ON CONFLICT(device_id) DO UPDATE SET
      last_seen=@ts, last_battery=@battery, last_signal=@signal,
      last_lat=@lat, last_lon=@lon, online=1
  `),
  insertLocation: db.prepare(`
    INSERT INTO locations
    (device_id, ts, latitude, longitude, speed, altitude, satellites, valid, gps_fixed,
     battery, signal, accel_x, accel_y, accel_z, gyro_x, gyro_y, gyro_z,
     accel_mag, gyro_mag, temperature, is_moving)
    VALUES
    (@device_id, @ts, @latitude, @longitude, @speed, @altitude, @satellites, @valid, @gps_fixed,
     @battery, @signal, @accel_x, @accel_y, @accel_z, @gyro_x, @gyro_y, @gyro_z,
     @accel_mag, @gyro_mag, @temperature, @is_moving)
  `),
  insertEvent: db.prepare(`
    INSERT INTO events (device_id, ts, type, severity, message, meta)
    VALUES (?, ?, ?, ?, ?, ?)
  `),
  listDevices: db.prepare(`SELECT * FROM devices ORDER BY last_seen DESC`),
  getDevice: db.prepare(`SELECT * FROM devices WHERE device_id = ?`),
  recentLocations: db.prepare(
    `SELECT * FROM locations WHERE device_id = ? ORDER BY ts DESC LIMIT ?`
  ),
  recentEvents: db.prepare(
    `SELECT * FROM events WHERE device_id = ? ORDER BY ts DESC LIMIT ?`
  ),
  allRecentEvents: db.prepare(`SELECT * FROM events ORDER BY ts DESC LIMIT ?`),
  markOffline: db.prepare(`UPDATE devices SET online = 0 WHERE device_id = ?`),
};

const liveState = new Map(); 
const OFFLINE_AFTER_MS = 60_000;

function logEvent(deviceId, type, severity, message, meta) {
  const ts = Date.now();
  stmt.insertEvent.run(deviceId, ts, type, severity, message, meta ? JSON.stringify(meta) : null);
  broadcast({ kind: "event", event: { device_id: deviceId, ts, type, severity, message } });
}

function haversine(a, b) {
  if (!a || !b) return Infinity;
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s1 = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s1));
}

class SilentDropError extends Error {}
function ingest(payload) {
  if (!payload || typeof payload !== "object") throw new SilentDropError("not-json-object");
  const { deviceId, privateKey } = payload;
  if (!deviceId || !CONFIG.auth.devices[deviceId]) throw new SilentDropError("foreign-device");
  if (!privateKey) throw new SilentDropError("missing-key");
  const expected = CONFIG.auth.devices[deviceId];
  if (expected !== privateKey) {
    logEvent(deviceId, "auth_failed", "warn", "Invalid private key");
    throw new Error("auth failed");
  }

  const loc = payload.location || {};
  const mo = payload.motion || {};
  const ts = Number(payload.timestamp ? payload.timestamp * 1000 : Date.now());

  const row = {
    device_id: deviceId,
    ts,
    latitude: loc.latitude ?? null,
    longitude: loc.longitude ?? null,
    speed: loc.speed ?? null,
    altitude: loc.altitude ?? null,
    satellites: loc.satellites ?? null,
    valid: loc.valid ? 1 : 0,
    gps_fixed: payload.gpsFixed ? 1 : 0,
    battery: payload.battery ?? null,
    signal: payload.signal ?? null,
    accel_x: mo.accelX ?? null, accel_y: mo.accelY ?? null, accel_z: mo.accelZ ?? null,
    gyro_x: mo.gyroX ?? null, gyro_y: mo.gyroY ?? null, gyro_z: mo.gyroZ ?? null,
    accel_mag: mo.accelMagnitude ?? null,
    gyro_mag: mo.gyroMagnitude ?? null,
    temperature: mo.temperature ?? null,
    is_moving: mo.isMoving ? 1 : 0,
    lat: loc.latitude ?? null,
    lon: loc.longitude ?? null,
  };

  stmt.upsertDevice.run(row);
  stmt.insertLocation.run(row);

  const prev = liveState.get(deviceId);
  const prevPos = prev?.location && prev.location.valid
    ? { lat: prev.location.latitude, lon: prev.location.longitude }
    : null;
  const currPos = loc.valid ? { lat: loc.latitude, lon: loc.longitude } : null;
  const moved = haversine(prevPos, currPos);

  if (!prev) {
    logEvent(deviceId, "device_online", "info", "Device is now online");
  } else if (prev._offline) {
    logEvent(deviceId, "device_online", "info", "Device reconnected");
  }
  if (prev && moved !== Infinity && moved >= CONFIG.storage.movementThresholdMeters) {
    logEvent(deviceId, "position_change", "info", `Moved ${moved.toFixed(1)} m`, { moved });
  }
  if (payload.battery != null && payload.battery <= 15 && (prev?.battery ?? 100) > 15) {
    logEvent(deviceId, "low_battery", "warn", `Battery low: ${payload.battery}%`);
  }
  if (mo.isMoving && !prev?.motion?.isMoving) {
    logEvent(deviceId, "motion_start", "info", "Device started moving");
  } else if (!mo.isMoving && prev?.motion?.isMoving) {
    logEvent(deviceId, "motion_stop", "info", "Device stopped");
  }

  const state = { ...payload, _receivedAt: ts, _offline: false };
  liveState.set(deviceId, state);
  broadcast({ kind: "telemetry", device: state });
}

const mqttClient = mqtt.connect(CONFIG.mqtt.brokerUrl, {
  clientId: CONFIG.mqtt.clientId + "-" + Math.random().toString(16).slice(2, 8),
  username: CONFIG.mqtt.username || undefined,
  password: CONFIG.mqtt.password || undefined,
  reconnectPeriod: 3000,
});

mqttClient.on("connect", () => {
  console.log("[MQTT] connected to", CONFIG.mqtt.brokerUrl);
  mqttClient.subscribe(CONFIG.mqtt.topic, (err) => {
    if (err) console.error("[MQTT] subscribe error:", err.message);
    else console.log("[MQTT] subscribed to", CONFIG.mqtt.topic);
  });
});
mqttClient.on("error", (e) => console.error("[MQTT] error:", e.message));
mqttClient.on("message", (topic, buf) => {
  try {
    const payload = JSON.parse(buf.toString("utf8"));
    ingest(payload);
  } catch (e) {
    if (e instanceof SilentDropError) return; 
    console.warn("[MQTT] bad message on", topic, "-", e.message);
  }
});

setInterval(() => {
  const now = Date.now();
  for (const [id, s] of liveState.entries()) {
    if (!s._offline && now - s._receivedAt > OFFLINE_AFTER_MS) {
      s._offline = true;
      stmt.markOffline.run(id);
      logEvent(id, "device_offline", "warn", "Device offline (timeout)");
      broadcast({ kind: "offline", deviceId: id });
    }
  }
}, 5000);

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/devices", (req, res) => {
  const devices = stmt.listDevices.all().map((d) => ({
    ...d,
    live: liveState.get(d.device_id) || null,
  }));
  res.json({ devices });
});

app.get("/api/devices/:id", (req, res) => {
  const d = stmt.getDevice.get(req.params.id);
  if (!d) return res.status(404).json({ error: "not found" });
  res.json({ device: d, live: liveState.get(req.params.id) || null });
});

app.get("/api/devices/:id/locations", (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 500, 5000);
  res.json({ locations: stmt.recentLocations.all(req.params.id, limit) });
});

app.get("/api/devices/:id/events", (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 200, 2000);
  res.json({ events: stmt.recentEvents.all(req.params.id, limit) });
});

app.get("/api/events", (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 200, 2000);
  res.json({ events: stmt.allRecentEvents.all(limit) });
});

app.get("/api/config", (req, res) => {
  res.json({
    mqtt: { brokerUrl: CONFIG.mqtt.brokerUrl, topic: CONFIG.mqtt.topic },
    devices: Object.keys(CONFIG.auth.devices),
    movementThresholdMeters: CONFIG.storage.movementThresholdMeters,
  });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });
wss.on("connection", (ws) => {
  ws.send(JSON.stringify({
    kind: "snapshot",
    devices: Array.from(liveState.entries()).map(([id, s]) => ({ id, state: s })),
  }));
});
function broadcast(msg) {
  const data = JSON.stringify(msg);
  wss.clients.forEach((c) => { if (c.readyState === 1) c.send(data); });
}

server.listen(CONFIG.http.port, CONFIG.http.host, () => {
  console.log(`[HTTP] Dashboard  http://localhost:${CONFIG.http.port}`);
});
