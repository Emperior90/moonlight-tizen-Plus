// Checks the C side of the clock of the threads of moonlight-common-c in the WebAssembly build (since 2.3.7):
// alignThreadClock() in moonlight-common-c/src/Platform.c, which ThreadProc() runs before the entry of each thread that
// PltCreateThread() starts. The test builds Platform.c as the release does (__EMSCRIPTEN__) with the stand-in for
// emscripten.h of tests/native/stubs_c, which hands each EM_ASM_DOUBLE call to the test; the JavaScript of the block
// itself, which reads and sets the drift of Emscripten, runs in tests/unit/thread-clock.test.js.
//  - Without the time origin of the main thread (main() of wasm/main.cpp sets it), nothing happens.
//  - With the setting 'Align thread clocks' off (alignThreadClocks of STREAM_CONFIGURATION, as
//    LiInitializeStreamConfiguration() leaves it), only the four threads of the frames and the audio (VideoRecv,
//    VideoDec, AudioRecv, AudioDec) ask the clocks, without aligning ($1 0), and log the latency with "kept"; any other
//    thread doesn't call into JavaScript at all.
//  - With it on, every thread asks to align ($1 1), and the four threads log "aligned" or "kept", as the block answers.
//  - A block that found no time origin or drift (-1000000) logs nothing; the call comes before the entry of the thread.
// run.sh runs it once more with the thread sanitizer (the line below): the threads share the records of the calls.
//
// Build with: -D__EMSCRIPTEN__
// Thread sanitizer: yes

#define _GNU_SOURCE

#include "test_support_c.h"

#include "../../moonlight-common-c/src/Platform.c"

#include <stdarg.h>
#include <stdlib.h>
#include <string.h>

// What the other files of moonlight-common-c provide: the stream configuration and the listener that takes the lines
STREAM_CONFIGURATION StreamConfig;
CONNECTION_LISTENER_CALLBACKS ListenerCallbacks;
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

#define MAX_LINES 8
static char lines[MAX_LINES][256];
static int lineCount;

static void logMessage(const char* format, ...) {
  va_list args;
  va_start(args, format);
  if (lineCount < MAX_LINES) {
    vsnprintf(lines[lineCount++], sizeof(lines[0]), format, args);
  }
  va_end(args);
}

// The calls of the EM_ASM_DOUBLE block: its arguments, what it answers, and the order against the entry of the thread
static int calls;
static double callOrigin;
static int callAlign;
static bool callHadDrift;
static double answer;
static int step;
static int callStep, entryStep;

static double answerBlock(const char* code, va_list args) {
  calls++;
  callStep = ++step;
  callHadDrift = strstr(code, "__performance_now_clock_drift") != NULL;
  callOrigin = va_arg(args, double);
  callAlign = va_arg(args, int);
  return answer;
}

static void entry(void* context) {
  (void)context;
  entryStep = ++step;
}

// Start a thread of the given name through PltCreateThread() and wait for it
static void startThread(const char* name, bool align, double origin, double blockAnswer) {
  PLT_THREAD thread;
  // As LiInitializeStreamConfiguration() leaves it (Misc.c), with the setting
  memset(&StreamConfig, 0, sizeof(StreamConfig));
  StreamConfig.alignThreadClocks = align;
  g_MainThreadTimeOrigin = origin;
  answer = blockAnswer;
  calls = 0;
  lineCount = 0;
  step = callStep = entryStep = 0;
  callOrigin = 0;
  callAlign = -1;
  CHECK_EQ_INT(PltCreateThread(name, entry, NULL, &thread), 0);
  PltJoinThread(&thread);
  CHECK_EQ_INT(entryStep > 0, 1);
}

static const double ORIGIN = 1795766000000.5;

static void test_without_the_time_origin_of_the_main_thread_nothing_happens(void) {
  startThread("VideoRecv", false, 0, 1000000.2);
  CHECK_EQ_INT(calls, 0);
  CHECK_EQ_INT(lineCount, 0);
  startThread("VideoRecv", true, 0, 0.2);
  CHECK_EQ_INT(calls, 0);
  CHECK_EQ_INT(lineCount, 0);
}

