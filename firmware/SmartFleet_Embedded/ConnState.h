/*
 * ConnState.h - Exponential backoff, retry timing, and AVR watchdog management
 */
#ifndef CONN_STATE_H
#define CONN_STATE_H

#include <Arduino.h>

void     connWatchdogEnable();
void     connWatchdogPet();
uint32_t connComputeBackoffMs(uint8_t failures, uint32_t minMs, uint32_t maxMs);

#endif /* CONN_STATE_H */
