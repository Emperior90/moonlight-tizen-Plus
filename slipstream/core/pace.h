// Even hand-over of the frames to the player.
//
// The player of the TV shows a frame as soon as it gets it, so the moment of the hand-over decides how even the motion is.
// The network brings the frames a little unevenly. Every frame therefore gets a place in time and is handed over a fixed time
// after it: the wait. A frame that comes later than that goes out at once.
//
// There are two ideas of the place, and the one counts by which the frames arrive more evenly:
//   the grid   One frame after the other at the rate of the stream. The capture times only say how many steps a frame is after
//              the one before. They can be off by up to one refresh of the PC's screen if that runs at another rate than the
//              stream (75, 100, 144, 165 Hz), and by some milliseconds when the PC is busy. Sunshine takes the frames by a timer
//              of its own, and starts it anew after every hole: then all of them are off by the same time until the next hole.
//   the times  The capture times themselves, for a game that doesn't keep the rate of the stream on a screen that follows it.
//
// How long the wait has to be, the last minutes tell and not the last second: while the camera turns, a frame is several times
// bigger than while it stands, and takes milliseconds longer through the air. With a short memory every turn would begin with a
// picture that stands twice and end with one that is left out.
//
// The clocks of PC and TV never run equally fast. The line through the arrivals of the last ten minutes shows how much they differ, and
// then the places run at the speed of the TV. Without that a frame that came minutes ago would seem to have come later than it did.
//
// The TV changes its picture at a beat of its own. If the hand-over falls on that moment, some frames come just before it and
// some just after: one picture is left out, the next one stands twice, again and again. The TV counts the pictures that it leaves
// out. When they prove that, the hand-over keeps to the beat of the TV, away from that moment.
#pragma once
#include <stdint.h>

#define PACE_WINDOW 96         // frames that count for what is usual at the moment (1.6 s at 60 FPS)
#define PACE_FEW 16            // with fewer than that nothing is certain: the first one is often late
#define PACE_BINS 192          // steps of the long memory. The last one holds what comes too late with any wait
#define PACE_STEP 0.25         // ms of each
#define PACE_LOW 48            // the step for what is usual: 12 ms of room before it, 36 ms after it
#define PACE_MEMORY 60000.0    // ms after which a frame counts only 37 % in the long memory
#define PACE_MOST 25.0         // ms: longer than that no frame waits because of the network. So the usual pauses of a Wi-Fi don't show
#define PACE_WORTH 2.0         // ms: so much more delay is worth one jerk per minute less
#define PACE_QUICK 0.3         // the same for somebody who would rather see soon what the controller does
#define PACE_LINE 600.0        // s that tell how the clocks of PC and TV drift apart

typedef struct {
  double frame;                 // time between two frames of the stream, ms
  double host;                  // capture time of the last frame
  double place[2];              // of the last frame: on the grid, and by the capture times
  double centre;                // usual distance between the two
  double low, high, room;       // between these it was so far, and so far apart they may be before the PC counts as slower than the stream
  double off[PACE_WINDOW];      // distance between the two, of the last frames
  double late[2][PACE_WINDOW];  // arrival minus place, of the last frames
  uint32_t seen, count;         // frames since the start or the last pause, and since the delay of the network fell
  int own, lasts;               // 0 = the grid counts, 1 = the capture times count; looks in a row that spoke for the other one
  double usual, uneven;         // usual arrival, and how much later than that most frames can be

  double worth;                 // PACE_WORTH or PACE_QUICK
  double wait;                  // hand-over time minus place (clock of the TV minus clock of the PC)
  double waitSince;             // when it changed last
  double faster;                // how much faster than that of the PC the clock of the TV runs, as far as we know
  double drift, level;          // the line through the usual arrivals: ms that it rises per ms, and where it is now
  double lineAt;                // when it was looked at last
  uint32_t line;                // and how often
  double came[PACE_BINS], from; // the long memory: how many frames came how late, and where its first step begins
  double held;                  // how late the last frame was, if it was in vain to wait for it
  double all, weight;           // its sum, and what the next frame counts

  double tick, beat;            // of the TV: a moment at which it changed its picture, and the time between two of them
  double tickFirst, ticks;      // the first one we heard of, and how many changes ago that is
  uint32_t ticked, astray;      // how many fitted, and how many in a row didn't
  double lag, vague;            // by how much they miss it lately, and how unevenly
  int where;                    // 0 = the hand-over follows the PC alone, 1 to 3 = it keeps to the beat, so many quarters of it before the moment of trouble
  double trouble;               // that moment, as time after a tick
  double slot, slotPlace, due;  // the last hand-over that kept to the beat, the place of its frame, and the last one of all as planned
  double left[4], stayed[4];    // for each `where`: pictures that the TV left out per minute without a reason that we know, and seconds spent there
  double odd, movedAt;          // such pictures lately, and when the hand-over moved last
  double tardy, tardyBefore;    // pictures that the TV had to leave out because late frames came close together
  double gone;                  // when the last frame went out
  uint32_t drops;               // left out by the TV
  uint32_t seconds, moves;
} Pace;

