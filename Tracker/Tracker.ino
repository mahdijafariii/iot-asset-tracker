#include <Wire.h>
#include <math.h>

#include "mpu6050.h"
#include "sim7070.h"
#include "models.h"
#include "config.h"
#include "utils.h"

MPU6050Sensor mpu;
Sim7070 sim(D5, D6);

#define RTC_MAGIC 0x55AA4242

MotionDataRTC rtcData;
const float AXIS_THRESHOLD = 0.12;

void setup()
{
    pinMode(LED_BUILTIN, OUTPUT);
    digitalWrite(LED_BUILTIN, LOW);

    Serial.begin(115200);
    delay(500);

    Serial.println();
    Serial.println("------------------------------------");

    ESP.rtcUserMemoryRead(64, (uint32_t*)&rtcData, sizeof(rtcData));

    if (rtcData.magic != RTC_MAGIC)
    {
        Serial.println("RTC Memory Cleared");
        rtcData.magic = RTC_MAGIC;
        rtcData.bootCount = 0;
        rtcData.lastX = 0;
        rtcData.lastY = 0;
        rtcData.lastZ = 0;
    }

    if (!mpu.begin())
    {
        Serial.println("MPU6050 Init Failed");
        digitalWrite(LED_BUILTIN, HIGH);
        ESP.deepSleep(15000000);
        return;
    }

    Serial.println("Waking up SIM7070...");
    delay(3000);

    if (!sim.begin())
    {
        Serial.println("SIM7070 Init Failed");
        digitalWrite(LED_BUILTIN, HIGH);
        ESP.deepSleep(15000000);
        return;
    }

    Serial.println("Waiting for booting sim 7070...");
    delay(8000);

    if (!sim.enableGPS())
    {
        Serial.println("GPS Enable Failed");
    }

    MotionData motion = mpu.update();

    float currX = motion.accelX;
    float currY = motion.accelY;
    float currZ = motion.accelZ;

    rtcData.bootCount++;

    Serial.print("Boot Count : ");
    Serial.println(rtcData.bootCount);

    float dX = fabs(currX - rtcData.lastX);
    float dY = fabs(currY - rtcData.lastY);
    float dZ = fabs(currZ - rtcData.lastZ);

    Serial.printf("Delta X %.2f | Delta Y %.2f | Delta Z %.2f\n", dX, dY, dZ);

    if (rtcData.bootCount > 1)
    {
        if (dX >= AXIS_THRESHOLD || dY >= AXIS_THRESHOLD || dZ >= AXIS_THRESHOLD)
        {
            Serial.println();
            Serial.println("***** MOTION DETECTED *****");

            LocationData targetGps;

            if (sim.update())
            {
                targetGps = sim.getLocation();
                Serial.println("GPS Fixed!");
                Serial.print("Latitude  : "); Serial.println(targetGps.latitude, 6);
                Serial.print("Longitude : "); Serial.println(targetGps.longitude, 6);
                Serial.print("Altitude  : "); Serial.println(targetGps.altitude);
                Serial.print("Speed     : "); Serial.println(targetGps.speed);
                Serial.print("Satellites: "); Serial.println(targetGps.satellites);
                Serial.print("Signal    : "); Serial.println(sim.getSignal());
            }
            else
            {
                Serial.println("GPS Not Fixed -> Using Fallback (Home) Coordinates!");
                targetGps.valid = false;
                targetGps.latitude = 32.675283;
                targetGps.longitude = 51.719816;
                targetGps.altitude = 0.0;
                targetGps.speed = 0.0;
                targetGps.satellites = 0;

                Serial.print("Fallback Lat : "); Serial.println(targetGps.latitude, 6);
                Serial.print("Fallback Long: "); Serial.println(targetGps.longitude, 6);
            }

            DevicePayload payloadData;
            payloadData.deviceId = DEVICE_ID;
            payloadData.privateKey = PRIVATE_KEY;
            payloadData.location = targetGps;
            payloadData.motion = motion;
            payloadData.battery = Utils::getBatteryPercentage();
            payloadData.signal = sim.getSignal();
            payloadData.gpsFixed = targetGps.valid;

            String payload = "{";
            payload += "\"deviceId\":\"" + String(payloadData.deviceId) + "\",";
            payload += "\"privateKey\":\"" + String(payloadData.privateKey) + "\",";

            payload += "\"location\":{";
            payload += "\"latitude\":" + String(payloadData.location.latitude, 6) + ",";
            payload += "\"longitude\":" + String(payloadData.location.longitude, 6) + ",";
            payload += "\"speed\":" + String(payloadData.location.speed, 2) + ",";
            payload += "\"altitude\":" + String(payloadData.location.altitude, 2) + ",";
            payload += "\"satellites\":" + String(payloadData.location.satellites) + ",";
            payload += "\"valid\":" + String(payloadData.location.valid ? "true" : "false");
            payload += "},";

            payload += "\"motion\":{";
            payload += "\"accelX\":" + String(payloadData.motion.accelX, 2) + ",";
            payload += "\"accelY\":" + String(payloadData.motion.accelY, 2) + ",";
            payload += "\"accelZ\":" + String(payloadData.motion.accelZ, 2) + ",";
            payload += "\"gyroX\":" + String(payloadData.motion.gyroX, 2) + ",";
            payload += "\"gyroY\":" + String(payloadData.motion.gyroY, 2) + ",";
            payload += "\"gyroZ\":" + String(payloadData.motion.gyroZ, 2) + ",";
            payload += "\"accelMagnitude\":" + String(payloadData.motion.accelMagnitude, 2) + ",";
            payload += "\"gyroMagnitude\":" + String(payloadData.motion.gyroMagnitude, 2) + ",";
            payload += "\"temperature\":" + String(payloadData.motion.temperature, 2) + ",";
            payload += "\"isMoving\":" + String(payloadData.motion.isMoving ? "true" : "false");
            payload += "},";

            payload += "\"battery\":" + String(payloadData.battery) + ",";
            payload += "\"signal\":" + String(payloadData.signal) + ",";
            payload += "\"gpsFixed\":" + String(payloadData.gpsFixed ? "true" : "false");
            payload += "}";

            Serial.println("Payload: " + payload);

if (sim.checkInternet())
{
    if (sim.connectMQTT(MQTT_SERVER, MQTT_PORT, DEVICE_ID))
    {
        if (sim.publishMQTT(MQTT_TOPIC, payload))
        {
            Serial.println("MQTT Publish Successful!");
        }
        else
        {
            Serial.println("MQTT Publish Failed!");
        }
        sim.disconnectMQTT();
    }
    else
    {
        Serial.println("MQTT Connection Failed!");
    }
}
else
{
    Serial.println("Internet Check Failed! Skipping MQTT.");
}
        }
        else
        {
            Serial.println("No Motion");
        }
    }

    rtcData.lastX = currX;
    rtcData.lastY = currY;
    rtcData.lastZ = currZ;

    ESP.rtcUserMemoryWrite(64, (uint32_t*)&rtcData, sizeof(rtcData));

    digitalWrite(LED_BUILTIN, HIGH);
    Serial.println("Deep Sleep 15 Seconds");
    Serial.flush();
    delay(100);

    ESP.deepSleep(15 * 1000000);
}

void loop()
{
}
