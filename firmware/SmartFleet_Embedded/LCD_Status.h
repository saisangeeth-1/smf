/*
 * LCD_Status.h - 16x2 I2C LCD status display (LiquidCrystal_I2C)
 *
 * Only rows whose text actually changed are rewritten, so there is no
 * flicker and I2C traffic stays minimal.
 */
#ifndef LCD_STATUS_H
#define LCD_STATUS_H

#include <Arduino.h>

enum LcdGpsText : uint8_t {
  LCD_GPS_SEARCHING = 0,
  LCD_GPS_FIXED,
  LCD_GPS_NO_DATA            /* extra: NMEA not arriving at all */
};

enum LcdLinkText : uint8_t {
  LCD_LTE_CONNECTING = 0,    /* modem/MQTT still connecting */
  LCD_LTE_CONNECTED,
  LCD_LTE_OFFLINE,
  LCD_LTE_DISABLED,          /* LTE off (diagnostic/GPS test mode) */
  LCD_USB_MQTT,              /* USB Serial MQTT bridge active (no SIM) */
  LCD_DATA_SENT,
  LCD_DATA_FAILED            /* link up but the last MQTT publish failed */
};

bool lcdBegin();
bool lcdIsAvailable();

void lcdShowSplash();                                   /* SMARTFLEET / INITIALIZING */
void lcdShowStatus(LcdGpsText gps, LcdLinkText link);

#endif /* LCD_STATUS_H */
