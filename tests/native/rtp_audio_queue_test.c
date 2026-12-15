// Checks the RTP audio queue of moonlight-common-c (moonlight-common-c/src/RtpAudioQueue.c), which puts the audio
// packets of the host back in order and repairs lost ones with the FEC packets of their block, with the fix of upstream
// 49c361a that Moonlight Plus took in 2.3.9: an audio packet without payload, a data packet of only the 12 bytes of the
// RTP header or an FEC packet of only the RTP header and the FEC header, is refused like a shorter one. It used to open
// an FEC block with shards of 0 bytes, so the next packet of that block with payload, whose size didn't match, turned the
// FEC of the audio off for the rest of the stream ("Audio block size mismatch", incompatibleServer), as for the old hosts
// whose audio packets vary in size.
//
// The test includes RtpAudioQueue.c and the Reed-Solomon code it needs and feeds the queue packets the way AudioStream.c
// does (header fields already in host byte order). It reads the log lines of the queue from ListenerCallbacks.logMessage,
// where they arrive with LC_LOG, which run.sh gives this test with the other definitions of CMakeLists.txt.

#include "test_support_c.h"

#include "../../moonlight-common-c/src/RtpAudioQueue.c"
#include "../../moonlight-common-c/reedsolomon/rs.c"

#include <stdarg.h>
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
#define SSRC 0x1234u

static RTP_AUDIO_QUEUE queue;

static void startQueue(void) {
  clientLog[0] = '\0';
  ListenerCallbacks.logMessage = clientLogMessage;
  RtpaInitializeQueue(&queue);
}

// An audio data packet with the sequence number and payloadSize bytes of payload (0 for one without payload)
static int addData(uint16_t sequenceNumber, int payloadSize) {
  unsigned char buffer[sizeof(RTP_PACKET) + PAYLOAD_SIZE];
  PRTP_PACKET packet = (PRTP_PACKET)buffer;
  memset(buffer, 0, sizeof(buffer));
  packet->header = 0x80;
  packet->packetType = RTP_PAYLOAD_TYPE_AUDIO;
  packet->sequenceNumber = sequenceNumber;
  packet->timestamp = 1000u + sequenceNumber * (uint32_t)AudioPacketDuration;
  packet->ssrc = SSRC;
  memset(buffer + sizeof(RTP_PACKET), (int)(sequenceNumber & 0xff), (size_t)payloadSize);
  return RtpaAddPacket(&queue, packet, (uint16_t)(sizeof(RTP_PACKET) + payloadSize));
}

// An FEC packet of the block that starts at baseSequenceNumber, with payloadSize bytes of payload
static int addFec(uint16_t baseSequenceNumber, uint8_t shardIndex, int payloadSize) {
  unsigned char buffer[sizeof(RTP_PACKET) + sizeof(AUDIO_FEC_HEADER) + PAYLOAD_SIZE];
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
  CHECK_EQ_INT(addFec(4, 0, 0), 0);
  CHECK(strstr(clientLog, "RTP audio FEC packet too small: 24") != NULL);
  expectBlockInOrder(4);
  expectBlockInOrder(8);
  CHECK(!queue.incompatibleServer);
  CHECK(strstr(clientLog, "Audio block size mismatch") == NULL);
  RtpaCleanupQueue(&queue);
}

int main(void) {
  RUN_TEST("audio packets with payload pass the queue in order as before", AudioPacketsWithPayloadPassAsBefore);
  RUN_TEST("an audio data packet without payload is refused and the FEC of the audio stays on (upstream 49c361a)",
           ADataPacketWithoutPayloadIsRefusedAndFecStaysOn);
  RUN_TEST("an audio FEC packet without payload is refused and the FEC of the audio stays on (upstream 49c361a)",
           AnFecPacketWithoutPayloadIsRefusedAndFecStaysOn);
  return test_summary();
}
