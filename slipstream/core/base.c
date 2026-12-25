// The few functions of the C library that the libraries in our modules need. That keeps the modules small and free of
// anything the TV would have to provide.
#include <stddef.h>
#include <stdint.h>

extern unsigned char __heap_base;

void* memcpy(void* restrict d, const void* restrict s, size_t n) { return __builtin_memcpy(d, s, n); }
void* memmove(void* d, const void* s, size_t n) { return __builtin_memmove(d, s, n); }
void* memset(void* d, int v, size_t n) { return __builtin_memset(d, v, n); }
int memcmp(const void* a, const void* b, size_t n) {
  const unsigned char *x = a, *y = b;
  for (; n; n--, x++, y++)
    if (*x != *y) return *x - *y;
  return 0;
}
size_t strlen(const char* s) {
  size_t n = 0;
  while (s[n]) n++;
  return n;
}
int strcmp(const char* a, const char* b) {
  while (*a && *a == *b) a++, b++;
  return (unsigned char)*a - (unsigned char)*b;
}
int strncmp(const char* a, const char* b, size_t n) {
  while (n && *a && *a == *b) a++, b++, n--;
  return n ? (unsigned char)*a - (unsigned char)*b : 0;
}
char* strncpy(char* restrict d, const char* restrict s, size_t n) {
  size_t i = 0;
  for (; i < n && s[i]; i++) d[i] = s[i];
  for (; i < n; i++) d[i] = 0;
  return d;
}
char* strstr(const char* where, const char* what) {
  const size_t n = strlen(what);
  for (; *where; where++)
    if (!strncmp(where, what, n)) return (char*)where;
  return n ? 0 : (char*)where;
}
char* strchr(const char* s, int c) {
  for (;; s++) {
    if (*s == (char)c) return (char*)s;
    if (!*s) return 0;
  }
}
void abort(void) { __builtin_trap(); }

// Memory: blocks one behind the other, each with its size in front (bit 0 = in use). A freed block joins the free one
// behind it when the next search comes along. Every module runs on one thread only.
typedef struct { size_t size, pad[3]; } Block;
static Block* first;

static Block* after(Block* b) { return (Block*)((char*)b + (b->size & ~(size_t)15)); }

void* malloc(size_t n) {
  if (!first) {
    first = (Block*)(((uintptr_t)&__heap_base + 15) & ~(uintptr_t)15);
    const size_t all = __builtin_wasm_memory_size(0) * 65536 - (size_t)first;
    first->size = all - sizeof(Block);
    after(first)->size = 1;  // the end: a used block without room
  }
  const size_t want = ((n + 15) & ~(size_t)15) + sizeof(Block);
  if (want < n) return 0;
  for (Block* b = first; b->size != 1; b = after(b)) {
    if (b->size & 1) continue;
    while (!(after(b)->size & 1)) b->size += after(b)->size;
    if (b->size < want) continue;
    if (b->size - want >= 64) {
      const size_t rest = b->size - want;
      b->size = want;
      after(b)->size = rest;
    }
    b->size |= 1;
    return b + 1;
  }
  return 0;
}
void free(void* p) {
  if (p) ((Block*)p - 1)->size &= ~(size_t)1;
}
void* calloc(size_t n, size_t m) {
  size_t all;
  if (__builtin_mul_overflow(n, m, &all)) return 0;
  void* p = malloc(all);
  return p ? memset(p, 0, all) : 0;
}
void* realloc(void* p, size_t n) {
  if (!p) return malloc(n);
  const size_t old = (((Block*)p - 1)->size & ~(size_t)15) - sizeof(Block);
  if (n <= old) return p;
  void* q = malloc(n);
  if (q) memcpy(q, p, old), free(p);
  return q;
}

// Adds up the row 1 - x^2/2! + x^4/4! ... with x between -pi/2 and pi/2, where twelve parts give all digits
double cos(double x) {
  const double pi = 3.141592653589793;
  x = __builtin_fabs(x);
  const int turned = x > pi / 2;
  if (turned) x = pi - x;
  double sum = 1, part = 1;
  for (int i = 2; i < 24; i += 2) sum += part *= -x * x / (i * (i - 1));
  return turned ? -sum : sum;
}
