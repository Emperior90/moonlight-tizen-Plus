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

// The game leaves out a frame every `each` ms. The PC takes the frames by a timer of its own and starts it anew with the next one: from then
// on all of them are up to `most` ms late, until the next hole
static void holes(double each, double most) {
  double hole = 0, off = 0, next = each;
  for (int i = 0; i < n; i++) {
    if (f[i].made - f[0].made > next) next += each, hole += f[1].made - f[0].made, off = chance() * most;
    f[i].stamp = f[i].made += hole + off;
  }
}

// The PC goes on at another rate: every frame takes so many ms longer than before
static void other_rate(int from, double ms) {
  for (int i = from; i < n; i++) f[i].made += (i - from) * ms, f[i].stamp += (i - from) * ms, f[i].at += (i - from) * ms;
}

// ---- the network ----

static void in_order(void) {
  for (int i = 1; i < n; i++) f[i].at = fmax(f[i].at, f[i - 1].at + 2);
}

static void arrive(double uneven) {
  for (int i = 0; i < n; i++) f[i].at = f[i].made + 7 + chance() * uneven;
  in_order();
}

// While the camera stands, a frame is about half as big as while it turns, and every byte takes its time through the air
static void turning(double full) {
  double until = 0, size = 1;
  for (int i = 0, turns = 0; i < n; i++) {
    if (f[i].made > until) turns = !turns, until = f[i].made + 300 + 3700 * chance() * chance(), size = turns ? 0.93 + 0.05 * chance() : 0.45 * (0.5 + chance());
    f[i].at += full * size * (1 + 0.06 * (chance() - 0.5));
  }
  in_order();
}

// The PC has no new picture for so long, and the first ones after that come later than the others, as they do at the start
static void begins(int from, double pause, double late) {
  for (int i = from; i < n; i++) f[i].made += pause, f[i].stamp += pause, f[i].at += pause;
  for (int i = 0; i < 4; i++) f[from + i].at += late * (4 - i) / 4;
  in_order();
}

static void slower(double from, double to, double ms, double ramp) {
  for (int i = 0; i < n; i++) {
    const double t = f[i].made - f[0].made;
    if (t >= from && t < to) f[i].at += ms * fmin(1, (t - from + 1) / ramp);
  }
  in_order();
}

// For a moment nothing gets through: a device listens on other channels, or somebody else is louder
static void pauses(double each, double from, double to) {
  int i = 0;
  for (double t = f[0].made + each; i < n; t += each) {
    const double end = t + from + chance() * (to - from);
    for (; i < n && f[i].made < end; i++)
      if (f[i].at > t && f[i].at < end) f[i].at = end;
  }
  in_order();
}

