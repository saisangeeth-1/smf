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
static char cache[LCD_ROWS][LCD_COLUMNS + 1];

static const char T_SMARTFLEET[]   PROGMEM = "SMARTFLEET";
static const char T_INIT[]         PROGMEM = "INITIALIZING";
static const char T_GPS_SEARCH[]   PROGMEM = "GPS: SEARCHING";
static const char T_GPS_FIXED[]    PROGMEM = "GPS: FIXED";
static const char T_GPS_NODATA[]   PROGMEM = "GPS: NO DATA";
static const char T_LTE_CONN[]     PROGMEM = "LTE: CONNECTING";
static const char T_LTE_PROBE[]    PROGMEM = "LTE: AT PROBE";
static const char T_LTE_SIM[]      PROGMEM = "LTE: SIM CHECK";
static const char T_LTE_REG[]      PROGMEM = "LTE: REG NET";
static const char T_LTE_PDP[]      PROGMEM = "LTE: PDP APN";
static const char T_LTE_CERT[]     PROGMEM = "LTE: CA CERT";
static const char T_LTE_MQTT[]     PROGMEM = "LTE: MQTT TLS";
static const char T_LTE_OK[]       PROGMEM = "MQTT: CONNECTED";
static const char T_LTE_OFF[]      PROGMEM = "LTE: OFFLINE";
static const char T_LTE_DIS[]      PROGMEM = "LTE: NO SIM";
static const char T_USB_MQTT[]     PROGMEM = "USB: MQTT READY";
static const char T_DATA_SENT[]    PROGMEM = "DATA: SENT";
static const char T_DATA_FAIL[]    PROGMEM = "DATA: FAILED";
static const char T_ERR_MODEM[]    PROGMEM = "ERR: NO MODEM";
static const char T_ERR_SIM[]      PROGMEM = "ERR: NO SIM";
static const char T_ERR_NET[]      PROGMEM = "ERR: NO NET";
static const char T_ERR_PDP[]      PROGMEM = "ERR: APN/PDP";
static const char T_ERR_TLS[]      PROGMEM = "ERR: TLS CERT";
static const char T_ERR_MQTT[]     PROGMEM = "ERR: MQTT CONN";
static const char T_ERR_CFG[]      PROGMEM = "ERR: NO BROKER";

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
#if defined(WIRE_HAS_TIMEOUT)
  Wire.setWireTimeout(25000, true);
#endif
  Wire.beginTransmission(LCD_I2C_ADDR);
  if (Wire.endTransmission() != 0) {
    available = false;
    DBG_PRINTLN(F("LCD: no device at configured I2C address (try 0x3F)"));
    return false;
  }
  lcd.init();
  Wire.setClock(LCD_I2C_CLOCK);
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
  PGM_P msg = T_DATA_FAIL;
  switch (l) {
    case LCD_LTE_CONNECTING: msg = T_LTE_CONN;  break;
    case LCD_LTE_PROBE:      msg = T_LTE_PROBE; break;
    case LCD_LTE_SIM:        msg = T_LTE_SIM;   break;
    case LCD_LTE_REG:        msg = T_LTE_REG;   break;
    case LCD_LTE_PDP:        msg = T_LTE_PDP;   break;
    case LCD_LTE_CERT:       msg = T_LTE_CERT;  break;
    case LCD_LTE_MQTT_CONN:  msg = T_LTE_MQTT;  break;
    case LCD_LTE_CONNECTED:  msg = T_LTE_OK;    break;
    case LCD_LTE_OFFLINE:    msg = T_LTE_OFF;   break;
    case LCD_LTE_DISABLED:   msg = T_LTE_DIS;   break;
    case LCD_USB_MQTT:       msg = T_USB_MQTT;  break;
    case LCD_DATA_SENT:      msg = T_DATA_SENT; break;
    case LCD_ERR_NO_MODEM:   msg = T_ERR_MODEM; break;
    case LCD_ERR_NO_SIM:     msg = T_ERR_SIM;   break;
    case LCD_ERR_NO_NET:     msg = T_ERR_NET;   break;
    case LCD_ERR_PDP:        msg = T_ERR_PDP;   break;
    case LCD_ERR_TLS:        msg = T_ERR_TLS;   break;
    case LCD_ERR_MQTT:       msg = T_ERR_MQTT;  break;
    case LCD_ERR_NO_CFG:     msg = T_ERR_CFG;   break;
    default:                 msg = T_DATA_FAIL; break;
  }
  printRow(1, msg);
}

void lcdShowStatusCustom(LcdGpsText g, const char *row2) {
  if (!available) return;
  switch (g) {
    case LCD_GPS_FIXED:   printRow(0, T_GPS_FIXED);  break;
    case LCD_GPS_NO_DATA: printRow(0, T_GPS_NODATA); break;
    default:              printRow(0, T_GPS_SEARCH); break;
  }
  char line[LCD_COLUMNS + 1];
  uint8_t i = 0;
  for (; i < LCD_COLUMNS && row2[i]; i++) line[i] = row2[i];
  for (; i < LCD_COLUMNS; i++) line[i] = ' ';
  line[LCD_COLUMNS] = '\0';
  if (strcmp(line, cache[1]) == 0) return;
  strcpy(cache[1], line);
  lcd.setCursor(0, 1);
  lcd.print(line);
}
