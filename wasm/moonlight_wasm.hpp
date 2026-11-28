#include <atomic>
#include <chrono>
#include <memory>
#include <queue>

#include <emscripten/bind.h>
#include <emscripten/html5.h>
#include <emscripten/val.h>
#include <pthread.h>
#include <future>
#include <string>

#include <Limelight.h>
#include <opus_multistream.h>

#include "lib.hpp"
#include "stream_threads.hpp"

#include "samsung/wasm/elementary_media_stream_source.h"
#include "samsung/wasm/elementary_media_stream_source_listener.h"
#include "samsung/wasm/elementary_media_track.h"
#include "samsung/wasm/elementary_media_track_listener.h"
#include "samsung/html/html_media_element.h"
#include "samsung/html/html_media_element_listener.h"

#define DR_FLAG_FORCE_SW_DECODE 0x01

// These will mostly be I/O bound so we'll create
// a bunch to allow more concurrent server requests
// since our HTTP request library is synchronous.
#define HTTP_HANDLER_THREADS 8

#define MIN(a, b) ((a) < (b) ? (a) : (b))
#define MAX(a, b) ((a) > (b) ? (a) : (b))

struct MessageResult {
  std::string type;
  emscripten::val ret;

  MessageResult(std::string t = "", emscripten::val r = emscripten::val::null())
    : type(t), ret(r) {}

  static MessageResult Resolve(emscripten::val r = emscripten::val::null()) {
    return {"resolve", r};
  }
  static MessageResult Reject(emscripten::val r = emscripten::val::null()) {
    return {"reject", r};
  }
};

typedef struct _VIDEO_STATS {
  uint32_t receivedFrames;
  uint32_t decodedFrames;
  uint32_t renderedFrames;
  uint32_t totalFrames;
  uint32_t networkDroppedFrames;
  uint16_t minHostProcessingLatency;
  uint16_t maxHostProcessingLatency;
  uint32_t totalHostProcessingLatency;
  uint32_t framesWithHostProcessingLatency;
  // The time a frame spends in each stage on the TV, summed over the frames of the stats window, in microseconds
  // (LiGetMicroseconds() and the times of the decode unit in microseconds): from the first to the last packet of the
  // frame and in the decode unit queue (per decoded frame), held back by the frame pacing (per decoded frame) and
  // handed to the video player (per rendered frame). 64 bits, since the totals of a session pass 2^32 us.
  uint64_t totalReassemblyTimeUs;
  uint64_t totalDecodeTimeUs;
  uint64_t totalPacerTimeUs;
  uint64_t totalRenderTimeUs;
  // The longest of these times of a single frame of the window, in microseconds
  uint32_t maxReassemblyTimeUs;
  uint32_t maxDecodeTimeUs;
  uint32_t maxPacerTimeUs;
  uint32_t maxRenderTimeUs;
  // How fast the data packets of the frames arrived (arrivalTimeUs and arrivalBytes of the decode unit,
  // frame_arrival.hpp): the time in microseconds and the bytes at IP level, summed over the frames of the window that
  // have them, and the number of these frames
  uint64_t totalArrivalTimeUs;
  uint64_t totalArrivalBytes;
  uint32_t arrivalFrames;
  uint32_t lastRtt;
  uint32_t lastRttVariance;
  float totalFps;
  float receivedFps;
  float decodedFps;
  float renderedFps;
  float receivedBitrate;
  uint32_t measurementStartTimestamp;
} VIDEO_STATS, *PVIDEO_STATS;

enum class LoadResult {
  Success, CertErr, PrivateKeyErr
};

// Audio backend used to render the decoded Opus stream
enum class AudioBackend {
  Emss, // Elementary Media Stream Source: the original Samsung implementation
  WebAudio, // Web Audio: the scheduler implemented in platform/audio.js
  Disabled // No audio output: the audio stream is discarded, for setups that play it through another device
};

constexpr const char* kCanvasName = "#wasm_module";

// Error code reported when the TV rejects the video stream or doesn't start it in time,
// which usually means the TV doesn't support the selected resolution or frame rate
#define ERROR_VIDEO_SETUP_FAILED -200
// The TV's video player failed or permanently rejected the frames after the stream had started
#define ERROR_VIDEO_PLAYER_FAILED -201

class MoonlightInstance {
  public:
  explicit MoonlightInstance();

