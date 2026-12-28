// An evening of play through the whole picture module (core/video.c) in a made-up world with a made-up clock. The PC takes frames
// whose size follows the game: the camera turns or stands. Every byte needs its time through the Wi-Fi, which is still or bad. The
// thread wakes up a little late. The TV has a clock of its own, shows the newest frame at each refresh and counts what it leaves
// out, and the page tells the module once per second about that and about the last refresh.
// A jerk is a frame that nobody sees, or a refresh too many between two frames.
// gcc -O2 -DNATIVE -w -o evening_test test/evening_test.c -lm && ./evening_test [minutes] [evenings]
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../core/video.c"

static uint64_t seed;
static double chance(void) {
  seed ^= seed << 13;
  seed ^= seed >> 7;
  seed ^= seed << 17;
  return (double)(seed >> 11) / 9007199254740992.0;
}
static double normal(void) { return sqrt(-2 * log(1 - chance())) * cos(6.283185307179586 * chance()); }

typedef struct {
  const char* name;
  double spread, tail;   // ms by which single frames are late
  double late, stalls;   // frames per minute that come 5 to 20 ms late, breaks of 30 to 120 ms per hour
  double sway;           // how much its speed changes
} Air;
typedef struct {
  const char* name;
  double fps, hz, taken; // rate of the stream, refreshes per second of the TV, and frames per second that the PC really takes
  double unpack;         // ms that the TV needs for a big frame
  double noise;          // frames per 1000 that it leaves out for no reason
  int blind;             // it counts nothing
  double most[5];        // jerks per 10 minutes, for each kind of Wi-Fi
  double moves;          // of the hand-over per 10 minutes
  int lag;               // s by which its count is late
  double blur;           // ms by which the page is wrong about the last refresh
  double slower;         // ms that a picture may take longer than in the other worlds
  double mute;           // s in which the page hears nothing of the refreshes. The rate from the menu is known, but not exactly
  double until;          // s after which it hears no more of them
  u32 seldom;            // it hears of one only every so many seconds
  double menu;           // refreshes per second that the menu measured, if that is another number
  double wait;           // ms until the first picture comes. The page says nothing before that
  double change, then;   // s after which the TV changes its rate, and to how many refreshes per second
} World;

static const double far[] = {41, 42, 52, 58, 64};  // ms from the PC to the screen, at most, for each kind of Wi-Fi
static const Air airs[] = {{"still", 0.15, 0, 0, 0, 0.02}, {"calm", 0.3, 0.2, 2, 2, 0.05}, {"middling", 0.6, 0.5, 10, 6, 0.12},
  {"restless", 1, 1, 40, 20, 0.2}, {"bad", 1.5, 2, 100, 60, 0.3}};
static const World worlds[] = {
  {"60 FPS, a TV with 60 Hz", 60, 59.9991, 60, 1, 0, 0, {15, 35, 60, 60, 130}, 2},
  {"60 FPS, a TV with 59.94 Hz", 60, 59.94, 60, 1, 0, 0, {50, 65, 75, 85, 140}, 2},  // 36 of them can't be avoided
  {"PC and TV with 59.94 Hz", 60, 59.9391, 59.94, 1, 0, 0, {15, 35, 60, 60, 130}, 2},
  // The clock of the TV runs so much slower than that of the PC, or faster, that every frame seems to come a little earlier than the one before, or later
  {"a TV whose clock is slow", 60, 60.0021, 60.003, 1, 0, 0, {15, 35, 60, 60, 130}, 2},
  {"a TV whose clock is fast", 60, 59.9961, 59.997, 1, 0, 0, {25, 35, 60, 60, 130}, 2},
  // Hardly any two clocks drift that far apart. But then the wait must not only go by the jerks that it saves: it would grow and grow
  {"a TV whose clock is wrong by a second per hour", 60, 60.0171, 60.018, 1, 0, 0, {50, 50, 60, 65, 130}, 2, 0, 0, 25},
  {"59.94 Hz, big frames are unpacked slowly", 60, 59.94, 60, 6, 0, 0, {50, 65, 80, 85, 140}, 2},
  {"a TV that leaves out 2 of 1000 for no reason", 60, 59.9991, 60, 1, 2, 0, {110, 120, 130, 140, 190}, 5},  // 72 of them are that
  {"a TV that counts nothing", 60, 59.94, 60, 1, 0, 1, {330, 330, 370, 420, 520}, 0},
  {"120 FPS, a TV with 119.88 Hz", 120, 119.88, 120, 1, 0, 0, {110, 140, 150, 170, 320}, 6},  // 72 can't be avoided
  // What the TV tells may be nonsense, or it tells nothing. Then our own clock counts its beat, until the reports make sense again
  {"a TV whose count is 20 s late", 60, 59.94, 60, 1, 0, 0, {330, 330, 370, 420, 520}, 4, 20},
  {"a page that knows nothing about the refresh", 60, 59.94, 60, 1, 0, 0, {270, 270, 290, 260, 300}, 6, 0, 16},
  {"a page whose times waver by 8 ms", 60, 59.9991, 60, 1, 0, 0, {40, 40, 45, 50, 130}, 3, 0, 8},  // no nonsense yet
  {"a page that never hears of a refresh", 60, 59.9991, 60, 1, 0, 0, {60, 70, 70, 100, 120}, 4, 0, 0, 0, 1e9},
  {"a page that hears of the refreshes after five minutes", 60, 59.9991, 60, 1, 0, 0, {30, 50, 50, 70, 90}, 3, 0, 0, 0, 300},
  {"a page that hears no more of them after four minutes", 60, 59.9991, 60, 1, 0, 0, {20, 40, 50, 70, 100}, 3, .until = 240},
  {"a page that hears of one refresh in 15 seconds", 60, 59.9991, 60, 1, 0, 0, {30, 50, 50, 70, 100}, 3, .seldom = 15},  // one clock must do
  {"a PC that begins late, and a wrong rate in the menu", 60, 59.94, 60, 1, 0, 0, {50, 65, 75, 85, 140}, 2, .menu = 60, .wait = 8000},
  {"a TV that goes from 60 to 59.94 Hz after five minutes", 60, 59.9991, 60, 1, 0, 0, {45, 55, 65, 80, 130}, 2, .change = 300, .then = 59.9391},  // 27 can't be avoided
};

