// Checks in which order and with which losses the packets of a frame may arrive at the video queue of moonlight-common-c
// (moonlight-common-c/src/RtpVideoQueue.c) with the repair of lost packets (FEC). Since 2.3.11 queuePacket() takes a
// packet that is newer than every other one of its block without a look through the list, also after a gap (a local
// change of Moonlight Plus); before, one lost packet sent every later packet of the block through the whole list. The
// answers of the queue must stay the same: a duplicate is refused, a packet that comes after a newer one ends the
// prediction of lost frames (receivedOosData), and a frame is handed on once, as it was sent, as soon as enough of its
// packets are there.
//
// The test says what the queue has to do in a few lines without a list (expect()) and compares every answer with it,
// in named cases (the first packet lost, duplicates, a late packet, the wrap of the sequence numbers at 65535, a block of
// 255 packets, the parity packets first) and in random orders. The frames have one block each (frames of several blocks:
// fec_host_packet_size_test.c) with parity packets made by reed_solomon_encode(), which fec_repair_test.c compares with
// the parity packets of the host, and the queue gets them the way the receive thread of VideoStream.c does.

#include "test_support_c.h"

#include "../../moonlight-common-c/src/RtpVideoQueue.c"
#include "../../moonlight-common-c/reedsolomon/rs.c"

#include <stdarg.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>

// What the other files of moonlight-common-c provide to the queue: a Sunshine host over IPv4 without video encryption,
// reference frame invalidation on unless a test turns it off
int AppVersionQuad[4] = {7, 1, 431, -1};
STREAM_CONFIGURATION StreamConfig;
CONNECTION_LISTENER_CALLBACKS ListenerCallbacks;
struct sockaddr_storage RemoteAddr;
uint32_t EncryptionFeaturesEnabled;
static bool rfiEnabled;
bool isReferenceFrameInvalidationEnabled(void) {
  return rfiEnabled;
}
void connectionSawFrame(uint32_t frameIndex) {
  (void)frameIndex;
}
void connectionSendFrameFecStatus(PSS_FRAME_FEC_STATUS fecStatus) {
  (void)fecStatus;
}
// How many frames the queue reported as lost while their packets still arrived: the prediction, which a late packet ends
static RTP_VIDEO_QUEUE queue;
static uint32_t predictedLosses;
void notifyFrameLost(unsigned int frameNumber, bool speculative) {
  predictedLosses += speculative && frameNumber == queue.currentFrameNumber;
}
uint64_t PltGetMillis(void) {
  static uint64_t millis;
  return ++millis;
}
uint64_t PltGetMicroseconds(void) {
  static uint64_t micros = 1000000;
  return micros += 40;
}
static void logMessage(const char* format, ...) {
  (void)format;
}

// A fixed sequence of random numbers, so that a failure shows up again
static uint32_t randomState = 1;
static unsigned int randomBelow(unsigned int limit) {
  randomState ^= randomState << 13;
  randomState ^= randomState >> 17;
  randomState ^= randomState << 5;
  return randomState % limit;
}

#define PACKET_HEADERS ((int)(sizeof(RTP_PACKET) + 4 + sizeof(NV_VIDEO_PACKET)))
#define PACKET_LENGTH (PACKET_HEADERS + 40)
#define MAX_PACKETS 255
// 20 seconds from frame to frame, so that the 5 minutes without a late packet that the prediction waits for pass
#define FRAME_TIMESTAMP (90 * 20000u)

typedef struct {
  uint32_t number;
  int dataPackets, parityPackets, percentage;
  uint16_t firstSequenceNumber;
  unsigned char packets[MAX_PACKETS][PACKET_LENGTH];
} FRAME;

// The frame that the packets belong to, and the one before it, of which packets can still arrive
static FRAME frames[2];
static uint32_t lastFrameNumber;
static uint16_t nextSequenceNumber;

static int packetsOf(const FRAME* frame) {
  return frame->dataPackets + frame->parityPackets;
}

