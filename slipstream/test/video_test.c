// Test of core/video.c in a made-up world: a PC that packs frames like Sunshine, a network that loses, repeats and swaps
// packets, a player that checks every frame, and a clock that only moves when somebody waits.
// usage: video_test [seed] [frames] [loss per 100000] [burst] [swap per 100000] [mode], or video_test -1 for a few single cases
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../core/video.c"
#include "rs.h"

static double T = 1000;               // the clock, ms
static double vain, cut; static int cuts;  // single cases: a refusal takes so long, and something cuts off a wait after so long, so many times
static double call = 0.002, work, nap, tardy, looked, stall, away; static u32 given, crowd, longest = 3, places = -1u;  // what taking one packet costs, and a hand-over of a single case, how much longer the thread sleeps the next time, how late the latest picture was handed over, when the thread looked for packets last, and how long ago that was at most when a player refused a picture, all bytes handed over, how many packets lay there meanwhile, how many a picture may have, how many the TV keeps during a hand-over, and how long a packet lay there at most
static u64 rng = 88172645463325252ull;
static u32 rnd(void) { rng ^= rng << 13; rng ^= rng >> 7; rng ^= rng << 17; return (u32)(rng >> 11); }
static double uni(void) { return rnd() % 1000000 / 1e6; }
// What becomes of a frame and of each of its packets depends only on their numbers. So every version of core/video.c meets the
// same PC and the same network, whatever it asks for
static u64 run_;
static void draw(u32 frame, u32 packet) { u64 z = run_ + ((u64)frame << 32 | packet) * 0x9E3779B97F4A7C15ull; z = (z ^ z >> 30) * 0xBF58476D1CE4E5B9ull; z = (z ^ z >> 27) * 0x94D049BB133111EBull; rng = (z ^ z >> 31) | 1; }

typedef struct { double at; int n; u8 d[HEAD + MAX_PAYLOAD]; } Packet;
#define QUEUE 40000
static Packet* q[QUEUE]; static int qh, qt;  // sorted by time
#define KEEP 4096
static struct { u8* d; u32 n; int kind; u32 ref; int sent; } made[KEEP];
static u32 frameNo, seq, lossRate, burst, swapRate, burstLeft, mode; static double nextFrame; static u32 pendingKey; static double requestAt; static struct { double at; u32 from; } asks[64]; static int askN;  // what the player asked for, and when the PC hears of it
static u32 lastGood; static int gaveCount, badCount, keyAsked, lostAsked, open_ = 1; static double lastPtsSeen = -1, lastAppend; static double waitSum; static u32 decodable[KEEP];
static int P = 1376, FEC = 5, framesTotal; static u32 skippedMade, sameMade, never[400000], neverMade, copies, firstSent = -1u, lastSent; static double netRate = 0.036, wireFree; static int full;
static void push(Packet* p) { int i = qt++; assert(qt - qh < QUEUE); while (i > qh && q[(i - 1) % QUEUE]->at > p->at) q[i % QUEUE] = q[(i - 1) % QUEUE], i--; q[i % QUEUE] = p; }

