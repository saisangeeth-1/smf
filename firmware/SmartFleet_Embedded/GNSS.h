/*
 * GNSS.h - u-blox NEO-6M (GY-GPS6MV2) receiver interface
 *
 * Responsibilities: SoftwareSerial reception, NMEA parsing (TinyGPSPlus),
 * baud detection, fix validation, and immutable snapshots of a reading.
 */
#ifndef GNSS_H
#define GNSS_H

#include <Arduino.h>
#include <TinyGPSPlus.h>

/* One complete, self-consistent GNSS reading. Copied out of the parser so it
 * survives while newer sentences keep arriving (retry / retention logic). */
struct GnssFix {
  bool       valid;          /* true only if produced by gnssSnapshot() */
  RawDegrees lat;            /* exact degrees + billionths, avoids 32-bit float loss */
  RawDegrees lng;
  float      speedKmph;
  bool       speedValid;
  float      headingDeg;
  bool       headingValid;
  uint8_t    satellites;
  bool       satsValid;
  float      hdop;
  bool       hdopValid;
  uint16_t   year;
  uint8_t    month, day, hour, minute, second;
  uint32_t   dateVal;        /* TinyGPS ddmmyy, used for duplicate detection */
  uint32_t   timeVal;        /* TinyGPS hhmmsscc */
  uint32_t   capturedMs;     /* millis() when captured */
};

enum GnssDisplayState : uint8_t {
  GNSS_DISP_NO_DATA = 0,     /* no valid NMEA sentences recently */
  GNSS_DISP_SEARCHING,       /* NMEA flowing, no valid fix */
  GNSS_DISP_FIXED
};

enum GnssInitResult : uint8_t {
  GNSS_INIT_OK_DEFAULT_BAUD = 0,   /* NMEA found at GNSS_BAUD (9600) */
  GNSS_INIT_OK_OTHER_BAUD,         /* module had been set to another rate; auto-detected */
  GNSS_INIT_NO_NMEA                /* wiring/power problem - see TESTING_GUIDE Test 2 */
};

/* Blocking bring-up (2.5 s normally, setup() only). idleHook is called while
 * waiting so LEDs etc. keep running; may be nullptr. */
GnssInitResult gnssBegin(void (*idleHook)());

/* Call every loop(): drains the SoftwareSerial buffer into TinyGPSPlus. */
void gnssService();

/* Stop/restart GNSS reception (used to protect modem replies on the UNO). */
void gnssPause(bool pause);

bool gnssHasFix();                         /* valid AND recent */
bool gnssSnapshot(GnssFix &out);           /* false if no valid, recent, complete fix */
bool gnssSameEpoch(const GnssFix &a, const GnssFix &b);
GnssDisplayState gnssDisplayState();

TinyGPSPlus &gnssParser();                 /* for diagnostics/tests only */

#endif /* GNSS_H */
