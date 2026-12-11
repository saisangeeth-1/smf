/*
 * LteModem.cpp - SIMCom A7672S non-blocking cellular driver
 *
 * AT command verification sources:
 *   [STD]  3GPP TS 27.007 / V.250: AT, ATE0, AT&W, AT+IPR, AT+CPIN?,
 *          AT+CEREG?, AT+CGREG?, AT+CREG?, AT+CSQ, AT+CGATT, AT+CGDCONT, AT+CGACT
 *   [A76]  SIMCom A76XX Series AT Command Manual / MQTT(S) App Note:
 *          AT+CTZU=1 (NITZ clock sync for TLS), AT+CSSLCFG (sslversion, authmode,
 *          cacert, enableSNI)
 */
#include "LteModem.h"
#include "Config.h"
#include "ConnState.h"
#include "Debug.h"
#include "MqttTransport.h"
#if defined(__has_include)
  #if __has_include("CaCertPem.h")
    #include "CaCertPem.h"
    #define HAS_CA_CERT_PEM 1
  #else
    #define HAS_CA_CERT_PEM 0
  #endif
#else
  #define HAS_CA_CERT_PEM 0
#endif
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
/* AT command engine                                                       */
/* ====================================================================== */
static struct {
  bool      active;
  CmdKind   kind;
  uint32_t  startMs;
  uint16_t  timeoutMs;
  PGM_P     prefix;
  bool      noPause;
} cmd;

static char    lineBuf[LTE_LINE_MAX];
static uint8_t lineLen;
static char    respLine[LTE_LINE_MAX];
static bool    respCaptured;
static bool    certFoundInList;
static bool    connLostPending;

static bool recordLinkUrc(const char *line) {
  if (strncmp_P(line, PSTR("+CMQTTCONNLOST"), 14) == 0 ||
      strcmp_P(line, PSTR("RDY")) == 0 ||
      strncmp_P(line, PSTR("+CGEV: NW PDN DEACT"), 19) == 0) {
    connLostPending = true;
    return true;
  }
  return false;
}

bool lteTakeConnLostUrc() {
  const bool lost = connLostPending;
  connLostPending = false;
  return lost;
}

static bool startsWithP(const char *s, PGM_P prefix) {
  return strncmp_P(s, prefix, strlen_P(prefix)) == 0;
}

bool lteAtActive() { return cmd.active; }

void lteAtStart(CmdKind kind, uint16_t timeoutMs, PGM_P prefix, bool fresh, bool slow) {
  if (fresh) {
    ltePollConnLostUrc();
    respLine[0] = '\0';
    respCaptured = false;
  }
  cmd.active    = true;
  cmd.kind      = kind;
  cmd.startMs   = millis();
  cmd.timeoutMs = timeoutMs;
  cmd.prefix    = prefix;
  cmd.noPause   = slow;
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
  if (strncmp_P(l, PSTR("+CCERTLIST:"), 11) == 0 && strstr_P(l, PSTR("\"" LTE_CA_CERT_FILE "\"")) != nullptr) {
    certFoundInList = true;
    return R_PENDING;
  }
  if (cmd.kind == K_OK && strcmp_P(l, PSTR("OK")) == 0) return R_OK;

  if (recordLinkUrc(l)) return R_ERROR;

  if (strncmp_P(l, PSTR("ERROR"), 5) == 0 ||
      strncmp_P(l, PSTR("+CME ERROR"), 10) == 0 ||
      strncmp_P(l, PSTR("+CMS ERROR"), 10) == 0) {
    strncpy(respLine, l, sizeof(respLine) - 1);
    respLine[sizeof(respLine) - 1] = '\0';
    return R_ERROR;
  }
  return R_PENDING;
}

CmdResult lteAtPoll() {
  for (uint8_t remaining = 64; remaining && MODEM.available(); --remaining) {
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
    if (lineLen < LTE_LINE_MAX - 1 && (c != ' ' || lineLen)) lineBuf[lineLen++] = c;
  }
  if (millis() - cmd.startMs >= cmd.timeoutMs) {
    cmd.active = false;
    return R_TIMEOUT;
  }
  return R_PENDING;
}

