/*
 * MqttTransport.cpp - SIMCom A7672S AT+CMQTT* QoS 1 transport (and USB bridge)
 *
 * Verified against SIMCom A76XX Series MQTT(S) Application Note:
 *   - AT+CMQTTSTART -> +CMQTTSTART: 0
 *   - AT+CMQTTACCQ=0,"<id>",<server_type> (0=TCP, 1=SSL/TLS)
 *   - AT+CMQTTSSLCFG=0,<ssl_ctx> (when SSL/TLS enabled)
 *   - AT+CMQTTCONNECT=0,"tcp://<host>:<port>",<keepalive>,<clean>,"<user>","<pass>"
 *     (SIMCom A76xx expects "tcp://" in the URL even for SSL/TLS connections
 *      when server_type=1 and AT+CMQTTSSLCFG are set)
 *   - AT+CMQTTTOPIC=0,<len> (wait '>') -> send topic -> OK
 *   - AT+CMQTTPAYLOAD=0,<len> (wait '>') -> send payload -> OK
 *   - AT+CMQTTPUB=0,1,<timeout> -> +CMQTTPUB: 0,0
 */
#include "MqttTransport.h"
#include <avr/pgmspace.h>
#include "Config.h"
#include "Debug.h"
#include "LteModem.h"
#include <avr/pgmspace.h>

enum MqttState : uint8_t {
  MT_IDLE = 0,
  MT_CLEAN,
  MT_START,
  MT_ACCQ,
  MT_SSLCFG,
  MT_CONN,
  MT_CONN_URC,
  MT_CONNECTED,
  MT_TOPIC_REQ,
  MT_TOPIC_SEND,
  MT_PAY_REQ,
  MT_PAY_SEND,
  MT_PUB,
  MT_PUB_DONE
};

#if LTE_ENABLED
static const char kMQTTSTART[] PROGMEM = "+CMQTTSTART:";
static const char kMQTTCONN[]  PROGMEM = "+CMQTTCONNECT:";
static const char kMQTTPUB[]   PROGMEM = "+CMQTTPUB:";

static void w_disc()  { lteUartPrintFlash(F("AT+CMQTTDISC=0,60\r")); }
static void w_rel()   { lteUartPrintFlash(F("AT+CMQTTREL=0\r")); }
static void w_stop()  { lteUartPrintFlash(F("AT+CMQTTSTOP\r")); }
static void w_start() { lteUartPrintFlash(F("AT+CMQTTSTART\r")); }

static void w_accq() {
  lteUartPrintFlash(F("AT+CMQTTACCQ=0,\"" MQTT_CLIENT_ID "\","));
  lteUartWriteChar('1');
  lteUartWriteChar('\r');
}

static void w_sslcfg() {
  lteUartPrintFlash(F("AT+CMQTTSSLCFG=0,"));
  lteUartPrintUInt((uint32_t)LTE_SSL_CTX);
  lteUartWriteChar('\r');
}

static void w_connect() {
  /* SIMCom A76xx requires tcp:// even when SSL/TLS (server_type=1) is enabled */
  lteUartPrintFlash(F("AT+CMQTTCONNECT=0,\"tcp://" MQTT_HOST ":"));
  lteUartPrintUInt((uint32_t)MQTT_PORT);
  lteUartPrintFlash(F("\","));
  lteUartPrintUInt((uint32_t)MQTT_KEEPALIVE_S);
  lteUartPrintFlash(F(",1"));
  if (MQTT_USER[0] != '\0') {
    lteUartPrintFlash(F(",\"" MQTT_USER "\",\"" MQTT_PASSWORD "\""));
  }
  lteUartWriteChar('\r');
}

static void w_topic_req() {
  lteUartPrintFlash(F("AT+CMQTTTOPIC=0,"));
  lteUartPrintUInt((uint32_t)(sizeof(MQTT_TOPIC) - 1));
  lteUartWriteChar('\r');
}

