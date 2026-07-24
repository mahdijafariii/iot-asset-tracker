#ifndef MODELS_H
#define MODELS_H
struct LocationData {
    double latitude;
    double longitude;
    float speed;
    float altitude;
    uint8_t satellites;
    bool valid;
};

struct MotionData
{
    float accelX;
    float accelY;
    float accelZ;
    float gyroX;
    float gyroY;
    float gyroZ;
    float accelMagnitude;
    float gyroMagnitude;
    float temperature;
    bool isMoving;
};

struct MotionDataRTC {
    uint32_t magic;
    float lastX;
    float lastY;
    float lastZ;
    uint32_t bootCount;
    uint32_t timestamp;
};

struct DevicePayload {
    const char* deviceId;
    const char* privateKey;
    LocationData location;
    MotionData motion;
    uint8_t battery;
    int signal;          
    bool gpsFixed;    
};

struct Sim7070Status
{
    bool network;
    bool gprs;
    bool gps;
    int signal;
};

#endif