// For some seconds everything takes longer: somebody else fills the air
static void lifts(double each, double lasts, double from, double to) {
  int i = 0;
  for (double t = f[0].made + each; i < n; t += each) {
    const double by = from + chance() * (to - from);
    for (; i < n && f[i].made < t + lasts; i++)
      if (f[i].made > t) f[i].at += by;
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
  const int ok = uneven <= most_uneven && wait / judged <= most_wait && longest <= 3.7 * refresh;
  failed += !ok;
  printf("%-4s %-60s uneven %5.1f of 1000, wait %4.1f ms, longest %4.1f\n", ok ? "ok" : "BAD", name, uneven, wait / judged, longest);
}

// One frame comes late soon after the start. If all the others wait longer from then on, that must not make a second gap
static void once(int which, double ms) {
  Pace pace;
  pace_init(&pace, 1000 / 60.0);
  f[which].at += ms, in_order();
  double last = f[0].at;
  int gaps = 0;
  for (int i = 0; i < n; i++) {
    const double out = fmax(pace_frame(&pace, f[i].stamp, f[i].at), last + 0.3);
    gaps += i > 1 && out - last > 25;
    last = out;
  }
  failed += gaps > 1;
  if (gaps > 1) printf("BAD  frame %d comes %g ms late: %d gaps\n", which, ms, gaps);
}

// A whole TV: it has a clock of its own, unpacks the frames, shows the newest one at each refresh and counts what it leaves out. Prints
// the jerks per 10 minutes: frames that nobody sees, and refreshes more than one between two frames. At 59.94 Hz 36 of them can't be avoided
typedef struct {
  double hz, unpack, shake;  // refreshes per second; ms that a frame needs to be unpacked: by its size and by chance
  double noise;              // frames per 1000 that it leaves out for no reason
  int blind;                 // it counts nothing
  double other;              // the page hears of a refresh from another clock, so many millionths off
  double blur;               // what it hears is up to so many ms wrong
  int start, wakes;          // so many it leaves out at once while it starts, and so many in each of its first five seconds
  double anew, stands;       // seconds until its player begins anew and counts from 0, and until it shows next to nothing for five seconds
} Tv;

static double worth, sawJerks, sawDelay;  // PACE_QUICK or 0 = the usual one; what the last one gave

static void watch(const char* name, Tv tv, double most_jerks, uint32_t most_moves, double most_delay) {
  const double refresh = 1000 / 60.0, own = 1000 / tv.hz;
  Pace pace;
  pace_init(&pace, refresh);
  if (worth) pace.worth = worth;
  double last = -1e9, second = f[0].at + 1000, before = 0, delay = 0;
  uint32_t dropped = 0;
  int jerks = 0;
  for (int i = 0; i < n; i++) {
    // The thread wakes up a little late
    last = fmax(pace_frame(&pace, f[i].stamp, f[i].at) + 0.4 * chance(), last + 0.3);
    const double size = (f[i].at - f[i].made - 7) / 9, ready = last + tv.unpack * pace_limit(size, 0, 1) + tv.shake * chance(), slot = ceil(ready / own);
    const int left = i && slot <= before;
    if (i > 120) jerks += left + (int)fmax(0, slot - before - floor((f[i].made - f[i - 1].made) / refresh + 0.5)), delay += slot * own - f[i].made;
    dropped += left;
    if (chance() < tv.noise / 1000) dropped++;
    const double time = (f[i].made - f[0].made) / 1000;
    if (!i) dropped = (uint32_t)tv.start;
    if (tv.wakes && time < 4.9 && i % (60 / tv.wakes) == 1) dropped++;
    if (tv.anew && time >= tv.anew) dropped = 0, tv.anew = 0;
    if (tv.stands && time >= tv.stands && time < tv.stands + 5) dropped += !left;
    before = fmax(slot, before);
    if (last < second) continue;
    second += 1000;
    const double beat = own * (1 + tv.other * 1e-6);
    pace_tick(&pace, floor(last / beat) * beat + 5 + 0.2 * chance() + (tv.blur ? tv.blur * (2 * chance() - 1) : 0));
    pace_dropped(&pace, tv.blind ? 0 : dropped, last);
  }
  const double tens = (f[n - 1].made - f[0].made) / 600000;
  sawJerks = jerks / tens, sawDelay = delay / n;
  const int ok = jerks / tens <= most_jerks && pace.moves <= most_moves && delay / n <= most_delay;
  failed += !ok;
  printf("%-4s %-60s %5.1f jerks in 10 minutes, delay %4.1f ms, %u moves\n", ok ? "ok" : "BAD", name, jerks / tens, delay / n, pace.moves);
}

// The same evening twice: for somebody who wants to see soon what the controller does the pictures wait less. That costs jerks, but it stays
// far from the 600 and more of pictures that don't wait at all
static void quick(const char* name, Tv tv, double most_jerks, uint32_t most_moves, double most_delay, double sooner) {
  const uint32_t from = seed;
  char words[99];
  watch(name, tv, 1e9, 99, 1e9);
  const double delay = sawDelay;
  seed = from, worth = PACE_QUICK;
  sprintf(words, "%s: quick", name), watch(words, tv, most_jerks, most_moves, most_delay);
  worth = 0;
  if (delay - sawDelay < sooner) failed++, printf("BAD  only %.1f ms sooner\n", delay - sawDelay);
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
    const double screens[] = {60.06, 75, 100, 144, 165, 240};
    for (int i = 0; i < 6; i++) {
      made(20, F, 0), stamped(screens[i]), arrive(4);
      sprintf(name, "60 FPS from a screen with %g Hz", screens[i]), judge(name, 60, 1, 3.5);
      if (screens[i] < 120) continue;
      made(20, D, 0), stamped(screens[i]), arrive(4);
      sprintf(name, "120 FPS from a screen with %g Hz", screens[i]), judge(name, 120, 1, 3.5);
    }
    made(40, 1000 / 59.94, 0), arrive(2), judge("a PC that runs at 59.94", 60, 4, 3.5);
    made(20, F, 0), late_stamps(0.01, 2, 8), arrive(4), judge("1 % of the capture times 2 to 8 ms late", 60, 1, 3.5);
    made(20, F, 0), late_stamps(0.05, 2, 6), arrive(4), judge("5 % of the capture times 2 to 6 ms late", 60, 1, 3.5);
    made(20, D, 0), late_stamps(0.05, 2, 6), arrive(4), judge("the same with 120 FPS", 120, 1, 3.5);
    made(20, 20, 60), arrive(4), judge("a game with 50 FPS", 60, 1, 3.5);
    made(20, 1000 / 45.0, 60), arrive(4), judge("a game with 45 FPS", 60, 1, 3.5);
    made(20, 2 * F, 0), arrive(4), judge("a game with 30 FPS", 60, 1, 3.5);
    made(20, 1000 / 24.0, 60), arrive(4), judge("a film with 24 FPS", 60, 1, 3.5);
    made(20, 1000 / 58.8, 0), arrive(4), judge("a game with 58.8 FPS on a screen that follows it", 60, 21, 3.5);  // 20 of them can't be avoided
    made(20, F, 0), arrive(4), lose(300, 4), lose(500, 18), lose(700, 90), judge("4, 18 and 90 frames lost", 60, 2, 4);
    made(12, F, 0), arrive(4), clock_moves(300, -50), judge("the clock of the PC goes 50 ms back", 60, 1, 3.5);
    made(12, F, 0), arrive(4), clock_moves(240, -5000), judge("the clock of the PC goes 5 s back", 60, 1, 3.5);
    made(12, F, 0), arrive(4), clock_moves(240, 3000), judge("the clock of the PC goes 3 s ahead", 60, 4, 5);
    made(20, F, 0), arrive(4), slower(5000, 9000, 12, 1), judge("the network gets 12 ms slower for 4 s", 60, 4, 12);
    made(20, F, 0), arrive(4), slower(5000, 9000, 100, 300), judge("100 ms slower for 4 s", 60, 20, 21);
    made(20, F, 0), arrive(4), slower(5000, 9000, 25, 1), judge("25 ms slower for 4 s", 60, 6, 23);
    made(20, F, 0), arrive(4), slower(5000, 9000, 40, 1), slower(9000, 13000, 20, 1), judge("40 ms slower for 4 s, then 20 ms", 60, 12, 17);
    made(20, F, 0), arrive(4), slower(0, 5000, 40, 1), judge("40 ms faster after 5 s", 60, 4, 5);
    made(20, F, 0), arrive(4), slower(0, 5000, 25, 1), judge("25 ms faster after 5 s", 60, 4, 6);
    made(20, F, 0), arrive(4), slower(5000, 5200, 200, 1), slower(8000, 8100, 100, 1), judge("two stalls", 60, 25, 4);
    made(20, F, 0), arrive(1), turning(9), judge("the camera turns and stands", 60, 1, 6);
    made(20, F, 0), arrive(10), judge("a network that varies by 10 ms", 60, 6, 7);
    const double lates[] = {10, 24, 40, 100};
    for (int i = 0; i < 4; i++) {
      made(20, F, 0), arrive(4), begins(0, 0, lates[i]);
      sprintf(name, "the first frames are %g ms late", lates[i]), judge(name, 60, 1, 5);
      made(20, F, 0), arrive(4), begins(300, 3000, lates[i]);
      sprintf(name, "the same after a pause of the PC, %g ms", lates[i]), judge(name, 60, 7, 5);
    }
    made(20, F, 0), arrive(60), judge("a network that varies by 60 ms", 60, 150, 24);
    seed = start;
  }
  const int before = failed;
  uint32_t kept = seed;
  for (int i = 0; i < 40; i++) seed = 1 + (uint32_t)i, made(10, F, 0), arrive(0.5), once(60 + 9 * i, 12 + i % 4 * 4);
  if (failed == before) printf("ok   one frame comes 12 to 24 ms late, 1 to 7 seconds after the start: one gap\n");
  const int early = failed;
  for (int i = 3; i < 60; i++) seed = 1 + (uint32_t)i, made(10, F, 0), arrive(0.5), once(i, 22);
  if (failed == early) printf("ok   one of the first 60 frames comes 22 ms late: one gap\n");
  seed = kept;
  // 18 minutes: the clocks of PC and TV drift apart by one refresh meanwhile
  made(1080, F, 0), arrive(5);
  watch("drifting clocks", (Tv){.hz = 60 * (1 - 15e-6)}, 8, 2, 27);
  watch("clocks that drift the other way", (Tv){.hz = 60 * (1 + 15e-6)}, 12, 2, 24);
  watch("a TV with 59.94 Hz", (Tv){.hz = 59.94}, 50, 3, 29);
  watch("a TV with 59.94 Hz that counts nothing", (Tv){.hz = 59.94, .blind = 1}, 1000, 0, 23);
  watch("a TV that leaves out 2 of 1000 for no reason", (Tv){.hz = 60 * (1 - 15e-6), .noise = 2}, 30, 5, 26);
  watch("a TV with 59.94 Hz and a page with another clock", (Tv){.hz = 59.94, .other = -1000}, 1000, 8, 26);
  watch("a TV with 59.94 Hz whose player begins anew", (Tv){.hz = 59.94, .start = 600, .anew = 3}, 50, 3, 29);
  made(120, F, 0), arrive(2);
  watch("a TV that leaves out 40 while it starts", (Tv){.hz = 60, .start = 40}, 0, 0, 18);
  watch("a TV that shows next to nothing for 5 seconds", (Tv){.hz = 60, .stands = 60}, 0, 0, 18);
  kept = seed;
  watch("a TV that leaves out 12 in each of its first five seconds", (Tv){.hz = 60, .wakes = 12}, 0, 0, 18);
  seed = kept;
  made(1080, F, 0), arrive(1), turning(9);
  watch("the camera turns and stands", (Tv){.hz = 60 * (1 - 15e-6)}, 8, 2, 33);
  watch("the same, and big frames are unpacked 5 ms slower", (Tv){.hz = 60 * (1 - 15e-6), .unpack = 5, .shake = 1}, 35, 3, 40);
  watch("the same with 59.94 Hz", (Tv){.hz = 59.94, .unpack = 5, .shake = 1}, 60, 4, 40);
  made(1080, F, 0), arrive(4), pauses(1000, 25, 35);
  watch("pauses of 25 to 35 ms every second", (Tv){.hz = 60 * (1 - 15e-6)}, 15, 2, 52);
  made(1080, F, 0), arrive(4), pauses(20000, 60, 120), judge("pauses of 60 to 120 ms every 20 seconds: waiting is in vain", 60, 8, 5);
  made(1080, 1000 / 59.94, 0), arrive(1), turning(9);
  watch("a PC and a TV with 59.94 Hz", (Tv){.hz = 59.94 * (1 - 15e-6), .unpack = 5, .shake = 1}, 35, 3, 42);
  made(1080, F * (1 - 50e-6), 0), arrive(1), turning(9);
  watch("the clock of the TV is slow", (Tv){.hz = 60}, 13, 2, 40);  // for some minutes nobody knows that
  made(1080, F * (1 + 50e-6), 0), arrive(1), turning(9);
  watch("the clock of the TV is fast", (Tv){.hz = 60}, 12, 2, 33);
  seed = 1, made(1080, F, 0), arrive(3), lifts(20000, 5000, 20, 60);
  watch("every 20 seconds everything comes 20 to 60 ms later for 5 s", (Tv){.hz = 60 * (1 - 15e-6)}, 220, 5, 62);
  seed = 1, made(1080, F, 0), arrive(3), lifts(30000, 10000, 40, 45);
  watch("every 30 seconds 40 to 45 ms later for 10 s", (Tv){.hz = 60 * (1 - 15e-6)}, 180, 5, 50);
  seed = 1, made(1500, F, 0), arrive(2), turning(9), slower(600000, 1500000, 40, 1);
  watch("after ten minutes everything comes 40 ms later for good", (Tv){.hz = 60}, 3, 1, 53);
  seed = 2, made(1080, F, 0), arrive(2), pauses(1000, 40, 60);
  watch("pauses of 40 to 60 ms every second", (Tv){.hz = 60 * (1 - 15e-6)}, 450, 4, 58);
  made(12, F, 0), arrive(4), clock_moves(0, 3600000), judge("the clock of the PC is an hour ahead from the start", 60, 1, 3.5);
  made(12, F, 0), arrive(4), clock_moves(0, -3600000), judge("the clock of the PC is an hour behind from the start", 60, 1, 3.5);
  const double jumps[] = {5, 7, 12, 20};
  for (int i = 0; i < 4; i++) {
    made(300, F, 0), arrive(4), clock_moves(6000, jumps[i]);
    sprintf(name, "the clock of the PC goes %g ms ahead", jumps[i]), judge(name, 60, 1, 3.5);
  }
  made(400, F, 0), arrive(2), other_rate(6000, 1000 / 59.94 - F), judge("the PC changes from 60 to 59.94", 60, 1.5, 2.2);
  made(400, 1000 / 59.94, 0), arrive(2), other_rate(6000, F - 1000 / 59.94), judge("the PC changes from 59.94 to 60", 60, 2, 9);
  seed = 1, made(1080, F, 0), arrive(1), turning(9), slower(0, 150000, 40, 1);
  watch("after 2.5 minutes everything comes 40 ms earlier for good", (Tv){.hz = 60}, 4, 1, 39);
  seed = 1, made(1080, F * (1 - 50e-6), 0), arrive(1), turning(9), begins(36000, 2000, 0);
  watch("after ten minutes the PC pauses, and the clock of the TV is slow", (Tv){.hz = 60}, 13, 2, 37.4);
  for (int i = 1; i < 4; i++) {
    seed = (uint32_t)i, made(1080, F, 0), arrive(5);
    watch("the page hears of the refreshes up to 5 ms wrong", (Tv){.hz = 60 * (1 - 15e-6), .blur = 5}, 30, 3, 28);
    watch("up to 4 ms, with 59.94 Hz", (Tv){.hz = 59.94, .blur = 4}, 160, 8, 35);
  }
  for (int i = 1; i < 4; i++) {
    seed = (uint32_t)i, made(1080, F, 0), holes(1000, 3), arrive(2), turning(9);
    watch("after every hole all frames are up to 3 ms late", (Tv){.hz = 60 * (1 - 15e-6)}, 20, 2, 35);
  }
  for (int i = 1; i < 4; i++) {
    seed = (uint32_t)i, made(1080, F, 0), arrive(4), pauses(1000, 10, 25);
    quick("pauses of 10 to 25 ms every second", (Tv){.hz = 60 * (1 - 15e-6)}, 25, 3, 35, 2);
  }
  printf(failed ? "%d BAD\n" : "all ok\n", failed);
  return failed != 0;
}
