// Checks the local patch of moonlight-common-c that reports an encrypted RTSP answer which doesn't decrypt with the key
// of the start with an error code of its own, ML_ERROR_RTSP_DECRYPT_FAILED (moonlight-common-c/src/Limelight.h;
// unsealRtspMessage() and transactRtspMessageTcp() in RtspConnection.c), instead of the -1 of every other failure.
// Sunshine answers like that while it still holds the launch session of an earlier start: it keeps one only, drops the
// session of a /launch or /resume that comes meanwhile while it answers that request with success, and checks and
// answers the RTSP requests of the dropped start with the key of the one it holds ("Failed to verify RTSP message tag"
// in its log). The app tells the user that the PC still holds an earlier start instead of naming the ports of the
// handshake, and starts the stream once more after the hold (retryStreamStart() in wasm/platform/index.js).
//
// performRtspHandshake() runs over TCP on the loopback interface against a stand-in for the RTSP server of Sunshine,
// which answers each request once with a message encrypted like Sunshine encrypts it (AES-128-GCM, the IV from the
// sequence number of the answer and 'H', 'R'; src/rtsp.cpp of Sunshine): with the key of the start, with another key,
// unencrypted, or not at all. The test includes RtspConnection.c with the files it needs; RtspParser.c is built as a
// unit of its own, because Rtsp.h, which both include, has no include guard. The test reads the log lines of
// moonlight-common-c from ListenerCallbacks.logMessage, where they only arrive with LC_LOG, which the release defines
// in CMakeLists.txt: run.sh builds this test with the definitions of that file, not with one of its own, so the checks
// of the log lines below fail when the release would send them to the console of Emscripten only.
// Also the sequence number of the encrypted requests, which is the IV of their encryption: each start numbers its
// requests from 1 again (upstream 0b4a44d), also a second start in the same process, as every reconnect of the Stream
// Menu and the silent retry make. It used to go on from the start before.
// Also the type of the answer and the answers that end the handshake (upstream 18a63ab): an answer that decrypts but is a
// request instead of a response is refused like an answer that can't be parsed, and each answer that ends the handshake
// is freed before it ends: another status than 200 at each step (OPTIONS, DESCRIBE, the SETUP of audio, video and
// control, ANNOUNCE, PLAY, and for a host before 7.1.431 the PLAY of the video and the one of the audio), a DESCRIBE
// without content or without the Opus parameters of the sound, and a SETUP of the audio without a session or with an
// empty one. They used to leak the parsed answer, which the leak check of LeakSanitizer right after the handshake finds,
// and the request was read as a response whose status is part of a pointer. For the later steps the stand-in server
// answers the requests in turn from a script. Only the exit after a failed strdup() of the session has no test, since
// it needs an allocation that fails; a whole handshake against the script ends with 0 and leaves nothing allocated.
// Build with: moonlight-common-c/src/RtspParser.c -lcrypto

// The socket code of moonlight-common-c needs the GNU extensions of the C library (in6_pktinfo)
#define _GNU_SOURCE

#include "test_support_c.h"

#include <openssl/evp.h>

#include "../../moonlight-common-c/src/RtspConnection.c"
#include "../../moonlight-common-c/src/PlatformCrypto.c"
#include "../../moonlight-common-c/src/PlatformSockets.c"
#include "../../moonlight-common-c/src/Platform.c"
#include "../../moonlight-common-c/src/Misc.c"
#include "../../moonlight-common-c/enet/callbacks.c"
#include "../../moonlight-common-c/enet/compress.c"
#include "../../moonlight-common-c/enet/host.c"
#include "../../moonlight-common-c/enet/list.c"
#include "../../moonlight-common-c/enet/packet.c"
#include "../../moonlight-common-c/enet/peer.c"
#include "../../moonlight-common-c/enet/protocol.c"
#include "../../moonlight-common-c/enet/unix.c"

#include <arpa/inet.h>
#include <pthread.h>
#if defined(__SANITIZE_ADDRESS__)
#include <sanitizer/lsan_interface.h>
#endif
#include <stdarg.h>
#include <string.h>
#include <unistd.h>