static void w_pub() {
  lteUartPrintFlash(F("AT+CMQTTPUB=0,"));
  lteUartPrintUInt((uint32_t)MQTT_QOS);
  lteUartWriteChar(',');
  lteUartPrintUInt((uint32_t)MQTT_PUB_TIMEOUT_S);
  lteUartWriteChar('\r');
}
#endif

static MqttState   mt = MT_IDLE;
static uint8_t     sub = 0;
#if LTE_ENABLED
static uint8_t connTries;
static uint32_t connWaitUntil;
static const char *txJson = nullptr;
static uint16_t txLen, txOffset;
#else
static uint32_t bridgeSequence, bridgeDeadline;
static char bridgeLine[24];
static uint8_t bridgeLength;
static bool bridgeOverflow;
#endif
static bool txPending;
static bool        txDone = false, txOk = false, outcomeOk = false;
static int16_t     pubResult = -1;

static void go(MqttState s) {
  mt = s;
  sub = 0;
#if DEBUG_MODE != 0 && LTE_ENABLED
  DBG_PRINT(F("MQTT> ")); DBG_PRINTLN(mqttStateName());
#endif
}

static void finishPublish(bool ok) {
  if (!txPending) return;
  txPending = false;
  txOk = ok;
  txDone = true;
#if LTE_ENABLED
  txJson = nullptr;
#endif
}

void mqttBegin() {
  mt = MT_IDLE;
  sub = 0;
  txPending = txDone = txOk = outcomeOk = false;
  pubResult = -1;
}

bool mqttIsConnected() {
  if (txPending || txDone) return false;
#if LTE_ENABLED
  return mt == MT_CONNECTED && lteMqttCanUseAt() && !lteAtActive();
#else
  return true;
#endif
}

bool mqttIsPublishing() { return txPending; }

int16_t mqttLastPubResult() { return pubResult; }

bool mqttPublish(const char *json, uint16_t len, uint32_t sequence) {
  if (!mqttIsConnected() || !json || len == 0 || len >= JSON_BUFFER_SIZE) return false;
  txPending = true;
  pubResult = -1;
#if LTE_ENABLED
  (void)sequence;
  txJson = json;
  txLen = len;
  txOffset = 0;
  outcomeOk = false;
  go(MT_TOPIC_REQ);
#else
  bridgeSequence = sequence;
  Serial.print(F("MQTT_PUB " MQTT_TOPIC " "));
  Serial.write(reinterpret_cast<const uint8_t *>(json), len);
  Serial.println();
  bridgeDeadline = millis() + USB_BRIDGE_ACK_TIMEOUT_MS;
#endif
  return true;
}

bool mqttPollPublish(bool *ok) {
  if (!txDone) return false;
  txDone = false;
  if (ok) *ok = txOk;
  return true;
}

#if !LTE_ENABLED
static void handleBridgeLine() {
  const char *digits;
  const bool ack = strncmp_P(bridgeLine, PSTR("BRIDGE_ACK "), 11) == 0;
  if (ack) digits = bridgeLine + 11;
  else if (strncmp_P(bridgeLine, PSTR("BRIDGE_NACK "), 12) == 0) digits = bridgeLine + 12;
  else return;

  uint32_t value = 0;
  if (*digits == '\0') return;
  for (; *digits; ++digits) {
    if (*digits < '0' || *digits > '9') return;
    const uint8_t digit = *digits - '0';
    if (value > UINT32_MAX / 10 || (value == UINT32_MAX / 10 && digit > UINT32_MAX % 10)) return;
    value = value * 10 + digit;
  }
  if (txPending && value == bridgeSequence) {
    pubResult = ack ? 0 : 1;
    finishPublish(ack);
  }
}

static void serviceBridge() {
  if (txPending && (int32_t)(millis() - bridgeDeadline) >= 0) finishPublish(false);
  // Limit parser work per loop so continuous malformed traffic cannot starve GNSS.
  for (uint8_t remaining = 64; remaining && Serial.available(); --remaining) {
    const char c = (char)Serial.read();
    if (c == '\n') {
      if (bridgeLength && bridgeLine[bridgeLength - 1] == '\r') --bridgeLength;
      bridgeLine[bridgeLength] = '\0';
      if (!bridgeOverflow) handleBridgeLine();
      bridgeLength = 0;
      bridgeOverflow = false;
    } else if (c != '\0' && bridgeLength < sizeof(bridgeLine) - 1) {
      bridgeLine[bridgeLength++] = c;
    } else {
      bridgeOverflow = true;
    }
  }
}
#endif

