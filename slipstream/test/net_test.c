// Test of net_tcp() in core/net.h on a made-up clock: TVs whose connections behave in different ways, and a PC that is on, off, or
// refuses. usage: net_test. Each line: what came of three tries in a row, and how long each took
#include <stdio.h>
#include <string.h>
#include "../core/net.h"
static double T;
static int waiting, limited, tried;  // the socket waits; it has a limit for that, in ms (-1 = none); connections begun
static struct { int refusesQuick, neverReady, noLimit, noWaiting; double sleeps; } tv;  // sleeps: the TV lets the thread sleep so long at the first wait
static enum { ON, OFF, REFUSES } pc;
double now_ms(void) { return T; }
int net_create(int a, int kind, int b) { (void)a; (void)b; waiting = !(kind & NET_NONBLOCK); limited = -1; return waiting && tv.noWaiting ? -22 : 9; }
int net_close(int fd) { (void)fd; return 0; }
int net_set(int fd, int level, int name, const void* v, int n) {
  (void)fd; (void)n; if (level != 1 || name != 21) return 0;
  if (tv.noLimit) return -22;
  const Time* t = v; if (t->us < 0 || t->us >= 1000000) return -33;
  limited = t->seconds < 0 ? 0 : t->seconds || t->us ? t->seconds * 1000 + t->us / 1000 : -1; return 0;  // as Linux takes it: nothing means no limit
}
int net_get(int fd, int level, int name, void* v, int n) { (void)fd; (void)level; (void)name; (void)n; *(int*)v = pc == REFUSES ? 111 : 0; return 0; }
int net_connect(int fd, const void* a, int n) {
  (void)fd; (void)a; (void)n; tried++;
  if (!waiting) return tv.refusesQuick ? -22 : -115;
  if (pc == OFF) return T += limited < 0 ? 127000 : limited, -115;
  return T += 2, pc == ON ? 0 : -111;
}
int net_poll(void* f, int n, int ms) {
  (void)n; if (tv.sleeps) return T += tv.sleeps, tv.sleeps = 0, 0;
  if (tv.neverReady || pc == OFF) return T += ms, 0;
  T += 2; ((Wait*)f)->happened = (short)(pc == ON ? NET_OUT : NET_OUT | NET_ERROR | NET_CLOSED); return 1;
}
int main(void) {
  static const struct { const char* name; int quick, never, limit, none; double sleeps; int pc; const char* wish; } all[] = {
    // First those after which nothing is known about the TV: what has worked once is remembered for good
    {"PC off", 0, 0, 0, 0, 0, OFF, "-3 2000 | -3 2000 | -3 2000"},
    {"PC off, and no limit for a wait", 0, 0, 1, 0, 0, OFF, "-3 1000 | -3 1000 | -3 1000"},
    {"PC refuses", 0, 0, 0, 0, 0, REFUSES, "-2 4 | -2 4 | -2 4"},
    {"PC off, the thread sleeps until the time is just over", 0, 0, 0, 0, 2000, OFF, "-3 2000 | -3 2000 | -3 2000"},
    {"PC off, the thread sleeps for much longer", 0, 0, 0, 0, 60300, OFF, "-3 60300 | -3 2000 | -3 2000"},
    {"has no sockets that wait: PC off", 0, 0, 0, 1, 0, OFF, "-3 1000 | -3 1000 | -3 1000"},
    {"has no sockets that wait: PC refuses", 0, 0, 0, 1, 0, REFUSES, "-2 2 | -2 2 | -2 2"},
    {"never gets ready", 0, 1, 0, 0, 0, ON, "9 1002 | 9 1002 | 9 2"},
    {"refuses at once not to wait", 1, 0, 0, 0, 0, ON, "9 2 | 9 2 | 9 2"},
    {"refuses at once not to wait, and has no limit", 1, 0, 1, 0, 0, ON, "9 2 | 9 2 | 9 2"},
    {"like every other", 0, 0, 0, 0, 0, ON, "9 2 | 9 2 | 9 2"},
    {"it has worked: PC off", 0, 0, 0, 0, 0, OFF, "-3 2000 | -3 2000 | -3 2000"},
  };
  int bad = 0;
  for (unsigned i = 0; i < sizeof all / sizeof *all; i++) {
    char seen[200] = ""; tv.refusesQuick = all[i].quick; tv.neverReady = all[i].never; tv.noLimit = all[i].limit; tv.noWaiting = all[i].none; tv.sleeps = all[i].sleeps; pc = all[i].pc; netWaits = 0;
    for (int n = 0; n < 3; n++) { const double t = T; const int fd = net_tcp(0x0100007f, 47989, 2000); snprintf(seen + strlen(seen), sizeof seen - strlen(seen), "%s%d %.0f", n ? " | " : "", fd, T - t); T += 500; }
    const int ok = !strcmp(seen, all[i].wish); bad += !ok; printf("%s %s: %s%s%s\n", ok ? "ok  " : "BAD ", all[i].name, seen, ok ? "" : ", expected ", ok ? "" : all[i].wish);
  }
  printf(bad ? "%d bad\n" : "all ok\n", bad); return !!bad;
}
