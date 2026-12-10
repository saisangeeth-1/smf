/*
 * LTE.cpp - A7672S AT-command driver with SIMCom native MQTT (non-blocking)
 *
 * LAYERS
 *   1. Command engine : cmdStart()/cmdPoll()/runCmd() - sends one AT command,
 *                       collects reply lines, matches OK / ERROR / prefix /
 *                       '>' input prompt / URC, enforces a timeout.
 *   2. State machine  : lteService() - bring-up, registration, MQTT session
 *                       setup, monitoring and QoS 1 MQTT publish.
 *
 * VERIFICATION LEVELS
 *   [STD]        Standard 3GPP TS 27.007 / V.250 command.
 *   [UNVERIFIED] SIMCom A76xx-family MQTT (AT+CMQTT*) / TLS / baud commands.
 *                Confirm against your A7672S AT command manual on hardware.
 *
 * SECURITY
 *   - When MQTT_TLS_ENABLED == 1, server certificate verification is mandatory
 *     (authmode 1 + CA cert); there is no code path that turns it off.
 *   - MQTT_PASSWORD is only ever written to the modem UART; it is never logged.
 */
#include "LTE.h"
#include "Config.h"
#include "Debug.h"
#include <avr/pgmspace.h>
#include <string.h>
#include <stdlib.h>

#define MODEM Serial

#if !LTE_ENABLED
#pragma GCC diagnostic ignored "-Wunused-function"
#pragma GCC diagnostic ignored "-Wunused-variable"
#endif
#define TIME_REACHED(now, t) ((int32_t)((now) - (t)) >= 0)

/* ====================================================================== */
/* Command engine                                                          */
/* ====================================================================== */
typedef void (*Writer)();
enum CmdKind   : uint8_t { K_OK, K_PROMPT, K_URC };
enum CmdResult : uint8_t { R_PENDING, R_OK, R_ERROR, R_TIMEOUT };

static struct {
  bool      active;
  CmdKind   kind;
  uint32_t  startMs;
  uint16_t  timeoutMs;
  PGM_P     prefix;        /* line prefix to capture (PROGMEM) or nullptr */
  bool      noPause;       /* long/slow wait: leave GNSS reception running */
} cmd;

static char    lineBuf[LTE_LINE_MAX];
static uint8_t lineLen;
static char    respLine[LTE_LINE_MAX];     /* captured prefix line, or error line */
static bool    respCaptured;

static bool startsWithP(const char *s, PGM_P prefix) {
  return strncmp_P(s, prefix, strlen_P(prefix)) == 0;
}

static void cmdStart(CmdKind kind, uint16_t timeoutMs, PGM_P prefix, bool fresh, bool slow) {
  if (fresh) {
    while (MODEM.available()) MODEM.read();   /* drop stale bytes / old URCs */
    lineLen = 0;
    respLine[0] = '\0';
    respCaptured = false;
  }
  cmd.active    = true;
  cmd.kind      = kind;
  cmd.startMs   = millis();
  cmd.timeoutMs = timeoutMs;
  cmd.prefix    = prefix;
  cmd.noPause   = slow || (kind == K_URC);
}

static CmdResult processLine(const char *l) {
  if (!l[0]) return R_PENDING;

  if (cmd.prefix && !respCaptured && startsWithP(l, cmd.prefix)) {
    strncpy(respLine, l, sizeof(respLine) - 1);
    respLine[sizeof(respLine) - 1] = '\0';
    respCaptured = true;
    if (cmd.kind == K_URC) return R_OK;
    return R_PENDING;
  }
  if (cmd.kind == K_OK && strcmp_P(l, PSTR("OK")) == 0) return R_OK;

  if (strncmp_P(l, PSTR("ERROR"), 5) == 0 ||
      strncmp_P(l, PSTR("+CME ERROR"), 10) == 0 ||
      strncmp_P(l, PSTR("+CMS ERROR"), 10) == 0 ||
      strncmp_P(l, PSTR("+CMQTTCONNLOST"), 14) == 0) {
    strncpy(respLine, l, sizeof(respLine) - 1);
    respLine[sizeof(respLine) - 1] = '\0';
    return R_ERROR;
  }
  return R_PENDING;
}