CmdResult lteAtRun(AtWriter w, CmdKind kind, uint16_t timeoutMs, PGM_P prefix, bool slow) {
  if (!cmd.active) {
    lteAtStart(kind, timeoutMs, prefix, true, slow);
    if (w) w();
  }
  return lteAtPoll();
}

bool        lteAtRespCaptured() { return respCaptured; }
const char *lteAtRespLine()     { return respLine; }

long lteAtParseField(const char *s, uint8_t n) {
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
  char *end;
  const long value = strtol(s, &end, 10);
  while (*end == ' ') ++end;
  return *end == ',' || *end == '\0' ? value : -1;
}

void     lteUartPrintFlash(const __FlashStringHelper *s) { MODEM.print(s); }
void     lteUartPrintStr(const char *s)                  { MODEM.print(s); }
void     lteUartPrintUInt(uint32_t v)                    { MODEM.print((unsigned long)v); }
void     lteUartWriteChar(char c)                        { MODEM.print(c); }
int      lteUartAvailable()                              { return MODEM.available(); }
int      lteUartRead()                                   { return MODEM.read(); }
int      lteUartAvailableForWrite()                      { return MODEM.availableForWrite(); }
uint16_t lteUartWriteBytes(const uint8_t *b, uint16_t n) { return (uint16_t)MODEM.write(b, n); }

void ltePollConnLostUrc() {
  if (cmd.active) return;
  for (uint8_t remaining = 64; remaining && MODEM.available(); --remaining) {
    const char c = (char)MODEM.read();
    if (c == '\r') continue;
    if (c == '\n') {
      lineBuf[lineLen] = '\0';
      recordLinkUrc(lineBuf);
      lineLen = 0;
    } else if (lineLen < LTE_LINE_MAX - 1) {
      lineBuf[lineLen++] = c;
    }
  }
}

/* ====================================================================== */
/* Cellular bring-up AT writers                                            */
/* ====================================================================== */
#define WRITER(name, text) static void name() { MODEM.print(F(text)); }

WRITER(w_at,        "AT\r")
WRITER(w_ate0,      "ATE0\r")
WRITER(w_save,      "AT&W\r")
WRITER(w_cpin,      "AT+CPIN?\r")
WRITER(w_ctzu,      "AT+CTZU=1\r")
WRITER(w_cereg,     "AT+CEREG?\r")
WRITER(w_cgreg,     "AT+CGREG?\r")
WRITER(w_creg,      "AT+CREG?\r")
WRITER(w_csq,       "AT+CSQ\r")
WRITER(w_cops,      "AT+COPS?\r")
WRITER(w_cgatt_q,   "AT+CGATT?\r")
WRITER(w_cgatt_set, "AT+CGATT=1\r")
WRITER(w_cgact_q,   "AT+CGACT?\r")
WRITER(w_cgact_set, "AT+CGACT=1,1\r")
WRITER(w_cgpaddr,   "AT+CGPADDR=1\r")
WRITER(w_cntp_cfg,  "AT+CNTP=\"pool.ntp.org\",0\r")
WRITER(w_cntp_run,  "AT+CNTP\r")
WRITER(w_cclk,      "AT+CCLK?\r")
WRITER(w_certlist,  "AT+CCERTLIST\r")

static PGM_P activeApn = nullptr;
static const char kApnJio[]    PROGMEM = "jionet";
static const char kApnAirtel[] PROGMEM = "airtelgprs.com";
static const char kApnVi[]     PROGMEM = "www";
static const char kApnBsnl[]   PROGMEM = "bsnlnet";