static void pace_init(Pace* p, double frameMs) {
  *p = (Pace){.frame = frameMs, .worth = PACE_WORTH, .weight = 1, .held = -1e18, .waitSince = -1e9, .movedAt = -1e9};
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
  double first = middle, second = middle;
  for (int i = 0; i < n; i++) {
    if (v[i] > first) second = first, first = v[i];
    else if (v[i] > second) second = v[i];
    v[i] = __builtin_fabs(v[i] - middle);
  }
  const double most = (n < 32 ? first : second) - middle + 1;
  *uneven = 3 * 1.4826 * pace_median(v, n);
  if (*uneven > most) *uneven = most;
  return middle;
}

// ---- how the frames arrive at the moment ----

static void pace_measure(Pace* p) {
  double usual[2], uneven[2];
  for (int i = 0; i < 2; i++) usual[i] = pace_usual(p->late[i], p->count, &uneven[i]);
  const int before = p->own;
  // The grid is the smoother one, so the capture times have to be clearly better
  const int better = uneven[1] < (before ? uneven[0] * 0.95 : uneven[0] * 0.75 - 0.5);
  p->lasts = better == before ? 0 : p->lasts + 1;
  if (p->lasts > PACE_WINDOW / 8) p->own = better, p->lasts = 0;  // one look every 8 frames: a jump of the capture times is in the window for so long
  const double by = usual[p->own] - p->usual;
  p->usual += by;
  p->uneven = uneven[p->own];
  // After a pause, or when the way got shorter: how uneven it is stays known
  if (p->count <= PACE_FEW) p->from += by, p->wait += by;
  if (p->own != before) p->all = p->line = p->faster = 0;  // what is remembered belongs to the other idea
  if (p->all < PACE_FEW * p->weight) p->wait = p->usual + pace_limit(p->uneven, 0, p->frame / 2);  // too little is remembered yet
}

// ---- the wait ----

static void pace_remember(Pace* p, double late) {
  if (p->count < PACE_FEW) return;
  if (!p->all) {
    for (int i = 0; i < PACE_BINS; i++) p->came[i] = 0;
    p->from = p->usual - PACE_LOW * PACE_STEP;
    p->weight = 1;
  }
  // After a pause that no wait can hide, the frames that were held up behind the first one come all at once. They don't count either
  const double step = (late - p->from) / PACE_STEP;
  const int vain = step >= PACE_BINS - 1 || late < p->held - p->frame / 2;
  p->held = vain ? late : -1e18;
  p->came[vain ? PACE_BINS - 1 : (int)pace_limit(step, 0, PACE_BINS - 2)] += p->weight;
  p->all += p->weight;
  p->weight *= 1 + p->frame / PACE_MEMORY;  // instead of making all the older ones lighter
}

// Once per second: the line that fits best to what was usual in each of the last ones. The older ones fade away. Minutes without a
// jump have to pass before it tells anything
static void pace_line(Pace* p, double now) {
  const double time = now - p->lineAt;
  if (p->line && time < 1000) return;
  p->lineAt = now;
  if (!p->line++) {
    p->level = p->usual;
    return;
  }
  const double n = pace_limit(p->line, 2, PACE_LINE), error = p->usual - p->level - (p->drift - p->faster) * time;
  p->level = p->usual - error * (1 - 2 * (2 * n - 1) / (n * (n + 1)));
  p->drift += error * 6 / (n * (n + 1)) / time;
  if (p->line > PACE_LINE / 2) p->faster = pace_limit(p->drift, -1e-4, 1e-4);
}

