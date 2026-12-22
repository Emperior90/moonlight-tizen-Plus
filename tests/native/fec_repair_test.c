// Checks the repair of lost packets (FEC) in moonlight-common-c/reedsolomon/rs.c. Since 2.3.11 it solves a system of the
// lost data packets alone, instead of inverting a matrix with a row for every data packet of the block, and adds up 16
// and more packets four bytes at once (local changes of Moonlight Plus): every repaired packet must hold the bytes that
// were sent.
//
// The parity packets come from the test itself, so that it doesn't trust rs.c for what it expects: a multiplication in
// GF(256) with the polynomial 0x11d, bit by bit, and the matrix of Sunshine and GeForce Experience, in which parity
// packet j is the sum of inverse((parity packets + i) ^ j) * data packet i. The sound has a matrix of its own, which
// rtp_audio_queue_test.c checks with the audio queue.
//
// Every packet is an allocation of exactly its size (behind 0 to 3 bytes that move it off a multiple of 4), so that the
// address sanitizer reports any read or write behind a packet. A lost packet starts with other bytes, as the buffer of
// the video queue does, and the packets that arrived must stay as they are.

#include "test_support_c.h"

#include <stdint.h>
#include <stdlib.h>
#include <string.h>

// The allocations of rs.c, of which the test can let one fail
static int failingAllocation = -1;
static void* testMalloc(size_t size) {
  return failingAllocation >= 0 && failingAllocation-- == 0 ? NULL : malloc(size);
}
static void* testCalloc(size_t count, size_t size) {
  return failingAllocation >= 0 && failingAllocation-- == 0 ? NULL : calloc(count, size);
}
#define malloc(size) testMalloc(size)
#define calloc(count, size) testCalloc(count, size)
#include "../../moonlight-common-c/reedsolomon/rs.c"
#undef malloc
#undef calloc

#define MAX_PACKETS 255
#define LOST_BYTE 0xa5

static unsigned char products[256][256], inverses[256];

static unsigned char multiply(unsigned int a, unsigned int b) {
  unsigned int product = 0;
  for (int bit = 0; bit < 8; bit++) {
    if (b >> bit & 1) {
      product ^= a;
    }
    a = (a << 1) ^ (a & 0x80 ? 0x11d : 0);
  }
  return (unsigned char)product;
}

static void startField(void) {
  for (unsigned int a = 0; a < 256; a++) {
    for (unsigned int b = 0; b < 256; b++) {
      products[a][b] = multiply(a, b);
      if (products[a][b] == 1) {
        inverses[a] = (unsigned char)b;
      }
    }
  }
}

// A fixed sequence of random numbers, so that a failure shows up again
static uint32_t randomState = 1;
static unsigned int randomBelow(unsigned int limit) {
  randomState ^= randomState << 13;
  randomState ^= randomState >> 17;
  randomState ^= randomState << 5;
  return randomState % limit;
}

// One block as the host sends it, and the copy that arrives
typedef struct {
  int dataPackets, parityPackets, size, offset;
  unsigned char* sent[MAX_PACKETS];
  unsigned char* buffers[MAX_PACKETS];
  unsigned char* arrived[MAX_PACKETS];
  unsigned char lost[MAX_PACKETS];
} BLOCK;
static BLOCK block;

static int packetsOf(const BLOCK* b) {
  return b->dataPackets + b->parityPackets;
}

static void freeBlock(void) {
  for (int i = 0; i < packetsOf(&block); i++) {
    free(block.sent[i]);
    free(block.buffers[i]);
  }
  memset(&block, 0, sizeof(block));
}

static void sendBlock(int dataPackets, int parityPackets, int size, int offset) {
  freeBlock();
  block.dataPackets = dataPackets;
  block.parityPackets = parityPackets;
  block.size = size;
  block.offset = offset;
  for (int i = 0; i < packetsOf(&block); i++) {
    block.sent[i] = calloc(1, (size_t)size);
    block.buffers[i] = malloc((size_t)(offset + size));
    block.arrived[i] = block.buffers[i] + offset;
    for (int k = 0; i < dataPackets && k < size; k++) {
      block.sent[i][k] = (unsigned char)randomBelow(256);
    }
  }
  for (int j = 0; j < parityPackets; j++) {
    for (int i = 0; i < dataPackets; i++) {
      const unsigned char* product = products[inverses[(parityPackets + i) ^ j]];
      for (int k = 0; k < size; k++) {
        block.sent[dataPackets + j][k] ^= product[block.sent[i][k]];
      }
    }
  }
}

