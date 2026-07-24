#include "utils.h"

uint8_t Utils::getBatteryPercentage()
{
    int raw = analogRead(A0);
    int percentage = map(raw, 600, 1023, 0, 100);
    return (uint8_t)constrain(percentage, 0, 100);
}
