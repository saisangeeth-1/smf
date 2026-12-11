/*
 * LCD_Status.h - 16x2 I2C LCD status display (LiquidCrystal_I2C)
 */
#ifndef LCD_STATUS_H
#define LCD_STATUS_H

#include <Arduino.h>

enum LcdGpsText : uint8_t {
  LCD_GPS_SEARCHING = 0,
  LCD_GPS_FIXED,
  LCD_GPS_NO_DATA
};

enum LcdLinkText : uint8_t {
  LCD_LTE_CONNECTING = 0,
  LCD_LTE_PROBE,
  LCD_LTE_SIM,
  LCD_LTE_REG,
  LCD_LTE_PDP,
  LCD_LTE_CERT,
  LCD_LTE_MQTT_CONN,
  LCD_LTE_CONNECTED,
  LCD_LTE_OFFLINE,
  LCD_LTE_DISABLED,
  LCD_USB_MQTT,
  LCD_DATA_SENT,
  LCD_DATA_FAILED,
  LCD_ERR_NO_MODEM,
  LCD_ERR_NO_SIM,
  LCD_ERR_NO_NET,
  LCD_ERR_PDP,
  LCD_ERR_TLS,
  LCD_ERR_MQTT,
  LCD_ERR_NO_CFG
};

bool lcdBegin();
bool lcdIsAvailable();

void lcdShowSplash();
void lcdShowStatus(LcdGpsText gps, LcdLinkText link);
void lcdShowStatusCustom(LcdGpsText gps, const char *row2);

#endif /* LCD_STATUS_H */