static int lostDataPackets(void) {
  int count = 0;
  for (int i = 0; i < block.dataPackets; i++) {
    count += block.lost[i];
  }
  return count;
}

static int arrivedParityPackets(void) {
  int count = 0;
  for (int j = 0; j < block.parityPackets; j++) {
    count += !block.lost[block.dataPackets + j];
  }
  return count;
}

// Lets the packets of block.lost get lost and repairs the block, and returns whether everything is as it has to be: with
// enough parity packets every data packet as it was sent, otherwise -1 and no buffer touched; the lost parity packets
// aren't repaired (the app doesn't need them), and the packets that arrived and the marks stay as they are
static bool repairs(void) {
  const int packets = packetsOf(&block);
  unsigned char marks[MAX_PACKETS];
  memcpy(marks, block.lost, (size_t)packets);
  for (int i = 0; i < packets; i++) {
    memset(block.buffers[i], 0x5a, (size_t)block.offset);
    if (block.lost[i]) {
      memset(block.arrived[i], LOST_BYTE, (size_t)block.size);
    } else {
      memcpy(block.arrived[i], block.sent[i], (size_t)block.size);
    }
  }
  reed_solomon* rs = reed_solomon_new(block.dataPackets, block.parityPackets);
  if (rs == NULL) {
    return false;
  }
  const int result = reed_solomon_reconstruct(rs, block.arrived, marks, packets, block.size);
  reed_solomon_release(rs);

  const bool repairable = lostDataPackets() <= arrivedParityPackets();
  bool right = result == (repairable ? 0 : -1) && memcmp(marks, block.lost, (size_t)packets) == 0;
  for (int i = 0; right && i < packets; i++) {
    if (block.lost[i] && (i >= block.dataPackets || !repairable)) {
      for (int k = 0; k < block.size; k++) {
        right = right && block.arrived[i][k] == LOST_BYTE;
      }
    } else {
      right = memcmp(block.arrived[i], block.sent[i], (size_t)block.size) == 0;
    }
    for (int k = 0; k < block.offset; k++) {
      right = right && block.buffers[i][k] == 0x5a;
    }
  }
  if (!right) {
    printf("  # %d+%d packets of %d bytes (%d off a multiple of 4), %d data packets lost, %d parity packets arrived: "
           "returned %d\n", block.dataPackets, block.parityPackets, block.size, block.offset, lostDataPackets(),
           arrivedParityPackets(), result);
  }
  return right;
}

static void loseNothing(void) {
  memset(block.lost, 0, sizeof(block.lost));
}

// Loses `count` more packets of the first `among` packets of the block, at random
static void loseRandom(int count, int among) {
  while (count > 0) {
    int i = (int)randomBelow((unsigned int)among);
    if (!block.lost[i]) {
      block.lost[i] = 1;
      count--;
    }
  }
}

static void test_every_combination_of_lost_packets_up_to_11_packets(void) {
  int combinations = 0, repairable = 0, wrong = 0;
  for (int packets = 2; packets <= 11; packets++) {
    for (int dataPackets = 1; dataPackets < packets; dataPackets++) {
      sendBlock(dataPackets, packets - dataPackets, 13, packets % 4);
      for (int losses = 0; losses < 1 << packets; losses++) {
        for (int i = 0; i < packets; i++) {
          block.lost[i] = losses >> i & 1;
        }
        combinations++;
        repairable += lostDataPackets() <= arrivedParityPackets();
        wrong += !repairs();
      }
    }
  }
  CHECK_EQ_INT(wrong, 0);
  CHECK_EQ_INT(combinations, 36868);
  CHECK_EQ_INT(repairable, 20470);
}

