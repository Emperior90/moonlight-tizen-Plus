// The way of the sound: from the network socket to the player of the TV.
//
//   order    The PC sends a packet every 5 ms. Four of them get two repair packets, so up to two of four may get lost.
//   decode   Opus. A packet that never came is replaced by a sound that fits (Opus does that itself).
//   lead     The player gets every sound a short time before it is due, just long enough for the unevenness of the network.
//            The clocks of PC and TV differ a little, so that time would slowly grow or shrink. When it has moved by more than
//            a millisecond, the sound runs a little faster or slower for a moment (1/640), which nobody hears. The rest of
//            the time it goes to the player exactly as the PC sent it.
//
// The player never runs dry, because without sound it would also hold up the picture: it gets silence until the first packet
// comes, and in an outage the replacement and then silence. After that the sound goes on in time with the picture, and what
// came too late is left out.
//
// The thread wakes about once in 10 ms and handles everything that arrived.
#include <stddef.h>
#include <opus_multistream.h>
#include "gf.h"
#include "net.h"

// What the script around this module does. Answers of append(): 0 = taken, anything else = refused
IMPORT(append) int append(const void* data, int length, int key, double ptsMs, double durationMs);

#define CHANNELS 8
#define FRAME 480      // samples per channel in a packet, at most
#define SHARD 1400     // bytes of a packet, at most
#define BLOCKS 16      // blocks of four packets in this memory: 320 ms
#define TAPS 32        // values of the filter for a changed speed
#define STEPS 640      // the changed speed is 1/640 faster or slower
#define SECONDS 30     // how far back the lead is judged
#define RESERVE 2.0    // ms: the packets should come this long before one would have to be replaced
#define MOST 38.0      // ms: the most sound in the player that is aimed at, plus `hold`: sound far ahead costs frames of the picture
#define TOO_MUCH 25.0  // ms: more lead than this beyond the need is cut out at once
#define FADING 20      // packets in a row that are replaced before there is silence
#define READY 6000     // samples per channel that can wait for the hand-over

// Settings, written by the script before start()
typedef struct {
  u32 ip;
  int port, pingLength;
  int channels, streams, coupled, frame;  // frame: samples per channel in a packet (240 = 5 ms)
  int outputs;                            // channels for the player: the same number, or 2 for 5.1 with the rear hidden in it
  float lead;                             // ms: how long before its moment the first sound goes to the player
  float hold;                             // ms: with less sound than this in the player a missing packet is replaced. It grows
                                          // a little whenever the player ran dry, because this thread woke up too late
  u8 mapping[CHANNELS];
  u8 ping[20];
  double zero;  // the moment that counts as 0 in the time stamps for the player, the same for picture and sound
} Settings;
EXPORT Settings settings;

// Commands from other threads: 1 = stop, 2 = the player starts anew, 4 = the PC may hear of us now. Sunshine for Windows can
// mix up the first packets of picture and sound if they come at the same time, and then sends the one to the place of the other
EXPORT u32 command;

// Figures, only ever added to (except where noted). The page reads them once per second.
typedef struct {
  u32 packets, repaired, replaced, late, left;  // packets received, calculated, replaced, too late, left out to catch up
  u32 silent, dry;                              // packets of silence; times the player had nothing left
  u32 appends, refused;                         // hand-overs to the player, and those it refused
  u32 workUs, appendUs, appendMaxUs;            // work with the packets, and in the player; appendMaxUs is reset by the page
  u32 wakes, bent;                              // times this thread woke up; samples that were a little faster or slower
  int leadUs, spareUs;                          // now: sound in the player after a hand-over; how much earlier than needed the packets come
  u32 strange;                                  // packets of the picture: the PC mixed up the two
  u32 size;                                     // now: bytes of a packet with sound
  u32 sleptMaxUs;                                // so much later than planned this thread woke up; reset by the page
} Figures;
EXPORT Figures figures;

typedef struct {
  u32 number;  // of its first packet
  u8 have;     // bits 0 to 3: the packets, 4 and 5: the repair packets
  u16 size[6];
  u8 shard[6][SHARD];
} Block;
static Block blocks[BLOCKS];

