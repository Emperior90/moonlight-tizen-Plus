// How even is the motion? Streams of many kinds go through core/pace.h, and a TV that shows the newest frame at each of its
// refreshes counts what the viewer would see. gcc -O2 -o pace_test test/pace_test.c -lm && ./pace_test
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "../core/pace.h"

#define MOST 70000
typedef struct {
  double made, stamp, at;  // when the PC made the frame, the time that the PC says, and the arrival (ms)
} Frame;

static Frame f[MOST];
static double given[MOST];
static int n;
static uint32_t seed;

static double chance(void) {
  seed = seed * 1664525u + 1013904223u;
  return ((seed >> 8) ^ (seed >> 20 & 15)) / 16777216.0;
}

// ---- the PC ----

// Frames every `step` ms, shown by the PC at the refresh of a screen with `hz` (0 = whenever they are ready)
static void made(double seconds, double step, double hz) {
  const double refresh = 1000 / hz;
  n = 0;
  for (double t = 0; t < seconds * 1000 && n < MOST; n++, t = n * step) {
    f[n].made = 1000.37 + (hz ? ceil(t / refresh - 1e-9) * refresh : t);
    f[n].stamp = f[n].made;
  }
}

// The PC takes the frames at an even pace, and each has the time of the last refresh of its screen
static void stamped(double hz) {
  for (int i = 0; i < n; i++) f[i].stamp = f[0].made + floor((f[i].made + chance() * 0.5 - f[0].made) * hz / 1000 + 1e-9) * 1000 / hz;
}

static void late_stamps(double share, double from, double to) {
  for (int i = 0; i < n; i++) f[i].stamp = f[i].made + (chance() < share ? from + chance() * (to - from) : chance() * 0.4);
}

static void lose(int from, int count) {
  memmove(f + from, f + from + count, sizeof(Frame) * (size_t)(n - from - count));
  n -= count;
}

static void clock_moves(int from, double ms) {
  for (int i = from; i < n; i++) f[i].stamp += ms;
}

// ---- the network ----

static void in_order(void) {
  for (int i = 1; i < n; i++) f[i].at = fmax(f[i].at, f[i - 1].at + 2);
}

static void arrive(double uneven) {
  for (int i = 0; i < n; i++) f[i].at = f[i].made + 7 + chance() * uneven;
  in_order();
}

static void slower(double from, double to, double ms, double ramp) {
  for (int i = 0; i < n; i++) {
    const double t = f[i].made - f[0].made;
    if (t >= from && t < to) f[i].at += ms * fmin(1, (t - from + 1) / ramp);
  }
  in_order();
}

// ---- the TV ----

static int failed;

// Everything from 2 s on. `uneven`: frames per 1000 that stay on the screen a refresh longer or shorter than in the game
static void judge(const char* name, double fps, double most_uneven, double most_wait) {
  const double refresh = 1000 / fps;
  Pace pace;
  pace_init(&pace, refresh);
  double last = -1e9, wait = 0, longest = 0;
  int judged = 0;
  for (int i = 0; i < n; i++) {
    given[i] = fmax(pace_frame(&pace, f[i].stamp, f[i].at), last + 0.3);
    last = given[i];
    if (f[i].made - f[0].made < 2000) continue;
    wait += given[i] - f[i].at;
    longest = fmax(longest, given[i] - f[i].at);
    judged++;
  }
  int bad = 0, all = 0;
  for (int phase = 0; phase < 24; phase++) {
    const double off = phase * refresh / 24;
    for (int i = 0; i + 1 < n; i++) {
      if (f[i].made - f[0].made < 2000) continue;
      const double shown = ceil((given[i + 1] - off) / refresh) - ceil((given[i] - off) / refresh);
      bad += fabs(shown - (f[i + 1].made - f[i].made) / refresh) > 0.75;
      all++;
    }
  }
  const double uneven = 1000.0 * bad / all;
  // No frame waits longer than two frames and the largest allowance; the wait may be off by 0.7 ms before it gets a new value
  const int ok = uneven <= most_uneven && wait / judged <= most_wait && longest <= 2.5 * refresh + 0.7;
  failed += !ok;
  printf("%-4s %-46s uneven %5.1f of 1000, wait %4.1f ms, longest %4.1f\n", ok ? "ok" : "BAD", name, uneven, wait / judged, longest);
}