// Takes the wait that is worth its delay. late: the frame that has just come is
static void pace_choose(Pace* p, double now, int late) {
  const double inTime = p->all - p->came[PACE_BINS - 1];
  if (inTime < p->all / 2) {
    p->all = 0;  // most of them came later than all steps: what is remembered says nothing about now
    return;
  }
  int middle = 0;
  for (double below = 0; middle < PACE_BINS - 2 && (below += p->came[middle]) < inTime / 2;) middle++;
  if (middle < PACE_LOW - 16 || middle > PACE_LOW + 16 || p->weight > 1e6) {
    // The clocks of PC and TV drift apart, so the window follows. And the numbers stay small
    const int by = middle - PACE_LOW;
    double old[PACE_BINS];
    __builtin_memcpy(old, p->came, sizeof old);
    for (int i = 0; i < PACE_BINS; i++) p->came[i] = 0;
    for (int i = 0; i < PACE_BINS; i++) p->came[i < PACE_BINS - 1 ? (int)pace_limit(i - by, 0, PACE_BINS - 1) : i] += old[i] / p->weight;
    p->all /= p->weight;
    p->from += by * PACE_STEP;
    p->weight = 1;
    middle = PACE_LOW;
  }
  // Everything comes later by more than a frame for the moment, or that is over: how uneven it is stays known
  const double off = p->usual - p->from - middle * PACE_STEP;
  if (p->count >= PACE_FEW && p->uneven < p->frame && __builtin_fabs(off) > p->frame) p->from += off, p->wait += off, p->line = 0;

  // A frame that is late by a tenth of a refresh misses it with a chance of one tenth, and then one picture stands twice and another
  // one is left out: two jerks
  const double share = p->worth * 2 * PACE_STEP / p->frame * 60000 / p->frame / p->all;
  const int most = middle + (int)(PACE_MOST / PACE_STEP);
  double later = 0, jerks = 0, best = 1e18, choice = 0, mine = 1e18;
  for (int i = PACE_BINS - 1; i >= middle; i--) {
    const double end = p->from + (i + 1) * PACE_STEP;  // with this wait everything up to this step comes in time
    if (i <= most && jerks + end < best) best = jerks + end, choice = end;
    if (mine > 1e17 && p->wait >= end - PACE_STEP / 2) mine = jerks + p->wait;
    if (i < PACE_BINS - 1) later += p->came[i];
    jerks += later * share;
  }
  // A change can cost a jerk itself. So a longer wait begins with a frame that is late anyway: the frames behind it keep their distance.
  // A shorter one only comes when that lasts. And when the clocks drift so that all frames come earlier and earlier, the wait must not
  // stay behind
  const int behind = p->wait > p->from + most * PACE_STEP + 2;
  if ((mine - best > 2 || behind) && (choice > p->wait ? late : now - p->waitSince > 20000)) p->wait = choice, p->waitSince = now;
}

// ---- the beat of the TV ----

// The page tells about once per second when the TV changed its picture
static void pace_tick(Pace* p, double when) {
  const double n = p->ticked ? __builtin_floor((when - p->tick) / p->beat + 0.5) : -1, off = when - p->tick - n * p->beat;
  p->lag += (pace_limit(off, -p->beat, p->beat) - p->lag) / 8;  // always the same: only the TV has changed its rate
  p->vague += (pace_limit(__builtin_fabs(off - p->lag), 0, p->beat) - p->vague) / 8;
  if (n < 0 || n > 3600 || p->astray > 3) {
    p->tick = p->tickFirst = when;
    p->beat = p->frame;
    p->ticks = p->astray = p->where = 0;  // and nothing is known about this beat
    p->ticked = 1;
    for (int i = 0; i < 4; i++) p->left[i] = p->stayed[i] = 0;
  } else if (__builtin_fabs(off) > p->beat / 3) {
    p->astray++;
  } else if (n > 0) {
    p->astray = 0;
    p->ticked++;
    p->ticks += n;
    p->tick += n * p->beat + off * 0.2;
    p->beat = (when - p->tickFirst) / p->ticks;
  }
}

// Is the beat known well enough, and is it that of the stream? 59.94 against 60 is
static int pace_beats(const Pace* p) { return p->ticked > 5 && __builtin_fabs(p->beat / p->frame - 1) < 0.005; }

// Every frame goes out at the same moment of the beat, one beat after the frame before, until that would be too early or more
// than a whole beat too late. Then the TV shows one picture twice or leaves one out: PC and TV don't run equally fast
static double pace_keep(Pace* p, double place, double due) {
  const double base = p->tick + p->trouble - p->where * p->beat / 4, next = p->slot + __builtin_floor((place - p->slotPlace) / p->frame + 0.5) * p->beat;
  double slot = base + __builtin_floor((next - base) / p->beat + 0.5) * p->beat;
  if (slot < due || slot > due + p->beat + 1) slot = base + __builtin_ceil((due - base) / p->beat) * p->beat;
  if (slot < p->slot + p->beat / 2) p->tardy++;  // two in the same beat: the TV leaves one out, and we know why
  p->slotPlace = place;
  return p->slot = slot;
}