static void make_frame(void) {
  u32 f = ++frameNo; u32 kind = 1, ref = f - 1, from = 0;
  for (int i = 0; i < askN;) if (asks[i].at <= T) { if (!from || asks[i].from < from) from = asks[i].from; asks[i] = asks[--askN]; } else i++;
  if (f == 1 || (pendingKey && requestAt <= T)) kind = 2, ref = 0, pendingKey = 0;
  else if (from) kind = 5, ref = from - 1;
  draw(f, 0); u32 n; int r = rnd() % 100;
  if (mode == 1) n = r < 3 ? 1 + rnd() % 40 : r < 8 ? 600000 + rnd() % 900000 : 1000 + rnd() % 700000; else n = kind == 2 ? 500000 + rnd() % 300000 : 250000 + rnd() % 80000;
  if (r == 50) n = (u32)P * (1 + rnd() % 300) - 8;  // ends exactly with a packet
  u8* d = malloc(n); for (u32 i = 0; i < n; i += 4) { u32 x = rnd(); memcpy(d + i, &x, n - i < 4 ? n - i : 4); }
  if (settings.hdr && kind == 2) { static const u8 seqHead[] = {0x12, 0, 0x0a, 4, 1, 2, 3, 4, 0x32}; if (n > 40) { memcpy(d, seqHead, 9); u32 rest = n - 9, v = rest, k = 0; u8 l[8]; for (;;) { u32 len = rest - (k + 1); (void)len; k++; if (rest - k < (1u << (7 * k))) break; } v = rest - k; for (u32 i = 0; i < k; i++) l[i] = (u8)((v >> (7 * i) & 127) | (i + 1 < k ? 128 : 0)); memcpy(d + 9, l, k); } }
  int m = (int)(f % KEEP); free(made[m].d); made[m].d = d; made[m].n = n; made[m].kind = (int)kind; made[m].ref = ref; made[m].sent = 1;
  // pack like stream.cpp of Sunshine
  u32 total = n + 8, packets = (total + (u32)P - 1) / (u32)P, block = (u32)P + HEAD; int fec = FEC;
  u32 maxShards = 255 * 100 / (100 + (u32)fec), size = packets * block, blocks = (size + maxShards * block - 1) / (maxShards * block);
  if (blocks > 4) fec = 0, blocks = 4;
  u32 aligned = (size / blocks + block - 1) / block;
  u8* buf = calloc(packets, block);
  u8 head[8] = {1, 40, 0, (u8)kind, 0, 0, 0, 0}; u32 end = total % (u32)P; if (!end) end = (u32)P; head[4] = (u8)end; head[5] = (u8)(end >> 8);
  for (u32 i = 0; i < packets; i++) for (u32 k = 0; k < (u32)P; k++) { u32 o = i * (u32)P + k; buf[i * block + HEAD + k] = o < 8 ? head[o] : o < total ? d[o - 8] : 0; if (o >= total) break; }
  // Mode 8: a PC that is too slow leaves a frame out after encoding it, and one with a still picture sends it again: without a
  // time in the PC and with a time stamp that is too old
  u32 way = 1; draw(f, way);
  if (mode & 8 && f > 5 && (int)f < framesTotal && rnd() % 150 == 0) { skippedMade++; free(buf); nextFrame += 1000.0 / 60; return; }
  const int same = mode & 8 && f > 5 && rnd() % 20 == 0; if (same) sameMade++, buf[HEAD + 1] = buf[HEAD + 2] = 0;
  double at = nextFrame + 5 + uni() * 1.0 + (rnd() % 1800 == 0 ? 5 + uni() * 15 : 0);
  if (at < wireFree) at = wireFree;  // one frame after the other, also behind a big keyframe
  for (u32 b = 0; b < blocks; b++) {
    u32 first = b * aligned, count = b == blocks - 1 ? packets - first : aligned, par = fec ? (count * (u32)fec + 99) / 100 : 0;
    u8** sh = malloc(sizeof(u8*) * (count + par)); u8* pb = calloc(par + 1, block);
    for (u32 i = 0; i < count; i++) sh[i] = buf + (first + i) * block; for (u32 i = 0; i < par; i++) sh[count + i] = pb + i * block;
    if (par) { reed_solomon* rs = reed_solomon_new((int)count, (int)par); assert(rs); reed_solomon_encode(rs, sh, (int)(count + par), (int)block); reed_solomon_release(rs); }
    for (u32 i = 0; i < count + par; i++) {
      Head h; memcpy(&h, sh[i], HEAD); h.rtp = 0x90; h.sequence = swap16((u16)seq); h.timestamp = swap32((u32)((nextFrame - (same ? 30 : 0)) * 90)); h.frame = f; h.flags = 1; h.multiFlags = 0x10; h.multi = (u8)(b << 4 | (blocks - 1) << 6);
      h.fec = i << 12 | count << 22 | (u32)fec << 4; seq++; at += netRate; draw(f, ++way);
      if (burstLeft ? burstLeft-- : rnd() % 100000 < lossRate && (burstLeft = burst > 1 ? rnd() % (2 * burst - 1) : 0, 1)) { if (neverMade < 400000) never[neverMade++] = seq - 1; continue; }
      if (firstSent == -1u) firstSent = seq - 1; lastSent = seq - 1;
      Packet* p = malloc(sizeof *p); p->n = HEAD + P; memcpy(p->d, sh[i], (size_t)p->n); memcpy(p->d, &h, HEAD); p->at = at;
      if (rnd() % 100000 < swapRate) p->at += netRate * (1 + rnd() % 40) * (f > 1); push(p);  // the count begins with the first one that comes
      if (rnd() % 100000 < swapRate / 4) { Packet* c = malloc(sizeof *c); *c = *p; c->at += 0.5; push(c); copies++; }
    }
    free(sh); free(pb);
  }
  free(buf); nextFrame += 1000.0 / 60; wireFree = at;
}
static void world(void) { while (nextFrame <= T && (int)frameNo < framesTotal) make_frame(); }
int net_recv_from(int fd, void* b, int n, int fl, void* a, int s, int* l) { (void)fd; (void)fl; (void)a; (void)s; (void)l; T += call; looked = T; world(); if (qh == qt || q[qh % QUEUE]->at > T) return -6; Packet* p = q[qh++ % QUEUE]; away = fmax(away, T - p->at); int k = p->n < n ? p->n : n; memcpy(b, p->d, (size_t)k); free(p); return k; }
int net_send_to(int fd, const void* d, int n, int f, const void* a, int l) { (void)fd; (void)d; (void)f; (void)a; (void)l; return n; }
double now_ms(void) { return T; }
int net_create(int a, int b, int c) { (void)a; (void)b; (void)c; return 5; } int net_bind(int a, const void* b, int c) { (void)a; (void)b; (void)c; return 0; } int net_connect(int a, const void* b, int c) { (void)a; (void)b; (void)c; return 0; } int net_close(int a) { (void)a; return 0; } int net_set(int a, int b, int c, const void* d, int e) { (void)a; (void)b; (void)c; (void)d; (void)e; return 0; } int net_get(int a, int b, int c, void* d, int e) { (void)a; (void)b; (void)c; (void)d; (void)e; return 0; }
void native_rest(double ms) { T += ms + 0.05 + nap; nap = 0; }
int net_poll(void* f, int c, int ms) { (void)c; if (cuts && cuts--) return T += cut, -4; T += nap, nap = 0; struct { int fd; short e, r; }* p = f; double end = T + ms; world(); while (qh == qt && nextFrame < end && (int)frameNo < framesTotal) { T = nextFrame > T ? nextFrame : T; world(); } if (qh != qt && q[qh % QUEUE]->at <= end) { if (q[qh % QUEUE]->at > T) T = q[qh % QUEUE]->at; T += 0.03; p->r = 1; return 1; } T = end; return 0; }
void event(int k, int a, int b) { if (k == EV_KEY) { keyAsked++; pendingKey = 1; requestAt = T + 3 + 8; } else if (k == EV_LOST) { lostAsked++; if (!settings.canSkip) { pendingKey = 1; requestAt = T + 3 + 8; } else if (askN < 64) asks[askN].at = T + 3 + 8, asks[askN++].from = (u32)a; (void)b; } }
// Single cases: small frames that carry nothing but their number, and a player that refuses some of them
static int single, handed; static u32 list[64], missed; static int answers[64];  // answers[n]: with what frame n is refused, and in the tens how often
static double shut;  // until then the track is closed
static void part(u32 f, int i, int count, int kind, int end) {
  Packet* p = calloc(1, sizeof *p); Head h = {0}; h.rtp = 0x90; h.sequence = swap16((u16)seq++); h.timestamp = swap32((f + missed) * 1500); h.frame = f; h.fec = (u32)i << 12 | (u32)count << 22;
  u8 first[12] = {1, 40, 0, (u8)kind, (u8)end, (u8)(end >> 8), 0, 0, (u8)f, 0, 0, 0};
  memcpy(p->d, &h, HEAD); if (!i) memcpy(p->d + HEAD, first, 12); p->n = HEAD + P; p->at = T; push(p);
}
static void whole(u32 f, int kind) { for (int i = 0; i < 3; i++) part(f, i, 3, kind, 100); }
static void torn(u32 f, int without, int kind) { for (int i = 0; i < 3; i++) if (i == without) seq++; else part(f, i, 3, kind, 100); run(1); T += 17; }
static int judge(const char* name, int n, const u32* wish) {
  int ok = handed == n; for (int i = 0; i < n && ok; i++) ok = list[i] == wish[i];
  printf("%s %s: handed over", ok ? "ok  " : "BAD ", name); for (int i = 0; i < handed; i++) printf(" %u", list[i]); printf(", lost %u, left %u, refused %u\n", figures.lost, figures.left, figures.refused);
  return !ok;
}
static void fresh(int skip) { settings = (Settings){.payload = P, .codec = AV1, .fps = 60, .canSkip = (u32)skip, .pace = 1, .pingLength = 20, .hdr = 1}; T = 1000; seq = 0; handed = 0; shut = 0; memset(answers, 0, sizeof answers); command = 0; start(); }
// Small pictures that are due, and behind each one a long row of packets
static void rows(u32 f, u32 end) {
  for (; f < end; f += 2) {
    const double next = T + 33.4; whole(f, keyAsked + lostAsked ? 2 : 1); keyAsked = lostAsked = 0;
    for (int i = 0; i < 200; i++) { const double later = i < 150 ? 0 : 7.8 + 0.06 * (i - 150); T += later; part(f + 1, i, 200, 1, 100); T -= later; }
    run(40); T = fmax(T, next);
  }
}
static int cases(void) {
  int bad = 0; single = 1; framesTotal = 0;
  fresh(0); whole(1, 2); run(1); whole(2, 1); run(1); whole(3, 1); run(1); whole(4, 1); part(5, 0, 3, 1, 100); seq++; part(5, 2, 3, 1, 100); run(8);
  bad |= judge("frames that wait are shown although a later one is lost", 4, (u32[]){1, 2, 3, 4});
  fresh(1); whole(1, 2); run(1); T += 30; whole(2, 1); run(1); T += 17; answers[3] = 30 * 10 + FULL; for (u32 f = 3; f < 6; f++) whole(f, 1); while (!figures.refused && T < 2000) run(1); whole(6, 5); run(8); whole(7, 2); run(8);
  bad |= judge("behind a frame that a full player refused, only a keyframe", 3, (u32[]){1, 2, 7});
  fresh(1); whole(1, 2); run(1); T += 30; whole(2, 1); run(1); T += 17; answers[3] = 10 + WANTS_KEY; for (u32 f = 3; f < 5; f++) whole(f, 1); whole(5, 5); run(8); T += 17; whole(6, 5); run(8); whole(7, 2); run(8);
  bad |= judge("a player that lost its state gets a keyframe", 3, (u32[]){1, 2, 7});
  // The track was closed for a moment and opens again, and nobody says so. The PC sends a keyframe only when it is asked
  fresh(0); keyAsked = 0; answers[2] = 10 + CLOSED; whole(1, 2); run(1); T += 17; u32 at = 2;
  for (; at < 400 && figures.frames < 2; at++) whole(at, keyAsked ? 2 : 1), keyAsked = 0, run(1), T += 16.7;
  if (at > 50) bad = 1, printf("BAD  a track that opens again without a word: no picture for %.0f seconds\n", at / 60.0);
  // A hand-over in vain stops this thread as long as any other: it counts for the longest one, but not for what a picture costs
  fresh(0); whole(1, 2); run(1); T += 17; answers[2] = 10 + FULL; vain = 9; whole(2, 1); run(30); vain = 0;
  if (figures.frames != 2 || figures.appendMaxUs < 9000 || figures.appendUs > 1000) bad = 1, printf("BAD  a refusal that took 9 ms: %u pictures, the longest hand-over %u us, all of them %u us\n", figures.frames, figures.appendMaxUs, figures.appendUs);
  // Every byte counts. And a picture that is due goes out in the middle of a long row of packets, however slowly the TV takes them
  fresh(0); given = 0; for (at = 1; at < 100; at++) whole(at, at == 1 ? 2 : 1), run(1), T += 16.7;
  if (figures.kilobytes != given >> 10) bad = 1, printf("BAD  handed over %u kB, counted %u\n", given >> 10, figures.kilobytes);
  call = 0.05, tardy = 0, longest = 200; const u32 bytes = figures.arriveBytes, us = figures.arriveUs; rows(at, 130);
  if (figures.frames != 129 || tardy > 5) bad = 1, printf("BAD  a picture in the middle of a long row of packets: %u of 129 handed over, %.1f ms late\n", figures.frames, tardy);
  // How fast they come in tells only the end of that row, for the rest lay there already: one in 0.06 ms
  const double speed = (figures.arriveBytes - bytes) * 8.0 / (figures.arriveUs - us); if (fabs(speed - 191) > 30) bad = 1, printf("BAD  packets that come in with 191 Mbit/s: %.0f\n", speed);
  // During a hand-over nobody takes the packets. Where the TV loses some then, the pictures soon wait until none is left
  work = 2, places = 40, rows(130, 160); const u32 gone = figures.lost; crowd = 0, rows(160, 200);
  if (gone < 4 || gone > 5 || figures.lost != gone || figures.frames != 199 - gone || crowd) bad = 1, printf("BAD  hand-overs that cost packets: %u of 199 handed over, %u lost, then %u more, and %u packets lay there meanwhile\n", figures.frames, gone, figures.lost - gone, crowd);
  // They go on waiting as long as that costs nothing: a TV that leaves out nearly everything only talks nonsense
  places = -1u; for (int i = 0; i < 4; i++) leftOutByTv += i ? 60 : 1, run(1000);
  crowd = 0, rows(200, 210); if (crowd) bad = 1, printf("BAD  waiting costs nothing, but the pictures no longer wait\n");
  // One that it left out weighs half as much as one that got lost: eight are still too few, ten are enough
  T += 1000, leftOutByTv += 8; run(50); crowd = 0, rows(210, 220); if (crowd) bad = 1, printf("BAD  the TV left out eight pictures, and the others no longer wait\n");
  T += 1000, leftOutByTv += 2; run(50); crowd = 0, rows(220, 230); if (!crowd) bad = 1, printf("BAD  the TV left out ten pictures, and the others still wait\n");
  // Every second one is no nonsense, also at 120 pictures per second
  for (int hz = 60; hz <= 120; hz += 60) { harm = 1280, waits = 1, pace.frame = 1000.0 / hz, T += 1000, leftOutByTv += (u32)hz / 2; run(50); if (waits) bad = 1, printf("BAD  the TV leaves out every second picture of %d, and the others still wait\n", hz); }
  pace.frame = 1000.0 / 60;
  // But what it leaves out anyway, two per second here, says nothing against waiting. One more does, and with none waiting is the better way for long
  for (int i = 0; i < 400; i++) T += 1000, leftOutByTv += 2, run(1);
  harm = 1024, waits = 1; for (int i = 0; i < 100; i++) T += 1000, leftOutByTv += 2, run(1);
  if (!waits || harm > 1000) bad = 1, printf("BAD  the TV leaves out as many as always, and the others wait: %d, %d left\n", waits, harm);
  harm = 1024, waits = 1; for (int i = 0; i < 9; i++) T += 1000, leftOutByTv += 3, run(1); if (waits) bad = 1, printf("BAD  the TV leaves out more than usual, and the others still wait: %d left\n", harm);
  harm = 1024, waits = 1; for (int i = 0; i < 9; i++) T += 1000, run(1); if (harm != 1280) bad = 1, printf("BAD  while the others wait, the TV leaves out none any more: %d left\n", harm);
  // A little more, in every fourth second, takes about half a minute, for the usual isn't learned from those that wait. Nor does one bad second change it
  usual = 2, harm = 1024, waits = 1; for (int i = 0; i < 36; i++) T += 1000, leftOutByTv += i & 3 ? 2 : 3, run(1); if (waits) bad = 1, printf("BAD  the TV leaves out a little more than usual, and the others still wait: %d left\n", harm);
  usual = 0; T += 1000, leftOutByTv += 30, run(1); harm = 1024, waits = 1; for (int i = 0; i < 9; i++) T += 1000, leftOutByTv += 3, run(1); if (waits) bad = 1, printf("BAD  after one bad second %.1f per second count as usual\n", usual);
  usual = harm = waits = 0;
  // Losses that have another reason don't count, nor does a picture that the PC leaves out
  for (at = 230; at < 266; at += 6) { crowd = 0; rows(at, at + 2); whole(at + 3, 1); run(1); T += 17; torn(at + 4, 1, 1); whole(at + 5, 2); keyAsked = lostAsked = 0; run(1); T += 17; }
  if (!crowd || figures.skipped != 6 || figures.lost != gone + 6) bad = 1, printf("BAD  %u pictures that the PC left out and %u that got lost for another reason: the others wait again\n", figures.skipped, figures.lost - gone);
  // However many get lost behind such a hand-over, it counts once
  places = 40, harm = 0, rows(266, 268), places = -1u; for (at = 268; at < 271; at++) torn(at, 1, 1);
  if (harm < 250 || harm > 256) bad = 1, printf("BAD  a hand-over in the middle, and four pictures get lost: %d\n", harm);
  whole(271, 2); keyAsked = lostAsked = 0; run(1); T += 17;
  // Each hand-over that cost nothing takes one off, and so does each second (16 here). If nobody says that waiting costs something, they try it
  // again after a quarter of an hour
  harm = 200, rows(272, 312); if (harm > 175 || harm < 155) bad = 1, printf("BAD  20 good hand-overs in the middle: %d of 200 left\n", harm);
  harm = 1024, waits = 1, crowd = 0; for (double until = T + 1000000; T < until;) run(20); rows(312, 322); if (crowd) bad = 1, printf("BAD  they tried it again too early\n");
  for (double until = T + 60000; T < until;) run(20); crowd = 0, rows(322, 332); if (!crowd || harm < 0) bad = 1, printf("BAD  a quarter of an hour later the pictures still wait, or there is credit for later losses: %d\n", harm);
  // A new stream begins with a clean slate. And when the pictures wait less, the left-out ones count only once as well
  harm = 1100, waits = 1, rushed = 9, usual = 1, fresh(0); if (harm || waits || rushed || usual) bad = 1, printf("BAD  the losses of the last stream count in the next one\n");
  settings.pace = 0, leftOutByTv = 6, start(), harm = 1100, waits = 1; for (int i = 0; i < 9; i++) run(50), T += 1000; if (!waits) bad = 1, printf("BAD  in the quick mode %u pictures that the TV left out count again each second\n", leftOutByTv - 1);
  if (pace.worth != PACE_QUICK) bad = 1, printf("BAD  the wish for a quick reaction gets lost\n"); fresh(0); if (pace.worth != PACE_WORTH) bad = 1, printf("BAD  the quick mode goes on in the next stream\n");
  // Somebody changes that wish in the middle of the game. It counts within a second, and nothing that was learned gets lost
  fresh(0); for (at = 1; at < 400; at++) {
    whole(at, at == 1 ? 2 : 1); run(1); T += 16.7; if (at % 100 == 50) settings.pace = at % 200 == 150, pace.waitSince = T;
    if (at % 100 == 49 && at > 50 && pace.worth != (at == 249 ? PACE_WORTH : PACE_QUICK)) bad = 1, printf("BAD  the wish was changed in the game, and after %u pictures it doesn't count\n", at);
    if (at % 100 == 49 && at > 50 && pace.waitSince > 0) bad = 1, printf("BAD  the wish was changed in the game, and a wait that had just grown stays for twenty seconds\n");
  }
  if (figures.frames != 399 || pace.seen < 390) bad = 1, printf("BAD  a wish that changes in the game: %u of 399 pictures, %d of them are known\n", figures.frames, (int)pace.seen);
  leftOutByTv = 0;
  // A full player that takes its time for each refusal: in between the thread looks for packets
  fresh(0); whole(1, 2); run(1); T += 17; answers[2] = 8 * 10 + FULL, vain = 1.5; whole(2, 1); stall = 0; run(40); vain = 0;
  if (figures.frames != 2 || stall > 1) bad = 1, printf("BAD  a full player refused a picture several times: %u of 2 handed over, and for %.1f ms nobody looked for packets\n", figures.frames, stall);
  work = 0;
  // And what piled up while this thread stood still comes first, up to a whole picture on a TV that is fast enough. Neither does a picture that is
  // hardly late go out in the middle
  for (int still = 0; still < 2; still++) {
    fresh(0); for (at = 1; at < 101; at++) whole(at, at == 1 ? 2 : 1), T += at < 99 ? 16.7 : 9;
    for (T = 1000; !waitingCount || figures.frames < 99;) run(1);
    const double soon = still ? T + 1 : waiting[0]->due - 4, from = T;
    T = soon; for (int i = 0; i < (still ? 150 : 112); i++) part(101, i, 200, 1, 100);
    T = still ? from : soon, call = still ? 0.025 : 0.05, crowd = 0, tardy = 0, nap = 20 * still; run(1);
    if (nap || figures.frames != 100 || tardy < 1.5 || crowd) bad = 1, printf("BAD  a pause of %d ms: %u of 100 handed over, %.1f ms late, and %u packets lay there meanwhile\n", 20 * still, figures.frames, tardy, crowd);
  }
  call = 0.002, longest = 3;
  // Something cuts off a wait: it goes on, but only for what is left. An error that always comes back at once ends it
  for (int i = 0; i < 2; i++) { const double from = T; cut = i ? 0 : 30, cuts = i ? 1000 : 3; net_wait(5, NET_IN, 100); if (i ? T - from > 1 || cuts < 900 : fabs(T - from - 100) > 1) bad = 1, printf("BAD  a wait of 100 ms, cut off after %.0f ms: %.0f ms\n", cut, T - from); cuts = 0; }
  // If the player does say it, nobody waits for that second
  fresh(0); keyAsked = 0; whole(1, 2); run(1); T += 17; shut = 1e9;
  for (at = 2; at < 40; at++) { if (at == 20) shut = 0, command = 2; whole(at, keyAsked ? 2 : 1), keyAsked = 0, run(1), T += 16.7; }
  if (figures.frames < 15) bad = 1, printf("BAD  the track is open again, and the player said so: %u pictures of 20\n", figures.frames);
  // If it stays closed for longer, that is one refusal: five seconds of them would tell the page that the TV doesn't like the format
  fresh(0); keyAsked = 0; whole(1, 2); run(1); T += 17; shut = T + 8000;
  for (at = 2; at < 1200 && figures.frames < 2; at++) whole(at, keyAsked ? 2 : 1), keyAsked = 0, run(1), T += 16.7;
  if (figures.refused != 1 || T > shut + 1100) bad = 1, printf("BAD  a track that is closed for 8 s: %u refusals, the picture is back after %.1f s\n", figures.refused, (T - shut + 8000) / 1000);
  if (figures.asked > 9) bad = 1, printf("BAD  a track that is closed for 8 s: %u requests\n", figures.asked);
  // The PC may have been told another length than the page knows: then the first packet counts
  fresh(0); settings.payload = P - 64; start(); for (at = 1; at < 100; at++) whole(at, at == 1 ? 2 : 1), run(1), T += 16.7;
  if (figures.frames != 99) bad = 1, printf("BAD  packets of another length than announced: %u of 99 pictures\n", figures.frames);
  // One packet of another length between two pictures, as if the next one began, once with a number of its own and once with that of the next one
  for (u32 own = 0; own < 2; own++) {
    fresh(0); for (at = 1; at < 100; at++) { if (at == 50) part(at, 0, 3, 1, 100), seq -= !own, q[(qt - 1) % QUEUE]->n -= 16, run(1); whole(at, at == 1 ? 2 : 1); run(1); T += 16.7; }
    if (figures.frames != 99 || figures.missing != own || figures.packets != 297) bad = 1, printf("BAD  one packet of another length: %u of 99 pictures, %u of 297 packets, %u missing\n", figures.frames, figures.packets, figures.missing);
  }
  fresh(0); part(1, 0, 1, 2, 3); run(3); whole(2, 2); run(3);
  bad |= judge("a frame that claims to have 3 bytes", 1, (u32[]){2});
  fresh(1); for (u32 f = 1; f < 9; f++) { missed = f > 3; if (f != 6) whole(f, f == 1 ? 2 : f == 7 ? 5 : 1); T += 16.7; run(3); } run(8);
  bad |= judge("a picture that the PC missed is a gap, one that got lost isn't", 7, (u32[]){1, 2, 3, 4, 5, 7, 8}) || figures.hops != 1 && printf("BAD  %u gaps\n", figures.hops);
  // Frame 2 is lost: one request. 3 and 4 are no answer, though 4 could be one by its number: gaps in them ask for nothing. The answer is 5, and it gets lost
  // as well: the second request goes out at once, and it is the other kind, for a full picture in place of the next one
  fresh(0); whole(1, 2); run(1); T += 17; keyAsked = lostAsked = 0; torn(2, 1, 1); torn(3, 1, 1); torn(4, 1, 1);
  if (figures.asked != 1) bad = 1, printf("BAD  %u requests before the answer\n", figures.asked);
  torn(5, 1, 2); if (keyAsked != 1 || lostAsked != 1) bad = 1, printf("BAD  the lost answer: %d requests for a keyframe, %d for one in place\n", keyAsked, lostAsked);
  seq += 30; whole(6, 2); run(8); T += 17; if (answerMs != 80) bad = 1, printf("BAD  a second answer says nothing about how long the PC takes: %.0f ms\n", answerMs);
  // The next loss begins anew, with the quick kind, and its answer tells how long the PC takes
  torn(7, 1, 1); if (keyAsked != 2 || lostAsked != 1) bad = 1, printf("BAD  the next loss: %d requests for a keyframe, %d for one in place\n", keyAsked, lostAsked);
  whole(8, 2); run(8); if (answerMs > 40) bad = 1, printf("BAD  the answer took %.0f ms\n", answerMs);
  bad |= judge("a request whose answer gets lost goes out again at once", 3, (u32[]){1, 6, 8});
  if (figures.gaps[0] != 5 || figures.gaps[1] || figures.gaps[2] != 1 || figures.gaps[3]) bad = 1, printf("BAD  the lengths of the gaps: %u %u %u %u\n", figures.gaps[0], figures.gaps[1], figures.gaps[2], figures.gaps[3]);
  // An answer that took longer than the patience tells it as well. So the next loss that takes as long costs one request, not two or three
  fresh(0); whole(1, 2); run(1); T += 17; u32 before = 0;
  for (u32 f = 2; f < 14; f++) { if (f == 8) before = figures.asked; if (f == 2 || f == 8) torn(f, 1, 1); else whole(f, f == 7 || f == 13 ? 2 : 1), run(1), T += 16.7; }
  run(8); if (figures.asked - before != 1) bad = 1, printf("BAD  %u requests, although the PC is known to take %.0f ms\n", figures.asked - before, answerMs);
  // Without its first packet nobody knows what a frame was. Then its number counts
  fresh(0); whole(1, 2); run(1); T += 17; torn(2, 1, 1); torn(3, 0, 1); const u32 early = figures.asked; torn(4, 0, 2); const u32 late = figures.asked; whole(5, 2); run(8);
  bad |= judge("… also when only its number tells that it was the answer", 2, (u32[]){1, 5}) || early != 1 && printf("BAD  %u requests too early\n", early - 1) || late != 2 && printf("BAD  %u requests in all\n", late);
  // Rows of 16 packets tell whether the TV takes them slowly. How long a hand-over in the middle takes has no part in that
  for (int slow = 0; slow < 2; slow++) {
    fresh(0); whole(1, 2); run(1); T += 17; keyAsked = lostAsked = 0; call = slow ? 0.06 : 0.05, work = 2, longest = 200, crowd = 0; rows(2, 42);
    if (!crowd || figures.rows[0] < 150 || figures.rows[1] != slow * figures.rows[0]) bad = 1, printf("BAD  %.2f ms for a packet, with hand-overs in between: %u of %u rows were slow\n", call, figures.rows[1], figures.rows[0]);
  }
  call = 0.002, work = 0, longest = 3;
  // A picture is due while the next one comes in. What has piled up during its hand-over goes first, and only then this thread may sleep
  fresh(0); whole(1, 2); run(1); T += 17; longest = 200, work = 3, away = 0;
  for (u32 f = 2; f < 42; f += 2) {
    const double next = T + 33.4; whole(f, keyAsked + lostAsked ? 2 : 1); keyAsked = lostAsked = 0;
    for (int i = 0; i < 200; i++) T += 0.06 * i, part(f + 1, i, 200, 1, 100), T -= 0.06 * i;
    while (T < next - 20) run(1);
    T = fmax(T, next);
  }
  if (away < 2.5 || away > 3.5) bad = 1, printf("BAD  a hand-over of 3 ms, and packets lay there for %.2f ms\n", away);
  work = 0, longest = 3;
  // The TV says nothing of its refreshes: then our own clock counts them, if the rate from the menu fits 60 pictures per second, or a multiple of them
  const double rates[] = {59.94, 60, 60.2, 119.88, 120, 240, 50, 48, 59.5, 72, 100, 144, 0};
  for (int i = 0; i < 13; i++) {
    fresh(0); tvRate = (u32)(rates[i] * 1e6); for (at = 1; at < 2400; at++) { whole(at, at == 1 ? 2 : 1); run(1); T += 1000 / 60.0; }
    const int own = figures.where > 3, fits = i < 6; const double beat = own ? pace.beat * rates[i] / 1000 : 0;  // so many refreshes
    if (own != fits || own && fabs(beat - floor(rates[i] / 60 + 0.5)) > 0.001 || pace_beats(&pace) != fits) bad = 1, printf("BAD  %.2f refreshes: %s, %.3f of them are a beat\n", rates[i], own ? "counted" : "not counted", beat);
  }
  tvRate = 0;
  return bad;
}
int append(const void* data, int n, int key, double pts, double dur) {
  if (single) {
    const u32 f = *(const u32*)data; int* a = &answers[f & 63]; if (n < 5 || n > (int)longest * P) { printf("BAD  %d bytes handed over\n", n); return GAVE; }
    if (T < shut) return CLOSED; if (*a / 10) return stall = fmax(stall, T - looked), T += vain, *a -= 10, *a % 10; if (handed < 64) list[handed++] = f; given += (u32)n; tardy = fmax(tardy, T - waiting[0]->due); u32 lie = 0; while (qh + lie != qt && q[(qh + lie) % QUEUE]->at <= T) lie++; if (lie > crowd) crowd = lie; T += work;
    for (lie = 0; qh + lie != qt && q[(qh + lie) % QUEUE]->at <= T;) lie++;
    for (; lie > places; lie--) { free(q[(qh + lie - 1) % QUEUE]); for (int i = qh + (int)lie; i < qt; i++) q[(i - 1) % QUEUE] = q[i % QUEUE]; qt--; }
    return GAVE;
  }
  (void)dur; T += 0.4; static double fullUntil; if (full && rnd() % 50 == 0) fullUntil = T + (rnd() % 4 ? 0.1 : rnd() % 60);
  if (T < fullUntil) return FULL;
  if (!open_) return CLOSED;
  u32 f = figures.lastFrame; const u8* d = data; int found = 0;
  // which frame is it? the oldest one that waits
  for (u32 g = lastGood + 1; g <= f && !found; g++) { int m = (int)(g % KEEP); if (!made[m].d || g > frameNo) continue; int extra = 0; u32 sh = 0;
    if (settings.hdr && made[m].kind == 2 && made[m].n > 40 && (u32)n == made[m].n + 36) { sh = 8; extra = 36; if (!memcmp(d, made[m].d, sh) && d[8] == 0x2a && d[36] == 0x2a && !memcmp(d + sh + extra, made[m].d + sh, made[m].n - sh)) found = (int)g; }
    else if ((u32)n == made[m].n && !memcmp(d, made[m].d, (size_t)n)) found = (int)g; }
  if (!found) { badCount++; printf("frame with wrong content handed over, %d bytes, newest %u\n", n, f); return GAVE; }
  int m = found % KEEP; if (key != (made[m].kind == 2)) { badCount++; printf("wrong key flag\n"); }
  u32 ref = made[m].ref; int ok = ref == 0 || decodable[ref % KEEP] == ref; if (!ok) { badCount++; printf("frame %d builds on %u, which the player never got\n", found, ref); }
  decodable[m] = (u32)found; if (pts <= lastPtsSeen) { badCount++; printf("time stamps go back\n"); } lastPtsSeen = pts; lastGood = (u32)found; gaveCount++; lastAppend = T; return GAVE;
}
int main(int c, char** v) {
  if (c > 1) run_ = rng ^ (u64)atoi(v[1]) * 0x9E3779B97F4A7C15ull; framesTotal = c > 2 ? atoi(v[2]) : 1200; lossRate = c > 3 ? (u32)atoi(v[3]) : 0; burst = c > 4 ? (u32)atoi(v[4]) : 1; swapRate = c > 5 ? (u32)atoi(v[5]) : 0; mode = c > 6 ? (u32)atoi(v[6]) : 0; if (mode & 16) call = 0.06; if (c > 7) P = atoi(v[7]) - 16; if (c > 8) FEC = atoi(v[8]);
  if (c > 1 && atoi(v[1]) < 0) return cases();
  reed_solomon_init(); nextFrame = T + 30;
  settings = (Settings){.payload = c > 9 ? atoi(v[9]) - 16 : P, .codec = AV1, .fps = 60, .canSkip = !(mode & 2), .pace = 1, .pingLength = 20, .hdr = 1, .light = {34000, 16000, 13250, 34500, 7500, 3000, 15635, 16450, 1000, 10, 1000, 400}}; full = mode & 4;
  if (start()) return printf("start failed\n"), 1;
  double begin_ = T; while (lastGood < (u32)framesTotal && T < begin_ + framesTotal * 16.7 + 3000) { run(50); if (qh == qt && (int)frameNo >= framesTotal) break; } for (int i = 0; i < 20; i++) run(5);
  u32 g = figures.frames, sum = g + figures.lost + figures.left + figures.refused + figures.skipped + !!filling;  // nothing follows the last one: with a gap it waits for ever
  printf("seed %s: made %u gave %d bad %d | lost %u left %u refused %u keys %u skips %u | packets %u missing %u repaired %u | asked lost %d key %d | hold %.2f ms spread %.2f late %u | per frame: calls %.0f sleeps %.1f polls %.1f\n", c > 1 ? v[1] : "0", frameNo, gaveCount, badCount, figures.lost, figures.left, figures.refused, figures.keys, figures.skips, figures.packets, figures.missing, figures.repaired, lostAsked, keyAsked, g ? figures.holdUs / 1000.0 / g : 0, figures.spreadUs / 1000.0, figures.late, figures.calls / (double)frameNo, figures.sleeps / (double)frameNo, figures.polls / (double)frameNo);
  if (mode & 8) printf("  left out by the PC %u of %u, sent again %u of %u, out of order %u\n", figures.skipped, skippedMade, figures.again, sameMade, figures.overtaken);
  if ((mode & 8) && !lossRate && !figures.overtaken && (figures.skipped != skippedMade || figures.lost)) { printf("  took frames that the PC left out for lost ones\n"); return 3; }
  if (!(mode & 8) && figures.skipped) { printf("  blamed the PC for %u lost frames\n", figures.skipped); return 3; }
  u32 gone = 0; for (u32 i = 0; i < neverMade; i++) gone += never[i] > firstSent && never[i] < lastSent;
  if (figures.missing + copies != gone + figures.overtaken) { printf("  counted %d lost packets, there were %u\n", (int)(figures.missing + copies - figures.overtaken), gone); return 4; }
  if (sum != frameNo) { printf("  the sum doesn't fit: %u of %u\n", sum, frameNo); return 2; }
  return badCount ? 1 : 0;
}
