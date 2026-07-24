#include "sim7070.h"

Sim7070::Sim7070(uint8_t rxPin, uint8_t txPin)
    : serial(rxPin, txPin)
{
    location.valid = false;
    location.latitude = 0;
    location.longitude = 0;
    location.speed = 0;
    location.altitude = 0;
    location.satellites = 0;
}

bool Sim7070::begin()
{
    serial.begin(9600);

    for (int i = 0; i < 5; i++)
    {
        while (serial.available()) serial.read();
        serial.println("AT");
        String resp = readResponse(1000);
        if (resp.indexOf("OK") != -1) {
            return true;
        }
        delay(500);
    }
    return false;
}

bool Sim7070::enableGPS()
{
    Serial.println("Enabling GPS...");

    return sendCommand("AT+CGNSPWR=1", "OK");
}

bool Sim7070::disableGPS()
{
    return sendCommand("AT+CGNSPWR=0", "OK");
}

bool Sim7070::update()
{
    unsigned long start = millis();
    uint32_t timeout = 20000;

    while (millis() - start < timeout)
    {
        while (serial.available()) serial.read();

        serial.println("AT+CGNSINF");
        String response = readResponse(2000);

        if (parseCGNSINF(response))
        {
            return true;
        }

        Serial.print(".");
        delay(1000);
    }

    return false;
}

LocationData Sim7070::getLocation() const
{
    return location;
}

int Sim7070::getSignal()
{
    serial.println("AT+CSQ");

    String response = readResponse(2000);

    int index = response.indexOf("+CSQ:");

    if (index == -1)
        return -1;

    response = response.substring(index + 6);

    int comma = response.indexOf(',');

    if (comma == -1)
        return -1;

    return response.substring(0, comma).toInt();
}

bool Sim7070::isNetworkReady()
{
    return sendCommand("AT", "OK");
}

bool Sim7070::connectMQTT(const char* server, int port, const char* clientId)
{
    sendCommand("AT+CGDCONT=1,\"IP\",\"mcinet\"", "OK");
    delay(500);

    sendCommand("AT+CNACT=0,1", "OK", 5000);
    delay(3000); 
    String cfgCmd = "AT+SMCONF=\"URL\",\"" + String(server) + "\"," + String(port);
    sendCommand(cfgCmd, "OK");

    String clientCmd = "AT+SMCONF=\"CLIENTID\",\"" + String(clientId) + "\"";
    sendCommand(clientCmd, "OK");

    return sendCommand("AT+SMCONN", "OK", 10000);
}
bool Sim7070::publishMQTT(const char* topic, const String& payload)
{
    String pubCmd = "AT+SMPUB=\"" + String(topic) + "\"," + String(payload.length()) + ",1,0";

    serial.println(pubCmd);
    delay(100);

    return sendCommand(payload, "OK", 5000);
}

bool Sim7070::disconnectMQTT()
{
    sendCommand("AT+SMDISC", "OK");
    return sendCommand("AT+CNACT=0,0", "OK");
}

bool Sim7070::sendCommand(const String& command,
                          const String& expected,
                          uint32_t timeout)
{
    while (serial.available())
        serial.read();

    serial.println(command);

    String response = readResponse(timeout);

    Serial.println("==========");
    Serial.print("CMD: ");
    Serial.println(command);

    Serial.print("LEN: ");
    Serial.println(response.length());

    Serial.println(response);

    Serial.println("==========");

    return response.indexOf(expected) != -1;
}

String Sim7070::readResponse(uint32_t timeout)
{
    String response;

    unsigned long start = millis();

    while (millis() - start < timeout)
    {
        while (serial.available())
        {
            response += (char)serial.read();
        }
    }

    return response;
}

bool Sim7070::parseCGNSINF(const String& response)
{
    int pos = response.indexOf("+CGNSINF:");

    if (pos == -1)
    {
        location.valid = false;
        return false;
    }

    String data = response.substring(pos + 10);

    String field[20];

    int index = 0;

    while (data.length() > 0 && index < 20)
    {
        int comma = data.indexOf(',');

        if (comma == -1)
        {
            field[index++] = data;
            break;
        }

        field[index++] = data.substring(0, comma);

        data = data.substring(comma + 1);
    }

    if (field[1] != "1")
    {
        location.valid = false;
        return false;
    }

    location.valid = true;

    location.latitude = field[3].toDouble();

    location.longitude = field[4].toDouble();

    location.altitude = field[5].toFloat();

    location.speed = field[6].toFloat();

    location.satellites = field[14].toInt();

    return true;
}
bool Sim7070::checkInternet()
{
    Serial.println("Activating Cellular Network...");

    sendCommand("AT+CGDCONT=1,\"IP\",\"mcinet\"", "OK");
    delay(500);

    sendCommand("AT+CNACT=0,1", "OK");

    Serial.println("Waiting for IP address from MCI...");
    delay(5000);

    Serial.println("Testing internet connectivity via Google Ping...");
    
    if (sendCommand("AT+CPING=\"8.8.8.8\",1,1,32,1000", "+CPING:", 5000))
    {
        Serial.println("Internet OK! (Google Pinged Successfully)");
        return true;
    }
    
    Serial.println("No Internet Connection! (Google Ping Failed)");
    return false;
}