static OpusMSDecoder* decoder;
static u8 decoderMemory[160000] __attribute__((aligned(16)));
static int fd = -1;
static u8 packet[SHARD + 64] __attribute__((aligned(16)));
static u32 next, pingNumber;  // the packet that is due next
static int begun, playing;    // the PC sends; the player takes sound
static int speaking;          // the PC may hear of us
static double packetMs, nextPing, retryAt, judgeAt;
static int missing, lateTimes, grow, cut, cutting;
static u32 newest, lateRun, lateFirst, calmFirst;
static double lateSince, calmSince, settledAt;
static int loud;              // something could be heard in this second

// While no program at the PC plays anything, Windows hands out nothing, and then Sunshine sends a packet of silence every
// 100 ms, numbered on without a gap. That is no loss: from the second of them on there is plain silence here, and the sound
// begins anew with the first packet that comes sooner.
static int alone;        // packets in a row that came like that; from two on the PC is silent
static u32 heard;        // number and moment of the last packet with sound
static double heardAt;
static u32 uncounted;    // replacements that may belong to such a silence

static inline u32 commands(void) { return __atomic_load_n(&command, __ATOMIC_ACQUIRE); }

static void rest(double ms) {
#ifdef NATIVE
  extern void native_rest(double);
  native_rest(ms);
#else
  __builtin_wasm_memory_atomic_wait32((int*)&command, 0, (long long)(ms * 1e6));
#endif
}

// ---- the rear hidden in stereo ----
// For a player that lets only two channels through: the rear ones are turned by 90 degrees and go to both sides in opposite
// phase. A soundbar that spreads stereo over all its speakers looks for just that and finds them again. What comes from the front
// stays in phase. The turn is made of two rows of all-pass filters that stay 90 degrees apart from 20 Hz to 20 kHz.

static float turn(float* s, const float* a, float x) {
  x += 1e-18f;  // numbers that fade away to almost nothing are slow to calculate with
  for (int i = 0; i < 4; i++, s += 4) {
    const float y = a[i] * a[i] * (x + s[3]) - s[1];
    s[1] = s[0], s[0] = x, s[3] = s[2], s[2] = y, x = y;
  }
  return x;
}
static void hide_rear(const float* in, int n, float* out) {  // in: front left and right, centre, subwoofer, rear left and right
  static const float A[4] = {0.6923878f, 0.9360654322959f, 0.9882295226860f, 0.9987488452737f};
  static const float B[4] = {0.4021921162426f, 0.8561710882420f, 0.9722909545651f, 0.9952884791278f};
  static float front[2][16], rear[2][16], last[2];
  for (int i = 0; i < n; i++, in += 6, out += 2) {
    const float middle = 0.70711f * (in[2] + in[3]);
    const float l = turn(front[0], A, in[0] + middle), r = turn(front[1], A, in[1] + middle);
    const float bl = turn(rear[0], B, 0.8718f * in[4] + 0.4899f * in[5]), br = turn(rear[1], B, 0.4899f * in[4] + 0.8718f * in[5]);
    // Half as loud: even a loud scene fits. Only a bang at full scale in all of them at once can lose its highest peaks
    out[0] = 0.5f * (last[0] - bl), out[1] = 0.5f * (last[1] + br);
    last[0] = l, last[1] = r;
  }
}

// ---- a different speed ----
// Every sample that goes out is calculated from 32 samples around its place (windowed sinc). On a whole place that is the
// sample itself, and only there the speed changes, so the change can't be heard.

static float filter[STEPS][TAPS];
static float line[(TAPS + FRAME + 8) * CHANNELS];  // the last samples and the new ones
static int lineCount, at, step;                    // the next sample that goes out has the place at + step/640 in this line
static int bend, owed;                             // 1 = faster, -1 = slower; samples to take out (or put in, negative)

static double sine(double x) {  // for 0..pi
  if (x > 1.5707963267948966) x = 3.141592653589793 - x;
  const double q = x * x;
  double sum = x, term = x;
  for (int i = 2; i < 20; i += 2) sum += term *= -q / (i * (i + 1));
  return sum;
}
static double bessel(double x) {
  double sum = 1, term = 1;
  for (int i = 1; i < 32; i++) sum += term *= x * x / (4.0 * i * i);
  return sum;
}
static void make_filter(void) {
  for (int s = 0; s < STEPS; s++) {
    const double top = sine(3.141592653589793 * s / STEPS) / 3.141592653589793;
    double sum = 0, v[TAPS];
    for (int k = 0; k < TAPS; k++) {
      const double x = k - (TAPS / 2 - 1) - (double)s / STEPS, edge = x / (TAPS / 2);
      v[k] = s ? (k & 1 ? -top : top) / x : k == TAPS / 2 - 1 ? -1 : 0;
      v[k] *= edge * edge < 1 ? bessel(9 * __builtin_sqrt(1 - edge * edge)) : 0;
      sum += v[k];
    }
    for (int k = 0; k < TAPS; k++) filter[s][k] = (float)(v[k] / sum);
  }
}

