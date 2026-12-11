/*
 * Secrets.example.h - Template for local cellular & MQTT credentials.
 *
 * Copy this file to Secrets.local.h (git-ignored) and fill in your real
 * carrier APN, reachable MQTT TLS broker host, and device credentials.
 * NEVER commit Secrets.local.h or real passwords/PINs.
 */
#ifndef SECRETS_LOCAL_H
#define SECRETS_LOCAL_H

/* Set a registered pair reserved for this unit. Keep BUS_ID equal to MQTT_USER. */
// #define BUS_ID              "BUS_001"
// #define DEVICE_ID           "DEV_001"

/* Nonempty takes precedence. Empty enables known carrier-name detection. */
#define LTE_APN              ""

/* Use a new filename when rotating the CA, including with CaCertPem.h. */
// #define LTE_CA_CERT_FILE    "smartfleet_ca_v2.pem"

/* Set to 1 on modem revisions that support ignorecertCN for mandatory hostname checking. */
// #define LTE_REQUIRE_HOSTNAME_COMMAND 1

/* Reachable MQTT broker host (public domain/IP or tunnel hostname, NOT 127.0.0.1 for LTE) */
#define MQTT_HOST            "YOUR_MQTT_BROKER_HOST"
#define MQTT_PORT            8883
#ifndef MQTT_TLS_ENABLED
#define MQTT_TLS_ENABLED     1          /* 1 = TLS v1.2 with CA cert verification (required for LTE) */
#endif
#define MQTT_USER            "YOUR_MQTT_USER"
#define MQTT_PASSWORD        "YOUR_MQTT_PASSWORD"   /* never logged */

/* Set to 1 in Secrets.local.h once all placeholders above are replaced */
#ifndef CONFIG_PLACEHOLDERS_REPLACED
#define CONFIG_PLACEHOLDERS_REPLACED  0
#endif

#endif /* SECRETS_LOCAL_H */
