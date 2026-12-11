/*
 * DeviceIdentity.h - Bus and device identity (matches smf-main seed & Mosquitto ACL)
 */
#ifndef DEVICE_IDENTITY_H
#define DEVICE_IDENTITY_H

#ifndef DEVICE_ID
#define DEVICE_ID          "DEV_001"
#endif
#ifndef BUS_ID
#define BUS_ID             "BUS_001"
#endif
#define MQTT_TOPIC_PREFIX  "sjit/fleet"
#define MQTT_TOPIC         MQTT_TOPIC_PREFIX "/" BUS_ID "/telemetry"
#define MQTT_CLIENT_ID     "sf-" BUS_ID

#endif /* DEVICE_IDENTITY_H */