// What the other files of moonlight-common-c provide (Connection.c and the streams); the handshake ends before it needs
// more of them
struct sockaddr_storage RemoteAddr;
struct sockaddr_storage LocalAddr;
SOCKADDR_LEN AddrLen;
int AppVersionQuad[4];
STREAM_CONFIGURATION StreamConfig;
CONNECTION_LISTENER_CALLBACKS ListenerCallbacks;
AUDIO_RENDERER_CALLBACKS AudioCallbacks;
DECODER_RENDERER_CALLBACKS VideoCallbacks;
int NegotiatedVideoFormat;
volatile bool ConnectionInterrupted;
bool HighQualitySurroundSupported;
bool ReferenceFrameInvalidationSupported;
uint16_t RtspPortNumber;
uint16_t ControlPortNumber;
uint16_t AudioPortNumber;
uint16_t VideoPortNumber;
uint32_t ControlConnectData;
uint32_t SunshineFeatureFlags;
uint32_t EncryptionFeaturesSupported;
uint32_t EncryptionFeaturesRequested;
uint32_t EncryptionFeaturesEnabled;
bool AudioEncryptionEnabled;
SS_PING AudioPingPayload;
SS_PING VideoPingPayload;
OPUS_MULTISTREAM_CONFIGURATION HighQualityOpusConfig;
OPUS_MULTISTREAM_CONFIGURATION NormalQualityOpusConfig;

// The ANNOUNCE request owns its payload (FLAG_ALLOCATED_PAYLOAD) and frees it
char* getSdpPayloadForStreamConfig(int rtspClientVersion, int* length) {
  (void)rtspClientVersion;
  char* sdp = strdup("v=0\r\n");
  *length = sdp != NULL ? (int)strlen(sdp) : 0;
  return sdp;
}
int notifyAudioPortNegotiationComplete(void) {
  return 0;
}

// The log of the client, which Limelog() hands each line as the argument of the format "%s" (LC_LOG, Platform.h)
static char clientLog[4096];
static void clientLogMessage(const char* format, ...) {
  char line[1024];
  va_list args;
  va_start(args, format);
  vsnprintf(line, sizeof(line), format, args);
  va_end(args);
  strncat(clientLog, line, sizeof(clientLog) - strlen(clientLog) - 1);
}

// ---- The stand-in for the RTSP server of Sunshine ----

// How the server answers the first request; it closes every later connection without an answer, which ends the
// handshake at its second request (DESCRIBE). ANSWER_REQUEST and ANSWER_ERROR_STATUS are encrypted with the key of the
// start like ANSWER_WITH_KEY_OF_START: a request instead of a response, and the response "503 Service Unavailable".
// ANSWER_SCRIPT answers the requests in turn with the texts of serverScript, encrypted with the key of the start, and
// closes the connection of each request after the last text without an answer.
enum answer {
  ANSWER_WITH_KEY_OF_START,
  ANSWER_WITH_OTHER_KEY,
  ANSWER_UNENCRYPTED,
  ANSWER_NOTHING,
  ANSWER_REQUEST,
  ANSWER_ERROR_STATUS,
  ANSWER_SCRIPT
};

static int listenFd = -1;
static uint16_t serverPort;
static enum answer serverAnswer;
static unsigned char serverKey[16];
// The sequence number of the first encrypted request that the server got, 0 before one came
static uint32_t firstRequestSequenceNumber;
// The texts of ANSWER_SCRIPT, and the number of requests that the server read
static const char* const* serverScript;
static int serverScriptLength;
static int requestsRead;

static const unsigned char keyOfStart[16] = { 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17,
                                             0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f };
static const unsigned char keyOfEarlierStart[16] = { 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27,
                                                    0x28, 0x29, 0x2a, 0x2b, 0x2c, 0x2d, 0x2e, 0x2f };

static bool readFully(int fd, unsigned char* buffer, size_t length) {
  size_t offset = 0;
  while (offset < length) {
    ssize_t got = recv(fd, buffer + offset, length - offset, 0);
    if (got <= 0) {
      return false;
    }
    offset += (size_t)got;
  }
  return true;
}

// AES-128-GCM with a 12-byte IV and a 16-byte tag, as crypto.cpp of Sunshine encrypts
static void encrypt(const unsigned char* key, const unsigned char* iv, unsigned char* tag, unsigned char* data,
                    int length) {
  EVP_CIPHER_CTX* ctx = EVP_CIPHER_CTX_new();
  int outLength = 0;
  int finalLength = 0;
  CHECK(EVP_EncryptInit_ex(ctx, EVP_aes_128_gcm(), NULL, NULL, NULL) == 1);
  CHECK(EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_SET_IVLEN, 12, NULL) == 1);
  CHECK(EVP_EncryptInit_ex(ctx, NULL, NULL, key, iv) == 1);
  CHECK(EVP_EncryptUpdate(ctx, data, &outLength, data, length) == 1);
  CHECK(EVP_EncryptFinal_ex(ctx, data + outLength, &finalLength) == 1);
  CHECK(EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_GET_TAG, 16, tag) == 1);
  EVP_CIPHER_CTX_free(ctx);
}

