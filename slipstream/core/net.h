// The sockets of the TV, the same for all modules. The script passes the functions of the TV directly, or its own functions
// with the same form that go through the other interface of the TV (web/tv.js). A negative answer is an error. The TV may count
// errors in two different ways, so hardly anything looks at the numbers: they are for the log.
#pragma once
#include <stdint.h>

#ifdef NATIVE
#define IMPORT(name) extern
#define EXPORT
#else
#define IMPORT(name) __attribute__((import_module("env"), import_name(#name))) extern
#define EXPORT __attribute__((visibility("default"), used))
#endif

IMPORT(create) int net_create(int family, int kind, int protocol);
IMPORT(bind) int net_bind(int fd, const void* address, int length);
IMPORT(connect) int net_connect(int fd, const void* address, int length);
IMPORT(close) int net_close(int fd);
IMPORT(recv) int net_recv(int fd, void* buffer, int length, int flags);
IMPORT(recvFrom) int net_recv_from(int fd, void* buffer, int length, int flags, void* address, int size, int* addressLength);
IMPORT(send) int net_send(int fd, const void* data, int length, int flags);
IMPORT(sendTo) int net_send_to(int fd, const void* data, int length, int flags, const void* address, int addressLength);
IMPORT(poll) int net_poll(void* fds, int count, int timeoutMs);
IMPORT(setSockOpt) int net_set(int fd, int level, int name, const void* value, int length);
IMPORT(getSockOpt) int net_get(int fd, int level, int name, void* value, int length);
IMPORT(now) double now_ms(void);

// NET_NONBLOCK belongs to the kind: calls on such a socket never wait. It can't be changed later.
enum { NET_TCP = 1, NET_UDP = 2, NET_NONBLOCK = 2048, NET_NOSIGNAL = 0x4000 };
enum { NET_IN = 1, NET_OUT = 4, NET_ERROR = 8, NET_CLOSED = 16 };

typedef struct { uint16_t family, port; uint32_t ip; uint8_t zero[8]; } Address;
typedef struct { int fd; short events, happened; } Wait;
typedef struct { int seconds, us; } Time;

EXPORT int netError;  // the number of the last failure
static inline int net_failed(int answer) {
  if (answer < 0) netError = answer;
  return answer < 0;
}

// ip: the four bytes as they are written, first one in the lowest bits
static inline Address net_address(uint32_t ip, int port) {
  return (Address){.family = 2, .port = (uint16_t)((port & 255) << 8 | (port >> 8 & 255)), .ip = ip};
}

// Waits until something of `events` happens. Returns what happened, 0 = nothing in that time.
static inline int net_wait(int fd, int events, int timeoutMs) {
  // A signal to the thread can end the wait too early with an error, and then only the rest is left to wait. Only an error that comes back
  // all the time is a real one
  const double end = now_ms() + timeoutMs;
  for (int errors = 0; errors < 20; errors++) {
    Wait w = {fd, (short)events, 0};
    const int n = net_poll(&w, 1, timeoutMs);
    if (n >= 0) return n ? w.happened : 0;
    const double left = end - now_ms();
    timeoutMs = left > 0 ? (int)left : 0;
  }
  return 0;
}

// A socket for packets. It isn't tied to the PC, because then "nobody listens there yet" would come back as an error.
static inline int net_udp(int buffer) {
  const int fd = net_create(2, NET_UDP | NET_NONBLOCK, 0);
  if (net_failed(fd)) return -1;
  const Address any = net_address(0, 0);
  if (net_failed(net_bind(fd, &any, sizeof any))) {
    net_close(fd);
    return -2;
  }
  if (buffer) net_set(fd, 1, 8, &buffer, 4);
  return fd;
}
static inline int net_put(int fd, uint32_t ip, int port, const void* data, int length) {
  const Address to = net_address(ip, port);
  return net_send_to(fd, data, length, 0, &to, sizeof to);
}
// The next packet that is there. Negative: there is none
static inline int net_take(int fd, void* buffer, int length) { return net_recv_from(fd, buffer, length, 0, 0, 0, 0); }

// Does the error mean that there is no way to that address? The TV has no network at the moment, or nobody has this address.
// In both ways of counting
static inline int net_nowhere(int error) {
  static const uint8_t numbers[] = {99, 100, 101, 113, 4, 23, 38, 40};
  for (unsigned i = 0; i < sizeof numbers; i++)
    if (error == numbers[i]) return 1;
  return 0;
}

EXPORT int netWaits;  // 1 = this TV only connects with a socket that waits