static CmdResult cmdPoll() {
  while (MODEM.available()) {
    const char c = (char)MODEM.read();
    if (cmd.kind == K_PROMPT && c == '>' && lineLen == 0) {
      cmd.active = false;
      return R_OK;
    }
    if (c == '\r') continue;
    if (c == '\n') {
      lineBuf[lineLen] = '\0';
      const CmdResult r = processLine(lineBuf);
      lineLen = 0;
      if (r != R_PENDING) { cmd.active = false; return r; }
      continue;
    }
    if (lineLen < LTE_LINE_MAX - 1) lineBuf[lineLen++] = c;
  }
  if (millis() - cmd.startMs >= cmd.timeoutMs) {
    cmd.active = false;
    return R_TIMEOUT;
  }
  return R_PENDING;
}

static CmdResult runCmd(Writer w, CmdKind kind, uint16_t timeoutMs, PGM_P prefix, bool slow) {
  if (!cmd.active) {
    cmdStart(kind, timeoutMs, prefix, true, slow);
    if (w) w();
  }
  return cmdPoll();
}

/* "12,34,56" style fields after the colon; -1 if absent / not numeric. */
static long parseField(const char *s, uint8_t n) {
  s = strchr(s, ':');
  if (!s) return -1;
  s++;
  while (n--) {
    s = strchr(s, ',');
    if (!s) return -1;
    s++;
  }
  while (*s == ' ') s++;
  if (*s < '0' || *s > '9') return -1;
  return atol(s);
}

/* ====================================================================== */
/* AT command writers (all text in flash)                                  */
/* ====================================================================== */
#define WRITER(name, text) static void name() { MODEM.print(F(text)); }

WRITER(w_at,        "AT\r")                                   /* [STD] */
WRITER(w_ate0,      "ATE0\r")                                 /* [STD] */
WRITER(w_save,      "AT&W\r")                                 /* [STD] */
WRITER(w_cpin,      "AT+CPIN?\r")                             /* [STD] */
WRITER(w_cereg,     "AT+CEREG?\r")                            /* [STD] LTE registration */
WRITER(w_cgreg,     "AT+CGREG?\r")                            /* [STD] PS registration */
WRITER(w_creg,      "AT+CREG?\r")                             /* [STD] CS registration */
WRITER(w_csq,       "AT+CSQ\r")                               /* [STD] */
WRITER(w_cgatt_q,   "AT+CGATT?\r")                            /* [STD] */
WRITER(w_cgatt_set, "AT+CGATT=1\r")                           /* [STD] */

/* MQTT AT writers [UNVERIFIED on A7672S] */
WRITER(w_mqtt_disc,  "AT+CMQTTDISC=0,60\r")
WRITER(w_mqtt_rel,   "AT+CMQTTREL=0\r")
WRITER(w_mqtt_stop,  "AT+CMQTTSTOP\r")
WRITER(w_mqtt_start, "AT+CMQTTSTART\r")

static void w_ipr()    { MODEM.print(F("AT+IPR=")); MODEM.print((unsigned long)LTE_BAUD); MODEM.print('\r'); }  /* [STD] */
static void w_cgdcont(){ MODEM.print(F("AT+CGDCONT=1,\"IP\",\"" LTE_APN "\"\r")); }                              /* [STD] */

static void w_ssl_ver()  { MODEM.print(F("AT+CSSLCFG=\"sslversion\",")); MODEM.print(LTE_SSL_CTX); MODEM.print(F(",4\r")); }
static void w_ssl_auth() { MODEM.print(F("AT+CSSLCFG=\"authmode\",")); MODEM.print(LTE_SSL_CTX); MODEM.print(F(",1\r")); }
static void w_ssl_ca()   { MODEM.print(F("AT+CSSLCFG=\"cacert\",")); MODEM.print(LTE_SSL_CTX); MODEM.print(F(",\"" LTE_CA_CERT_FILE "\"\r")); }
static void w_ssl_sni()  { MODEM.print(F("AT+CSSLCFG=\"enableSNI\",")); MODEM.print(LTE_SSL_CTX); MODEM.print(F(",1\r")); }

struct SslStep { Writer w; bool fatal; };
static const SslStep sslSteps[] = {
  { w_ssl_ver,  false },
  { w_ssl_auth, true  },
  { w_ssl_ca,   true  },
  { w_ssl_sni,  false }
};
#define SSL_STEP_COUNT (sizeof(sslSteps) / sizeof(sslSteps[0]))