static bool hasWordP(const char *hay, PGM_P needle) {
  const size_t nlen = strlen_P(needle);
  for (; *hay; hay++) {
    size_t i = 0;
    while (i < nlen && hay[i]) {
      char a = hay[i];
      char b = (char)pgm_read_byte(needle + i);
      if (a >= 'A' && a <= 'Z') a += 32;
      if (b >= 'A' && b <= 'Z') b += 32;
      if (a != b) break;
      i++;
    }
    if (i == nlen) return true;
  }
  return false;
}

static void w_ipr()     { MODEM.print(F("AT+IPR=")); MODEM.print((unsigned long)LTE_BAUD); MODEM.print('\r'); }
static void w_cgdcont() {
  MODEM.print(F("AT+CGDCONT=1,\"IP\",\""));
  if (activeApn) MODEM.print((const __FlashStringHelper *)activeApn);
  else MODEM.print(F(LTE_APN));
  MODEM.print(F("\"\r"));
}
#if HAS_CA_CERT_PEM
static void w_certdown(){
  MODEM.print(F("AT+CCERTDOWN=\"" LTE_CA_CERT_FILE "\","));
  MODEM.print((unsigned)CA_CERT_PEM_LEN);
  MODEM.print('\r');
}
#endif

static void w_ssl_ver()  { MODEM.print(F("AT+CSSLCFG=\"sslversion\",")); MODEM.print(LTE_SSL_CTX); MODEM.print(F(",3\r")); }
static void w_ssl_auth() { MODEM.print(F("AT+CSSLCFG=\"authmode\",")); MODEM.print(LTE_SSL_CTX); MODEM.print(F(",1\r")); }
static void w_ssl_ca()   { MODEM.print(F("AT+CSSLCFG=\"cacert\",")); MODEM.print(LTE_SSL_CTX); MODEM.print(F(",\"" LTE_CA_CERT_FILE "\"\r")); }
static void w_ssl_time() { MODEM.print(F("AT+CSSLCFG=\"ignorelocaltime\",")); MODEM.print(LTE_SSL_CTX); MODEM.print(F(",0\r")); }
static void w_ssl_name() { MODEM.print(F("AT+CSSLCFG=\"ignorecertCN\",")); MODEM.print(LTE_SSL_CTX); MODEM.print(F(",0\r")); }
static void w_ssl_sni()  { MODEM.print(F("AT+CSSLCFG=\"enableSNI\",")); MODEM.print(LTE_SSL_CTX); MODEM.print(F(",1\r")); }

/* ====================================================================== */
/* Cellular state machine                                                  */
/* ====================================================================== */
enum State : uint8_t {
  ST_DISABLED, ST_BOOT_WAIT, ST_PROBE, ST_SET_BAUD, ST_ECHO_OFF, ST_SAVE_CFG,
  ST_SIM, ST_NITZ, ST_REG, ST_CSQ, ST_OPER, ST_ATTACH, ST_PDP, ST_PDP_ACT, ST_PDP_ADDR,
  ST_NTP_CFG, ST_NTP_RUN, ST_CLOCK,
  ST_CERT_CHECK, ST_CERT_REQ, ST_CERT_SEND, ST_SSL_CFG,
  ST_NET_READY, ST_RETRY_WAIT
};

static const char kCPIN[]    PROGMEM = "+CPIN:";
static const char kCEREG[]   PROGMEM = "+CEREG:";
static const char kCGREG[]   PROGMEM = "+CGREG:";
static const char kCREG[]    PROGMEM = "+CREG:";
static const char kCSQ[]     PROGMEM = "+CSQ:";
static const char kCOPS[]    PROGMEM = "+COPS:";
static const char kCGATT[]   PROGMEM = "+CGATT:";
static const char kCGACT1[]  PROGMEM = "+CGACT: 1,";
static const char kCGPADDR[] PROGMEM = "+CGPADDR:";
static const char kCNTP[]    PROGMEM = "+CNTP:";
static const char kCCLK[]    PROGMEM = "+CCLK:";

