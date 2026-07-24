#include "mpu6050.h"
#include <math.h>

bool MPU6050Sensor::begin()
{
    Wire.begin(D2, D1);

    if (!mpu.begin(0x68, &Wire))
    {
        Serial.println("MPU6050 not found!");
        return false;
    }

    Serial.println("MPU6050 Initialized");

    mpu.setAccelerometerRange(MPU6050_RANGE_8_G);
    mpu.setGyroRange(MPU6050_RANGE_500_DEG);
    mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);

    for (int i = 0; i < FILTER_SIZE; i++)
    {
        accelXBuffer[i] = 0;
        accelYBuffer[i] = 0;
        accelZBuffer[i] = 0;
    }

    gyroOffsetX = 0;
    gyroOffsetY = 0;
    gyroOffsetZ = 0;

    return true;
}

void MPU6050Sensor::calibrate()
{
    const int samples = 50;
    float gx = 0, gy = 0, gz = 0;
    sensors_event_t accel, gyro, temp;

    for (int i = 0; i < samples; i++)
    {
        mpu.getEvent(&accel, &gyro, &temp);
        gx += gyro.gyro.x;
        gy += gyro.gyro.y;
        gz += gyro.gyro.z;
        delay(2);
    }

    gyroOffsetX = gx / samples;
    gyroOffsetY = gy / samples;
    gyroOffsetZ = gz / samples;
}

void MPU6050Sensor::setupMotionInterrupt(uint8_t threshold, uint8_t duration) {
    Wire.beginTransmission(0x68);
    Wire.write(0x6B);
    Wire.write(0x00);
    Wire.endTransmission();

    Wire.beginTransmission(0x68);
    Wire.write(0x1C);
    Wire.write(0x00);
    Wire.endTransmission();

    Wire.beginTransmission(0x68);
    Wire.write(0x1F);
    Wire.write(threshold);
    Wire.endTransmission();

    Wire.beginTransmission(0x68);
    Wire.write(0x20);
    Wire.write(duration);
    Wire.endTransmission();

    Wire.beginTransmission(0x68);
    Wire.write(0x37);
    Wire.write(0xE0);
    Wire.endTransmission();

    Wire.beginTransmission(0x68);
    Wire.write(0x38);
    Wire.write(0x40);
    Wire.endTransmission();

    Wire.beginTransmission(0x68);
    Wire.write(0x3A);
    Wire.endTransmission(false);
    if (Wire.available()) Wire.read();

    Serial.println("Interrupt Configured");
}

MotionData MPU6050Sensor::update()
{
    sensors_event_t accel, gyro, temp;
    mpu.getEvent(&accel, &gyro, &temp);

    data.accelX = accel.acceleration.x;
    data.accelY = accel.acceleration.y;
    data.accelZ = accel.acceleration.z;

    data.gyroX = gyro.gyro.x - gyroOffsetX;
    data.gyroY = gyro.gyro.y - gyroOffsetY;
    data.gyroZ = gyro.gyro.z - gyroOffsetZ;

    data.temperature = temp.temperature;

    data.accelMagnitude = magnitude(data.accelX, data.accelY, data.accelZ);
    data.gyroMagnitude = magnitude(data.gyroX, data.gyroY, data.gyroZ);

    if (data.accelMagnitude > 5.0) {
        data.isMoving = data.gyroMagnitude > 0.25 || fabs(data.accelMagnitude - 9.81) > 0.85;
    } else {
        data.isMoving = data.gyroMagnitude > 0.25 || fabs(data.accelMagnitude - 1.0) > 0.15;
    }

    return data;
}

MotionData MPU6050Sensor::getData() const { return data; }

bool MPU6050Sensor::isMoving() const { return data.isMoving; }

float MPU6050Sensor::average(float *values)
{
    float sum = 0;
    for (int i = 0; i < FILTER_SIZE; i++)
        sum += values[i];
    return sum / FILTER_SIZE;
}

float MPU6050Sensor::magnitude(float x, float y, float z)
{
    return sqrt(x * x + y * y + z * z);
}
