// The way of the picture: from the network socket to the video player of the TV, on one thread and without a single copy.
//
//   recv     Every packet lands directly at its final place in the frame. Its 32 bytes of header lie over the end of the
//            packet before, whose bytes are kept aside for that moment.
//   repair   Missing packets are calculated from the repair packets (Reed-Solomon, vectors of 128 bits).
//   order    After a loss, frames that build on the lost one are left out until the PC sends one that doesn't.
//   pace     Every frame waits until its moment on an even grid (pace.h).
//   append   The player gets the frame straight from this memory.
//
// Between two packets the thread sleeps as long as it can: while a frame comes in, it wakes about once per millisecond and
// takes everything that arrived, instead of waking for each of the 13,500 packets per second.
#include "gf.h"
#include "net.h"
#include "pace.h"

// What the script around this module does
IMPORT(append) int append(const void* data, int length, int key, double ptsMs, double durationMs);
IMPORT(event) void event(int kind, int a, int b);

// To the other threads: these pictures are lost, a keyframe is needed, the first picture came from the PC, the player took it
enum { EV_LOST = 1, EV_KEY = 2, EV_FIRST = 3, EV_SHOWN = 4 };
enum { GAVE = 0, CLOSED = 1, WANTS_KEY = 2, FULL = 3 };                   // answers of append(). CLOSED: until command 2 comes
enum { H264 = 0, HEVC = 1, AV1 = 2 };

#define HEAD 32         // header in front of the data of a packet: RTP 12, extension 4, video header 16
#define ROOM 1024       // free space in front of a frame: header of the first packet and HDR data
#define SLOTS 5         // frames in this memory at the same time: one that fills, the others wait for their moment
#define MAX_DATA 4096   // packets of a frame
#define MAX_PARITY 128  // repair packets of a block that are kept
#define MAX_PAYLOAD 1440

typedef struct {
  u8 rtp, type;
  u16 sequence;
  u32 timestamp, source, extension;
  u32 packet, frame;
  u8 flags, reserved, multiFlags, multi;
  u32 fec;
} Head;
_Static_assert(sizeof(Head) == HEAD, "header of a video packet");

typedef struct {
  u16 data, parity, have, haveParity;
  int high;  // highest packet number seen, -1 = none
  u8 done;
} Block;

typedef struct {
  u8 *mem, *spare;  // the data of the frame, and the repair packets
  u32 frame, stamp, packets;
  u32 early;     // packets that lay there already when the thread looked
  u16 perBlock;  // data packets of every block but the last
  u8 last;       // number of the last block
  u8 state;
  Block block[4];
  u32 got[(MAX_DATA + 4 * 1024) / 32];
  double since, complete, due, pts, until;  // since: from then on the thread watches the others come in; until: so long a full player is asked again
  u8 *out;
  u32 length;
  u8 key, kind;
} Slot;
enum { FREE, FILLING, WAITING };

// Settings, written by the script before start()
typedef struct {
  u32 ip;
  int port, payload, codec, fps, canSkip, pace, pingLength, hdr;  // pace: 1 = as even as possible, 0 = quick (pace.h)
  u8 ping[20];
  // HDR data of the PC (as in the HDR message of Sunshine): primaries R G B and white point x y (1/50000),
  // peak (cd/m2), darkest (1/10000 cd/m2), brightest pixel and frame average of the content (cd/m2)
  u16 light[12];
  double zero;  // the moment that counts as 0 in the time stamps for the player, the same for picture and sound
} Settings;
EXPORT Settings settings;

// Commands from other threads: 1 = stop, 2 = the player starts anew and needs a keyframe
EXPORT u32 command;

// Figures, only ever added to (except where noted). The page reads them once per second.
typedef struct {
  u32 frames, keys, skips;               // frames handed over, keyframes among them, frames after "skip the lost ones"
  u32 lost, left, refused;               // lost on the way, left out because they build on a lost one, refused by the player
  u32 packets, missing, repaired;        // packets received, jumped over in the row of their numbers (some come later, see overtaken), data packets calculated
  u32 kilobytes, arriveUs, arriveBytes;  // for the rates: all data; time and data while the thread watched frames come in
  u32 hostTenths, hostFrames, hostMax;   // time in the PC per frame (0.1 ms); hostMax is reset by the page
  u32 holdUs, appendUs, repairUs;        // sums: waiting for the moment, player call, repair
  u32 appendMaxUs, repairMaxUs;          // reset by the page
  u32 late;                              // frames that came after their moment
  u32 calls, sleeps, polls;              // work of this thread
  u32 guardMoves, waitUs, spreadUs, lastFrame, asked;
  u32 strange;                           // packets of the sound: the PC mixed up the two
  u32 skipped, again, overtaken;         // frames that the PC never sent, that it sent again unchanged; packets out of their order
  u32 beats, beatTicks;                  // steps from one picture of the PC to the next, and their length (1/90 ms)
  u32 answerUs;                          // so long the PC took to send a new picture after the last request
  u32 workUs;                            // sum: all work of this thread, without its waiting
  u32 sleptMaxUs;                        // so much later than planned this thread woke up; reset by the page
  u32 where;                             // 0 = the hand-over follows the PC alone, 1 to 3 = it keeps to the beat of the TV (pace.h). 4 more: our clock counts it
  u32 gaveAt, gaveBytes;                 // the last frame handed over: when, in 1/100 ms since settings.zero, and its size
  u32 crowdedUs;                         // sum: by how much a frame went out less than a whole step after the one before
  u32 place;                             // of the hand-over between two refreshes of the TV, in eighths. 8 = nobody knows
  u32 hops;                              // times that the PC had no new picture when its screen changed
  u32 gaps[4];                           // holes in the row of packets: of up to 11, 21, 37 and more. So many fill 5, 10 and 20 % of repair data at 150 Mbit/s
  u32 rows[2];                           // times that 16 packets were taken one after the other, and how many of them took longer than SLOW_ROW
  int drift;                             // now: how much faster than that of the PC the clock of the TV runs, in ten millionths. 0 = not known yet
} Figures;
EXPORT Figures figures;
EXPORT int room;  // bytes that the TV keeps for us while this thread is busy, as it says. 0 = it says nothing
// Written by the page once per second: frames that the TV left out so far, plus 1 (0 = unknown), and when it changed its picture last,
// in 1/100 ms since settings.zero
EXPORT u32 leftOutByTv, tvTick;
EXPORT u32 tvRate;  // the page, before the start or as soon as it knows: how often the TV changes its picture in a million seconds. 0 = unknown

