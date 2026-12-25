// Even hand-over of the frames to the player.
//
// The player of the TV shows a frame as soon as it gets it, so the moment of the hand-over decides how even the motion is.
// The network brings the frames a little unevenly. Every frame therefore gets a place in time and is handed over a fixed time
// after it. That time is just long enough for the usual unevenness of the network; a frame that comes later than that goes out
// at once.
//
// There are two ideas of the place, and the one counts by which the frames arrive more evenly:
//   the grid   One frame after the other at the rate of the stream. The capture times only say how many steps a frame is after
//              the one before. They can be off by up to one refresh of the PC's screen if that runs at another rate than the
//              stream (75, 100, 144, 165 Hz), and by some milliseconds when the PC is busy.
//   the times  The capture times themselves, for a game that doesn't keep the rate of the stream on a screen that follows it.
#pragma once
#include <stdint.h>

#define PACE_WINDOW 96  // frames that count for what is usual (1.6 s at 60 FPS)
#define PACE_FEW 12     // frames that prove that the delay of the network changed

typedef struct {
  double frame;                 // time between two frames of the stream, ms
  double host;                  // capture time of the last frame
  double place[2];              // of the last frame: on the grid, and by the capture times
  double centre;                // usual distance between the two
  double off[PACE_WINDOW];      // distance between the two, of the last frames
  double late[2][PACE_WINDOW];  // arrival minus place, of the last frames
  uint32_t seen, count;         // frames since the start or the last pause, and since the delay of the network changed
  int own;                      // 0 = the grid counts, 1 = the capture times count
  double wait;                  // hand-over time minus place (clock of the TV minus clock of the PC)
  double usual, spread, uneven; // usual arrival, unevenness that is allowed for, and all of it
  double guard;                 // extra time while the hand-over would fall on the refresh of the TV
  double guardSince;            // when the guard changed last
  uint32_t guardDrops[2], guardSeen, guardMoves;
} Pace;

static void pace_init(Pace* p, double frameMs) {
  *p = (Pace){.frame = frameMs, .guardSince = -1e9};
}

static double pace_limit(double v, double lo, double hi) { return v < lo ? lo : v > hi ? hi : v; }

// The middle value of n numbers (changes their order)
static double pace_median(double* v, int n) {
  int lo = 0, hi = n - 1;
  const int k = n / 2;
  while (lo < hi) {
    const double x = v[k];
    int i = lo, j = hi;
    do {
      while (v[i] < x) i++;
      while (v[j] > x) j--;
      if (i <= j) {
        const double t = v[i];
        v[i++] = v[j];
        v[j--] = t;
      }
    } while (i <= j);
    if (j < k) lo = i;
    if (k < i) hi = j;
  }
  return v[k];
}

// The middle of the last values. uneven: how much later than that most of them can be, three standard deviations, estimated so
// that single stalled frames don't count, but not more than all of them but one were late
static double pace_usual(const double* from, uint32_t count, double* uneven) {
  double v[PACE_WINDOW];
  const int n = count < PACE_WINDOW ? (int)count : PACE_WINDOW;
  for (int i = 0; i < n; i++) v[i] = from[i];
  const double middle = pace_median(v, n);
  if (uneven) {
    double first = middle, second = middle;
    for (int i = 0; i < n; i++) {
      if (v[i] > first) second = first, first = v[i];
      else if (v[i] > second) second = v[i];
      v[i] = __builtin_fabs(v[i] - middle);
    }
    const double most = (n < 32 ? first : second) - middle + 1;
    *uneven = 3 * 1.4826 * pace_median(v, n);
    if (*uneven > most) *uneven = most;
  }
  return middle;
}

