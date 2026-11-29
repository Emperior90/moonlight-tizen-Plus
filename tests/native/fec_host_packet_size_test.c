// Checks the frames that the RTP video queue of moonlight-common-c repairs with FEC when the host sends smaller video
// packets than the app asked for (since 2.3.7): Sunshine's Packet Size Limit (`packetsize`) caps the packet size that
// the app asks for in the SDP (1392 bytes, wasm/main.cpp), and Sunshine then sends every shard of an FEC block at its
// own size, the last data shard zero-padded and the parity shards as long. reconstructFrame() in
// moonlight-common-c/src/RtpVideoQueue.c repaired over the packet size of the app up to 2.3.6, so each repaired packet
// was handed on with that size and the zeros behind it landed in the middle of the frame. Since 2.3.7 it repairs over
// the longest packet of the block (blockReceiveSize, a local patch of Moonlight Plus).
//
// The test sends frames the way Sunshine builds them (src/stream.cpp videoBroadcastThread at Sunshine 224c6bed: FEC
// blocks of at most 25500/(100+fec) data shards, data shards then parity shards per block, real Reed-Solomon parity
// from moonlight-common-c/reedsolomon/rs.c, at least 2 parity shards per block as the SDP of moonlight-common-c asks,
// the AV1 frame header with the length of the last payload), feeds them the way the receive thread of VideoStream.c does
// (one allocation per packet with its queue entry behind it, the RTP header in host byte order, RtpvAddPacket()), and
// takes every frame from the real depacketizer (moonlight-common-c/src/VideoDepacketizer.c). Each decode unit must hold
// exactly the bytes of the frame that was sent, with its length. Pairs of the packet size of the app and of the host:
// 1392/1024 (a limit of 1024), 1456/1392 and 1456/1000 (an app that asks for more than the host sends), and 1392/1392,
// where the repair is the one of upstream. Losses in the first and in the last FEC block of a frame: none, the first,
// a middle and the last data packet, a parity packet, a data and a parity packet, five data packets at the start, in
// the middle and at the end, and five mixed (first, middle and last data packet and two parity packets), each only
// where the parity of the block can repair it. The same once more from a host that sends the last data packet of a
// frame without the zeros of its padding (as the FEC_VALIDATION_MODE check of RtpVideoQueue.c allows for the packet
// with FLAG_EOF), where only the longest packet of the block gives the size of the shards; the receive buffers hold
// other bytes behind each packet, as a buffer that the receive thread used before. The test was derived from the bench
// of the review of 2.3.6 (14,648 corrupt frames without the patch, none with it).
//
// Build with: moonlight-common-c/reedsolomon/rs.c

#define _GNU_SOURCE

#include "test_support_c.h"

#include "../../moonlight-common-c/src/RtpVideoQueue.c"
#include "../../moonlight-common-c/src/VideoDepacketizer.c"
#include "../../moonlight-common-c/src/LinkedBlockingQueue.c"
#include "../../moonlight-common-c/src/ByteBuffer.c"
#include "../../moonlight-common-c/src/Platform.c"

#include <stdlib.h>
#include <string.h>

// What the other files of moonlight-common-c provide: a Sunshine host with multi-block FEC that streams AV1, an IPv4
// host without video encryption, no listener (the log lines of the library go to the stand-in for the console)
int AppVersionQuad[4] = {7, 1, 431, -1};
STREAM_CONFIGURATION StreamConfig;
CONNECTION_LISTENER_CALLBACKS ListenerCallbacks;
DECODER_RENDERER_CALLBACKS VideoCallbacks;
int NegotiatedVideoFormat = VIDEO_FORMAT_AV1_MAIN10;
struct sockaddr_storage RemoteAddr;
uint32_t EncryptionFeaturesEnabled;
bool isReferenceFrameInvalidationEnabled(void) {
  return true;
}
void LiRequestIdrFrame(void) {}
void connectionDetectedFrameLoss(uint32_t startFrame, uint32_t endFrame) {
  (void)startFrame;
  (void)endFrame;
}
void connectionReceivedCompleteFrame(uint32_t frameIndex) {
  (void)frameIndex;
}
void connectionReceivedIdrFrame(void) {}
void notifyKeyFrameReceived(void) {}
bool LiGetCurrentHostDisplayHdrMode(void) {
  return false;
}
void connectionSawFrame(uint32_t frameIndex) {
  (void)frameIndex;
}
void connectionSendFrameFecStatus(PSS_FRAME_FEC_STATUS fecStatus) {
  (void)fecStatus;
}
// Platform.c brings up the sockets and ENet for a connection, which the test never starts
int initializePlatformSockets(void) {
  return 0;
}
void cleanupPlatformSockets(void) {}
int enet_initialize(void) {
  return 0;
}
void enet_deinitialize(void) {}
void enterLowLatencyMode(void) {}
void exitLowLatencyMode(void) {}

