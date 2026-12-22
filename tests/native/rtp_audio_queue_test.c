// Checks the RTP audio queue of moonlight-common-c (moonlight-common-c/src/RtpAudioQueue.c), which puts the audio
// packets of the host back in order and repairs lost ones with the FEC packets of their block, with the fix of upstream
// 49c361a that Moonlight Plus took in 2.3.9: an audio packet without payload, a data packet of only the 12 bytes of the
// RTP header or an FEC packet of only the RTP header and the FEC header, is refused like a shorter one. It used to open
// an FEC block with shards of 0 bytes, so the next packet of that block with payload, whose size didn't match, turned the
// FEC of the audio off for the rest of the stream ("Audio block size mismatch", incompatibleServer), as for the old hosts
// whose audio packets vary in size.
//
// Since 2.3.11, whose repair in moonlight-common-c/reedsolomon/rs.c is new, it also loses every packet and every pair of
// packets of a block in turn and compares the sound that comes out with the sound that was sent. The host builds the FEC
// packets of the sound with a matrix of its own, not with the one of the picture (fec_repair_test.c), and
// RtpaInitializeQueue() hands it to the repair.
//
// The test includes RtpAudioQueue.c and the Reed-Solomon code it needs and feeds the queue packets the way AudioStream.c
// does (header fields already in host byte order). It reads the log lines of the queue from ListenerCallbacks.logMessage,
// where they arrive with LC_LOG, which run.sh gives this test with the other definitions of CMakeLists.txt.

#include "test_support_c.h"

#include "../../moonlight-common-c/src/RtpAudioQueue.c"
#include "../../moonlight-common-c/reedsolomon/rs.c"

#include <stdarg.h>
#include <stdlib.h>
#include <string.h>

// What the other files of moonlight-common-c provide to the queue: a Sunshine host (7.1.431), whose audio has FEC, and
// packets of 5 ms
int AppVersionQuad[4] = { 7, 1, 431, -1 };
int AudioPacketDuration = 5;
CONNECTION_LISTENER_CALLBACKS ListenerCallbacks;

static uint64_t fakeMillis = 1000;
uint64_t PltGetMillis(void) {
  return fakeMillis;
}

// The log of the client, which Limelog() hands each line as the argument of the format "%s" (LC_LOG, Platform.h)
static char clientLog[4096];
static void clientLogMessage(const char* format, ...) {
  char line[512];
  va_list args;
  va_start(args, format);
  vsnprintf(line, sizeof(line), format, args);
  va_end(args);
  strncat(clientLog, line, sizeof(clientLog) - strlen(clientLog) - 1);
}

#define PAYLOAD_SIZE 60
#define MAX_PAYLOAD_SIZE 961
#define SSRC 0x1234u

static RTP_AUDIO_QUEUE queue;

static void startQueue(void) {
  clientLog[0] = '\0';
  ListenerCallbacks.logMessage = clientLogMessage;
  RtpaInitializeQueue(&queue);
}

// An audio data packet with the sequence number and this payload
static int addSound(uint16_t sequenceNumber, const unsigned char* payload, int payloadSize) {
  unsigned char buffer[sizeof(RTP_PACKET) + MAX_PAYLOAD_SIZE];
  PRTP_PACKET packet = (PRTP_PACKET)buffer;
  memset(buffer, 0, sizeof(buffer));
  packet->header = 0x80;
  packet->packetType = RTP_PAYLOAD_TYPE_AUDIO;
  packet->sequenceNumber = sequenceNumber;
  packet->timestamp = 1000u + sequenceNumber * (uint32_t)AudioPacketDuration;
  packet->ssrc = SSRC;
  memcpy(buffer + sizeof(RTP_PACKET), payload, (size_t)payloadSize);
  return RtpaAddPacket(&queue, packet, (uint16_t)(sizeof(RTP_PACKET) + payloadSize));
}

// An audio data packet with payloadSize bytes of payload (0 for one without payload), whatever they hold
static int addData(uint16_t sequenceNumber, int payloadSize) {
  unsigned char payload[PAYLOAD_SIZE];
  memset(payload, (int)(sequenceNumber & 0xff), sizeof(payload));
  return addSound(sequenceNumber, payload, payloadSize);
}