// The clocks of PC and TV drift apart by one refresh in 18 minutes. Somewhere on the way the hand-over falls on the refresh of the
// TV, and then single frames are left out until the guard moves it. Returns the frames left out.
static int drift(int guarded) {
  const double refresh = 1000 / 60.0, tv = refresh * (1 + 15e-6);
  Pace pace;
  pace_init(&pace, refresh);
  double last = -1e9, second = f[0].at + 1000;
  long shown = 0;
  int dropped = 0;
  for (int i = 0; i < n; i++) {
    // The thread wakes up a little late
    last = fmax(pace_frame(&pace, f[i].stamp, f[i].at) + 0.4 * chance(), last + 0.3);
    const long slot = (long)ceil(last / tv);
    dropped += slot == shown;
    shown = slot;
    if (last < second) continue;
    if (guarded) pace_dropped(&pace, (uint32_t)dropped, last, 0);
    second += 1000;
  }
  return dropped;
}

int main(void) {
  const double F = 1000 / 60.0, D = 1000 / 120.0;
  char name[80];
  for (seed = 1; seed < 100; seed += 33) {
    const uint32_t start = seed;
    made(20, F, 0), arrive(4), judge("60 FPS", 60, 1, 3.5);
    made(20, D, 0), arrive(4), judge("120 FPS", 120, 1, 3.5);
    made(20, 1000 / 90.0, 0), arrive(4), judge("90 FPS", 90, 1, 3.5);
    made(20, 1000 / 30.0, 0), arrive(4), judge("30 FPS", 30, 1, 3.5);
    const double screens[] = {59.94, 60.06, 75, 100, 119.88, 144, 165, 240};
    for (int i = 0; i < 8; i++) {
      made(20, F, 0), stamped(screens[i]), arrive(4);
      sprintf(name, "60 FPS from a screen with %g Hz", screens[i]), judge(name, 60, 1, 3.5);
      if (screens[i] < 120) continue;
      made(20, D, 0), stamped(screens[i]), arrive(4);
      sprintf(name, "120 FPS from a screen with %g Hz", screens[i]), judge(name, 120, 1, 3.5);
    }
    made(40, 1000 / 59.94, 0), arrive(2), judge("a PC that runs at 59.94", 60, 4, 3.5);
    made(40, 1000 / 60.06, 0), arrive(2), judge("a PC that runs at 60.06", 60, 4, 4.5);
    made(20, F, 0), late_stamps(0.01, 2, 8), arrive(4), judge("1 % of the capture times 2 to 8 ms late", 60, 1, 3.5);
    made(20, F, 0), late_stamps(0.05, 2, 6), arrive(4), judge("5 % of the capture times 2 to 6 ms late", 60, 1, 3.5);
    made(20, D, 0), late_stamps(0.05, 2, 6), arrive(4), judge("the same with 120 FPS", 120, 1, 3.5);
    made(20, 20, 60), arrive(4), judge("a game with 50 FPS", 60, 1, 3.5);
    made(20, 1000 / 45.0, 60), arrive(4), judge("a game with 45 FPS", 60, 1, 3.5);
    made(20, 2 * F, 0), arrive(4), judge("a game with 30 FPS", 60, 1, 3.5);
    made(20, 1000 / 24.0, 60), arrive(4), judge("a film with 24 FPS", 60, 1, 3.5);
    made(20, F, 0), arrive(4), lose(300, 4), lose(500, 18), lose(700, 90), judge("4, 18 and 90 frames lost", 60, 2, 3.5);
    made(12, F, 0), arrive(4), clock_moves(300, -50), judge("the clock of the PC goes 50 ms back", 60, 1, 3.5);
    made(12, F, 0), arrive(4), clock_moves(240, -5000), judge("the clock of the PC goes 5 s back", 60, 1, 3.5);
    made(12, F, 0), arrive(4), clock_moves(240, 3000), judge("the clock of the PC goes 3 s ahead", 60, 4, 3.5);
    made(20, F, 0), arrive(4), slower(5000, 9000, 12, 1), judge("the network gets 12 ms slower for 4 s", 60, 4, 4);
    made(20, F, 0), arrive(4), slower(5000, 9000, 100, 300), judge("100 ms slower for 4 s", 60, 20, 4);
    made(20, F, 0), arrive(10), judge("a network that varies by 10 ms", 60, 6, 7);
    made(20, F, 0), arrive(60), judge("a network that varies by 60 ms", 60, 260, 13);
    seed = start;
  }
  made(1080, F, 0), arrive(5);
  const int without = drift(0), with = drift(1), ok = with <= 40 || with < without / 2;
  failed += !ok;
  printf("%-4s 18 minutes with drifting clocks: %d frames left out, without the guard %d\n", ok ? "ok" : "BAD", with, without);
  printf(failed ? "%d BAD\n" : "all ok\n", failed);
  return failed != 0;
}
