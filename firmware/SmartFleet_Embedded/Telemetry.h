/*
 * Telemetry.h - MQTT JSON payload generation (fixed buffers, no String, no JSON lib)
 *
 * Matches smf-main TelemetryInboundSchema (docs/API-CONTRACT.md v1).
 */
#ifndef TELEMETRY_H
#define TELEMETRY_H

#include <Arduino.h>
#include "Config.h"
#include "GNSS.h"

enum TelemetryStatus : uint8_t {
  TELEMETRY_OK = 0,
  TELEMETRY_ERR_NO_FIX,      /* snapshot not valid */
  TELEMETRY_ERR_RANGE,       /* lat/lon out of range, or exactly 0,0 */
  TELEMETRY_ERR_TIME,        /* implausible date/time */
  TELEMETRY_ERR_BUFFER       /* output buffer too small */
};

/* Builds the MQTT telemetry JSON matching TelemetryInboundSchema.
 * Returns TELEMETRY_OK only for a fully valid reading; on error buf is "". */
TelemetryStatus telemetryBuild(const GnssFix &fix, uint32_t sequence,
                               char *buf, size_t bufSize, uint16_t *outLen);

/* "[-]D.dddddd" with correct rounding; outSize >= 13. */
void telemetryFormatDegrees(const RawDegrees &d, char *out, size_t outSize);

/* "YYYY-MM-DDTHH:MM:SSZ"; outSize >= 21. */
void telemetryFormatTimestamp(const GnssFix &fix, char *out, size_t outSize);

const __FlashStringHelper *telemetryStatusName(TelemetryStatus s);

#if TEST_MODE == 4
void telemetrySelfTest();     /* prints PASS/FAIL lines to the debug port */
#endif

#endif /* TELEMETRY_H */
