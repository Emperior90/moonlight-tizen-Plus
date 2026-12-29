// Test of core/audio.c in a made-up world: a PC that packs sound like Sunshine (with the real Opus encoder), a network that
// loses, delays and holds up packets, clocks that differ, a player that checks what it gets, and a clock that only moves
// when somebody waits. The sound is a low hum, so that every jump in it shows.
// usage: audio_test [what] [seed] [seconds] [file for the sound that the player got], or audio_test -1 for the rear hidden in stereo
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../core/audio.c"

static double T = 1000;  // the clock, ms
static u64 rng = 88172645463325252ull;
static u32 rnd(void) { rng ^= rng << 13; rng ^= rng >> 7; rng ^= rng << 17; return (u32)(rng >> 11); }
static double uni(void) { return rnd() % 1000000 / 1e6; }
// This thread and the player have a luck of their own: so every version of core/audio.c meets the same PC and the same network
static u64 mine;
static double luck(void) { mine ^= mine << 13; mine ^= mine >> 7; mine ^= mine << 17; return (mine >> 11) % 1000000 / 1e6; }
static double later(double mean) { return -mean * log(1 - luck()); }  // so many ms until it happens again, by chance

// The world. All times in ms, chances per packet or per second
typedef struct {
  const char* name;
  int channels;
  double drift, jitter, loss, burst, spike, spikeEach, outageEach, outage, drain, pauseAt, pause, longerAt, longer, sleepAt, sleep;
  // drain: what an outage held up comes so many times faster than normal (0 = at once), because the pictures come with it
  int single, refuse;                                      // packets come one by one and not in pairs; for so long the player refuses all
  double stall, lead;                                      // every few seconds this thread stands still for up to so long; more lead than usual
  double lagMax, replacedMax, clicksMax; int dryMax;       // what is allowed: delay of the sound on average, replaced packets per minute
  int whole;                                               // nothing may be left out: the way never gets shorter
  double climb, back;                                      // the way gets longer bit by bit within so many seconds, and after so many it is short again
  double slow;                                             // every second or two the player needs so long to take the sound
  double gapMax;                                           // so long after a hand-over the player has to get the next one, 0: any time
  double holeMax;                                          // so long at once the player may be without sound, 0: any time
  double startSlow;                                        // for so many seconds the player takes up to 20 ms more each time
} World;
static const World worlds[] = {
  {"quiet",    2, .jitter = 0.3, .lagMax = 34},
  {"fast PC",  2, .jitter = 0.5, .drift = 60e-6, .lagMax = 34},
  {"slow PC",  2, .jitter = 0.5, .drift = -60e-6, .lagMax = 34},
  {"far off",  2, .jitter = 0.5, .drift = 400e-6, .lagMax = 39},
  {"wlan",     2, .jitter = 2, .drift = 20e-6, .spike = 12, .spikeEach = 3, .lagMax = 40, .replacedMax = 6},
  {"loss",     2, .jitter = 1, .drift = -20e-6, .loss = 0.01, .burst = 1.5, .lagMax = 47, .replacedMax = 60},
  {"single",   2, .jitter = 0.5, .single = 1, .lagMax = 34},
  {"outages",  2, .jitter = 0.5, .drift = 20e-6, .outageEach = 7, .outage = 180, .lagMax = 40, .replacedMax = 6},
  {"queue",    2, .jitter = 0.5, .drift = 20e-6, .outageEach = 5, .outage = 90, .drain = 1.8, .lagMax = 40, .replacedMax = 6},
  {"breaks",   2, .jitter = 0.5, .outageEach = 2, .outage = 30, .drain = 1.8, .lagMax = 63, .replacedMax = 150, .whole = 1},
  {"pauses",   2, .jitter = 0.5, .pauseAt = 12, .pause = 700, .lagMax = 40, .replacedMax = 70},
  {"longer",   2, .jitter = 0.5, .longerAt = 12, .longer = 60, .lagMax = 40, .replacedMax = 70},
  {"shorter",  2, .jitter = 0.5, .longerAt = 12, .longer = -60, .lagMax = 40, .replacedMax = 2},
  {"sleeps",   2, .jitter = 0.5, .sleepAt = 12, .sleep = 900, .lagMax = 38, .replacedMax = 2, .dryMax = 1},
  {"refuses",  2, .jitter = 0.5, .refuse = 100, .lagMax = 38, .replacedMax = 2},
  {"5.1",      6, .jitter = 1, .drift = 30e-6, .loss = 0.002, .burst = 1.5, .lagMax = 45, .replacedMax = 30},
  {"7.1",      8, .jitter = 1, .drift = 30e-6, .loss = 0.002, .burst = 1.5, .lagMax = 45, .replacedMax = 30},
  {"stalls",   2, .jitter = 0.5, .stall = 150, .lagMax = 60, .replacedMax = 400, .dryMax = 1000},
  {"asleep",   2, .jitter = 0.5, .stall = 900, .lead = 60, .lagMax = 90, .replacedMax = 400, .dryMax = 1000},
  {"deaf 60",  2, .jitter = 0.5, .refuse = 3000, .lead = 60, .lagMax = 72, .replacedMax = 2},
  {"deaf 100", 2, .jitter = 0.5, .refuse = 300, .lead = 100, .lagMax = 112, .replacedMax = 2},
  {"busy",     2, .jitter = 0.5, .longerAt = 6, .longer = 60, .climb = 2, .back = 6, .lagMax = 40, .replacedMax = 100, .clicksMax = 3},
  {"patient",  2, .jitter = 0.5, .outageEach = 2, .outage = 30, .drain = 1.8, .lead = 60, .lagMax = 98, .whole = 1},
  {"one no",   2, .jitter = 0.5, .refuse = 10, .lagMax = 38, .replacedMax = 2, .gapMax = 60, .holeMax = 20},
  {"slow TV",  2, .jitter = 0.5, .slow = 20, .lagMax = 60, .replacedMax = 40, .clicksMax = 10, .dryMax = 5},
  {"nap",      2, .jitter = 0.5, .sleepAt = 12, .sleep = 130, .lead = 100, .lagMax = 112, .replacedMax = 2, .dryMax = 1, .holeMax = 50},
  {"warm-up",  2, .jitter = 0.5, .startSlow = 3, .lagMax = 60, .replacedMax = 2, .dryMax = 1000},
  {"no at 60", 2, .jitter = 0.5, .refuse = 10, .lead = 60, .lagMax = 72, .replacedMax = 2, .gapMax = 60, .holeMax = 0.5, .whole = 1},
};
static World w;