static FRAME* sendFrame(int dataPackets, int percentage) {
  FRAME* frame = &frames[++lastFrameNumber % 2];
  unsigned char* shards[MAX_PACKETS];
  memset(frame, 0, sizeof(*frame));
  frame->number = lastFrameNumber;
  frame->dataPackets = dataPackets;
  frame->percentage = percentage;
  frame->parityPackets = (dataPackets * percentage + 99) / 100;
  frame->firstSequenceNumber = nextSequenceNumber;
  nextSequenceNumber = (uint16_t)(nextSequenceNumber + packetsOf(frame));
  for (int i = 0; i < packetsOf(frame); i++) {
    shards[i] = frame->packets[i];
    PNV_VIDEO_PACKET nvPacket = (PNV_VIDEO_PACKET)&shards[i][sizeof(RTP_PACKET) + 4];
    if (i < dataPackets) {
      nvPacket->flags = (uint8_t)(FLAG_CONTAINS_PIC_DATA | (i == 0 ? FLAG_SOF : 0) | (i == dataPackets - 1 ? FLAG_EOF : 0));
      for (int k = PACKET_HEADERS; k < PACKET_LENGTH; k++) {
        shards[i][k] = (unsigned char)randomBelow(256);
      }
    }
  }
  reed_solomon* rs = reed_solomon_new(dataPackets, frame->parityPackets);
  reed_solomon_encode(rs, shards, packetsOf(frame), PACKET_LENGTH);
  reed_solomon_release(rs);
  // The headers of every packet, those of the RTP packet in host byte order as the receive thread leaves them
  for (int i = 0; i < packetsOf(frame); i++) {
    PRTP_PACKET packet = (PRTP_PACKET)shards[i];
    PNV_VIDEO_PACKET nvPacket = (PNV_VIDEO_PACKET)&shards[i][sizeof(RTP_PACKET) + 4];
    packet->header = 0x80 | FLAG_EXTENSION;
    packet->sequenceNumber = (uint16_t)(frame->firstSequenceNumber + i);
    packet->timestamp = frame->number * FRAME_TIMESTAMP;
    nvPacket->frameIndex = LE32(frame->number);
    nvPacket->multiFecFlags = 0x10;
    nvPacket->fecInfo = LE32((uint32_t)dataPackets << 22 | (uint32_t)i << 12 | (uint32_t)percentage << 4);
  }
  return frame;
}

// What the queue handed to the depacketizer: complete frames only, their packets in order and as they were sent
static uint32_t completeFrames, wrongPackets;
static int nextDataPacket;
void queueRtpPacket(PRTPV_QUEUE_ENTRY entry) {
  const FRAME* frame = &frames[queue.currentFrameNumber % 2];
  const unsigned char* bytes = (const unsigned char*)entry->packet;
  if (entry->length != PACKET_LENGTH || entry->isParity || nextDataPacket >= frame->dataPackets ||
      entry->packet->sequenceNumber != (uint16_t)(frame->firstSequenceNumber + nextDataPacket) ||
      ((const NV_VIDEO_PACKET*)&bytes[sizeof(RTP_PACKET) + 4])->frameIndex != frame->number ||
      entry->presentationTimeMs != frame->number * FRAME_TIMESTAMP / 90 || entry->receiveTimeUs != queue.bufferFirstRecvTimeUs ||
      memcmp(&bytes[PACKET_HEADERS], &frame->packets[nextDataPacket][PACKET_HEADERS], PACKET_LENGTH - PACKET_HEADERS) != 0) {
    wrongPackets++;
  }
  if (++nextDataPacket == frame->dataPackets) {
    completeFrames++;
    nextDataPacket = 0;
  }
  free(entry->packet);
}

// What the queue has to know after each packet, without its list: which packets of the current frame arrived
static struct {
  uint32_t frame;
  bool arrived[MAX_PACKETS];
  int count, newest;
  bool complete, late, predicted;
  uint32_t lateTimeMs, completeFrames, predictedLosses;
} expected;

