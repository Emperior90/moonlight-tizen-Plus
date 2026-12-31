// The connection to the PC next to picture and sound: the handshake before the stream, and the control connection during
// it (controller, mouse, keys, requests for a new picture; rumble, HDR data and the end of the stream from the PC).
// The script knows what the messages mean (web/control.js); here is only the way they travel: ENet over UDP, every message
// encrypted with AES-GCM and the key of this session.
#include <string.h>
#include <enet/enet.h>
#include <mbedtls/gcm.h>
#include "net.h"

EXPORT uint8_t key[16];
EXPORT uint8_t text[65536];   // handshake: the request, then the answer
EXPORT uint8_t outbox[1024];  // a message to the PC, written by the script
EXPORT uint8_t inbox[2048];   // a message of the PC: kind (2 bytes), then its content

static mbedtls_gcm_context gcm;
static uint32_t handshakeCount, sentCount;
static ENetHost* host;
static ENetPeer* peer;
static int peerLeft;

static uint32_t big32(const uint8_t* p) { return (uint32_t)p[0] << 24 | p[1] << 16 | p[2] << 8 | p[3]; }
static void put_big32(uint8_t* p, uint32_t v) { p[0] = v >> 24, p[1] = v >> 16, p[2] = v >> 8, p[3] = v; }

// Every message has its own number, and the direction and kind of the way in the end of the nonce
static int seal(int encrypt, uint32_t count, char from, char way, uint8_t* data, size_t length, uint8_t* tag) {
  const uint8_t nonce[12] = {count, count >> 8, count >> 16, count >> 24, [10] = (uint8_t)from, (uint8_t)way};
  return encrypt ? mbedtls_gcm_crypt_and_tag(&gcm, MBEDTLS_GCM_ENCRYPT, length, nonce, 12, 0, 0, data, data, 16, tag)
                 : mbedtls_gcm_auth_decrypt(&gcm, length, nonce, 12, 0, 0, tag, 16, data, data);
}

EXPORT int set_key(void) {
  mbedtls_gcm_init(&gcm);
  handshakeCount = sentCount = 0;
  return mbedtls_gcm_setkey(&gcm, MBEDTLS_CIPHER_ID_AES, key, 128);
}

// One step of the handshake: sends text[0..length] and puts the answer there. The PC closes the connection after it.
// Returns the length of the answer, or -1 no socket, -2 refused, -3 no answer in time, -4 broken off, -5 not readable
EXPORT int ask(uint32_t ip, int port, int length, int encrypted, int timeoutMs) {
  const int fd = net_tcp(ip, port, timeoutMs);
  if (fd < 0) return fd;
  uint8_t head[24];
  int result = -4, n = 0;
  if (encrypted) {
    handshakeCount++;
    put_big32(head, 0x80000000u | (uint32_t)length);
    put_big32(head + 4, handshakeCount);
    if (seal(1, handshakeCount, 'C', 'R', text, (size_t)length, head + 8)) goto end;
    if (net_send_all(fd, head, 24, timeoutMs) < 0) goto end;
  }
  if (net_send_all(fd, text, length, timeoutMs) < 0) goto end;
  for (;;) {
    if (n == sizeof text) goto end;
    const int r = net_read(fd, text + n, (int)sizeof text - n, timeoutMs);
    if (r == -3) result = -3;
    if (r < 0) goto end;
    if (!r) break;
    n += r;
  }
  if (encrypted) {
    if (n < 24 || (big32(text) & 0x7fffffff) != (uint32_t)n - 24) goto end;
    memcpy(head, text, 24);
    memmove(text, text + 24, (size_t)n - 24);
    n -= 24;
    if (seal(0, big32(head + 4), 'H', 'R', text, (size_t)n, head + 8)) {
      result = -5;
      goto end;
    }
  }
  result = n;
end:
  net_close(fd);
  return result;
}

// ---- what ENet needs from its surroundings ----

static uint32_t peerIp;
static int peerPort;

