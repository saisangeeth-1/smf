/*
 * LED_Status.h - single status LED, fully non-blocking (millis based)
 *
 * PRIORITY RULES (resolved by the main sketch, highest first):
 *   1. LED_MODE_FAST_BLINK  communication error (link down or last POST failed)
 *   2. LED_MODE_SLOW_BLINK  initialisation, or GPS searching
 *   3. LED_MODE_SOLID       normal operation
 * The "successful transmission" pulse is transient and is shown ONLY on top
 * of SOLID. Because a blink on an already-lit LED is invisible, the pulse is
 * a brief extinguish (LED_TX_PULSE_MS) followed by ON again.
 */
#ifndef LED_STATUS_H
#define LED_STATUS_H

#include <Arduino.h>

enum LedMode : uint8_t {
  LED_MODE_OFF = 0,
  LED_MODE_SLOW_BLINK,
  LED_MODE_SOLID,
  LED_MODE_FAST_BLINK
};

void ledBegin();
void ledSetMode(LedMode mode);
void ledPulseTxOk();
void ledService();               /* call every loop() */

#endif /* LED_STATUS_H */
