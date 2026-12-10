/*
 * Config.h - SmartFleet embedded firmware configuration (MQTT + GNSS + LTE)
 *
 * Every pin, identifier, timing and MQTT/LTE setting lives here.
 * Edit this file only; the other modules read these macros.
 */
#ifndef CONFIG_H
#define CONFIG_H

#include <Arduino.h>

/* ======================================================================
 * 1. BUILD SELECTION
 * ====================================================================== */

/*
 * TEST_MODE - which firmware personality to build.
 *   0 = NORMAL     full system: GNSS + MQTT telemetry + LCD + LED
 *                  (with DEBUG_MODE 1: streams MQTT_PUB lines over USB Serial;
 *                   with DEBUG_MODE 2/0: sends over A7672S LTE AT+CMQTT)
 *   1 = GNSS RAW   dump raw NMEA to the debug port (check talker IDs/baud)
 *   2 = GNSS PARSED  once-per-second parsed status line
 *   3 = LTE BRING-UP modem init + registration + MQTT connect only, NEVER publishes
 *   4 = JSON       telemetry self-test + live MQTT JSON print, NEVER sends
 */
#ifndef TEST_MODE
#define TEST_MODE   0
#endif

/*
 * DEBUG_MODE - where serial/debug text goes.
 *   0 = off (LTE_ENABLED = 1, production standalone with SIM)
 *   1 = USB serial (hardware UART, D0/D1) at 115200 baud.
 *       THE LTE MODEM SHARES THESE PINS. In this mode the LTE driver is
 *       compiled OUT (LTE_ENABLED = 0) so nothing can corrupt the modem,
 *       and TEST_MODE 0 outputs MQTT_PUB <topic> <json> over USB Serial.
 *       Disconnect the modem's D0/D1 wires while using this mode.
 *   2 = TX-only SoftwareSerial on D6 at DEBUG_SOFT_BAUD, to an external
 *       USB-UART adapter (adapter RX <- D6, adapter GND <- GND).
 *       Required for TEST_MODE 3 and 0 with the LTE modem connected.
 */
#ifndef DEBUG_MODE
#define DEBUG_MODE  1
#endif

#define DEBUG_USB_BAUD    115200UL
#define DEBUG_SOFT_BAUD   57600UL

#if DEBUG_MODE == 1
  #define LTE_ENABLED 0
#else
  #define LTE_ENABLED 1
#endif

/* ======================================================================
 * 2. PIN ASSIGNMENT (matches the agreed hardware table)
 * ====================================================================== */
/* A7672S: hardware UART on D0 (RX) / D1 (TX) - no define needed */
#define GNSS_RX_PIN        4   /* Arduino RX  <- GNSS TX (3.3 V logic; UNO reads >= 3.0 V as HIGH) */
#define GNSS_TX_PIN        5   /* Arduino TX  -> module RXD (optional, only for GNSS_REDUCE_NMEA) */
#define LED_PIN            7   /* via 220-330 ohm resistor */
/* LCD I2C: A4 = SDA, A5 = SCL (fixed by the ATmega328P hardware) */

/* Optional debug-only pins (DEBUG_MODE 2) */
#define DEBUG_TX_PIN       6
#define DEBUG_RX_DUMMY_PIN 8   /* unused input; SoftwareSerial needs a pin */

/* ======================================================================
 * 3. DEVICE IDENTITY (matches backend seed: BUS_001..BUS_120 / DEV_001..DEV_120)
 * ====================================================================== */
#define DEVICE_ID   "DEV_001"
#define BUS_ID      "BUS_001"

/* ======================================================================
 * 4. MQTT BROKER CONFIGURATION (matches smf-main Mosquitto + FastAPI backend)
 * ====================================================================== */
