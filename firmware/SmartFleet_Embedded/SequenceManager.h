#ifndef SEQUENCE_MANAGER_H
#define SEQUENCE_MANAGER_H

#include <stdint.h>

/* Open the EEPROM journal. Sequence allocation fails closed if no block is safe. */
void seqBegin();
bool seqNext(uint32_t &sequence);

#endif
