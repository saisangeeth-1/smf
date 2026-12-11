# M6.7 physical LTE integration

## M7 laptop handoff

The laptop remains the backend host. Use the release guide for startup, Android ADB reverse and the physical acceptance items still outstanding. [M7 laptop release guide](../M7-LAPTOP-RELEASE.md)


Integration target: `feat/physical-lte-integration` at `0cec123`. The hardware team's bench firmware came from `D:\SMF-Hardware-Latest\SmartFleet_Embedded` and was previously exercised with its SQLite development stack. This milestone uses the repository's Docker Compose, Mosquitto, FastAPI and PostgreSQL/PostGIS pipeline.

## Implementation and review

| Change | Details |
| --- | --- |
| Firmware split | `LteModem` owns cellular bring-up, data context activation and IP verification, NITZ/NTP, CA provisioning and TLS. `MqttTransport` owns SIMCom MQTT and USB bridge delivery. `ConnState` provides watchdog setup and retry backoff. `DeviceIdentity` defines the topic and defaults. `Config.h` and `Secrets.example.h` provide local configuration. The coordinator and LCD render the modem stages and publish result. The legacy `LTE.cpp` and `LTE.h` were removed. |
| H01 EEPROM | Two alternating 256-reading reservations retain the baseline EEPROM addresses and recognize its SMF1 records. SMF2 adds CRC validation and writes the commit marker last. Allocation waits for the final EEPROM write and verifies it before issuing a number. Reboot skips unused numbers in the reserved block. Comparison is modular across `uint32_t` rollover. If both records are invalid and any journal byte is nonblank, firmware suppresses transmission until the journal is serviced. A blank board still requires an identity unused by the simulator. |
| H02 GPS | After a valid sampled fix, loss heartbeats retain its coordinates and UTC `fix_time`, set `gps_valid:false` and report zero speed. The firmware samples on a 5,000 ms cadence and keeps the newest pending sample through short transport stalls. Before the first fix it sends no position. The serializer self-test checks zero speed, retained coordinates and the retained timestamp. |
| H03 USB | `MqttTransport` checks complete lines, matches unsigned 32-bit sequences and expires the wait after eight seconds. The Python bridge keeps its existing protocol and bounded queue. It now checks that Paho actually completed the publish, including when the wait returns on timeout, and dry-run validation emits no success ACK. `DATA: SENT` follows the correlated broker acknowledgement. |
| H04–H06 LTE | Cellular monitoring owns the UART for its registration and signal pass. An accepted MQTT publish owns its exchange until completion. The 20-second monitoring deadline is armed on connection, and publish success leaves that deadline intact. Broker disconnect, modem reset, PDP loss, command timeout and cancellation release the app's in-flight slot. The sender can resume with a new sample. An uncertain transmission may already have reached the broker, and prolonged outages can lose samples. |
| H07 TLS | The modem is configured for TLS 1.2, CA-based server authentication, certificate-date checks and SNI. The NTP result is awaited and the modem clock is checked for a plausible year before TLS. A configured APN takes precedence. Blank APN selects a recognized carrier name (Jio, Airtel, Vi or BSNL), and an unknown carrier requires an override. The compatible default attempts `ignorecertCN=0` and tolerates a plain `ERROR` on older revisions. Set `LTE_REQUIRE_HOSTNAME_COMMAND=1` to require the setting in deployment, and verify hostname rejection on the actual modem. CA rotation uses a different filename so a same-named cached CA cannot silently stand in for the new one. |
| H08 watchdog | An AVR startup hook clears the reset flag and disables any inherited short watchdog timeout. The sketch enables an eight-second watchdog after LCD/GNSS setup and services it on every loop. The Arduino AVR Wire timeout bounds a stuck I²C call. Verify the actual UNO bootloader (Optiboot or another watchdog-capable bootloader) and the reset behavior on the bench. |
| Backend and broker | The same telemetry v1 contract, QoS 1 and REST/WS endpoints apply. The ingest service uses the existing bus/fix-time history index to reject a replayed sequence at the currently held GPS epoch. New sequences with that same fix time can advance `received_at`. An older epoch is rejected, and a newer epoch can carry a lower sequence after reboot. The latest-row duplicate rule still applies, so reuse of the current sequence for the same device can drop a new fix. Both Compose definitions accept an optional local Mosquitto password file alongside their existing accounts. The existing ACL restricts a device username to its own bus topic. |

