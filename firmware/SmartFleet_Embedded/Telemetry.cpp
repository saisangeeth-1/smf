/*
 * Telemetry.cpp
 *
 * IMPORTANT AVR NOTE: avr-libc's printf family does NOT support %f by default
 * (it prints "?"). Latitude/longitude are therefore formatted from TinyGPS's
 * exact integer representation, and float fields use dtostrf().
 *
 * No coordinates are ever invented. A reading that is not valid, is out of
 * range or has an implausible timestamp is rejected and never serialised.
 */
#include "Telemetry.h"
#include "Debug.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <avr/pgmspace.h>

void telemetryFormatDegrees(const RawDegrees &d, char *out, size_t outSize) {
  uint32_t micro = (d.billionths + 500UL) / 1000UL;     /* round to 1e-6 deg (~0.11 m) */
  uint16_t deg   = d.deg;
  if (micro >= 1000000UL) { micro -= 1000000UL; deg++; }
  snprintf_P(out, outSize, PSTR("%s%u.%06lu"), d.negative ? "-" : "", (unsigned)deg, (unsigned long)micro);
}

void telemetryFormatTimestamp(const GnssFix &f, char *out, size_t outSize) {
  snprintf_P(out, outSize, PSTR("%04u-%02u-%02uT%02u:%02u:%02uZ"),
             (unsigned)f.year, (unsigned)f.month, (unsigned)f.day,
             (unsigned)f.hour, (unsigned)f.minute, (unsigned)f.second);
}

static bool degreesInRange(const RawDegrees &d, uint16_t maxDeg) {
  return d.deg < maxDeg || (d.deg == maxDeg && d.billionths == 0);
}

static bool timeIsPlausible(const GnssFix &f) {
  return f.year >= GPS_MIN_VALID_YEAR && f.year <= 2099 &&
         f.month >= 1 && f.month <= 12 &&
         f.day   >= 1 && f.day   <= 31 &&
         f.hour <= 23 && f.minute <= 59 && f.second <= 59;
}

TelemetryStatus telemetryBuild(const GnssFix &f, uint32_t sequence,
                               char *buf, size_t bufSize, uint16_t *outLen) {
  if (outLen) *outLen = 0;
  if (bufSize) buf[0] = '\0';

  if (!f.valid && f.year == 0) return TELEMETRY_ERR_NO_FIX;
  if (!degreesInRange(f.lat, 90) || !degreesInRange(f.lng, 180)) return TELEMETRY_ERR_RANGE;
  if (f.lat.deg == 0 && f.lat.billionths == 0 && f.lng.deg == 0 && f.lng.billionths == 0)
    return f.valid ? TELEMETRY_ERR_RANGE : TELEMETRY_ERR_NO_FIX;  /* "null island" = receiver artefact or uninitialized */
  if (!timeIsPlausible(f)) return f.valid ? TELEMETRY_ERR_TIME : TELEMETRY_ERR_NO_FIX;

  char lat[14], lng[14], spd[10], hdg[10], ts[22];
  telemetryFormatDegrees(f.lat, lat, sizeof(lat));
  telemetryFormatDegrees(f.lng, lng, sizeof(lng));
  telemetryFormatTimestamp(f, ts, sizeof(ts));

  /* Clamp to backend TelemetryInboundSchema ranges: speed 0..200, heading 0..360.
   * On GPS loss (f.valid == false), report speed 0.00 so stale buses never appear moving. */
  float speed = (f.valid && f.speedValid) ? f.speedKmph : 0.0f;
  if (!(speed >= 0.0f)) speed = 0.0f;                      /* also catches NaN */
  else if (speed > 200.0f) speed = 200.0f;
  dtostrf(speed, 1, 2, spd);

  float heading = f.headingValid ? f.headingDeg : 0.0f;
  if (!(heading >= 0.0f)) heading = 0.0f;                  /* also catches NaN */
  else if (heading > 360.0f) heading = 360.0f;
  dtostrf(heading, 1, 2, hdg);

  int n = snprintf_P(buf, bufSize,
      PSTR("{\"schema_version\":%d,"
           "\"bus_id\":\"" BUS_ID "\","
           "\"device_id\":\"" DEVICE_ID "\","
           "\"sequence\":%lu,"
           "\"latitude\":%s,"
           "\"longitude\":%s,"
           "\"speed_kmh\":%s,"
           "\"heading_deg\":%s,"
           "\"gps_valid\":%s,"
           "\"fix_time\":\"%s\""),
      (int)TELEMETRY_SCHEMA_VERSION, (unsigned long)sequence,
      lat, lng, spd, hdg, f.valid ? "true" : "false", ts);

  if (n <= 0 || (size_t)n >= bufSize) {
    if (bufSize) buf[0] = '\0';
    return TELEMETRY_ERR_BUFFER;
  }

  if (f.satsValid) {
    const int s = snprintf_P(buf + n, bufSize - (size_t)n, PSTR(",\"satellites\":%u"), (unsigned)f.satellites);
    if (s <= 0 || (size_t)(n + s) >= bufSize) {
      buf[0] = '\0';
      return TELEMETRY_ERR_BUFFER;
    }
    n += s;
  }

  if (f.hdopValid && f.hdop >= 0.0f && f.hdop < 100.0f) {
    char hdopStr[10];
    dtostrf(f.hdop, 1, 2, hdopStr);
    const int h = snprintf_P(buf + n, bufSize - (size_t)n, PSTR(",\"hdop\":%s"), hdopStr);
    if (h <= 0 || (size_t)(n + h) >= bufSize) {
      buf[0] = '\0';
      return TELEMETRY_ERR_BUFFER;
    }
    n += h;
  }

  if ((size_t)(n + 2) > bufSize) {
    buf[0] = '\0';
    return TELEMETRY_ERR_BUFFER;
  }
  buf[n++] = '}';
  buf[n]   = '\0';

  if (outLen) *outLen = (uint16_t)n;
  return TELEMETRY_OK;
}

