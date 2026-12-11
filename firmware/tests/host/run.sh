#!/usr/bin/env bash
set -euo pipefail

tests=$(cd "$(dirname "$0")" && pwd)
sketch=$(cd "$tests/../../SmartFleet_Embedded" && pwd)
scratch=$(mktemp -d)
cleanup() {
  find "$scratch" -maxdepth 1 -type f -delete
  rmdir "$scratch"
}
trap cleanup EXIT

# Exclude local credentials and the optional modem CA from the host fixture.
cp "$sketch"/{Config.h,DeviceIdentity.h,Debug.h,Secrets.example.h,ConnState.cpp,ConnState.h,SequenceManager.cpp,SequenceManager.h,LteModem.cpp,LteModem.h,MqttTransport.cpp,MqttTransport.h} "$scratch/"
cat > "$scratch/Secrets.local.h" <<'EOF'
#define CONFIG_PLACEHOLDERS_REPLACED 1
#define LTE_APN "jionet"
#define MQTT_HOST "broker.example.test"
#define MQTT_PORT 8883
#define MQTT_USER "BUS_001"
#define MQTT_PASSWORD "synthetic-fixture-unit"
#define MQTT_TLS_ENABLED 1
EOF

compiler='g++'
flags=(-std=c++20 -Wall -Wextra -I "$scratch" -I "$tests")
"$compiler" "${flags[@]}" -o "$scratch/sequence" "$tests/sequence.cpp" "$scratch/SequenceManager.cpp"
"$scratch/sequence"
"$compiler" "${flags[@]}" -DDEBUG_MODE=1 -Wno-unused-function -o "$scratch/usb" \
  "$tests/usb.cpp" "$scratch/MqttTransport.cpp"
"$scratch/usb"
"$compiler" "${flags[@]}" -DDEBUG_MODE=0 -o "$scratch/lte" \
  "$tests/lte.cpp" "$scratch/MqttTransport.cpp" "$scratch/LteModem.cpp" "$scratch/ConnState.cpp"
"$scratch/lte"