static void w_mqtt_accq() {
  MODEM.print(F("AT+CMQTTACCQ=0,\"" MQTT_CLIENT_ID "\","));
  MODEM.print((int)(MQTT_TLS_ENABLED ? 1 : 0));
  MODEM.print('\r');
}
static void w_mqtt_sslcfg() {
  MODEM.print(F("AT+CMQTTSSLCFG=0,"));
  MODEM.print((int)LTE_SSL_CTX);
  MODEM.print('\r');
}
static void w_mqtt_connect() {
  MODEM.print(F("AT+CMQTTCONNECT=0,\""));
  MODEM.print(MQTT_TLS_ENABLED ? F("ssl://") : F("tcp://"));
  MODEM.print(F(MQTT_HOST ":"));
  MODEM.print((unsigned)MQTT_PORT);
  MODEM.print(F("\","));
  MODEM.print((unsigned)MQTT_KEEPALIVE_S);
  MODEM.print(F(",1"));
  if (MQTT_USER[0] != '\0') {
    MODEM.print(F(",\"" MQTT_USER "\",\"" MQTT_PASSWORD "\""));
  }
  MODEM.print('\r');
}
static void w_mqtt_topic_req() {
  MODEM.print(F("AT+CMQTTTOPIC=0,"));
  MODEM.print((unsigned)(sizeof(MQTT_TOPIC) - 1));
  MODEM.print('\r');
}
static void w_mqtt_pub() {
  MODEM.print(F("AT+CMQTTPUB=0,"));
  MODEM.print((int)MQTT_QOS);
  MODEM.print(',');
  MODEM.print((unsigned)MQTT_PUB_TIMEOUT_S);
  MODEM.print('\r');
}

/* ====================================================================== */
/* Driver state                                                            */
/* ====================================================================== */
enum State : uint8_t {
  ST_DISABLED, ST_BOOT_WAIT, ST_PROBE, ST_SET_BAUD, ST_ECHO_OFF, ST_SAVE_CFG,
  ST_SIM, ST_REG, ST_CSQ, ST_ATTACH, ST_PDP, ST_SSL_CFG,
  ST_M_CLEAN, ST_M_START, ST_M_START_URC, ST_M_ACCQ, ST_M_SSLCFG,
  ST_M_CONN, ST_M_CONN_URC, ST_READY,
  ST_M_TOPIC_REQ, ST_M_TOPIC_SEND, ST_M_PAY_REQ, ST_M_PAY_SEND,
  ST_M_PUB, ST_M_PUB_URC, ST_M_PUB_DONE,
  ST_RETRY_WAIT
};

static const char kCPIN[]      PROGMEM = "+CPIN:";
static const char kCEREG[]     PROGMEM = "+CEREG:";
static const char kCGREG[]     PROGMEM = "+CGREG:";
static const char kCREG[]      PROGMEM = "+CREG:";
static const char kCSQ[]       PROGMEM = "+CSQ:";
static const char kCGATT[]     PROGMEM = "+CGATT:";
static const char kMQTTSTART[] PROGMEM = "+CMQTTSTART:";
static const char kMQTTCONN[]  PROGMEM = "+CMQTTCONNECT:";
static const char kMQTTPUB[]   PROGMEM = "+CMQTTPUB:";

static State    st = ST_DISABLED;
static uint32_t stateTimerMs, nextActionMs, retryAtMs, regStartMs, nextMonitorMs, beganMs, retryDelayMs;
static uint32_t currentBaud;
static uint8_t  probeFails, regIdx, sub, sslIdx;
static bool     linkUp, everUp, monitorPass, baudChanged;
static LteError lastErr = LTE_ERR_NONE;
static int8_t   csq = -1;

static const char *txJson;
static uint16_t txLen, txOffset;
static bool     txBusy, txDone, txOk, outcomeOk;
static int16_t  mqttResult = -1;

static void go(State s) {
  st = s;
  sub = 0;
#if DEBUG_MODE != 0
  DBG_PRINT(F("LTE> ")); DBG_PRINTLN(lteStateName());
#endif
}