static void test_off_the_four_stream_threads_measure_and_keep(void) {
  const char* names[] = {"VideoRecv", "VideoDec", "AudioRecv", "AudioDec"};
  for (int i = 0; i < 4; i++) {
    startThread(names[i], false, ORIGIN, 1000000.25);
    CHECK_EQ_INT(calls, 1);
    CHECK_EQ_INT(callAlign, 0);
    CHECK(callOrigin == ORIGIN);
    CHECK(callHadDrift);
    CHECK_EQ_INT(callStep < entryStep, 1);
    CHECK_EQ_INT(lineCount, 1);
    char expected[128];
    snprintf(expected, sizeof(expected), "Clock of the thread %s: 0.250 ms behind the main thread, kept\n", names[i]);
    CHECK(strcmp(lines[0], expected) == 0);
  }
  // A latency that the block saw below zero, kept as it is
  startThread("AudioDec", false, ORIGIN, 1000000 - 39.8);
  CHECK(strcmp(lines[0], "Clock of the thread AudioDec: -39.800 ms behind the main thread, kept\n") == 0);
}

static void test_off_the_other_threads_do_not_call_into_javascript(void) {
  const char* names[] = {"ControlRecv", "LossStats", "ReqIdrFrame", "CtrlAsyncCb", "InvRefFrames", "InputSend",
                         "VideoPing", "AudioPing", "AsyncTerm"};
  for (int i = 0; i < (int)(sizeof(names) / sizeof(names[0])); i++) {
    startThread(names[i], false, ORIGIN, 1000000.25);
    CHECK_EQ_INT(calls, 0);
    CHECK_EQ_INT(lineCount, 0);
  }
}

static void test_on_every_thread_aligns_and_the_stream_threads_log_it(void) {
  startThread("VideoDec", true, ORIGIN, 0.3);
  CHECK_EQ_INT(calls, 1);
  CHECK_EQ_INT(callAlign, 1);
  CHECK_EQ_INT(callStep < entryStep, 1);
  CHECK_EQ_INT(lineCount, 1);
  CHECK(strcmp(lines[0], "Clock of the thread VideoDec: 0.300 ms behind the main thread, aligned\n") == 0);
  // The block refused a latency that isn't plausible: kept
  startThread("VideoRecv", true, ORIGIN, 1000000 + 120);
  CHECK(strcmp(lines[0], "Clock of the thread VideoRecv: 120.000 ms behind the main thread, kept\n") == 0);
  // A thread of the control stream aligns as well, without a line
  startThread("ControlRecv", true, ORIGIN, 0.1);
  CHECK_EQ_INT(calls, 1);
  CHECK_EQ_INT(callAlign, 1);
  CHECK_EQ_INT(lineCount, 0);
}

static void test_a_worker_without_the_clocks_logs_nothing(void) {
  startThread("AudioRecv", true, ORIGIN, -1000000);
  CHECK_EQ_INT(calls, 1);
  CHECK_EQ_INT(lineCount, 0);
  startThread("AudioRecv", false, ORIGIN, -1000000);
  CHECK_EQ_INT(lineCount, 0);
}

int main(void) {
  ListenerCallbacks.logMessage = logMessage;
  em_asm_double_hook = answerBlock;
  RUN_TEST("without the time origin of the main thread, no thread calls the block", test_without_the_time_origin_of_the_main_thread_nothing_happens);
  RUN_TEST("off: the four threads of a stream measure before their entry and log 'kept'", test_off_the_four_stream_threads_measure_and_keep);
  RUN_TEST("off: the other threads of the library don't call into JavaScript", test_off_the_other_threads_do_not_call_into_javascript);
  RUN_TEST("on: every thread asks to align, the threads of a stream log 'aligned' or 'kept'", test_on_every_thread_aligns_and_the_stream_threads_log_it);
  RUN_TEST("a worker without a time origin or a drift logs nothing", test_a_worker_without_the_clocks_logs_nothing);
  return test_summary();
}