static Slot slots[SLOTS];
static Slot* filling;
static Slot* waiting[SLOTS];
static int waitingCount;
static u8 scratch[HEAD + MAX_PAYLOAD + 64] __attribute__((aligned(16)));
static u8 pool[SLOTS][ROOM + MAX_DATA * MAX_PAYLOAD + 64] __attribute__((aligned(64)));
static u8 spares[SLOTS][4 * MAX_PARITY * MAX_PAYLOAD + ROOM] __attribute__((aligned(64)));

static u32 payload, newest;  // bytes of a packet, highest frame number seen
static int need;             // 0 = every frame can be shown, 1 = wait for a frame that skips the lost ones, 2 = for a keyframe
static int broken;           // the same for the frames that wait already: the player refused one that they build on
static u32 lostFrom;         // first lost frame since the last good one
static u32 rushed;           // the frame that came in while a picture was handed over in the middle of a row of packets
static int harm, waits;      // what that has cost lately, and whether the pictures wait for the end of the row until it is paid off: see drain()
static double usual;         // so many pictures the TV leaves out in a second while none of them waits
static double askedAt, nextPing, gap, lastSecond, lastPts, tickAt, gaveLast;
static Pace told;            // only its beat is used: what the reports of the page alone make of it
static double toldAt;        // when they made sense last
static int own;              // they don't, so our clock counts the beat of the TV
static double needAt, answerMs;  // since when a new picture is needed; how long the PC takes to send one after a request
static u32 requests, answerFrom;  // requests since the last good frame; the first frame that can be the answer to the last one
static double quiet;  // until then only repair packets come that nobody needs any more
static double pingSince;
static u32 pingNumber, lastStamp, stampHigh, beatStamp, beatFrame, lastTick;
static u32 uncounted; // bytes that don't fill a kilobyte yet
static u16 lastNumber;  // the highest packet number so far
static int hole;        // a packet number is missing since the last complete frame
static int fd = -1;
// The player said that its track is closed. 1 = so nothing is asked for, until it reports back with command 2; 2 = perhaps nobody told
// that it is open again: the next keyframe finds out
static int started, closed;
static double closedAt;
static Pace pace;
static u8 kept[HEAD] __attribute__((aligned(16)));

static inline void copy32(u8* d, const u8* s) { __builtin_memcpy(d, s, 32); }
static inline u32 swap32(u32 v) { return __builtin_bswap32(v); }
static inline u16 swap16(u16 v) { return __builtin_bswap16(v); }

static void rest(double ms) {
  if (ms <= 0) return;
  figures.sleeps++;
#ifdef NATIVE
  extern void native_rest(double);
  native_rest(ms);
#else
  __builtin_wasm_memory_atomic_wait32((int*)&command, 0, (long long)(ms * 1e6));
#endif
}

static inline u32 commands(void) { return __atomic_load_n(&command, __ATOMIC_ACQUIRE); }

// ---- losses ----

// So long a request may take before it counts as lost. Every request for a keyframe costs a softer picture, so a second one
// goes out only then
static double patience(void) { return pace_limit(1.25 * answerMs, 50, 250); }

static void ask(double t, int key) {
  if (closed == 1) return;
  askedAt = t;
  answerFrom = newest + 2;  // the PC looks for requests only after the next frame
  requests++;
  figures.asked++;
  if (key) event(EV_KEY, 0, 0);
  else event(EV_LOST, (int)lostFrom, (int)newest);
}

static void want(int what, double t) {
  if (!need) needAt = t, askedAt = -1e9, requests = 0;
  if (need < what) need = what;
}