enet_uint32 enet_time_get(void) { return (enet_uint32)(long long)now_ms(); }
EXPORT uint32_t seed;
enet_uint32 enet_host_random_seed(void) { return seed; }
ENetSocket enet_socket_create(int family, ENetSocketType type) { return (void)family, (void)type, net_udp(0); }
// The Wi-Fi may prefer these few packets. ENet takes that back when nobody answers, because some routers drop such packets
int enet_socket_set_option(ENetSocket s, ENetSocketOption option, int value) {
  const int class = value ? 0xb8 : 0;
  if (option == ENET_SOCKOPT_QOS) net_set(s, 0, 1, &class, 4);
  return 0;
}
int enet_socket_bind(ENetSocket s, const ENetAddress* a) { return (void)s, (void)a, 0; }
int enet_socket_get_address(ENetSocket s, ENetAddress* a) { return (void)s, (void)a, 0; }
void enet_socket_destroy(ENetSocket s) {
  if (s >= 0) net_close(s);
}
int enet_address_equal(ENetAddress* a, ENetAddress* b) { return (void)a, (void)b, 1; }  // only the PC knows our port
int enet_socket_send(ENetSocket s, const ENetAddress* to, const ENetAddress* from, const ENetBuffer* parts, size_t count) {
  (void)to, (void)from;
  static uint8_t all[ENET_PROTOCOL_MAXIMUM_MTU];
  size_t n = 0;
  for (size_t i = 0; i < count; i++) {
    if (n + parts[i].dataLength > sizeof all) return -1;
    memcpy(all + n, parts[i].data, parts[i].dataLength);
    n += parts[i].dataLength;
  }
  const int sent = net_put(s, peerIp, peerPort, all, (int)n);
  return sent < 0 ? 0 : sent;  // a full buffer or a short outage: ENet sends important messages again
}
int enet_socket_receive(ENetSocket s, ENetAddress* from, ENetAddress* to, ENetBuffer* parts, size_t count) {
  (void)from, (void)to, (void)count;
  const int n = net_take(s, parts[0].data, (int)parts[0].dataLength);
  return n < 0 ? 0 : n;
}
int enet_socket_wait(ENetSocket s, enet_uint32* condition, enet_uint32 timeout) {
  const int what = net_wait(s, NET_IN, (int)timeout);
  *condition = what & NET_IN ? ENET_SOCKET_WAIT_RECEIVE : ENET_SOCKET_WAIT_NONE;
  return 0;
}

// The PC first says why it ends the stream and then hangs up. ENet would forget the unread reason when the hang-up comes,
// so the hang-up is only noted here.
static int note_goodbye(ENetHost* h, ENetEvent* event) {
  const ENetProtocolHeader* head = (const ENetProtocolHeader*)h->receivedData;
  if (h->receivedDataLength < sizeof(ENetProtocolCommandHeader) || !peer) return 0;
  const enet_uint16 id = ENET_NET_TO_HOST_16(head->peerID);
  const size_t start = id & ENET_PROTOCOL_HEADER_FLAG_SENT_TIME ? sizeof(ENetProtocolHeader) : sizeof(ENetProtocolHeader) - sizeof head->sentTime;
  if (h->receivedDataLength != start + sizeof(ENetProtocolDisconnect)) return 0;
  const ENetProtocolDisconnect* d = (const ENetProtocolDisconnect*)(h->receivedData + start);
  const enet_uint8 session = (id & ENET_PROTOCOL_HEADER_SESSION_MASK) >> ENET_PROTOCOL_HEADER_SESSION_SHIFT;
  if ((id & ~(ENET_PROTOCOL_HEADER_FLAG_MASK | ENET_PROTOCOL_HEADER_SESSION_MASK)) != peer->incomingPeerID ||
      session != peer->incomingSessionID || (d->header.command & ENET_PROTOCOL_COMMAND_MASK) != ENET_PROTOCOL_COMMAND_DISCONNECT) return 0;
  peerLeft = 1;
  if (event) event->type = ENET_EVENT_TYPE_NONE;
  return 1;
}

// ---- the control connection ----

enum { CHANNELS = 48 };

EXPORT int control_open(uint32_t ip, int port, uint32_t connectData, int timeoutMs) {
  ENetEvent event;
  ENetAddress to = {0};
  peerIp = ip;
  peerPort = port;
  peerLeft = 0;
  peer = 0;
  host = enet_host_create(2, 0, 1, CHANNELS, 0, 0);
  if (!host) return -1;
  // The PC has only short messages for us. A broken packet could announce one that needs more memory than there is
  host->maximumPacketSize = 4096;
  host->maximumWaitingData = 65536;
  enet_socket_set_option(host->socket, ENET_SOCKOPT_QOS, 1);
  peer = enet_host_connect(host, &to, CHANNELS, connectData);
  if (!peer) return -1;
  peer->roundTripTime = 100;  // a lost first packet goes out again after this time and not after half a second
  host->intercept = note_goodbye;
  const double end = now_ms() + timeoutMs;
  while (now_ms() < end) {
    const int r = enet_host_service(host, &event, 20);
    if (r < 0 || peerLeft) return -2;
    if (r > 0 && event.type == ENET_EVENT_TYPE_CONNECT) {
      enet_host_flush(host);
      enet_peer_timeout(peer, 2, 10000, 10000);
      return 0;
    }
  }
  return -3;
}