typedef struct { double at; int n; u8 d[SHARD + 64]; } Packet;
#define QUEUE 4096
static Packet* q[QUEUE];
static int qh, qt;
static void push(double at, const u8* head, int m, const u8* data, int n) {
  Packet* p = malloc(sizeof *p);
  p->at = at, p->n = m + n;
  memcpy(p->d, head, (size_t)m), memcpy(p->d + m, data, (size_t)n);
  int i = qt++;
  if (qt - qh >= QUEUE) abort();
  while (i > qh && q[(i - 1) % QUEUE]->at > p->at) q[i % QUEUE] = q[(i - 1) % QUEUE], i--;
  q[i % QUEUE] = p;
}

static OpusMSEncoder* encoder;
static u32 made, firstNumber;                 // packets made
static double pcStart, pcPaused, netFree, holdUntil, wayExtra;
static int outagesMade;
// A hum with a soft rustle: a pure one is the only sound that Opus can't go on with when a packet is missing
static double hum(int c, double n) {
  static double soft[CHANNELS][2];
  soft[c][0] += 0.06 * ((uni() - 0.5) * 1.2 - soft[c][0]);
  soft[c][1] += 0.06 * (soft[c][0] - soft[c][1]);
  return 0.35 * sin(6.283185307179586 * (110 + 40 * c) * n / 48000) + 0.1 * sin(6.283185307179586 * 330 * n / 48000 + c) + soft[c][1];
}
static double created(u32 k) { return pcStart + pcPaused + (k + 1) * 5.0 * (1 + -w.drift); }  // a fast clock makes more packets per second
static u8 blockData[4][SHARD];

