// The part of the C library that the libraries in our modules ask for (written in core/base.c). All system headers lead here.
#pragma once
#include <limits.h>
#include <stddef.h>
#include <stdint.h>

void* memcpy(void* restrict, const void* restrict, size_t);
void* memmove(void*, const void*, size_t);
void* memset(void*, int, size_t);
int memcmp(const void*, const void*, size_t);
size_t strlen(const char*);
int strcmp(const char*, const char*);
int strncmp(const char*, const char*, size_t);
char* strncpy(char* restrict, const char* restrict, size_t);
char* strstr(const char*, const char*);
char* strchr(const char*, int);
void* malloc(size_t);
void* calloc(size_t, size_t);
void* realloc(void*, size_t);
void free(void*);
_Noreturn void abort(void);
int rand(void);
int snprintf(char*, size_t, const char*, ...);  // only in functions that nobody calls, so it isn't written

#define floor __builtin_floor
#define sqrt __builtin_sqrt
#define fabs __builtin_fabs
#define fabsf __builtin_fabsf
#define abs __builtin_abs
double cos(double);  // for -pi to pi

#define assert(x) ((void)0)
#define PRId64 "lld"

// Network types, only for the declarations of ENet
typedef unsigned socklen_t;
struct sockaddr_storage { long long family; };
typedef struct { int unused; } fd_set;
#define htons(x) __builtin_bswap16(x)
#define ntohs(x) __builtin_bswap16(x)
#define htonl(x) __builtin_bswap32(x)
#define ntohl(x) __builtin_bswap32(x)
