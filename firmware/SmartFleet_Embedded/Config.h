/*
 * Config.h - SmartFleet hardware-independent firmware configuration
 *
 * Includes DeviceIdentity.h and Secrets.local.h (or Secrets.example.h).
 * Edit this file or Secrets.local.h; other modules read these macros.
 */
#ifndef CONFIG_H
#define CONFIG_H

#include <Arduino.h>

#if defined(__has_include)
  #if __has_include("Secrets.local.h")
    #include "Secrets.local.h"
  #else
    #include "Secrets.example.h"
  #endif
#else
  #include "Secrets.example.h"
#endif

#include "DeviceIdentity.h"

/* ======================================================================
 * 1. BUILD SELECTION
 * ====================================================================== */

/*
 * TEST_MODE - which firmware personality to build.
 *   0 = NORMAL      full system: GNSS + LTE/MQTT + LCD + LED + Watchdog
 *   1 = GNSS RAW    dump raw NMEA to debug port (requires DEBUG_MODE 1 or 2)
 *   2 = GNSS PARSED once-per-second parsed status line
 *   3 = LTE BRINGUP modem init + SIM + registration + PDP + TLS + MQTT connect, never publishes
 *   4 = JSON        telemetry self-test + live MQTT JSON print, never sends
 */
#ifndef TEST_MODE
#define TEST_MODE   0
#endif

/*
 * DEBUG_MODE - where serial/debug text goes.
 *   0 = off (LTE_ENABLED = 1, standalone A7672S on D0/D1; diagnostics on 16x2 LCD + LED)
 *   1 = USB serial (hardware UART, D0/D1) at 115200 baud.
 *       LTE_ENABLED = 0: disconnects modem logic, emits MQTT_PUB over USB Serial.
 *       Disconnect A7672S wires from D0/D1 before uploading or using DEBUG_MODE 1.
 *   2 = TX-only SoftwareSerial on D6 at 57600 baud to external USB-UART adapter.
 *       LTE_ENABLED = 1: safe to use alongside A7672S on D0/D1.
 */
#ifndef DEBUG_MODE
#define DEBUG_MODE  0
#endif

#define DEBUG_USB_BAUD    115200UL
#define DEBUG_SOFT_BAUD   57600UL

#if DEBUG_MODE == 1
  #define LTE_ENABLED 0
#else
  #define LTE_ENABLED 1
#endif

/* ======================================================================
 * 2. PIN ASSIGNMENT (Arduino UNO R3 prototype)
 * ====================================================================== */
/* A7672S (Parry PTG4GBOB-SC104V1):
 *   D0 (RX) <- A7672_TXD
 *   D1 (TX) -> A7672_RXD
 *   5V      -> VDD_IN_UART (level translator reference)
 *   External 5V supply -> +5V SUPPLY & common GND
 */
#define GNSS_RX_PIN        4   /* Arduino RX <- NEO-6M TXD */
#define GNSS_TX_PIN        5   /* Arduino TX -> NEO-6M RXD (optional, only for GNSS_REDUCE_NMEA) */
#define LED_PIN            7   /* Status LED via 220-330 ohm resistor */
/* LCD I2C: A4 = SDA, A5 = SCL */

/* Optional debug-only pins (DEBUG_MODE 2) */
#define DEBUG_TX_PIN       6
#define DEBUG_RX_DUMMY_PIN 8

/* ======================================================================
 * 3. MQTT TRANSPORT PARAMETERS
 * ====================================================================== */
#define MQTT_QOS           1                /* backend requires QoS 1 */
#define MQTT_KEEPALIVE_S   60
#define MQTT_PUB_TIMEOUT_S 30

/* ======================================================================
 * 4. CELLULAR TIMINGS & TLS (A7672S)
 * ====================================================================== */
#define LTE_BAUD                 9600UL     /* deliberate: coexists with SoftwareSerial GNSS */
#define LTE_FALLBACK_BAUD        115200UL

#define LTE_BOOT_WAIT_MS         3000UL
#define LTE_PROBE_TRIES_PER_BAUD 4
#define LTE_PROBE_GAP_MS         500UL
#define LTE_AT_TIMEOUT_MS        1000U
#define LTE_REG_TIMEOUT_MS       90000UL
#define LTE_MONITOR_INTERVAL_MS  20000UL
#define LTE_INIT_RETRY_MIN_MS    5000UL
#define LTE_INIT_RETRY_MAX_MS    60000UL
#define LTE_CONNECT_GRACE_MS     120000UL
#define LTE_MQTT_ACTION_TIMEOUT_MS 30000U
#define LTE_GNSS_PAUSE_WINDOW_MS 2000UL
#define LTE_LINE_MAX             64

#ifndef LTE_CA_CERT_FILE
#define LTE_CA_CERT_FILE         "smartfleet_ca.pem"
#endif
#if LTE_ENABLED && !MQTT_TLS_ENABLED
#error "Standalone LTE requires verified MQTT TLS"
#endif
#ifndef LTE_REQUIRE_HOSTNAME_COMMAND
#define LTE_REQUIRE_HOSTNAME_COMMAND 0
#endif
#define LTE_SSL_CTX              0

/* ======================================================================
 * 5. GNSS - u-blox NEO-6M (GY-GPS6MV2)
 * ====================================================================== */
#define GNSS_BAUD                9600UL
#define GNSS_FIRST_PROBE_MS      2500UL
#define GNSS_PROBE_WINDOW_MS     1500UL
#define GNSS_REDUCE_NMEA         0
#define GNSS_FIX_TIMEOUT_MS      5000UL
#define GNSS_NO_DATA_TIMEOUT_MS  10000UL

/* ======================================================================
 * 6. TELEMETRY & RELIABILITY
 * ====================================================================== */
#define TELEMETRY_SCHEMA_VERSION 1
#define TELEMETRY_INTERVAL_MS    5000UL
#define TELEMETRY_RETRY_MIN_MS   5000UL
#define TELEMETRY_RETRY_MAX_MS   60000UL
#define USB_BRIDGE_ACK_TIMEOUT_MS 8000UL
#define JSON_BUFFER_SIZE         264
#define GPS_MIN_VALID_YEAR       2024
#define WATCHDOG_ENABLED         1

/* ======================================================================
 * 7. LCD / LED
 * ====================================================================== */
#define LCD_I2C_ADDR         0x27
#define LCD_COLUMNS          16
#define LCD_ROWS             2
#define LCD_I2C_CLOCK        100000UL
#define DATA_SENT_DISPLAY_MS 2500UL

#define LED_SLOW_BLINK_MS    500UL
#define LED_FAST_BLINK_MS    100UL
#define LED_TX_PULSE_MS      150UL

#endif /* CONFIG_H */