static void deliver(double t, const u8* head, int m, const u8* data, int n) {
  static int burst;
  if (burst) { burst--; return; }
  if (uni() < w.loss) { while (uni() < 1 - 1 / (w.burst < 1 ? 1 : w.burst)) burst++; return; }
  double at = t + 4 + uni() * w.jitter + (uni() < 0.05 ? uni() * w.jitter * 2 : 0) + wayExtra;
  if (w.spikeEach && uni() < 0.005 / w.spikeEach) holdUntil = at + uni() * w.spike;
  if (w.outageEach && uni() < 0.005 / w.outageEach) holdUntil = at + w.outage * (0.5 + uni()), outagesMade++;
  if (at < holdUntil) at = holdUntil;
  if (at < netFree) at = netFree;  // in order
  netFree = at + (w.drain && at > t + 6 ? 20.0 / 6 / w.drain : 0.02);
  push(at, head, m, data, n);
}

static void make_packet(void) {
  static float pcm[FRAME * CHANNELS];
  const int c = w.channels, n = 240;
  for (int i = 0; i < n; i++)
    for (int k = 0; k < c; k++) pcm[i * c + k] = (float)hum(k, (double)made * n + i);
  const int size = opus_multistream_encode_float(encoder, pcm, n, blockData[made & 3], SHARD);
  if (size <= 0) abort();
  const double t = w.single ? created(made) : created(made | 1);  // Windows hands out 10 ms at once
  const u16 number = (u16)(firstNumber + made);
  const u32 stampMs = made * 5;
  u8 head[24] = {0x80, 97, (u8)(number >> 8), (u8)number, (u8)(stampMs >> 24), (u8)(stampMs >> 16), (u8)(stampMs >> 8), (u8)stampMs};
  deliver(t, head, 12, blockData[made & 3], size);
  if ((made & 3) == 3) {
    const u16 base = (u16)(number - 3);
    for (int j = 0; j < 2; j++) {
      u8 sum[SHARD] = {0};
      for (int i = 0; i < 4; i++)
        for (int k = 0; k < size; k++) sum[k] ^= gf_mul(blockData[i][k], parity[j][i]);
      u8 h[24] = {0x80, 127, 0, (u8)j, 0, 0, 0, 0, 0, 0, 0, 0, (u8)j, 97, (u8)(base >> 8), (u8)base};
      deliver(t, h, 24, sum, size);
    }
  }
  made++;
}
static void world(void) {
  if (w.pause && !pcPaused && T > 1000 + w.pauseAt * 1000) pcPaused = w.pause;
  const double since = T / 1000 - 1 - w.longerAt;
  if (w.longer && since > 0) wayExtra = w.longer < 0 || (w.back && since > w.back) ? 0 : since < w.climb ? w.longer * since / w.climb : w.longer;
  while (created(made | 1) <= T) make_packet();
}

// What core/audio.c calls
double now_ms(void) { return T; }
int net_create(int a, int b, int c) { (void)a, (void)b, (void)c; return 5; }
int net_bind(int a, const void* b, int c) { (void)a, (void)b, (void)c; return 0; }
int net_connect(int a, const void* b, int c) { (void)a, (void)b, (void)c; return 0; }
int net_close(int a) { (void)a; return 0; }
int net_set(int a, int b, int c, const void* d, int e) { (void)a, (void)b, (void)c, (void)d, (void)e; return 0; }
int net_get(int a, int b, int c, void* d, int e) { (void)a, (void)b, (void)c, (void)d, (void)e; return 0; }
int net_recv(int a, void* b, int c, int d) { (void)a, (void)b, (void)c, (void)d; return -1; }
int net_send(int a, const void* b, int c, int d) { (void)a, (void)b, (void)d; return c; }
static int pings;
int net_send_to(int fd, const void* d, int n, int f, const void* a, int l) { (void)fd, (void)d, (void)f, (void)a, (void)l; pings++; return n; }
int net_recv_from(int fd, void* b, int n, int f, void* a, int s, int* l) {
  (void)fd, (void)f, (void)a, (void)s, (void)l;
  T += 0.004;
  world();
  if (qh == qt || q[qh % QUEUE]->at > T) return -6;
  Packet* p = q[qh++ % QUEUE];
  const int k = p->n < n ? p->n : n;
  memcpy(b, p->d, (size_t)k);
  free(p);
  return k;
}
static void wake_late(void) { T += 0.05 + (luck() < 0.95 ? 0 : luck() * 1.5); }
static double stallAt = 3000, slowAt = 9000;
static void stall(void) { if (w.stall && T > stallAt) T += luck() * w.stall, stallAt = T + later(2000); }
void native_rest(double ms) { T += ms; wake_late(); stall(); }
int net_poll(void* f, int c, int ms) {
  (void)c;
  Wait* p = f;
  const double end = T + ms;
  for (;;) {
    world();
    if (qh != qt && q[qh % QUEUE]->at <= end) {
      if (q[qh % QUEUE]->at > T) T = q[qh % QUEUE]->at;
      wake_late();
      p->happened = 1;
      return 1;
    }
    if (T >= end) break;
    T += 0.25;
  }
  T = end;
  wake_late();
  stall();
  return 0;
}