The sketch readme and testing guide link to this runbook. Changes to the bridge, PostgreSQL regression tests, Compose and `.gitignore` accompany the firmware. No schema migration is needed. The web and mobile source trees were left untouched.

## Windows PowerShell bring-up

### 1. Start the existing backend and check it

~~~powershell
Set-Location D:\SMF
docker compose config -q
docker compose up -d --build
docker compose exec -T backend alembic upgrade head
docker compose ps
Invoke-RestMethod http://127.0.0.1:8000/api/health
$PgUser = 'sjit_fleet'  # adjust if the existing Compose environment overrides it
$PgDb = 'sjit_fleet'
docker compose exec -T postgres pg_isready -U $PgUser -d $PgDb
~~~

Wait for healthy PostgreSQL, Mosquitto and backend services. The health endpoint should report connected database and MQTT dependencies. Provision an admin only if the live stack lacks an appropriate account.

~~~powershell
docker compose exec backend python -m app.db.provision_admin --username YOUR_ADMIN
~~~

### 2. Reserve an identity and install the per-bus broker account

Use `BUS_001` / `DEV_001` only if that pair is registered and reserved for this unit with no prior publisher data. For an occupied simulator range, have the operator register a fresh bus/device pair. The example below is a **development** assignment using a spare `BUS_121` and `DEV_121`. Use the actual assigned pair for hardware and keep it excluded from simulator runs. The insert fails on an existing assignment and preserves its records.

~~~powershell
$BusId = 'BUS_121'
$DeviceId = 'DEV_121'
$Topic = "sjit/fleet/$BusId/telemetry"
@'
BEGIN;
INSERT INTO buses (bus_id, registration, route_name, display_name, is_active, is_dev_seed)
VALUES (:'bus', :'bus', 'LTE test', 'LTE test vehicle', true, false);
INSERT INTO devices (device_id, bus_id, is_active, is_dev_seed)
VALUES (:'device', :'bus', true, false);
COMMIT;
'@ | docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U $PgUser -d $PgDb -v "bus=$BusId" -v "device=$DeviceId"
~~~

If using an existing dedicated assignment, query the bus/device pair and its history before enabling transmission. Do not replace a device ID with history in place because telemetry references that ID.

~~~powershell
@'
SELECT b.bus_id, d.device_id, b.is_active, d.is_active
FROM buses b JOIN devices d USING (bus_id) WHERE b.bus_id = :'bus';
SELECT device_id, sequence, fix_time, received_at
FROM latest_positions WHERE bus_id = :'bus' OR device_id = :'device';
SELECT count(*) AS existing_rows
FROM telemetry_history WHERE bus_id = :'bus' OR device_id = :'device';
'@ | docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U $PgUser -d $PgDb -v "bus=$BusId" -v "device=$DeviceId"

$MqttConfig = (Resolve-Path .\mosquitto\config).Path
$PassFile = Join-Path $MqttConfig 'device-pwfile'
$CreateArgs = @()
if (-not (Test-Path -LiteralPath $PassFile)) { $CreateArgs = @('-c') }
docker run --rm -it --entrypoint mosquitto_passwd --mount "type=bind,source=$MqttConfig,target=/config" eclipse-mosquitto:2.0.20 @CreateArgs /config/device-pwfile $BusId
docker compose up -d --no-deps --force-recreate mosquitto
docker compose ps
~~~

Enter a distinct password at the prompt. For the modem AT string, use a high-entropy password from an AT-safe alphabet such as letters, digits, underscores and hyphens. Use the bus ID as the MQTT username. Restrict access to the ignored hash file and to the local plaintext firmware header. A duplicate username in the merged password file blocks broker startup.

### 3. Provide a reachable TLS endpoint