// A connection. Returns the socket, or a negative number: -1 no socket, -2 refused, -3 nobody answers
static inline int net_tcp(uint32_t ip, int port, int timeoutMs) {
  static int works, waited;  // it connected with a socket that doesn't wait; how often only the other one did
  const double start = now_ms();
  netError = 0;
  for (int first = -1;; netWaits = 1) {  // first: what the way without waiting said, if both get a try
    const int waits = netWaits, gone = (int)(now_ms() - start), left = timeoutMs - gone;
    if (left < 1) return netWaits = 0, -3;  // the TV let this thread sleep meanwhile, and a limit of nothing would be none at all
    const int fd = net_create(2, NET_TCP | (waits ? 0 : NET_NONBLOCK), 0);
    if (net_failed(fd)) return netWaits = 0, first;  // no such socket. Next time the one that doesn't wait: the stream needs that kind anyway
    const Address to = net_address(ip, port);
    const Time limit = {left / 1000, left % 1000 * 1000};
    const int one = 1;
    net_set(fd, 6, 1, &one, 4);  // send small pieces at once
    // The two systems ask each other whether they are still there: a connection that died without a word ends after about 15 s,
    // however long the PC may take for its answer
    static const int alive[][3] = {{1, 9, 1}, {6, 4, 5}, {6, 5, 2}, {6, 6, 5}, {6, 18, 15000}};
    for (int i = 0; i < 5; i++) net_set(fd, alive[i][0], alive[i][1], &alive[i][2], 4);
    if (waits) net_set(fd, 1, 20, &limit, sizeof limit);
    // Without a limit a PC that is off would stop this worker for two minutes: that is no way to find out
    if (waits && net_failed(net_set(fd, 1, 21, &limit, sizeof limit)) && gone > 200) return net_close(fd), netWaits = 0, -3;
    int error = 0;
    // Once can be chance: the PC may have woken up in between. The second time it is the TV
    if (!net_failed(net_connect(fd, &to, sizeof to)) && waits) return netWaits = ++waited > 1, fd;
    // Usually the connection is only on its way now. A failure shows as "closed" or as an error of the socket.
    const int what = waits ? 0 : net_wait(fd, NET_OUT, works ? left : left / 2);
    if (what & NET_OUT && !(what & (NET_ERROR | NET_CLOSED)) && net_get(fd, 1, 4, &error, 4) >= 0 && !error) return works = 1, fd;
    if (what && !error) net_get(fd, 1, 4, &error, 4);
    if (error) netError = -error;
    net_close(fd);
    first = now_ms() - start >= (waits || works ? timeoutMs : timeoutMs / 2) - 1 || net_nowhere(-netError) ? -3 : -2;
    // As long as none ever worked, this can also mean that the TV can't connect this way. Then the other one gets half of the time
    if (waits || works) return netWaits = 0, first;
  }
}

static inline int net_send_all(int fd, const uint8_t* data, int length, int timeoutMs) {
  const double end = now_ms() + timeoutMs;
  for (int done = 0; done < length;) {
    const int n = net_send(fd, data + done, length - done, NET_NOSIGNAL);
    if (n > 0) {
      done += n;
      continue;
    }
    const int left = (int)(end - now_ms());
    const int what = left > 0 ? net_wait(fd, NET_OUT, left) : 0;
    if (!(what & NET_OUT) || what & (NET_ERROR | NET_CLOSED)) return -1;
  }
  return length;
}

// Reads what is there, waits if nothing is. Returns the bytes, 0 = the other side closed, -1 = error, -3 = nothing came in time
static inline int net_read(int fd, void* buffer, int length, int timeoutMs) {
  if (!net_wait(fd, NET_IN, timeoutMs)) return -3;
  const int n = net_recv(fd, buffer, length, 0);
  return n >= 0 ? n : -1;
}

// Does this way to the sockets work? Sends a packet to itself. Returns 0 = yes, otherwise the step that failed: up to 3 the
// functions don't work or use some other memory than ours, from 4 on only the packet didn't come back.
EXPORT int net_check(int port) {
  uint8_t out[40], in[48] = {0};
  for (int i = 0; i < 40; i++) out[i] = (uint8_t)(i * 7 + port);
  const Address any = net_address(0, port);  // like all sockets here: perhaps the TV keeps its own address for itself
  const int fd = net_create(2, NET_UDP | NET_NONBLOCK, 0);
  if (net_failed(fd)) return 1;
  int step = 0;
  if (net_failed(net_bind(fd, &any, sizeof any))) step = 2;
  else if (!net_failed(net_take(fd, in, 48))) step = 3;  // a good one leaves the TV's number for "nothing there" in the log
  else if (net_put(fd, 0x0100007f, port, out, 40) != 40) step = 4;
  else if (!(net_wait(fd, NET_IN, 300) & NET_IN)) step = 5;
  else if (net_take(fd, in, 48) != 40) step = 6;
  for (int i = 0; !step && i < 40; i++)
    if (in[i] != out[i]) step = 6;
  if (step > 3) {
    // Perhaps the TV forbids packets to itself. Then its answers about the size of the buffer show whether it knows our memory.
    int size = 65536, first = -1, second = -1;
    net_set(fd, 1, 8, &size, 4), net_get(fd, 1, 8, &first, 4);
    size = 16384;
    net_set(fd, 1, 8, &size, 4), net_get(fd, 1, 8, &second, 4);
    if (second <= 0 || first <= second) step = 3;
  }
  net_close(fd);
  return step;
}