// The sender: the packet size of the host, the size of a shard (the packet with its RTP header and extension) and the
// video bytes that a data shard carries after its headers (RTP, its extension and NV_VIDEO_PACKET)
#define RAW_HEADER (12 + 4 + 16)
#define FEC_PERCENTAGE 5
#define MAX_SHARD (1456 + MAX_RTP_HEADER_SIZE)
static int hostPacketSize;
#define SHARD_SIZE (hostPacketSize + MAX_RTP_HEADER_SIZE)
#define PAYLOAD_PER_PACKET (SHARD_SIZE - RAW_HEADER)

typedef struct {
  unsigned char data[MAX_SHARD];
  int block, lastBlock, index, dataShards, parityShards;
  // The bytes that the host sends of the shard: all of it, or only the data of the last packet of a frame
  int length;
} WIRE_PACKET;

static WIRE_PACKET* wire;
static int wireCount, wireCapacity;
static uint32_t sequence = 1000;
// Whether the host sends the last data packet of a frame without its padding
static bool shortLastPacket;

static void put32le(unsigned char* p, uint32_t v) {
  p[0] = (unsigned char)v, p[1] = (unsigned char)(v >> 8), p[2] = (unsigned char)(v >> 16), p[3] = (unsigned char)(v >> 24);
}
static void put16be(unsigned char* p, uint16_t v) {
  p[0] = (unsigned char)(v >> 8), p[1] = (unsigned char)v;
}
static void put32be(unsigned char* p, uint32_t v) {
  p[0] = (unsigned char)(v >> 24), p[1] = (unsigned char)(v >> 16), p[2] = (unsigned char)(v >> 8), p[3] = (unsigned char)v;
}

// The video byte at position v of frame f (after the 8 bytes of its frame header), the same for every packet size
static unsigned char videoByte(uint32_t frameIndex, long v) {
  return (unsigned char)(v * 7 + (v / 1000) * 13 + frameIndex);
}

#define MAX_FRAMES 16
static int frameBytes[MAX_FRAMES];

