#ifndef UTILS_H
#define UTILS_H

#include <Arduino.h>
#include <time.h>
#include "sim7070.h"
#include "config.h"

class Utils
{
public:
    static uint8_t getBatteryPercentage();
};

#endif