static void empty_line(void) {
  __builtin_memset(line, 0, sizeof line);
  lineCount = TAPS - 1;
  at = step = owed = 0;
}

static inline __attribute__((always_inline)) void mix(const float* f, const float* s, float* out, const int c) {
  float sum[CHANNELS] = {0};
  for (int k = 0; k < TAPS; k++, s += c)
    for (int i = 0; i < c; i++) sum[i] += f[k] * s[i];
  for (int i = 0; i < c; i++) out[i] = sum[i];
}

// Takes n samples per channel and writes as many as there are now, about n. Returns their number.
static int change_speed(const float* in, int n, float* out) {
  const int c = settings.outputs;
  __builtin_memcpy(line + lineCount * c, in, (size_t)(n * c) * sizeof(float));
  lineCount += n;
  int m = 0;
  while (at + TAPS <= lineCount) {
    if (!step) bend = owed > 0 ? 1 : owed < 0 ? -1 : 0;
    if (!step && !bend) {
      const int all = lineCount - TAPS - at + 1;
      __builtin_memcpy(out + m * c, line + (at + TAPS / 2 - 1) * c, (size_t)(all * c) * sizeof(float));
      at += all;
      m += all;
      break;
    }
    const float *f = filter[step], *s = line + at * c;
    if (c == 2) mix(f, s, out + m * c, 2);
    else mix(f, s, out + m * c, c);
    m++, at++;
    figures.bent++;
    step += bend;
    if (step == STEPS) step = 0, at++, owed -= owed > 0;
    else if (step < 0) step = STEPS - 1, at--;
    else if (!step) owed += owed < 0;
  }
  const int done = at;
  __builtin_memmove(line, line + done * c, (size_t)((lineCount - done) * c) * sizeof(float));
  lineCount -= done;
  at = 0;
  return m;
}

// ---- to the player ----

static short ready[READY * CHANNELS];
static int readyCount;  // samples per channel
static double stamp;    // time stamp of the next hand-over, whole ms
static int seconds;     // since the sound began

// When the sound ends that the player has or gets with the next hand-over
static double ends(void) { return settings.zero + stamp + readyCount / 48.0; }

// The player had nothing left for a moment: this thread woke up too late, or the last hand-over took too long
static void ran_dry(void) {
  figures.dry++;
  if (seconds > 4 && settings.hold < 25) settings.hold += 4;  // right after the start the player itself is slow
}

static void hand_over(double t) {
  const int n = readyCount / 48 * 48, c = settings.outputs;  // whole milliseconds
  if (!n) return;
  const int refused = append(ready, n * c * 2, 1, stamp, n / 48);
  const double done = now_ms();
  const u32 us = (u32)((done - t) * 1000);
  if (us > figures.appendMaxUs) figures.appendMaxUs = us;
  if (refused) {
    // Try again soon, with a new start
    figures.refused++;
    playing = readyCount = begun = 0;
    retryAt = t + 20;
    return;
  }
  if (begun && seconds > 4 && done > settings.zero + stamp) ran_dry();
  figures.appends++;
  figures.appendUs += us;
  stamp += n / 48;
  readyCount -= n;
  __builtin_memmove(ready, ready + n * c, (size_t)(readyCount * c) * sizeof(short));
  figures.leadUs = (int)((ends() - done) * 1000);
}

static void to_player(const float* in, int n) {
  static float two[FRAME * 2], out[(FRAME + 8) * CHANNELS];
  const int c = settings.outputs;
  if (c != settings.channels) hide_rear(in, n, two), in = two;
  const int m = change_speed(in, n, out);
  if (readyCount + m > READY) return;
  short* to = ready + readyCount * c;
  for (int i = 0; i < m * c; i++) {
    float v = out[i] * 32768;
    v = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
    to[i] = (short)__builtin_rintf(v);
  }
  readyCount += m;
}