#define PARTS 8       // packets per frame
#define KEEP 65536
static const int BYTES = 1376;
static World world;
static Air air;
static double T, frame, refresh, phase, full;      // the clock, times in ms, bytes of the biggest frame
static struct { double made, size; } about[KEEP];
static struct { double at, stamp; u32 frame; u16 number; u8 part; } queue[KEEP];
static u32 out, in, frameNumber;
static u16 packetNumber;
static double nextFrame, before, stall, sway, until, level;
static int turning, wanted;
static double slotBefore, delay, jerks, shown;
static u32 leftOut, lastShown, counts[64];

static void make(void) {
  const double made = nextFrame;
  const u32 f = ++frameNumber;
  nextFrame += frame;
  if (made > until) {
    turning = !turning;
    until = made + 300 + (turning ? 4700 : 3700) * chance() * chance();
    level = turning ? 0.93 + 0.05 * chance() : 0.45 * (0.5 + chance());
  }
  const double size = full * level * (1 + 0.03 * normal());
  sway += normal() * 0.02 * air.sway - sway * 0.02;
  double way = 6 + 0.4 * fabs(normal()) + fabs(normal()) * air.spread - air.tail * log(1 - chance());
  if (chance() < air.late / 60 / world.fps) way += 5 + 15 * chance();
  if (chance() < air.stalls / 3600 / world.fps) stall = made + 30 + 90 * chance();
  const double first = fmax(fmax(made + way, stall), before);
  before = first + size / (275e3 / 8 * (1 + pace_limit(sway, -0.5, 0.5)));
  about[f % KEEP].made = made;
  about[f % KEEP].size = size;
  for (int i = 0; i < PARTS; i++) {
    const u32 n = in++ % KEEP;
    queue[n].at = first + (before - first) * (i + 1) / PARTS;
    queue[n].stamp = made + 0.3 * chance();
    queue[n].frame = f;
    queue[n].number = packetNumber++;
    queue[n].part = (u8)i;
  }
}
static void go_on(double t) {
  while (nextFrame <= t + 1) make();
}
static double oversleep(void) { return 0.03 + 0.1 * fabs(normal()); }

double now_ms(void) { return T; }
void native_rest(double ms) { T += ms + oversleep(); }
int net_create(int a, int b, int c) { return 5; }
int net_bind(int a, const void* b, int c) { return 0; }
int net_connect(int a, const void* b, int c) { return 0; }
int net_close(int a) { return 0; }
int net_recv(int a, void* b, int c, int d) { return -1; }
int net_send(int a, const void* b, int c, int d) { return c; }
int net_send_to(int a, const void* b, int c, int d, const void* e, int f) { return c; }
int net_set(int a, int b, int c, const void* d, int e) { return 0; }
int net_get(int a, int b, int c, void* d, int e) { return *(int*)d = 425984, 4; }
int net_poll(void* waits, int count, int ms) {
  Wait* w = waits;
  const double end = T + ms;
  go_on(end);
  w->happened = in != out && queue[out % KEEP].at <= end;
  if (!w->happened) T = end + oversleep();
  else if (queue[out % KEEP].at > T) T = queue[out % KEEP].at + oversleep();
  return w->happened;
}
int net_recv_from(int fd, void* to, int room_, int flags, void* a, int b, int* c) {
  T += 0.002;
  go_on(T);
  if (in == out || queue[out % KEEP].at > T) return -6;
  const u32 n = out++ % KEEP, f = queue[n].frame;
  const Head h = {.rtp = 0x90, .sequence = swap16(queue[n].number), .timestamp = swap32((u32)(int64_t)(queue[n].stamp * 90)), .frame = f, .fec = (u32)queue[n].part << 12 | PARTS << 22};
  u8* data = (u8*)to + HEAD;
  memcpy(to, &h, HEAD);
  memset(data, 0, (size_t)BYTES);
  if (!queue[n].part) {
    const u8 first[8] = {1, 40, 0, f == 1 || wanted ? 2 : 1, 100};
    memcpy(data, first, 8), memcpy(data + 8, &f, 4);
    if (f > 1) wanted = 0;
  }
  return HEAD + BYTES;
}
void event(int kind, int a, int b) { wanted |= kind == EV_KEY || kind == EV_LOST; }
int append(const void* data, int n, int key, double pts, double duration) {
  const u32 f = *(const u32*)data;
  T += 0.1 + 0.05 * fabs(normal());
  const double ready = T + 0.1 * fabs(normal()) + world.unpack * about[f % KEEP].size / full, slot = ceil((ready - phase) / refresh);
  if (shown++ > 10 * world.fps) {
    const int left = slot <= slotBefore;
    jerks += left ? 1 : floor(fabs(slot - slotBefore - (f - lastShown) * frame / refresh) + 0.5);
    leftOut += (u32)left;
    if (chance() < world.noise / 1000) jerks++, leftOut++;
    delay += slot * refresh + phase - about[f % KEEP].made;
  }
  lastShown = f;
  slotBefore = fmax(slot, slotBefore);
  return GAVE;
}