static void lteFail(LteError e) {
  lastErr = e;
  linkUp = false;
  retryAtMs = millis() + retryDelayMs;
  retryDelayMs = min(retryDelayMs * 2, (uint32_t)LTE_INIT_RETRY_MAX_MS);
  DBG_PRINT(F("LTE! error=")); DBG_PRINT(lteErrorName(e));
  if (respLine[0]) { DBG_PRINT(F(" modem=")); DBG_PRINT(respLine); }
  DBG_PRINT(F(" retry_in_ms=")); DBG_PRINTLN(retryAtMs - millis());
  respLine[0] = '\0';
  go(ST_RETRY_WAIT);
}

static void pubFail(LteError e) {
  lastErr = e;
  outcomeOk = false;
  DBG_PRINT(F("LTE! mqtt pub error=")); DBG_PRINTLN(lteErrorName(e));
  go(ST_M_PUB_DONE);
}

static void enterReady() {
  linkUp = true;
  everUp = true;
  if (lastErr != LTE_ERR_NOT_CONFIGURED) lastErr = LTE_ERR_NONE;
  retryDelayMs = LTE_INIT_RETRY_MIN_MS;
  nextMonitorMs = millis() + LTE_MONITOR_INTERVAL_MS;
  go(ST_READY);
  DBG_PRINT(F("LTE/MQTT ready, csq=")); DBG_PRINTLN((int)csq);
}

static void switchBaud() {
  currentBaud = (currentBaud == LTE_BAUD) ? LTE_FALLBACK_BAUD : LTE_BAUD;
  MODEM.end();
  MODEM.begin(currentBaud);
  DBG_PRINT(F("LTE: trying baud ")); DBG_PRINTLN((unsigned long)currentBaud);
}

static bool lteConfigured() {
  return CONFIG_PLACEHOLDERS_REPLACED && (LTE_APN[0] != '\0') && (MQTT_HOST[0] != '\0');
}

/* ====================================================================== */
/* Public API                                                              */
/* ====================================================================== */
void lteBegin() {
#if LTE_ENABLED
  currentBaud = LTE_BAUD;
  MODEM.begin(currentBaud);
  beganMs      = millis();
  stateTimerMs = beganMs + LTE_BOOT_WAIT_MS;
  retryDelayMs = LTE_INIT_RETRY_MIN_MS;
  linkUp = everUp = false;
  st = ST_BOOT_WAIT;
  go(ST_BOOT_WAIT);
#endif
}

LteLink lteLinkState() {
  if (st == ST_DISABLED) return LTE_LINK_DISABLED;
  if (linkUp) return LTE_LINK_UP;
  if (!everUp && (millis() - beganMs) < LTE_CONNECT_GRACE_MS) return LTE_LINK_CONNECTING;
  return LTE_LINK_DOWN;
}

bool     lteReadyForTx()      { return st == ST_READY && linkUp; }
LteError lteLastError()       { return lastErr; }
int8_t   lteSignalCsq()       { return csq; }
int16_t  lteLastMqttResult()  { return mqttResult; }

bool lteWantsGnssPaused() {
  return cmd.active && !cmd.noPause && (millis() - cmd.startMs) < LTE_GNSS_PAUSE_WINDOW_MS;
}
bool lteExchangeInFlight()    { return cmd.active; }

bool lteSendTelemetry(const char *json, uint16_t len) {
  (void)json; (void)len;
#if LTE_ENABLED
  if (st != ST_READY || !linkUp) return false;
  if (!lteConfigured()) {
    lastErr = LTE_ERR_NOT_CONFIGURED;
    return false;
  }
  txJson = json; txLen = len; txOffset = 0;
  txBusy = true; txDone = false; txOk = false; outcomeOk = false;
  mqttResult = -1;
  go(ST_M_TOPIC_REQ);
  return true;
#else
  lastErr = LTE_ERR_DISABLED;
  return false;
#endif
}

bool lteTxPoll(bool *ok) {
  if (!txDone) return false;
  txDone = false;
  if (ok) *ok = txOk;
  return true;
}

