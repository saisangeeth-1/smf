/*
 * Debug.h - header-only debug output (small addition to the required file list)
 *
 * Why this exists: the UNO's only hardware UART (D0/D1) is shared by the USB
 * bridge and the LTE modem, so debug text cannot simply use Serial while the
 * modem is wired. See Config.h DEBUG_MODE.
 *
 * Rules enforced across the firmware:
 *   - Never log DEVICE_API_KEY or any AT command that contains it.
 *   - Never log while an AT reply is arriving (bit-banged output blocks
 *     interrupts); logging happens when a command has just completed.
 */
#ifndef DEBUG_H
#define DEBUG_H

#include <Arduino.h>
#include "Config.h"

#if DEBUG_MODE == 2
  #include <SoftwareSerial.h>
  /* TX-only instance. Only the GNSS instance ever calls listen() after setup. */
  inline SoftwareSerial &dbgPort() {
    static SoftwareSerial port(DEBUG_RX_DUMMY_PIN, DEBUG_TX_PIN);
    return port;
  }
  #define DBG_PORT   dbgPort()
  #define DBG_BEGIN() do { DBG_PORT.begin(DEBUG_SOFT_BAUD); } while (0)
#elif DEBUG_MODE == 1
  #define DBG_PORT   Serial
  #define DBG_BEGIN() do { Serial.begin(DEBUG_USB_BAUD); } while (0)
#endif

#if DEBUG_MODE == 0
  #define DBG_BEGIN()        ((void)0)
  #define DBG_PRINT(...)     ((void)0)
  #define DBG_PRINTLN(...)   ((void)0)
#else
  #define DBG_PRINT(...)     DBG_PORT.print(__VA_ARGS__)
  #define DBG_PRINTLN(...)   DBG_PORT.println(__VA_ARGS__)
#endif

#endif /* DEBUG_H */
