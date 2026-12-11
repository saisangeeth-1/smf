/*
 * MqttTransport.h - Hardware-independent MQTT publish transport
 *
 * Uses SIMCom A7672S native AT+CMQTT* when LTE_ENABLED == 1, or USB Serial
 * MQTT_PUB bridge output when LTE_ENABLED == 0 (DEBUG_MODE 1).
 */
#ifndef MQTT_TRANSPORT_H
#define MQTT_TRANSPORT_H

#include <Arduino.h>

void     mqttBegin();
void     mqttService();
bool     mqttIsConnected();
bool     mqttIsPublishing();
/* A successful submission borrows json until exactly one result is polled. */
bool     mqttPublish(const char *json, uint16_t len, uint32_t sequence);
bool     mqttPollPublish(bool *ok);
int16_t  mqttLastPubResult();

const __FlashStringHelper *mqttStateName();

#endif /* MQTT_TRANSPORT_H */