static void pace_measure(Pace* p) {
  double usual[2], uneven[2];
  for (int i = 0; i < 2; i++) usual[i] = pace_usual(p->late[i], p->count, &uneven[i]);
  const int before = p->own;
  // The grid is the smoother one, so the capture times have to be clearly better
  p->own = uneven[1] < (before ? uneven[0] * 0.95 : uneven[0] * 0.75 - 0.5);
  p->usual = usual[p->own];
  p->uneven = uneven[p->own];
  p->spread = pace_limit(p->uneven, 0, p->frame / 2);
  // Every change of the wait is an uneven step in the motion, so small ones have to be worth it
  const double wait = p->usual + p->spread;
  if (p->own != before || p->count <= PACE_FEW || __builtin_fabs(wait - p->wait) > 0.7) p->wait = wait;
}

// If the last frames all came later or earlier than usual, the delay of the network changed: then only they count
static void pace_follow(Pace* p) {
  double last[2][PACE_FEW], v[PACE_FEW];
  for (int i = 0; i < 2; i++) {
    for (int k = 0; k < PACE_FEW; k++) last[i][k] = p->late[i][(p->count - PACE_FEW + k) % PACE_WINDOW];
  }
  for (int k = 0; k < PACE_FEW; k++) v[k] = last[p->own][k];
  const double moved = __builtin_fabs(pace_median(v, PACE_FEW) - p->usual);
  if (moved < p->frame / 4 || moved < p->uneven) return;
  for (int i = 0; i < 2; i++) {
    for (int k = 0; k < PACE_FEW; k++) p->late[i][k] = last[i][k];
  }
  p->count = PACE_FEW;
  pace_measure(p);
}

// A frame arrived. host: its capture time on the PC, now: when it was complete (both ms). Returns when to hand it over.
static double pace_frame(Pace* p, double host, double now) {
  const double frame = p->frame, step = host - p->host;
  p->host = host;
  if (!p->seen || step > 1000) {
    // The first frame, or the PC paused: start anew with this frame
    p->seen = p->count = 0;
    p->centre = 0;
    p->place[0] = p->place[1] = host;
  } else {
    // A clock that goes back says nothing
    p->place[1] += step > 0 ? step : frame;
    const double next = p->place[0] + frame, far = p->place[1] - next - p->centre;
    const int stamps = far > frame / 2 ? (int)(far / frame + 0.5) : 0;
    int more = stamps;
    // A frame can't arrive before it was made. If it seems so, its capture time jumped and nothing is missing.
    while (more && !p->own && now - next - more * frame < p->usual - 0.6 * frame) more--;
    p->place[0] = next + more * frame;
    if (more != stamps) p->place[1] = p->place[0] + p->centre;
  }
  p->off[p->seen++ % PACE_WINDOW] = p->place[1] - p->place[0];
  if (p->seen <= 8 || !(p->seen & 7)) p->centre = pace_usual(p->off, p->seen, 0);

  // The delay of the network fell by more than two frames: follow at once, or every frame waits for nothing
  const double late = now - p->place[p->own];
  if (p->count && late < p->usual - 2 * frame && late < p->wait - 2 * frame) p->count = 0;
  for (int i = 0; i < 2; i++) p->late[i][p->count % PACE_WINDOW] = now - p->place[i];
  p->count++;
  if (p->count >= 2 * PACE_FEW && !(p->count & 3)) pace_follow(p);
  if (p->count <= 8 || !(p->count & 7)) pace_measure(p);
  const double due = p->place[p->own] + p->wait + p->guard;
  return due > now ? due : now;
}

// Once per second: the frames that the TV left out so far. If they pile up although the frames come evenly, the hand-over
// falls on the refresh of the TV, and moving it by a few milliseconds ends that. The clocks of PC and TV drift apart slowly,
// so this is needed about every quarter of an hour.
static int pace_dropped(Pace* p, uint32_t dropped, double now, int uneven) {
  if (!p->guardSeen++) p->guardDrops[0] = p->guardDrops[1] = dropped;  // what it left out while it started doesn't count
  const uint32_t before = p->guardDrops[1];
  p->guardDrops[1] = p->guardDrops[0];
  p->guardDrops[0] = dropped;
  if (uneven || dropped - before < 3 || now - p->guardSince < 20000 || p->count < PACE_WINDOW) return 0;
  p->guard = p->guard > 0 ? 0 : 3;
  p->guardSince = now;
  p->guardMoves++;
  return 1;
}