// Whether the queue has to take this packet
static bool expect(const FRAME* frame, int index) {
  const uint32_t timeMs = frame->number * FRAME_TIMESTAMP / 90;
  if (frame->number > expected.frame) {
    // The frame before stays incomplete if it isn't complete by now
    expected.frame = frame->number;
    memset(expected.arrived, 0, sizeof(expected.arrived));
    expected.count = 0;
    expected.newest = -1;
    expected.complete = false;
    expected.predicted = false;
  }
  if (frame->number < expected.frame || expected.complete || expected.arrived[index]) {
    return false;
  }
  if (index < expected.newest) {
    expected.late = true;
    expected.lateTimeMs = timeMs;
  } else {
    expected.newest = index;
    if (expected.late && timeMs > expected.lateTimeMs + 5 * 60 * 1000) {
      expected.late = false;
    }
  }
  expected.arrived[index] = true;
  if (++expected.count == frame->dataPackets) {
    expected.complete = true;
    expected.completeFrames++;
  } else if (rfiEnabled && !expected.late && !expected.predicted && expected.newest + 1 - expected.count > frame->parityPackets) {
    // Without late packets, a frame that misses more packets than it has parity packets counts as lost at once
    expected.predicted = true;
    expected.predictedLosses++;
  }
  return true;
}

static int packetsFed, wrongAnswers;

// A packet arrives, in a buffer of the size of the app with the queue entry behind it as in VideoStream.c
static bool arrive(const FRAME* frame, int index) {
  const int receiveSize = StreamConfig.packetSize + MAX_RTP_HEADER_SIZE;
  char* buffer = malloc((size_t)receiveSize + sizeof(RTPV_QUEUE_ENTRY));
  memcpy(buffer, frame->packets[index], PACKET_LENGTH);
  const bool taken = RtpvAddPacket(&queue, (PRTP_PACKET)buffer, PACKET_LENGTH, (PRTPV_QUEUE_ENTRY)&buffer[receiveSize]) == RTPF_RET_QUEUED;
  if (!taken) {
    free(buffer);
  }
  packetsFed++;
  const bool right = expect(frame, index) == taken && queue.receivedOosData == expected.late &&
      predictedLosses == expected.predictedLosses &&
      completeFrames == expected.completeFrames && nextDataPacket == 0 && wrongPackets == 0 &&
      (int)queue.pendingFecBlockList.count == (expected.complete ? 0 : expected.count) &&
      (expected.complete || (int)queue.missingPackets == expected.newest + 1 - expected.count);
  if (!right && wrongAnswers++ < 5) {
    printf("  # frame %u (%d+%d packets from %d), packet %d: %s, %d of %d missing before the newest, late packets %s, "
           "%u of %u losses predicted, %u of %u frames complete, %u wrong packets\n", frame->number, frame->dataPackets,
           frame->parityPackets, frame->firstSequenceNumber, index, taken ? "taken" : "refused", (int)queue.missingPackets,
           expected.newest + 1 - expected.count, queue.receivedOosData ? "seen" : "not seen", predictedLosses,
           expected.predictedLosses, completeFrames, expected.completeFrames, wrongPackets);
  }
  return taken;
}

// A stream whose next frame starts with this sequence number. It starts at 0 as that of the host does, and since the queue
// refuses a packet whose number is more than half of the 65536 numbers ahead, frames of one packet lead there.
static void startQueue(uint16_t firstSequenceNumber) {
  ListenerCallbacks.logMessage = logMessage;
  rfiEnabled = true;
  RemoteAddr.ss_family = AF_INET;
  StreamConfig.packetSize = PACKET_LENGTH - MAX_RTP_HEADER_SIZE;
  RtpvInitializeQueue(&queue);
  memset(&expected, 0, sizeof(expected));
  completeFrames = wrongPackets = lastFrameNumber = predictedLosses = 0;
  nextDataPacket = packetsFed = wrongAnswers = 0;
  for (int number = 0; number < firstSequenceNumber; number += 20000) {
    nextSequenceNumber = (uint16_t)number;
    CHECK(arrive(sendFrame(1, 100), 0));
  }
  nextSequenceNumber = firstSequenceNumber;
  completeFrames = expected.completeFrames = 0;
}

static void endQueue(void) {
  CHECK_EQ_INT(wrongAnswers, 0);
  RtpvCleanupQueue(&queue);
}

// The packets of a frame from `from` up to `to` arrive in order
static void arriveInOrder(const FRAME* frame, int from, int to) {
  for (int i = from; i <= to; i++) {
    arrive(frame, i);
  }
}

