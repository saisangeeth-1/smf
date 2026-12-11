/*
 * LteModem.h - SIMCom A7672S cellular modem driver (hardware UART D0/D1)
 *
 * Responsibilities: non-blocking AT command engine, baud negotiation, SIM check,
 * network time sync (NITZ), cellular registration, signal quality, PDP/APN
 * activation, and mandatory TLS 1.2 context configuration.
 */
#ifndef LTE_MODEM_H
#define LTE_MODEM_H

#include <Arduino.h>

enum LteError : uint8_t {
  LTE_ERR_NONE = 0,
  LTE_ERR_DISABLED,
  LTE_ERR_NOT_CONFIGURED,     /* missing endpoint, credentials or APN */
  LTE_ERR_NO_RESPONSE,        /* modem silent / wrong baud / VDD_IN_UART / not powered */
  LTE_ERR_BAUD,
  LTE_ERR_SIM,                /* no SIM / PIN lock */
  LTE_ERR_NO_NETWORK,         /* not registered within LTE_REG_TIMEOUT_MS */
  LTE_ERR_NETWORK_LOST,       /* registration lost while running */
  LTE_ERR_NO_ATTACH,
  LTE_ERR_PDP,                /* CGDCONT / CGACT failed */
  LTE_ERR_TLS_CONFIG,         /* CSSLCFG / missing CA cert in modem flash */
  LTE_ERR_MQTT_START,
  LTE_ERR_MQTT_CONNECT,
  LTE_ERR_MQTT_TOPIC,
  LTE_ERR_MQTT_PAYLOAD,
  LTE_ERR_MQTT_PUB,
  LTE_ERR_MQTT_TIMEOUT
};

enum LteLink : uint8_t {
  LTE_LINK_DISABLED = 0,
  LTE_LINK_CONNECTING,
  LTE_LINK_UP,
  LTE_LINK_DOWN
};

enum LteStage : uint8_t {
  LTE_STAGE_BOOT = 0,
  LTE_STAGE_PROBE,
  LTE_STAGE_SIM,
  LTE_STAGE_REG,
  LTE_STAGE_PDP,
  LTE_STAGE_CERT,
  LTE_STAGE_MQTT
};

/* Shared AT command engine types for MqttTransport */
typedef void (*AtWriter)();
enum CmdKind   : uint8_t { K_OK, K_PROMPT, K_URC };
enum CmdResult : uint8_t { R_PENDING, R_OK, R_ERROR, R_TIMEOUT };

void lteBegin();
void lteService();

bool     lteConfigured();
bool     lteModemIsNetReady();
bool     lteMqttCanUseAt();
void     lteSetTransportReady();
void     lteReportError(LteError e, bool triggerReinit);
void     lteReportErrorDetail(LteError e, int16_t detail, bool triggerReinit);
LteLink  lteLinkState();
LteStage lteCurrentStage();
LteError lteLastError();
int16_t  lteLastErrorDetail();
int8_t   lteSignalCsq();
int8_t   lteLastRegStat();
bool     lteHasIp();

bool lteWantsGnssPaused();
bool lteExchangeInFlight();

/* AT engine primitives exposed for MqttTransport */
bool        lteAtActive();
void        lteAtStart(CmdKind kind, uint16_t timeoutMs, PGM_P prefix, bool fresh, bool slow);
CmdResult   lteAtPoll();
CmdResult   lteAtRun(AtWriter w, CmdKind kind, uint16_t timeoutMs, PGM_P prefix, bool slow);
bool        lteAtRespCaptured();
const char *lteAtRespLine();
long        lteAtParseField(const char *s, uint8_t n);
void        lteUartPrintFlash(const __FlashStringHelper *s);
void        lteUartPrintStr(const char *s);
void        lteUartPrintUInt(uint32_t v);
void        lteUartWriteChar(char c);
int         lteUartAvailable();
int         lteUartRead();
int         lteUartAvailableForWrite();
uint16_t    lteUartWriteBytes(const uint8_t *buf, uint16_t len);
void        ltePollConnLostUrc();
bool        lteTakeConnLostUrc();

const __FlashStringHelper *lteStateName();
const __FlashStringHelper *lteErrorName(LteError e);

#endif /* LTE_MODEM_H */