// Send text in the encrypted frame of Sunshine: typeAndLength with the encryption bit, the sequence number, the tag,
// then the message encrypted with the key of the server
static void sendEncrypted(int fd, const char* text, uint32_t sequenceNumber) {
  const int length = (int)strlen(text);
  unsigned char message[24 + 512];
  CHECK(length <= 512);
  if (length > 512) {
    return;
  }
  const uint32_t typeAndLength = htonl(0x80000000u | (uint32_t)length);
  const uint32_t sequenceField = htonl(sequenceNumber);
  unsigned char iv[12] = { 0 };
  memcpy(message, &typeAndLength, 4);
  memcpy(message + 4, &sequenceField, 4);
  memcpy(message + 24, text, (size_t)length);
  // The IV holds the sequence number in little endian byte order and 'H', 'R' for an answer of the host
  iv[0] = (unsigned char)sequenceNumber;
  iv[1] = (unsigned char)(sequenceNumber >> 8);
  iv[2] = (unsigned char)(sequenceNumber >> 16);
  iv[3] = (unsigned char)(sequenceNumber >> 24);
  iv[10] = 'H';
  iv[11] = 'R';
  encrypt(serverKey, iv, message + 8, message + 24, length);
  send(fd, message, 24 + (size_t)length, MSG_NOSIGNAL);
}

// Send "RTSP/1.0 200 OK" the way the server is set to: in the encrypted frame of Sunshine, or as plain text
static void sendAnswer(int fd) {
  const char* text = "RTSP/1.0 200 OK\r\nCSeq: 1\r\n\r\n";
  if (serverAnswer == ANSWER_REQUEST) {
    text = "OPTIONS rtsp://127.0.0.1 RTSP/1.0\r\nCSeq: 1\r\n\r\n";
  }
  else if (serverAnswer == ANSWER_ERROR_STATUS) {
    text = "RTSP/1.0 503 Service Unavailable\r\nCSeq: 1\r\n\r\n";
  }
  if (serverAnswer == ANSWER_UNENCRYPTED) {
    send(fd, text, strlen(text), MSG_NOSIGNAL);
    return;
  }
  sendEncrypted(fd, text, 1);
}

static void* serverThread(void* context) {
  (void)context;
  bool answered = false;
  for (;;) {
    int fd = accept(listenFd, NULL, NULL);
    if (fd < 0) {
      return NULL;
    }
    // Read the encrypted request: its header of 24 bytes, then as many bytes as it says
    unsigned char header[24];
    if (readFully(fd, header, sizeof(header))) {
      uint32_t typeAndLength;
      memcpy(&typeAndLength, header, 4);
      if (firstRequestSequenceNumber == 0) {
        uint32_t sequenceField;
        memcpy(&sequenceField, header + 4, 4);
        firstRequestSequenceNumber = ntohl(sequenceField);
      }
      uint32_t length = ntohl(typeAndLength) & ~0x80000000u;
      unsigned char payload[2048];
      if (length <= sizeof(payload) && readFully(fd, payload, length)) {
        const int index = requestsRead++;
        if (serverAnswer == ANSWER_SCRIPT) {
          if (index < serverScriptLength) {
            sendEncrypted(fd, serverScript[index], (uint32_t)index + 1);
          }
        }
        else if (!answered && serverAnswer != ANSWER_NOTHING) {
          sendAnswer(fd);
          answered = true;
        }
      }
    }
    shutdown(fd, SHUT_RDWR);
    close(fd);
  }
}

static void startServer(void) {
  struct sockaddr_in address = { .sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK), .sin_port = 0 };
  socklen_t length = sizeof(address);
  listenFd = socket(AF_INET, SOCK_STREAM, 0);
  CHECK(listenFd >= 0);
  CHECK(bind(listenFd, (struct sockaddr*)&address, sizeof(address)) == 0);
  CHECK(listen(listenFd, 4) == 0);
  CHECK(getsockname(listenFd, (struct sockaddr*)&address, &length) == 0);
  serverPort = ntohs(address.sin_port);
}