static void test_each_single_loss_at_each_place(void) {
  startQueue(100);
  for (int lost = 0; lost < 24; lost++) {
    const FRAME* frame = sendFrame(20, 20);
    arriveInOrder(frame, 0, lost - 1);
    arriveInOrder(frame, lost + 1, 23);
    CHECK_EQ_INT(completeFrames, lost + 1);
    // A gap is no late packet: the prediction of lost frames goes on
    CHECK(!queue.receivedOosData);
  }
  CHECK_EQ_INT(queue.statRecoveredBlocks, 20);
  CHECK_EQ_INT(queue.statRecoveryFailures, 0);
  endQueue();
}

static void test_duplicates_after_a_gap(void) {
  startQueue(100);
  const FRAME* frame = sendFrame(20, 20);
  arriveInOrder(frame, 0, 4);
  arriveInOrder(frame, 6, 9);
  CHECK(!arrive(frame, 9));   // the newest packet
  CHECK(!arrive(frame, 6));   // the first one after the gap
  CHECK(!arrive(frame, 2));   // one before the gap
  CHECK_EQ_INT(queue.missingPackets, 1);
  CHECK_EQ_INT(queue.receivedDataPackets, 9);
  arriveInOrder(frame, 10, 19);
  CHECK(!arrive(frame, 19));
  CHECK_EQ_INT(completeFrames, 0);
  CHECK(arrive(frame, 20));
  CHECK_EQ_INT(completeFrames, 1);
  CHECK(!arrive(frame, 20));  // of a frame that is complete
  CHECK(!queue.receivedOosData);
  // The same when the block starts with the gap
  frame = sendFrame(20, 20);
  arriveInOrder(frame, 1, 3);
  CHECK(!arrive(frame, 3));
  CHECK(!arrive(frame, 1));
  arriveInOrder(frame, 4, 20);
  CHECK_EQ_INT(completeFrames, 2);
  endQueue();
}

static void test_a_late_packet_ends_the_prediction_of_lost_frames(void) {
  startQueue(100);
  const FRAME* frame = sendFrame(20, 20);
  arriveInOrder(frame, 0, 4);
  arriveInOrder(frame, 7, 12);
  CHECK(!queue.receivedOosData);
  CHECK(arrive(frame, 6));
  CHECK(queue.receivedOosData);
  CHECK(!arrive(frame, 6));
  // Packet 5 never comes, so the first parity packet completes the frame
  arriveInOrder(frame, 13, 20);
  CHECK_EQ_INT(completeFrames, 1);
  CHECK_EQ_INT(queue.statRecoveredPackets, 1);
  // Five minutes without a late packet, although each frame loses one, bring the prediction back
  for (int i = 0; i < 16; i++) {
    CHECK(queue.receivedOosData);
    frame = sendFrame(20, 20);
    arriveInOrder(frame, 1, 20);
  }
  CHECK(!queue.receivedOosData);
  CHECK_EQ_INT(completeFrames, 17);
  endQueue();
}

static void test_a_gap_at_the_wrap_of_the_sequence_numbers(void) {
  // A frame of 24 packets that starts with each number from 65512 to 65535 and loses each packet in turn, and after it
  // one without a loss
  for (int start = 65512; start <= 65535; start++) {
    for (int lost = 0; lost < 24; lost++) {
      startQueue((uint16_t)start);
      const FRAME* frame = sendFrame(20, 20);
      arriveInOrder(frame, 0, lost - 1);
      arriveInOrder(frame, lost + 1, 23);
      CHECK_EQ_INT(completeFrames, 1);
      arriveInOrder(sendFrame(20, 20), 0, 23);
      CHECK_EQ_INT(completeFrames, 2);
      CHECK(!queue.receivedOosData);
      endQueue();
      // The same frame when the packet isn't lost but comes one packet late: number 65535 after number 0 is late, too.
      // The first parity packet completes the frame without the last data packet.
      startQueue((uint16_t)start);
      frame = sendFrame(20, 20);
      arriveInOrder(frame, 0, lost - 1);
      arriveInOrder(frame, lost + 1, lost < 23 ? lost + 1 : 0);
      arrive(frame, lost);
      arriveInOrder(frame, lost + 2, 23);
      CHECK_EQ_INT(completeFrames, 1);
      CHECK(queue.receivedOosData == (lost < 19));
      endQueue();
    }
  }
}

