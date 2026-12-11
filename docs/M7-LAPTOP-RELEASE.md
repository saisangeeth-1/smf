# M7 laptop release candidate

## Start and stop

From Windows PowerShell 5.1 in `D:\SMF`:

~~~powershell
.\ops\start-smf.ps1
.\ops\start-smf.ps1 -Metro
.\ops\start-smf.ps1 -SimulatorBuses 30
.\ops\stop-smf.ps1 -KeepDocker
.\ops\stop-smf.ps1
~~~

Start with Docker Desktop running. The default starts only the existing PostgreSQL, Mosquitto and FastAPI services plus the live dashboard at [127.0.0.1:5173](http://127.0.0.1:5173/). Metro is optional on loopback 8081. Use ADB reverse for Metro if your Android development app needs it. The simulator is opt-in at 10, 30, 60 or 120 buses. It uses the existing MQTT publisher account over verified TLS and excludes BUS_121. The simulator writes to the stack it connects to. Use an isolated stack for reproducible load tests that preserve production history. Logs for managed apps are under ignored `.smf-run/`. Shutdown stops only managed app processes and, by default, the Compose services. Database and broker volumes are preserved.

A backend code change requires one `docker compose build backend` followed by `docker compose up -d --no-deps backend`. Regular starts reuse existing images. Local browser and native Android origins are explicitly listed in the development defaults and `.env.example`. If a laptop uses a different origin, add the exact origin to its ignored `.env` and recreate only the backend. Production Compose requires its own explicit allowlist.

## Android standalone

Build with `.\ops\build-android-release.ps1` from the repository root, using the existing generated Android project. With dependencies cached, add `-Offline`. If the Android project is absent, run `node node_modules/expo/bin/cli prebuild --platform android --no-install` from `mobile` after verifying the local Expo dependencies are present. The Expo config plugin and build script apply the same Android network policy. The release build targets ARM64 and x86_64 and contains the bundled JavaScript and assets.

~~~powershell
adb devices
adb reverse tcp:8000 tcp:8000
adb install -r .\mobile\android\app\build\outputs\apk\release\app-release.apk
~~~

In the app choose **Settings → Live Backend**, enter `http://127.0.0.1:8000` and sign in as an existing administrator. The app stores the token in SecureStore and associates it with the backend origin. Android cleartext is restricted to loopback. For non-loopback access, use an HTTPS backend URL with a matching hostname and normal certificate validation. Keep signing keys and passwords outside Git.

**APK** [app-release.apk](../mobile/android/app/build/outputs/apk/release/app-release.apk), 87,980,559 bytes. Package `com.anonymous.mobile`, version 1.0.0 (1). SHA-256 `4E3EBA28DC24FFF3C0E597E3AE54093FF0FE099C6BA39DAE1AE4C86BB07970F4`. This is signed for local review using the existing Android debug certificate. Retaining the existing package ID and signer supports updating a compatible local development install.

## Hardware connectivity

COM10 and BUS_121 / DEV_121 remain reserved for the Arduino. Use the existing local USB bridge with the TLS endpoint at `127.0.0.1:8883`. Firmware standalone settings remain in the ignored `Secrets.local.h` with configurable host, port, APN and per-bus credentials. Use the modem's CA-file mechanism or generated CA header. The MQTT telemetry topic is `sjit/fleet/BUS_121/telemetry` at QoS 1. Verification of real GPS fixes, SIM reachability, modem TLS hostname behavior and hardware recovery is deferred. [Physical integration runbook](hardware/PHYSICAL-LTE-INTEGRATION.md)

## Release checks

| Scope | Result |
| --- | --- |
| Web | Typecheck and lint passed, 64 tests passed and Vite built with its existing large-chunk warning. |
| Mobile | Typecheck and lint passed. Ten tests passed using the installed web Vitest runner. |
| Firmware and simulator | The M6.7 EEPROM/UART host fixtures, seven Python serial bridge tests and 16 simulator tests passed. |
| Auth and enrollment | Isolated stack required authentication and rejected an untrusted WebSocket origin. Authenticated inventory contained all 121 registrations before positions existed. BUS_121 appeared as offline in the dashboard without a marker or placeholder coordinates. |
| 30-bus isolated simulator | 30 active bus IDs on the authorized WebSocket, 48 committed packets and 30 latest REST positions. |
| 120-bus isolated simulator after restart | 120 active bus IDs on the authorized WebSocket, 180 newly committed packets and 120 latest REST positions. No workload included BUS_121. |
| Browser interaction | Headless Edge verified the login gate, signed-in fleet, missing-position row, bus selection, Follow Bus, Fit All, fleet retention while disconnected and recovery in the same tab. |
| Windows service scripts | PowerShell 5.1 parsed all three scripts. Startup, managed web shutdown with Docker preserved, and a second startup passed. Optional Metro reported packager-status:running and stopped cleanly. |
| PostgreSQL regressions | 20 passed against isolated PostGIS, including repeated invalid-GPS and replay coverage. Existing Starlette test-client deprecation warning. |
| Android artifact | ARM64 and x86_64 release built and passed Android release lint. APK Signature Scheme v2 verified with the existing Android debug certificate. The package is non-debuggable, embeds the Android JS bundle and includes the loopback-only network policy. |

## Issue disposition

- **001**. The existing web session gate was retained. Logout now locks the dashboard and clears its fleet immediately. The signed-out browser test observed the login screen before any map mount.
- **002–004**. Exact laptop origins are durable. REST metadata and snapshots remain independent of WebSocket success. The clients preserve valid readings, distinguish authorization/policy closes and bound retries where the authorization state is inaccessible. An opaque browser handshake failure uses the authenticated REST result and cannot reveal a server policy reason directly.
- **005**. Recovery rejects stale same-fix contact times while continuing to admit a fresh fix after device sequence reset. The simulator restart recovered in an existing authenticated tab.
- **006**. The follow camera reacts to changes in the selected bus coordinates instead of restarting on unrelated fleet updates. Existing marker smoothing remains in use. Authenticated Android follow testing remains pending. The emulator launched and displayed the standalone map.
- **007**. The reported EventEmitter startup failure remains intermittent. The existing package set produced a release build. The dual-ABI release launched in the x86_64 emulator without Metro and displayed the MapLibre map and administrator sign-in. The emulator UI automation did not complete the authenticated live session. The reported Metro-cache failure was not reproduced.
- **008**. Both lists and totals use inventory independently of positions. The headless browser showed BUS_121 before any telemetry was received. The Android fleet implementation is covered by unit checks. Authenticated Android fleet validation remains pending.

Dashboard and API stay on loopback. Map tiles still depend on the existing mapping provider. Use a release signer controlled by the project before wider distribution.
