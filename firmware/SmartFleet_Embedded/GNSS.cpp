/*
 * GNSS.cpp - NEO-6M reception, baud detection, fix validation
 *
 * The NEO-6M (GY-GPS6MV2) outputs NMEA at 9600 baud, 1 Hz, with GP talker
 * IDs straight from power-up, which SoftwareSerial on a UNO receives reliably.
 * No receiver configuration is needed. gnssBegin() only confirms that
 * checksum-valid NMEA is arriving (and, as a safety net, tries other common
 * baud rates in case the module was reconfigured earlier).
 */
#include "GNSS.h"
#include "Config.h"
#include "Debug.h"
#include <SoftwareSerial.h>

static SoftwareSerial gpsSerial(GNSS_RX_PIN, GNSS_TX_PIN);
static TinyGPSPlus    gps;

static bool     paused         = false;
static uint32_t pauseStartMs   = 0;
static uint32_t lastFixMs      = 0;   /* listening-time of last valid location commit */
static uint32_t lastSentenceMs = 0;   /* listening-time of last checksum-valid sentence */
static uint32_t lastGoodCount  = 0;
static void   (*idleHook)()    = nullptr;

/* ---------------------------------------------------------------------- */

#if GNSS_REDUCE_NMEA
static void waitMs(uint16_t ms) {
  const uint32_t t0 = millis();
  while (millis() - t0 < ms) {
    if (idleHook) idleHook();
  }
}
#endif

/* Feed everything currently buffered to the parser. */
static void drainSerial(uint8_t budget) {
  while (budget-- && gpsSerial.available()) {
    const char c = (char)gpsSerial.read();
#if TEST_MODE == 1
    DBG_PRINT(c);                       /* raw NMEA dump */
#endif
    gps.encode(c);
  }
}

/* Listen at 'baud' for windowMs; true if >= 2 checksum-valid sentences. */
static bool probeNmea(uint32_t baud, uint32_t windowMs) {
  gpsSerial.begin(baud);
  gpsSerial.listen();
  const uint32_t before = gps.passedChecksum();
  const uint32_t t0 = millis();
  while (millis() - t0 < windowMs) {
    drainSerial(32);
    if (idleHook) idleHook();
  }
  return (gps.passedChecksum() - before) >= 2;
}

#if GNSS_REDUCE_NMEA
/* u-blox UBX-CFG-MSG (class 0x06, id 0x01): {msgClass, msgId, rate on current port}.
 * Frame: B5 62 | 06 01 | len 03 00 | payload | CK_A CK_B (Fletcher-8 over class..payload).
 * NMEA standard messages are class 0xF0: GGA=00 GLL=01 GSA=02 GSV=03 RMC=04 VTG=05.
 * Written from the u-blox 6 protocol specification; confirm on your module. */
static void ubxSetNmeaRate(uint8_t msgId, uint8_t rate) {
  const uint8_t body[7] = { 0x06, 0x01, 0x03, 0x00, 0xF0, msgId, rate };
  uint8_t a = 0, b = 0;
  for (uint8_t i = 0; i < sizeof(body); i++) { a += body[i]; b += a; }
  gpsSerial.write((uint8_t)0xB5);
  gpsSerial.write((uint8_t)0x62);
  for (uint8_t i = 0; i < sizeof(body); i++) gpsSerial.write(body[i]);
  gpsSerial.write(a);
  gpsSerial.write(b);
  waitMs(50);
}
static void reduceNmea() {
  ubxSetNmeaRate(0x01, 0);   /* GLL off */
  ubxSetNmeaRate(0x02, 0);   /* GSA off */
  ubxSetNmeaRate(0x03, 0);   /* GSV off (largest) */
  ubxSetNmeaRate(0x05, 0);   /* VTG off */
}
#endif

/* ---------------------------------------------------------------------- */