// One frame of `bytes` video bytes, as stream.cpp sends it (frame type 2 is a keyframe)
static void sendFrame(uint32_t frameIndex, int bytes, int frameType) {
  frameBytes[frameIndex] = bytes;
  int total = bytes + 8;
  int dataPackets = (total + PAYLOAD_PER_PACKET - 1) / PAYLOAD_PER_PACKET;
  unsigned char* buffer = calloc((size_t)dataPackets, (size_t)SHARD_SIZE);
  int lastLength = total % PAYLOAD_PER_PACKET;
  if (lastLength == 0) {
    lastLength = PAYLOAD_PER_PACKET;
  }
  // The frame header of the AV1 stream: type 1, a latency, the frame type and the length of the last payload
  unsigned char header[8] = {0x01, 0x4d, 0x00, (unsigned char)frameType, (unsigned char)lastLength, (unsigned char)(lastLength >> 8), 0, 0};
  for (long position = 0; position < total; position++) {
    unsigned char byte = position < 8 ? header[position] : videoByte(frameIndex, position - 8);
    buffer[(position / PAYLOAD_PER_PACKET) * SHARD_SIZE + RAW_HEADER + position % PAYLOAD_PER_PACKET] = byte;
  }
  // The payload with the headers of its packets, without the padding of the last packet, split into blocks of whole
  // shards (concat_and_insert() and the FEC split of stream.cpp)
  size_t payloadSize = (size_t)(dataPackets - 1) * SHARD_SIZE + RAW_HEADER + lastLength;
  size_t maxBlock = (size_t)(25500 / (100 + FEC_PERCENTAGE)) * SHARD_SIZE;
  int blocks = (int)((payloadSize + maxBlock - 1) / maxBlock);
  CHECK(blocks <= 4);
  size_t aligned = ((payloadSize / blocks + SHARD_SIZE - 1) / SHARD_SIZE) * SHARD_SIZE;
  for (int b = 0; b < blocks; b++) {
    size_t offset = (size_t)b * aligned;
    size_t length = b == blocks - 1 ? payloadSize - offset : aligned;
    int dataShards = (int)((length + SHARD_SIZE - 1) / SHARD_SIZE);
    int parityShards = (dataShards * FEC_PERCENTAGE + 99) / 100;
    int blockFec = FEC_PERCENTAGE;
    if (parityShards < 2) {
      parityShards = 2;
      blockFec = 100 * parityShards / dataShards;
    }
    int shards = dataShards + parityShards;
    unsigned char** shard = calloc((size_t)shards, sizeof(unsigned char*));
    for (int x = 0; x < shards; x++) {
      shard[x] = calloc(1, (size_t)SHARD_SIZE);
      if (x < dataShards) {
        size_t copy = length - (size_t)x * SHARD_SIZE;
        memcpy(shard[x], buffer + offset + (size_t)x * SHARD_SIZE, copy > (size_t)SHARD_SIZE ? (size_t)SHARD_SIZE : copy);
        unsigned char* nv = shard[x] + 16;
        put32le(nv + 0, (sequence + (uint32_t)x) << 8);
        put32le(nv + 4, frameIndex);
        nv[8] = (unsigned char)(FLAG_CONTAINS_PIC_DATA | (x == 0 ? FLAG_SOF : 0) | (x == dataShards - 1 ? FLAG_EOF : 0));
        nv[10] = 0x10;
        nv[11] = (unsigned char)((b << 4) | ((blocks - 1) << 6));
      }
    }
    reed_solomon* rs = reed_solomon_new(dataShards, parityShards);
    reed_solomon_encode(rs, shard, shards, SHARD_SIZE);
    reed_solomon_release(rs);
    for (int x = 0; x < shards; x++) {
      unsigned char* s = shard[x];
      unsigned char* nv = s + 16;
      put32le(nv + 12, (uint32_t)(x << 12 | dataShards << 22 | blockFec << 4));
      s[0] = 0x80 | FLAG_EXTENSION;
      put16be(s + 2, (uint16_t)(sequence + (uint32_t)x));
      put32be(s + 4, frameIndex * 1500);
      put32le(nv + 4, frameIndex);
      nv[11] = (unsigned char)((b << 4) | ((blocks - 1) << 6));
      if (wireCount == wireCapacity) {
        wireCapacity = wireCapacity ? wireCapacity * 2 : 1024;
        wire = realloc(wire, sizeof(WIRE_PACKET) * (size_t)wireCapacity);
      }
      WIRE_PACKET* packet = &wire[wireCount++];
      memcpy(packet->data, s, (size_t)SHARD_SIZE);
      packet->block = b;
      packet->lastBlock = blocks - 1;
      packet->index = x;
      packet->dataShards = dataShards;
      packet->parityShards = parityShards;
      packet->length = shortLastPacket && b == blocks - 1 && x == dataShards - 1 ? RAW_HEADER + lastLength : SHARD_SIZE;
      free(s);
    }
    free(shard);
    sequence += (uint32_t)shards;
  }
  free(buffer);
}

// The losses of a pattern in one block: whether packet `index` of a block with `dataShards` data shards is lost
typedef enum { NONE, FIRST, MIDDLE, LAST, PARITY, MIDDLE_AND_PARITY, FIRST5, MIDDLE5, LAST5, MIXED5 } PATTERN;
static const char* patternNames[] = {"no loss", "the first data packet", "a middle data packet", "the last data packet",
                                     "a parity packet", "a data and a parity packet", "5 data packets at the start",
                                     "5 data packets in the middle", "5 data packets at the end",
                                     "5 packets (first, middle, last data and 2 parity)"};

static bool isLost(PATTERN pattern, int index, int dataShards) {
  int middle = dataShards / 2;
  bool parity = index >= dataShards;
  int parityIndex = index - dataShards;
  switch (pattern) {
  case FIRST: return !parity && index == 0;
  case MIDDLE: return !parity && index == middle;
  case LAST: return !parity && index == dataShards - 1;
  case PARITY: return parity && parityIndex == 0;
  case MIDDLE_AND_PARITY: return (!parity && index == middle) || (parity && parityIndex == 0);
  case FIRST5: return !parity && index < 5;
  case MIDDLE5: return !parity && index >= middle - 2 && index <= middle + 2;
  case LAST5: return !parity && index >= dataShards - 5;
  case MIXED5: return (!parity && (index == 0 || index == middle || index == dataShards - 1)) || (parity && parityIndex < 2);
  default: return false;
  }
}