#define MQTT_HOST          "127.0.0.1"      /* replace with public broker host/IP for LTE */
#define MQTT_PORT          1883             /* 1883 = plain TCP, 8883 = TLS */
#ifndef MQTT_TLS_ENABLED
#define MQTT_TLS_ENABLED   0                /* 0 = TCP (dev), 1 = TLS v1.2 (prod, port 8883) */
#endif
#define MQTT_USER          "sjit_sim"       /* or BUS_001 per mosquitto/config/acl */
#define MQTT_PASSWORD      "sjit_sim_dev"   /* never printed to any log */
#define MQTT_TOPIC_PREFIX  "sjit/fleet"
#define MQTT_TOPIC         MQTT_TOPIC_PREFIX "/" BUS_ID "/telemetry"
#define MQTT_CLIENT_ID     "sf-" BUS_ID
#define MQTT_QOS           1                /* backend requires QoS 1 */
#define MQTT_KEEPALIVE_S   60
#define MQTT_PUB_TIMEOUT_S 30

/*
 * Safety interlock for LTE MQTT transmission.
 * Keep 0 while LTE_APN / broker credentials are still blank/local-only.
 * Set to 1 once MQTT_HOST, MQTT_USER, MQTT_PASSWORD, and LTE_APN are real values.
 */
#ifndef CONFIG_PLACEHOLDERS_REPLACED
#define CONFIG_PLACEHOLDERS_REPLACED  0
#endif

/* ======================================================================
 * 5. CELLULAR (A7672S LTE — left blank until SIM card is inserted)
 * ====================================================================== */
/* Leave blank ("") while no SIM is installed. Set to your carrier APN later. */
#define LTE_APN              ""

/* Normal modem UART speed. 9600 is chosen deliberately for UNO SoftwareSerial
 * coexistence (see README s.6). */
#define LTE_BAUD             9600UL
#define LTE_FALLBACK_BAUD    115200UL

#define LTE_BOOT_WAIT_MS         3000UL
#define LTE_PROBE_TRIES_PER_BAUD 4
#define LTE_PROBE_GAP_MS         500UL
#define LTE_AT_TIMEOUT_MS        1000U
#define LTE_REG_TIMEOUT_MS       90000UL
#define LTE_MONITOR_INTERVAL_MS  20000UL
#define LTE_INIT_RETRY_MIN_MS    5000UL
#define LTE_INIT_RETRY_MAX_MS    60000UL
#define LTE_CONNECT_GRACE_MS     60000UL
#define LTE_MQTT_ACTION_TIMEOUT_MS 30000U  /* max wait for +CMQTTCONNECT / +CMQTTPUB URC */
#define LTE_GNSS_PAUSE_WINDOW_MS 250UL     /* GNSS RX paused at most this long per AT reply */
#define LTE_LINE_MAX             64

/* TLS CA certificate stored in the A7672S filesystem (used when MQTT_TLS_ENABLED == 1) */
#define LTE_CA_CERT_FILE     "smartfleet_ca.pem"
#define LTE_SSL_CTX          0

/* ======================================================================
 * 6. GNSS - u-blox NEO-6M (GY-GPS6MV2)
 * ====================================================================== */
#define GNSS_BAUD               9600UL
#define GNSS_FIRST_PROBE_MS     2500UL     /* module needs ~1 s after power-up */
#define GNSS_PROBE_WINDOW_MS    1500UL     /* per additional baud tried */
#define GNSS_REDUCE_NMEA        0
#define GNSS_FIX_TIMEOUT_MS     5000UL     /* fix considered lost after this (listening time) */
#define GNSS_NO_DATA_TIMEOUT_MS 10000UL

/* ======================================================================
 * 7. TELEMETRY
 * ====================================================================== */
#define TELEMETRY_SCHEMA_VERSION 1
#define TELEMETRY_INTERVAL_MS    5000UL
#define TELEMETRY_RETRY_MIN_MS   5000UL
#define TELEMETRY_RETRY_MAX_MS   60000UL
#define JSON_BUFFER_SIZE         264
#define GPS_MIN_VALID_YEAR       2024

/* ======================================================================
 * 8. LCD / LED
 * ====================================================================== */
#define LCD_I2C_ADDR        0x27    /* commonly 0x27 or 0x3F */
#define LCD_COLUMNS         16
#define LCD_ROWS            2
#define LCD_I2C_CLOCK       100000UL
#define DATA_SENT_DISPLAY_MS 2500UL

#define LED_SLOW_BLINK_MS   500UL
#define LED_FAST_BLINK_MS   100UL
#define LED_TX_PULSE_MS     150UL

#endif /* CONFIG_H */
