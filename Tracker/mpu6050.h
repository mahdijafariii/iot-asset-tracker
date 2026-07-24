#ifndef MPU6050_H
#define MPU6050_H

#include <Arduino.h>
#include <Wire.h>

#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>

#include "models.h"

class MPU6050Sensor
{
public:
    bool begin();

    void calibrate();

    void setupMotionInterrupt(uint8_t threshold = 20, uint8_t duration = 1);

    MotionData update();

    MotionData getData() const;

    bool isMoving() const;
    bool isMotionDetected(float threshold = 13.0);

private:
    Adafruit_MPU6050 mpu;

    MotionData data;

    // Gyroscope Offset
    float gyroOffsetX = 0.0f;
    float gyroOffsetY = 0.0f;
    float gyroOffsetZ = 0.0f;

    static const int FILTER_SIZE = 10;

    float accelXBuffer[FILTER_SIZE];
    float accelYBuffer[FILTER_SIZE];
    float accelZBuffer[FILTER_SIZE];

    int bufferIndex = 0;

    float average(float* values);

    float magnitude(float x, float y, float z);
};

#endif