// The frames from..to can't be shown: ask for one that doesn't build on them. key: was the last one a keyframe (-1 = unknown)?
static void without(u32 from, u32 to, double t, int key) {
  if (!need) lostFrom = from;
  want(settings.canSkip ? 1 : 2, t);
  if (newest < to) newest = to;
  // The answer itself got lost: ask again at once. The first request brings a keyframe besides the next frame, and a router may
  // have no room for both. The other kind of request makes the next frame a keyframe, because the encoder has only one reference
  const int again = need == 2 && requests && (key >= 0 ? key : (int)(to - answerFrom) >= 0);
  if (again) needAt = -1e9;  // how long the next answer takes then says nothing about the PC
  if (need == 1 || again || t - askedAt > patience()) ask(t, need == 2 && (!again || settings.canSkip));
}

// If no packet number is missing, the network is innocent: the PC was too slow and left the frames out
static void lost(u32 from, u32 to, double t, int key) {
  if (hole) figures.lost += to - from + 1;
  else figures.skipped += to - from + 1;
  if (hole && rushed) rushed = 0, harm += 256, waits |= harm >= 1024;
  without(from, to, t, key);
}

static void release(Slot* s) {
  s->state = FREE;
  if (filling == s) filling = 0;
}

// ---- one frame ----

static inline u8* place(const Slot* s, int block, int index) { return s->mem + (u32)(block * s->perBlock + index) * payload; }
static inline u8* spare(const Slot* s, int block, int index) { return s->spare + (u32)(block * MAX_PARITY + index) * payload; }
static inline u32 bit(int block, int index, int data) { return index < data ? (u32)index + (u32)block * 1024 : MAX_DATA + (u32)block * 1024 + (u32)(index - data); }
static inline int has(const Slot* s, u32 b) { return s->got[b >> 5] >> (b & 31) & 1; }
static inline void set(Slot* s, u32 b) { s->got[b >> 5] |= 1u << (b & 31); }
static inline int is_key(const Slot* s) { return has(s, 0) ? s->mem[3] == 2 : -1; }  // of a frame with gaps, -1 = nobody knows

static int repair(Slot* s, int number) {
  static u8 sum[MAX_PARITY][MAX_PAYLOAD + 16] __attribute__((aligned(16)));
  static u8 matrix[MAX_PARITY][2 * MAX_PARITY];
  Block* b = &s->block[number];
  const int d = b->data, p = b->parity;
  int gone[MAX_PARITY], row[MAX_PARITY], n = 0, m = 0;
  for (int i = 0; i < d; i++)
    if (!has(s, bit(number, i, d))) {
      if (n == MAX_PARITY) return 0;
      gone[n++] = i;
    }
  for (int r = 0; r < p && r < MAX_PARITY && m < n; r++)
    if (has(s, bit(number, d + r, d))) row[m++] = r;
  if (m < n) return 0;
  // Repair packet r is the sum over all data packets c of 1/((p + c) ^ r) * data[c]. Take the packets that are there out
  // of it, and what stays is a sum over the missing ones only.
  for (int k = 0; k < n; k++) __builtin_memcpy(sum[k], spare(s, number, row[k]), payload);
  for (int c = 0; c < d; c++) {
    if (!has(s, bit(number, c, d))) continue;
    const u8* from = place(s, number, c);
    for (int k = 0; k < n; k++) gf_addmul(sum[k], from, gf_inv((u8)((p + c) ^ row[k])), payload);
  }
  for (int i = 0; i < n; i++)
    for (int j = 0; j < n; j++) {
      matrix[i][j] = gf_inv((u8)((p + gone[j]) ^ row[i]));
      matrix[i][n + j] = i == j;
    }
  if (!gf_invert(&matrix[0][0], n, 2 * MAX_PARITY)) return 0;
  for (int i = 0; i < n; i++) {
    u8* to = place(s, number, gone[i]);
    __builtin_memset(to, 0, payload);
    for (int k = 0; k < n; k++) gf_addmul(to, sum[k], matrix[i][n + k], payload);
    set(s, bit(number, gone[i], d));
  }
  figures.repaired += (u32)n;
  return 1;
}

// ---- HDR data for the TV ----
// The PC only names the colour space in its picture. The brightness it renders for comes in a message, and the TV reads it
// from the keyframe: two SEI messages in HEVC, two metadata units in AV1.

static u8* big(u8* o, u32 v, int bytes) {
  while (bytes--) *o++ = (u8)(v >> (8 * bytes));
  return o;
}

static u8* sei(u8* o, u8 type, const u8* data, int n) {
  *o++ = 0, *o++ = 0, *o++ = 0, *o++ = 1, *o++ = 39 << 1, *o++ = 1;
  int zeros = 0;
  const int total = n + 3;
  for (int i = 0; i < total; i++) {
    const u8 v = i == 0 ? type : i == 1 ? (u8)n : i == total - 1 ? 0x80 : data[i - 2];
    if (zeros == 2 && v <= 3) *o++ = 3, zeros = 0;
    *o++ = v;
    zeros = v ? 0 : zeros + 1;
  }
  return o;
}

