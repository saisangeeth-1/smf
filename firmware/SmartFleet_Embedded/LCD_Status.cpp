/*
 * LCD_Status.cpp
 * Library: "LiquidCrystal I2C" by Frank de Brabander (uses lcd.init()).
 */
#include "LCD_Status.h"
#include "Config.h"
#include "Debug.h"
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <avr/pgmspace.h>
#include <string.h>

static LiquidCrystal_I2C lcd(LCD_I2C_ADDR, LCD_COLUMNS, LCD_ROWS);
static bool available = false;
static char cache[LCD_ROWS][LCD_COLUMNS + 1];       /* what is on the glass now */

static const char T_SMARTFLEET[]   PROGMEM = "SMARTFLEET";
static const char T_INIT[]         PROGMEM = "INITIALIZING";
static const char T_GPS_SEARCH[]   PROGMEM = "GPS: SEARCHING";
static const char T_GPS_FIXED[]    PROGMEM = "GPS: FIXED";
static const char T_GPS_NODATA[]   PROGMEM = "GPS: NO DATA";
static const char T_LTE_CONN[]     PROGMEM = "LTE: CONNECTING";
static const char T_LTE_OK[]       PROGMEM = "MQTT: CONNECTED";
static const char T_LTE_OFF[]      PROGMEM = "LTE: OFFLINE";
static const char T_LTE_DIS[]      PROGMEM = "LTE: NO SIM";
static const char T_USB_MQTT[]     PROGMEM = "USB: MQTT READY";
static const char T_DATA_SENT[]    PROGMEM = "DATA: SENT";
static const char T_DATA_FAIL[]    PROGMEM = "DATA: FAILED";

/* Writes one padded row, but only if it differs from what is displayed. */
static void printRow(uint8_t row, PGM_P text) {
  char line[LCD_COLUMNS + 1];
  uint8_t i = 0;
  for (; i < LCD_COLUMNS; i++) {
    const char c = (char)pgm_read_byte(text + i);
    if (!c) break;
    line[i] = c;
  }
  for (; i < LCD_COLUMNS; i++) line[i] = ' ';
  line[LCD_COLUMNS] = '\0';

  if (strcmp(line, cache[row]) == 0) return;
  strcpy(cache[row], line);
  lcd.setCursor(0, row);
  lcd.print(line);
}

bool lcdBegin() {
  Wire.begin();
  Wire.beginTransmission(LCD_I2C_ADDR);
  if (Wire.endTransmission() != 0) {
    available = false;
    DBG_PRINTLN(F("LCD: no device at configured I2C address (try 0x3F)"));
    return false;
  }
  lcd.init();
  Wire.setClock(LCD_I2C_CLOCK);       /* init() resets the bus clock; set it after */
  lcd.backlight();
  lcd.clear();
  cache[0][0] = cache[1][0] = '\0';
  available = true;
  DBG_PRINTLN(F("LCD: initialised"));
  return true;
}

bool lcdIsAvailable() { return available; }

void lcdShowSplash() {
  if (!available) return;
  printRow(0, T_SMARTFLEET);
  printRow(1, T_INIT);
}

void lcdShowStatus(LcdGpsText g, LcdLinkText l) {
  if (!available) return;

  switch (g) {
    case LCD_GPS_FIXED:   printRow(0, T_GPS_FIXED);  break;
    case LCD_GPS_NO_DATA: printRow(0, T_GPS_NODATA); break;
    default:              printRow(0, T_GPS_SEARCH); break;
  }
  switch (l) {
    case LCD_LTE_CONNECTING: printRow(1, T_LTE_CONN);  break;
    case LCD_LTE_CONNECTED:  printRow(1, T_LTE_OK);    break;
    case LCD_LTE_OFFLINE:    printRow(1, T_LTE_OFF);   break;
    case LCD_LTE_DISABLED:   printRow(1, T_LTE_DIS);   break;
    case LCD_USB_MQTT:       printRow(1, T_USB_MQTT);  break;
    case LCD_DATA_SENT:      printRow(1, T_DATA_SENT); break;
    default:                 printRow(1, T_DATA_FAIL); break;
  }
}