// How many packets of a block the pattern loses, and how many of them are data packets
static void countLosses(PATTERN pattern, int dataShards, int parityShards, int* lost, int* lostData) {
  *lost = *lostData = 0;
  for (int x = 0; x < dataShards + parityShards; x++) {
    if (isLost(pattern, x, dataShards)) {
      (*lost)++;
      *lostData += x < dataShards;
    }
  }
}

typedef struct {
  int decoded, corrupt, wrongLength, repairedBlocks, repairFailures, droppedPackets, expectedRepairs;
} RESULT;

static RTP_VIDEO_QUEUE rtpQueue;

// Each decode unit must hold the frame that was sent: its video bytes (after the 8 bytes of the frame header, which
// the depacketizer removes) and nothing else
static void takeFrames(RESULT* result) {
  VIDEO_FRAME_HANDLE handle;
  PDECODE_UNIT unit;
  while (LiPollNextVideoFrame(&handle, &unit)) {
    long position = 0, bad = 0;
    for (PLENTRY entry = unit->bufferList; entry != NULL; entry = entry->next) {
      for (int k = 0; k < entry->length; k++, position++) {
        if (position >= frameBytes[unit->frameNumber] ||
            (unsigned char)entry->data[k] != videoByte((uint32_t)unit->frameNumber, position)) {
          bad++;
        }
      }
    }
    result->decoded++;
    if (position != frameBytes[unit->frameNumber] || unit->fullLength != frameBytes[unit->frameNumber]) {
      result->wrongLength++;
    }
    if (bad > 0) {
      result->corrupt++;
    }
    LiCompleteVideoFrame(handle, DR_OK);
  }
}

// A stream of the frames below between an app that asks for appPacketSize and a host that sends hostSize, with the
// pattern in the first (lastBlockOnly false) or in the last block of every frame after the keyframe
static const int FRAME_SIZES[] = {200000, 400000, 250000, 600000, 1000, 400000, 30000};
#define FRAME_COUNT ((int)(sizeof(FRAME_SIZES) / sizeof(FRAME_SIZES[0])))

static RESULT stream(int appPacketSize, int hostSize, PATTERN pattern, bool lastBlockOnly) {
  RESULT result;
  memset(&result, 0, sizeof(result));
  hostPacketSize = hostSize;
  wireCount = 0;
  sequence = 1000;
  for (int f = 1; f <= FRAME_COUNT; f++) {
    sendFrame((uint32_t)f, FRAME_SIZES[f - 1], f == 1 ? 2 : 1);
  }
  StreamConfig.packetSize = appPacketSize;
  RemoteAddr.ss_family = AF_INET;
  initializeVideoDepacketizer(appPacketSize);
  RtpvInitializeQueue(&rtpQueue);
  int receiveSize = StreamConfig.packetSize + MAX_RTP_HEADER_SIZE;
  bool dropInBlock = false;
  for (int i = 0; i < wireCount; i++) {
    WIRE_PACKET* packet = &wire[i];
    PNV_VIDEO_PACKET nv = (PNV_VIDEO_PACKET)(packet->data + 16);
    if (packet->index == 0) {
      // The pattern hits the chosen block of each frame after the keyframe, but only where the parity of the block can
      // repair it: more losses lose the frame, which is not what this test is about
      int lost, lostData;
      countLosses(pattern, packet->dataShards, packet->parityShards, &lost, &lostData);
      bool inBlock = lastBlockOnly ? packet->block == packet->lastBlock : packet->block == 0;
      dropInBlock = nv->frameIndex > 1 && inBlock && lost > 0 && lost <= packet->parityShards;
      if (dropInBlock && lostData > 0) {
        result.expectedRepairs++;
      }
    }
    if (dropInBlock && isLost(pattern, packet->index, packet->dataShards)) {
      result.droppedPackets++;
      continue;
    }
    // The receive thread of VideoStream.c: one buffer of the packet size of the app with the queue entry behind it,
    // with other bytes behind the packet
    char* buffer = malloc((size_t)receiveSize + sizeof(RTPV_QUEUE_ENTRY));
    memset(buffer, 0xa5, (size_t)receiveSize);
    memcpy(buffer, packet->data, (size_t)packet->length);
    PRTP_PACKET rtp = (PRTP_PACKET)buffer;
    rtp->sequenceNumber = BE16(rtp->sequenceNumber);
    rtp->timestamp = BE32(rtp->timestamp);
    rtp->ssrc = BE32(rtp->ssrc);
    if (RtpvAddPacket(&rtpQueue, rtp, packet->length, (PRTPV_QUEUE_ENTRY)&buffer[receiveSize]) != RTPF_RET_QUEUED) {
      free(buffer);
    }
    takeFrames(&result);
  }
  result.repairedBlocks = (int)rtpQueue.statRecoveredBlocks;
  result.repairFailures = (int)rtpQueue.statRecoveryFailures;
  RtpvCleanupQueue(&rtpQueue);
  destroyVideoDepacketizer();
  return result;
}

