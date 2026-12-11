#include "SequenceManager.h"

#include <EEPROM.h>
#include <avr/eeprom.h>
#include <util/crc16.h>

namespace {
constexpr uint32_t LegacyMagic = 0x534D4631UL; // SMF1
constexpr uint32_t RecordMagic = 0x534D4632UL; // SMF2
constexpr uint32_t BlockSize = 256;

struct Record {
  uint32_t magic;
  uint32_t reservedThrough;
  uint32_t checksum;
};
static_assert(sizeof(Record) == 12, "EEPROM layout changed");

uint32_t cursor;
uint32_t reservedThrough;
uint8_t activeSlot;
bool usable;

uint16_t checksum(uint32_t end) {
  uint16_t crc = 0xffff;
  for (uint8_t i = 0; i < sizeof(end); ++i) {
    crc = _crc_ccitt_update(crc, static_cast<uint8_t>(end));
    end >>= 8;
  }
  return crc;
}

bool valid(const Record &record) {
  if (record.reservedThrough % BlockSize != 0) return false;
  if (record.magic == RecordMagic) {
    return record.checksum == checksum(record.reservedThrough);
  }
  return record.magic == LegacyMagic &&
         record.checksum == (LegacyMagic ^ record.reservedThrough ^ 0xA5A55A5AUL);
}

bool reserveBlock() {
  const uint8_t target = activeSlot ^ 1;
  const int address = target * sizeof(Record);
  const uint32_t end = cursor + BlockSize;
  const Record record = {RecordMagic, end, checksum(end)};
  const auto *bytes = reinterpret_cast<const uint8_t *>(&record);

  // Invalidate the old commit marker, write the body, then commit it last.
  EEPROM.update(address, 0);
  for (uint8_t i = 1; i < sizeof(record); ++i) EEPROM.update(address + i, bytes[i]);
  EEPROM.update(address, bytes[0]);
  eeprom_busy_wait(); // AVR EEPROM writes may return before the final byte settles.

  Record stored;
  EEPROM.get(address, stored);
  if (!valid(stored) || stored.magic != RecordMagic || stored.reservedThrough != end) return false;
  activeSlot = target;
  reservedThrough = end;
  return true;
}
}

void seqBegin() {
  Record first, second;
  EEPROM.get(0, first);
  EEPROM.get(sizeof(Record), second);
  const bool firstValid = valid(first);
  const bool secondValid = valid(second);
  usable = true;
  if (firstValid || secondValid) {
    // Adjacent reservations differ by one block, including across uint32 rollover.
    const uint32_t delta = second.reservedThrough - first.reservedThrough;
    activeSlot = secondValid && (!firstValid || delta < 0x80000000UL) ? 1 : 0;
    cursor = activeSlot ? second.reservedThrough : first.reservedThrough;
  } else {
    for (uint8_t i = 0; i < 2 * sizeof(Record); ++i) {
      if (EEPROM.read(i) != 0xff) { usable = false; break; }
    }
    activeSlot = 1;
    cursor = 0;
  }
  reservedThrough = cursor;
}

bool seqNext(uint32_t &sequence) {
  if (!usable || (cursor == reservedThrough && !reserveBlock())) return false;
  sequence = ++cursor;
  return true;
}