static int light_hevc(u8* o) {
  const u16* l = settings.light;
  u8 d[24], *w = d, *start = o;
  static const u8 order[4] = {1, 2, 0, 3};  // green, blue, red, white point
  for (int i = 0; i < 4; i++) w = big(big(w, l[2 * order[i]], 2), l[2 * order[i] + 1], 2);
  big(big(w, l[8] * 10000u, 4), l[9], 4);
  o = sei(o, 137, d, 24);
  if (l[10] | l[11]) {
    big(big(d, l[10], 2), l[11], 2);
    o = sei(o, 144, d, 4);
  }
  return (int)(o - start);
}

static u32 share(u16 v) {
  const u32 x = (v * 65536u + 25000u) / 50000u;
  return x > 65535 ? 65535 : x;
}

static int light_av1(u8* o) {
  const u16* l = settings.light;
  u8* start = o;
  *o++ = 0x2a, *o++ = 26, *o++ = 2;
  for (int i = 0; i < 8; i++) o = big(o, share(l[i]), 2);
  o = big(big(o, l[8] * 256u, 4), (l[9] * 16384u + 5000u) / 10000u, 4);
  *o++ = 0x80;
  if (l[10] | l[11]) {
    *o++ = 0x2a, *o++ = 6, *o++ = 1;
    o = big(big(o, l[10], 2), l[11], 2);
    *o++ = 0x80;
  }
  return (int)(o - start);
}

static int leb(const u8* d, u32 n, u32* at, u32* value) {
  u64 v = 0;
  for (int i = 0; i < 8 && *at < n; i++) {
    const u8 b = d[(*at)++];
    v |= (u64)(b & 127) << (7 * i);
    if (!(b & 128)) return *value = (u32)v, v <= 0xffffffffu;
  }
  return 0;
}

// Where the HDR data belongs in a keyframe, or 0 if it can't or needn't go in
static u32 light_place(const u8* d, u32 n) {
  if (settings.codec == HEVC) {
    for (u32 i = 0; i + 4 < n && i < 4096; i++) {
      if (d[i] || d[i + 1] || d[i + 2] != 1) continue;
      if ((d[i + 3] >> 1 & 63) < 32) return i && !d[i - 1] ? i - 1 : i;  // the first piece of the picture itself
      i += 2;
    }
    return 0;
  }
  u32 at = 0, found = 0;
  while (at < n) {
    const u8 h = d[at++];
    u32 size, type;
    if ((h & 0x80) || !(h & 2)) return 0;
    if (h & 4) at++;
    if (!leb(d, n, &at, &size) || size > n - at) return 0;
    if ((h >> 3 & 15) == 1 && !found) found = at + size;
    if ((h >> 3 & 15) == 5) {
      u32 q = at;
      if (leb(d, n, &q, &type) && (type == 1 || type == 2)) return 0;  // the PC already wrote it
    }
    at += size;
  }
  return found;
}

static void add_light(Slot* s) {
  if (!settings.hdr || settings.codec == H264 || !settings.light[0] || !settings.light[8]) return;
  const u32 at = light_place(s->out, s->length);
  if (!at || at > ROOM / 2) return;
  u8 data[160];
  const int n = settings.codec == HEVC ? light_hevc(data) : light_av1(data);
  // The few bytes in front of it move forward into the free space, not the whole frame back
  __builtin_memmove(s->out - n, s->out, at);
  s->out -= n;
  __builtin_memcpy(s->out + at, data, (u32)n);
  s->length += (u32)n;
}

// ---- a complete frame ----

// Can a frame of this kind (1 = builds on the one before, 2 = keyframe, 5 = skips the lost ones) go on after a gap?
static inline int mends(u32 kind, int gap) { return !gap || kind == 2 || (kind == 5 && gap == 1); }

