/*
 * SmartFleet_Embedded.ino - main coordinator (MQTT over LTE or USB Serial Bridge)
 *
 * Data flow:
 *   GNSS (SoftwareSerial, D4/D5) -> TinyGPSPlus -> GnssFix snapshot
 *     -> Telemetry MQTT JSON (schema_version 1, sequence, heading_deg, ...)
 *     -> If LTE_ENABLED == 1: A7672S AT+CMQTT* QoS 1 publish to MQTT_TOPIC
 *     -> If LTE_ENABLED == 0 (DEBUG_MODE 1, no SIM): USB Serial MQTT_PUB stream
 *        for Arduino IDE / PC serial-to-MQTT bridge
 *     -> LCD (I2C) + LED (D7) status
 */
#include <Wire.h>
#include <EEPROM.h>
#include <SoftwareSerial.h>
#include <TinyGPSPlus.h>
#include <LiquidCrystal_I2C.h>

#include "Config.h"
#include "Debug.h"
#include "GNSS.h"
#include "LTE.h"
#include "Telemetry.h"
#include "LCD_Status.h"
#include "LED_Status.h"

/* ---------------------------------------------------------------------- */
/* Telemetry scheduling state                                              */
/* ---------------------------------------------------------------------- */
#define TX_ENABLED (TEST_MODE == 0)

static bool     lastTxFailed   = false;
static uint32_t dataSentUntil  = 0;
static uint32_t nextTickMs     = 0;

#if TX_ENABLED
static GnssFix  pendingFix;            /* latest valid reading not yet delivered */
static GnssFix  lastValidFix;          /* last confirmed valid GNSS fix for GPS-loss heartbeats */
static bool     haveLastValidFix = false;
#if LTE_ENABLED
static GnssFix  inFlightFix;           /* reading currently being published */
static uint32_t inFlightSeq    = 0;
#else
static uint32_t usbAckSeq      = 0;
static uint32_t usbAckDeadline = 0;
static char     usbRxBuf[32];
static uint8_t  usbRxLen       = 0;
#endif
static uint32_t lastSentDate   = 0;    /* TinyGPS ddmmyy of last sent epoch */
static uint32_t lastSentTime   = 0;    /* TinyGPS hhmmsscc of last sent epoch */
static bool     hasPending     = false;
static bool     haveLastSent   = false;
static bool     sendInFlight   = false;
static uint8_t  failCount      = 0;
static uint32_t nextAttemptMs  = 0;
static uint32_t txSequence     = 0;    /* monotonic sequence per new reading */
static uint32_t eepromNextSave = 0;    /* next sequence threshold to advance EEPROM block */
static uint32_t pendingSeq     = 0;

/* Wear-aware dual-slot (A/B) EEPROM sequence persistence:
 * Writes once per boot and once every SEQ_BLOCK_SIZE (256) readings (~21 min),
 * alternating slots so a power cut mid-write never corrupts the active slot. */
#define SEQ_EEPROM_MAGIC 0x534D4631UL  /* "SMF1" */
#define SEQ_BLOCK_SIZE   256UL

struct SeqEepromRecord {
  uint32_t magic;
  uint32_t nextBase;
  uint32_t checksum;
};

static uint8_t  seqActiveSlot = 0;
static uint32_t seqLastSaved  = 0;

static uint32_t seqChecksum(uint32_t magic, uint32_t nextBase) {
  return magic ^ nextBase ^ 0xA5A55A5AUL;
}

static bool seqReadSlot(uint8_t slot, uint32_t &outBase) {
  SeqEepromRecord rec;
  EEPROM.get((int)(slot * sizeof(SeqEepromRecord)), rec);
  if (rec.magic == SEQ_EEPROM_MAGIC && rec.checksum == seqChecksum(rec.magic, rec.nextBase)) {
    outBase = rec.nextBase;
    return true;
  }
  return false;
}

static void seqWriteNextSlot(uint32_t nextBase) {
  seqActiveSlot ^= 1;
  SeqEepromRecord rec;
  rec.magic = SEQ_EEPROM_MAGIC;
  rec.nextBase = nextBase;
  rec.checksum = seqChecksum(rec.magic, rec.nextBase);
  EEPROM.put((int)(seqActiveSlot * sizeof(SeqEepromRecord)), rec);
  seqLastSaved = nextBase;
}