// Is there room for one more packet?
static int room(void) { return readyCount + 2 * settings.frame <= READY; }

static void silence(double ms) {
  int n = (int)(ms * 48);
  if (n > READY - readyCount) n = READY - readyCount;
  if (n <= 0) return;
  __builtin_memset(ready + readyCount * settings.outputs, 0, (size_t)(n * settings.outputs) * sizeof(short));
  readyCount += n;
}

// ---- packets ----

static void replace(void);

// How late the packets come: their arrival minus their place in the row of packets. The highest value of each second counts,
// and of the last 30 seconds the second highest, so that a single stall doesn't delay the sound for good. An outage that is
// longer than the sound may run ahead doesn't count at all, because waiting for it would be in vain.
static double latest, highs[SECONDS];

static double calmest(void) {
  double calm = 1e18;
  for (int i = 0; i < seconds && i < SECONDS; i++)
    if (highs[i] < calm) calm = highs[i];
  return calm;
}
static double usual_latest(void) {
  const int n = seconds < SECONDS ? seconds : SECONDS;
  const double calm = calmest();
  double first = -1e18, second = -1e18;
  for (int i = 0; i < n; i++) {
    if (highs[i] > calm + MOST - RESERVE) continue;
    if (highs[i] > first) second = first, first = highs[i];
    else if (highs[i] > second) second = highs[i];
  }
  return n > 4 && second > -1e18 ? second : first;
}

// The same scale for the player: the end of its sound minus the place of the next packet
static double due(void) { return ends() - packetMs * next; }

static void next_second(double t) {
  latest = -1e18;
  loud = 0;
  judgeAt = t + 1000;
}

static void count_replaced(void) {
  figures.replaced += uncounted;
  uncounted = 0;
}

// Goes on with this packet: the first one, or after an interruption
static void begin(u32 number, double t) {
  next = newest = number;
  begun = 1;
  seconds = lateRun = lateTimes = grow = cut = cutting = owed = 0;
  lateSince = 0;
  next_second(t);
  while (ends() - t < settings.lead && room()) replace();
}

// A packet is there, from the network or calculated
static void arrived(u32 number, double t) {
  const int ahead = (int)(number - next);
  if (ahead > 4 * BLOCKS - 8) {
    // The thread stood still for a long time: go on with what is new
    begin(number, t);
  } else if (ahead < 0) {
    figures.late++;
    if (!lateRun++) lateTimes++;
  }
  if ((int)(number - next) >= 0) lateRun = 0;
  if ((int)(number - newest) > 0) newest = number;
  const double place = t - packetMs * number;
  if (place > latest) latest = place;
}

// Everything that is there was taken. Is even the newest packet too late? When that goes on and they come as steadily as the PC
// makes them, then the way got longer, or the PC paused its sound and its row of packets with it: the sound goes on with what
// comes now. After a gap they were only held up somewhere, and the rest is about to come
static int steady(double ms, u32 packets, double least) {
  const double off = packetMs * (int)packets - ms;
  return ms >= least && off < 0.3 * ms + 5 && off > -0.3 * ms - 5;
}
static void settle(double t) {
  const double gap = t - settledAt;
  settledAt = t;
  if ((int)(newest - next) >= 0) {
    lateSince = 0;
    return;
  }
  if (!lateSince) lateSince = t, lateFirst = newest;
  if (lateSince == t || gap > 30) calmSince = t, calmFirst = newest;
  if (steady(t - calmSince, newest - calmFirst, 20) || steady(t - lateSince, newest - lateFirst, 300)) begin(newest, t);
}

// A packet with sound came from the network
static void came(u32 number, double t) {
  const int steps = (int)(number - heard);
  const double pause = t - heardAt;
  if (steps > 0 && pause > 60.0 * steps && pause < 150.0 * steps) {
    if (++alone > 1) next = number, uncounted = 0, lateRun = 0, missing = FADING + 1;
  } else {
    // The first one after the silence can have come a moment ago, looking like all the others
    const u32 first = pause < 8 ? heard : number;
    if (alone > 1) begin(first, t);
    else if (alone) arrived(heard, heardAt);  // only held up on its way, and here is the rest
    count_replaced();
    alone = 0;
    arrived(number, t);
  }
  heard = number;
  heardAt = t;
}

