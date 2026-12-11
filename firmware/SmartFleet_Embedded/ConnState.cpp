#include "ConnState.h"
#include "Config.h"

#if WATCHDOG_ENABLED && defined(__AVR__)
  #include <avr/wdt.h>

  // After a watchdog reset, the AVR starts with its shortest watchdog period.
  // This runs before C++ initialization when using a compatible UNO bootloader.
  void disableEarlyWatchdog() __attribute__((naked, used, section(".init3")));
  void disableEarlyWatchdog() {
    MCUSR = 0;
    wdt_disable();
  }
#endif

void connWatchdogEnable() {
#if WATCHDOG_ENABLED && defined(__AVR__)
  wdt_enable(WDTO_8S);
#endif
}

void connWatchdogPet() {
#if WATCHDOG_ENABLED && defined(__AVR__)
  wdt_reset();
#endif
}

uint32_t connComputeBackoffMs(uint8_t failures, uint32_t minMs, uint32_t maxMs) {
  if (failures == 0) return minMs;
  uint32_t d = minMs;
  for (uint8_t i = 1; i < failures && d < maxMs; i++) {
    if (d > maxMs / 2) { d = maxMs; break; }
    d *= 2;
  }
  return d > maxMs ? maxMs : d;
}