static void seqInitFromEeprom() {
  uint32_t b0 = 0, b1 = 0;
  const bool ok0 = seqReadSlot(0, b0);
  const bool ok1 = seqReadSlot(1, b1);
  if (ok0 && ok1) {
    if (b1 >= b0) { txSequence = b1; seqActiveSlot = 1; }
    else          { txSequence = b0; seqActiveSlot = 0; }
  } else if (ok0) {
    txSequence = b0; seqActiveSlot = 0;
  } else if (ok1) {
    txSequence = b1; seqActiveSlot = 1;
  } else {
    txSequence = 0; seqActiveSlot = 1;
  }
  eepromNextSave = txSequence + SEQ_BLOCK_SIZE;
  seqWriteNextSlot(eepromNextSave);
}

static uint32_t seqNext() {
  txSequence++;
  if ((uint32_t)(txSequence - (seqLastSaved - SEQ_BLOCK_SIZE)) >= SEQ_BLOCK_SIZE) {
    eepromNextSave = txSequence + SEQ_BLOCK_SIZE;
    seqWriteNextSlot(eepromNextSave);
  }
  return txSequence;
}
#endif
#if TX_ENABLED || TEST_MODE == 4
static char     jsonBuf[JSON_BUFFER_SIZE];
#endif

#if TX_ENABLED
#if LTE_ENABLED
static uint32_t backoffMs(uint8_t failures) {
  uint32_t d = TELEMETRY_RETRY_MIN_MS;
  for (uint8_t i = 1; i < failures && d < TELEMETRY_RETRY_MAX_MS; i++) d *= 2;
  return d > TELEMETRY_RETRY_MAX_MS ? TELEMETRY_RETRY_MAX_MS : d;
}

static void handleTxResult() {
  bool ok = false;
  if (!sendInFlight || !lteTxPoll(&ok)) return;
  sendInFlight = false;

  if (ok) {
    lastSentDate  = inFlightFix.dateVal;
    lastSentTime  = inFlightFix.timeVal;
    haveLastSent  = true;
    lastTxFailed  = false;
    failCount     = 0;
    nextAttemptMs = 0;
    dataSentUntil = millis() + DATA_SENT_DISPLAY_MS;
    ledPulseTxOk();
    DBG_PRINT(F("MQTT TX OK res=")); DBG_PRINTLN(lteLastMqttResult());
  } else {
    if (failCount < 250) failCount++;
    lastTxFailed  = true;
    nextAttemptMs = millis() + backoffMs(failCount);
    if (!hasPending) {
      pendingFix = inFlightFix;
      pendingSeq = inFlightSeq;
      hasPending = true;
    }
    DBG_PRINT(F("MQTT TX FAIL err=")); DBG_PRINT(lteErrorName(lteLastError()));
    DBG_PRINT(F(" res=")); DBG_PRINT(lteLastMqttResult());
    DBG_PRINT(F(" retry_in_ms=")); DBG_PRINTLN(nextAttemptMs - millis());
  }
}
#else
static void handleUsbBridgeLine(const char *line) {
  if (strncmp_P(line, PSTR("BRIDGE_ACK "), 11) == 0) {
    const uint32_t seq = (uint32_t)atol(line + 11);
    if (sendInFlight && seq == usbAckSeq) {
      sendInFlight  = false;
      lastTxFailed  = false;
      dataSentUntil = millis() + DATA_SENT_DISPLAY_MS;
      ledPulseTxOk();
    }
  } else if (strncmp_P(line, PSTR("BRIDGE_NACK "), 12) == 0) {
    const uint32_t seq = (uint32_t)atol(line + 12);
    if (sendInFlight && seq == usbAckSeq) {
      sendInFlight = false;
      lastTxFailed = true;
    }
  }
}

static void handleTxResult() {
  while (Serial.available()) {
    const char c = (char)Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      usbRxBuf[usbRxLen] = '\0';
      if (usbRxLen > 0) handleUsbBridgeLine(usbRxBuf);
      usbRxLen = 0;
    } else if (usbRxLen < sizeof(usbRxBuf) - 1) {
      usbRxBuf[usbRxLen++] = c;
    }
  }
  if (sendInFlight && (int32_t)(millis() - usbAckDeadline) >= 0) {
    /* Bridge did not respond within timeout (e.g. plain Serial Monitor); clear in-flight without claiming DATA: SENT */
    sendInFlight = false;
  }
}
#endif /* LTE_ENABLED */