static void complete(Slot* s, double t) {
  const u8* h = s->mem;  // 8 bytes: 1, time in the PC (0.1 ms), kind, length of the data in the last packet
  const u32 host = (u32)(h[1] | h[2] << 8), end = (u32)(h[4] | h[5] << 8), kind = h[3];
  const u32 packets = (u32)s->last * s->perBlock + s->block[s->last].data;
  const u32 used = (packets - 1) * payload + (end && end <= payload ? end : payload);
  filling = 0;
  if (h[0] != 1 || used <= 8) {
    release(s);
    lost(s->frame, s->frame, t, -1);
    return;
  }
  hole = 0;
  if (rushed && s->frame > rushed) rushed = 0, harm -= harm > 0;
  s->length = used - 8;
  s->out = s->mem + 8;
  const Block* final = &s->block[s->last];
  quiet = t + (final->data + final->parity - 1 - final->high) * gap;
  s->kind = (u8)kind;
  s->key = kind == 2;
  figures.lastFrame = s->frame;
  if (s->since && t > s->since) {
    const double time = t - s->since;
    const u32 seen = s->packets - s->early;
    figures.arriveUs += (u32)(time * 1000);
    figures.arriveBytes += seen * (payload + HEAD + 28);
    gap += 0.1 * (pace_limit(time / seen, 0.004, 0.15) - gap);
  }
  if (host) {
    figures.hostTenths += host;
    figures.hostFrames++;
    if (host > figures.hostMax) figures.hostMax = host;
  }
  if (!mends(kind, need)) {
    figures.left++;
    release(s);
    return;
  }
  if (need && t - needAt < 1000) answerMs = t - needAt, figures.answerUs = (u32)(answerMs * 1000);
  need = 0;
  if (kind == 5) figures.skips++;
  if (s->key) figures.keys++, add_light(s);

  // The time stamps of the PC count 90,000 per second and start anew after 13 hours
  if (!started) lastStamp = s->stamp;
  if (s->stamp < lastStamp && lastStamp - s->stamp > 0x80000000u) stampHigh++;
  lastStamp = s->stamp;
  const double host_ms = ((double)stampHigh * 4294967296.0 + s->stamp) / 90;
  // While nothing moves, the PC sends the same picture again, without a time in the PC and with an old time stamp. It says
  // nothing about the pace.
  const int again = !host && figures.hostFrames;
  figures.again += (u32)again;
  const int next = s->frame == beatFrame + 1;  // nothing got lost since the last picture
  if (!again) {
    // The usual steps together tell exactly how fast the screen of the PC runs
    const double step = (s->stamp - beatStamp) / 90.0;
    if (figures.frames && step > 0.7 * pace.frame && step < 1.3 * pace.frame) figures.beats++, figures.beatTicks += s->stamp - beatStamp;
    if (figures.frames && next && step > 1.5 * pace.frame) figures.hops++;
    beatStamp = s->stamp;
  }
  if (!again || next) beatFrame = s->frame;
  s->due = again ? t : pace_frame(&pace, host_ms, t);
  if (!started) {
    started = 1;
    event(EV_FIRST, (int)s->frame, 0);
  }
  if (!again && t > pace.due + 0.5 * pace.frame) figures.late++;
  if (waitingCount && waiting[waitingCount - 1]->due > s->due) s->due = waiting[waitingCount - 1]->due;
  s->pts = s->due - settings.zero;
  if (s->pts < lastPts + 1) s->pts = lastPts + 1;
  lastPts = s->pts;
  s->complete = t;
  s->until = s->due + (pace.frame > 16 ? pace.frame : 16);
  s->state = WAITING;
  waiting[waitingCount++] = s;
  figures.waitUs = (u32)(pace_limit(pace.due - pace.place[pace.own] - pace.usual, 0, 1000) * 1000);
  figures.spreadUs = (u32)(pace.uneven * 1000);
}

static void give(double t) {
  Slot* s = waiting[0];
  int answer = -1;
  u32 us = 0;
  if (mends(s->kind, broken)) {
    broken = 0;
    answer = append(s->out, (int)s->length, s->key, s->pts, pace.frame);
    // One in vain stops this thread as well, and meanwhile nobody takes the packets
    us = (u32)((now_ms() - t) * 1000);
    if (us > figures.appendMaxUs) figures.appendMaxUs = us;
    if (answer == FULL && t < s->until) {
      s->due = t + 1;
      return;
    }
  }
  for (int i = 1; i < waitingCount; i++) waiting[i - 1] = waiting[i];
  waitingCount--;
  figures.holdUs += (u32)((t > s->complete ? t - s->complete : 0) * 1000);
  if (answer < 0) {
    figures.left++;
  } else if (answer == GAVE) {
    closed = 0;
    // For the log. Small differences are the work of the hand-over itself, and no TV leaves a picture out because of them
    const double close = pace_limit(pace.frame - (t - gaveLast), 0, pace.frame);
    if (close > 0.15 * pace.frame) figures.crowdedUs += (u32)(close * 1000);
    gaveLast = t;
    figures.gaveAt = (u32)(u64)((t - settings.zero) * 100);  // begins anew after twelve hours
    figures.gaveBytes = s->length;
    if (!figures.frames++) event(EV_SHOWN, 0, 0);
    uncounted += s->length;
    figures.kilobytes += uncounted >> 10;
    uncounted &= 1023;
    figures.appendUs += us;
  } else {
    // Only a keyframe surely doesn't build on it: one that skips lost frames may still be the answer to an older question
    // A track that is still closed is no new refusal: the page would take the format for wrong
    if (answer == CLOSED && closed) figures.left++;
    else figures.refused++;
    broken = 2;
    want(2, t);
    closed = answer == CLOSED;
    closedAt = t;
    if (!closed && t - askedAt > patience()) ask(t, 1);
  }
  release(s);
}

// Hands over every picture that is due, and returns the time after that. If a full player refuses one, it gets its next chance after the packets
static double give_due(double t) {
  for (int n = waitingCount + 1; waitingCount && waitingCount < n && waiting[0]->due <= t + 0.05; t = now_ms()) n = waitingCount, give(t);
  return t;
}

// ---- one packet ----