static void test_a_block_of_255_packets(void) {
  startQueue(65400);
  // 242 data and 13 parity packets, of which as many get lost as the parity can repair, one more in the third frame, and
  // none of the data packets in the last one
  const FRAME* frame = sendFrame(242, 5);
  CHECK_EQ_INT(packetsOf(frame), 255);
  for (int i = 0; i < 255; i++) {
    if (i % 19 != 0 || i > 230) {
      arrive(frame, i);
    }
  }
  CHECK_EQ_INT(completeFrames, 1);
  CHECK_EQ_INT(queue.statRecoveredPackets, 13);
  frame = sendFrame(242, 5);
  arriveInOrder(frame, 13, 254);
  CHECK_EQ_INT(completeFrames, 2);
  frame = sendFrame(242, 5);
  arriveInOrder(frame, 14, 254);
  CHECK_EQ_INT(completeFrames, 2);
  frame = sendFrame(242, 5);
  arriveInOrder(frame, 0, 241);
  CHECK_EQ_INT(completeFrames, 3);
  endQueue();
}

static void test_the_parity_packets_first(void) {
  startQueue(100);
  const FRAME* frame = sendFrame(20, 20);
  arriveInOrder(frame, 20, 23);
  CHECK(!queue.receivedOosData);
  arriveInOrder(frame, 4, 19);
  CHECK(queue.receivedOosData);
  CHECK_EQ_INT(completeFrames, 1);
  CHECK_EQ_INT(queue.statRecoveredPackets, 4);
  // A block of parity packets alone: one of two packets is enough
  frame = sendFrame(1, 100);
  CHECK(arrive(frame, 1));
  CHECK_EQ_INT(completeFrames, 2);
  endQueue();
}

// A parity packet that arrives damaged, in the byte that repairs the flags of a packet: the repair fails its check, more
// parity packets don't help, and the frame isn't handed on, but the next one is
static void test_a_damaged_parity_packet(void) {
  startQueue(100);
  FRAME* frame = sendFrame(20, 20);
  const int flags = (int)sizeof(RTP_PACKET) + 4 + (int)offsetof(NV_VIDEO_PACKET, flags);
  frame->packets[20][flags] ^= 0x55;
  arriveInOrder(frame, 1, 9);
  arriveInOrder(frame, 11, 19);
  CHECK_EQ_INT(wrongAnswers, 0);
  for (int i = 20; i < 24; i++) {
    const int receiveSize = StreamConfig.packetSize + MAX_RTP_HEADER_SIZE;
    char* buffer = malloc((size_t)receiveSize + sizeof(RTPV_QUEUE_ENTRY));
    memcpy(buffer, frame->packets[i], PACKET_LENGTH);
    CHECK_EQ_INT(RtpvAddPacket(&queue, (PRTP_PACKET)buffer, PACKET_LENGTH, (PRTPV_QUEUE_ENTRY)&buffer[receiveSize]), RTPF_RET_QUEUED);
    CHECK_EQ_INT(queue.statRecoveryFailures, i == 20 ? 0 : 1);
  }
  CHECK_EQ_INT(completeFrames, 0);
  CHECK(!queue.receivedOosData);
  frame = sendFrame(20, 20);
  arriveInOrder(frame, 1, 20);
  CHECK_EQ_INT(completeFrames, 1);
  CHECK_EQ_INT(queue.statRecoveryFailures, 1);
  endQueue();
}

static void swap(int* order, int a, int b) {
  const int index = order[a];
  order[a] = order[b];
  order[b] = index;
}

