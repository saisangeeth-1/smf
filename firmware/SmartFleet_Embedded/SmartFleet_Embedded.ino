/*
 * SmartFleet_Embedded.ino - modular firmware coordinator
 *
 * Modules:
 *   Config.h / DeviceIdentity.h / Secrets.local.h -> configuration & credentials
 *   GNSS.h/.cpp          -> NEO-6M NMEA parser & immutable GnssFix snapshots
 *   Telemetry.h/.cpp     -> MQTT schema v1 JSON serialization & validation
 *   SequenceManager.h/.cpp -> monotonic packet sequence counter
 *   LteModem.h/.cpp      -> A7672S AT engine, SIM/NITZ/REG/PDP/TLS 1.2 driver
 *   MqttTransport.h/.cpp -> AT+CMQTT* QoS 1 transport (or USB Serial bridge)
 *   ConnState.h/.cpp     -> exponential backoff & AVR 8s hardware watchdog
 *   LCD_Status.h/.cpp / LED_Status.h/.cpp / Debug.h -> diagnostics & UI
 */
#include <Wire.h>
#include <SoftwareSerial.h>
#include <TinyGPSPlus.h>
#include <LiquidCrystal_I2C.h>

#include "Config.h"
#include "Debug.h"
#include "GNSS.h"
#include "LteModem.h"
#include "MqttTransport.h"
#include "Telemetry.h"
#include "SequenceManager.h"
#include "ConnState.h"
#include "LCD_Status.h"
#include "LED_Status.h"

#define TX_ENABLED (TEST_MODE == 0)

static bool     lastTxFailed   = false;
static uint32_t dataSentUntil  = 0;
static uint32_t nextTickMs     = 0;

#if TX_ENABLED
static GnssFix  lastValidFix;
static bool     pendingGpsValid = false;
static bool     hasPending    = false;
static bool     sendInFlight  = false;
static uint8_t  failCount     = 0;
static uint32_t nextAttemptMs = 0;
#endif
#if TX_ENABLED || TEST_MODE == 4
static char jsonBuf[JSON_BUFFER_SIZE];
#endif

#if TX_ENABLED
static void handleTxResult() {
  bool ok;
  if (!sendInFlight || !mqttPollPublish(&ok)) return;
  sendInFlight = false;
  lastTxFailed = !ok;

  if (ok) {
    failCount = 0;
    dataSentUntil = millis() + DATA_SENT_DISPLAY_MS;
    ledPulseTxOk();
    DBG_PRINTLN(F("MQTT TX ACK"));
  } else {
    dataSentUntil = millis();
    if (failCount < 250) ++failCount;
    nextAttemptMs = millis() + connComputeBackoffMs(failCount, TELEMETRY_RETRY_MIN_MS,
                                                    TELEMETRY_RETRY_MAX_MS);
    DBG_PRINT(F("MQTT TX FAIL res=")); DBG_PRINTLN(mqttLastPubResult());
  }
}

static void scheduleTelemetry() {
  const uint32_t now = millis();
  if ((int32_t)(now - nextTickMs) >= 0) {
    if (now - nextTickMs >= TELEMETRY_INTERVAL_MS) nextTickMs = now;
    nextTickMs += TELEMETRY_INTERVAL_MS;
    GnssFix fix;
    if (gnssSnapshot(fix)) {
      // fix_time has one-second resolution. A resumed fix may equal the heartbeat epoch.
      if (!pendingGpsValid || fix.dateVal != lastValidFix.dateVal ||
          fix.timeVal / 100 != lastValidFix.timeVal / 100) {
        lastValidFix = fix;
        pendingGpsValid = true;
        hasPending = true;
      }
    } else if (lastValidFix.valid) {
      pendingGpsValid = false;
      hasPending = true;
    }
  }

  if (!hasPending || sendInFlight || !mqttIsConnected() ||
      (failCount && (int32_t)(now - nextAttemptMs) < 0)) return;

  uint32_t sequence;
  if (!seqNext(sequence)) {
    lastTxFailed = true;
    hasPending = false;
    DBG_PRINTLN(F("EEPROM sequence reservation failed"));
    return;
  }
  uint16_t len;
  lastValidFix.valid = pendingGpsValid;
  const TelemetryStatus status =
      telemetryBuild(lastValidFix, sequence, jsonBuf, sizeof(jsonBuf), &len);
  lastValidFix.valid = true;
  if (status != TELEMETRY_OK) {
    hasPending = false;
    DBG_PRINT(F("JSON rejected: ")); DBG_PRINTLN(telemetryStatusName(status));
    return;
  }
  if (mqttPublish(jsonBuf, len, sequence)) {
    hasPending = false;
    sendInFlight = true;
  }
}
#endif