static Slot* begin(u32 frame, double t) {
  if (filling || (newest && frame > newest + 1)) {
    // The next frame begins, and the one before still has gaps or never came: it won't be complete any more
    const u32 from = filling ? filling->frame : newest + 1;
    const int key = filling && filling->frame == frame - 1 ? is_key(filling) : -1;
    if (filling) release(filling);
    lost(from, frame - 1, t, key);
  }
  if (!newest) {
    askedAt = t;
    if (frame > 1) lostFrom = 1, ask(t, 1);
  }
  newest = frame;
  Slot* s = 0;
  for (int i = 0; i < SLOTS && !s; i++)
    if (slots[i].state == FREE) s = &slots[i];
  if (!s) {
    // Everything is full of frames that wait for their moment: the oldest goes out now
    waiting[0]->until = 0;
    give(t);
    return begin(frame, t);
  }
  s->frame = frame;
  s->state = FILLING;
  s->packets = 0;
  s->perBlock = 0;
  s->since = 0;
  for (int i = 0; i < 4; i++) s->block[i] = (Block){.high = -1};
  __builtin_memset(s->got, 0, sizeof s->got);
  filling = s;
  return s;
}

// A packet of n bytes lies at `at`, where kept[] holds what was there before
static void take(u8* at, int n, double t) {
  Head h;
  __builtin_memcpy(&h, at, HEAD);
  copy32(at, kept);
  const u8* data = at + HEAD;
  if (n <= HEAD || !(h.rtp & 0x10)) {
    if ((h.type & 127) == 97) figures.strange++;
    return;
  }
  // The page knows the length of the packets. Another one only counts as long as the player hasn't got a picture yet
  if (!payload || (!started && !filling && !waitingCount && (u32)(n - HEAD) != payload && n - HEAD <= MAX_PAYLOAD)) payload = (u32)(n - HEAD);
  if ((u32)(n - HEAD) != payload) return;
  figures.packets++;
  // The numbers of the packets only have 16 bits, so with a new frame they count anew
  const u16 packetNumber = swap16(h.sequence);
  const int step = (short)(packetNumber - lastNumber), forward = (int)(h.frame - newest) > 0;
  if (step > 1 || (step != 1 && forward)) {
    hole = 1;
    if (step > 1 && newest) figures.gaps[(step > 12) + (step > 22) + (step > 38)]++;
    if (newest) figures.missing += (u16)(packetNumber - lastNumber - 1);
  } else if (step != 1) figures.overtaken++;
  if (step > 0 || forward) lastNumber = packetNumber;
  const int index = h.fec >> 12 & 1023, count = (int)(h.fec >> 22), percent = h.fec >> 4 & 255, number = h.multi >> 4 & 3, last = h.multi >> 6;
  const int parity = (count * percent + 99) / 100;
  if (!count || index >= count + parity || number > last) return;
  // Frame numbers only grow; anything at or below the newest one that isn't filling any more is finished or lost
  Slot* s = filling;
  if (!s || s->frame != h.frame) {
    if (newest && (int)(h.frame - newest) <= 0) return;
    s = begin(h.frame, t);
    s->stamp = swap32(h.timestamp);
    s->last = (u8)last;
  }
  Block* b = &s->block[number];
  if (b->done || last != s->last) return;
  if (!b->data) {
    // Every block but the last has the same size, and the place of a block follows from it
    if (!s->perBlock && (number < last || !last)) s->perBlock = (u16)count;
    if (!s->perBlock || count > s->perBlock || (number < last && count != s->perBlock) || (u32)(last * s->perBlock + count) > MAX_DATA) {
      release(s);
      lost(h.frame, h.frame, t, -1);
      return;
    }
    b->data = (u16)count;
    b->parity = (u16)parity;
  }
  if (count != b->data) return;
  s->packets++;
  if (index < count) {
    u8* to = place(s, number, index);
    if (to != data) __builtin_memmove(to, data, payload);
  } else {
    if (index - count >= MAX_PARITY) return;
    u8* to = spare(s, number, index - count);
    if (to != data) __builtin_memmove(to, data, payload);
  }
  const u32 which = bit(number, index, count);
  if (has(s, which)) return;
  set(s, which);
  if (index < count) b->have++;
  else b->haveParity++;
  if (index > b->high) b->high = index;

  if (b->have + b->haveParity >= b->data) {
    if (b->have < b->data) {
      const double from = now_ms();
      if (!repair(s, number)) return;
      const u32 us = (u32)((now_ms() - from) * 1000);
      figures.repairUs += us;
      if (us > figures.repairMaxUs) figures.repairMaxUs = us;
      b->have = b->data;
    }
    b->done = 1;
    int ready = 1;
    for (int i = 0; i <= s->last; i++) ready &= s->block[i].done;
    if (ready) complete(s, t);
  } else if (b->high + 1 - b->have - b->haveParity > b->parity) {
    // More gaps than repair packets: this frame is lost, so ask for a new one now and not only when the next one begins
    const int key = is_key(s);
    release(s);
    lost(h.frame, h.frame, t, key);
  }
}

