#pragma once
#include <string.h>
#define PROGMEM
#define PSTR(s) (s)
#define strlen_P strlen
#define strcmp_P strcmp
#define strncmp_P strncmp
#define strstr_P strstr
#define pgm_read_byte(ptr) (*(ptr))