static LcdLinkText mapStageToLcd(LteStage s) {
  switch (s) {
    case LTE_STAGE_PROBE: return LCD_LTE_PROBE;
    case LTE_STAGE_SIM:   return LCD_LTE_SIM;
    case LTE_STAGE_REG:   return LCD_LTE_REG;
    case LTE_STAGE_PDP:   return LCD_LTE_PDP;
    case LTE_STAGE_CERT:  return LCD_LTE_CERT;
    case LTE_STAGE_MQTT:  return LCD_LTE_MQTT_CONN;
    default:              return LCD_LTE_CONNECTING;
  }
}

static LcdLinkText mapErrorToLcd(LteError e) {
  switch (e) {
    case LTE_ERR_NO_RESPONSE:
    case LTE_ERR_BAUD:         return LCD_ERR_NO_MODEM;
    case LTE_ERR_SIM:          return LCD_ERR_NO_SIM;
    case LTE_ERR_NO_NETWORK:
    case LTE_ERR_NETWORK_LOST:
    case LTE_ERR_NO_ATTACH:    return LCD_ERR_NO_NET;
    case LTE_ERR_PDP:          return LCD_ERR_PDP;
    case LTE_ERR_TLS_CONFIG:   return LCD_ERR_TLS;
    case LTE_ERR_MQTT_START:
    case LTE_ERR_MQTT_CONNECT: return LCD_ERR_MQTT;
    case LTE_ERR_NOT_CONFIGURED:return LCD_ERR_NO_CFG;
    default:                   return LCD_LTE_OFFLINE;
  }
}

static void updateIndicators() {
  const uint32_t now = millis();
  const GnssDisplayState g = gnssDisplayState();
  const LteLink link = lteLinkState();

#if LTE_ENABLED
  const bool commError = (link == LTE_LINK_DOWN) || lastTxFailed;
  if (commError)                                   ledSetMode(LED_MODE_FAST_BLINK);
  else if (link == LTE_LINK_CONNECTING || g != GNSS_DISP_FIXED) ledSetMode(LED_MODE_SLOW_BLINK);
  else                                             ledSetMode(LED_MODE_SOLID);
#else
  if (g != GNSS_DISP_FIXED) ledSetMode(LED_MODE_SLOW_BLINK);
  else                      ledSetMode(LED_MODE_SOLID);
#endif

  if (lteExchangeInFlight()) return;

  LcdGpsText lg = (g == GNSS_DISP_FIXED) ? LCD_GPS_FIXED :
                  (g == GNSS_DISP_NO_DATA) ? LCD_GPS_NO_DATA : LCD_GPS_SEARCHING;
  LcdLinkText ll;
#if !LTE_ENABLED && TX_ENABLED
  if (lastTxFailed) ll = LCD_DATA_FAILED;
  else if ((int32_t)(dataSentUntil - now) > 0) ll = LCD_DATA_SENT;
  else                                    ll = LCD_USB_MQTT;
#else
  switch (link) {
    case LTE_LINK_DISABLED:   ll = LCD_LTE_DISABLED;   break;
    case LTE_LINK_CONNECTING:
      if (lteCurrentStage() == LTE_STAGE_REG && lteLastRegStat() >= -1) {
        char msg[17];
        snprintf(msg, sizeof(msg), "REG:s=%d q=%d", (int)lteLastRegStat(), (int)lteSignalCsq());
        lcdShowStatusCustom(lg, msg);
        return;
      }
      ll = mapStageToLcd(lteCurrentStage());
      break;
    case LTE_LINK_DOWN:
      if (lteLastError() == LTE_ERR_MQTT_CONNECT && lteLastErrorDetail() != 0) {
        char msg[17];
        snprintf(msg, sizeof(msg), "M%d q=%d IP=%d", (int)lteLastErrorDetail(), (int)lteSignalCsq(), lteHasIp() ? 1 : 0);
        lcdShowStatusCustom(lg, msg);
        return;
      }
      ll = mapErrorToLcd(lteLastError());
      break;
    default:
      if (lastTxFailed)                        ll = LCD_DATA_FAILED;
      else if ((int32_t)(dataSentUntil - now) > 0) ll = LCD_DATA_SENT;
      else                                     ll = LCD_LTE_CONNECTED;
      break;
  }
#endif
  lcdShowStatus(lg, ll);
}