static State    st = ST_DISABLED;
static uint32_t stateTimerMs, nextActionMs, retryAtMs, regStartMs, nextMonitorMs, beganMs;
static uint8_t  probeFails, failCount, regIdx, sub, sslIdx;
#if HAS_CA_CERT_PEM
static_assert(CA_CERT_PEM_LEN > 0 && CA_CERT_PEM_LEN <= 10240, "CA certificate size unsupported by A76XX");
static uint16_t certOffset;
#endif
static uint32_t currentBaud;
static bool     transportReady, everUp, monitorPass, baudChanged, hasIp;
static LteError lastErr = LTE_ERR_NONE;
static int16_t  lastErrDetail = 0;
static int8_t   csq = -1;
static int8_t   lastRegStat = -1;

static void go(State s) {
  st = s;
  sub = 0;
#if DEBUG_MODE != 0
  DBG_PRINT(F("LTE> ")); DBG_PRINTLN(lteStateName());
#endif
}

static void lteFail(LteError e) {
  lastErr = e;
  transportReady = false;
  monitorPass = false;
  hasIp = false;
  cmd.active = false;
  lineLen = 0;
  connLostPending = false;
  if (failCount < 250) failCount++;
  const uint32_t delayMs = connComputeBackoffMs(failCount, LTE_INIT_RETRY_MIN_MS, LTE_INIT_RETRY_MAX_MS);
  retryAtMs = millis() + delayMs;
  DBG_PRINT(F("LTE! error=")); DBG_PRINT(lteErrorName(e));
  if (respLine[0]) { DBG_PRINT(F(" modem=")); DBG_PRINT(respLine); }
  DBG_PRINT(F(" retry_in_ms=")); DBG_PRINTLN(delayMs);
  respLine[0] = '\0';
  go(ST_RETRY_WAIT);
}

static void switchBaud() {
  currentBaud = (currentBaud == LTE_BAUD) ? LTE_FALLBACK_BAUD : LTE_BAUD;
  MODEM.end();
  MODEM.begin(currentBaud);
  DBG_PRINT(F("LTE: trying baud ")); DBG_PRINTLN((unsigned long)currentBaud);
}

bool lteConfigured() {
  return CONFIG_PLACEHOLDERS_REPLACED &&
         MQTT_HOST[0] != '\0' && MQTT_USER[0] != '\0' && MQTT_PASSWORD[0] != '\0';
}

void lteBegin() {
#if LTE_ENABLED
  currentBaud = LTE_BAUD;
  MODEM.begin(currentBaud);
  beganMs      = millis();
  stateTimerMs = beganMs + LTE_BOOT_WAIT_MS;
  failCount    = 0;
  transportReady = everUp = connLostPending = false;
  go(ST_BOOT_WAIT);
#endif
}

bool lteModemIsNetReady() { return st == ST_NET_READY || monitorPass; }

bool lteMqttCanUseAt() { return st == ST_NET_READY; }

void lteSetTransportReady() {
  transportReady = true;
  everUp = true;
  failCount = 0;
  lastErr = LTE_ERR_NONE;
  lastErrDetail = 0;
  nextMonitorMs = millis() + LTE_MONITOR_INTERVAL_MS;
}

void lteReportError(LteError e, bool triggerReinit) {
  lteReportErrorDetail(e, 0, triggerReinit);
}

void lteReportErrorDetail(LteError e, int16_t detail, bool triggerReinit) {
  lastErr = e;
  lastErrDetail = detail;
  if (triggerReinit) {
    lteFail(e);
  }
}

LteLink lteLinkState() {
  if (st == ST_DISABLED) return LTE_LINK_DISABLED;
  if (transportReady) return LTE_LINK_UP;
  if (!everUp && lastErr == LTE_ERR_NONE && (millis() - beganMs) < LTE_CONNECT_GRACE_MS) {
    return LTE_LINK_CONNECTING;
  }
  return LTE_LINK_DOWN;
}

