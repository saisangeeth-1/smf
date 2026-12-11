# SmartFleet firmware testing

| Check | Test / debug mode | Expected result |
| --- | --- | --- |
| USB bridge | 0 / 1 | Open the Python bridge on the UNO COM port at 115200. A correlated broker acknowledgement briefly displays `DATA: SENT`. Dry run, timeouts and `NACK` responses do not display success. |
| Raw GNSS | 1 / 1 | The serial monitor shows raw NMEA sentences. |
| Parsed GNSS | 2 / 1 | The serial monitor shows parser counters and fix details about once per second. |
| LTE bring-up | 3 / 2 | External debug TX on D6 at 57600 shows SIM, registration, PDP/IP, clock, CA and TLS MQTT setup. |
| JSON self-test | 4 / 1 | The serial monitor reports validation and formatting results, including retained GPS-loss coordinates and time. |
| Standalone LTE | 0 / 0 or 2 | Data publishes when GPS and the broker are ready. The LCD shows the publish outcome. |

Disconnect the modem UART during uploads and when using USB serial mode. Use the [M6.7 runbook](../../docs/hardware/PHYSICAL-LTE-INTEGRATION.md) for the verified build matrix, physical setup, security cases, failure recovery and database checks. From a Linux shell or WSL, run `bash firmware/tests/host/run.sh` at the repository root for the EEPROM, UART and modem state-machine fixtures.