// The player. It knows by the hum when each sample was made: the phase of the hum of 110 Hz and that of 150 Hz (channel 1).
static FILE* keep;
static double playedUntil = -1, lagSum, lagHigh, lagLow = 1e9, aheadHigh, biggest, before[2], stepBefore;
static int dry, clicks, badStamps, chunks, lagCount, samples, refused;
static double quietBefore;

static double phase_of(const short* s, int c, double f) {  // phase of the hum over 20 ms
  double re = 0, im = 0;
  for (int i = 0; i < 960; i++) {
    const double a = 6.283185307179586 * f * i / 48000, win = 0.5 - 0.5 * cos(6.283185307179586 * (i + 0.5) / 960);
    re += win * s[i * c] * sin(a), im += win * s[i * c] * cos(a);
  }
  return atan2(im, re);
}
static short last20[960 * CHANNELS];
static double takenAt, longest, hole;         // the last hand-over that the player took, the longest time between two, and the longest one without sound
static int lastCount;

int append(const void* data, int length, int key, double pts, double duration) {
  const int c = w.channels, n = length / 2 / c;
  const short* s = data;
  T += 0.4;
  if (w.slow && T > slowAt) T += w.slow, slowAt = T + later(1400);
  if (w.startSlow && T < 1300 + 1000 * w.startSlow) T += luck() * 20;
  if (w.refuse && T > 9000 && T < 9000 + w.refuse) { T += 5, refused = 1; return 3; }
  if (!key || n != (int)(duration * 48 + 0.5) || pts != floor(pts) || pts <= 0) badStamps++;
  const double starts = settings.zero + pts;
  if (playedUntil < 0 || starts > playedUntil + 0.01) {
    if (playedUntil >= 0) dry += !refused, hole = fmax(hole, starts - playedUntil);  // a gap. Behind a refusal there may be one, but how long is it?
    quietBefore = 1, lastCount = 0;
  } else if (starts < playedUntil - 0.01) badStamps++;
  if (starts < T && (w.slow || w.startSlow)) dry++;
  else if (starts < T && !w.stall) dry++, printf("  %.0f: sound came %.1f ms too late\n", T, T - starts);
  if (takenAt && T > 4000 && T - takenAt > longest) longest = T - takenAt;
  takenAt = T, refused = 0;
  playedUntil = starts + duration;
  if (playedUntil - T > aheadHigh && T > 3000) aheadHigh = playedUntil - T;
  if (keep) fwrite(data, 1, (size_t)length, keep);
  // Jumps in the hum: the change of its slope
  for (int i = 0; i < n; i++) {
    const double v = s[i * c], slope = v - before[0], change = fabs(slope - stepBefore);
    if (!quietBefore) {
      if (change > biggest) biggest = change;
      if (change > 400) clicks++;
    } else quietBefore = 0;
    before[0] = v, stepBefore = slope;
    // Every 20 ms: how old is this sound?
    memcpy(last20 + lastCount * c, s + i * c, (size_t)c * 2);
    if (++lastCount == 960) {
      lastCount = 0;
      const double p1 = phase_of(last20, c, 110), p2 = phase_of(last20 + 1, c, 150);
      double loud = 0;
      for (int k = 0; k < 960; k++) loud += fabs((double)last20[k * c]);
      if (loud / 960 > 2000) {
        // The place in the hum: 110 Hz repeats after 436.4 samples, 150 Hz after 320; both together after 4800 (100 ms)
        const double playsAt = starts + (i + 1) / 48.0 - 20;
        double best = 1e9, place = 0;
        for (int k = 0; k < 11; k++) {
          const double x = (p1 / 6.283185307179586 + k) * 48000 / 110;
          double d = x * 150 / 48000 - p2 / 6.283185307179586;
          d -= floor(d + 0.5);
          if (fabs(d) < best) best = fabs(d), place = x;
        }
        // The hum repeats after 100 ms, so the round comes from the time
        const double since = playsAt - pcStart - pcPaused - wayExtra, pace = 1 - w.drift;
        place += 4800 * floor(((since - 10 - settings.lead) * 48 / pace - place) / 4800 + 0.5);
        const double lag = since - place / 48 * pace;
        if (best > 0.03) continue;  // no clean hum: replaced sound, or a jump in it
        if (T > 1000 + 5000) lagSum += lag, lagCount++;
        if (T > 1000 + 5000 && lag > lagHigh) lagHigh = lag;
        if (T > 1000 + 5000 && lag < lagLow) lagLow = lag;
      }
    }
  }
  samples += n;
  chunks++;
  return 0;
}

