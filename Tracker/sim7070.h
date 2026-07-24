#ifndef SIM7070_H
#define SIM7070_H

#include <Arduino.h>
#include <SoftwareSerial.h>

#include "models.h"

class Sim7070
{
public:
    Sim7070(uint8_t rxPin, uint8_t txPin);

    bool begin();

    bool enableGPS();

    bool disableGPS();

    bool update();

    LocationData getLocation() const;

    int getSignal();

    bool isNetworkReady();

    bool connectMQTT(const char* server, int port, const char* clientId);

    bool publishMQTT(const char* topic, const String& payload);

    bool disconnectMQTT();
    bool checkInternet();

private:
    SoftwareSerial serial;

    LocationData location;

    bool sendCommand(const String& command,
                     const String& expected,
                     uint32_t timeout = 3000);

    String readResponse(uint32_t timeout = 3000);

    bool parseCGNSINF(const String& response);
};
#endif