**Temporary Windows bench endpoint.** The development broker binds host ports 1883 and 8883 to loopback. Arrange a short-lived approved TCP relay or routed test network reachable from the SIM on a named endpoint. Forward only the TLS listener to `127.0.0.1:8883`. Use raw TCP passthrough if the modem is expected to verify the Mosquitto certificate. If the approved relay terminates TLS, the modem verifies the relay certificate and you must also secure the upstream hop. Use a certificate with the endpoint DNS name in its SAN and provision the matching CA. The default dev certificate covers `mosquitto`, `localhost` and `127.0.0.1` and needs replacement for a different DNS endpoint. Keep the original local SANs when replacing a development certificate if local tools use those names. Avoid rotating the CA used by a running backend until its trust material is ready.

If the approved TCP relay can reach this Windows PC on a private interface, use an elevated PowerShell to bridge private TCP 8883 to the loopback listener. Forward the relay's named TLS port to this private IP and restrict the Windows ingress rule to the relay's address. Skip this step when the relay agent connects to localhost directly.

~~~powershell
$PcPrivateIp = '192.168.1.20'   # replace with the Windows interface used by the relay
$RelaySource = '192.168.1.30'  # replace with the relay IP as seen by Windows
netsh interface portproxy add v4tov4 listenaddress=$PcPrivateIp listenport=8883 connectaddress=127.0.0.1 connectport=8883
New-NetFirewallRule -Name 'SMF-LTE-Bench-Relay' -Direction Inbound -Action Allow -Protocol TCP -LocalAddress $PcPrivateIp -LocalPort 8883 -RemoteAddress $RelaySource
~~~

Verify reachability from the intended carrier network before flashing. When the bench test ends, disable the upstream relay, then run `netsh interface portproxy delete v4tov4 listenaddress=$PcPrivateIp listenport=8883` and `Remove-NetFirewallRule -Name 'SMF-LTE-Bench-Relay'` if you added these rules.

The following checks the host and certificate without installing a new trust root. Use the public CA PEM for the actual endpoint and an OpenSSL executable, for example Git for Windows' bundled binary.

~~~powershell
$BrokerHost = 'YOUR_APPROVED_MQTT_DNS'
$BrokerPort = 8883
$BrokerCa = 'C:\path\to\broker-public-ca.pem'
$OpenSsl = 'C:\Program Files\Git\usr\bin\openssl.exe'
Test-NetConnection $BrokerHost -Port $BrokerPort
'' | & $OpenSsl s_client -connect ("${BrokerHost}:$BrokerPort") -servername $BrokerHost -verify_hostname $BrokerHost -verify_return_error -CAfile $BrokerCa -brief
~~~

**Permanent college server.** Follow the repository deployment guide for HTTPS/WSS, production environment configuration and backup procedures. Give the broker a stable DNS name with a matching certificate, set `MQTT_TLS_BIND` to the intended server interface, and restrict TCP 8883 access to the fleet network. Start production with the production Compose file, its own environment and the college's real inventory. The production broker uses TLS-only MQTT. After installing the per-bus password hash and certificates, recreate only Mosquitto first if the rest of the production stack is already running.

~~~powershell
docker compose --env-file .env.prod -f compose.prod.yaml config -q
docker compose --env-file .env.prod -f compose.prod.yaml up -d --build
docker compose --env-file .env.prod -f compose.prod.yaml ps
~~~

[Deployment guide](../DEPLOYMENT-GUIDE.md)

### 4. Provision the modem CA and configure the sketch

~~~powershell
$Sketch = (Resolve-Path .\firmware\SmartFleet_Embedded).Path
$Local = Join-Path $Sketch 'Secrets.local.h'
if (-not (Test-Path -LiteralPath $Local)) {
    Copy-Item (Join-Path $Sketch 'Secrets.example.h') $Local
}
notepad.exe $Local
git check-ignore firmware/SmartFleet_Embedded/Secrets.local.h firmware/SmartFleet_Embedded/CaCertPem.h mosquitto/config/device-pwfile
~~~

