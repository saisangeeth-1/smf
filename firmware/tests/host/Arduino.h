#pragma once
#include <stdint.h>
#include <string>
#include <deque>
using __FlashStringHelper = char;
using PGM_P = const char *;
#define F(s) (s)
uint32_t millis();
struct FakeSerial {
  std::deque<char> rx;
  std::string tx;
  void begin(unsigned long) {}
  void end() {}
  int available() const { return rx.size(); }
  int availableForWrite() const { return 63; }
  int read() { auto c=rx.front(); rx.pop_front(); return c; }
  void print(const char *p) { tx += p; }
  void print(char c) { tx += c; }
  template<class T> void print(T v) { tx += std::to_string(v); }
  void println() { tx += "\r\n"; }
  template<class T> void println(T v) { print(v); println(); }
  size_t write(uint8_t b) { tx += char(b); return 1; }
  size_t write(const uint8_t *b,size_t n) {tx.append(reinterpret_cast<const char *>(b),n); return n;}
  void feed(const std::string &line) { rx.insert(rx.end(),line.begin(),line.end()); }
};
extern FakeSerial Serial;