// The RTSP stage of LiStartConnection() (Connection.c) for a start with keyOfStart and the given sound, against the
// server as it is set to, with a host of version 7.1.hostBuild.-1. Returns the result of the handshake.
static int runHandshake(int audioConfiguration, int hostBuild) {
  startServer();
  firstRequestSequenceNumber = 0;
  requestsRead = 0;
  pthread_t thread;
  CHECK(pthread_create(&thread, NULL, serverThread, NULL) == 0);

  // The session URL of the answer to /launch or /resume: rtspenc:// turns the encryption of the RTSP requests on
  char url[64];
  snprintf(url, sizeof(url), "rtspenc://127.0.0.1:%u", serverPort);
  SERVER_INFORMATION serverInfo;
  memset(&serverInfo, 0, sizeof(serverInfo));
  serverInfo.address = "127.0.0.1";
  serverInfo.rtspSessionUrl = url;
  memset(&StreamConfig, 0, sizeof(StreamConfig));
  memcpy(StreamConfig.remoteInputAesKey, keyOfStart, sizeof(keyOfStart));
  StreamConfig.bitrate = 20000;
  StreamConfig.streamingRemotely = STREAM_CFG_LOCAL;
  StreamConfig.audioConfiguration = audioConfiguration;
  struct sockaddr_in* remote = (struct sockaddr_in*)&RemoteAddr;
  memset(&RemoteAddr, 0, sizeof(RemoteAddr));
  remote->sin_family = AF_INET;
  remote->sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  AddrLen = sizeof(struct sockaddr_in);
  memset(&LocalAddr, 0, sizeof(LocalAddr));
  RtspPortNumber = serverPort;
  AudioPortNumber = 0;
  VideoPortNumber = 0;
  ControlPortNumber = 0;
  // A Sunshine host (7.1.431.-1), which takes RTSP over TCP, or one of an older version (as from 7.1.404, still TCP)
  AppVersionQuad[0] = 7;
  AppVersionQuad[1] = 1;
  AppVersionQuad[2] = hostBuild;
  AppVersionQuad[3] = -1;
  ConnectionInterrupted = false;
  ListenerCallbacks.logMessage = clientLogMessage;
  clientLog[0] = '\0';

  int result = performRtspHandshake(&serverInfo);

  // Closing the socket ends the accept() of the server thread
  shutdown(listenFd, SHUT_RDWR);
  close(listenFd);
  pthread_join(thread, NULL);
  return result;
}

// The handshake of a stereo start against a server that answers its first request as given and closes the connection
// of every later one
static int handshake(enum answer answer, const unsigned char* answerKey) {
  serverAnswer = answer;
  memcpy(serverKey, answerKey, sizeof(serverKey));
  return runHandshake(AUDIO_CONFIGURATION_STEREO, 431);
}

// The answer of a host that holds an earlier start: the key of that start, which the TV can't decrypt
static void test_answer_with_another_key_reports_its_own_error(void) {
  int result = handshake(ANSWER_WITH_OTHER_KEY, keyOfEarlierStart);
  CHECK_EQ_INT(result, ML_ERROR_RTSP_DECRYPT_FAILED);
  CHECK(strstr(clientLog, "Failed to decrypt RTSP response") != NULL);
  CHECK(strstr(clientLog, "RTSP OPTIONS request failed: -300") != NULL);
}

// The answer with the key of the start decrypts: OPTIONS passes, and the handshake ends at DESCRIBE, whose connection
// the server closes without an answer, with the -1 of upstream
static void test_answer_with_the_key_of_the_start_decrypts(void) {
  int result = handshake(ANSWER_WITH_KEY_OF_START, keyOfStart);
  CHECK_EQ_INT(result, -1);
  CHECK(strstr(clientLog, "Failed to decrypt RTSP response") == NULL);
  CHECK(strstr(clientLog, "RTSP OPTIONS request failed") == NULL);
  CHECK(strstr(clientLog, "RTSP DESCRIBE request failed: -1") != NULL);
}