static int test(const World* what, int seed, double seconds, const char* file) {
  w = *what;
  rng ^= (u64)seed * 0x9E3779B97F4A7C15ull, mine = rng ^ 0xBF58476D1CE4E5B9ull;
  for (int i = 0; i < 20; i++) rnd(), luck();
  u8 map[8] = {0, 1, 2, 3, 4, 5, 6, 7};
  int err;
  encoder = opus_multistream_encoder_create(48000, w.channels, w.channels == 2 ? 1 : w.channels, w.channels == 2, map, OPUS_APPLICATION_RESTRICTED_LOWDELAY, &err);
  opus_multistream_encoder_ctl(encoder, OPUS_SET_BITRATE(256000 * w.channels));
  opus_multistream_encoder_ctl(encoder, OPUS_SET_VBR(0));
  firstNumber = (65536 - 400 + rnd() % 200) & ~3u;
  if (w.longer < 0) wayExtra = -w.longer;
  if (file) keep = fopen(file, "wb");
  settings = (Settings){.pingLength = 20, .channels = w.channels, .streams = w.channels == 2 ? 1 : w.channels, .coupled = w.channels == 2, .outputs = w.channels, .frame = 240, .lead = 25, .hold = 7, .zero = T - 3.7};
  if (getenv("LEAD")) w.lead = atof(getenv("LEAD"));
  if (w.lead) settings.lead = (float)w.lead, settings.hold = settings.lead > 21 ? settings.lead - 18 : 3;  // as web/play.js does
  memcpy(settings.mapping, map, 8);
  pcStart = T + 300;
  if (start()) return printf("start failed\n"), 1;
  command = 4;
  int slept = 0;
  while (T < 1000 + seconds * 1000) {
    run(20);
    if (w.sleep && !slept && T > 1000 + w.sleepAt * 1000) slept = 1, T += w.sleep;
  }
  // As many replaced packets as allowed per minute, and room for chance. An outage may cost some more, a short pause doesn't have to
  const double minutes = seconds / 60, lag = lagCount ? lagSum / lagCount : 0, allowed = w.replacedMax * minutes + 2 * sqrt(w.replacedMax * minutes) + (w.whole ? 0 : 20 * outagesMade);
  const int bad = badStamps || dry > w.dryMax || lag > w.lagMax || (!w.longer && !w.stall && !w.slow && aheadHigh > (w.whole ? 55 : 48) + (w.lead > 25 ? w.lead - 25 : 0)) || figures.replaced > allowed + 0.01 || (!w.sleep && !w.refuse && !w.stall && clicks > w.clicksMax) || (w.whole && figures.left) || (w.gapMax && longest > w.gapMax) || (w.holeMax && hole > w.holeMax) || (w.refuse && figures.appendMaxUs < 5000)
    || (w.startSlow && figures.dry > 9);  // from 10 on the page gives advice, and that would be wrong
  printf("%-8s %s| sound is %.1f ms old (%.1f to %.1f), at most %.1f ms ahead | dry %d, clicks %d (biggest %.0f), bad stamps %d | packets %u late %u repaired %u replaced %u silent %u left %u | per second: wakes %.0f, hand-overs %.0f, bent %.2f %% | lead %.1f spare %.1f | longest gap %.0f ms, without sound %.0f ms, counted %u\n",
    w.name, bad ? "BAD " : "ok  ", lag, lagLow, lagHigh, aheadHigh, dry, clicks, biggest, badStamps, figures.packets, figures.late, figures.repaired, figures.replaced, figures.silent, figures.left,
    figures.wakes / seconds, figures.appends / seconds, 100.0 * figures.bent / (seconds * 48000), figures.leadUs / 1000.0, figures.spareUs / 1000.0, longest, hole, figures.dry);
  if (keep) fclose(keep);
  return bad;
}
// The rear hidden in stereo: how loud a tone in one channel of the six (or in two) comes out left and right, and in the sum of
// both and in their difference. Behind must be the difference, in front the sum
static int rear_test(void) {
  static const struct { const char* name; int a, b; double left, right, sum, difference; } cases[] = {
    {"front left", 0, 0, 0, -90, -3, -3}, {"front right", 1, 1, -90, 0, -3, -3}, {"centre", 2, 2, -3, -3, 0, -90}, {"subwoofer", 3, 3, -3, -3, 0, -90},
    {"rear left", 4, 4, -1.2, -6.2, -11.4, -0.3}, {"rear right", 5, 5, -6.2, -1.2, -11.4, -0.3}, {"both rear", 4, 5, 2.7, 2.7, -90, 5.7},
    {"left side", 0, 4, 2.4, -6.2, 0, 0},
  };
  static float in[96000 * 6], out[96000 * 2];
  int bad = 0;
  for (unsigned k = 0; k < sizeof cases / sizeof *cases; k++)
    for (double hz = 60; hz < 13000; hz *= 3.8) {
      for (int i = 0; i < 96000; i++)
        for (int c = 0; c < 6; c++) in[i * 6 + c] = c == cases[k].a || c == cases[k].b ? 0.25f * sinf((float)fmod(6.283185307179586 * hz * i / 48000, 6.283185307179586)) : 0;
      for (int i = 0; i < 96000; i += 240) hide_rear(in + i * 6, 240, out + i * 2);
      double x = 0, v[4] = {0};
      for (int i = 48000; i < 96000; i++) {
        const double l = 2 * out[2 * i], r = 2 * out[2 * i + 1];
        x += in[i * 6 + cases[k].a] * in[i * 6 + cases[k].a], v[0] += l * l, v[1] += r * r, v[2] += (l + r) * (l + r) / 2, v[3] += (l - r) * (l - r) / 2;
      }
      const double wish[4] = {cases[k].left, cases[k].right, cases[k].sum, cases[k].difference};
      for (int i = 0; i < 4; i++) {
        const double db = 10 * log10(v[i] / x + 1e-9);
        const int wrong = wish[i] == -90 ? db > -30 : k == 7 && i > 1 ? 0 : fabs(db - wish[i]) > 0.4;
        if (wrong) bad = 1, printf("BAD %s at %.0f Hz, %s: %.1f dB instead of %.1f\n", cases[k].name, hz, (const char*[]){"left", "right", "sum", "difference"}[i], db, wish[i]);
      }
    }
  for (int i = 0; i < 48000 * 6; i++) in[i] = 0;
  hide_rear(in, 48000, out), hide_rear(in, 48000, out);
  for (int i = 0; i < 96000; i++) if (fabsf(out[i]) > 1e-9f) return printf("BAD silence isn't silent: %g\n", out[i]), 1;
  if (!bad) printf("ok   the rear is where a soundbar looks for it\n");
  return bad;
}
int main(int c, char** v) {
  const int count = (int)(sizeof worlds / sizeof *worlds), what = c > 1 ? atoi(v[1]) : 0;
  if (what < 0) return rear_test();
  if (what >= count) return 3;
  return test(&worlds[what], c > 2 ? atoi(v[2]) : 1, c > 3 ? atof(v[3]) : 40, c > 4 ? v[4] : 0);
}