Set `BUS_ID`, `DEVICE_ID`, `MQTT_HOST`, `MQTT_PORT`, `MQTT_USER` and `MQTT_PASSWORD`. Set the carrier `LTE_APN` if known, enable `CONFIG_PLACEHOLDERS_REPLACED`, leave `MQTT_TLS_ENABLED` at `1` and set `LTE_REQUIRE_HOSTNAME_COMMAND` to `1` when qualifying the college modem revision. Use a versioned `LTE_CA_CERT_FILE` (for example `smartfleet_v2.pem`), with an ASCII filename short enough for the 64-byte modem line buffer.

- **Existing modem CA file.** With the UNO UART disconnected, use a terminal at the modem's active baud. Query `AT+CCERTLIST` and confirm the intended filename. If provisioning manually, use the SIMCom `AT+CCERTDOWN="<filename>",<byte-count>` flow for the public PEM bytes at the prompt, then expect `OK`. Enter no extra bytes after the PEM. For rotation, use a fresh name and update `LTE_CA_CERT_FILE`, or remove the specific retired test file through the modem and provision it again.
- **Generated header.** Generate `CaCertPem.h` from the actual public CA. On bring-up the sketch uploads the file when its name is absent. An existing filename alone gives no evidence that its bytes match the current CA. A new CA requires a new filename or explicit manual replacement of the old modem file.

~~~powershell
$Pem = [IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $BrokerCa).Path)
if (-not [Text.Encoding]::ASCII.GetString($Pem).StartsWith('-----BEGIN CERTIFICATE-----')) {
    throw 'Expected a public PEM certificate'
}
$Hex = $Pem | ForEach-Object { '0x{0:X2}' -f $_ }
[IO.File]::WriteAllLines((Join-Path $Sketch 'CaCertPem.h'), [string[]]@(
    '#pragma once',
    '#include <Arduino.h>',
    ('static const uint8_t CA_CERT_PEM_BYTES[] PROGMEM = {' + ($Hex -join ',') + '};'),
    'static const uint16_t CA_CERT_PEM_LEN = sizeof(CA_CERT_PEM_BYTES);'
))
~~~

### 5. Flash the UNO

Use a board and supply appropriate for the A7672S breakout and share ground. The hardware team used NEO-6M TX on D4, optional GNSS RX on D5, external debug TX on D6, LED on D7, LCD on A4/A5 and the modem on D0/D1. Check the breakout's UART reference and power requirements. Disconnect the modem UART from D0/D1 during upload and keep the LTE antenna connected during operation.

~~~powershell
arduino-cli board list
$Com = 'COM7'  # replace with the actual UNO port
$Mode = '-DTEST_MODE=3 -DDEBUG_MODE=2'  # bring-up diagnostics first
arduino-cli compile --fqbn arduino:avr:uno --build-property "compiler.cpp.extra_flags=$Mode" --output-dir "$env:TEMP\smf-uno" $Sketch
arduino-cli upload --fqbn arduino:avr:uno --port $Com --input-dir "$env:TEMP\smf-uno" $Sketch
~~~

Reconnect modem UART after powering down. Use a voltage-appropriate external USB-UART adapter on D6 at 57600 for `DEBUG_MODE=2`, with common ground. Confirm SIM, registration, signal, PDP/IP, clock, certificate and MQTT readiness. Repeat compile and upload with `-DTEST_MODE=0 -DDEBUG_MODE=0` for standalone or `-DTEST_MODE=0 -DDEBUG_MODE=2` for external debug. For the USB bridge use `-DTEST_MODE=0 -DDEBUG_MODE=1` without the modem on D0/D1.

### 6. Verify MQTT and PostgreSQL independently

Use a subscriber with ingest/read access inside the development broker. It uses the existing container environment so the password is absent from PowerShell history. Run this command before enabling the Arduino, replacing the example topic if needed.

~~~powershell
docker compose exec -T mosquitto sh -lc 'mosquitto_sub -h 127.0.0.1 -p 1883 -u "$MQTT_USER" -P "$MQTT_PASSWORD" -t "sjit/fleet/BUS_121/telemetry" -q 1 -v -C 3 -W 120'
~~~

