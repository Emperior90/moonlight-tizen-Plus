// The control connection (core/control.c with the real ENet) against a PC in the same program, with a made-up clock and a made-up way between
// the two: does the page hear when the PC has confirmed its keys, also over a slow or a bad way, and does a dead way end by itself?
//   gcc -O2 -DNATIVE -w -I../moonlight-common-c/enet/include -Ilib/mbedtls/include -o control_test test/control_test.c
//     ../moonlight-common-c/enet/{callbacks,host,list,packet,peer,protocol}.c -lm
#include <stdio.h>
#include <stdlib.h>
#include "../core/control.c"

// Without the encryption: it is tested against the real PC
void mbedtls_gcm_init(mbedtls_gcm_context* c) {}
int mbedtls_gcm_setkey(mbedtls_gcm_context* c, mbedtls_cipher_id_t id, const unsigned char* k, unsigned bits) { return 0; }
int mbedtls_gcm_crypt_and_tag(mbedtls_gcm_context* c, int mode, size_t n, const unsigned char* iv, size_t ivn, const unsigned char* a, size_t an, const unsigned char* in, unsigned char* out, size_t tn, unsigned char* tag) { return 0; }
int mbedtls_gcm_auth_decrypt(mbedtls_gcm_context* c, size_t n, const unsigned char* iv, size_t ivn, const unsigned char* a, size_t an, const unsigned char* tag, size_t tn, const unsigned char* in, unsigned char* out) { return 0; }

enum { TV_END = 1, PC_END = 2, ROOM = 512 };
static double T = 1000, way = 2, loss, deadFrom = 1e18;     // ms for one direction, share of the packets that get lost, and when nothing passes any more
static struct { double at; int to, length; } line[ROOM];     // what is on its way, and to whom
static uint8_t bytes[ROOM][1500];
static ENetHost* pc;
static int sockets, typed;                                  // keys that have reached the PC
static double chance(void) { return rand() / (RAND_MAX + 1.0); }
static void pc_works(void) {
  ENetEvent event;
  while (pc && enet_host_service(pc, &event, 0) > 0) {
    if (event.type != ENET_EVENT_TYPE_RECEIVE) continue;
    if (event.packet->data[24] == 6) typed++;
    enet_packet_destroy(event.packet);
  }
}
static int waits(int fd) {
  for (int i = 0; i < ROOM; i++) if (line[i].to == fd && line[i].at <= T) return 1;
  return 0;
}
double now_ms(void) { return T; }
int net_create(int family, int kind, int protocol) { return ++sockets; }
int net_bind(int fd, const void* a, int n) { return 0; }
int net_connect(int fd, const void* a, int n) { return 0; }
int net_close(int fd) { return 0; }
int net_recv(int fd, void* b, int n, int flags) { return -1; }
int net_send(int fd, const void* d, int n, int flags) { return -1; }
int net_set(int fd, int level, int name, const void* v, int n) { return 0; }
int net_get(int fd, int level, int name, void* v, int n) { return 0; }
int net_recv_from(int fd, void* b, int room, int flags, void* a, int size, int* n) {
  int first = -1;
  for (int i = 0; i < ROOM; i++) if (line[i].to == fd && line[i].at <= T && (first < 0 || line[i].at < line[first].at)) first = i;
  if (first < 0) return -6;
  memcpy(b, bytes[first], line[first].length), line[first].to = 0;
  return line[first].length;
}
int net_send_to(int fd, const void* d, int n, int flags, const void* a, int size) {
  if (chance() < loss || T >= deadFrom) return n;
  for (int i = 0; i < ROOM; i++) {
    if (line[i].to) continue;
    line[i].at = T + way * (1 + 0.2 * chance()), line[i].to = fd == TV_END ? PC_END : TV_END, line[i].length = n, memcpy(bytes[i], d, n);
    break;
  }
  return n;
}
int net_poll(void* waiting, int count, int ms) {
  Wait* w = waiting;
  T += 0.05;  // ENet asks again and again without a wait when little time is left
  for (const double end = T + ms;; T += 1) {
    if (w->fd == TV_END) pc_works();
    if (waits(w->fd)) return w->happened = NET_IN;
    if (T >= end) return w->happened = 0;
  }
}

// What the worker does for so many ms (web/control.js): a ping every 100 ms, and a look at the messages every 10. Returns the moment at which
// everything of `keys` was confirmed (0 = not in this time), or -1 = the connection ended
static double nextPing;
static double carry(double ms, int keys) {
  for (int i = 0; i < keys; i++) outbox[0] = 1, control_send(6, 14, i & 1 ? 2 : 16, 1);
  const double since = T;
  for (; T < since + ms; T += 10) {
    if (T >= nextPing) nextPing = T + 100, control_send(0x200, 8, 0, 1);
    int n;
    while ((n = control_next()) > 0);
    if (n < 0) return -1;
    if (keys && !control_time(4)) return T - since ? T - since : 0.1;
    pc_works();
  }
  return 0;
}
static int begin(double oneWay) {
  memset(line, 0, sizeof line), sockets = typed = 0, way = oneWay, loss = 0, deadFrom = 1e18, nextPing = 0;
  set_key(), seed = 7;
  const ENetAddress any = {0};
  // The first socket belongs to the TV
  sockets = 1, pc = enet_host_create(2, &any, 1, CHANNELS, 0, 0), sockets = 0;
  const int r = control_open(1, 1, 5, 5000);
  carry(3000, 0);
  return r;
}
static void stop(void) { control_close(0), enet_host_destroy(pc), pc = 0; }

int main(void) {
  int bad = 0;
#define EXPECT(what, fine, ...) printf("%s %s: ", fine ? "ok  " : (bad = 1, "BAD "), what), printf(__VA_ARGS__), puts("")
  for (const double* one = (double[]){1, 10, 40, 60, 150, 400, 0}; *one; one++) {
    const int open = begin(*one);
    const double took = carry(20000, 5);
    char what[99];
    snprintf(what, sizeof what, "%.0f ms to the PC and back: the keys arrive, and the page hears of it", 2 * *one);
    EXPECT(what, !open && typed == 5 && took > 0 && took < 2.6 * *one + 60, "%d keys, confirmed after %.0f ms", typed, took);
    stop();
  }
  double worst = 0;
  int all = 1;
  for (int i = 0; i < 40; i++) {
    srand(i), all &= !begin(5), loss = 0.3;
    const double took = carry(20000, 5);
    all &= took > 0 && typed == 5, worst = took > worst ? took : worst;
    stop();
  }
  EXPECT("three of ten packets get lost, 40 times: the same", all, "at the latest after %.0f ms", worst);
  // Nothing passes any more, from the keys on, or from a moment before them
  for (const double* one = (double[]){0, 70, 3000, -1}; *one >= 0; one++) {
    begin(5), deadFrom = T;
    carry(*one ? *one : 1, 0);
    const double since = T, end = carry(30000, 2);
    char what[99];
    snprintf(what, sizeof what, "the way is dead since %.0f ms before the keys: nothing counts as confirmed, and the connection ends by itself", *one);
    EXPECT(what, end == -1 && !typed && T - since < 12000, "over %.1f s after the keys", (T - since) / 1000);
    stop();
  }
  return bad;
}