// Repair packet j is the sum of the four packets i, each times this number of GF(256). The protocol fixes them.
static const u8 parity[2][4] = {{0x77, 0x40, 0x38, 0x0e}, {0xc7, 0xa7, 0x0d, 0x6c}};

static void repair(Block* b, double t) {
  int gone[4], rows[2], n = 0, m = 0;
  for (int i = 0; i < 4; i++)
    if (!(b->have >> i & 1)) gone[n++] = i;
  for (int j = 0; j < 2; j++)
    if (b->have >> (4 + j) & 1) rows[m++] = j;
  if (!n || m < n) return;
  const u32 size = b->size[4 + rows[0]];
  for (int i = 0; i < 6; i++)
    if (b->have >> i & 1 && b->size[i] != size) return;  // only packets of the same size can be calculated
  u8 matrix[2][4];
  for (int k = 0; k < n; k++) {
    for (int i = 0; i < 4; i++)
      if (b->have >> i & 1) gf_addmul(b->shard[4 + rows[k]], b->shard[i], parity[rows[k]][i], size);
    for (int j = 0; j < n; j++) matrix[k][j] = parity[rows[k]][gone[j]], matrix[k][n + j] = k == j;
  }
  gf_invert(&matrix[0][0], n, 4);
  b->have = 0x3f;
  for (int i = 0; i < n; i++) {
    u8* to = b->shard[gone[i]];
    __builtin_memset(to, 0, size);
    for (int k = 0; k < n; k++) gf_addmul(to, b->shard[4 + rows[k]], matrix[i][n + k], size);
    b->size[gone[i]] = (u16)size;
    if ((int)(b->number + (u32)gone[i] - next) >= 0) figures.repaired++, arrived(b->number + (u32)gone[i], t);
  }
}

static void take(const u8* p, int n, double t) {
  // RTP: 0x80, kind, number (2 bytes), time (4), source (4). A repair packet goes on with its index and the number of its block.
  const int extra = p[1] == 127;
  if (n > 12 && p[0] & 0x10) figures.strange++;
  if (n <= (extra ? 24 : 12) || (p[1] != 97 && !extra) || (extra && (p[12] > 1 || p[15] & 3))) return;
  const u16 number = extra ? (u16)(p[14] << 8 | p[15]) : (u16)(p[2] << 8 | p[3]);
  const u8* data = p + (extra ? 24 : 12);
  n -= extra ? 24 : 12;
  if (n > SHARD) return;
  figures.packets++;
  if (!begun) {
    if (extra || !playing) return;
    begin(0x10000u + number, t);
    alone = 0;
    heard = next - 1;
    heardAt = t;
  }
  const u32 whole = next + (u32)(int)(short)(number - (u16)next);
  if (!extra) figures.size = (u32)n, came(whole, t);
  if ((int)((whole | 3) - next) < 0) return;  // this whole block is over
  Block* b = &blocks[whole >> 2 & (BLOCKS - 1)];
  const int index = extra ? 4 + p[12] : (int)(whole & 3);
  if (b->number != (whole & ~3u)) {
    b->number = whole & ~3u;
    b->have = 0;
  }
  if (b->have >> index & 1) return;
  b->have |= (u8)(1 << index);
  b->size[index] = (u16)n;
  __builtin_memcpy(b->shard[index], data, (size_t)n);
  if (b->have >> 4 && (b->have & 15) != 15) repair(b, t);
}

// ---- playing ----

// The next 5 ms: from a packet, or a replacement without one
static void sound(const u8* data, int length) {
  static float pcm[FRAME * CHANNELS], old[FRAME * CHANNELS];
  const int n = settings.frame, all = n * settings.channels, quiet = missing > FADING;
  int got = -1;
  if (data) got = opus_multistream_decode_float(decoder, data, length, pcm, n, 0);
  if (got < 0 && missing <= FADING) got = opus_multistream_decode_float(decoder, 0, 0, pcm, n, 0);
  if (got != n) __builtin_memset(pcm, 0, (size_t)all * sizeof(float));
  for (int i = 0; data && !loud && i < all; i++) loud = pcm[i] > 1e-5f || pcm[i] < -1e-5f;
  // Into the silence and out of it
  if (missing == FADING || (data && quiet))
    for (int i = 0; i < all; i++) pcm[i] *= data ? (float)i / (float)all : 1 - (float)i / (float)all;
  if (!data) return to_player(pcm, n);
  if (cut) {
    // The sound jumps ahead: the first packet fades out while the last one fades in, and what is between them is left out
    if (!cutting) {
      cutting = 1;
      __builtin_memcpy(old, pcm, (size_t)all * sizeof(float));
      return;
    }
    figures.left++;
    if (--cut) return;
    cutting = 0;
    for (int i = 0; i < all; i++) pcm[i] = old[i] + (pcm[i] - old[i]) * (float)i / (float)all;
  }
  to_player(pcm, n);
}