  MessageResult StartStream(std::string host, int httpPort, std::string width, std::string height, std::string fps, std::string bitrate,
    std::string rikey, std::string rikeyid, std::string appversion, std::string gfeversion, std::string rtspurl, int serverCodecModeSupport,
    bool framePacing, bool optimizeGames, bool rumbleFeedback, bool mouseEmulation, std::string buttonMappings,
    std::string audioBackend, std::string audioConfig, bool audioSync, int audioJitterMs, bool playHostAudio, bool decryptHostAudio,
    std::string videoCodec, bool hdrMode, bool fullRange, bool gameMode, bool disableWarnings, int performanceStats,
    bool refFrameInvalidation, bool hdrMetadata, std::string controllerType, std::string surroundQuality, bool audioQos);
  void SetNextStreamOptions(bool videoQos, bool alignThreadClocks);
  MessageResult StopStream();

  MessageResult CancelRequest();

  void STUN(int callbackId);
  void Pair(int callbackId, std::string serverMajorVersion, std::string address, int httpPort, std::string randomNumber,
            std::string deviceName);
  void WakeOnLan(int callbackId, std::string macAddress, std::string subnetBroadcast);

  virtual ~MoonlightInstance();

  EM_BOOL HandleMouseDown(const EmscriptenMouseEvent& event);
  EM_BOOL HandleMouseMove(const EmscriptenMouseEvent& event);
  EM_BOOL HandleMouseUp(const EmscriptenMouseEvent& event);
  EM_BOOL HandleWheel(const EmscriptenWheelEvent& event);
  EM_BOOL HandleKeyDown(const EmscriptenKeyboardEvent& event);
  EM_BOOL HandleKeyUp(const EmscriptenKeyboardEvent& event);

  void ReportMouseMovement();

  void HandleGamepadInputState(bool rumbleFeedback, bool mouseEmulation, const std::string& buttonMappings,
                               uint8_t controllerType);
  void PollGamepads();

  void MouseLockLost();
  void DidLockMouse(int32_t result);

  void OnConnectionStopped(uint32_t unused);
  void OnConnectionStarted(uint32_t error);
  void StopConnection();
  void CancelPendingSetup();
  void CloseMediaSource();

  static void* ConnectionThreadFunc(void* context);
  static void* InputThreadFunc(void* context);
  static void* StopThreadFunc(void* context);

  static void ClStageStarting(int stage);
  static void ClStageComplete(int stage);
  static void ClStageFailed(int stage, int errorCode);
  static void ClConnectionStarted(void);
  static void ClConnectionTerminated(int errorCode);
  static void ClLogMessage(const char* format, ...);
  static void ClLibraryLogMessage(const char* format, ...);
  static void ClControllerRumble(unsigned short controllerNumber, unsigned short lowFreqMotor, unsigned short highFreqMotor);
  static void ClConnectionStatusUpdate(int connectionStatus);
  static void ClSetHdrMode(bool enabled);

  static void RequestIdrFrame();
  bool RefreshPicture();
  bool InitializeRenderingSurface(int width, int height);

  static int VidDecSetup(int videoFormat, int width, int height, int redrawRate, void* context, int drFlags);
  static int StartupVidDecSetup(int videoFormat, int width, int height, int redrawRate, void* context, int drFlags);
  static void VidDecCleanup(void);
  static int VidDecSubmitDecodeUnit(PDECODE_UNIT decodeUnit);
  static void AddVideoStats(VIDEO_STATS& src, VIDEO_STATS& dst);
  static void FormatVideoStats(VIDEO_STATS& stats, char* output, int length);
  void TogglePerformanceStats();

  static int AudDecInit(int audioConfiguration, POPUS_MULTISTREAM_CONFIGURATION opusConfig, void* context, int arFlags);
  static void AudDecCleanup(void);
  static void AudDecDecodeAndPlaySample(char* sampleData, int sampleLength);

  MessageResult MakeCert();

  MessageResult HttpInit(std::string cert, std::string privateKey, std::string myUniqueId);
  void OpenUrl(int callbackId, std::string url, std::string ppk, bool binaryResponse);

  LoadResult LoadCert(const char* certStr, const char* keyStr);

  // The RTSP session URL of the stream, which names the ports of the host (wasm/connection_ports.hpp)
  const std::string& GetRtspUrl() const { return m_RtspUrl; }