// The place of the packet that should come next, with its header over the end of the packet before
static u8* next_place(void) {
  Slot* s = filling;
  if (s) {
    for (int i = 0; i <= s->last; i++) {
      Block* b = &s->block[i];
      if (b->done) continue;
      const int index = b->high + 1;
      if (!b->data) return i && s->perBlock ? place(s, i, 0) - HEAD : scratch;
      if (index < b->data) return place(s, i, index) - HEAD;
      return index - b->data < MAX_PARITY ? spare(s, i, index - b->data) - HEAD : scratch;
    }
  }
  // A new frame begins: it will take the first free slot
  for (int i = 0; i < SLOTS; i++)
    if (slots[i].state == FREE) return slots[i].mem - HEAD;
  return scratch;
}

// During a hand-over nobody takes the packets. If the buffer of the TV runs over then, one picture in time costs several that get lost. So this
// thread keeps an account of the frame that came in meanwhile: each one that got lost counts 256, every other one and every second take one off,
// and after about five in a short time the pictures wait again until no packet is left. But on a TV that shows only the newest picture, waiting
// costs some as well: each one that it leaves out beyond the usual takes 128 off, and at 0 they no longer wait. So either way goes on until it
// has cost about as much as the other one
#define SLOW_ROW 0.9  // ms for 16 packets: a TV that needs longer takes 17,800 in a second at most, and 150 Mbit/s bring 14,000
static int drain(int most) {
  int n = 0;
  double t = now_ms();
  const double begun = t;
  while (n < most) {
    u8* at = next_place();
    copy32(kept, at);
    figures.calls++;
    const int r = net_take(fd, at, HEAD + MAX_PAYLOAD);
    if (r < 0) {
      copy32(at, kept);
      if (filling && !filling->since) filling->since = now_ms(), filling->early = filling->packets;
      return n;
    }
    take(at, r, t);
    if (++n & 15) continue;
    const double before = t;
    t = now_ms();
    figures.rows[0]++, figures.rows[1] += t - before > SLOW_ROW;
    // Usually the pictures wait until no packet is left, but not for long. First comes what piled up while this thread stood still, and a fast TV
    // is through with a whole picture before that
    if (t - begun >= 4 && !waits && waitingCount && waiting[0]->due + 2 <= t) {
      if (!rushed) rushed = newest;
      t = give_due(t);
    }
  }
  return n;
}

// ---- the thread ----

// Opens the way to the PC. Returns 0, or a negative number if there is no socket.
EXPORT int start(void) {
  gf_init();
  if (fd < 0) fd = net_udp(4 << 20);
  if (fd < 0) return fd;
  net_get(fd, 1, 8, &room, 4);
  figures = (Figures){0};
  for (int i = 0; i < SLOTS; i++) {
    slots[i].mem = pool[i] + ROOM;
    slots[i].spare = spares[i] + ROOM;
    slots[i].state = FREE;
  }
  filling = 0;
  waitingCount = started = closed = rushed = harm = waits = usual = 0;
  payload = (u32)settings.payload;
  if (payload > MAX_PAYLOAD) payload = 0;
  newest = 0;
  need = 2;
  broken = 0;
  lostFrom = 0;
  answerMs = 80;
  requests = 0;
  askedAt = needAt = -1e9;
  lastPts = -1;
  nextPing = lastSecond = quiet = pingSince = tickAt = toldAt = own = 0;
  gap = 0.03;
  stampHigh = lastTick = uncounted = 0;
  hole = 1;  // the first frame counts from the very beginning: what came before our first packet got lost
  pace_init(&pace, 1000.0 / settings.fps);
  if (!settings.pace) pace.worth = PACE_QUICK;
  pace_init(&told, 1000.0 / settings.fps);
  return 0;
}

static void every_second(double t) {
  lastSecond = t;
  // Somebody may change this wish in the middle of the game. What is known about the way stays, only the price of a jerk is another one
  const double worth = __atomic_load_n(&settings.pace, __ATOMIC_RELAXED) ? PACE_WORTH : PACE_QUICK;
  if (worth != pace.worth) pace.worth = worth, pace.waitSince = -1e9;
  // The account of drain(). A TV that leaves out nearly all of them, or begins to count anew, says nothing about it
  const u32 leftOut = leftOutByTv ? leftOutByTv - 1 : 0, fresh = leftOut - pace.drops;
  const double more = (fresh * pace.frame < 667 ? fresh : 0) - usual;
  if (waits) harm -= 1 + (int)__builtin_floor(128 * more + 0.5), harm = harm < 1280 ? harm : 1280;
  else harm--, usual += more / 60;
  if (harm <= 0) harm = waits = 0;
  const u32 tick = __atomic_load_n(&tvTick, __ATOMIC_RELAXED);
  if (tick != lastTick) {
    tickAt += (tick - lastTick) / 100.0;  // it begins anew after twelve hours
    lastTick = tick;
    pace_tick(&told, settings.zero + tickAt);
    if (!own) pace_tick(&pace, settings.zero + tickAt);
  }
  // For twelve seconds the TV hasn't said when it changes its picture, or it talks nonsense: then our clock counts the beat, until the
  // reports make sense again. Only the distance has to be right, the place in it is found by trying. If the TV falls silent later on, the
  // beat that it has told goes on: with a second clock in turns the place would have to be found anew each time. Of 120 refreshes every
  // second one counts for 60 pictures. A rate that doesn't fit the stream counts for nothing: looked at once per second, 50 are like 60
  const u32 rate = __atomic_load_n(&tvRate, __ATOMIC_RELAXED);
  const double beat = rate ? __builtin_floor(pace.frame * rate / 1e9 + 0.5) * 1e9 / rate : 0;
  if (!toldAt || pace_beats(&told) && told.vague < told.beat / 6) toldAt = t, own = 0;
  else if (__builtin_fabs(beat / pace.frame - 1) < 0.005 && t - toldAt > 12000) own = 1;
  if (own) pace_tick(&pace, settings.zero + __builtin_floor((t - settings.zero) / beat) * beat);
  if (leftOutByTv && pace_dropped(&pace, leftOut, t)) figures.guardMoves++;
  figures.where = (u32)(pace.where + 4 * own);
  figures.drift = (int)(pace.faster * 1e7);
  figures.place = 8;
  if (pace_beats(&pace)) {
    const double beats = (pace.due - pace.tick) / pace.beat;
    figures.place = (u32)((beats - __builtin_floor(beats)) * 8) & 7;
  }
}