Obtain an outdoor GPS fix. Confirm three distinct v1 sequences, correct identity, GPS position and approximately five-second cadence. Modem publish success or a USB bridge ACK is a broker acknowledgement. Confirm commitment separately against PostgreSQL.

~~~powershell
@'
SELECT bus_id, device_id, sequence, gps_valid, latitude, longitude,
       speed_kmh, fix_time, received_at
FROM telemetry_history WHERE bus_id = :'bus' AND device_id = :'device'
ORDER BY received_at DESC LIMIT 12;
SELECT sequence, gps_valid, fix_time, received_at
FROM latest_positions WHERE bus_id = :'bus' AND device_id = :'device';
'@ | docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U $PgUser -d $PgDb -v "bus=$BusId" -v "device=$DeviceId"
~~~

### 7. Watch authenticated web and mobile together

In a separate PowerShell session, start the web dashboard against the local backend.

~~~powershell
Set-Location D:\SMF\web
$env:VITE_DATA_SOURCE = 'live'
$env:VITE_API_BASE_URL = 'http://127.0.0.1:8000'
npm.cmd run dev -- --host 127.0.0.1
~~~

Open `http://127.0.0.1:5173` and sign in. For an existing Android development build on a connected device, run `adb devices` and `adb reverse tcp:8000 tcp:8000`. In the mobile app choose **Settings → Live Backend**, enter `http://127.0.0.1:8000` and sign in. For a deployed server, open the HTTPS dashboard and use that same HTTPS base URL in mobile. Select the assigned bus on both clients and compare the sequence and updates with PostgreSQL.

### 8. Verify failure and recovery on the bench

- GPS loss after a valid fix. Move the GNSS receiver to a location without a usable sky view while retaining cellular connectivity. Verify repeated `gps_valid:false` and zero speed, unchanged coordinates and `fix_time`, advancing `received_at`, and stale GPS without marker movement. Return to open sky and verify a valid newer fix. On a cold boot without any fix, verify silence until the first valid position.
- LTE loss. On a dedicated test endpoint, temporarily block the test relay or test-broker ingress, then restore it. Confirm failed delivery and automatic reconnection followed by a new committed reading. Keep the transmitting LTE antenna attached.
- Reset. Reset the UNO during a transmission and again around a sequence reservation boundary. Confirm no repeating reset loop and verify the next published sequence against database history. Exercise the bootloader/watchdog on the exact UNO revision. Power-loss recovery requires a separate bench test.
- TLS security. On the test endpoint, check that a certificate from an untrusted CA, a trusted chain for an incorrect hostname and an expired certificate each fail before MQTT data is sent. Validate the actual negotiated TLS version, modem clock and SNI behavior on the target revision. Record firmware revision from `ATI`, endpoint, CA fingerprint and the outcome of each check. Require a passing hostname check for deployment.
- USB. Stop the bridge program or disconnect its broker access. The LCD must time out without `DATA: SENT`. Restore the connection and confirm the indication only after the matching bridge acknowledgement. Keep the serial monitor closed while the bridge owns the COM port.

## Verification record

### Arduino UNO build matrix

Arduino CLI 1.2.2, `arduino:avr@1.8.7`, TinyGPSPlus 1.0.3 and LiquidCrystal I2C 1.1.2. The CLI, core and libraries were provisioned in temporary staging storage. LTE builds used synthetic settings with configuration enabled to retain the real transport code. The separate provisioning build embedded the repository's local public development CA.

| Build | `TEST_MODE` / `DEBUG_MODE` | Flash (B) | Static SRAM (B) | SRAM left (B) |
| --- | --- | ---: | ---: | ---: |
| Normal USB bridge | 0 / 1 | 20,032 | 1,275 | 773 |
| GNSS raw | 1 / 1 | 11,412 | 865 | 1,183 |
| GNSS parsed | 2 / 1 | 15,874 | 883 | 1,165 |
| JSON self-test | 4 / 1 | 20,138 | 1,153 | 895 |
| LTE bring-up | 3 / 2 | 22,206 | 1,311 | 737 |
| Standalone LTE TLS | 0 / 0 | 27,230 | 1,510 | 538 |
| LTE TLS with external debug | 0 / 2 | 29,318 | 1,673 | 375 |
| Standalone LTE TLS with embedded CA | 0 / 0 | 28,632 | 1,512 | 536 |