// 5 ms without a packet
static void replace(void) {
  cut = cutting = 0;  // no time to leave something out
  missing++;
  if (missing > FADING) figures.silent++;
  else uncounted++;
  sound(0, 0);
}

// So much sound should always be in the player: with less, a missing packet is replaced, and after a gap the sound goes on so far ahead. If
// nothing newer than the block of the missing packet came either, the network is late, and all of it is about to come: then what somebody
// wants more than the usual reserve is there to be used up
static double least(void) {
  const double more = begun && alone < 2 && (int)(newest - (next | 3)) <= 0 ? settings.lead - 25 : 0;
  return settings.hold - (more > 0 ? more : 0);
}

// Before anything else: does the player have sound?
static void keep_going(double t) {
  if (!playing) {
    if (t < retryAt) return;
    // The first sound, or a new start of the player: a little silence first, so that nothing that follows comes too late
    const double now = (double)(long long)(t - settings.zero + 3);
    if (stamp < now) stamp = now;
    readyCount = begun = 0;
    playing = 1;
    missing = FADING + 1;
    empty_line();
    silence(settings.lead - (stamp - now));  // after a refused piece the player still has some
  }
  const double behind = t - ends();
  if (behind > 0) {
    // This thread stood still and the player has played everything. The sound goes on in time after a gap.
    const int gone = (int)((behind + least()) / packetMs) + 1;
    stamp += gone * packetMs;
    next += (u32)gone;
    missing = FADING + 1;
    empty_line();
    ran_dry();
  }
}

static void play(double t) {
  while (begun && alone < 2 && room()) {
    const Block* b = &blocks[next >> 2 & (BLOCKS - 1)];
    const int i = next & 3;
    if (b->number == (next & ~3u) && b->have >> i & 1) {
      if (ends() - t > MOST + settings.hold + 10) break;  // there is more than the player should have: the rest waits here
      if (grow) grow--, sound(0, 0);  // more lead: a replacement between two packets
      sound(b->shard[i], b->size[i]);
      missing = 0;
      next++;
      continue;
    }
    // While there is enough sound in the player, a missing packet may still come or be calculated
    if (ends() - t > least()) break;
    replace();
    next++;
  }
  if (playing && (!begun || alone > 1) && ends() - t <= settings.hold) silence(20);
}

// Once per second: does the lead still fit?
static void judge(double t) {
  lateTimes = 0;
  if (t - heardAt > 250) count_replaced();
  if (latest > -1e17) {
    const double calm = calmest();
    highs[seconds++ % SECONDS] = latest;
    // Since 27 December 2026 Sunshine fills silence with a packet every 5 ms, more evenly than any sound comes. So that the first
    // sound after it isn't too late, the lead stays as long as at the beginning while nothing can be heard
    double need = settings.hold + RESERVE;
    if (!loud && need < settings.lead) need = settings.lead;
    // How much earlier than needed the packets come: usually, and in this second
    const double usual = due() - usual_latest() - need, now = due() - latest - need;
    figures.spareUs = (int)(usual * 1000);
    // Earlier than in the calmest second before: the way got shorter. After a second that only had no pause the lead is needed again.
    // The calmest one may be from before a busy time, so more than pauses ever ask for is cut out as well
    const int shorter = latest < calm - 10;
    const double much = shorter || now < usual ? now : usual;
    if (much > (shorter ? TOO_MUCH : MOST - RESERVE) && !cut) cut = (int)((much - 3) / packetMs), owed = 0;
    else if (usual > 3 || usual < -1) owed = usual > 0 ? (int)((usual - 1) * 48) : (int)(usual * 48);
    if (owed > 72) owed = 72;
    if (owed < -72) owed = -72;
  }
  next_second(t);
}

// ---- the thread ----