#if TEST_MODE == 2
static void testGnssParsed() {
  static uint32_t next = 0;
  if ((int32_t)(millis() - next) < 0) return;
  next = millis() + 1000;

  TinyGPSPlus &g = gnssParser();
  DBG_PRINT(F("chars="));  DBG_PRINT(g.charsProcessed());
  DBG_PRINT(F(" ok="));    DBG_PRINT(g.passedChecksum());
  DBG_PRINT(F(" bad="));   DBG_PRINT(g.failedChecksum());
  DBG_PRINT(F(" sats="));  DBG_PRINT(g.satellites.isValid() ? (int)g.satellites.value() : -1);
  DBG_PRINT(F(" hdop="));  DBG_PRINT(g.hdop.isValid() ? g.hdop.hdop() : -1.0, 1);

  GnssFix f;
  if (gnssSnapshot(f)) {
    char lat[14], lng[14], ts[22];
    telemetryFormatDegrees(f.lat, lat, sizeof(lat));
    telemetryFormatDegrees(f.lng, lng, sizeof(lng));
    telemetryFormatTimestamp(f, ts, sizeof(ts));
    DBG_PRINT(F(" fix=YES lat=")); DBG_PRINT(lat);
    DBG_PRINT(F(" lon="));        DBG_PRINT(lng);
    DBG_PRINT(F(" spd="));        DBG_PRINT(f.speedKmph, 2);
    DBG_PRINT(F("km/h utc="));    DBG_PRINTLN(ts);
  } else {
    DBG_PRINTLN(F(" fix=NO"));
  }
}
#endif

#if TEST_MODE == 3
static void testLteStatus() {
  static uint32_t next = 0;
  if ((int32_t)(millis() - next) < 0 || lteExchangeInFlight()) return;
  next = millis() + 5000;
  DBG_PRINT(F("LTE="));   DBG_PRINT(lteStateName());
  DBG_PRINT(F(" MQTT=")); DBG_PRINT(mqttStateName());
  DBG_PRINT(F(" link=")); DBG_PRINT((int)lteLinkState());
  DBG_PRINT(F(" csq="));  DBG_PRINT((int)lteSignalCsq());
  DBG_PRINT(F(" err="));  DBG_PRINTLN(lteErrorName(lteLastError()));
}
#endif

#if TEST_MODE == 4
static void testJsonLive() {
  static uint32_t next = 0;
  if ((int32_t)(millis() - next) < 0) return;
  next = millis() + TELEMETRY_INTERVAL_MS;

  GnssFix f;
  if (!gnssSnapshot(f)) { DBG_PRINTLN(F("JSON: no valid fix -> nothing generated")); return; }
  uint16_t len;
  const TelemetryStatus s = telemetryBuild(f, 0, jsonBuf, sizeof(jsonBuf), &len);
  if (s == TELEMETRY_OK) { DBG_PRINT(F("MQTT_JSON(")); DBG_PRINT(len); DBG_PRINT(F("): ")); DBG_PRINTLN(jsonBuf); }
  else { DBG_PRINT(F("JSON rejected: ")); DBG_PRINTLN(telemetryStatusName(s)); }
}
#endif

void setup() {
  DBG_BEGIN();
  DBG_PRINTLN(F("SmartFleet MQTT firmware start"));
  DBG_PRINT(F("BUS=" BUS_ID " DEV=" DEVICE_ID " TOPIC=" MQTT_TOPIC " TEST="));
  DBG_PRINT(TEST_MODE);
  DBG_PRINT(F(" DBG=")); DBG_PRINT(DEBUG_MODE);
  DBG_PRINT(F(" LTE=")); DBG_PRINTLN(LTE_ENABLED);
#if LTE_ENABLED
  if (!lteConfigured()) {
    DBG_PRINTLN(F("NOTE: set MQTT_HOST & CONFIG_PLACEHOLDERS_REPLACED=1 in Secrets.local.h"));
  }
#endif

#if TX_ENABLED
  seqBegin();
#endif
  ledBegin();
  ledSetMode(LED_MODE_SLOW_BLINK);
  lcdBegin();
  lcdShowSplash();

  gnssBegin(ledService);

#if TEST_MODE == 0 || TEST_MODE == 3
  lteBegin();
  mqttBegin();
#endif
#if TEST_MODE == 4
  telemetrySelfTest();
#endif
  nextTickMs = dataSentUntil = millis();
  connWatchdogEnable();
}

void loop() {
  connWatchdogPet();
  gnssService();
  lteService();
  mqttService();
  gnssPause(lteWantsGnssPaused());

#if TX_ENABLED
  handleTxResult();
  scheduleTelemetry();
#endif

  updateIndicators();
  ledService();

#if TEST_MODE == 2
  testGnssParsed();
#elif TEST_MODE == 3
  testLteStatus();
#elif TEST_MODE == 4
  testJsonLive();
#endif
}