// An FEC packet of the block that starts at baseSequenceNumber, with this payload
static int addFec(uint16_t baseSequenceNumber, uint8_t shardIndex, const unsigned char* payload, int payloadSize) {
  unsigned char buffer[sizeof(RTP_PACKET) + sizeof(AUDIO_FEC_HEADER) + MAX_PAYLOAD_SIZE];
  PRTP_PACKET packet = (PRTP_PACKET)buffer;
  PAUDIO_FEC_HEADER fecHeader = (PAUDIO_FEC_HEADER)(packet + 1);
  memset(buffer, 0, sizeof(buffer));
  packet->header = 0x80;
  packet->packetType = RTP_PAYLOAD_TYPE_FEC;
  packet->sequenceNumber = (uint16_t)(baseSequenceNumber + shardIndex);
  // The FEC header comes in network byte order, as the host sends it
  fecHeader->fecShardIndex = shardIndex;
  fecHeader->payloadType = RTP_PAYLOAD_TYPE_AUDIO;
  fecHeader->baseSequenceNumber = BE16(baseSequenceNumber);
  fecHeader->baseTimestamp = BE32(1000u + baseSequenceNumber * (uint32_t)AudioPacketDuration);
  fecHeader->ssrc = BE32(SSRC);
  memcpy(fecHeader + 1, payload, (size_t)payloadSize);
  return RtpaAddPacket(&queue, packet, (uint16_t)(sizeof(RTP_PACKET) + sizeof(AUDIO_FEC_HEADER) + payloadSize));
}

// The first packet starts the queue on the next FEC block (sequence numbers 4 to 7), as at the start of a stream; then
// the four packets of that block come in order and each is handed on at once
static void expectBlockInOrder(uint16_t baseSequenceNumber) {
  for (uint16_t i = 0; i < RTPA_DATA_SHARDS; i++) {
    CHECK_EQ_INT(addData((uint16_t)(baseSequenceNumber + i), PAYLOAD_SIZE), RTPQ_RET_HANDLE_NOW);
  }
}

static void AudioPacketsWithPayloadPassAsBefore(void) {
  startQueue();
  CHECK_EQ_INT(addData(0, PAYLOAD_SIZE), 0);
  expectBlockInOrder(4);
  expectBlockInOrder(8);
  CHECK(!queue.incompatibleServer);
  CHECK(strstr(clientLog, "too small") == NULL);
  RtpaCleanupQueue(&queue);
}

static void ADataPacketWithoutPayloadIsRefusedAndFecStaysOn(void) {
  startQueue();
  CHECK_EQ_INT(addData(0, PAYLOAD_SIZE), 0);
  // Only the RTP header, with the sequence number of the first packet of the block
  CHECK_EQ_INT(addData(4, 0), 0);
  CHECK(strstr(clientLog, "RTP audio data packet too small: 12") != NULL);
  expectBlockInOrder(4);
  expectBlockInOrder(8);
  CHECK(!queue.incompatibleServer);
  CHECK(strstr(clientLog, "Audio block size mismatch") == NULL);
  RtpaCleanupQueue(&queue);
}

static void AnFecPacketWithoutPayloadIsRefusedAndFecStaysOn(void) {
  startQueue();
  CHECK_EQ_INT(addData(0, PAYLOAD_SIZE), 0);
  // Only the RTP header and the FEC header of the block of sequence numbers 4 to 7
  CHECK_EQ_INT(addFec(4, 0, (const unsigned char*)"", 0), 0);
  CHECK(strstr(clientLog, "RTP audio FEC packet too small: 24") != NULL);
  expectBlockInOrder(4);
  expectBlockInOrder(8);
  CHECK(!queue.incompatibleServer);
  CHECK(strstr(clientLog, "Audio block size mismatch") == NULL);
  RtpaCleanupQueue(&queue);
}

// How the host makes the two FEC packets of a block of sound (stream.cpp of Sunshine): FEC packet j is the sum of
// AUDIO_MATRIX[j][i] * data packet i in GF(256) with the polynomial 0x11d, multiplied here bit by bit, without rs.c
static const unsigned char AUDIO_MATRIX[RTPA_FEC_SHARDS][RTPA_DATA_SHARDS] = {{0x77, 0x40, 0x38, 0x0e}, {0xc7, 0xa7, 0x0d, 0x6c}};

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

static unsigned char sound[RTPA_TOTAL_SHARDS][MAX_PAYLOAD_SIZE];

static void makeBlockOfSound(int payloadSize) {
  static uint32_t state = 1;
  for (int k = 0; k < payloadSize; k++) {
    sound[4][k] = sound[5][k] = 0;
    for (int i = 0; i < RTPA_DATA_SHARDS; i++) {
      state = state * 1103515245u + 12345u;
      sound[i][k] = (unsigned char)(state >> 16);
      sound[4][k] ^= multiply(AUDIO_MATRIX[0][i], sound[i][k]);
      sound[5][k] ^= multiply(AUDIO_MATRIX[1][i], sound[i][k]);
    }
  }
}

