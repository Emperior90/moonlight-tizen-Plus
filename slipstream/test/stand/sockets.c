// Real sockets for the test stand, in the form of the TV's direct socket functions: numbers that point into the memory of a
// WebAssembly module, and a negative error number as the answer. One thread, one memory: attach() says which.
#define _GNU_SOURCE
#include <errno.h>
#include <node_api.h>
#include <poll.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

static __thread uint8_t* memory;
static __thread size_t memorySize;

static void take(napi_env env, napi_callback_info info, int32_t* out, size_t want) {
  napi_value args[8];
  size_t n = 8;
  napi_get_cb_info(env, info, &n, args, 0, 0);
  for (size_t i = 0; i < want; i++) {
    out[i] = 0;
    if (i < n) napi_get_value_int32(env, args[i], &out[i]);
  }
}
static napi_value give(napi_env env, long n) {
  napi_value v;
  napi_create_int32(env, (int32_t)(n < 0 ? -errno : n), &v);
  return v;
}
static void* at(int32_t p, int32_t length) {
  return (uint32_t)p + (size_t)(uint32_t)length <= memorySize ? memory + (uint32_t)p : 0;
}

static napi_value attach(napi_env env, napi_callback_info info) {
  napi_value args[1];
  size_t n = 1;
  napi_get_cb_info(env, info, &n, args, 0, 0);
  napi_typedarray_type type;
  napi_get_typedarray_info(env, args[0], &type, &memorySize, (void**)&memory, 0, 0);
  return 0;
}
#define F(name, count, ...)                                          \
  static napi_value name(napi_env env, napi_callback_info info) {    \
    int32_t a[count];                                                \
    take(env, info, a, count);                                       \
    return give(env, __VA_ARGS__);                                   \
  }
F(f_create, 3, socket(a[0], a[1], a[2]))
F(f_bind, 3, bind(a[0], at(a[1], a[2]), (socklen_t)a[2]))
F(f_connect, 3, connect(a[0], at(a[1], a[2]), (socklen_t)a[2]))
F(f_close, 1, close(a[0]))
F(f_recv, 4, recv(a[0], at(a[1], a[2]), (size_t)a[2], a[3]))
F(f_send, 4, send(a[0], at(a[1], a[2]), (size_t)a[2], a[3] | MSG_NOSIGNAL))
F(f_recv_from, 7, recvfrom(a[0], at(a[1], a[2]), (size_t)a[2], a[3], 0, 0))
F(f_send_to, 6, sendto(a[0], at(a[1], a[2]), (size_t)a[2], a[3] | MSG_NOSIGNAL, at(a[4], a[5]), (socklen_t)a[5]))
// The profiler of Node interrupts a thread with signals all the time
static int patient(struct pollfd* fds, nfds_t count, int timeoutMs) {
  struct timespec a, b;
  clock_gettime(CLOCK_MONOTONIC, &a);
  for (int left = timeoutMs;;) {
    const int n = poll(fds, count, left);
    if (n >= 0 || errno != EINTR) return n;
    clock_gettime(CLOCK_MONOTONIC, &b);
    left = timeoutMs - (int)((b.tv_sec - a.tv_sec) * 1000 + (b.tv_nsec - a.tv_nsec) / 1000000);
    if (left <= 0) return 0;
  }
}
F(f_poll, 3, patient(at(a[0], 8 * a[1]), (nfds_t)a[1], a[2]))
// The TV has 32 bits, so its time limit is two numbers of 4 bytes. TV_LIMIT=no: it refuses them
static long set_limit(const int* two, int fd, int option) {
  const struct timeval limit = {two[0], two[1]};
  return getenv("TV_LIMIT") ? (errno = EINVAL, -1) : setsockopt(fd, SOL_SOCKET, option, &limit, sizeof limit);
}
F(f_set, 5, a[1] == 1 && (a[2] == 20 || a[2] == 21) && a[4] == 8 ? set_limit(at(a[3], 8), a[0], a[2]) : setsockopt(a[0], a[1], a[2], at(a[3], a[4]), (socklen_t)a[4]))
static napi_value f_get(napi_env env, napi_callback_info info) {
  int32_t a[5];
  take(env, info, a, 5);
  socklen_t n = (socklen_t)a[4];
  return give(env, getsockopt(a[0], a[1], a[2], at(a[3], a[4]), &n) < 0 ? -1 : (long)n);
}

NAPI_MODULE_INIT() {
  const struct { const char* name; napi_callback f; } all[] = {
    {"attach", attach}, {"create", f_create}, {"bind", f_bind}, {"connect", f_connect}, {"close", f_close}, {"recv", f_recv},
    {"recvFrom", f_recv_from}, {"send", f_send}, {"sendTo", f_send_to}, {"poll", f_poll}, {"setSockOpt", f_set}, {"getSockOpt", f_get}};
  for (size_t i = 0; i < sizeof all / sizeof *all; i++) {
    napi_value v;
    napi_create_function(env, all[i].name, NAPI_AUTO_LENGTH, all[i].f, 0, &v);
    napi_set_named_property(env, exports, all[i].name, v);
  }
  return exports;
}
