# Device Tracker — Backend + Dashboard

Backend خالص Node.js با ورودی **MQTT** (نه HTTP) که داده‌های تله‌متری دستگاه ردیاب رو دریافت، در **SQLite** ذخیره، آخرین وضعیت رو در **RAM** نگه می‌داره و از طریق یک **داشبورد لحظه‌ای (WebSocket)** نمایش می‌ده.

---

## نصب و اجرا

```bash
cd device-tracker
npm install
npm start
```

داشبورد: <http://localhost:3000>

> نیاز به Node.js 18+ داری. اگر `better-sqlite3` روی سیستمت compile نشد کافیه `npm install --build-from-source` بزنی.

---

## تنظیمات (`config.json`)

```json
{
  "mqtt": {
    "brokerUrl": "mqtt://broker.hivemq.com:1883",
    "topic": "devices/+/telemetry",
    "clientId": "tracker-backend-01",
    "username": "",
    "password": ""
  },
  "http": { "port": 3000, "host": "0.0.0.0" },
  "auth": {
    "devices": {
      "device-001": "PRIVATE_KEY_FOR_device-001"
    }
  },
  "storage": {
    "dbPath": "./data/tracker.db",
    "movementThresholdMeters": 5
  }
}
```

- `mqtt.brokerUrl` رو با بروکر مورد استفاده‌ی همکارت هماهنگ کن (می‌تونی Mosquitto محلی بالا بیاری: `mqtt://localhost:1883`).
- `mqtt.topic` رو با الگویی که همکارت publish می‌کنه ست کن. `+` یعنی wildcard تک‌سطحی.
- در `auth.devices` برای **هر `deviceId`** یک `privateKey` تعریف کن. Backend هر پیام رسیده رو با این مقایسه می‌کنه و در صورت عدم تطابق ذخیره نمی‌کنه و یک event از نوع `auth_failed` ثبت می‌شه.

---

## قرارداد پیام MQTT

همکارت باید payload JSON دقیقاً به شکل زیر رو روی topic منتشر کنه:

```json
{
  "deviceId": "device-001",
  "privateKey": "PRIVATE_KEY_FOR_device-001",
  "timestamp": 1737719999,
  "battery": 87,
  "signal": 22,
  "gpsFixed": true,
  "location": {
    "latitude": 35.6892,
    "longitude": 51.389,
    "speed": 12.4,
    "altitude": 1180,
    "satellites": 9,
    "valid": true
  },
  "motion": {
    "accelX": 0.02, "accelY": -0.01, "accelZ": 0.98,
    "gyroX": 0.5,  "gyroY": -0.2,   "gyroZ": 0.1,
    "accelMagnitude": 0.98,
    "gyroMagnitude": 0.55,
    "temperature": 27.5,
    "isMoving": true
  }
}
```

نمونه publish با CLI:

```bash
mosquitto_pub -h broker.hivemq.com -t devices/device-001/telemetry -m '{"deviceId":"device-001","privateKey":"...","timestamp":1737719999,"battery":90,"signal":25,"gpsFixed":true,"location":{"latitude":35.7,"longitude":51.4,"speed":10,"altitude":1200,"satellites":8,"valid":true},"motion":{"accelX":0,"accelY":0,"accelZ":1,"gyroX":0,"gyroY":0,"gyroZ":0,"accelMagnitude":1,"gyroMagnitude":0,"temperature":26,"isMoving":false}}'
```

---

## Endpoints (REST — فقط برای داشبورد)

- `GET /api/devices` — لیست دستگاه‌ها + آخرین وضعیت
- `GET /api/devices/:id` — جزئیات دستگاه
- `GET /api/devices/:id/locations?limit=500` — تاریخچه موقعیت
- `GET /api/devices/:id/events?limit=200` — event های دستگاه
- `GET /api/events?limit=200` — event های همه دستگاه‌ها
- `GET /api/config` — تنظیمات ingestion
- `WS /ws` — استریم لحظه‌ای (`telemetry`, `event`, `offline`, `snapshot`)

**ورودی داده صرفاً از طریق MQTT است.** هیچ endpoint HTTP برای ingestion وجود نداره.

---

## Event هایی که خودکار ثبت می‌شن

`device_online`, `device_offline`, `position_change` (بیش از threshold متر جابه‌جایی)، `motion_start`, `motion_stop`, `low_battery`, `auth_failed`.

---

## Schema دیتابیس

- `devices` — جدول summary هر دستگاه
- `locations` — همه پکت‌های تله‌متری
- `events` — event log

فایل SQLite در `./data/tracker.db` ایجاد می‌شه.

---

## داشبورد

- **Map** با Leaflet + tile تیره + track خط سیر
- **Telemetry Card** با battery, signal, speed, altitude, sats, temp + نمودار محورهای accel/gyro
- **Live Feed** با event های لحظه‌ای
- **Event Log** کامل
- **Device Info** JSON کامل
- **Settings** تنظیمات backend (فقط خواندنی)

همه چیز از طریق WebSocket به صورت realtime آپدیت می‌شه.