// Runs until it is told to stop, and then returns 0. steps: about how often it may wait before it returns 1 in between, 0 = never does.
static double wakeBy;  // when this thread wants to go on; also across a turn of the script, which counts as lateness as well
EXPORT int run(int steps) {
  int left = steps;
  for (;;) {
    const u32 c = commands();
    if (c & 1) {
      net_close(fd);
      fd = -1;
      wakeBy = 0;
      return 0;
    }
    if (c & 2) {
      // The player starts anew: only a keyframe can be the first picture
      __atomic_fetch_and(&command, ~2u, __ATOMIC_ACQ_REL);
      if (!need) needAt = now_ms(), requests = 0;
      need = broken = 2;
      lostFrom = newest + 1;
      if (closed || newest) closed = 0, ask(now_ms(), 1);
    }
    double t = now_ms();
    const double woke = t;
    if (wakeBy && t > wakeBy + figures.sleptMaxUs / 1000.0) figures.sleptMaxUs = (u32)((t - wakeBy) * 1000);
    wakeBy = 0;
    if (t >= nextPing) {
      // Tells the PC where to send the picture, and keeps the way open through the router
      settings.ping[16] = (u8)(++pingNumber >> 24), settings.ping[17] = (u8)(pingNumber >> 16);
      settings.ping[18] = (u8)(pingNumber >> 8), settings.ping[19] = (u8)pingNumber;
      net_put(fd, settings.ip, settings.port, settings.ping, settings.pingLength);
      // The first packet shows that the PC knows our place. Then silence, so that it can't take us for the sound (see audio.c).
      // If nothing comes, the two take turns
      if (!pingSince) pingSince = t;
      nextPing = newest ? t + 15000 : t - pingSince < 2500 ? t + 50 : settings.zero + __builtin_floor((t - settings.zero) / 200 + 1) * 200;
    }
    if (t - lastSecond >= 1000) every_second(t);
    if (closed == 1 && t - closedAt > 1000) closed = 2, ask(t, 1);

    const int n = drain(512);
    const double asked = now_ms();
    t = give_due(asked);
    figures.workUs += (u32)((t - woke) * 1000);
    // Neither a picture that skips the lost ones nor a keyframe came in time
    if (need && newest && t - askedAt > patience()) need = 2, ask(t, 1);
    // What came in during a long hand-over goes first. If this thread slept now, the buffer of the TV could run over
    if (n == 512 || t - asked > 0.5) continue;
    // Now and then the script gets a turn (see breathe() in tv.js). It can take a few milliseconds: best while no frame arrives or only its
    // end is missing, and never when a picture soon has to go out
    const int turn = steps && --left < 0 && !(waitingCount && waiting[0]->due - t < 5);
    if (turn && (!filling || left < -2 * steps)) return wakeBy = t, 1;

    double time = 20;
    if (nextPing - t < time) time = nextPing - t;
    if (waitingCount && waiting[0]->due - t < time) time = waiting[0]->due - t;
    if (time <= 0) continue;
    wakeBy = t + time;
    if (filling && n) {
      // The rest of the frame is on its way: how long will it take?
      double rest_ms = 0;
      for (int i = 0; i <= filling->last; i++) {
        const Block* b = &filling->block[i];
        if (!b->done) rest_ms += (b->data ? b->data - b->have : filling->perBlock) * gap;
      }
      if (rest_ms > 0.15) {
        if (turn && rest_ms < 128 * gap) return wakeBy = t, 1;  // the buffer of the TV has room for so many packets
        rest(pace_limit(rest_ms - 0.1, 0.1, time < 1 ? time : 1));
        continue;
      }
    }
    if (!filling && t < quiet) {
      rest(quiet - t < time ? quiet - t : time);
      continue;
    }
    if (time < 1) {
      rest(time);
      continue;
    }
    figures.polls++;
    const int what = net_wait(fd, NET_IN, (int)time);
    if (what && !(what & NET_IN)) rest(5);  // an error, for instance because the PC closed its end: don't spin
  }
}
