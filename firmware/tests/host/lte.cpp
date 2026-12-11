#include "LteModem.h"
#include "MqttTransport.h"
#include <cassert>
#include <cstdio>
FakeSerial Serial;
uint32_t clockMs;
uint32_t millis() { return clockMs; }
enum class Fault { None, BrokerLost, ModemReset, Timeout, Cancel, PdpLost };
Fault fault;
unsigned registrationQueries;
unsigned pubCommands;
bool monitorOwned;
bool dataExpected;
void respond(std::string command) {
  const char *ok="\r\nOK\r\n";
  if (dataExpected) { dataExpected=false; Serial.feed(ok); return; }
  if (command=="AT+CEREG?\r") {
    ++registrationQueries;
    monitorOwned=lteLinkState()==LTE_LINK_UP;
    Serial.feed("\r\n+CEREG: 0,1\r\nOK\r\n");
  } else if (command=="AT+CSQ\r") {
    Serial.feed("\r\n+CSQ: 20,0\r\nOK\r\n");
  } else if (command=="AT+CPIN?\r") {
    Serial.feed("\r\n+CPIN: READY\r\nOK\r\n");
  } else if (command=="AT+COPS?\r") {
    Serial.feed("\r\n+COPS: 0,0,\"Airtel\",7\r\nOK\r\n");
  } else if (command.starts_with("AT+CGDCONT")) {
    assert(command=="AT+CGDCONT=1,\"IP\",\"jionet\"\r"); // override wins
    Serial.feed(ok);
  } else if (command=="AT+CGATT?\r") {
    Serial.feed("\r\n+CGATT: 1\r\nOK\r\n");
  } else if (command=="AT+CGACT?\r") {
    Serial.feed("\r\n+CGACT: 1,1\r\nOK\r\n");
  } else if (command=="AT+CGPADDR=1\r") {
    Serial.feed("\r\n+CGPADDR: 1,\"10.2.3.4\"\r\nOK\r\n");
  } else if (command=="AT+CNTP\r") {
    Serial.feed("\r\nOK\r\n+CNTP: 0\r\n");
  } else if (command=="AT+CCLK?\r") {
    Serial.feed("\r\n+CCLK: \"26/12/11,11:00:00+00\"\r\nOK\r\n");
  } else if (command=="AT+CCERTLIST\r") {
    Serial.feed("\r\n+CCERTLIST: \"smartfleet_ca.pem\"\r\nOK\r\n");
  } else if (command=="AT+CMQTTSTART\r") {
    Serial.feed("\r\nOK\r\n+CMQTTSTART: 0\r\n");
  } else if (command.starts_with("AT+CMQTTCONNECT=")) {
    Serial.feed("\r\n+CMQTTCONNECT: 0,0\r\nOK\r\n");
  } else if (command.starts_with("AT+CMQTTTOPIC=") || command.starts_with("AT+CMQTTPAYLOAD=")) {
    dataExpected=true;
    Serial.feed("\r\n> ");
  } else if (command.starts_with("AT+CMQTTPUB=")) {
    ++pubCommands;
    switch (fault) {
      case Fault::None: Serial.feed("\r\nOK\r\n+CMQTTPUB: 0,0\r\n"); break;
      case Fault::BrokerLost: Serial.feed("\r\n+CMQTTCONNLOST: 0,1\r\n"); break;
      case Fault::ModemReset: Serial.feed("\r\nRDY\r\n"); break;
      case Fault::PdpLost: Serial.feed("\r\n+CGEV: NW PDN DEACT 1\r\n"); break;
      case Fault::Cancel: lteReportError(LTE_ERR_NETWORK_LOST,true); break;
      case Fault::Timeout: break;
    }
  } else {
    assert(command.starts_with("AT"));
    Serial.feed(ok);
  }
}
void tick() {
  clockMs+=20;
  lteService();
  mqttService();
  if (monitorOwned && !lteMqttCanUseAt()) assert(!mqttPublish("{}",2,1));
  if (!Serial.tx.empty()) {
    auto command=Serial.tx;
    Serial.tx.clear();
    respond(command);
  }
}
void connect() {
  for (int n=0; n<6000 && !mqttIsConnected(); ++n) tick();
  assert(mqttIsConnected());
}
void publish(Fault problem) {
  connect();
  fault=problem;
  assert(mqttPublish("{}",2,1));
  bool ok=false, got=false;
  for (int n=0; n<3000 && !got; ++n) {
    tick();
    got=mqttPollPublish(&ok);
  }
  assert(got && ok==(problem==Fault::None));
  assert(!mqttPollPublish(&ok));
  assert(!mqttIsPublishing());
  fault=Fault::None;
}
int main() {
  lteBegin();
  mqttBegin();
  connect();
  for (int counter=0; counter<6; ++counter) {
    publish(Fault::None);
    for (int n=0; n<240; ++n) tick();
  }
  assert(registrationQueries>=2 && monitorOwned);
  for (auto problem : {Fault::Timeout, Fault::BrokerLost, Fault::ModemReset, Fault::PdpLost, Fault::Cancel}) {
    publish(problem);
    publish(Fault::None);
  }
  assert(pubCommands==16);
  std::puts("LTE: owner exclusion during monitoring, 20-s scheduling under continuous QoS 1, broker loss/PDP loss/reset/timeout/cancel, one completion and resumed publish");
}
