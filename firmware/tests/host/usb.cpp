#include "MqttTransport.h"
#include <cassert>
#include <cstdio>
FakeSerial Serial;
uint32_t clockMs;
uint32_t millis() { return clockMs; }
void expect(bool expected) {
  bool ok=!expected;
  assert(mqttPollPublish(&ok) && ok==expected);
  assert(!mqttPollPublish(&ok));
  assert(!mqttIsPublishing());
}
int main() {
  mqttBegin();
  assert(mqttPublish("{}",2,4294967295U));
  assert(Serial.tx=="MQTT_PUB sjit/fleet/BUS_001/telemetry {}\r\n");
  assert(!mqttPublish("{}",2,1));
  Serial.feed("BRIDGE_ACK 4294967294\nBRIDGE_ACK 4294967296\nBRIDGE_ACK -1\nBRIDGE_ACK 4294967295x\n");
  mqttService();
  mqttService();
  assert(mqttIsPublishing());
  Serial.feed("BRIDGE_ACK 4294967295\r\n");
  mqttService();
  expect(true);

  assert(mqttPublish("{}",2,0));
  Serial.feed("BRIDGE_ACK \nBRIDGE_ACK 0\r0\nBRIDGE_ACK 00000000000000000000000000\n");
  mqttService();
  assert(mqttIsPublishing());
  Serial.feed("BRIDGE_NACK 0\nBRIDGE_ACK 0\n");
  mqttService();
  expect(false);
  clockMs=UINT32_MAX-3000;
  assert(mqttPublish("{}",2,9));
  clockMs+=7999;
  mqttService();
  assert(mqttIsPublishing());
  ++clockMs;
  Serial.feed("BRIDGE_ACK 9\n");
  mqttService();
  expect(false);
  assert(mqttPublish("{}",2,10));
  Serial.feed("BRIDGE_ACK 9\nBRIDGE_ACK 10\n");
  mqttService();
  expect(true);
  std::puts("USB: correlated ACK/NACK, malformed/overflow/wrong sequences, disconnected timeout and clock wrap, late ACK, recovery");
}
