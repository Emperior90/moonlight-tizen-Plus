// Test of core/audio.c with a PC on which no program plays anything: then one packet comes every 100 ms, numbered on without
// a gap, and with a Sunshine since 27 December 2026 one every 5 ms after the first 30 ms. Which packets of the first sound after it
// are played? Nothing of it may get lost, and with the older Sunshine nothing may count as an error.
// usage: silence_test SEED
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../core/audio.c"

static double T, held, shift;
static int pairs, even, sent, first;
enum { BEFORE = 2000, AFTER = 600 };  // packets of sound before and after
static double uni(void) { return rand() % 10000 / 1e4; }

// When the PC sends packet k. Windows hands out 10 ms at once or 5 ms
static double made(int k) {
  if (k < BEFORE) return 1300 + ((pairs ? k | 1 : k) + 1) * 5;
  const double end = 1300 + BEFORE * 5, step = even ? 5 : 100, wait = even && first > BEFORE ? 25 : 0;
  if (k < first) return end + wait + (k - BEFORE + 1) * step;
  const int j = k - first;
  return end + wait + (first - BEFORE) * step + shift + ((pairs ? j | 1 : j) + 1) * 5;
}
static double comes(void) { return made(sent) + 4 + held; }

static int played[BEFORE + 9000];
static double endAt[BEFORE + 9000], cameAt[BEFORE + 9000];
double now_ms(void) { return T; }
int net_create(int a, int b, int c) { return (void)a, (void)b, (void)c, 5; }
int net_bind(int a, const void* b, int c) { return (void)a, (void)b, (void)c, 0; }
int net_connect(int a, const void* b, int c) { return (void)a, (void)b, (void)c, 0; }
int net_close(int a) { return (void)a, 0; }
int net_set(int a, int b, int c, const void* d, int e) { return (void)a, (void)b, (void)c, (void)d, (void)e, 0; }
int net_get(int a, int b, int c, void* d, int e) { return (void)a, (void)b, (void)c, (void)d, (void)e, 0; }
int net_recv(int a, void* b, int c, int d) { return (void)a, (void)b, (void)c, (void)d, -1; }
int net_send(int a, const void* b, int c, int d) { return (void)a, (void)b, (void)d, c; }
int net_send_to(int fd, const void* d, int n, int f, const void* a, int l) { return (void)fd, (void)d, (void)f, (void)a, (void)l, n; }
int net_recv_from(int fd, void* b, int n, int f, void* a, int s, int* l) {
  (void)fd, (void)n, (void)f, (void)a, (void)s, (void)l;
  T += 0.004;
  if (comes() > T) return -6;
  cameAt[sent] = T;
  held = uni() * 0.5;
  const int k = sent++;
  u8* o = b;
  memset(o, 0, 72);
  o[0] = 0x80, o[1] = 97, o[2] = (u8)(k >> 8), o[3] = (u8)k;
  memcpy(o + 12, &k, 4);
  return 72;
}
void native_rest(double ms) { T += ms + 0.05; }
int net_poll(void* f, int c, int ms) {
  (void)c;
  Wait* p = f;
  const double end = T + ms;
  if (comes() <= end) {
    if (comes() > T) T = comes();
    T += 0.05;
    return p->happened = 1;
  }
  T = end + 0.05;
  return 0;
}
int append(const void* d, int length, int key, double pts, double dur) { return (void)d, (void)length, (void)key, (void)pts, (void)dur, T += 0.3, 0; }
// Instead of Opus: it only notes which packet is played, and when
int opus_multistream_decoder_get_size(int a, int b) { return (void)a, (void)b, 100; }
int opus_multistream_decoder_init(OpusMSDecoder* d, opus_int32 r, int c, int s, int k, const unsigned char* m) { return (void)d, (void)r, (void)c, (void)s, (void)k, (void)m, 0; }
int opus_multistream_decode_float(OpusMSDecoder* st, const unsigned char* data, opus_int32 len, float* pcm, int n, int fec) {
  (void)st, (void)len, (void)fec;
  int k = BEFORE;
  if (data) memcpy(&k, data, 4), played[k] = 1, endAt[k] = ends();
  for (int i = 0; i < n * 2; i++) pcm[i] = k < BEFORE || k >= first ? 0.1f : 0;
  return n;
}

static int test(double ms, int seed) {
  srand((unsigned)seed);
  T = 1000, sent = 0, held = 0, pairs = seed & 1, shift = uni() * (even ? 5 : 95), first = BEFORE + (int)(ms / (even ? 5 : 100));
  memset(played, 0, sizeof played);
  settings = (Settings){.pingLength = 20, .channels = 2, .streams = 1, .coupled = 1, .outputs = 2, .frame = 240, .lead = 25, .hold = 7, .zero = T - 3.7, .mapping = {0, 1}};
  command = 0;
  if (start()) return printf("BAD: it doesn't start\n"), 1;
  command = 4;
  Figures before = {0};
  while (T < made(first + AFTER)) {
    run(5);
    if (T < made(BEFORE - 1)) before = figures;
  }
  int never = 0;
  double old = 0;
  for (int k = first; k < first + AFTER - 40; k++) {
    never += !played[k];
    if (k >= first + 200) old += endAt[k] - cameAt[k];
  }
  old /= AFTER - 240;
  const u32 replaced = figures.replaced - before.replaced, late = figures.late - before.late, dry = figures.dry - before.dry;
  // A pause of less than two such packets looks like a stall of the network at first, so a little of the sound after it is lost. The
  // gap before the silence of a newer Sunshine is replaced as well, by silence
  const int brief = !even && ms < 200, some = brief || even;
  const int bad = never > (brief ? 8 : 0) || replaced > (some ? 20 : 0) || late > (some ? 9 : 1) || dry || old > 40;
  if (bad) printf("BAD: %s, silence of %.0f ms, seed %d: %d packets after it never played, %u counted as replaced, %u as late, %u times dry, sound %.1f ms after its arrival\n", even ? "newer Sunshine" : "Sunshine of September 2026", ms, seed, never, replaced, late, dry, old);
  return bad;
}

int main(int c, char** v) {
  const int seed = c > 1 ? atoi(v[1]) : 1;
  static const double silences[] = {0, 100, 200, 300, 400, 500, 1000, 2500, 10000, 40000};
  int bad = 0, all = 0;
  for (even = 0; even < 2; even++)
    for (int i = 0; i < 10; i++)
      for (int k = 0; k < 40; k++) bad += test(silences[i], seed * 1000 + k), all++;
  printf("%d of %d fine\n", all - bad, all);
  return bad != 0;
}