static void scheduleTelemetry() {
  const uint32_t now = millis();

  /* 1. Every TELEMETRY_INTERVAL_MS capture the latest valid reading. */
  if ((int32_t)(now - nextTickMs) >= 0) {
    if ((int32_t)(now - nextTickMs) >= (int32_t)TELEMETRY_INTERVAL_MS) nextTickMs = now;
    nextTickMs += TELEMETRY_INTERVAL_MS;

    GnssFix f;
    if (!gnssSnapshot(f)) {
      if (haveLastValidFix) {
        /* Emit GPS-loss heartbeat using last known coordinates with gps_valid=false
         * so backend keeps device online (stale GPS) instead of marking offline. */
        GnssFix lost = lastValidFix;
        lost.valid = false;
        lost.speedKmph = 0.0f;
        pendingFix = lost;
        pendingSeq = seqNext();
        hasPending = true;
      } else {
        TinyGPSPlus &g = gnssParser();
        DBG_PRINT(F("TICK: no GPS fix (chars="));
        DBG_PRINT(g.charsProcessed());
        DBG_PRINT(F(" ok="));
        DBG_PRINT(g.passedChecksum());
        DBG_PRINT(F(" sats="));
        DBG_PRINT(g.satellites.isValid() ? (int)g.satellites.value() : -1);
        DBG_PRINTLN(F(")"));
      }
    } else if (haveLastSent && f.dateVal == lastSentDate && f.timeVal == lastSentTime) {
      DBG_PRINTLN(F("TICK: same GNSS epoch already sent - skipped"));
    } else {
      lastValidFix = f;
      haveLastValidFix = true;
      pendingFix = f;
      pendingSeq = seqNext();
      hasPending = true;
    }
  }

  /* 2. Publish the pending reading. */
  if (!hasPending || sendInFlight || (int32_t)(now - nextAttemptMs) < 0) return;

#if LTE_ENABLED
  if (!lteReadyForTx()) return;             /* link down: LTE layer is retrying */

  uint16_t len = 0;
  const TelemetryStatus ts = telemetryBuild(pendingFix, pendingSeq, jsonBuf, sizeof(jsonBuf), &len);
  if (ts != TELEMETRY_OK) {
    DBG_PRINT(F("JSON rejected: ")); DBG_PRINTLN(telemetryStatusName(ts));
    hasPending = false;
    return;
  }
  if (lteSendTelemetry(jsonBuf, len)) {
    inFlightFix  = pendingFix;
    inFlightSeq  = pendingSeq;
    hasPending   = false;
    sendInFlight = true;
    DBG_PRINT(F("MQTT TX start topic=" MQTT_TOPIC " len=")); DBG_PRINTLN(len);
  } else {
    nextAttemptMs = now + 30000UL;
    lastTxFailed  = true;
    DBG_PRINT(F("MQTT TX refused: ")); DBG_PRINTLN(lteErrorName(lteLastError()));
  }
#else
  /* USB Serial MQTT Bridge mode (DEBUG_MODE 1, LTE disabled / no SIM) */
  uint16_t len = 0;
  const TelemetryStatus ts = telemetryBuild(pendingFix, pendingSeq, jsonBuf, sizeof(jsonBuf), &len);
  if (ts != TELEMETRY_OK) {
    DBG_PRINT(F("JSON rejected: ")); DBG_PRINTLN(telemetryStatusName(ts));
    hasPending = false;
    return;
  }
  DBG_PRINT(F("MQTT_PUB " MQTT_TOPIC " "));
  DBG_PRINTLN(jsonBuf);

  if (pendingFix.valid) {
    lastSentDate = pendingFix.dateVal;
    lastSentTime = pendingFix.timeVal;
    haveLastSent = true;
  }
  hasPending     = false;
  usbAckSeq      = pendingSeq;
  usbAckDeadline = now + 4500UL;
  sendInFlight   = true;
#endif
}
#endif /* TX_ENABLED */

/* ---------------------------------------------------------------------- */
/* Status indication                                                       */
/* ---------------------------------------------------------------------- */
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
  /* USB MQTT bridge mode: LED reflects GNSS status + TX pulse */
  if (g != GNSS_DISP_FIXED) ledSetMode(LED_MODE_SLOW_BLINK);
  else                      ledSetMode(LED_MODE_SOLID);