// The other failures of an answer keep the -1 of upstream: an unencrypted answer on an encrypted session, and a
// connection that the host closes without an answer (as Sunshine does when it holds no start at all)
static void test_other_failures_stay_minus_one(void) {
  int result = handshake(ANSWER_UNENCRYPTED, keyOfStart);
  CHECK_EQ_INT(result, -1);
  CHECK(strstr(clientLog, "Rejecting unencrypted RTSP message") != NULL);
  CHECK(strstr(clientLog, "RTSP OPTIONS request failed: -1") != NULL);

  result = handshake(ANSWER_NOTHING, keyOfStart);
  CHECK_EQ_INT(result, -1);
  CHECK(strstr(clientLog, "Failed to decrypt RTSP response") == NULL);
  CHECK(strstr(clientLog, "RTSP OPTIONS request failed: -1") != NULL);
}

// A second start in the same process numbers its encrypted requests from 1 again, like the first
static void test_each_start_numbers_its_requests_from_one(void) {
  int result = handshake(ANSWER_WITH_KEY_OF_START, keyOfStart);
  CHECK_EQ_INT(result, -1);
  CHECK_EQ_INT(firstRequestSequenceNumber, 1);
  result = handshake(ANSWER_WITH_KEY_OF_START, keyOfStart);
  CHECK_EQ_INT(result, -1);
  CHECK_EQ_INT(firstRequestSequenceNumber, 1);
}

// Whether LeakSanitizer finds memory that nothing points to any more (false without the address sanitizer)
static bool leaksFound(void) {
#if defined(__SANITIZE_ADDRESS__)
  return __lsan_do_recoverable_leak_check() != 0;
#else
  return false;
#endif
}

// An answer that decrypts with the key of the start but is a request is refused like an answer that can't be parsed:
// the handshake ends at OPTIONS with -1, and the parsed message is freed (upstream 18a63ab)
static void test_a_request_as_answer_is_refused(void) {
  int result = handshake(ANSWER_REQUEST, keyOfStart);
  CHECK_EQ_INT(result, -1);
  CHECK(strstr(clientLog, "Rejecting non-response RTSP message") != NULL);
  CHECK(strstr(clientLog, "RTSP OPTIONS request failed: -1") != NULL);
  CHECK(!leaksFound());
}

// An answer with another status than 200 ends the handshake with that status and is freed before (upstream 18a63ab)
static void test_an_error_status_frees_the_answer(void) {
  int result = handshake(ANSWER_ERROR_STATUS, keyOfStart);
  CHECK_EQ_INT(result, 503);
  CHECK(strstr(clientLog, "RTSP OPTIONS request failed: 503") != NULL);
  CHECK(!leaksFound());
}

// ---- The later steps of the handshake against a script (upstream 18a63ab) ----

// Answers of a host that let a step pass: OPTIONS, ANNOUNCE and PLAY need only the status, DESCRIBE its SDP, the
// SETUP requests their ports and, for the audio, the session
#define RESPONSE_OK "RTSP/1.0 200 OK\r\nCSeq: 1\r\n\r\n"
#define RESPONSE_ERROR "RTSP/1.0 503 Service Unavailable\r\nCSeq: 1\r\n\r\n"
#define DESCRIBE_SDP "RTSP/1.0 200 OK\r\nCSeq: 2\r\n\r\nv=0\r\na=x-ss-general.featureFlags:0\r\n"
#define SETUP_AUDIO "RTSP/1.0 200 OK\r\nCSeq: 3\r\nSession: DEADBEEFCAFE;timeout = 90\r\nTransport: server_port=48000\r\n\r\n"
#define SETUP_VIDEO "RTSP/1.0 200 OK\r\nCSeq: 4\r\nTransport: server_port=47998\r\n\r\n"
#define SETUP_CONTROL "RTSP/1.0 200 OK\r\nCSeq: 5\r\nTransport: server_port=47999\r\n\r\n"

// A handshake against a script: the answers to the requests in turn (OPTIONS, DESCRIBE, the SETUP of audio, video and
// control, ANNOUNCE, then PLAY, or for a host before 7.1.431 the PLAY of the video and the one of the audio), the
// sound of the start, the build of the host (the third number of its version), and what the handshake returns and logs
struct scriptedRun {
  const char* answers[8];
  int audioConfiguration;
  int hostBuild;
  int result;
  const char* line;
};

