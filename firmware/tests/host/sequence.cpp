#include "EEPROM.h"
#include "SequenceManager.h"
#include <cassert>
#include <cstdio>
FakeEeprom EEPROM;
static void legacy(unsigned slot,uint32_t end) {
  uint32_t record[] = {0x534D4631UL,end,uint32_t(0x534D4631UL ^ end ^ 0xA5A55A5AUL)};
  memcpy(EEPROM.bytes+slot*12,record,sizeof(record));
}
int main() {
  memset(EEPROM.bytes,0xff,sizeof(EEPROM.bytes));
  uint32_t value;
  seqBegin();
  assert(seqNext(value) && value==1);
  unsigned writes=EEPROM.completed;
  for (uint32_t expected=2; expected<=256; ++expected)
    assert(seqNext(value) && value==expected);
  assert(EEPROM.completed==writes);
  auto old=EEPROM;
  for (int cut=0; cut<12; ++cut) {
    EEPROM=old;
    seqBegin();
    EEPROM.writesBeforeCut=cut;
    bool issued=false;
    try { issued=seqNext(value); } catch (int) {}
    if (issued) assert(value==257);
    EEPROM.writesBeforeCut=-1;
    seqBegin();
    assert(seqNext(value) && value==(issued?513U:257U));
  }
  memset(EEPROM.bytes,0xff,sizeof(EEPROM.bytes));
  legacy(0,0xffffff00U);
  legacy(1,0xfffffe00U);
  seqBegin();
  assert(seqNext(value) && value==0xffffff01U);
  for (unsigned n=1; n<256; ++n) assert(seqNext(value));
  assert(value==0);
  seqBegin();
  assert(seqNext(value) && value==1);
  EEPROM.bytes[12]^=0x04;  // Newest reservation is now invalid; older record can still be read.
  EEPROM.bytes[0]^=0x04;
  seqBegin();
  assert(!seqNext(value));
  std::puts("EEPROM: blank first use, block writes, reboot, torn markers, legacy migration, rollover, corrupt journal");
}