#endif

  if (lteExchangeInFlight()) return;

  LcdGpsText lg = (g == GNSS_DISP_FIXED) ? LCD_GPS_FIXED :
                  (g == GNSS_DISP_NO_DATA) ? LCD_GPS_NO_DATA : LCD_GPS_SEARCHING;
  LcdLinkText ll;
#if !LTE_ENABLED && TX_ENABLED
  if ((int32_t)(dataSentUntil - now) > 0) ll = LCD_DATA_SENT;
  else                                    ll = LCD_USB_MQTT;
#else
  switch (link) {
    case LTE_LINK_DISABLED:   ll = LCD_LTE_DISABLED;   break;
    case LTE_LINK_CONNECTING: ll = LCD_LTE_CONNECTING; break;
    case LTE_LINK_DOWN:       ll = LCD_LTE_OFFLINE;    break;
    default:
      if (lastTxFailed)                        ll = LCD_DATA_FAILED;
      else if ((int32_t)(dataSentUntil - now) > 0) ll = LCD_DATA_SENT;
      else                                     ll = LCD_LTE_CONNECTED;
      break;
  }
#endif
  lcdShowStatus(lg, ll);
}

/* ---------------------------------------------------------------------- */
/* Test-mode helpers                                                       */
/* ---------------------------------------------------------------------- */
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
  DBG_PRINT(F("LTE state=")); DBG_PRINT(lteStateName());
  DBG_PRINT(F(" link="));     DBG_PRINT((int)lteLinkState());
  DBG_PRINT(F(" csq="));      DBG_PRINT((int)lteSignalCsq());
  DBG_PRINT(F(" err="));      DBG_PRINTLN(lteErrorName(lteLastError()));
}
#endif

#if TEST_MODE == 4
static void testJsonLive() {
  static uint32_t next = 0;
  static uint32_t seq = 100;
  if ((int32_t)(millis() - next) < 0) return;
  next = millis() + TELEMETRY_INTERVAL_MS;

  GnssFix f;
  if (!gnssSnapshot(f)) { DBG_PRINTLN(F("JSON: no valid fix -> nothing generated")); return; }
  uint16_t len;
  const TelemetryStatus s = telemetryBuild(f, ++seq, jsonBuf, sizeof(jsonBuf), &len);
  if (s == TELEMETRY_OK) { DBG_PRINT(F("MQTT_JSON(")); DBG_PRINT(len); DBG_PRINT(F("): ")); DBG_PRINTLN(jsonBuf); }
  else { DBG_PRINT(F("JSON rejected: ")); DBG_PRINTLN(telemetryStatusName(s)); }
}
#endif

/* ---------------------------------------------------------------------- */
void setup() {
  DBG_BEGIN();                                  /* before GNSS: see Debug.h */
  DBG_PRINTLN(F("SmartFleet MQTT firmware start"));
  DBG_PRINT(F("BUS=" BUS_ID " DEV=" DEVICE_ID " TOPIC=" MQTT_TOPIC " TEST_MODE="));
  DBG_PRINT(TEST_MODE);
  DBG_PRINT(F(" DEBUG_MODE=")); DBG_PRINT(DEBUG_MODE);
  DBG_PRINT(F(" LTE_ENABLED=")); DBG_PRINTLN(LTE_ENABLED);
#if !LTE_ENABLED
  DBG_PRINTLN(F("LTE: disabled (USB Serial MQTT bridge active; no SIM required)"));
#elif !CONFIG_PLACEHOLDERS_REPLACED
  DBG_PRINTLN(F("NOTE: MQTT/LTE placeholders not replaced - LTE publish disabled"));
#endif

  ledBegin();
  ledSetMode(LED_MODE_SLOW_BLINK);
  lcdBegin();
  lcdShowSplash();

  gnssBegin(ledService);

#if TX_ENABLED
  seqInitFromEeprom();
  DBG_PRINT(F("SEQ: EEPROM base=")); DBG_PRINTLN((unsigned long)txSequence);
#endif
#if TEST_MODE == 0 || TEST_MODE == 3
  lteBegin();
#endif
#if TEST_MODE == 4
  telemetrySelfTest();
#endif
  nextTickMs = millis();
}

void loop() {
  gnssService();
  lteService();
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