static void test_random_losses_orders_and_duplicates(void) {
  startQueue(60000);
  int duplicates = 0, lateFromTheFrameBefore[2] = {0, 0};
  int held[MAX_PACKETS], heldCount = 0;
  for (int f = 0; f < 1500; f++) {
    const FRAME* before = f == 0 ? NULL : &frames[lastFrameNumber % 2];
    int percentage = randomBelow(3) == 0 ? 5 : 5 + (int)randomBelow(60);
    int dataPackets = randomBelow(12) == 0 ? 25500 / (100 + percentage) - (int)randomBelow(3) : 1 + (int)randomBelow(40);
    const FRAME* frame = sendFrame(dataPackets, percentage);
    const int packets = packetsOf(frame), parity = frame->parityPackets;
    // Stretches of 40 frames whose own packets keep their order (few packets of the frame before still come late) let the
    // prediction of lost frames come back
    const bool calm = f / 40 % 2 == 0;
    // Without reference frame invalidation, the default of the app, the queue may predict nothing
    rfiEnabled = f % 3 != 0;
    bool lost[MAX_PACKETS] = {false};
    const int losses = (int)randomBelow(6), burst = 1 + (int)randomBelow((unsigned int)parity + 1);
    for (int i = 0; i < packets; i++) {
      lost[i] = losses == 0 ? randomBelow(100) < 5 : losses == 1 ? i < burst : losses == 2 ? i >= dataPackets - burst && i < dataPackets :
          losses == 3 ? randomBelow(100) < 25 : false;
    }
    int order[MAX_PACKETS], count = 0;
    for (int i = 0; i < packets; i++) {
      if (!lost[i]) {
        order[count++] = i;
      }
    }
    const int kind = calm ? 0 : (int)randomBelow(5);
    if (kind == 1) {
      for (int k = 0; k + 1 < count; k += 2 + (int)randomBelow(8)) {
        swap(order, k, k + 1);
      }
    } else if (kind == 2) {
      for (int k = count - 1; k > 0; k--) {
        swap(order, k, (int)randomBelow((unsigned int)k + 1));
      }
    } else if (kind == 3) {
      // The parity packets first
      count = 0;
      for (int k = 0; k < packets; k++) {
        const int i = (k + dataPackets) % packets;
        if (!lost[i]) {
          order[count++] = i;
        }
      }
    }
    for (int k = 0; k < count; k++) {
      // A packet of the frame before, which the queue still takes as long as no packet of this frame came
      if (heldCount > 0 && randomBelow(4) == 0) {
        lateFromTheFrameBefore[arrive(before, held[--heldCount])]++;
      }
      arrive(frame, order[k]);
      if (randomBelow(10) == 0) {
        CHECK(!arrive(frame, order[randomBelow(4) == 0 ? k : (int)randomBelow((unsigned int)k + 1)]));
        duplicates++;
      }
    }
    // Some of the lost packets are only late, and come while the next frame arrives
    heldCount = 0;
    for (int i = 0; i < packets; i++) {
      if (lost[i] && randomBelow(3) == 0) {
        held[heldCount++] = i;
      }
    }
  }
  // Every kind of answer was asked for often enough
  CHECK(packetsFed > 30000);
  CHECK(duplicates > 2000);
  CHECK(lateFromTheFrameBefore[false] > 200 && lateFromTheFrameBefore[true] > 20);
  CHECK(completeFrames > 1000 && completeFrames < 1450);
  CHECK(queue.statRecoveredBlocks > 400);
  CHECK_EQ_INT(queue.statRecoveryFailures, 0);
  CHECK(predictedLosses > 20);
  endQueue();
}

int main(void) {
  RUN_TEST("a frame of 20 data and 4 parity packets comes complete with each packet lost in turn, also the first",
           test_each_single_loss_at_each_place);
  RUN_TEST("duplicates after a gap are refused, of the newest packet and of older ones", test_duplicates_after_a_gap);
  RUN_TEST("a late packet is taken and ends the prediction of lost frames, a gap alone doesn't",
           test_a_late_packet_ends_the_prediction_of_lost_frames);
  RUN_TEST("a gap and a late packet at each place around the wrap of the sequence numbers at 65535",
           test_a_gap_at_the_wrap_of_the_sequence_numbers);
  RUN_TEST("a block of 255 packets with as many losses as its parity repairs, and with one more", test_a_block_of_255_packets);
  RUN_TEST("the parity packets of a block before its data packets", test_the_parity_packets_first);
  RUN_TEST("a damaged parity packet loses its frame, not the next one", test_a_damaged_parity_packet);
  RUN_TEST("random losses, orders and duplicates get the answers of the rules", test_random_losses_orders_and_duplicates);
  return test_summary();
}
