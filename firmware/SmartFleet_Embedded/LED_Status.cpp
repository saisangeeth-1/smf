#include "LED_Status.h"
#include "Config.h"

static LedMode  mode        = LED_MODE_OFF;
static bool     ledOn       = false;
static uint32_t lastToggle  = 0;
static uint32_t pulseUntil  = 0;     /* 0 = no pulse active */

static void drive(bool on) {
  if (on != ledOn) {
    ledOn = on;
    digitalWrite(LED_PIN, on ? HIGH : LOW);
  }
}

void ledBegin() {
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);
  ledOn = false;
}

void ledSetMode(LedMode m) {
  if (m == mode) return;
  mode = m;
  lastToggle = millis();
  pulseUntil = 0;
  switch (m) {
    case LED_MODE_SOLID:      drive(true);  break;
    case LED_MODE_OFF:        drive(false); break;
    default:                  drive(true);  break;   /* blink modes start lit */
  }
}

void ledPulseTxOk() {
  if (mode != LED_MODE_SOLID) return;     /* lower priority than every other mode */
  pulseUntil = millis() + LED_TX_PULSE_MS;
  if (pulseUntil == 0) pulseUntil = 1;
  drive(false);
}

void ledService() {
  const uint32_t now = millis();

  switch (mode) {
    case LED_MODE_SOLID:
      if (pulseUntil && (int32_t)(now - pulseUntil) >= 0) {
        pulseUntil = 0;
        drive(true);
      }
      break;

    case LED_MODE_SLOW_BLINK:
      if (now - lastToggle >= LED_SLOW_BLINK_MS) { lastToggle = now; drive(!ledOn); }
      break;

    case LED_MODE_FAST_BLINK:
      if (now - lastToggle >= LED_FAST_BLINK_MS) { lastToggle = now; drive(!ledOn); }
      break;

    default:
      break;
  }
}