/* ====================================================================== */
/* State machine                                                           */
/* ====================================================================== */
void lteService() {
#if LTE_ENABLED
  if (st == ST_DISABLED) return;
  const uint32_t now = millis();
  CmdResult r;

  switch (st) {

  /* ---------------- bring-up ---------------- */
  case ST_BOOT_WAIT:
    if (TIME_REACHED(now, stateTimerMs)) { probeFails = 0; go(ST_PROBE); }
    break;

  case ST_PROBE:
    if (!cmd.active && !TIME_REACHED(now, nextActionMs)) break;
    r = runCmd(w_at, K_OK, LTE_AT_TIMEOUT_MS, nullptr, false);
    if (r == R_PENDING) break;
    if (r == R_OK) {
      probeFails = 0;
      go(currentBaud != LTE_BAUD ? ST_SET_BAUD : ST_ECHO_OFF);
    } else {
      lastErr = LTE_ERR_NO_RESPONSE;
      probeFails++;
      nextActionMs = now + LTE_PROBE_GAP_MS;
      if ((probeFails % LTE_PROBE_TRIES_PER_BAUD) == 0 && LTE_BAUD != LTE_FALLBACK_BAUD) switchBaud();
    }
    break;

  case ST_SET_BAUD:
    if (sub == 0) {
      r = runCmd(w_ipr, K_OK, 2000, nullptr, false);
      if (r == R_PENDING) break;
      if (r == R_OK) { sub = 1; nextActionMs = now + 300; }
      else lteFail(LTE_ERR_BAUD);
    } else if (TIME_REACHED(now, nextActionMs)) {
      MODEM.end(); MODEM.begin(LTE_BAUD);
      currentBaud = LTE_BAUD;
      baudChanged = true;
      probeFails = 0;
      nextActionMs = now + 200;
      go(ST_PROBE);
    }
    break;

  case ST_ECHO_OFF:
    r = runCmd(w_ate0, K_OK, LTE_AT_TIMEOUT_MS, nullptr, false);
    if (r == R_PENDING) break;
    if (r == R_OK) go(baudChanged ? ST_SAVE_CFG : ST_SIM);
    else lteFail(LTE_ERR_NO_RESPONSE);
    break;

  case ST_SAVE_CFG:
    r = runCmd(w_save, K_OK, 3000, nullptr, true);
    if (r == R_PENDING) break;
    baudChanged = false;
    go(ST_SIM);
    break;

  case ST_SIM:
    r = runCmd(w_cpin, K_OK, 3000, kCPIN, false);
    if (r == R_PENDING) break;
    if (r == R_OK && respCaptured && strstr_P(respLine, PSTR("READY"))) go(ST_REG);
    else lteFail(LTE_ERR_SIM);
    if (st == ST_REG) { regIdx = 0; regStartMs = now; monitorPass = false; }
    break;

  case ST_REG: {
    if (!cmd.active && regIdx == 0 && !TIME_REACHED(now, nextActionMs)) break;
    Writer w; PGM_P pfx;
    if      (regIdx == 0) { w = w_cereg; pfx = kCEREG; }
    else if (regIdx == 1) { w = w_cgreg; pfx = kCGREG; }
    else                  { w = w_creg;  pfx = kCREG;  }
    r = runCmd(w, K_OK, 2000, pfx, false);
    if (r == R_PENDING) break;

    bool registered = false;
    if (r == R_OK && respCaptured) {
      long stat = parseField(respLine, 1);
      if (stat < 0) stat = parseField(respLine, 0);
      registered = (stat == 1 || stat == 5);
    }
    if (registered) { regIdx = 0; go(ST_CSQ); break; }

    if (++regIdx >= 3) {
      regIdx = 0;
      if (monitorPass) {
        monitorPass = false;
        linkUp = false;
        lastErr = LTE_ERR_NETWORK_LOST;
        regStartMs = now;
        DBG_PRINTLN(F("LTE! network lost, re-registering"));
      }
      if (now - regStartMs > LTE_REG_TIMEOUT_MS) lteFail(LTE_ERR_NO_NETWORK);
      else nextActionMs = now + 2000;
    }
    break;
  }

  case ST_CSQ:
    r = runCmd(w_csq, K_OK, LTE_AT_TIMEOUT_MS, kCSQ, false);
    if (r == R_PENDING) break;
    if (r == R_OK && respCaptured) {
      const long q = parseField(respLine, 0);
      csq = (q >= 0 && q <= 31) ? (int8_t)q : -1;
    }
    if (monitorPass) { monitorPass = false; go(ST_READY); }
    else go(ST_ATTACH);
    break;

  case ST_ATTACH:
    if (sub == 0) {
      r = runCmd(w_cgatt_q, K_OK, 3000, kCGATT, false);
      if (r == R_PENDING) break;
      if (r == R_OK && respCaptured && parseField(respLine, 0) == 1) go(ST_PDP);
      else if (r == R_OK) sub = 1;
      else lteFail(LTE_ERR_NO_ATTACH);
    } else {
      r = runCmd(w_cgatt_set, K_OK, 30000U, nullptr, true);
      if (r == R_PENDING) break;
      if (r == R_OK) go(ST_PDP); else lteFail(LTE_ERR_NO_ATTACH);
    }
    break;

  case ST_PDP:
    if (LTE_APN[0] == '\0') {
      lastErr = LTE_ERR_NOT_CONFIGURED;
      enterReady();
      break;
    }
    r = runCmd(w_cgdcont, K_OK, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (r != R_OK) { lteFail(LTE_ERR_PDP); break; }
    if (MQTT_TLS_ENABLED) { sslIdx = 0; go(ST_SSL_CFG); }
    else if (lteConfigured()) go(ST_M_CLEAN);
    else enterReady();
    break;

  case ST_SSL_CFG:
    r = runCmd(sslSteps[sslIdx].w, K_OK, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (r != R_OK && sslSteps[sslIdx].fatal) { lteFail(LTE_ERR_TLS_CONFIG); break; }
    if (r != R_OK) DBG_PRINTLN(F("LTE: non-fatal TLS option rejected"));
    if (++sslIdx >= SSL_STEP_COUNT) {
      if (lteConfigured()) go(ST_M_CLEAN);
      else enterReady();
    }
    break;

  /* ---------------- MQTT session setup ---------------- */
  case ST_M_CLEAN: {
    Writer w = (sub == 0) ? w_mqtt_disc : (sub == 1 ? w_mqtt_rel : w_mqtt_stop);
    r = runCmd(w, K_OK, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (++sub >= 3) go(ST_M_START);
    break;
  }

  case ST_M_START:
    r = runCmd(w_mqtt_start, K_OK, 5000, kMQTTSTART, true);
    if (r == R_PENDING) break;
    if (r != R_OK) { lteFail(LTE_ERR_MQTT_START); break; }
    if (respCaptured) {
      if (parseField(respLine, 0) == 0) go(ST_M_ACCQ);
      else lteFail(LTE_ERR_MQTT_START);
    } else {
      go(ST_M_START_URC);
    }
    break;

  case ST_M_START_URC:
    if (!cmd.active) cmdStart(K_URC, 10000, kMQTTSTART, false, true);
    r = cmdPoll();
    if (r == R_PENDING) break;
    if (r == R_OK && parseField(respLine, 0) == 0) go(ST_M_ACCQ);
    else lteFail(LTE_ERR_MQTT_START);
    break;

  case ST_M_ACCQ:
    r = runCmd(w_mqtt_accq, K_OK, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (r != R_OK) { lteFail(LTE_ERR_MQTT_CONNECT); break; }
    go(MQTT_TLS_ENABLED ? ST_M_SSLCFG : ST_M_CONN);
    break;

  case ST_M_SSLCFG:
    r = runCmd(w_mqtt_sslcfg, K_OK, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (r != R_OK) { lteFail(LTE_ERR_TLS_CONFIG); break; }
    go(ST_M_CONN);
    break;

  case ST_M_CONN:
    r = runCmd(w_mqtt_connect, K_OK, 5000, kMQTTCONN, false);
    if (r == R_PENDING) break;
    if (r != R_OK) { lteFail(LTE_ERR_MQTT_CONNECT); break; }
    if (respCaptured) {
      if (parseField(respLine, 1) == 0) enterReady();
      else lteFail(LTE_ERR_MQTT_CONNECT);
    } else {
      go(ST_M_CONN_URC);
    }
    break;

  case ST_M_CONN_URC:
    if (!cmd.active) cmdStart(K_URC, LTE_MQTT_ACTION_TIMEOUT_MS, kMQTTCONN, false, true);
    r = cmdPoll();
    if (r == R_PENDING) break;
    if (r == R_OK && parseField(respLine, 1) == 0) enterReady();
    else lteFail(LTE_ERR_MQTT_CONNECT);
    break;

  /* ---------------- idle ---------------- */
  case ST_READY:
    if (MODEM.available()) {
      /* Drain async URCs such as +CMQTTCONNLOST */
      while (MODEM.available()) {
        const char c = (char)MODEM.read();
        if (c == '\r') continue;
        if (c == '\n') {
          lineBuf[lineLen] = '\0';
          if (strncmp_P(lineBuf, PSTR("+CMQTTCONNLOST"), 14) == 0) {
            lineLen = 0;
            lteFail(LTE_ERR_MQTT_CONNECT);
            return;
          }
          lineLen = 0;
        } else if (lineLen < LTE_LINE_MAX - 1) {
          lineBuf[lineLen++] = c;
        }
      }
    }
    if (TIME_REACHED(now, nextMonitorMs)) {
      nextMonitorMs = now + LTE_MONITOR_INTERVAL_MS;
      monitorPass = true;
      regIdx = 0;
      regStartMs = now;
      nextActionMs = now;
      go(ST_REG);
    }
    break;

  /* ---------------- MQTT QoS 1 publish transaction ---------------- */
  case ST_M_TOPIC_REQ:
    r = runCmd(w_mqtt_topic_req, K_PROMPT, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (r == R_OK) go(ST_M_TOPIC_SEND);
    else pubFail(LTE_ERR_MQTT_TOPIC);
    break;

  case ST_M_TOPIC_SEND:
    if (!cmd.active) {
      cmdStart(K_OK, 3000, nullptr, true, false);
      MODEM.print(F(MQTT_TOPIC));
    }
    r = cmdPoll();
    if (r == R_PENDING) break;
    if (r == R_OK) go(ST_M_PAY_REQ);
    else pubFail(LTE_ERR_MQTT_TOPIC);
    break;

  case ST_M_PAY_REQ: {
    struct W { static void f() {
      MODEM.print(F("AT+CMQTTPAYLOAD=0,")); MODEM.print(txLen); MODEM.print('\r'); } };
    r = runCmd(W::f, K_PROMPT, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (r == R_OK) { txOffset = 0; go(ST_M_PAY_SEND); }
    else pubFail(LTE_ERR_MQTT_PAYLOAD);
    break;
  }

  case ST_M_PAY_SEND:
    if (!cmd.active) cmdStart(K_OK, 5000, nullptr, true, false);
    if (txOffset < txLen) {
      const int room = MODEM.availableForWrite();
      if (room > 0) {
        uint16_t n = txLen - txOffset;
        if (n > (uint16_t)room) n = (uint16_t)room;
        MODEM.write((const uint8_t *)txJson + txOffset, n);
        txOffset += n;
      }
    }
    r = cmdPoll();
    if (r == R_PENDING) break;
    if (r == R_OK && txOffset >= txLen) go(ST_M_PUB);
    else pubFail(LTE_ERR_MQTT_PAYLOAD);
    break;

  case ST_M_PUB:
    r = runCmd(w_mqtt_pub, K_OK, 5000, kMQTTPUB, false);
    if (r == R_PENDING) break;
    if (r != R_OK) { pubFail(LTE_ERR_MQTT_PUB); break; }
    if (respCaptured) {
      const long code = parseField(respLine, 1);
      mqttResult = (int16_t)code;
      outcomeOk = (code == 0);
      if (!outcomeOk) lastErr = LTE_ERR_MQTT_PUB;
      go(ST_M_PUB_DONE);
    } else {
      go(ST_M_PUB_URC);
    }
    break;

  case ST_M_PUB_URC:
    if (!cmd.active) cmdStart(K_URC, LTE_MQTT_ACTION_TIMEOUT_MS, kMQTTPUB, false, true);
    r = cmdPoll();
    if (r == R_PENDING) break;
    if (r == R_OK) {
      const long code = parseField(respLine, 1);
      mqttResult = (int16_t)code;
      outcomeOk = (code == 0);
      if (!outcomeOk) lastErr = LTE_ERR_MQTT_PUB;
      go(ST_M_PUB_DONE);
    } else {
      pubFail(r == R_TIMEOUT ? LTE_ERR_MQTT_TIMEOUT : LTE_ERR_MQTT_PUB);
    }
    break;

  case ST_M_PUB_DONE:
    txBusy = false;
    txOk = outcomeOk;
    txDone = true;
    if (outcomeOk) {
      lastErr = LTE_ERR_NONE;
      go(ST_READY);
    } else if (mqttResult > 0) {
      /* MQTT broker/session error: re-establish MQTT session */
      lteFail(lastErr);
    } else {
      nextMonitorMs = now;
      go(ST_READY);
    }
    break;

  /* ---------------- recovery ---------------- */
  case ST_RETRY_WAIT:
    if (TIME_REACHED(now, retryAtMs)) {
      probeFails = 0;
      if (currentBaud != LTE_BAUD) { currentBaud = LTE_BAUD; MODEM.end(); MODEM.begin(LTE_BAUD); }
      nextActionMs = now;
      go(ST_PROBE);
    }
    break;

  default:
    break;
  }
#endif
}

/* ====================================================================== */
/* Diagnostics                                                             */
/* ====================================================================== */
const __FlashStringHelper *lteStateName() {
  switch (st) {
    case ST_DISABLED:    return F("DISABLED");
    case ST_BOOT_WAIT:   return F("BOOT_WAIT");
    case ST_PROBE:       return F("PROBE");
    case ST_SET_BAUD:    return F("SET_BAUD");
    case ST_ECHO_OFF:    return F("ECHO_OFF");
    case ST_SAVE_CFG:    return F("SAVE_CFG");
    case ST_SIM:         return F("SIM");
    case ST_REG:         return F("REGISTRATION");
    case ST_CSQ:         return F("SIGNAL");
    case ST_ATTACH:      return F("ATTACH");
    case ST_PDP:         return F("PDP");
    case ST_SSL_CFG:     return F("TLS_CONFIG");
    case ST_M_CLEAN:     return F("MQTT_CLEAN");
    case ST_M_START:     return F("MQTT_START");
    case ST_M_START_URC: return F("MQTT_START_WAIT");
    case ST_M_ACCQ:      return F("MQTT_ACCQ");
    case ST_M_SSLCFG:    return F("MQTT_TLS");
    case ST_M_CONN:      return F("MQTT_CONNECT");
    case ST_M_CONN_URC:  return F("MQTT_CONN_WAIT");
    case ST_READY:       return F("READY");
    case ST_M_TOPIC_REQ: return F("MQTT_TOPIC_REQ");
    case ST_M_TOPIC_SEND:return F("MQTT_TOPIC_SEND");
    case ST_M_PAY_REQ:   return F("MQTT_PAY_REQ");
    case ST_M_PAY_SEND:  return F("MQTT_PAY_SEND");
    case ST_M_PUB:       return F("MQTT_PUB");
    case ST_M_PUB_URC:   return F("MQTT_PUB_WAIT");
    case ST_M_PUB_DONE:  return F("MQTT_PUB_DONE");
    case ST_RETRY_WAIT:  return F("RETRY_WAIT");
    default:             return F("?");
  }
}

const __FlashStringHelper *lteErrorName(LteError e) {
  switch (e) {
    case LTE_ERR_NONE:           return F("NONE");
    case LTE_ERR_DISABLED:       return F("DISABLED");
    case LTE_ERR_NOT_CONFIGURED: return F("NOT_CONFIGURED");
    case LTE_ERR_NO_RESPONSE:    return F("NO_RESPONSE");
    case LTE_ERR_BAUD:           return F("BAUD");
    case LTE_ERR_SIM:            return F("SIM");
    case LTE_ERR_NO_NETWORK:     return F("NO_NETWORK");
    case LTE_ERR_NETWORK_LOST:   return F("NETWORK_LOST");
    case LTE_ERR_NO_ATTACH:      return F("NO_ATTACH");
    case LTE_ERR_PDP:            return F("PDP");
    case LTE_ERR_TLS_CONFIG:     return F("TLS_CONFIG");
    case LTE_ERR_MQTT_START:     return F("MQTT_START");
    case LTE_ERR_MQTT_CONNECT:   return F("MQTT_CONNECT");
    case LTE_ERR_MQTT_TOPIC:     return F("MQTT_TOPIC");
    case LTE_ERR_MQTT_PAYLOAD:   return F("MQTT_PAYLOAD");
    case LTE_ERR_MQTT_PUB:       return F("MQTT_PUB");
    case LTE_ERR_MQTT_TIMEOUT:   return F("MQTT_TIMEOUT");
    default:                     return F("?");
  }
}