LteStage lteCurrentStage() {
  switch (st) {
    case ST_BOOT_WAIT: return LTE_STAGE_BOOT;
    case ST_PROBE:
    case ST_SET_BAUD:
    case ST_ECHO_OFF:
    case ST_SAVE_CFG:  return LTE_STAGE_PROBE;
    case ST_SIM:       return LTE_STAGE_SIM;
    case ST_NITZ:
    case ST_REG:
    case ST_CSQ:
    case ST_OPER:      return LTE_STAGE_REG;
    case ST_ATTACH:
    case ST_PDP:
    case ST_PDP_ACT:
    case ST_PDP_ADDR:
    case ST_NTP_CFG:
    case ST_NTP_RUN:
    case ST_CLOCK:     return LTE_STAGE_PDP;
    case ST_CERT_CHECK:
    case ST_CERT_REQ:
    case ST_CERT_SEND:
    case ST_SSL_CFG:   return LTE_STAGE_CERT;
    default:           return LTE_STAGE_MQTT;
  }
}

LteError lteLastError()       { return lastErr; }
int16_t  lteLastErrorDetail() { return lastErrDetail; }
int8_t   lteSignalCsq()       { return csq; }
int8_t   lteLastRegStat()     { return lastRegStat; }
bool     lteHasIp()           { return hasIp; }

static bool parseHasIp(const char *s) {
  const char *p = strchr(s, ',');
  if (!p) return false;
  p++;
  while (*p == ' ' || *p == '"') p++;
  if (strncmp_P(p, PSTR("0.0.0.0"), 7) == 0) return false;
  return (*p >= '0' && *p <= '9') && (strchr(p, '.') != nullptr || strchr(p, ':') != nullptr);
}
bool     lteWantsGnssPaused() { return cmd.active && !cmd.noPause && (millis() - cmd.startMs) < LTE_GNSS_PAUSE_WINDOW_MS; }
bool     lteExchangeInFlight(){ return cmd.active; }