static void check(int appPacketSize, int hostSize) {
  for (PATTERN pattern = NONE; pattern <= MIXED5; pattern++) {
    for (int last = 0; last <= 1; last++) {
      RESULT result = stream(appPacketSize, hostSize, pattern, last == 1);
      if (result.decoded != FRAME_COUNT || result.corrupt != 0 || result.wrongLength != 0 || result.repairFailures != 0 ||
          result.repairedBlocks != result.expectedRepairs) {
        printf("  # app %d, host %d%s, %s in the %s block: %d of %d frames decoded, %d corrupt, %d of the wrong length, "
               "%d of %d blocks repaired, %d repairs failed\n", appPacketSize, hostSize,
               shortLastPacket ? " (last packet unpadded)" : "", patternNames[pattern],
               last ? "last" : "first", result.decoded, FRAME_COUNT, result.corrupt, result.wrongLength,
               result.repairedBlocks, result.expectedRepairs, result.repairFailures);
      }
      CHECK_EQ_INT(result.decoded, FRAME_COUNT);
      CHECK_EQ_INT(result.corrupt, 0);
      CHECK_EQ_INT(result.wrongLength, 0);
      CHECK_EQ_INT(result.repairFailures, 0);
      // Every block that lost data packets was repaired, in most of the frames after the keyframe (a lost parity packet
      // needs no repair), so that the check of the frames above covers repaired frames
      CHECK_EQ_INT(result.repairedBlocks, result.expectedRepairs);
      bool repairs = pattern != NONE && pattern != PARITY;
      CHECK(repairs ? result.expectedRepairs >= FRAME_COUNT - 3 : result.expectedRepairs == 0);
      CHECK(pattern == NONE ? result.droppedPackets == 0 : result.droppedPackets >= FRAME_COUNT - 3);
    }
  }
}

static void test_a_limit_of_1024_with_the_1392_of_the_app(void) {
  check(1392, 1024);
}

static void test_an_app_that_asks_for_1456_from_a_host_that_sends_1392(void) {
  check(1456, 1392);
}

static void test_an_app_that_asks_for_1456_from_a_host_that_sends_1000(void) {
  check(1456, 1000);
}

static void test_the_same_size_on_both_sides_repairs_as_upstream(void) {
  check(1392, 1392);
}

// The repair takes the size of the shards from the longest packet of the block, not from the last data packet
static void test_a_host_that_sends_the_last_packet_of_a_frame_without_its_padding(void) {
  shortLastPacket = true;
  check(1392, 1024);
  check(1456, 1392);
  check(1456, 1000);
  check(1392, 1392);
  shortLastPacket = false;
}

int main(void) {
  reed_solomon_init();
  RUN_TEST("a Packet Size Limit of 1024 (app 1392): every repaired frame holds what was sent",
           test_a_limit_of_1024_with_the_1392_of_the_app);
  RUN_TEST("app 1456, host 1392: every repaired frame holds what was sent", test_an_app_that_asks_for_1456_from_a_host_that_sends_1392);
  RUN_TEST("app 1456, host 1000 (not a multiple of 16): every repaired frame holds what was sent",
           test_an_app_that_asks_for_1456_from_a_host_that_sends_1000);
  RUN_TEST("app and host 1392: the repair is the one of upstream, every frame as sent", test_the_same_size_on_both_sides_repairs_as_upstream);
  RUN_TEST("the four pairs from a host that sends the last data packet of a frame without its padding: every repaired "
           "frame holds what was sent", test_a_host_that_sends_the_last_packet_of_a_frame_without_its_padding);
  free(wire);
  return test_summary();
}
