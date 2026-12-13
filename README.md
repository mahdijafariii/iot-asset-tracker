<p align="center">
  <img src="./assets/banner.svg" width="100%" alt="IoT Asset Tracker" />
</p>

<div align="center">

[![ESP8266](https://img.shields.io/badge/MCU-ESP8266-000000?style=flat&logo=espressif&logoColor=white)](https://www.espressif.com/)
[![SIM7070G](https://img.shields.io/badge/Cellular%2FGNSS-SIM7070G_(NB--IoT%2FCAT--M%2FGSM)-blue?style=flat)](#hardware--firmware-architecture)
[![MQTT](https://img.shields.io/badge/Protocol-MQTT-660066?style=flat&logo=mqtt&logoColor=white)](https://mqtt.org/)
[![Node.js](https://img.shields.io/badge/Backend-Node.js_%2B_Express-339933?style=flat&logo=node.js&logoColor=white)](https://nodejs.org/)
[![SQLite](https://img.shields.io/badge/Database-SQLite-003B57?style=flat&logo=sqlite&logoColor=white)](https://www.sqlite.org/)

</div>

A low-power, motion-triggered **GPS asset tracking and telemetry system** built with **ESP8266**, **SIM7070G** (NB-IoT / CAT-M / GSM + GNSS), and **MPU6050** 6-axis IMU, paired with a real-time **Node.js + MQTT + WebSocket + SQLite** monitoring dashboard.

![Hardware Prototype](./docs/hardware.jpg)

---

## System Architecture

```text
┌────────────────────────────────────┐       MQTT (JSON)       ┌───────────────────────────────────┐
│         Tracker Node               │ ──────────────────────► │      Node.js Backend & UI         │
│  ESP8266 + SIM7070G + MPU6050      │   tracker/telemetry     │  Express + MQTT + WS + SQLite     │
│                                    │                         │                                   │
│  • RTC Memory state persistence    │                         │  • Device key authentication      │
│  • Motion delta check (MPU6050)    │                         │  • Haversine motion & geofencing  │
│  • GNSS fix + Battery/Signal read  │                         │  • SQLite telemetry & event log   │
│  • Deep Sleep power management     │                         │  • Live WebSocket map dashboard   │
└────────────────────────────────────┘                         └───────────────────────────────────┘
```

---

## Key Features

### Embedded Firmware (`Tracker/`)
- **Low-Power Deep Sleep & RTC State:** Stores `bootCount` and previous acceleration readings (`lastX`, `lastY`, `lastZ`) in ESP8266 RTC user memory (`RTC_MAGIC = 0x55AA4242`) so state survives deep-sleep cycles.
- **Motion-Triggered Wakeup:** Reads 3-axis accelerometer/gyroscope data from the **MPU6050** and compares against `AXIS_THRESHOLD` (`0.12`) before committing full telemetry.
- **Cellular & GNSS Telemetry:** Drives the **SIM7070G** over SoftwareSerial (`D5`, `D6`) to enable GPS, acquire coordinates, read signal quality and battery voltage, and publish JSON payloads to the MQTT broker.

### Backend & Real-Time Dashboard (`front-end/`)
- **Authenticated MQTT Ingestion:** Validates incoming `deviceId` and `privateKey` against `config.json`, logging `auth_failed` events for invalid credentials.
- **Persistent Telemetry Storage:** Uses `better-sqlite3` (`db.js`) to store `devices`, `locations` (GPS, speed, altitude, satellites, IMU axes, temperature), and `events`.
- **Live WebSocket Updates:** Broadcasts real-time device status, location updates, and alerts to connected browser clients, marking devices offline after 60 seconds of inactivity.

![Serial Debug Logs](./docs/serial_logs.png)

---

## Project Structure

```text
iot-asset-tracker/
├── Tracker/                        # ESP8266 Arduino/C++ firmware
│   ├── Tracker.ino                 # Main lifecycle: RTC state, deep sleep, motion & MQTT publish
│   ├── mpu6050.cpp / .h            # MPU6050 IMU driver
│   ├── sim7070.cpp / .h            # SIM7070G AT-command driver (GPS + MQTT + cellular)
│   ├── config.h                    # Device ID, private key, MQTT broker & pin definitions
│   ├── models.h                    # RTC & telemetry data structures
│   └── utils.cpp / .h
├── front-end/                      # Node.js MQTT backend & live web dashboard
│   ├── server.js                   # Express, MQTT subscriber, WebSocket server, SQLite queries
│   ├── db.js                       # SQLite schema & initialization
│   ├── config.json                 # Broker, storage, and device auth configuration
│   ├── package.json
│   └── public/                     # Dashboard UI (index.html, app.js, styles.css)
├── docs/                           # Hardware photos, serial logs, and project report PDFs
└── powerpoint/                     # Project presentation slides (.pptx / .pdf)
```

---

## Getting Started

### 1. Firmware (`Tracker/`)
1. Open `Tracker/Tracker.ino` in **Arduino IDE** (or PlatformIO) with ESP8266 board support installed.
2. Update `Tracker/config.h` with your `DEVICE_ID`, `PRIVATE_KEY`, `MQTT_SERVER`, `MQTT_PORT`, and `MQTT_TOPIC`.
3. Flash to your ESP8266 wired to the SIM7070G (`D5`, `D6`) and MPU6050 (`I2C`).

### 2. Backend & Dashboard (`front-end/`)
```bash
cd front-end
npm install
# Configure MQTT broker and device credentials in config.json
npm start
```

---

## Documentation
- [Project Report (PDF)](./docs/IoT_Asset_Tracker_Project_Report.pdf.pdf)
- [System Overview (PDF)](./docs/overview.pdf)
- [Presentation Slides (PDF)](./powerpoint/Smart_IoT_Asset_Tracker.pdf)
