#pragma once
#include <stdint.h>
#include <string.h>
struct FakeEeprom {
  uint8_t bytes[24];
  int writesBeforeCut = -1;
  unsigned completed = 0;
  template<class T> void get(int pos, T &value) { memcpy(&value, bytes + pos, sizeof(value)); }
  uint8_t read(int pos) { return bytes[pos]; }
  void update(int pos, uint8_t value) {
    if (bytes[pos] == value) return;
    if (writesBeforeCut == 0) throw 1;
    if (writesBeforeCut > 0) --writesBeforeCut;
    ++completed;
    bytes[pos] = value;
  }
};
extern FakeEeprom EEPROM;