// Returns 0, or a negative number: no socket, or -10 = this kind of sound is not possible
EXPORT int start(void) {
  if (settings.channels < 1 || settings.channels > CHANNELS || settings.frame > FRAME ||
      (settings.outputs != settings.channels && (settings.outputs != 2 || settings.channels != 6)) ||
      opus_multistream_decoder_get_size(settings.streams, settings.coupled) > (int)sizeof decoderMemory) return -10;
  decoder = (OpusMSDecoder*)decoderMemory;
  if (opus_multistream_decoder_init(decoder, 48000, settings.channels, settings.streams, settings.coupled, settings.mapping)) return -10;
  gf_init();
  make_filter();
  if (fd < 0) fd = net_udp(0);
  if (fd < 0) return fd;
  figures = (Figures){0};
  packetMs = settings.frame / 48.0;
  for (int i = 0; i < BLOCKS; i++) blocks[i].number = blocks[i].have = 0;
  begun = playing = readyCount = speaking = alone = 0;
  uncounted = 0;
  nextPing = retryAt = stamp = 0;
  return 0;
}

// Takes every packet that is there. Returns how many of them had sound.
static int read_all(double t) {
  int sounds = 0;
  for (int n, i = 0; i < 256 && (n = net_take(fd, packet, sizeof packet)) >= 0; i++) {
    sounds += packet[1] == 97;
    take(packet, n, t);
  }
  return sounds;
}

// Runs until it is told to stop, and then returns 0. steps: how often it may wait before it returns 1 in between, 0 = never does.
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
      __atomic_fetch_and(&command, ~2u, __ATOMIC_ACQ_REL);
      playing = readyCount = begun = 0;
      retryAt = 0;
    }
    if (c & 4) {
      __atomic_fetch_and(&command, ~4u, __ATOMIC_ACQ_REL);
      if (!speaking) nextPing = now_ms() + 100;  // a last word of the picture may still be on its way
      speaking = 1;
    }
    double t = now_ms();
    if (wakeBy && t > wakeBy + figures.sleptMaxUs / 1000.0) figures.sleptMaxUs = (u32)((t - wakeBy) * 1000);
    wakeBy = 0;
    if (!speaking && t >= nextPing) nextPing = t + 10;
    if (t >= nextPing) {
      // Tells the PC where to send the sound, and keeps the way open through the router
      settings.ping[16] = (u8)(++pingNumber >> 24), settings.ping[17] = (u8)(pingNumber >> 16);
      settings.ping[18] = (u8)(pingNumber >> 8), settings.ping[19] = (u8)pingNumber;
      net_put(fd, settings.ip, settings.port, settings.ping, settings.pingLength);
      nextPing = begun ? t + 15000 : settings.zero + __builtin_floor((t - settings.zero - 100) / 200 + 1) * 200 + 100;
    }
    keep_going(t);
    int sounds = read_all(t);
    if (sounds == 1 && ends() - t > settings.hold + 2) {
      // Windows hands out its sound in pieces of 10 ms, so packets come in pairs and the second one is about to come
      rest(0.7);
      keep_going(t = now_ms());
      sounds += read_all(t);
    }
    if (sounds && begun && !alone) settle(t);
    // Too late three times in a second: the network needs more lead than it has, and the slow way would take too long
    if (lateTimes > 2) {
      lateTimes = 0;
      if (ends() - t + grow * packetMs < MOST + settings.hold) grow++;
    }
    if (begun && t >= judgeAt) judge(t);
    play(t);
    figures.wakes++;
    const double worked = now_ms();
    figures.workUs += (u32)((worked - t) * 1000);
    if (playing) hand_over(worked);
    if (steps && --left < 0) return wakeBy = worked, 1;

    t = now_ms();
    double time = nextPing - t < 20 ? nextPing - t : 20;
    if (playing && ends() - least() - t < time) time = ends() - least() - t;
    wakeBy = t + (time > 0 ? time : 0);
    // After a pair first a sleep, then the wait for the next packet: two system calls for 10 ms of sound
    if (sounds > 1 && time > 1) {
      const double nap = time < 8 ? time : 8;
      rest(nap);
      time -= nap;
    }
    if (time < 1) {
      if (time > 0) rest(time);
      continue;
    }
    const int what = net_wait(fd, NET_IN, (int)time);
    if (what && !(what & NET_IN)) rest(5);  // an error of the socket: don't spin
  }
}