// Runs the handshake of a script and checks its result, its log line and that it left no answer allocated
static void checkScriptedRun(const struct scriptedRun* run) {
  int count = 0;
  while (count < 8 && run->answers[count] != NULL) {
    count++;
  }
  serverAnswer = ANSWER_SCRIPT;
  serverScript = run->answers;
  serverScriptLength = count;
  memcpy(serverKey, keyOfStart, sizeof(serverKey));
  const int result = runHandshake(run->audioConfiguration, run->hostBuild);
  const bool logged = strstr(clientLog, run->line) != NULL;
  if (result != run->result || !logged) {
    printf("  # the run that should log \"%s\" returned %d after %d requests; its log: %s\n", run->line, result,
           requestsRead, clientLog);
  }
  CHECK_EQ_INT(result, run->result);
  CHECK(logged);
  CHECK(!leaksFound());
  serverScript = NULL;
  serverScriptLength = 0;
}

// Each later step that the host answers with another status than 200 ends the handshake with that status and frees its
// answer (the one of OPTIONS has its test above)
static void test_a_failed_later_step_frees_its_answer(void) {
  static const struct scriptedRun runs[] = {
    { { RESPONSE_OK, RESPONSE_ERROR }, AUDIO_CONFIGURATION_STEREO, 431, 503, "RTSP DESCRIBE request failed: 503" },
    { { RESPONSE_OK, DESCRIBE_SDP, RESPONSE_ERROR }, AUDIO_CONFIGURATION_STEREO, 431, 503,
      "RTSP SETUP streamid=audio request failed: 503" },
    { { RESPONSE_OK, DESCRIBE_SDP, SETUP_AUDIO, RESPONSE_ERROR }, AUDIO_CONFIGURATION_STEREO, 431, 503,
      "RTSP SETUP streamid=video request failed: 503" },
    { { RESPONSE_OK, DESCRIBE_SDP, SETUP_AUDIO, SETUP_VIDEO, RESPONSE_ERROR }, AUDIO_CONFIGURATION_STEREO, 431, 503,
      "RTSP SETUP streamid=control request failed: 503" },
    { { RESPONSE_OK, DESCRIBE_SDP, SETUP_AUDIO, SETUP_VIDEO, SETUP_CONTROL, RESPONSE_ERROR }, AUDIO_CONFIGURATION_STEREO,
      431, 503, "RTSP ANNOUNCE request failed: 503" },
    { { RESPONSE_OK, DESCRIBE_SDP, SETUP_AUDIO, SETUP_VIDEO, SETUP_CONTROL, RESPONSE_OK, RESPONSE_ERROR },
      AUDIO_CONFIGURATION_STEREO, 431, 503, "RTSP PLAY failed: 503" },
    // A host before 7.1.431 gets one PLAY for the video and one for the audio (cd0f2f6 of upstream, skipped here)
    { { RESPONSE_OK, DESCRIBE_SDP, SETUP_AUDIO, SETUP_VIDEO, SETUP_CONTROL, RESPONSE_OK, RESPONSE_ERROR },
      AUDIO_CONFIGURATION_STEREO, 415, 503, "RTSP PLAY streamid=video failed: 503" },
    { { RESPONSE_OK, DESCRIBE_SDP, SETUP_AUDIO, SETUP_VIDEO, SETUP_CONTROL, RESPONSE_OK, RESPONSE_OK, RESPONSE_ERROR },
      AUDIO_CONFIGURATION_STEREO, 415, 503, "RTSP PLAY streamid=audio failed: 503" },
  };
  for (size_t i = 0; i < sizeof(runs) / sizeof(runs[0]); i++) {
    checkScriptedRun(&runs[i]);
  }
}

// An answer of status 200 whose content ends the handshake is freed as well, and so is a request as the answer of a
// later step
static void test_an_answer_that_ends_the_handshake_for_its_content_is_freed(void) {
  static const struct scriptedRun runs[] = {
    { { RESPONSE_OK, RESPONSE_OK }, AUDIO_CONFIGURATION_STEREO, 431, -1, "RTSP DESCRIBE no content in response" },
    // 7.1 sound and an SDP without the Opus parameters for 8 channels
    { { RESPONSE_OK, DESCRIBE_SDP }, AUDIO_CONFIGURATION_71_SURROUND, 431, -4,
      "No surround parameters found for channel count: 8" },
    { { RESPONSE_OK, DESCRIBE_SDP, "RTSP/1.0 200 OK\r\nCSeq: 3\r\nTransport: server_port=48000\r\n\r\n" },
      AUDIO_CONFIGURATION_STEREO, 431, -1, "RTSP SETUP streamid=audio is missing session attribute" },
    { { RESPONSE_OK, DESCRIBE_SDP, "RTSP/1.0 200 OK\r\nCSeq: 3\r\nSession: ;;\r\nTransport: server_port=48000\r\n\r\n" },
      AUDIO_CONFIGURATION_STEREO, 431, -1, "RTSP SETUP streamid=audio has malformed session attribute" },
    { { RESPONSE_OK, "DESCRIBE rtsp://127.0.0.1 RTSP/1.0\r\nCSeq: 2\r\n\r\nv=0\r\n" }, AUDIO_CONFIGURATION_STEREO, 431,
      -1, "Rejecting non-response RTSP message" },
  };
  for (size_t i = 0; i < sizeof(runs) / sizeof(runs[0]); i++) {
    checkScriptedRun(&runs[i]);
  }
}