// Sends what waits and returns the length of the next message in inbox. 0 = there is none, -1 = the connection is over
EXPORT int control_next(void) {
  ENetEvent event;
  for (;;) {
    const int r = enet_host_service(host, &event, 0);
    if (r <= 0) return r < 0 || peerLeft ? -1 : 0;
    if (event.type == ENET_EVENT_TYPE_DISCONNECT) return -1;
    if (event.type != ENET_EVENT_TYPE_RECEIVE) continue;
    // kind 1 (2 bytes), length (2), number (4), tag (16), then encrypted: kind (2), length (2), content
    const uint8_t* d = event.packet->data;
    const size_t n = event.packet->dataLength;
    int length = 0;
    if (n >= 28 && n - 24 <= sizeof inbox && d[0] == 1 && !d[1] && (size_t)(d[2] | d[3] << 8) + 4 == n) {
      uint8_t tag[16];
      memcpy(tag, d + 8, 16);
      memcpy(inbox, d + 24, n - 24);
      if (!seal(0, (uint32_t)(d[4] | d[5] << 8 | d[6] << 16) | (uint32_t)d[7] << 24, 'H', 'C', inbox, n - 24, tag)) {
        length = (int)n - 26;
        memmove(inbox + 2, inbox + 4, n - 28);
      }
    }
    enet_packet_destroy(event.packet);
    if (length) return length;
  }
}

// Sends outbox[0..length] as a message of this kind. Unimportant messages may get lost, the others are sent again.
EXPORT int control_send(int kind, int length, int channel, int important) {
  if (!peer || length < 0 || length > (int)sizeof outbox) return -1;
  ENetPacket* p = enet_packet_create(0, (size_t)length + 28, important ? ENET_PACKET_FLAG_RELIABLE : 0);
  if (!p) return -1;
  uint8_t* d = p->data;
  const uint32_t count = sentCount++;
  d[0] = 1, d[1] = 0, d[2] = (uint8_t)(length + 24), d[3] = (uint8_t)((length + 24) >> 8);
  d[4] = (uint8_t)count, d[5] = (uint8_t)(count >> 8), d[6] = (uint8_t)(count >> 16), d[7] = (uint8_t)(count >> 24);
  d[24] = (uint8_t)kind, d[25] = (uint8_t)(kind >> 8), d[26] = (uint8_t)length, d[27] = (uint8_t)(length >> 8);
  memcpy(d + 28, outbox, (size_t)length);
  if (seal(1, count, 'C', 'C', d + 24, (size_t)length + 4, d + 8) || enet_peer_send(peer, (enet_uint8)channel, p) < 0) {
    enet_packet_destroy(p);
    return -1;
  }
  return 0;
}

EXPORT void control_flush(void) {
  if (host) enet_host_flush(host);
}

// So many messages of this list come from keys, mouse or controllers. The others are for Sunshine itself, on the channels 0 and 1, or for ENet
static int from_hands(ENetList* list) {
  int n = 0;
  for (ENetListIterator at = enet_list_begin(list); at != enet_list_end(list); at = enet_list_next(at)) {
    const ENetOutgoingCommand* one = (const ENetOutgoingCommand*)at;
    n += one->packet && one->command.header.channelID > 1;
  }
  return n;
}

// Time to the PC and back, its variation (ms), lost messages (of 65536), when it last confirmed something, and how many keys and the like
// it hasn't confirmed yet. Our pings don't count: on a long way one of them is always under way
EXPORT int control_time(int what) {
  if (!peer || peer->state != ENET_PEER_STATE_CONNECTED) return -1;
  if (what == 4) return from_hands(&peer->outgoingSendReliableCommands) + from_hands(&peer->outgoingCommands) + from_hands(&peer->sentReliableCommands);
  return (int)(what == 0 ? peer->roundTripTime : what == 1 ? peer->roundTripTimeVariance : what == 2 ? peer->packetLoss : peer->lastReceiveTime);
}

// Says goodbye, so that the PC doesn't wait for us or goes on sending. With some time the PC gets everything first that is
// still on its way, for example that a key isn't held any more
EXPORT void control_close(int timeoutMs) {
  ENetEvent event;
  if (!host) return;
  if (peer && !peerLeft) {
    host->intercept = 0;
    if (timeoutMs) enet_peer_disconnect_later(peer, 0);
    for (const double end = now_ms() + timeoutMs; now_ms() < end;) {
      const int r = enet_host_service(host, &event, 10);
      if (r < 0 || (r > 0 && event.type == ENET_EVENT_TYPE_DISCONNECT)) break;
      if (r > 0 && event.type == ENET_EVENT_TYPE_RECEIVE) enet_packet_destroy(event.packet);
    }
    enet_peer_disconnect_now(peer, 0);
  }
  enet_host_destroy(host);
  host = 0;
  peer = 0;
}