  private:
    using EmssReadyState = samsung::wasm::ElementaryMediaStreamSource::ReadyState;
    using EmssTrackCloseReason = samsung::wasm::ElementaryMediaTrack::CloseReason;
  class SourceListener
    : public samsung::wasm::ElementaryMediaStreamSourceListener {
  public:
    SourceListener(MoonlightInstance* instance);
    void OnSourceOpen() override;
    void OnSourceOpenPending() override;
    void OnSourceClosed() override;
    // An error of the media pipeline of the TV (SDK 1.39.4.7), only logged (player_errors.hpp)
    void OnPipelineError(samsung::wasm::MediaPipelineError error, const char* message) override;
  private:
    MoonlightInstance* m_Instance;
  };
  // The errors of the HTML media element that the stream plays in, only logged (player_errors.hpp)
  class MediaElementListener
    : public samsung::html::HTMLMediaElementListener {
  public:
    MediaElementListener(MoonlightInstance* instance);
    void OnError(samsung::html::MediaError error, const char* message) override;
  private:
    MoonlightInstance* m_Instance;
  };
  class AudioTrackListener
    : public samsung::wasm::ElementaryMediaTrackListener {
  public:
    AudioTrackListener(MoonlightInstance* instance);
    void OnTrackOpen() override;
    void OnTrackClosed(EmssTrackCloseReason) override;
    void OnSessionIdChanged(samsung::wasm::SessionId new_session_id) override;
  private:
    MoonlightInstance* m_Instance;
  };
  class VideoTrackListener
    : public samsung::wasm::ElementaryMediaTrackListener {
  public:
    VideoTrackListener(MoonlightInstance* instance);
    void OnTrackOpen() override;
    void OnTrackClosed(EmssTrackCloseReason) override;
    void OnSessionIdChanged(samsung::wasm::SessionId new_session_id) override;
  private:
    MoonlightInstance* m_Instance;
  };

  bool WaitFor(std::condition_variable* variable, std::function<bool()> condition, std::chrono::milliseconds timeout);
  static int MediaSetupWaitFailed(const char* step);

  // requestNumber is the number of the request among those handed over to the HTTP thread (http_hand_over_request() in
  // libgamestream/http.c), to which a cancel applies
  void OpenUrl_private(int callbackId, std::string url, std::string ppk, bool binaryResponse, int requestNumber);
  void STUN_private(int callbackId);
  void Pair_private(int callbackId, std::string serverMajorVersion, std::string address, int httpPort, std::string randomNumber,
                    std::string deviceName, int requestNumber);
  void WakeOnLan_private(int callbackId, std::string macAddress, std::string subnetBroadcast);

  void LockMouse();
  void UnlockMouse();
  void FlushMouseMovement();

  static CONNECTION_LISTENER_CALLBACKS s_ClCallbacks;
  static DECODER_RENDERER_CALLBACKS s_DrCallbacks;
  static AUDIO_RENDERER_CALLBACKS s_ArCallbacks;

  std::string m_Host;
  std::string m_AppVersion;
  std::string m_GfeVersion;
  std::string m_RtspUrl;
  int m_ServerCodecModeSupport;
  // The video format of the selected codec and HDR mode, before any fallback formats are added
  int m_RequestedVideoFormat = 0;

  bool m_FramePacingEnabled;
  AudioBackend m_AudioBackend;
  int m_AudioConfig;
  bool m_AudioSyncEnabled;
  int m_AudioJitterMs;
  // Whether a stream with more than 2 audio channels asks for the normal quality of the host with 10 ms packets
  // instead of its high quality (the setting 'Surround audio quality': Efficient), see ConnectionThreadFunc()
  bool m_EfficientSurroundAudio = false;
  bool m_DisableWarningsEnabled;
  // Level of the performance stats overlay (kPerformanceStatsOff, kPerformanceStatsCompact or kPerformanceStatsFull of
  // compact_stats.hpp). Written by TogglePerformanceStats() on the main thread or the gamepad thread and read by the
  // video decoder thread.
  std::atomic<int> m_PerformanceStatsLevel{0};
  bool m_RefFrameInvalidationEnabled;
  bool m_HdrMetadataEnabled;

  STREAM_CONFIGURATION m_StreamConfig;
  // The options of the next start (SetNextStreamOptions()), which StartStream() takes and sets back to these defaults
  bool m_NextVideoQos = true;
  bool m_NextAlignThreadClocks = false;
  // Read by the media listeners on the main thread while the connection and stop threads change it
  std::atomic<bool> m_Running;

  // The connection thread and the stop thread of the stream, and which of them is still to be joined
  // (stream_threads.hpp)
  StreamThreads m_StreamThreads;
  pthread_t m_InputThread;

  OpusMSDecoder* m_OpusDecoder;

#ifndef SAMSUNG_TIZEN_TV
  double m_LastPadTimestamps[4];
#endif
  bool m_MouseLocked;
  long m_MouseLastPosX;
  long m_MouseLastPosY;
  // The mouse movement and wheel ticks that the main thread adds up (HandleMouseMove(), HandleWheel()) and the input
  // thread sends and resets (ReportMouseMovement()); the main thread also sends the movement before a mouse button
  // (FlushMouseMovement()). Atomic, so that a movement that arrives while the input thread sends isn't lost between its
  // read and its reset. The wheel ticks (vertical and horizontal) are thousandths, since there is no atomic add for a
  // float before C++20.
  std::atomic<int32_t> m_AccumulatedMilliTicks;
  std::atomic<int32_t> m_AccumulatedMilliTicksX;
  std::atomic<int32_t> m_MouseDeltaX, m_MouseDeltaY;
  uint32_t m_HttpThreadPoolSequence;