int main(int count, char** words) {
  const double minutes = count > 1 ? atof(words[1]) : 20;
  const int evenings = count > 2 ? atoi(words[2]) : 2;
  int bad = 0;
  for (unsigned w = 0; w < sizeof worlds / sizeof *worlds; w++) {
    world = worlds[w];
    printf("%s\n", world.name);
    for (int a = 0; a < 5; a++) {
      air = airs[a];
      double allJerks = 0, allDelay = 0, moves = 0, uneven = 0;
      u32 lost = 0;
      for (int evening = 1; evening <= evenings; evening++) {
        seed = 88172645463325252ull ^ (uint64_t)evening * 0x9E3779B97F4A7C15ull;
        chance(), chance();
        T = 1000, frame = 1000 / world.taken, refresh = 1000 / world.hz, full = 150e6 / 8 / world.fps, phase = chance() * refresh;
        out = in = frameNumber = leftOut = lastShown = packetNumber = 0, turning = wanted = 0;
        nextFrame = T + 100 + world.wait, before = stall = slotBefore = -1e9, sway = until = level = delay = jerks = shown = 0;
        leftOutByTv = tvTick = 0;
        settings = (Settings){.payload = BYTES, .codec = AV1, .fps = (int)world.fps, .canSkip = 1, .pace = 1, .pingLength = 20, .zero = 1000};
        tvRate = (u32)(1e9 / refresh * (1 + (evening & 1 ? 3e-5 : -3e-5)));
        if (world.menu) tvRate = (u32)(world.menu * 1e6);
        if (start()) return 1;
        const double silent = T + world.mute * 1000;
        double page = T + 1200;
        u32 second = 0, last = 0;
        for (const double end = T + minutes * 60000; T < end;) {
          run(1);
          if (T < page) continue;
          page += 1000;
          if (!shown) continue;
          if (world.change && T > 1000 + world.change * 1000 && refresh != 1000 / world.then) {
            const double seen = slotBefore * refresh + phase, now = floor((T - phase) / refresh) * refresh + phase;
            refresh = 1000 / world.then, phase = now, slotBefore = floor((seen - now) / refresh + 0.5);
          }
          counts[++second & 63] = leftOut;
          leftOutByTv = world.blind || second <= world.lag ? 1 : counts[second - world.lag & 63] + 1;
          tvTick = (u32)((floor((T - phase) / refresh) * refresh + phase + (world.blur ? world.blur * (chance() - 0.5) : 0) - settings.zero) * 100);
          if (T < silent) tvTick = 0;
          if (world.until && T > 1000 + world.until * 1000 || world.seldom && second % world.seldom != 1) tvTick = last;
          last = tvTick;
        }
        allJerks += jerks, allDelay += delay / (shown - 10 * world.fps - 1), moves += figures.guardMoves, lost += figures.lost + figures.left + figures.refused;
        uneven = fmax(uneven, figures.crowdedUs * world.fps / 1000 / figures.frames);
      }
      const double tens = evenings * minutes / 10;
      const int ok = allJerks / tens <= world.most[a] && moves / tens <= world.moves && allDelay / evenings <= far[a] + world.slower && !lost
        && (w + a || uneven < 0.5);  // of 1000. Where nothing jerks, the log must not speak of uneven hand-overs
      bad += !ok;
      printf("%s  %-9s %6.1f jerks in 10 minutes, %4.1f ms from the PC to the screen, moved %.1f times, lost %u\n", ok ? "ok " : "BAD", air.name, allJerks / tens, allDelay / evenings, moves / tens, lost);
    }
  }
  printf(bad ? "%d BAD\n" : "all ok\n", bad);
  return !!bad;
}