// Once per second: the pictures that the TV left out so far. Returns 1 if the hand-over moves
static int pace_dropped(Pace* p, uint32_t dropped, double now) {
  double fresh = (double)dropped - p->drops - (p->tardy - p->tardyBefore);
  // What it left out while it started doesn't count, a new player counts from 0, and when nearly everything is left out, the beat isn't the reason
  if (p->seconds++ < 5 || dropped < p->drops || fresh > 800 / p->frame) fresh = 0;
  p->drops = dropped;
  p->tardyBefore = p->tardy;
  p->odd = pace_limit(p->odd * 0.93 + fresh, -3, 60);
  p->stayed[p->where]++;
  p->left[p->where] += (fresh * 60 - p->left[p->where]) / pace_limit(p->stayed[p->where], 1, 60);
  // A few can be chance, many in a row can't
  if (p->odd < 2.5 || (p->odd < 6 && p->stayed[p->where] < 20) || now - p->movedAt < 3000 || p->seen < PACE_WINDOW || !pace_beats(p)) return 0;
  int best = p->where;
  for (int i = 0; i < 4; i++) {
    if (p->left[i] < p->left[best]) best = i;
  }
  if (best == p->where || p->left[best] > p->left[p->where] / 2) return 0;  // nowhere else it is clearly better
  if (!p->stayed[1]) p->trouble = p->due - p->tick;
  p->where = best;
  p->slot = -1e18;
  p->odd = 0;
  p->movedAt = now;
  p->moves++;
  return 1;
}

// ---- a frame ----

// A frame arrived. host: its capture time on the PC, now: when it was complete (both ms). Returns when to hand it over.
static double pace_frame(Pace* p, double host, double now) {
  const double frame = p->frame, step = host - p->host, faster = 1 + p->faster;
  p->host = host;
  if (!p->seen || step > 1000) {
    // The first frame, or the PC paused: start anew with this frame
    p->seen = p->count = p->line = 0;
    p->centre = p->low = p->high = 0;
    p->room = 3;
    p->place[0] = p->place[1] = host;
  } else {
    // A clock that goes back says nothing
    p->place[1] += (step > 0 ? step : frame) * faster;
    const double next = p->place[0] + frame * faster, far = p->place[1] - next - p->centre;
    const int stamps = far > frame / 2 ? (int)(far / frame + 0.5) : 0;
    int more = stamps;
    // A frame can't arrive before it was made. If it seems so, its capture time jumped and nothing is missing.
    while (more && !p->own && now - next - more * frame < p->usual - 0.6 * frame) more--;
    p->place[0] = next + more * frame;
    if (more != stamps) p->place[1] = p->place[0] + p->centre;
  }
  p->off[p->seen++ % PACE_WINDOW] = p->place[1] - p->place[0];
  if (p->seen <= 8 || !(p->seen & 7)) {
    // The distance jumps when the timer of the PC starts anew: the grid stays. When it creeps on and on, the screen of the PC runs a little
    // slower than the stream (59.94 Hz), the PC takes its frames at that rate, and the grid goes with it. Faster it never does
    double wide;
    const double before = p->centre, jump = __builtin_fabs((p->centre = pace_usual(p->off, p->seen, &wide)) - before);
    if (jump > 0.04 * frame) p->room = pace_limit(p->room + jump, 0, 1.1 * frame);
    if (p->centre < p->low) p->low = p->centre;
    if (p->centre > p->high) p->high = p->centre;
    const double by = p->high - p->low - p->room;
    if (by > 0 && p->centre == p->high) {
      for (int i = 0; i < PACE_WINDOW; i++) p->off[i] -= by;
      p->place[0] += by, p->centre -= by, p->high -= by;
    }
  }

  // The delay of the network fell by more than two frames: follow at once, or every frame waits for nothing
  const double early = now - p->place[p->own];
  if (p->count && early < p->usual - 2 * frame && early < p->wait - 2 * frame) p->count = p->line = 0;
  for (int i = 0; i < 2; i++) p->late[i][p->count % PACE_WINDOW] = now - p->place[i];
  p->count++;
  if (p->count <= 8 || !(p->count & 7)) pace_measure(p);

  const double place = p->place[p->own];
  pace_remember(p, now - place);
  const int late = now > place + p->wait;
  if ((!(p->seen & 7) || late) && p->all > (PACE_FEW - 1) * p->weight) pace_choose(p, now, late);
  if (p->count >= PACE_WINDOW) pace_line(p, now);
  double due = place + p->wait;
  if (p->where && pace_beats(p)) due = pace_keep(p, place, due);
  p->due = due;
  const double out = due > now ? due : now;
  if (now > due + 1) p->tardy += pace_limit(1 - (out - p->gone) / p->frame, 0, 1);  // it follows another late one too soon
  return p->gone = out;
}