// The shapes of a block: 5 % parity at 4K60 and about 140 Mbps (200+10), the largest blocks at 5 and 20 % (242+13,
// 212+43), as much parity as data, and the outermost ones
static const int SHAPES[][2] = {{200, 10}, {242, 13}, {212, 43}, {60, 3}, {127, 127}, {128, 127}, {127, 128}, {254, 1}, {1, 254}, {4, 2}, {1, 2}};
#define SHAPE_COUNT ((int)(sizeof(SHAPES) / sizeof(SHAPES[0])))

static void test_the_shapes_of_a_stream_up_to_the_limit_of_the_parity(void) {
  int wrong = 0;
  for (int s = 0; s < SHAPE_COUNT; s++) {
    const int dataPackets = SHAPES[s][0], parityPackets = SHAPES[s][1];
    const int most = dataPackets < parityPackets ? dataPackets : parityPackets;
    // Packets of the size of a stream, and small ones for the shapes that lose more than 13 packets
    sendBlock(dataPackets, parityPackets, most <= 13 ? 1408 : 66, 0);
    // As many data packets as the parity can repair: at the start of the block, in the middle, at its end, anywhere
    for (int start = 0; start < 4; start++) {
      loseNothing();
      if (start == 3) {
        loseRandom(most, dataPackets);
      } else {
        memset(&block.lost[start * (dataPackets - most) / 2], 1, (size_t)most);
      }
      wrong += !repairs();
      // One loss more, of a parity packet, is more than the rest can repair
      if (most == parityPackets) {
        block.lost[dataPackets + (int)randomBelow((unsigned int)parityPackets)] = 1;
        wrong += !repairs();
      }
    }
    // Every data packet lost, more than the parity of most shapes can repair
    loseNothing();
    memset(block.lost, 1, (size_t)dataPackets);
    wrong += !repairs();
    // Any losses among all packets
    for (int round = 0; round < 12; round++) {
      loseNothing();
      loseRandom(1 + (int)randomBelow((unsigned int)parityPackets), dataPackets + parityPackets);
      wrong += !repairs();
    }
  }
  CHECK_EQ_INT(wrong, 0);
}

static void test_each_single_loss_of_a_block_of_4k60(void) {
  int wrong = 0;
  sendBlock(200, 10, 68, 0);
  for (int i = 0; i < 210; i++) {
    loseNothing();
    block.lost[i] = 1;
    wrong += !repairs();
  }
  CHECK_EQ_INT(wrong, 0);
}

// The packets of the picture have 1408 bytes, 1362 with the Packet Size Limit of 1346 that the documentation of Sunshine
// gives for a VPN; those of the sound have any size and lie back to back, so also at odd addresses
static void test_every_size_and_every_address(void) {
  int wrong = 0;
  for (int offset = 0; offset < 4; offset++) {
    for (int size = 1; size <= 1540; size++) {
      // A block of the sound, whose packets rs.c adds up byte by byte, and the smallest one that it adds up four bytes at once
      sendBlock(4, 2, size, offset);
      loseRandom(1 + (int)randomBelow(2), 4);
      wrong += !repairs();
      sendBlock(17, 1, size, offset);
      loseRandom(1, 17);
      wrong += !repairs();
    }
    const int sizes[] = {255, 256, 257, 1024, 1362, 1408};
    for (int i = 0; i < 6; i++) {
      sendBlock(20, 6, sizes[i], offset);
      block.lost[0] = block.lost[19] = block.lost[21] = 1;
      wrong += !repairs();
    }
  }
  CHECK_EQ_INT(wrong, 0);
}

// reed_solomon_encode() builds the parity packets of the tests of the video queue (fec_host_packet_size_test.c,
// fec_queue_order_test.c), so it has to build those of the host
static void test_the_encoder_builds_the_parity_packets_of_the_host(void) {
  for (int s = 0; s < SHAPE_COUNT; s++) {
    sendBlock(SHAPES[s][0], SHAPES[s][1], 21, 0);
    int wrong = 0;
    for (int i = 0; i < packetsOf(&block); i++) {
      memcpy(block.arrived[i], block.sent[i], (size_t)block.size);
      if (i >= block.dataPackets) {
        memset(block.arrived[i], LOST_BYTE, (size_t)block.size);
      }
    }
    reed_solomon* rs = reed_solomon_new(block.dataPackets, block.parityPackets);
    CHECK_EQ_INT(reed_solomon_encode(rs, block.arrived, packetsOf(&block), block.size), 0);
    reed_solomon_release(rs);
    for (int i = 0; i < packetsOf(&block); i++) {
      wrong += memcmp(block.arrived[i], block.sent[i], (size_t)block.size) != 0;
    }
    CHECK_EQ_INT(wrong, 0);
  }
}