GnssInitResult gnssBegin(void (*hook)()) {
  idleHook = hook;
  GnssInitResult result = GNSS_INIT_NO_NMEA;

  DBG_PRINT(F("GNSS: NEO-6M, listening at ")); DBG_PRINTLN((unsigned long)GNSS_BAUD);
  if (probeNmea(GNSS_BAUD, GNSS_FIRST_PROBE_MS)) {
    result = GNSS_INIT_OK_DEFAULT_BAUD;
    DBG_PRINTLN(F("GNSS: valid NMEA received"));
  } else {
    static const uint32_t others[] = { 4800UL, 38400UL, 19200UL, 57600UL, 115200UL };
    for (uint8_t i = 0; i < sizeof(others) / sizeof(others[0]); i++) {
      if (probeNmea(others[i], GNSS_PROBE_WINDOW_MS)) {
        result = GNSS_INIT_OK_OTHER_BAUD;
        DBG_PRINT(F("GNSS: module found at non-default baud ")); DBG_PRINTLN((unsigned long)others[i]);
        break;
      }
    }
  }

  if (result == GNSS_INIT_NO_NMEA) {
    DBG_PRINTLN(F("GNSS: ERROR no NMEA at any baud. Check VCC/GND, TX->D4, power LED"));
    gpsSerial.begin(GNSS_BAUD);
    gpsSerial.listen();
  }
#if GNSS_REDUCE_NMEA
  else if (result == GNSS_INIT_OK_DEFAULT_BAUD) {
    reduceNmea();
  }
#endif

  lastGoodCount  = gps.passedChecksum();
  lastSentenceMs = millis();
  return result;
}

void gnssService() {
  if (!paused) drainSerial(96);

  const uint32_t good = gps.passedChecksum();
  if (good != lastGoodCount) {
    lastGoodCount  = good;
    lastSentenceMs = millis();
  }
  /* isUpdated() stays true until a value accessor is called, so consume it
   * here; otherwise lastFixMs would be refreshed forever. */
  if (gps.location.isUpdated()) {
    (void)gps.location.rawLat();
    lastFixMs = millis();
  }
}

void gnssPause(bool p) {
  if (p == paused) return;
  if (p) {
    gpsSerial.stopListening();
    pauseStartMs = millis();
    paused = true;
  } else {
    gpsSerial.listen();                       /* also clears the RX buffer */
    const uint32_t gap = millis() - pauseStartMs;
    if (lastFixMs) lastFixMs += gap;          /* paused time is not "fix lost" time */
    lastSentenceMs += gap;
    paused = false;
  }
}

bool gnssHasFix() {
  return lastFixMs != 0 &&
         gps.location.isValid() &&
         (millis() - lastFixMs) <= GNSS_FIX_TIMEOUT_MS;
}

bool gnssSnapshot(GnssFix &o) {
  o.valid = false;
  if (!gnssHasFix()) return false;
  if (!gps.date.isValid() || !gps.time.isValid()) return false;

  o.lat          = gps.location.rawLat();
  o.lng          = gps.location.rawLng();
  o.speedValid   = gps.speed.isValid();
  o.speedKmph    = o.speedValid ? (float)gps.speed.kmph() : 0.0f;
  o.headingValid = gps.course.isValid();
  o.headingDeg   = o.headingValid ? (float)gps.course.deg() : 0.0f;
  o.satsValid    = gps.satellites.isValid();
  o.satellites   = o.satsValid ? (uint8_t)(gps.satellites.value() > 99 ? 99 : gps.satellites.value()) : 0;
  o.hdopValid    = gps.hdop.isValid();
  o.hdop         = o.hdopValid ? (float)gps.hdop.hdop() : 0.0f;
  o.year         = gps.date.year();
  o.month      = gps.date.month();
  o.day        = gps.date.day();
  o.hour       = gps.time.hour();
  o.minute     = gps.time.minute();
  o.second     = gps.time.second();
  o.dateVal    = gps.date.value();
  o.timeVal    = gps.time.value();
  o.capturedMs = millis();
  o.valid      = true;
  return true;
}

bool gnssSameEpoch(const GnssFix &a, const GnssFix &b) {
  return a.dateVal == b.dateVal && a.timeVal == b.timeVal;
}

GnssDisplayState gnssDisplayState() {
  if (!paused && (millis() - lastSentenceMs) > GNSS_NO_DATA_TIMEOUT_MS) return GNSS_DISP_NO_DATA;
  return gnssHasFix() ? GNSS_DISP_FIXED : GNSS_DISP_SEARCHING;
}

TinyGPSPlus &gnssParser() { return gps; }