const __FlashStringHelper *telemetryStatusName(TelemetryStatus s) {
  switch (s) {
    case TELEMETRY_OK:         return F("OK");
    case TELEMETRY_ERR_NO_FIX: return F("NO_FIX");
    case TELEMETRY_ERR_RANGE:  return F("RANGE");
    case TELEMETRY_ERR_TIME:   return F("TIME");
    default:                   return F("BUFFER");
  }
}

/* ---------------------------------------------------------------------- */
#if TEST_MODE == 4
static GnssFix vec(uint16_t latDeg, uint32_t latB, bool latNeg,
                   uint16_t lngDeg, uint32_t lngB, bool lngNeg, uint16_t year) {
  GnssFix f;
  f.valid = true;
  f.lat.deg = latDeg; f.lat.billionths = latB; f.lat.negative = latNeg;
  f.lng.deg = lngDeg; f.lng.billionths = lngB; f.lng.negative = lngNeg;
  f.speedKmph = 32.5f; f.speedValid = true;
  f.headingDeg = 135.0f; f.headingValid = true;
  f.satellites = 0; f.satsValid = false;
  f.hdop = 0.0f; f.hdopValid = false;
  f.year = year; f.month = 12; f.day = 8; f.hour = 10; f.minute = 30; f.second = 0;
  f.dateVal = 81226; f.timeVal = 10300000UL; f.capturedMs = 0;
  return f;
}

static void check(const __FlashStringHelper *name, bool pass) {
  DBG_PRINT(pass ? F("PASS  ") : F("FAIL  "));
  DBG_PRINTLN(name);
}