// What the header of a broken packet can ask for: the queue drops the frame when there is no codec for its shape
static void test_a_block_that_no_host_sends_has_no_codec(void) {
  const int refused[][2] = {{0, 1}, {1, 0}, {0, 0}, {-1, 2}, {2, -1}, {255, 1}, {1, 255}, {128, 128}, {1023, 1023}};
  for (int i = 0; i < (int)(sizeof(refused) / sizeof(refused[0])); i++) {
    CHECK(reed_solomon_new(refused[i][0], refused[i][1]) == NULL);
  }
  reed_solomon_release(NULL);
  // A codec repairs one block of its own shape
  sendBlock(4, 2, 16, 0);
  unsigned char marks[MAX_PACKETS] = {1};
  reed_solomon* rs = reed_solomon_new(4, 2);
  CHECK(rs != NULL);
  CHECK_EQ_INT(reed_solomon_reconstruct(rs, block.arrived, marks, 5, 16), -1);
  CHECK_EQ_INT(reed_solomon_reconstruct(rs, block.arrived, marks, 12, 16), -1);
  reed_solomon_release(rs);
}

static void test_a_failed_allocation_leaves_the_packets_as_they_are(void) {
  for (int failing = 0; failing < 2; failing++) {
    failingAllocation = failing;
    CHECK(reed_solomon_new(10, 3) == NULL);
    CHECK_EQ_INT(failingAllocation, -1);
  }
  sendBlock(10, 3, 100, 0);
  unsigned char marks[MAX_PACKETS] = {0, 1, 0, 0, 1};
  for (int i = 0; i < 13; i++) {
    memcpy(block.arrived[i], block.sent[i], 100);
  }
  memset(block.arrived[1], LOST_BYTE, 100);
  memset(block.arrived[4], LOST_BYTE, 100);
  reed_solomon* rs = reed_solomon_new(10, 3);
  failingAllocation = 0;
  CHECK_EQ_INT(reed_solomon_reconstruct(rs, block.arrived, marks, 13, 100), -1);
  CHECK_EQ_INT(failingAllocation, -1);
  for (int i = 0; i < 13; i++) {
    for (int k = 0; k < 100; k++) {
      CHECK_EQ_INT(block.arrived[i][k], marks[i] ? LOST_BYTE : block.sent[i][k]);
    }
  }
  // and the next repair works
  CHECK_EQ_INT(reed_solomon_reconstruct(rs, block.arrived, marks, 13, 100), 0);
  CHECK(memcmp(block.arrived[1], block.sent[1], 100) == 0 && memcmp(block.arrived[4], block.sent[4], 100) == 0);
  reed_solomon_release(rs);
}

int main(void) {
  startField();
  reed_solomon_init();
  RUN_TEST("every combination of lost packets in blocks of up to 11 packets is repaired, or refused beyond the parity",
           test_every_combination_of_lost_packets_up_to_11_packets);
  RUN_TEST("the shapes of a stream, up to 255 packets, are repaired up to the limit of their parity",
           test_the_shapes_of_a_stream_up_to_the_limit_of_the_parity);
  RUN_TEST("each single loss of a block of 200 data and 10 parity packets is repaired", test_each_single_loss_of_a_block_of_4k60);
  RUN_TEST("packets of every size at every address are repaired without touching the bytes around them",
           test_every_size_and_every_address);
  RUN_TEST("reed_solomon_encode() builds the parity packets of the host", test_the_encoder_builds_the_parity_packets_of_the_host);
  RUN_TEST("a block of more than 255 packets, or without data or parity packets, has no codec", test_a_block_that_no_host_sends_has_no_codec);
  RUN_TEST("a failed allocation refuses the repair and leaves the packets as they are", test_a_failed_allocation_leaves_the_packets_as_they_are);
  freeBlock();
  return test_summary();
}