All eight fit the UNO's 32,256 B flash and 2,048 B SRAM limits. The debug build has the narrowest measured headroom. The remainder must accommodate telemetry formatting, library calls and interrupts. Use the standalone image for the sustained bench run and measure hardware stack high-water before relying on the debug configuration for prolonged operation.

### Regression results

| Check | Result |
| --- | --- |
| Host firmware fixtures | Passed EEPROM blank initialization, wear boundaries, interrupted writes, checksum failure, legacy record migration and rollover. Passed USB ACK/NACK parsing, wrong/malformed reply handling, disconnected timeout and resumption. Passed LTE monitor ownership and cadence under repeated QoS 1, timeout, broker/PDP loss, modem reset, forced cancellation and successful publishing after each fault. Run from the repository root with `wsl.exe -d Ubuntu-24.04 -- bash firmware/tests/host/run.sh` or with Bash and g++ on Linux. |
| Backend | 20 passed against a disposable PostGIS 17.3.5 container, including repeated GPS-loss heartbeats preserving the original fix time, same-fix replay rejection and lower sequence on a newer post-reboot fix. The live fleet database was left intact. |
| Python serial bridge | 7 passed, including genuine completion, publish timeout and dry-run acknowledgement cases. |
| Simulator | 16 passed. Existing Starlette test-client deprecation warning. |
| Mosquitto / Compose | Development and production Compose config validation passed. On an isolated Mosquitto 2.0.20 instance using the new password-file startup path, valid TLS delivered the unit's own QoS 1 topic, cross-bus publish was denied, and an untrusted CA was rejected by the client. |
| Web | Typecheck and lint passed, 61 tests passed and production build succeeded with the Vite large-chunk warning. |
| Mobile | TypeScript and Expo lint passed. Four tests passed using the existing web Vitest runner because the mobile package has no local Vitest dependency or test script. |

The latest-position replay check is limited to sequences at the current GPS epoch and existing retained history. It is not transport-level replay protection. No live telemetry was generated for these software tests, and the JSON self-test was compiled for the UNO without execution on the board.

The host-side serial fixture exercises software command sequencing. Actual SIM timings, SIMCom TLS enforcement on the deployed revision, GNSS behavior, hardware stack high-water, watchdog reset and end-to-end authenticated web/mobile display still require physical testing.

The local password file stores hashes. The AVR image contains the configured credentials, so protect compiled binaries as well as `Secrets.local.h`. The MQTT username limits the publish topic; backend enrollment independently checks the device ID. Rotate any exposed device password and review the broker's restricted network exposure. The sender retains bounded working state and PostgreSQL commitment must be verified independently.

## Rollback

Stop the hardware sender and take the temporary TLS relay offline. Back up the working-tree patch and any original board image before changing either. Use backup branch `backup/pre-lte-integration` (baseline `0cec123`) as the application source for rollback. Keep PostgreSQL and Mosquitto volumes and existing telemetry. Restore the previous broker configuration and recreate the broker service only if needed, then confirm health. If rolling back the firmware, the legacy allocator does not understand SMF2 journal records. Use a separately enrolled clean identity before publishing legacy firmware, or use a reviewed maintenance procedure to reserve a safe legacy sequence range before re-enabling the old identity. Leave the physical unit offline until its assignment is safe.

References for the modem commands. [SIMCom A76XX AT manual, TLS and certificate commands](https://files.waveshare.com/wiki/A7670E-Cat-1-GNSS-HAT/A76XX_Series_AT_Command_Manual_V1.09.pdf#page=423), [SIMCom A76XX AT manual, NTP result](https://edgehax.com/wp-content/uploads/2023/12/A7672S_Series_AT_Command_Manual_V1.09.pdf#page=313).