void lteService() {
#if LTE_ENABLED
  if (st == ST_DISABLED) return;
  const uint32_t now = millis();
  CmdResult r;

  // A link-loss indication during monitoring cancels cellular ownership.
  if (monitorPass && lteTakeConnLostUrc()) {
    lteFail(LTE_ERR_NETWORK_LOST);
    return;
  }

  switch (st) {
  case ST_BOOT_WAIT:
    if (TIME_REACHED(now, stateTimerMs)) { probeFails = 0; go(ST_PROBE); }
    break;

  case ST_PROBE:
    if (!cmd.active && !TIME_REACHED(now, nextActionMs)) break;
    r = lteAtRun(w_at, K_OK, LTE_AT_TIMEOUT_MS, nullptr, false);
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
      r = lteAtRun(w_ipr, K_OK, 2000, nullptr, false);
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
    r = lteAtRun(w_ate0, K_OK, LTE_AT_TIMEOUT_MS, nullptr, false);
    if (r == R_PENDING) break;
    if (r == R_OK) go(baudChanged ? ST_SAVE_CFG : ST_SIM);
    else lteFail(LTE_ERR_NO_RESPONSE);
    break;

  case ST_SAVE_CFG:
    r = lteAtRun(w_save, K_OK, 3000, nullptr, true);
    if (r == R_PENDING) break;
    baudChanged = false;
    go(ST_SIM);
    break;

  case ST_SIM:
    r = lteAtRun(w_cpin, K_OK, 3000, kCPIN, false);
    if (r == R_PENDING) break;
    if (r == R_OK && respCaptured && strstr_P(respLine, PSTR("READY"))) go(ST_NITZ);
    else lteFail(LTE_ERR_SIM);
    break;

  case ST_NITZ:
    r = lteAtRun(w_ctzu, K_OK, 2000, nullptr, false);
    if (r == R_PENDING) break;
    regIdx = 0; regStartMs = now; monitorPass = false; lastRegStat = -1;
    go(ST_REG);
    break;

  case ST_REG: {
    if (!cmd.active && regIdx == 0 && !TIME_REACHED(now, nextActionMs)) break;
    AtWriter w; PGM_P pfx;
    if      (regIdx == 0) { w = w_cereg; pfx = kCEREG; }
    else if (regIdx == 1) { w = w_cgreg; pfx = kCGREG; }
    else if (regIdx == 2) { w = w_creg;  pfx = kCREG;  }
    else                  { w = w_csq;   pfx = kCSQ;   }
    r = lteAtRun(w, K_OK, 2000, pfx, false);
    if (r == R_PENDING) break;

    if (regIdx == 3) {
      if (r == R_OK && respCaptured) {
        const long q = lteAtParseField(respLine, 0);
        csq = (q >= 0 && q <= 31) ? (int8_t)q : -1;
      }
    } else {
      bool registered = false;
      if (r == R_OK && respCaptured) {
        const long stat = lteAtParseField(respLine, 1);
        if (regIdx == 0) lastRegStat = (int8_t)stat;
        registered = (stat == 1 || stat == 5);
      }
      if (registered) { regIdx = 0; go(ST_CSQ); break; }
    }

    if (++regIdx >= 4) {
      regIdx = 0;
      if (monitorPass) { lteFail(LTE_ERR_NETWORK_LOST); break; }
      if (now - regStartMs > LTE_REG_TIMEOUT_MS) lteFail(LTE_ERR_NO_NETWORK);
      else nextActionMs = now + 2000;
    }
    break;
  }

  case ST_CSQ:
    r = lteAtRun(w_csq, K_OK, LTE_AT_TIMEOUT_MS, kCSQ, false);
    if (r == R_PENDING) break;
    if (r == R_OK && respCaptured) {
      const long q = lteAtParseField(respLine, 0);
      csq = (q >= 0 && q <= 31) ? (int8_t)q : -1;
    }
    if (monitorPass) { monitorPass = false; go(ST_NET_READY); }
    else go(ST_OPER);
    break;

  case ST_OPER:
    r = lteAtRun(w_cops, K_OK, 3000, kCOPS, false);
    if (r == R_PENDING) break;
    activeApn = nullptr;
    if (LTE_APN[0] == '\0' && r == R_OK && respCaptured) {
      if (hasWordP(respLine, PSTR("jio")))                                               activeApn = kApnJio;
      else if (hasWordP(respLine, PSTR("airtel")))                                       activeApn = kApnAirtel;
      else if (hasWordP(respLine, PSTR("vodafone")) || hasWordP(respLine, PSTR("idea")) ||
               hasWordP(respLine, PSTR("vi ")) || hasWordP(respLine, PSTR("\"vi\"")))  activeApn = kApnVi;
      else if (hasWordP(respLine, PSTR("bsnl")) || hasWordP(respLine, PSTR("cellone")))  activeApn = kApnBsnl;
    }
    go(ST_ATTACH);
    break;

  case ST_ATTACH:
    if (sub == 0) {
      r = lteAtRun(w_cgatt_q, K_OK, 3000, kCGATT, false);
      if (r == R_PENDING) break;
      if (r == R_OK && respCaptured && lteAtParseField(respLine, 0) == 1) go(ST_PDP);
      else if (r == R_OK) sub = 1;
      else lteFail(LTE_ERR_NO_ATTACH);
    } else {
      r = lteAtRun(w_cgatt_set, K_OK, 30000U, nullptr, true);
      if (r == R_PENDING) break;
      if (r == R_OK) go(ST_PDP); else lteFail(LTE_ERR_NO_ATTACH);
    }
    break;

  case ST_PDP:
    if (!activeApn && LTE_APN[0] == '\0') {
      lteFail(LTE_ERR_NOT_CONFIGURED);
      break;
    }
    r = lteAtRun(w_cgdcont, K_OK, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (r != R_OK) { lteFail(LTE_ERR_PDP); break; }
    go(ST_PDP_ACT);
    break;

  case ST_PDP_ACT:
    if (sub == 0) {
      r = lteAtRun(w_cgact_q, K_OK, 3000, kCGACT1, false);
      if (r == R_PENDING) break;
      if (r == R_OK && respCaptured && lteAtParseField(respLine, 1) == 1) {
        hasIp = false;
        nextActionMs = now;
        go(ST_PDP_ADDR);
      } else {
        sub = 1;
      }
    } else {
      r = lteAtRun(w_cgact_set, K_OK, 15000U, nullptr, true);
      if (r == R_PENDING) break;
      if (r == R_OK) {
        hasIp = false;
        nextActionMs = now + 1000UL;
        go(ST_PDP_ADDR);
      } else {
        lteFail(LTE_ERR_PDP);
      }
    }
    break;

  case ST_PDP_ADDR:
    if (sub == 0) {
      if (!cmd.active && !TIME_REACHED(now, nextActionMs)) break;
      r = lteAtRun(w_cgpaddr, K_OK, 3000, kCGPADDR, false);
      if (r == R_PENDING) break;
      if (r == R_OK && respCaptured && parseHasIp(respLine)) {
        hasIp = true;
        go(ST_NTP_CFG);
      } else {
        sub = 1;
      }
    } else if (sub == 1) {
      r = lteAtRun(w_cgact_set, K_OK, 15000U, nullptr, true);
      if (r == R_PENDING) break;
      sub = 2;
      nextActionMs = now + 1500UL;
    } else {
      if (!cmd.active && !TIME_REACHED(now, nextActionMs)) break;
      r = lteAtRun(w_cgpaddr, K_OK, 3000, kCGPADDR, false);
      if (r == R_PENDING) break;
      hasIp = (r == R_OK && respCaptured && parseHasIp(respLine));
      if (hasIp) go(ST_NTP_CFG);
      else lteFail(LTE_ERR_PDP);
    }
    break;

  case ST_NTP_CFG:
    r = lteAtRun(w_cntp_cfg, K_OK, 3000, nullptr, false);
    if (r == R_PENDING) break;
    go(r == R_OK ? ST_NTP_RUN : ST_CLOCK);
    break;

  case ST_NTP_RUN:
    r = lteAtRun(w_cntp_run, K_URC, 10000, kCNTP, true);
    if (r == R_PENDING) break;
    go(ST_CLOCK); // NITZ may have set a usable clock even if NTP failed.
    break;

  case ST_CLOCK: {
    r = lteAtRun(w_cclk, K_OK, 3000, kCCLK, false);
    if (r == R_PENDING) break;
    const char *date = strchr(respLine, '"');
    if (r != R_OK || !respCaptured || !date || strlen(date) < 4 || date[3] != '/' ||
        date[1] < '0' || date[1] > '9' || date[2] < '0' || date[2] > '9' ||
        (date[1] - '0') * 10 + date[2] - '0' < GPS_MIN_VALID_YEAR - 2000) {
      lteFail(LTE_ERR_TLS_CONFIG);
      break;
    }
    go(ST_CERT_CHECK);
    break;
  }

  case ST_CERT_CHECK:
    if (!cmd.active) certFoundInList = false;
    r = lteAtRun(w_certlist, K_OK, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (r != R_OK) { lteFail(LTE_ERR_TLS_CONFIG); break; }
    if (certFoundInList) { sslIdx = 0; go(ST_SSL_CFG); }
#if HAS_CA_CERT_PEM
    else go(ST_CERT_REQ);
#else
    else lteFail(LTE_ERR_TLS_CONFIG);
#endif
    break;

  case ST_CERT_REQ:
#if HAS_CA_CERT_PEM
    r = lteAtRun(w_certdown, K_PROMPT, 3000, nullptr, false);
    if (r == R_PENDING) break;
    if (r == R_OK) { certOffset = 0; go(ST_CERT_SEND); }
    else lteFail(LTE_ERR_TLS_CONFIG);
#else
    sslIdx = 0; go(ST_SSL_CFG);
#endif
    break;

  case ST_CERT_SEND:
#if HAS_CA_CERT_PEM
    // Allow the 9600-baud UART to send the PEM and leave time for modem flash.
    if (!lteAtActive()) lteAtStart(K_OK, CA_CERT_PEM_LEN * 10000UL / LTE_BAUD + 4000,
                                   nullptr, true, true);
    if (certOffset < CA_CERT_PEM_LEN) {
      const int room = MODEM.availableForWrite();
      if (room > 0) {
        uint16_t n = (uint16_t)(CA_CERT_PEM_LEN - certOffset);
        if (n > (uint16_t)room) n = (uint16_t)room;
        for (uint16_t i = 0; i < n; i++) {
          MODEM.write(pgm_read_byte(&CA_CERT_PEM_BYTES[certOffset + i]));
        }
        certOffset += n;
      }
    }
    r = lteAtPoll();
    if (r == R_PENDING) break;
    if (r == R_OK && certOffset >= CA_CERT_PEM_LEN) { sslIdx = 0; go(ST_SSL_CFG); }
    else lteFail(LTE_ERR_TLS_CONFIG);
#else
    sslIdx = 0; go(ST_SSL_CFG);
#endif
    break;

  case ST_SSL_CFG: {
    AtWriter w;
    switch (sslIdx) {
      case 0: w = w_ssl_ver;  break;
      case 1: w = w_ssl_auth; break;
      case 2: w = w_ssl_ca;   break;
      case 3: w = w_ssl_time; break;
      case 4: w = w_ssl_sni;  break;
      default:w = w_ssl_name; break;
    }
    r = lteAtRun(w, K_OK, 3000, nullptr, false);
    if (r == R_PENDING) break;
    // Older A76XX revisions may lack this setting. Only an explicit ERROR
    // permits the compatibility path, whose hostname behavior must be bench tested.
    if (r != R_OK && (sslIdx != 5 || LTE_REQUIRE_HOSTNAME_COMMAND || r != R_ERROR ||
                     strcmp_P(respLine, PSTR("ERROR")) != 0)) {
      lteFail(LTE_ERR_TLS_CONFIG);
      break;
    }
    if (++sslIdx >= 6) {
      connLostPending = false;
      go(ST_NET_READY);
    }
    break;
  }

  case ST_NET_READY:
    if (TIME_REACHED(now, nextMonitorMs) && !cmd.active && transportReady && !mqttIsPublishing()) {
      nextMonitorMs = now + LTE_MONITOR_INTERVAL_MS;
      monitorPass = true;
      regIdx = 0;
      regStartMs = now;
      nextActionMs = now;
      go(ST_REG);
    }
    break;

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

const __FlashStringHelper *lteStateName() {
  switch (st) {
    case ST_DISABLED:  return F("DISABLED");
    case ST_BOOT_WAIT: return F("BOOT_WAIT");
    case ST_PROBE:     return F("PROBE");
    case ST_SET_BAUD:  return F("SET_BAUD");
    case ST_ECHO_OFF:  return F("ECHO_OFF");
    case ST_SAVE_CFG:  return F("SAVE_CFG");
    case ST_SIM:       return F("SIM");
    case ST_NITZ:      return F("NITZ_TIME");
    case ST_REG:       return F("REGISTRATION");
    case ST_CSQ:       return F("SIGNAL");
    case ST_OPER:      return F("OPERATOR");
    case ST_ATTACH:    return F("ATTACH");
    case ST_PDP:       return F("PDP");
    case ST_PDP_ACT:   return F("PDP_ACTIVATE");
    case ST_PDP_ADDR:  return F("PDP_ADDR");
    case ST_CERT_CHECK:return F("CERT_CHECK");
    case ST_CERT_REQ:  return F("CERT_REQ");
    case ST_CERT_SEND: return F("CERT_SEND");
    case ST_SSL_CFG:   return F("TLS_CONFIG");
    case ST_NET_READY: return F("NET_READY");
    case ST_RETRY_WAIT:return F("RETRY_WAIT");
    default:           return F("?");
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