// The whole handshake against the script ends with 0, takes the ports of the answers and leaves nothing allocated, with
// one PLAY and with the two of a host before 7.1.431: the script reaches every step that the tests above fail
static void test_a_whole_handshake_ends_with_zero(void) {
  static const struct scriptedRun runs[] = {
    { { RESPONSE_OK, DESCRIBE_SDP, SETUP_AUDIO, SETUP_VIDEO, SETUP_CONTROL, RESPONSE_OK, RESPONSE_OK },
      AUDIO_CONFIGURATION_STEREO, 431, 0, "Control port: 47999" },
    { { RESPONSE_OK, DESCRIBE_SDP, SETUP_AUDIO, SETUP_VIDEO, SETUP_CONTROL, RESPONSE_OK, RESPONSE_OK, RESPONSE_OK },
      AUDIO_CONFIGURATION_STEREO, 415, 0, "Control port: 47999" },
  };
  for (size_t i = 0; i < sizeof(runs) / sizeof(runs[0]); i++) {
    checkScriptedRun(&runs[i]);
    CHECK_EQ_INT(requestsRead, i == 0 ? 7 : 8);
    CHECK_EQ_INT(AudioPortNumber, 48000);
    CHECK_EQ_INT(VideoPortNumber, 47998);
    CHECK_EQ_INT(ControlPortNumber, 47999);
  }
}

// The code differs from the termination codes of moonlight-common-c and from -1
static void test_the_code_is_its_own(void) {
  const int others[] = { -1, ML_ERROR_GRACEFUL_TERMINATION, ML_ERROR_NO_VIDEO_TRAFFIC, ML_ERROR_NO_VIDEO_FRAME,
                         ML_ERROR_UNEXPECTED_EARLY_TERMINATION, ML_ERROR_PROTECTED_CONTENT, ML_ERROR_FRAME_CONVERSION };
  CHECK_EQ_INT(ML_ERROR_RTSP_DECRYPT_FAILED, -300);
  for (size_t i = 0; i < sizeof(others) / sizeof(others[0]); i++) {
    CHECK(ML_ERROR_RTSP_DECRYPT_FAILED != others[i]);
  }
}

int main(void) {
  RUN_TEST("an answer encrypted with another key ends the handshake with ML_ERROR_RTSP_DECRYPT_FAILED",
           test_answer_with_another_key_reports_its_own_error);
  RUN_TEST("an answer encrypted with the key of the start decrypts", test_answer_with_the_key_of_the_start_decrypts);
  RUN_TEST("an unencrypted answer and no answer keep -1", test_other_failures_stay_minus_one);
  RUN_TEST("ML_ERROR_RTSP_DECRYPT_FAILED is a code of its own", test_the_code_is_its_own);
  RUN_TEST("each start numbers its encrypted requests from 1", test_each_start_numbers_its_requests_from_one);
  RUN_TEST("an answer that is a request is refused and freed (upstream 18a63ab)", test_a_request_as_answer_is_refused);
  RUN_TEST("an answer with another status than 200 is freed (upstream 18a63ab)", test_an_error_status_frees_the_answer);
  RUN_TEST("each later step that fails with its status frees its answer (upstream 18a63ab)",
           test_a_failed_later_step_frees_its_answer);
  RUN_TEST("an answer that ends the handshake for its content is freed (upstream 18a63ab)",
           test_an_answer_that_ends_the_handshake_for_its_content_is_freed);
  RUN_TEST("a whole handshake against the script ends with 0 and leaves nothing allocated",
           test_a_whole_handshake_ends_with_zero);
  return test_summary();
}