void telemetrySelfTest() {
  char buf[JSON_BUFFER_SIZE];
  uint16_t len = 0;

  DBG_PRINTLN(F("---- Telemetry self-test (MQTT schema v1) ----"));

  GnssFix good = vec(13, 82700000UL, false, 80, 270700000UL, false, 2026);
  TelemetryStatus s = telemetryBuild(good, 1, buf, sizeof(buf), &len);
  DBG_PRINTLN(buf);
  check(F("valid reading accepted"), s == TELEMETRY_OK);
  check(F("exact MQTT JSON match"), strcmp_P(buf, PSTR(
      "{\"schema_version\":1,\"bus_id\":\"" BUS_ID "\",\"device_id\":\"" DEVICE_ID "\","
      "\"sequence\":1,\"latitude\":13.082700,\"longitude\":80.270700,"
      "\"speed_kmh\":32.50,\"heading_deg\":135.00,\"gps_valid\":true,"
      "\"fix_time\":\"2026-12-08T10:30:00Z\"}")) == 0);
  check(F("reported length == strlen"), len == strlen(buf));

  GnssFix south = vec(33, 868800000UL, true, 151, 209300000UL, false, 2026);
  s = telemetryBuild(south, 2, buf, sizeof(buf), &len);
  check(F("southern hemisphere sign"), s == TELEMETRY_OK && strstr_P(buf, PSTR("\"latitude\":-33.868800")) != NULL);

  GnssFix carry = vec(13, 999999600UL, false, 80, 0, false, 2026);
  s = telemetryBuild(carry, 3, buf, sizeof(buf), &len);
  check(F("rounding carry 13.9999996 -> 14.000000"), s == TELEMETRY_OK && strstr_P(buf, PSTR("\"latitude\":14.000000")) != NULL);

  GnssFix withOpt = good;
  withOpt.satsValid = true; withOpt.satellites = 9;
  withOpt.hdopValid = true; withOpt.hdop = 1.15f;
  s = telemetryBuild(withOpt, 4, buf, sizeof(buf), &len);
  check(F("optional satellites+hdop"), s == TELEMETRY_OK &&
        strstr_P(buf, PSTR("\"satellites\":9,\"hdop\":1.15}")) != NULL);

  GnssFix badLat = vec(91, 0, false, 80, 0, false, 2026);
  check(F("lat > 90 rejected"), telemetryBuild(badLat, 5, buf, sizeof(buf), &len) == TELEMETRY_ERR_RANGE && buf[0] == '\0');

  GnssFix badLng = vec(13, 0, false, 181, 0, false, 2026);
  check(F("lon > 180 rejected"), telemetryBuild(badLng, 6, buf, sizeof(buf), &len) == TELEMETRY_ERR_RANGE);

  GnssFix island = vec(0, 0, false, 0, 0, false, 2026);
  check(F("0,0 rejected"), telemetryBuild(island, 7, buf, sizeof(buf), &len) == TELEMETRY_ERR_RANGE);

  GnssFix noFix = good; noFix.valid = false; noFix.year = 0;
  check(F("no-fix rejected"), telemetryBuild(noFix, 8, buf, sizeof(buf), &len) == TELEMETRY_ERR_NO_FIX);

  GnssFix gpsLost = good; gpsLost.valid = false; gpsLost.speedKmph = 45.0f;
  s = telemetryBuild(gpsLost, 8, buf, sizeof(buf), &len);
  check(F("gps-loss heartbeat valid=false"), s == TELEMETRY_OK &&
        strstr_P(buf, PSTR("\"gps_valid\":false")) != NULL &&
        strstr_P(buf, PSTR("\"speed_kmh\":0.00")) != NULL);
  check(F("gps-loss preserves last fix"), s == TELEMETRY_OK &&
        strstr_P(buf, PSTR("\"latitude\":13.082700,\"longitude\":80.270700")) != NULL &&
        strstr_P(buf, PSTR("\"fix_time\":\"2026-12-08T10:30:00Z\"")) != NULL);

  GnssFix oldDate = vec(13, 82700000UL, false, 80, 270700000UL, false, 1980);
  check(F("implausible year rejected"), telemetryBuild(oldDate, 9, buf, sizeof(buf), &len) == TELEMETRY_ERR_TIME);

  char tiny[40];
  check(F("small buffer rejected"), telemetryBuild(good, 10, tiny, sizeof(tiny), &len) == TELEMETRY_ERR_BUFFER && tiny[0] == '\0');

  DBG_PRINTLN(F("---- end self-test ----"));
}
#endif
