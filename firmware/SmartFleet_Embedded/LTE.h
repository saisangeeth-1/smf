/*
 * LTE.h - A7672S modem driver with native MQTT (AT+CMQTT* over hardware UART D0/D1)
 *
 * Non-blocking: lteService() must be called every loop(). The driver is a
 * state machine; no call ever waits for the modem.
 *
 * STATUS OF THE AT SEQUENCE: basic commands (AT, ATE0, AT+CPIN?, AT+CSQ,
 * AT+CEREG?/CGREG?/CREG?, AT+CGATT, AT+CGDCONT) are standard 3GPP/SIMCom
 * commands. The SIMCom A76xx MQTT (AT+CMQTT*) and TLS (AT+CSSLCFG) commands
 * are marked [UNVERIFIED] in LTE.cpp until verified on your A7672S firmware.
 */
#ifndef LTE_H
#define LTE_H

#include <Arduino.h>

enum LteError : uint8_t {
  LTE_ERR_NONE = 0,
  LTE_ERR_DISABLED,
  LTE_ERR_NOT_CONFIGURED,     /* CONFIG_PLACEHOLDERS_REPLACED == 0 or blank LTE_APN */
  LTE_ERR_NO_RESPONSE,        /* modem silent / wrong baud / not powered */
  LTE_ERR_BAUD,
  LTE_ERR_SIM,                /* no SIM / PIN lock */
  LTE_ERR_NO_NETWORK,         /* not registered within LTE_REG_TIMEOUT_MS */
  LTE_ERR_NETWORK_LOST,       /* registration lost while running */
  LTE_ERR_NO_ATTACH,
  LTE_ERR_PDP,
  LTE_ERR_TLS_CONFIG,
  LTE_ERR_MQTT_START,
  LTE_ERR_MQTT_CONNECT,
  LTE_ERR_MQTT_TOPIC,
  LTE_ERR_MQTT_PAYLOAD,
  LTE_ERR_MQTT_PUB,
  LTE_ERR_MQTT_TIMEOUT        /* +CMQTTPUB / +CMQTTCONNECT URC never arrived */
};

enum LteLink : uint8_t {
  LTE_LINK_DISABLED = 0,
  LTE_LINK_CONNECTING,
  LTE_LINK_UP,
  LTE_LINK_DOWN
};

void lteBegin();
void lteService();

LteLink  lteLinkState();
bool     lteReadyForTx();            /* idle, registered, attached, MQTT connected */
LteError lteLastError();
int8_t   lteSignalCsq();             /* 0..31, or -1 unknown */
int16_t  lteLastMqttResult();        /* +CMQTTPUB result code (0 = OK, -1 = none) */

/* Starts one MQTT QoS 1 publish to MQTT_TOPIC. 'json' must stay valid and
 * unchanged until lteTxPoll() reports completion. */
bool lteSendTelemetry(const char *json, uint16_t len);

/* Returns true exactly once per finished publish; *ok = true on +CMQTTPUB: 0,0. */
bool lteTxPoll(bool *ok);

/* True while GNSS reception should be paused to protect a modem reply. */
bool lteWantsGnssPaused();
/* True while an AT exchange is in flight (avoid slow I2C/debug work now). */
bool lteExchangeInFlight();

const __FlashStringHelper *lteStateName();
const __FlashStringHelper *lteErrorName(LteError e);

#endif /* LTE_H */