void mqttService() {
#if LTE_ENABLED
  if (!lteModemIsNetReady()) {
    finishPublish(false);
    mt = MT_IDLE;
    return;
  }
  // Registration and signal monitoring hold the UART across the full pass.
  if (!lteMqttCanUseAt()) return;
  if (mt == MT_CONNECTED) ltePollConnLostUrc();
  if (lteTakeConnLostUrc()) {
    finishPublish(false);
    lteReportError(LTE_ERR_MQTT_CONNECT, true);
    mt = MT_IDLE;
    return;
  }

  CmdResult r;
  switch (mt) {
  case MT_IDLE:
    if (lteConfigured()) go(MT_CLEAN);
    else lteReportError(LTE_ERR_NOT_CONFIGURED, false);
    break;

  case MT_CLEAN: {
    AtWriter w = (sub == 0) ? w_disc : (sub == 1 ? w_rel : w_stop);
    r = lteAtRun(w, K_OK, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (++sub >= 3) go(MT_START);
    break;
  }

  case MT_START:
    connTries = 0;
    r = lteAtRun(w_start, K_URC, 15000, kMQTTSTART, true);
    if (r == R_PENDING) break;
    if (r == R_OK && lteAtParseField(lteAtRespLine(), 0) == 0) go(MT_ACCQ);
    else { lteReportError(LTE_ERR_MQTT_START, true); mt = MT_IDLE; }
    break;

  case MT_ACCQ:
    r = lteAtRun(w_accq, K_OK, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (r != R_OK) { lteReportErrorDetail(LTE_ERR_MQTT_CONNECT, -1, true); mt = MT_IDLE; break; }
    go(MT_SSLCFG);
    break;

  case MT_SSLCFG:
    r = lteAtRun(w_sslcfg, K_OK, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (r != R_OK) { lteReportError(LTE_ERR_TLS_CONFIG, true); mt = MT_IDLE; break; }
    go(MT_CONN);
    break;

  case MT_CONN:
    /* Use K_URC directly: completes on "+CMQTTCONNECT: 0,<code>" regardless
     * of whether the firmware sends OK before, after, or omits trailing OK. */
    r = lteAtRun(w_connect, K_URC, LTE_MQTT_ACTION_TIMEOUT_MS, kMQTTCONN, false);
    if (r == R_PENDING) break;
    if (r == R_OK && lteAtRespCaptured()) {
      const long code = lteAtParseField(lteAtRespLine(), 0) == 0
                            ? lteAtParseField(lteAtRespLine(), 1) : -1;
      if (code == 0) {
        connTries = 0;
        lteSetTransportReady();
        go(MT_CONNECTED);
      } else if (code == 3 && connTries < 2) {
        connTries++;
        connWaitUntil = millis() + 2500UL;
        go(MT_CONN_URC);
      } else {
        lteReportErrorDetail(LTE_ERR_MQTT_CONNECT, (int16_t)code, true);
        mt = MT_IDLE;
      }
    } else {
      lteReportErrorDetail(LTE_ERR_MQTT_CONNECT, (r == R_TIMEOUT) ? -3 : -2, true);
      mt = MT_IDLE;
    }
    break;

  case MT_CONN_URC:
    if ((int32_t)(millis() - connWaitUntil) >= 0) {
      go(MT_CONN);
    }
    break;

  case MT_CONNECTED:
    break;

  case MT_TOPIC_REQ:
    r = lteAtRun(w_topic_req, K_PROMPT, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (r == R_OK) go(MT_TOPIC_SEND);
    else { lteReportError(LTE_ERR_MQTT_TOPIC, false); outcomeOk = false; go(MT_PUB_DONE); }
    break;

  case MT_TOPIC_SEND:
    if (!lteAtActive()) {
      lteAtStart(K_OK, 3000, nullptr, true, false);
      lteUartPrintFlash(F(MQTT_TOPIC));
    }
    r = lteAtPoll();
    if (r == R_PENDING) break;
    if (r == R_OK) go(MT_PAY_REQ);
    else { lteReportError(LTE_ERR_MQTT_TOPIC, false); outcomeOk = false; go(MT_PUB_DONE); }
    break;

  case MT_PAY_REQ: {
    struct W { static void f() {
      lteUartPrintFlash(F("AT+CMQTTPAYLOAD=0,")); lteUartPrintUInt(txLen); lteUartWriteChar('\r'); } };
    r = lteAtRun(W::f, K_PROMPT, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (r == R_OK) { txOffset = 0; go(MT_PAY_SEND); }
    else { lteReportError(LTE_ERR_MQTT_PAYLOAD, false); outcomeOk = false; go(MT_PUB_DONE); }
    break;
  }

  case MT_PAY_SEND:
    if (!lteAtActive()) lteAtStart(K_OK, 5000, nullptr, true, false);
    if (txOffset < txLen) {
      const int room = lteUartAvailableForWrite();
      if (room > 0) {
        uint16_t n = txLen - txOffset;
        if (n > (uint16_t)room) n = (uint16_t)room;
        lteUartWriteBytes((const uint8_t *)txJson + txOffset, n);
        txOffset += n;
      }
    }
    r = lteAtPoll();
    if (r == R_PENDING) break;
    if (r == R_OK && txOffset >= txLen) go(MT_PUB);
    else { lteReportError(LTE_ERR_MQTT_PAYLOAD, false); outcomeOk = false; go(MT_PUB_DONE); }
    break;

  case MT_PUB:
    r = lteAtRun(w_pub, K_URC, LTE_MQTT_ACTION_TIMEOUT_MS, kMQTTPUB, false);
    if (r == R_PENDING) break;
    if (r == R_OK && lteAtRespCaptured()) {
      const long code = lteAtParseField(lteAtRespLine(), 0) == 0
                            ? lteAtParseField(lteAtRespLine(), 1) : -1;
      pubResult = (int16_t)code;
      outcomeOk = (code == 0);
      if (!outcomeOk) lteReportError(LTE_ERR_MQTT_PUB, false);
      go(MT_PUB_DONE);
    } else {
      lteReportError(r == R_TIMEOUT ? LTE_ERR_MQTT_TIMEOUT : LTE_ERR_MQTT_PUB, false);
      outcomeOk = false;
      go(MT_PUB_DONE);
    }
    break;

  case MT_PUB_DONE:
    finishPublish(outcomeOk);
    if (outcomeOk) {
      go(MT_CONNECTED);
    } else {
      // A timed out prompt could leave the modem waiting for topic/payload bytes.
      lteReportError(lteLastError(), true);
      mt = MT_IDLE;
    }
    break;
  }
#else
  serviceBridge();
#endif
}

const __FlashStringHelper *mqttStateName() {
  switch (mt) {
    case MT_IDLE:       return F("IDLE");
    case MT_CLEAN:      return F("CLEAN");
    case MT_START:      return F("START");
    case MT_ACCQ:       return F("ACCQ");
    case MT_SSLCFG:     return F("TLS_BIND");
    case MT_CONN:       return F("CONNECT");
    case MT_CONN_URC:   return F("CONN_WAIT");
    case MT_CONNECTED:  return F("CONNECTED");
    case MT_TOPIC_REQ:  return F("TOPIC_REQ");
    case MT_TOPIC_SEND: return F("TOPIC_SEND");
    case MT_PAY_REQ:    return F("PAY_REQ");
    case MT_PAY_SEND:   return F("PAY_SEND");
    case MT_PUB:        return F("PUB");
    case MT_PUB_DONE:   return F("PUB_DONE");
    default:            return F("?");
  }
}
