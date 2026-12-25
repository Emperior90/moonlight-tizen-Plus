#include "../core/pace.h"
#include <stdlib.h>
// runs one trace; per second the count of left-out frames (newest frame at each refresh of 1000/60 ms) goes to the guard
void run(int n, const double* host, const double* arrive, double frame, double refresh, int guard, double* out, int* moves) {
  Pace p; pace_init(&p, frame); double last = -1; int64_t slotPrev = -1; uint32_t drops = 0; double nextSec = arrive[0] + 1000; int late = 0; double lateSec = 0;
  for (int i = 0; i < n; i++) {
    double r = pace_frame(&p, host[i], arrive[i]);
    if (r < last) r = last; last = r; out[i] = r;
    int64_t slot = (int64_t)ceil(r / refresh); if (slot == slotPrev) drops++; slotPrev = slot;
    if (arrive[i] - p.place[p.own] > p.wait + frame) { late = 1; lateSec = r; }
    if (r > nextSec) { if (guard) pace_dropped(&p, drops, r, late && r - lateSec < 2500); nextSec += 1000; if (late && r - lateSec > 2500) late = 0; }
  }
  *moves = (int)p.guardMoves;
}