  Dispatcher m_Dispatcher;

  std::mutex m_Mutex;
  std::condition_variable m_EmssStateChanged;
  std::condition_variable m_EmssAudioStateChanged;
  std::condition_variable m_EmssVideoStateChanged;
  EmssReadyState m_EmssReadyState;
  std::atomic<bool> m_AudioStarted;
  std::atomic<bool> m_VideoStarted;
  std::atomic<bool> m_ConnectionCancelled;
  std::atomic<samsung::wasm::SessionId> m_AudioSessionId;
  std::atomic<samsung::wasm::SessionId> m_VideoSessionId;
  // Declared before the media element, so that it exists for the whole life of the element that holds it as its
  // listener (members are built in this order and destroyed in the reverse order)
  MediaElementListener m_MediaElementListener;
  samsung::html::HTMLMediaElement m_MediaElement;
  std::unique_ptr<samsung::wasm::ElementaryMediaStreamSource> m_Source;
  SourceListener m_SourceListener;
  AudioTrackListener m_AudioTrackListener;
  VideoTrackListener m_VideoTrackListener;
  samsung::wasm::ElementaryMediaTrack m_AudioTrack;
  samsung::wasm::ElementaryMediaTrack m_VideoTrack;
  std::atomic<bool> m_SourceClosed;
  std::condition_variable m_SourceClosedCV;
  std::atomic<bool> m_SourceAttached;
};

extern MoonlightInstance* g_Instance;

void PostToJs(std::string msg);
void PostToJsAsync(std::string msg);
void PostPromiseMessage(int callbackId, const std::string& type, const std::string& response);
void PostPromiseMessage(int callbackId, const std::string& type, const std::vector<uint8_t>& response);

MessageResult makeCert();

MessageResult httpInit(std::string cert, std::string privateKey, std::string myUniqueId);
void openUrl(int callbackId, std::string url, emscripten::val ppk, bool binaryResponse);

MessageResult startStream(std::string host, int httpPort, std::string width, std::string height, std::string fps, std::string bitrate,
  std::string rikey, std::string rikeyid, std::string appversion, std::string gfeversion, std::string rtspurl, int serverCodecModeSupport,
  bool framePacing, bool optimizeGames, bool rumbleFeedback, bool mouseEmulation, std::string buttonMappings,
  std::string audioBackend, std::string audioConfig, bool audioSync, int audioJitterMs, bool playHostAudio, bool decryptHostAudio,
  std::string videoCodec, bool hdrMode, bool fullRange, bool gameMode, bool disableWarnings, int performanceStats,
  bool refFrameInvalidation, bool hdrMetadata, std::string controllerType, std::string surroundQuality, bool audioQos);
// The options of the next start request that its 34 arguments leave out: 'Prioritize picture on Wi-Fi' and 'Align
// thread clocks'. The UI calls it right before each start request; StartStream() takes them for that start only.
void setNextStreamOptions(bool videoQos, bool alignThreadClocks);
MessageResult stopStream();

MessageResult cancelRequest();

void toggleStats();
void setStreamMenuOpen(bool open);
void setStreamPageHidden(bool hidden);
void toggleMouseEmulation();
bool requestIdrFrame();
int getAudioChannelCount();
std::string takeDiagnosticLog();
void stun(int callbackId);
void pair(int callbackId, std::string serverMajorVersion, std::string address, int httpPort, std::string randomNumber, std::string uniqueId,
          std::string deviceName);
void wakeOnLan(int callbackId, std::string macAddress, std::string subnetBroadcast);

EM_BOOL handleKeyDown(int eventType, const EmscriptenKeyboardEvent* keyEvent, void* userData);
EM_BOOL handleKeyUp(int eventType, const EmscriptenKeyboardEvent* keyEvent, void* userData);
EM_BOOL handleMouseMove(int eventType, const EmscriptenMouseEvent* keyEvent, void* userData);
EM_BOOL handleMouseUp(int eventType, const EmscriptenMouseEvent* keyEvent, void* userData);
EM_BOOL handleMouseDown(int eventType, const EmscriptenMouseEvent* keyEvent, void* userData);
EM_BOOL handleWheel(int eventType, const EmscriptenWheelEvent* keyEvent, void* userData);
EM_BOOL handlePointerLockChange(int eventType, const EmscriptenPointerlockChangeEvent *pointerlockChangeEvent, void *userData);
EM_BOOL handlePointerLockError(int eventType, const void *reserved, void *userData);

void onConnectionStarted();
void onConnectionStopped(int errorCode);