// Sends a block of sound of which the packets first and second get lost (0 to 3 data, 4 and 5 FEC; the same number twice
// for one packet), and checks that its four data packets come out once, in order, with their headers and their sound
static void expectSoundRepaired(uint16_t baseSequenceNumber, int payloadSize, int first, int second) {
  int next = 0, wrong = 0;
  makeBlockOfSound(payloadSize);
  for (int i = 0; i < RTPA_TOTAL_SHARDS; i++) {
    if (i == first || i == second) {
      continue;
    }
    const int result = i < RTPA_DATA_SHARDS ? addSound((uint16_t)(baseSequenceNumber + i), sound[i], payloadSize) :
        addFec(baseSequenceNumber, (uint8_t)(i - RTPA_DATA_SHARDS), sound[i], payloadSize);
    if (RTPQ_HANDLE_NOW(result)) {
      // This packet is next, as it came
      wrong += i != next;
      next++;
    } else if (RTPQ_PACKET_READY(result)) {
      uint16_t length;
      PRTP_PACKET packet;
      while ((packet = RtpaGetQueuedPacket(&queue, 0, &length)) != NULL) {
        const uint16_t sequenceNumber = (uint16_t)(baseSequenceNumber + next);
        wrong += next >= RTPA_DATA_SHARDS || length != sizeof(RTP_PACKET) + (size_t)payloadSize || packet->header != 0x80 ||
            packet->packetType != RTP_PAYLOAD_TYPE_AUDIO || packet->sequenceNumber != sequenceNumber ||
            packet->timestamp != 1000u + sequenceNumber * (uint32_t)AudioPacketDuration || packet->ssrc != SSRC ||
            memcmp(packet + 1, sound[next % RTPA_DATA_SHARDS], (size_t)payloadSize) != 0;
        next++;
        free(packet);
      }
    }
  }
  if (next != RTPA_DATA_SHARDS || wrong != 0) {
    printf("  # packets %d and %d of a block of %d bytes lost: %d of 4 packets came out, %d of them wrong\n", first, second,
           payloadSize, next, wrong);
  }
  CHECK_EQ_INT(next, RTPA_DATA_SHARDS);
  CHECK_EQ_INT(wrong, 0);
}

static void EveryLossOfOneOrTwoPacketsOfABlockIsRepaired(void) {
  // Sizes with each remainder of 4, since the repair adds up four bytes at once and the rest one by one, and since the
  // packets of a block lie back to back, so those of an odd size start at odd addresses
  const int sizes[] = {1, 53, 60, 62, 320, 321, 323, 960, 961};
  for (int s = 0; s < (int)(sizeof(sizes) / sizeof(sizes[0])); s++) {
    startQueue();
    CHECK_EQ_INT(addData(0, PAYLOAD_SIZE), 0);
    uint16_t baseSequenceNumber = 4;
    for (int first = 0; first < RTPA_TOTAL_SHARDS; first++) {
      for (int second = first; second < RTPA_TOTAL_SHARDS; second++) {
        expectSoundRepaired(baseSequenceNumber, sizes[s], first, second);
        baseSequenceNumber = (uint16_t)(baseSequenceNumber + RTPA_DATA_SHARDS);
      }
    }
    // Six single losses and 15 pairs, none of them given up
    CHECK_EQ_INT(baseSequenceNumber, 4 + 21 * RTPA_DATA_SHARDS);
    CHECK(!queue.incompatibleServer);
    CHECK_EQ_INT(strlen(clientLog), 0);
    RtpaCleanupQueue(&queue);
  }
}

int main(void) {
  RUN_TEST("audio packets with payload pass the queue in order as before", AudioPacketsWithPayloadPassAsBefore);
  RUN_TEST("an audio data packet without payload is refused and the FEC of the audio stays on (upstream 49c361a)",
           ADataPacketWithoutPayloadIsRefusedAndFecStaysOn);
  RUN_TEST("an audio FEC packet without payload is refused and the FEC of the audio stays on (upstream 49c361a)",
           AnFecPacketWithoutPayloadIsRefusedAndFecStaysOn);
  RUN_TEST("every loss of one or two packets of a block of sound is repaired with the matrix of the host, at any size",
           EveryLossOfOneOrTwoPacketsOfABlockIsRepaired);
  return test_summary();
}
