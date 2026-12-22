#include "moonlight_wasm.hpp"
#include "audio_stream_stats.hpp"
#include "av1_hdr_metadata.hpp"
#include "compact_stats.hpp"
#include "frame_arrival.hpp"
#include "frame_intervals.hpp"
#include "host_encoder_restart.hpp"
#include "player_errors.hpp"
#include "session_report.hpp"
#include "video_config.hpp"
#include "video_track_rejection.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <condition_variable>
#include <functional>
#include <mutex>
#include <utility>
#include <vector>

#include <assert.h>
#include <pthread.h>
#include <unistd.h>

#include "samsung/wasm/elementary_audio_track_config.h"
#include "samsung/wasm/elementary_media_packet.h"
#include "samsung/wasm/elementary_video_track_config.h"
#include "samsung/html/html_media_element_listener.h"
#include "samsung/wasm/operation_result.h"

#define INITIAL_DECODE_BUFFER_LEN 1024 * 1024
#define MAX_SPS_EXTRA_SIZE 32

// Space reserved in an IDR frame for the HDR metadata: in HEVC two SEI NAL units of at most 6 + 2 + 24 + 1 bytes and
// 6 + 2 + 4 + 1 bytes, plus the emulation prevention bytes within them; in AV1 two metadata OBUs of 28 and 8 bytes
#define MAX_HDR_METADATA_SEI_SIZE 64
static_assert(kAv1HdrMetadataMaxSize <= MAX_HDR_METADATA_SEI_SIZE, "room for the AV1 HDR metadata OBUs");

// The largest the decode buffer grows to: the largest frame that moonlight-common-c reassembles (32 MiB,
// MAX_VIDEO_REASSEMBLED_FRAME_SIZE in VideoDepacketizer.c) with the room reserved in a keyframe. A keyframe of a 4K
// stream at 150 Mbps is a few MB. A larger frame is dropped with a keyframe request instead of growing the buffer in
// the fixed heap of the module, where a failed allocation aborts the module.
#define MAX_DECODE_BUFFER_LEN (32 * 1024 * 1024 + MAX_SPS_EXTRA_SIZE + MAX_HDR_METADATA_SEI_SIZE)

using std::chrono_literals::operator""s;
using std::chrono_literals::operator""ms;
using EmssReadyState = samsung::wasm::ElementaryMediaStreamSource::ReadyState;
using EmssOperationResult = samsung::wasm::OperationResult;
using EmssAsyncResult = samsung::wasm::OperationResult;
using HTMLAsyncResult = samsung::wasm::OperationResult;
using TimeStamp = samsung::wasm::Seconds;

static constexpr TimeStamp kFrameTimeMargin = 0.5ms;
static constexpr TimeStamp kPacingSpinTime = 0.2ms;
static constexpr TimeStamp kTimeWindow = 1s;
// The frames waiting in the decode unit queue behind a held frame that show a fall of the arrival time (see
// VidDecSubmitDecodeUnit); the queue holds 15
static constexpr int kPacingPendingFramesForFall = 4;
// A window of the frame pacer ends once it is a second long and has this many frames, so that a window with only a few
// new images (e.g. a static desktop, one image a second between the duplicates of Sunshine, see
// UpdatePresentationTimestamp) doesn't set the time difference from one or two of them
static constexpr size_t kPacingWindowMinFrames = 4;
static constexpr uint32_t kSampleRate = 48000;

// Maximum time to wait for each step of the media pipeline setup. The TV normally completes each
// step well within a second, but never completes some of them when it doesn't support the stream.
static constexpr std::chrono::milliseconds kMediaSetupTimeout{5000};

// Maximum luma sample rate of HEVC and AV1 level 5.1, which covers 4K at up to 64 FPS. Faster
// streams (e.g. 4K at 90 or 120 FPS) need level 5.2, which the TVs with a 120 Hz panel and a
// decoder for HEVC and AV1 at 3840x2160 and 120 FPS decode. The warnings of the UI use the same
// value (LEVEL_51_MAX_LUMA_SAMPLE_RATE in wasm/platform/tv_profile.js).
static constexpr uint64_t kLevel51MaxLumaSampleRate = 534773760;

static uint32_t s_VideoFormat = 0;
static uint32_t s_Width = 0;
static uint32_t s_Height = 0;
static uint32_t s_Framerate = 0;

static std::vector<unsigned char> s_DecodeBuffer;

static TimeStamp s_frameDuration;
static TimeStamp s_pktPts;

// The capture time of the host (decodeUnit->presentationTimeMs) is the 90 kHz RTP timestamp divided by 90 and rounded
// down to whole milliseconds, so it takes the values 0 to 47,721,858 and wraps after 2^32 / 90 ms, about 13.3 hours
// after the stream started
static constexpr uint32_t kHostTimeWrapMs = 47721859;

// The presentation timestamps follow a gap of the capture times up to this long, which covers the longest network
// outage that a stream survives (moonlight-common-c ends the connection when its control stream hears nothing from the
// host for 10 s, the enet_peer_timeout() of ControlStream.c). A longer gap, a capture time more than
// kHostTimeMaxBackStepMs behind the previous one (a new clock of the host: a frame that the host encoded again is
// stamped at most a few frame durations after the capture time of the next new image), and the frames that were
// discarded while the video track was closed are a break in the stream, after which the timestamps go on by one frame
// duration, as they did before they followed the capture times
static constexpr uint32_t kHostTimeMaxGapMs = 10000;
static constexpr uint32_t kHostTimeMaxBackStepMs = 100;

// What the capture times of the host tell about when it sent the frames. Sunshine sends a frame on the tick of the
// stream rate as long as its display has a new image by then (the frame pacing groups of display_base.cpp), and stamps
// it with the time of its capture: on Linux the time its capture timer woke up, so the capture times carry the noise
// of that timer, which on a busy host now and then wakes up several milliseconds late (and the frame goes out that much
// later), and on Windows the present time of the latest desktop update (display_vram.cpp, display_wgc.cpp). So the
// capture times of a Windows host whose display refreshes faster than the stream rate lie on the grid of that display,
// up to one of its refreshes before the tick the frame was sent on: at 120 FPS from 144 Hz they step by 7, 7, 7, 7 and
// 14 ms instead of 8.3 ms, and from a display only slightly faster than the stream rate (60.06 Hz at 60 FPS, 120.12 Hz
// at 120 FPS, 119.88 Hz at 60 FPS) they drift against the tick by 1 ms per second and then jump back by a refresh. A
// display that is slower than the stream rate (59.94 Hz at 60 FPS) or has a variable refresh rate below it misses
// ticks, and Sunshine then sends each frame at its present, the time it is stamped with. A frame that Sunshine encodes
// again from the previous image (when no new image comes within the time of its minimum frame rate, or a keyframe is
// requested without one) carries no host processing latency and the end of the send of the frame before as its capture
// time (stream.cpp). Frames lost on the network leave a gap in the frame numbers.
//
// The timestamps therefore move on by one frame duration per frame and one per frame number missing (exactly the
// losses, and the grid of the ticks whatever the display grid does), and the capture times only add what they show
// for good and the arrival times confirm: a tick that the host skipped (it sends the next frame a tick later, so the
// frame arrives later too) and a host that sends at its presents. They are compared through the offset of the summed
// capture times from the timestamps, against the recent range of that offset (see UpdatePresentationTimestamp).
//
// The range of that offset: the frames that the host stamped right at their tick lie at its top, the others of a
// display grid up to a refresh below it. Its top rises to an offset that two frames in a row exceed it by (a single
// capture time that came late stays out), and the timestamps follow a top above kHostOffsetBandMs by at most
// kHostOffsetCorrectionMs per frame, which follows a host display at 59.94 Hz (1 ms per second later) and moves a frame
// by much less than a refresh of the TV; such a move shifts the whole range. For a host whose capture times lie on the
// ticks, they only follow the top as far as two frames that arrived on time (see kHostStampConfirmMs) reached it within
// each of the latest two periods of kHostTopConfirmMs of capture time: two capture times in a row that came late (a
// busy Linux host whose capture timer now and then wakes up 2 to 6 ms late, and sends the frame that much later) lifted
// the top for good, and the timestamps followed it by up to 5 ms, which the frame pacer took as frames that arrived
// that much earlier until its next window (at 90 FPS on a 120 Hz TV, 30% more frames off their refresh in the first 20
// s of a stream). The capture times of a display grid spread more than kHostTimeLeadMs below its top, which the
// timestamps follow as it is: at 120 FPS from 165 Hz only every eighth frame is stamped right at its tick, the ticks
// move when Sunshine starts its frame pacing anew (after a capture that woke up late took the last image before the
// next tick), and a top that waited for two frames in a row to confirm it (a79cb97) held the timestamps up to 2 ms
// below it, which put the frames at the top of the grid more than kHostTimeLeadMs ahead (with 2% of the captures late,
// 38 per 1000 frames off their refresh, 31 without a confirmation, 32 now). The top only falls back while the host is
// irregular (within kHostSteadyMs of a skipped tick or of following the capture times directly), by kHostOffsetDecayMs
// per kHostOffsetDecayFrameMs of capture time (1.2 ms per second), which follows a host display at 60.06 Hz that sends
// at its presents in a 120 FPS stream, one tick late at every frame. Capture times that lag the tick more and more (a
// display slightly faster than the stream rate) therefore don't pull the timestamps along: that moved them by 1 ms per
// second, and the jump of the capture times back by a refresh then looked like a skipped tick, a stutter every 16.7 s
// at 60.06 Hz. The bottom of the range rises back by the same rate at any time.
static constexpr double kHostOffsetDecayMs = 0.02;
static constexpr double kHostOffsetDecayFrameMs = 1000.0 / 60;
static constexpr double kHostOffsetBandMs = 1.0;
static constexpr double kHostOffsetCorrectionMs = 0.1;
static constexpr double kHostTopConfirmMs = 250;
// A capture time more than kHostTimeLeadMs ahead of the timestamp makes the timestamps follow the capture times
// directly, e.g. for a game below the stream rate on a display with a variable refresh rate, whose frames come 17 to
// 21 ms apart at 60 FPS
static constexpr double kHostTimeLeadMs = 3.0;
// The resolution of the capture times: the RTP timestamp of the host divided by 90, rounded down to whole milliseconds.
// V-synced frames at whole frame durations that aren't whole milliseconds (16.67 ms for 60 FPS content in a 120 FPS
// stream, 33.33 ms for 30 in 60, 41.67 ms for 24 in 120) step by 16 and 17 ms, so the timestamps that follow the
// capture times never came back onto the grid (only an interval of exactly whole frame durations brought them back),
// after a game below the stream rate on a display with a variable refresh rate went over to such content: up to 1 ms
// off the grid, 60 to 77 per 1000 frames off their refresh instead of 32 to 51. Two intervals in a row of more than one
// frame duration that end within this resolution of the grid keep the grid instead.
static constexpr double kHostStampResolutionMs = 1.0;
// A tick that the host skipped is only counted when it fits the range better by kFrameCountBiasMs, or by half the
// width of the range where that is more (capture times with more noise, or a host at its own pace off the grid of the
// stream rate, e.g. a display at 72 Hz in a 120 FPS stream): a skipped tick counted one short shows at once, as a
// capture time too far ahead, while one counted too many would hold every later frame back by a frame duration
static constexpr double kFrameCountBiasMs = 1.0;
// A host that kept to the grid of the stream rate for kHostSteadyMs (from the start of the stream on, or since it last
// skipped a tick or ran off the grid) most likely still does. A frame whose capture time then looks like the host
// skipped one tick, or runs more than kHostTimeLeadMs ahead, keeps one frame duration and the range, and the next frame
// tells: a capture timer that woke up late puts the next frame back on the grid. When the next frame shows the same,
// the arrival times of the two frames decide: a skipped tick or a host off the grid delays them by about as much as the
// capture times show (at least by kHostStampConfirmMs on average), while the capture times of a display grid that came
// back by a refresh, or of a range that hadn't seen the top of that grid yet, don't, and are taken as a shift of the
// capture times (the summed capture times move back by it) instead of moving the timestamps. A tick skipped within
// kHostSteadyMs of another one, or a pause of the host for longer than a tick, is counted at once. Two frames that ran
// ahead of a steady host and arrived later as well make the timestamps follow the capture times; when the frame after
// them is back on the grid of before, and arrives on it too (less than half a frame duration later than the usual
// arrival time from before them), they were two frames that the capture timer took late, and the timestamp, the range
// and the steady host come back as they were (the timestamps kept the shift of up to 3 ms, and the host counted as
// irregular for a second, in which the next frame that came late was followed at once). A frame that arrives a frame
// duration later follows a tick that the host skipped after a capture that came late (on Windows the late capture took
// the next image of the display, and the next tick had none), which its capture time doesn't show: going back to the
// grid of before then held every later frame a frame duration short, and the frame pacer passed them straight through
// until its windows caught up (at 120 FPS from 165 Hz with 5% of the captures late, 37 instead of 31 per 1000 frames
// off their refresh).
static constexpr double kHostSteadyMs = 1000;
static constexpr double kHostStampConfirmMs = 1.5;
// The usual arrival time of a frame relative to its timestamp is the median of those of the latest kArrivalHistory
// frames
static constexpr int kArrivalHistory = 16;
// A frame whose capture time repeats the one before, or steps back, and that arrives more than
// kRepeatedStampEarlyFrames frame durations earlier than the usual arrival time for its frame duration is the same
// image encoded again, sent right after it: it takes 1 ms instead of a frame duration (another frame on its tick takes
// a frame duration, as a single frame taken for 1 ms would make every later frame look late by a frame duration). Much
// the same goes for a frame after frames lost on the network whose capture time adds less than half a frame duration
// to the lost frames and that arrives that much earlier than the usual arrival time for its timestamp, or that is a
// keyframe whenever it arrives: the keyframe that a host without the duplicate mark of Sunshine (no host processing
// latency) encodes again from the previous image after a loss, stamped with the end of the send of the frame before (a
// keyframe of a new image adds about a frame duration). It is a duplicate: it takes only the frames lost before it,
// without a frame duration of its own (taken for a frame of the grid, it put the timestamps a frame ahead of the host
// after every loss: 17 instead of 1.5 per 1000 frames off their refresh at 60 FPS with 1% lost; a large keyframe that
// came late held every later frame a frame duration longer until the next window, 20 instead of 10 per 1000).
static constexpr double kRepeatedStampEarlyFrames = 0.6;
// Capture times more than kHostOffsetResetFrames frame durations below the top of the range: the timestamps ran ahead
// of the host by whole frames (e.g. an earlier frame encoded again was lost, or the clock of the host stepped back), so
// the summed capture times move on by those frames, and the range goes on to show the skipped ticks
static constexpr double kHostOffsetResetFrames = 1.5;

// The presentation timestamps that follow the capture times of the host (see UpdatePresentationTimestamp): the latest
// capture time, the time the host has advanced since the first frame of the stream, the timestamp, and the timestamp of
// the latest frame that wasn't a duplicate, or of a duplicate after frames lost on the network (the next frame goes on
// from it), in milliseconds, whether frames were discarded since the latest one because the video track was closed (the
// first frame of a stream clears it), and whether the host reported its processing latency for a frame of the stream
// (Sunshine does for every frame but a duplicate)
static bool s_HaveHostTime = false;
static uint32_t s_LastHostTimeMs = 0;
static double s_HostElapsedMs = 0;
static double s_PtsMs = 0;
static double s_GridPtsMs = 0;
static bool s_HostTimeBreak = false;
static bool s_HostReportsLatency = false;

// The offset of the time the host has advanced from the timestamp (s_HostElapsedMs - s_PtsMs) after the latest frame
// and the top and bottom of its recent range, in milliseconds, and whether the timestamps follow the capture times
// directly
static double s_HostOffsetMs = 0;
static double s_HostOffsetTopMs = 0;
static double s_HostOffsetBottomMs = 0;
static bool s_FollowingHostTime = false;
// Whether the latest interval, while the timestamps followed the capture times, ended within kHostStampResolutionMs of
// the grid (see kHostStampResolutionMs)
static bool s_HostIntervalOnGrid = false;

// When the host last skipped a tick of the stream rate or ran off its grid (s_HostElapsedMs), until when the top of the
// range falls back, and whether the latest frame waits for the next one to tell whether it did, with how far its offset
// was above the top of the range and how much later than usual it arrived, in milliseconds, and whether the host was
// steady then (see kHostSteadyMs)
static double s_HostIrregularMs = 0;
static double s_HostDecayUntilMs = 0;
static bool s_HostTimeWaiting = false;
static double s_WaitStampExcessMs = 0;
static double s_WaitArrivalExcessMs = 0;
static bool s_WaitWasSteady = false;

// The offset that two frames that arrived on time reached (see the range) in the current period of kHostTopConfirmMs
// of capture time and in the one before, the highest offset of such a frame in the current period, in milliseconds, and
// when the current period started (s_HostElapsedMs); kNoHostOffset before such frames
static constexpr double kNoHostOffset = -1e9;
static double s_HostConfirmedTopMs[2] = {};
static double s_HostPeriodHighestMs = 0;
static double s_HostPeriodStartMs = 0;

// Two frames that ran ahead of a steady host, which the timestamps follow for one frame: whether they may have been
// late capture times only (see kHostSteadyMs), and the timestamp the second one would have had on the grid of before,
// with the range, its periods, the state of the steady host and the usual arrival time from before them
struct HostOffsetState {
  double topMs;
  double bottomMs;
  double confirmedTopMs[2];
  double periodHighestMs;
  double periodStartMs;
  double irregularMs;
  double decayUntilMs;
  double arrivalReferenceMs;
};
static bool s_LateFramesFollowed = false;
static double s_LateFramesGridMs = 0;
static HostOffsetState s_BeforeLateFrames = {};

// The arrival times of the latest frames relative to their timestamps, in milliseconds, in a ring of kArrivalHistory,
// and the number of frames recorded since the stream started or broke
static double s_ArrivalLatenessMs[kArrivalHistory] = {};
static unsigned s_ArrivalCount = 0;

static TimeStamp s_ptsDiff;
static TimeStamp s_lastSec;

// Pacing offset calculated from the previous time window, which a rise of the offset has to be supported by
static TimeStamp s_lastWindowOffset;

// The earliest arrival of a frame relative to its timestamp in each of the last two time windows and the allowance for
// the arrival jitter that the time difference of the last window added to the usual arrival time, in seconds, and
// whether the time difference followed a fall of the arrival time with the frame before (see VidDecSubmitDecodeUnit).
// The first two windows of a stream have no such windows before them, so they follow a fall at their end only, as the
// pacer did before.
static constexpr double kNoPacingWindowYet = -1e9;
static double s_WindowMinLateness[2] = {kNoPacingWindowYet, kNoPacingWindowYet};
static double s_PacingJitterAllowance = 0;
static bool s_FollowingLatencyFall = false;

// Arrival times of the frames in the current pacing window relative to their presentation timestamps, in seconds
static std::vector<double> s_PacingLateness;

static std::chrono::time_point<std::chrono::steady_clock> s_firstAppend;
static std::chrono::time_point<std::chrono::steady_clock> s_lastTime;

static bool s_hasFirstFrame = false;
static bool s_FramePacingEnabled = false;
static bool s_HdrMetadataEnabled = false;
// The results of InsertAv1HdrMetadata() (one bit each) that the stream has logged, so that each shows once per stream
static unsigned s_Av1HdrMetadataLogged = 0;
// Whether the stream has logged a frame larger than MAX_DECODE_BUFFER_LEN, so that the line shows once per stream
static bool s_OversizedFrameLogged = false;

// Start the HDR metadata state of a new stream: whether 'HDR static metadata' is on, and nothing logged about it yet
static void ResetHdrMetadataState(bool enabled) {
  s_HdrMetadataEnabled = enabled;
  s_Av1HdrMetadataLogged = 0;
}

static uint32_t total_bytes = 0;
// The bytes of the stats window before the current one, so that the bitrate of the statistics covers the same two
// windows as their frame rates
static uint32_t s_LastWndBytes = 0;
static int m_LastFrameNumber = 0;

// IDR frames received after the first one that the host sent to recover the stream after a loss. Not counted are
// the ones this client requested itself when the video track (re)opens or the HDR metadata changes (flagged from
// the main thread, consumed by the decoder thread), the ones that follow a reset of the video pipeline by
// moonlight-common-c, which the video pipeline reset count already shows (s_ResetsAtLastIdr), and the first one of a
// new encoder that the host started during the stream (host_encoder_restart.hpp).
static bool s_ReceivedFirstIdrFrame = false;
static uint32_t s_RecoveryIdrFrames = 0;
static uint32_t s_ResetsAtLastIdr = 0;

// Client-side causes of an IDR frame (a request of this client, a video pipeline reset) that no IDR frame has answered
// yet, and when they were last booked. Each IDR frame answers one cause, so that the second IDR frame of a reopened
// track (requested on reopen, then again by the reset after the rejected P-frame) isn't counted either. Causes the
// host answered with a single IDR frame expire, so that they can't hide a later recovery.
static uint32_t s_PendingIdrCauses = 0;
static uint64_t s_PendingIdrCausesMs = 0;
static constexpr uint64_t kIdrCauseTimeoutMs = 500;

// Frames that the client dropped itself (decode unit queue overflow or decoder refresh), which moonlight-common-c
// counts separately, so that the overlay doesn't report them as frames lost on the network
static uint32_t s_LastClientDroppedFrames = 0;
static uint32_t s_SessionTvDroppedFrames = 0;

// Frames that arrived while the video track of the TV was closed (e.g. while the app was hidden), which are
// counted as neither network nor TV drops and only logged once the track is open again
static uint32_t s_FramesDiscardedWhileClosed = 0;

// Results of AppendPacket that the player of the TV rejects a frame with, as values of
// samsung::wasm::OperationResult (the same as EmssCommon.Result of the EMSS glue)
static constexpr int kAppendResultInvalidFramerate = 24;
static constexpr int kAppendResultInvalidResolution = 25;
static constexpr int kAppendResultBufferFull = 29;
static constexpr int kAppendResultExpectsKeyframe = 30;
static constexpr int kAppendResultIgnored = 31;
static constexpr int kAppendResultInvalidTrackState = 35;
static constexpr int kAppendResultInvalidVideoParameters = 36;
static constexpr int kAppendResultCodes = 64;

// Shortest time that a frame is retried for while the buffer of the player is full (see VidDecSubmitDecodeUnit)
static constexpr uint32_t kAppendBufferFullMinRetryMs = 16;

// Rejected frames of the session by kind for the overlay, and by result code for the log
static uint32_t s_AppendBufferFull = 0;
static uint32_t s_AppendBufferFullRecovered = 0;
static uint32_t s_AppendKeyframeRequired = 0;
static uint32_t s_AppendTrackNotReady = 0;
static uint32_t s_AppendOtherFailures = 0;
static int s_AppendLastFailureCode = 0;
static uint32_t s_AppendFailuresByCode[kAppendResultCodes] = {};

// A mode the player rejects as unsupported ends the stream once the rejections repeat and no frame was accepted
// for this long since the last accepted frame or the last (re)opening of the track, so that the player can
// reconfigure briefly without the stream ending (see VidDecSubmitDecodeUnit)
static constexpr uint64_t kRejectedModeTimeoutMs = 3000;
static constexpr uint32_t kRejectedModeMinFailures = 3;
static uint64_t s_LastAppendSuccessMs = 0;
static std::atomic<uint64_t> s_VideoTrackOpenMs{0};
static uint32_t s_RejectedModeFailures = 0;
static bool s_AnyAppendSucceeded = false;
static bool s_TerminatingStream = false;

// The media source of the TV failed before the connection was fully started, which the decoder thread then ends the
// stream for (see VideoTrackListener::OnTrackClosed)
static std::atomic<bool> s_VideoSourceFailed{false};

// Top of the WASM heap when the stream was set up, for the heap growth of the stream in the overlay
static uintptr_t s_HeapTopAtSetup = 0;

// Size of the WASM memory, which is fixed (TOTAL_MEMORY in CMakeLists.txt)
static constexpr uint32_t kWasmMemoryMb = 128;

// When the video decoder of the stream was set up, for the duration in the report of the session (session_report.hpp)
static uint64_t s_SessionStartMs = 0;

// Highest number of frames waiting in the decode unit queue during the current stats window, and during the window
// before it: the full statistics show the higher one, since they come at every second window (kFullStatsWindows)
static int s_PendingFramesMax = 0;
static int s_LastWndPendingFramesMax = 0;
// The highest average frame receive time of a stats window of the stream that counts (IsReceiveTimeWindowCounted() in
// session_report.hpp), in hundredths of a millisecond, for the report of the session
static uint32_t s_ReceiveTimePeakX100 = 0;
// The stats windows until the next message of the full statistics (IsFullStatsWindowDue() in compact_stats.hpp), kept
// by the video decoder thread
static int s_FullStatsWindowsToSkip = 0;

// Measurement of the frame rate of the host from its capture timestamps (see UpdateHostFrameRate)
static constexpr uint32_t kHostFrameRateWindowMs = 30000;
static constexpr uint32_t kHostFrameRateMaxGapMs = 1000;
static bool s_HostRateWindowOpen = false;
static uint32_t s_HostRateStartPts = 0;
static uint32_t s_HostRateLastPts = 0;
static int s_HostRateStartFrame = 0;
static int s_HostRateRepeats = 0;
static float s_HostFrameRate = 0.0f;
// The highest host frame rate of a completed window of the stream, for the report of the session (session_report.hpp)
static float s_HostFrameRateBest = 0.0f;
// The windows that count for the lowest host frame rate of the report, without the first one of the stream and the
// ones of a paused host (AddHostRateWindow() in session_report.hpp)
static HostRateWindows s_HostRateWindows;
static std::atomic<bool> s_ExpectedIdrFrame{false};

// The text of the full statistics, formatted on the video decoder thread only
static std::string s_StatString = "";

// The regularity of the frame intervals (see frame_intervals.hpp): the previous frame of the host and of the video
// player, and their intervals in the current stats window (index s_FrameIntervalWindow) and the previous one. Only the
// video decoder thread uses them.
static FrameIntervalClock s_HostIntervalClock;
static FrameIntervalClock s_PlayerIntervalClock;
static FrameIntervalWindow s_HostIntervals[2];
static FrameIntervalWindow s_PlayerIntervals[2];
static int s_FrameIntervalWindow = 0;

// The previous reading of the audio data rate for the overlay (see FormatAudioStreamStats), on the decoder thread
static AudioRateWindow s_AudioRateWindow;

static VIDEO_STATS m_ActiveWndVideoStats;
static VIDEO_STATS m_LastWndVideoStats;
static VIDEO_STATS m_GlobalVideoStats;

// Name of a reason the TV closed a media track for, in the order of samsung::wasm::ElementaryMediaTrack::CloseReason
// (the same as EmssCommon.CloseReason of the EMSS glue)
static constexpr int kCloseReasonSourceError = 1;
static const char* CloseReasonName(int reason) {
  static const char* const kNames[] = {
    "source closed", "source error", "source detached", "source suspended", "track disabled", "track ended",
    "track seeking", "unknown"
  };
  return reason >= 0 && reason < (int)(sizeof(kNames) / sizeof(kNames[0])) ? kNames[reason] : "unknown";
}

MoonlightInstance::SourceListener::SourceListener(
  MoonlightInstance* instance
) : m_Instance(instance) {}

void MoonlightInstance::SourceListener::OnSourceOpen() {
  ClLogMessage("EMSS::OnOpen\n");
  std::unique_lock<std::mutex> lock(m_Instance->m_Mutex);
  m_Instance->m_EmssReadyState = EmssReadyState::kOpen;
  m_Instance->m_EmssStateChanged.notify_all();
}

void MoonlightInstance::SourceListener::OnSourceOpenPending() {
  ClLogMessage("EMSS::OnOpenPending\n");
  std::unique_lock<std::mutex> lock(m_Instance->m_Mutex);
  m_Instance->m_EmssReadyState = EmssReadyState::kOpenPending;
  m_Instance->m_EmssStateChanged.notify_all();
}

void MoonlightInstance::SourceListener::OnSourceClosed() {
  ClLogMessage("EMSS::OnClosed\n");
  std::unique_lock<std::mutex> lock(m_Instance->m_Mutex);
  m_Instance->m_EmssReadyState = EmssReadyState::kClosed;
  m_Instance->m_EmssStateChanged.notify_all();
}

// An error of the media pipeline of the TV. It is only logged, with its text copied at once (player_errors.hpp): what
// the stream does about a failed player stays with the track close (VideoTrackListener::OnTrackClosed()) and the
// results of AppendPacket, until the logs show whether this error comes without them.
void MoonlightInstance::SourceListener::OnPipelineError(samsung::wasm::MediaPipelineError error, const char* message) {
  const int code = static_cast<int>(error);
  ClLogMessage("%s", FormatPlayerErrorLog("EMSS::OnPipelineError", code, MediaPipelineErrorName(code), message,
    m_Instance->m_Running).c_str());
}

MoonlightInstance::MediaElementListener::MediaElementListener(
  MoonlightInstance* instance
) : m_Instance(instance) {}

// An error of the HTML media element, which is only logged as well. It also comes while the app detaches the player
// at the end of a stream, which the line tells apart. Where the SDK emulates the pipeline errors of an older player,
// the same error also logs one or two OnPipelineError lines of a general error (see FormatPlayerErrorLog()).
void MoonlightInstance::MediaElementListener::OnError(samsung::html::MediaError error, const char* message) {
  const int code = static_cast<int>(error);
  ClLogMessage("%s", FormatPlayerErrorLog("HTMLMediaElement::OnError", code, MediaElementErrorName(code), message,
    m_Instance->m_Running).c_str());
}

MoonlightInstance::AudioTrackListener::AudioTrackListener(
  MoonlightInstance* instance
) : m_Instance(instance) {}

void MoonlightInstance::AudioTrackListener::OnTrackOpen() {
  ClLogMessage("AUDIO ElementaryMediaTrack::OnTrackOpen\n");
  std::unique_lock<std::mutex> lock(m_Instance->m_Mutex);
  m_Instance->m_AudioStarted = true;
  m_Instance->m_EmssAudioStateChanged.notify_all();
}

void MoonlightInstance::AudioTrackListener::OnTrackClosed(samsung::wasm::ElementaryMediaTrack::CloseReason reason) {
  ClLogMessage("AUDIO ElementaryMediaTrack::OnTrackClosed (reason %d: %s)\n", static_cast<int>(reason), CloseReasonName(static_cast<int>(reason)));
  std::unique_lock<std::mutex> lock(m_Instance->m_Mutex);
  m_Instance->m_AudioStarted = false;
}

void MoonlightInstance::AudioTrackListener::OnSessionIdChanged(samsung::wasm::SessionId new_session_id) {
  ClLogMessage("AUDIO ElementaryMediaTrack::OnSessionIdChanged\n");
  std::unique_lock<std::mutex> lock(m_Instance->m_Mutex);
  m_Instance->m_AudioSessionId.store(new_session_id);
}

MoonlightInstance::VideoTrackListener::VideoTrackListener(
  MoonlightInstance* instance
) : m_Instance(instance) {}

void MoonlightInstance::VideoTrackListener::OnTrackOpen() {
  // The track opens once at the start of the stream, and again during it after the TV closed it (e.g. while the app
  // was hidden). Either way the player needs an IDR frame to start from.
  const bool reopened = m_Instance->m_Running;
  ClLogMessage("VIDEO ElementaryMediaTrack::OnTrackOpen%s\n", reopened ? " (reopened during the stream)" : "");
  s_VideoTrackOpenMs.store(LiGetMillis());
  // Tell the front end, which ends a stream whose video the TV took away while the app is hidden
  if (reopened) {
    PostToJs(std::string("VideoTrackOpened"));
  }
  std::unique_lock<std::mutex> lock(m_Instance->m_Mutex);
  m_Instance->m_VideoStarted = true;
  m_Instance->m_EmssVideoStateChanged.notify_all();
  RequestIdrFrame();
}

void MoonlightInstance::VideoTrackListener::OnTrackClosed(samsung::wasm::ElementaryMediaTrack::CloseReason reason) {
  const int closeReason = static_cast<int>(reason);
  ClLogMessage("VIDEO ElementaryMediaTrack::OnTrackClosed (reason %d: %s)\n", closeReason, CloseReasonName(closeReason));
  {
    std::unique_lock<std::mutex> lock(m_Instance->m_Mutex);
    m_Instance->m_VideoStarted = false;
  }

  // Tell the front end, which ends a stream whose video the TV took away while the app is hidden (another app took
  // over the video decoder), but leaves it running behind an overlay of the TV
  if (m_Instance->m_Running) {
    PostToJs(std::string("VideoTrackClosed: ") + std::to_string(closeReason));
  }

  // The app never reopens a media source that failed, so the picture would stay frozen. End the stream with a
  // message instead, the same way as a stop request does. This runs on the main thread, like a stop request of the
  // remote (StopStream()), but not every stop does: the stop combination of a controller calls stopStream() from the
  // input thread (PollGamepads() in gamepad.cpp), so OnConnectionStopped() also runs there. That works: only the
  // first stop of a start goes on (IssueStop() in stream_threads.hpp), and the stop thread joins the input thread
  // afterwards. While the connection is still being started, the next frame on the decoder thread ends it through
  // moonlight-common-c.
  if (closeReason == kCloseReasonSourceError) {
    ClLogMessage("The video player of the TV failed during the stream\n");
    if (m_Instance->m_Running) {
      m_Instance->CancelPendingSetup();
      m_Instance->OnConnectionStopped(ERROR_VIDEO_PLAYER_FAILED);
    } else {
      s_VideoSourceFailed = true;
    }
  }
}

void MoonlightInstance::VideoTrackListener::OnSessionIdChanged(samsung::wasm::SessionId new_session_id) {
  ClLogMessage("VIDEO ElementaryMediaTrack::OnSessionIdChanged\n");
  std::unique_lock<std::mutex> lock(m_Instance->m_Mutex);
  m_Instance->m_VideoSessionId.store(new_session_id);
}

// Request an IDR frame for a reason other than recovering the stream, so the session stats don't count it as a recovery
void MoonlightInstance::RequestIdrFrame() {
  s_ExpectedIdrFrame.store(true);
  LiRequestIdrFrame();
}

// 'Refresh picture' of the Stream Menu (requestIdrFrame() in main.cpp, on the main thread): ask the host for a keyframe,
// which replaces a corrupted picture at once. Sunshine sends keyframes only on request, so without one a corruption that
// no frame loss reported stays on the screen. Only while the connection runs: the event and the queue that
// LiRequestIdrFrame() uses exist only between LiStartConnection() and LiStopConnection(). Returns whether it asked.
bool MoonlightInstance::RefreshPicture() {
  if (!m_Running) {
    return false;
  }
  RequestIdrFrame();
  return true;
}

// The host sends its HDR metadata over the control channel, which can arrive after the first IDR frame was
// submitted, or change when the host display switches HDR on mid-stream. The metadata (HEVC SEI messages, AV1 metadata
// OBUs) only goes into IDR frames, so request one when the metadata becomes available during the stream. Before the
// track is open, OnTrackOpen requests the IDR frame anyway.
void MoonlightInstance::ClSetHdrMode(bool enabled) {
  // Sunshine sends the HDR mode each time it creates a video encoder, so every message after the first of the stream
  // means that it started a new one, whose first frame is a keyframe that no loss asked for (host_encoder_restart.hpp).
  // The picture stands still meanwhile. No loss and no request of this client caused it, but keys sent to the PC can
  // (e.g. Alt + Enter from the Stream Menu, when a game then switches between exclusive fullscreen and a window).
  if (GetHostEncoderRestarts().OnHdrModeMessage(LiGetMillis())) {
    ClLogMessage("The PC restarted its video encoder (e.g. after a display, HDR or desktop change on the PC)\n");
  }
  // Only worth a keyframe when the metadata would actually go into the frame (same test as the submit path)
  SS_HDR_METADATA hdrMetadata;
  if (enabled && s_HdrMetadataEnabled && (s_VideoFormat & (VIDEO_FORMAT_MASK_H265 | VIDEO_FORMAT_MASK_AV1)) &&
      g_Instance != nullptr && g_Instance->m_VideoStarted && LiGetHdrMetadata(&hdrMetadata) &&
      hdrMetadata.maxDisplayLuminance != 0 && hdrMetadata.displayPrimaries[0].x != 0) {
    RequestIdrFrame();
  }
}

bool MoonlightInstance::InitializeRenderingSurface(int width, int height) {
  return true;
}

// Logs why a step of the media pipeline setup stopped waiting, and returns the error to report for it
int MoonlightInstance::MediaSetupWaitFailed(const char* step) {
  if (g_Instance->m_ConnectionCancelled) {
    ClLogMessage("Connection cancelled during %s wait\n", step);
    return -1;
  }
  ClLogMessage("Timed out after %lld ms during %s wait\n", (long long)kMediaSetupTimeout.count(), step);
  return ERROR_VIDEO_SETUP_FAILED;
}

int MoonlightInstance::StartupVidDecSetup(int videoFormat, int width, int height, int redrawRate, void* context, int drFlags) {
  // Bind the media source to the media element. A player that refuses it never closes the source for the wait below,
  // so the log says so before the wait ends with -200.
  auto setSrcResult = g_Instance->m_MediaElement.SetSrc(g_Instance->m_Source.get());
  if (!setSrcResult) {
    ClLogMessage("%s", FormatPlayerSetupRejectedLog("the media source of the media element", static_cast<int>(setSrcResult.operation_result)).c_str());
  }
  // Mark the source as attached, so that it gets closed if the connection fails from here on
  g_Instance->m_SourceAttached = true;
  ClLogMessage("Waiting to close\n");

  if (!g_Instance->WaitFor(&g_Instance->m_EmssStateChanged, [] {
    return g_Instance->m_EmssReadyState == EmssReadyState::kClosed;
  }, kMediaSetupTimeout)) {
    return MediaSetupWaitFailed("initial close");
  }
  ClLogMessage("Closed\n");

  // The Web Audio backend renders the audio itself in platform/audio.js, so the EMSS audio
  // track is only added when the EMSS backend is selected
  if (g_Instance->m_AudioBackend == AudioBackend::Emss) {
    samsung::wasm::ChannelLayout channelLayout; // Selected audio channel layout from audio config
    switch (CHANNEL_COUNT_FROM_AUDIO_CONFIGURATION(g_Instance->m_AudioConfig)) {
      case 2:
        channelLayout = samsung::wasm::ChannelLayout::kStereo; // Audio Channel: Stereo
        ClLogMessage("Selected channel layout for Stereo audio\n");
        break;
      case 6:
        channelLayout = samsung::wasm::ChannelLayout::k5_1; // Audio Channel: 5.1 Surround Sound
        ClLogMessage("Selected channel layout for 5.1 Surround audio\n");
        break;
      case 8:
        channelLayout = samsung::wasm::ChannelLayout::k7_1; // Audio Channel: 7.1 Surround Sound
        ClLogMessage("Selected channel layout for 7.1 Surround audio\n");
        break;
      default:
        ClLogMessage("Unable to select channel layout from audio configuration\n");
        break;
    }

    auto add_track_result = g_Instance->m_Source->AddTrack(
      samsung::wasm::ElementaryAudioTrackConfig {
        "audio/webm; codecs=\"pcm\"", // Audio Codec: Pulse Code Modulation (PCM) Profile
        {}, // Extradata: Empty
        samsung::wasm::DecodingMode::kHardware, // Decoding mode: Hardware
        samsung::wasm::SampleFormat::kS16, // Sample Format: 16-bit signed integer (S16)
        channelLayout, // Channel Layout: Stereo (2-CH), 5.1 Surround (6-CH), 7.1 Surround (8-CH)
        kSampleRate, // Sample Rate: 48 kHz (48000 Hz)
      }
    );
    if (add_track_result) {
      g_Instance->m_AudioTrack = std::move(*add_track_result);
      // Without its listener the app never learns that the track opened, and the wait for the audio start ends with -200
      auto audioListenerResult = g_Instance->m_AudioTrack.SetListener(&g_Instance->m_AudioTrackListener);
      if (!audioListenerResult) {
        ClLogMessage("%s", FormatPlayerSetupRejectedLog("the listener of the audio track", static_cast<int>(audioListenerResult.operation_result)).c_str());
      }
    } else {
      // Fail now, because a track that was never added will never open
      ClLogMessage("The TV rejected the audio track\n");
      return -1;
    }
  }

  {
    // Streams that exceed the luma sample rate of level 5.1 (e.g. 4K at 120 FPS) offer level 5.2 first,
    // so that the TV sets up its decoder for the actual stream, and fall back to level 5.1 for TVs that
    // reject it. Streams up to 4K at 60 FPS keep using level 5.1 only, which all supported TVs accept.
    const bool needsLevel52 = (uint64_t)width * height * redrawRate > kLevel51MaxLumaSampleRate;
    std::vector<std::pair<const char*, const char*>> videoProfiles; // MIME-type and profile name, in order of preference
    if (videoFormat & VIDEO_FORMAT_H264) {
      // H.264 streams above level 4.2 (e.g. 1440p at 60 FPS or 4K at 30 FPS) offer level 5.1 first, which Samsung
      // specifies for its UHD TVs, and fall back to level 4.2 for TVs that reject it (ExceedsH264Level42() in
      // video_config.hpp). Streams up to 1080p at 60 FPS keep using level 4.2 only, which every Samsung TV decodes.
      if (ExceedsH264Level42(width, height, redrawRate)) {
        videoProfiles.push_back({"video/mp4; codecs=\"avc1.640033\"", "H.264 High Level Profile 5.1"});
      }
      videoProfiles.push_back({"video/mp4; codecs=\"avc1.64002A\"", "H.264 High Level Profile 4.2"});
    } else if (videoFormat & VIDEO_FORMAT_H265) {
      if (needsLevel52) {
        videoProfiles.push_back({"video/mp4; codecs=\"hev1.1.6.L156.B0\"", "HEVC Main Level Profile 5.2"});
      }
      videoProfiles.push_back({"video/mp4; codecs=\"hev1.1.6.L153.B0\"", "HEVC Main Level Profile 5.1"});
    } else if (videoFormat & VIDEO_FORMAT_H265_MAIN10) {
      if (needsLevel52) {
        videoProfiles.push_back({"video/mp4; codecs=\"hev1.2.4.L156.B0\"", "HEVC Main10 Level Profile 5.2"});
      }
      videoProfiles.push_back({"video/mp4; codecs=\"hev1.2.4.L153.B0\"", "HEVC Main10 Level Profile 5.1"});
    } else if (videoFormat & VIDEO_FORMAT_AV1_MAIN8) {
      if (needsLevel52) {
        videoProfiles.push_back({"video/mp4; codecs=\"av01.0.14M.08\"", "AV1 Main Level Profile 5.2"});
      }
      videoProfiles.push_back({"video/mp4; codecs=\"av01.0.13M.08\"", "AV1 Main Level Profile 5.1"});
    } else if (videoFormat & VIDEO_FORMAT_AV1_MAIN10) {
      if (needsLevel52) {
        videoProfiles.push_back({"video/mp4; codecs=\"av01.0.14M.10\"", "AV1 Main10 Level Profile 5.2"});
      }
      videoProfiles.push_back({"video/mp4; codecs=\"av01.0.13M.10\"", "AV1 Main10 Level Profile 5.1"});
    } else {
      ClLogMessage("Failed to select video codec profile (videoFormat=0x%x)\n", videoFormat);
      return -1;
    }

    bool videoTrackAdded = false;
    for (const auto& videoProfile : videoProfiles) {
      ClLogMessage("Video codec profile selected: %s\n", videoProfile.second);
      ClLogMessage("Using mimeType %s\n", videoProfile.first);
      auto add_track_result = g_Instance->m_Source->AddTrack(
        samsung::wasm::ElementaryVideoTrackConfig {
          videoProfile.first, // MIME-type: Selected Video Format
          {}, // Extradata: Empty
          samsung::wasm::DecodingMode::kHardware, // Decoding mode: Hardware
          static_cast<uint32_t>(width), // Video resolution: Width
          static_cast<uint32_t>(height), // Video resolution: Height
          static_cast<uint32_t>(redrawRate), // Framerate: Numerator
          1, // Framerate: Denominator
        }
      );
      if (add_track_result) {
        g_Instance->m_VideoTrack = std::move(*add_track_result);
        // Without its listener the app never learns that the track opened, and the wait for the video start ends with
        // -200
        auto videoListenerResult = g_Instance->m_VideoTrack.SetListener(&g_Instance->m_VideoTrackListener);
        if (!videoListenerResult) {
          ClLogMessage("%s", FormatPlayerSetupRejectedLog("the listener of the video track", static_cast<int>(videoListenerResult.operation_result)).c_str());
        }
        videoTrackAdded = true;
        break;
      }
      // With the samsung::wasm::OperationResult of AddTrack() as a number, as in FormatPlayerSetupRejectedLog()
      ClLogMessage("The TV rejected the video track (%s, %dx%d at %d FPS, error %d)\n", videoProfile.first, width, height,
                   redrawRate, static_cast<int>(add_track_result.operation_result));
    }
    if (!videoTrackAdded) {
      // Tell the front end which video format the TV rejected, so that the message of the error code names it. This
      // runs on the connection thread before LiStartConnection() fails, so the front end gets it before the stream
      // termination message. A start that was cancelled shows no error, so nothing is sent for it.
      if (!g_Instance->m_ConnectionCancelled) {
        PostToJs(FormatVideoTrackRejectedMessage(videoFormat, width, height, redrawRate));
      }
      // Fail now, because a track that was never added will never open
      return ERROR_VIDEO_SETUP_FAILED;
    }
  }

  ClLogMessage("Inb4 source open\n");
  g_Instance->m_Source->Open([](EmssOperationResult){});
  if (!g_Instance->WaitFor(&g_Instance->m_EmssStateChanged, [] {
    return g_Instance->m_EmssReadyState == EmssReadyState::kOpenPending ||
           g_Instance->m_EmssReadyState == EmssReadyState::kOpen;
  }, kMediaSetupTimeout)) {
    return MediaSetupWaitFailed("open");
  }

  ClLogMessage("Source ready to open\n");
  g_Instance->m_MediaElement.Play([](EmssOperationResult err) {
    if (err != EmssOperationResult::kSuccess) {
      ClLogMessage("Play error\n");
    } else {
      ClLogMessage("Play success\n");
    }
  });

  ClLogMessage("Waiting to start\n");
  // Only the EMSS backend opens an audio track, so the Web Audio backend has nothing to wait for
  if (g_Instance->m_AudioBackend == AudioBackend::Emss) {
    if (!g_Instance->WaitFor(&g_Instance->m_EmssAudioStateChanged, [] {
      return g_Instance->m_AudioStarted.load();
    }, kMediaSetupTimeout)) {
      return MediaSetupWaitFailed("audio start");
    }
  }
  if (!g_Instance->WaitFor(&g_Instance->m_EmssVideoStateChanged, [] {
    return g_Instance->m_VideoStarted.load();
  }, kMediaSetupTimeout)) {
    return MediaSetupWaitFailed("video start");
  }

  ClLogMessage("Started\n");
  return 0;
}

static const char* VideoCodecName(int videoFormat) {
  if (videoFormat & VIDEO_FORMAT_MASK_AV1) {
    return "AV1";
  }
  if (videoFormat & VIDEO_FORMAT_MASK_H265) {
    return "HEVC";
  }
  return "H264";
}

// Tell the user when the host could only provide a fallback for the selected codec or HDR mode, so that
// e.g. an HEVC stream instead of AV1, or an SDR stream while the HDR switch is on, doesn't go unnoticed
static void ReportVideoFormatFallback(int requestedFormat, int videoFormat) {
  if (requestedFormat == 0) {
    return;
  }
  const char* requestedCodec = VideoCodecName(requestedFormat);
  const char* negotiatedCodec = VideoCodecName(videoFormat);
  if (strcmp(requestedCodec, negotiatedCodec) != 0) {
    MoonlightInstance::ClLogMessage("The host provided %s instead of the selected %s codec\n", negotiatedCodec, requestedCodec);
    PostToJs(std::string("CodecFallbackMsg: ") + negotiatedCodec);
  }
  if ((requestedFormat & VIDEO_FORMAT_MASK_10BIT) != 0 && (videoFormat & VIDEO_FORMAT_MASK_10BIT) == 0) {
    MoonlightInstance::ClLogMessage("The host provided an 8-bit stream instead of the selected 10-bit HDR stream\n");
    PostToJs(std::string("CodecFallbackMsg: SDR"));
  }
}

// Measure the rate at which the host captures new images from the capture timestamps that it sends with every
// frame, over a window of 30 s. That resolves the 0.1 % between a 59.94 Hz host display and a 60 FPS stream, which
// the frame counts of the other overlay lines can't show. Frames are counted by their frame numbers, so frames lost
// on the network don't lower the result. Frames that the host encodes again from the previous image (on static
// content, or for a keyframe request when no new image is ready) carry no host processing latency and a send time
// instead of a capture time. They don't start or end a window, and the ones that arrive are subtracted, so that
// e.g. a keyframe request doesn't add a frame to the window and make a 59.94 Hz display read 59.97.
static void UpdateHostFrameRate(int frameNumber, uint32_t pts, uint16_t hostProcessingLatency) {
  if (hostProcessingLatency == 0) {
    if (s_HostRateWindowOpen) {
      s_HostRateRepeats++;
    }
    return;
  }
  if (s_HostRateWindowOpen) {
    // Restart the window after a stall or a host reset, or when the timestamps go backwards, e.g. when the
    // 90 kHz RTP timestamp wraps after ~13 hours. The unsigned difference turns a step back into a huge gap.
    const uint32_t sinceLast = pts - s_HostRateLastPts;
    if (sinceLast > kHostFrameRateMaxGapMs || frameNumber < s_HostRateStartFrame) {
      s_HostRateWindowOpen = false;
    }
  }
  s_HostRateLastPts = pts;
  if (!s_HostRateWindowOpen) {
    s_HostRateWindowOpen = true;
    s_HostRateStartPts = pts;
    s_HostRateStartFrame = frameNumber;
    s_HostRateRepeats = 0;
    return;
  }
  const uint32_t elapsed = pts - s_HostRateStartPts;
  if (elapsed >= kHostFrameRateWindowMs) {
    const int frames = frameNumber - s_HostRateStartFrame;
    s_HostFrameRate = (frames - s_HostRateRepeats) * 1000.0f / elapsed;
    s_HostFrameRateBest = std::max(s_HostFrameRateBest, s_HostFrameRate);
    AddHostRateWindow(s_HostRateWindows, s_HostFrameRate, (uint32_t)frames, (uint32_t)s_HostRateRepeats, s_Framerate);
    s_HostRateStartPts = pts;
    s_HostRateStartFrame = frameNumber;
    s_HostRateRepeats = 0;
  }
}

// Start the host frame rate of a new stream without a window, a figure or a best or lowest window of a previous stream,
// so that neither the overlay nor the report of the session shows what an earlier stream of this app run measured (e.g.
// its 60.00 hiding a later host at 59.94 Hz, or a rate in the report of a stream too short for a window). VidDecSetup()
// calls it; the native tests call it as well, since VidDecSetup() waits for the media pipeline of the TV.
static void ResetHostFrameRate() {
  s_HostRateWindowOpen = false;
  s_HostRateRepeats = 0;
  s_HostFrameRate = 0.0f;
  s_HostFrameRateBest = 0.0f;
  s_HostRateWindows = HostRateWindows();
}

// An average in hundredths of a millisecond, rounded, or 0 without a count: a total of microseconds over the frames it
// covers
static uint32_t AverageUsX100(uint64_t totalUs, uint32_t count) {
  if (count == 0) {
    return 0;
  }
  return (uint32_t)std::min<uint64_t>(UINT32_MAX, (totalUs + (uint64_t)count * 5) / ((uint64_t)count * 10));
}

// A time in microseconds in tenths of a millisecond, rounded
static uint32_t TenthsOfMs(uint32_t timeUs) {
  return (uint32_t)(((uint64_t)timeUs + 50) / 100);
}

// Add the time a frame spent in a stage, from one reading of the microsecond clock (LiGetMicroseconds(), or a time of
// the decode unit) to a later one, to the total of the stage and keep the longest. A later reading that is earlier
// counts as 0: on the TV the clock of each thread is performance.now() of its worker, which Emscripten lines up with
// the main thread when the thread starts, so the receive thread and this thread can read it a little apart. Its steps
// are those of performance.now(), which the browser may round (e.g. to 0.1 ms), so a single time is not exact to the
// microsecond; an average over many frames comes closer.
static void AddFrameTime(uint64_t& totalUs, uint32_t& maxUs, uint64_t fromUs, uint64_t toUs) {
  const uint32_t timeUs = toUs > fromUs ? (uint32_t)std::min<uint64_t>(toUs - fromUs, UINT32_MAX) : 0;
  totalUs += timeUs;
  maxUs = std::max(maxUs, timeUs);
}

// A reading of the steady clock on the clock of LiGetMicroseconds(). In this build both read clock_gettime() with
// CLOCK_MONOTONIC, from the same epoch: PltGetMicroseconds() and PltGetMillis() of moonlight-common-c/src/Platform.c,
// and steady_clock::now() of the libc++ of Emscripten 1.39 (system/lib/libcxx/chrono.cpp), whose clock_gettime() reads
// emscripten_get_now(), performance.now() of the thread lined up with the main thread. And LiGetMillis() is
// LiGetMicroseconds() / 1000 at the same moment (seconds * 1000 + nanoseconds / 1000000 either way). So one reading
// gives the others at its moment: VidDecSubmitDecodeUnit() reads the clock 4 times for a frame that the pacer doesn't
// hold instead of 10, each reading a call into JavaScript of about 6 us on the TV (since 2.3.6).
static uint64_t SteadyUs(std::chrono::steady_clock::time_point time) {
  return (uint64_t)std::chrono::duration_cast<std::chrono::microseconds>(time.time_since_epoch()).count();
}

// Name of a result of AppendPacket for the log, from EmssCommon.Result of the EMSS glue
static const char* AppendResultName(int code) {
  switch (code) {
    case 1: return "WRONG_HANDLE";
    case 2: return "INVALID_ARGUMENT";
    case 3: return "INVALID_STATE";
    case 20: return "ABORTED";
    case 21: return "FAILED";
    case 23: return "INVALID_CODEC";
    case kAppendResultInvalidFramerate: return "INVALID_FRAMERATE";
    case kAppendResultInvalidResolution: return "INVALID_RESOLUTION";
    case kAppendResultBufferFull: return "BUFFER_FULL";
    case kAppendResultExpectsKeyframe: return "EXPECTS_KEYFRAME";
    case kAppendResultIgnored: return "APPEND_IGNORED";
    case 33: return "INVALID_DTS";
    case 34: return "INVALID_PTS";
    case kAppendResultInvalidTrackState: return "INVALID_TRACK_STATE";
    case kAppendResultInvalidVideoParameters: return "INVALID_VIDEO_PARAMETERS";
    case 37: return "NO_PACKET_DATA";
    case 38: return "RESOURCE_ALLOCATION";
    default: return "OTHER";
  }
}

// Count a frame the player rejected, and log the first rejection with each result and every 100th after it
static void RecordAppendFailure(int code) {
  if (code == kAppendResultBufferFull) {
    // Counted with the retry, see VidDecSubmitDecodeUnit
  } else if (code == kAppendResultExpectsKeyframe) {
    s_AppendKeyframeRequired++;
  } else if (code == kAppendResultIgnored || code == kAppendResultInvalidTrackState) {
    s_AppendTrackNotReady++;
  } else {
    s_AppendOtherFailures++;
    s_AppendLastFailureCode = code;
  }
  const uint32_t count = ++s_AppendFailuresByCode[code >= 0 && code < kAppendResultCodes ? code : 0];
  if (count % 100 == 1) {
    MoonlightInstance::ClLogMessage("Append video packet failed: %s (%d), %u times in this stream\n", AppendResultName(code), code, count);
  }
}

// Whether the player rejected the format of the frames as unsupported, which retrying can't fix
static bool IsRejectedModeResult(int code) {
  return code == kAppendResultInvalidVideoParameters || code == kAppendResultInvalidResolution || code == kAppendResultInvalidFramerate;
}

// Start the offset of the capture times from the presentation timestamps and the usual arrival time afresh, at the
// first frame of a stream and after a break in it. The host counts as steady from there on (see kHostSteadyMs): a host
// that is irregular from the start shows it within its first frames.
static void ResetHostOffset() {
  s_HostOffsetMs = 0;
  s_HostOffsetTopMs = 0;
  s_HostOffsetBottomMs = 0;
  s_FollowingHostTime = false;
  s_HostIntervalOnGrid = false;
  s_HostIrregularMs = s_HostElapsedMs - kHostSteadyMs - 1;
  s_HostDecayUntilMs = s_HostElapsedMs;
  s_HostConfirmedTopMs[0] = 0;
  s_HostConfirmedTopMs[1] = 0;
  s_HostPeriodHighestMs = 0;
  s_HostPeriodStartMs = s_HostElapsedMs;
  s_HostTimeWaiting = false;
  s_LateFramesFollowed = false;
  s_ArrivalCount = 0;
}

// Start the presentation timestamps and the frame pacer of a new stream, without anything of a previous one
static void ResetFramePacer() {
  // Initialize packet timestamp to zero, and start following the capture times of the host with the first frame
  s_pktPts = 0s;
  s_HaveHostTime = false;
  s_LastHostTimeMs = 0;
  s_HostElapsedMs = 0;
  s_PtsMs = 0;
  s_GridPtsMs = 0;
  s_HostReportsLatency = false;
  ResetHostOffset();

  // Flag indicating whether this is the first frame of video to be decoded
  s_hasFirstFrame = false;

  // Initialize the last second timestamp to zero
  s_lastSec = 0s;

  // Initialize the timestamp difference to zero
  s_ptsDiff = 0s;
  s_lastWindowOffset = 0s;
  s_WindowMinLateness[0] = kNoPacingWindowYet;
  s_WindowMinLateness[1] = kNoPacingWindowYet;
  s_PacingJitterAllowance = 0;
  s_FollowingLatencyFall = false;

  // Clear the frame arrival times of the pacing window from a previous stream
  s_PacingLateness.clear();
  s_PacingLateness.reserve(256);
}

int MoonlightInstance::VidDecSetup(int videoFormat, int width, int height, int redrawRate, void* context, int drFlags) {
  ClLogMessage("Video decoding setup has started.\n");

  // Tell the user when the negotiated format differs from the selected one
  ReportVideoFormatFallback(g_Instance->m_RequestedVideoFormat, videoFormat);

  // Resize the decode buffer based on initial decode buffer length
  s_DecodeBuffer.resize(INITIAL_DECODE_BUFFER_LEN);
  s_OversizedFrameLogged = false;

  // Set the video format, video resolution and video frame rate based on the input parameters
  s_VideoFormat = videoFormat;
  s_Width = width;
  s_Height = height;
  s_Framerate = redrawRate;

  // Calculate frame duration from the frame rate
  s_frameDuration = TimeStamp(1.0 / (float)redrawRate);

  // Start the presentation timestamps and the frame pacer afresh
  ResetFramePacer();

  // Set the frame pacing flag based on instance configuration
  s_FramePacingEnabled = g_Instance->m_FramePacingEnabled;

  // Set the HDR metadata flag based on instance configuration
  ResetHdrMetadataState(g_Instance->m_HdrMetadataEnabled);

  // Preallocate space for the performance stats string
  s_StatString.assign(4096, 0);

  // Start the frame intervals of the new stream without a previous frame
  ResetFrameIntervalClock(s_HostIntervalClock);
  ResetFrameIntervalClock(s_PlayerIntervalClock);
  for (int i = 0; i < 2; i++) {
    ResetFrameIntervals(s_HostIntervals[i]);
    ResetFrameIntervals(s_PlayerIntervals[i]);
  }

  // Clear active window video statistics to start fresh
  memset(&m_ActiveWndVideoStats, 0, sizeof(m_ActiveWndVideoStats));

  // Clear last window video statistics from previous session
  memset(&m_LastWndVideoStats, 0, sizeof(m_LastWndVideoStats));

  // Reset global video statistics for new decoding session
  memset(&m_GlobalVideoStats, 0, sizeof(m_GlobalVideoStats));

  // Reset last frame number to prevent massive integer underflow on subsequent streams
  m_LastFrameNumber = 0;

  // Reset the received byte count so the bitrate doesn't include data from a previous stream
  total_bytes = 0;
  s_LastWndBytes = 0;

  // Reset the recovery keyframe count so the session totals don't include a previous stream
  s_ReceivedFirstIdrFrame = false;
  s_RecoveryIdrFrames = 0;
  s_ResetsAtLastIdr = 0;
  s_PendingIdrCauses = 0;
  s_ExpectedIdrFrame.store(false);

  // Reset the counts of the frames the client dropped itself (moonlight-common-c resets its count before setup)
  s_LastClientDroppedFrames = 0;
  s_SessionTvDroppedFrames = 0;
  s_FramesDiscardedWhileClosed = 0;
  s_PendingFramesMax = 0;
  s_LastWndPendingFramesMax = 0;
  s_FullStatsWindowsToSkip = 0;
  s_ReceiveTimePeakX100 = 0;

  // Reset the counts of the frames the player rejected
  s_AppendBufferFull = 0;
  s_AppendBufferFullRecovered = 0;
  s_AppendKeyframeRequired = 0;
  s_AppendTrackNotReady = 0;
  s_AppendOtherFailures = 0;
  s_AppendLastFailureCode = 0;
  memset(s_AppendFailuresByCode, 0, sizeof(s_AppendFailuresByCode));
  s_RejectedModeFailures = 0;
  s_AnyAppendSucceeded = false;
  s_TerminatingStream = false;
  s_VideoSourceFailed = false;

  // Remember the top of the heap, for the heap growth of this stream, and its start for the report of the session
  s_HeapTopAtSetup = (uintptr_t)sbrk(0);
  s_SessionStartMs = LiGetMillis();

  // Reset the host frame rate measurement so that no figure from a previous stream is shown
  ResetHostFrameRate();

  // Ensure that StartupVidDecSetup is called every time when VidDecSetup is invoked to reinitialize the media pipeline
  int initVidDec = StartupVidDecSetup(videoFormat, width, height, redrawRate, context, drFlags);

  // Check and handle errors from video decoding configuration and propagating failures
  if (initVidDec != 0) {
    ClLogMessage("Initialization of video decoding configuration failed: %d\n", initVidDec);
    return initVidDec;
  }

  // Measure the time without an accepted frame from here, once the track is open
  s_LastAppendSuccessMs = LiGetMillis();

  return DR_OK;
}

void MoonlightInstance::VidDecCleanup(void) {
  // Log the top of the heap, so that a leak over long sessions shows up in the log even without the overlay
  const uintptr_t heapTop = (uintptr_t)sbrk(0);
  const uint32_t heapGrowthMb = (uint32_t)((heapTop > s_HeapTopAtSetup ? heapTop - s_HeapTopAtSetup : 0) >> 20);
  ClLogMessage("WASM heap top after the stream: %u of %u MB (+%u MB this stream)\n",
    (unsigned)(heapTop >> 20), kWasmMemoryMb, (unsigned)heapGrowthMb);

  // Send the totals of the session for its report (session_report.hpp), with the stats window that was still open. The
  // decoder thread has ended by now, so its figures hold still. The main thread may be waiting for the stop thread that
  // runs this, so the message doesn't wait for it.
  VIDEO_STATS totals = m_GlobalVideoStats;
  AddVideoStats(m_ActiveWndVideoStats, totals);
  VIDEO_NETWORK_STATS networkStats = {};
  LiGetVideoNetworkStats(&networkStats);
  SessionReport report;
  report.durationMs = LiGetMillis() - s_SessionStartMs;
  report.codec = VideoFormatReportName((int)s_VideoFormat);
  report.width = s_Width;
  report.height = s_Height;
  report.fps = s_Framerate;
  report.bitrateKbps = g_Instance ? (uint32_t)std::max(0, g_Instance->m_StreamConfig.bitrate) : 0;
  report.frames = totals.totalFrames;
  report.networkDroppedFrames = totals.networkDroppedFrames;
  report.tvDroppedFrames = s_SessionTvDroppedFrames;
  report.videoResets = LiGetClientVideoResets();
  report.recoveryKeyframes = s_RecoveryIdrFrames;
  report.fecRecoveredBlocks = networkStats.fecRecoveredBlocks;
  report.fecFailures = networkStats.fecRecoveryFailures;
  report.heapTopMb = (uint32_t)(heapTop >> 20);
  report.heapTotalMb = kWasmMemoryMb;
  report.heapGrowthMb = heapGrowthMb;
  // The refresh rate of the display of the host shows in its best window, and whether its encoder kept up in the
  // average time it needed for a frame (getSessionReportHints() in wasm/platform/diagnostics.js)
  report.hostFrameRateX100 = (uint32_t)std::lround(s_HostFrameRateBest * 100.0f);
  report.hostProcessingLatencyX10 = totals.framesWithHostProcessingLatency > 0 ?
    (uint32_t)(((uint64_t)totals.totalHostProcessingLatency + totals.framesWithHostProcessingLatency / 2) /
      totals.framesWithHostProcessingLatency) : 0;
  // Whether the host delivered the frames that the stream asked for shows in its lowest window and in how many of its
  // windows stayed clearly below the stream rate
  report.hostFrameRateLowX100 = (uint32_t)std::lround(s_HostRateWindows.lowest * 100.0f);
  report.hostWindows = s_HostRateWindows.counted;
  report.hostLowWindows = s_HostRateWindows.low;
  // What the bitrate costs: the average time a frame took to arrive, over the stream (the figure of the line 'Average
  // frame receive time' of the full statistics) and in its highest stats window, with the window that was still open
  report.receiveTimeX100 = AverageUsX100(totals.totalReassemblyTimeUs, totals.decodedFrames);
  report.receiveTimePeakX100 = s_ReceiveTimePeakX100;
  if (IsReceiveTimeWindowCounted(m_ActiveWndVideoStats.decodedFrames, s_Framerate)) {
    report.receiveTimePeakX100 = std::max(report.receiveTimePeakX100,
      AverageUsX100(m_ActiveWndVideoStats.totalReassemblyTimeUs, m_ActiveWndVideoStats.decodedFrames));
  }
  // The longest time of a single frame of the stream in each stage, as the full statistics show it for their windows
  report.receiveTimeMaxX10 = TenthsOfMs(totals.maxReassemblyTimeUs);
  report.waitTimeMaxX10 = TenthsOfMs(totals.maxDecodeTimeUs);
  report.pacingDelayMaxX10 = TenthsOfMs(totals.maxPacerTimeUs);
  report.renderTimeMaxX10 = TenthsOfMs(totals.maxRenderTimeUs);
  // The rate at which the frames of the stream arrived, as the full statistics show it for their windows
  report.arrivalMbps = FrameArrivalMbps(totals.totalArrivalBytes, totals.totalArrivalTimeUs, totals.arrivalFrames);
  // What a frame of the stream took to arrive, in the diagnostic log at the end of the stream: the figures of
  // 'Average frame receive time' and 'Frames arrive at' of the report
  if (totals.decodedFrames > 0) {
    if (report.arrivalMbps > 0) {
      ClLogMessage("Frame receive of the stream: %u.%02u ms on average, frames arrive at %u Mbps\n",
        (unsigned)(report.receiveTimeX100 / 100), (unsigned)(report.receiveTimeX100 % 100), (unsigned)report.arrivalMbps);
    } else {
      ClLogMessage("Frame receive of the stream: %u.%02u ms on average, frames arrive at: too few frames to tell\n",
        (unsigned)(report.receiveTimeX100 / 100), (unsigned)(report.receiveTimeX100 % 100));
    }
  }
  // The load of the audio thread, which AudDecCleanup() stored when the audio stream ended before this (the audio
  // stream stops before the video stream, stopAudioStream() and stopVideoStream() in Connection.c). Taking it empties
  // it, so that a stream that ends before its audio starts doesn't report the figures of the stream before it.
  report.audioChannels = g_AudioStreamStats.loadChannels.exchange(0);
  report.audioLoadMsPerS = g_AudioStreamStats.loadMsPerSecond.exchange(0);
  report.audioLoadPeakMsPerS = g_AudioStreamStats.loadPeakMsPerSecond.exchange(0);
  report.audioOverloadedWindows = g_AudioStreamStats.overloadedWindows.exchange(0);
  // How far the sound of the TV media player ran ahead of the clock of the TV, which AudDecCleanup() stored the same way
  // (audio_lead.hpp)
  report.audioLeadMs = g_AudioStreamStats.leadMs.exchange(0);
  report.audioLeadEndMs = g_AudioStreamStats.leadEndMs.exchange(0);
  report.audioLeadMaxMs = g_AudioStreamStats.leadMaxMs.exchange(0);
  report.hasAudioDrift = g_AudioStreamStats.hasDrift.exchange(false);
  report.audioDriftMsPerHour = g_AudioStreamStats.driftMsPerHour.exchange(0);
  // The requests for an IDR frame of the stream: sent to the host, and held while the IDR frame of an earlier one was
  // on its way (IdrRequestLimit.h of moonlight-common-c). The control stream still runs, so a held request may yet be
  // sent at the end of its window; the video has stopped, so no new one comes. With the longest time from a request
  // to its IDR frame, which also lengthens the window of the limit, when one was measured.
  uint32_t slowestIdrAnswerMs = 0;
  LiGetIdrFrameRequestStats(&report.idrRequestsSent, &report.idrRequestsHeld, &slowestIdrAnswerMs);
  if (slowestIdrAnswerMs > 0) {
    ClLogMessage("IDR frame requests of the stream: %u sent, %u held while an IDR frame was on its way; the slowest "
                 "IDR frame came %u ms after its request\n",
      (unsigned)report.idrRequestsSent, (unsigned)report.idrRequestsHeld, (unsigned)slowestIdrAnswerMs);
  } else {
    ClLogMessage("IDR frame requests of the stream: %u sent, %u held while an IDR frame was on its way\n",
      (unsigned)report.idrRequestsSent, (unsigned)report.idrRequestsHeld);
  }
  // What the host offered in the RTSP handshake of this stream, which is over long before the video decoder starts
  report.hostRfi = LiHostSupportsReferenceFrameInvalidation();
  const std::string reportMessage = FormatSessionReportMessage(report);
  if (!reportMessage.empty()) {
    PostToJsAsync(reportMessage);
  }

  // Clear the decode buffer
  s_DecodeBuffer.clear();

  // Shrink the decode buffer to fit its contents
  s_DecodeBuffer.shrink_to_fit();
}

// Write a value of the given number of bytes in big-endian byte order
static void WriteBigEndian(std::vector<unsigned char>& out, uint32_t value, int bytes) {
  for (int i = bytes - 1; i >= 0; --i) {
    out.push_back((unsigned char)((value >> (8 * i)) & 0xFF));
  }
}

// Write an HEVC prefix SEI NAL unit with a single SEI message in Annex B byte stream format, and return its size.
// The payload is copied with the emulation prevention bytes that keep it from forming a start code.
static size_t WriteSeiNalUnit(unsigned char* out, unsigned char payloadType, const std::vector<unsigned char>& payload) {
  size_t size = 0;

  // Start code prefix and the NAL unit header of a prefix SEI (type 39, layer 0, temporal id 0)
  out[size++] = 0x00;
  out[size++] = 0x00;
  out[size++] = 0x00;
  out[size++] = 0x01;
  out[size++] = 0x4E;
  out[size++] = 0x01;

  // The SEI message (payload type and size below 255 fit in one byte each) and the RBSP trailing bits
  std::vector<unsigned char> rbsp;
  rbsp.push_back(payloadType);
  rbsp.push_back((unsigned char)payload.size());
  rbsp.insert(rbsp.end(), payload.begin(), payload.end());
  rbsp.push_back(0x80);

  int zeroBytes = 0;
  for (unsigned char byte : rbsp) {
    // Insert an emulation prevention byte before a byte of 0x03 or less that follows two zero bytes
    if (zeroBytes >= 2 && byte <= 0x03) {
      out[size++] = 0x03;
      zeroBytes = 0;
    }
    out[size++] = byte;
    zeroBytes = (byte == 0x00) ? zeroBytes + 1 : 0;
  }

  return size;
}

// Write the HDR10 static metadata of the host as SEI NAL units (mastering display colour volume and, when
// available, content light level info), so that the TV can tone map the stream for the display the host
// renders for, and return the number of bytes written (at most MAX_HDR_METADATA_SEI_SIZE)
static size_t WriteHdrMetadataSei(unsigned char* out, const SS_HDR_METADATA& metadata) {
  size_t size = 0;

  // Mastering display colour volume (payload type 137): the primaries in green, blue, red order, the white
  // point, and the maximum and minimum luminance in units of 0.0001 cd/m2
  std::vector<unsigned char> masteringDisplay;
  for (int primary : {1, 2, 0}) {
    WriteBigEndian(masteringDisplay, metadata.displayPrimaries[primary].x, 2);
    WriteBigEndian(masteringDisplay, metadata.displayPrimaries[primary].y, 2);
  }
  WriteBigEndian(masteringDisplay, metadata.whitePoint.x, 2);
  WriteBigEndian(masteringDisplay, metadata.whitePoint.y, 2);
  WriteBigEndian(masteringDisplay, (uint32_t)metadata.maxDisplayLuminance * 10000, 4);
  WriteBigEndian(masteringDisplay, metadata.minDisplayLuminance, 4);
  size += WriteSeiNalUnit(&out[size], 137, masteringDisplay);

  // Content light level info (payload type 144): the maximum content and frame average light level in cd/m2
  if (metadata.maxContentLightLevel != 0 || metadata.maxFrameAverageLightLevel != 0) {
    std::vector<unsigned char> contentLightLevel;
    WriteBigEndian(contentLightLevel, metadata.maxContentLightLevel, 2);
    WriteBigEndian(contentLightLevel, metadata.maxFrameAverageLightLevel, 2);
    size += WriteSeiNalUnit(&out[size], 144, contentLightLevel);
  }

  return size;
}

// The usual arrival time of a frame relative to its timestamp: the median of the latest ones (see kArrivalHistory), in
// milliseconds, or 0 before the first one
static double ArrivalReferenceMs() {
  const unsigned count = std::min<unsigned>(s_ArrivalCount, kArrivalHistory);
  if (count == 0) {
    return 0;
  }
  double values[kArrivalHistory];
  std::copy(s_ArrivalLatenessMs, s_ArrivalLatenessMs + count, values);
  std::nth_element(values, values + count / 2, values + count);
  return values[count / 2];
}

// Set the presentation timestamp of a frame (s_pktPts) from the frames that the host sent since the frame before and
// the time it captured it. The frame pacer releases each frame at its timestamp plus the usual arrival delay, so the
// timestamps have to advance as far as the host did. Advancing them by one frame duration per frame made a frame lost
// on the network, or a host that sends fewer frames than the stream rate (a game at 50 FPS in a 60 FPS stream, 80 FPS
// in a 120 FPS stream), look like frames that arrive later and later, so the pacer passed every frame straight through:
// for 1.5 to 2.4 s after each loss, and for good below the stream rate (from a host display at 59.94 Hz in a 60 FPS
// stream it held only part of the frames).
// The timestamp moves on by one frame duration, and by one more for each frame lost on the network (the gap of the
// frame numbers, missingFrames), which keeps the grid of the ticks of a steady host exactly, whatever its capture times
// do (see above kHostOffsetDecayMs). The capture times only add the ticks that the host skipped: the whole frame
// durations that bring the offset of the summed capture times from the timestamp back into the recent range of that
// offset (the fewest of them, see kFrameCountBiasMs), in a steady stream confirmed by the next frame and the arrival
// times (see kHostSteadyMs). Where the capture times run more than kHostTimeLeadMs ahead of that grid, the host sends
// its frames at their capture times (a display with a variable refresh rate below the stream rate, or one slower than
// the stream): the timestamps then follow them directly, kHostTimeLeadMs behind them, counting only the whole frame
// durations of each interval, until an interval brings them back onto the grid, or two intervals in a row end within
// the resolution of the capture times of it (see kHostStampResolutionMs). The range follows a host display at 59.94 Hz,
// and at 60.06 Hz in a 120 FPS stream. A capture time that repeats the one before or steps back, from a frame that
// arrives right after it, is the same image encoded again and takes 1 ms, and the next frame goes on from it; a
// duplicate of Sunshine takes 1 ms, and the next frame goes on from the frame before it; one after frames lost on the
// network (also an unmarked one, see kRepeatedStampEarlyFrames) takes only the lost frames, without a frame duration of
// its own, and the next frame goes on from it.
// Returns whether the arrival time of the frame counts for the window of the frame pacer: not when the frame isn't a
// new image on the grid (a duplicate, or a capture time less than half a frame duration after the one before) and
// arrived more than half a frame duration later than the usual arrival time for its timestamp, e.g. a duplicate that
// Sunshine sent two frame durations after the frame before (in 24 FPS content in a 60 FPS stream, every second frame:
// the median of the window then jumped between the two, and the time difference with it by 9 ms from window to window).
static bool UpdatePresentationTimestamp(uint32_t hostTimeMs, uint32_t missingFrames, double arrivalMs, bool duplicate,
                                        bool keyframe) {
  const double frameMs = s_frameDuration.count() * 1000.0;
  const double lostMs = missingFrames * frameMs;
  // The usual arrival time relative to the timestamp, from the frames before this one
  double referenceMs = ArrivalReferenceMs();
  // Whether the capture time of the frame tells nothing about the grid of the ticks: a duplicate, or a capture time
  // less than half a frame duration after the one before with no frame lost in between (a duplicate stamped with the
  // end of the send of the frame before, or the capture time before it came late). Such a frame leaves the range of
  // the offset and the usual arrival time alone.
  bool reused = duplicate;
  if (!s_HaveHostTime) {
    s_HaveHostTime = true;
    s_LastHostTimeMs = hostTimeMs;
  } else {
    // The time the host advanced since the latest capture time, also across a wrap of the RTP timestamp
    int64_t stepMs;
    if (hostTimeMs >= s_LastHostTimeMs) {
      stepMs = hostTimeMs - s_LastHostTimeMs;
    } else if (s_LastHostTimeMs - hostTimeMs > kHostTimeWrapMs / 2) {
      stepMs = (int64_t)hostTimeMs + kHostTimeWrapMs - s_LastHostTimeMs;
    } else {
      stepMs = -(int64_t)(s_LastHostTimeMs - hostTimeMs);
    }
    // An unmarked duplicate after frames lost on the network (see kRepeatedStampEarlyFrames)
    if (!duplicate && missingFrames > 0 && stepMs >= 0 && stepMs - lostMs < frameMs / 2 &&
        (keyframe ||
         arrivalMs - (s_GridPtsMs + frameMs + lostMs) < referenceMs - kRepeatedStampEarlyFrames * frameMs)) {
      duplicate = true;
      reused = true;
    }
    if (s_HostTimeBreak || stepMs > kHostTimeMaxGapMs || stepMs < -(int64_t)kHostTimeMaxBackStepMs) {
      // A break in the stream: go on by one frame duration from the new capture time, as the timestamps did before
      // they followed the host, instead of jumping by the length of the break (e.g. the minutes that the app was
      // hidden: whether the video player of the TV takes such a jump is untested). The keyframe that the track asks
      // for when it opens again can be a duplicate.
      s_PtsMs += frameMs;
      s_GridPtsMs = s_PtsMs;
      s_HostElapsedMs = s_PtsMs;
      s_LastHostTimeMs = hostTimeMs;
      ResetHostOffset();
      referenceMs = 0;
    } else if (duplicate) {
      // A duplicate isn't a frame of the grid: it takes the frames lost before it, or 1 ms where none were lost, and no
      // frame duration of its own. Its capture time is ignored. The offset stays as it is: the capture time of the next
      // frame already contains the lost frames, and a lower offset (the reference of the range while the timestamps
      // follow the capture times) counted them a second time, as ticks the host skipped.
      s_GridPtsMs += lostMs;
      // The grid of before two late frames, which the frame after them may go back to, moves on by the lost frames too
      s_LateFramesGridMs += lostMs;
      s_PtsMs = std::max(s_PtsMs + 1.0, s_GridPtsMs);
    } else {
      // A capture time that repeats or steps back adds nothing and keeps the later one: a frame that the host encoded
      // again can be stamped later than the capture time of the next new image
      const double hostStepMs = (double)std::max<int64_t>(stepMs, 0);
      if (stepMs > 0) {
        s_LastHostTimeMs = hostTimeMs;
      }
      s_HostElapsedMs += hostStepMs;
      reused = missingFrames == 0 && hostStepMs < frameMs / 2;
      // The timestamp from the frame numbers
      double gridMs = s_GridPtsMs + frameMs + lostMs;
      if (stepMs <= 0 && !s_HostTimeWaiting &&
          arrivalMs - gridMs < referenceMs - kRepeatedStampEarlyFrames * frameMs) {
        gridMs = s_GridPtsMs + 1.0 + lostMs;
      }
      double next = gridMs;
      // Whether the host kept to the grid long enough that a frame off it waits for the next one
      const bool steady = !s_FollowingHostTime && !s_HostTimeWaiting &&
        s_HostElapsedMs - s_HostIrregularMs > kHostSteadyMs;
      bool wait = false;
      // Whether the host skipped ticks, more frame durations than the frame numbers explain (a single one waits for the
      // next frame in a steady stream, while a pause of the host for longer than that is taken at once)
      bool skipped = false;
      // How far the offset of the capture time is above the top of the range, with no skipped tick
      double stampExcessMs = 0;
      if (stepMs > 0) {
        // The whole frame durations that leave the offset at or above the top of its range, and how far above it; one
        // more frame duration leaves it below the top, and below the bottom by belowMs. While the timestamps follow the
        // capture times directly, the range is the offset of the latest frame and only whole frame durations count.
        const double offsetMs = s_HostElapsedMs - gridMs;
        const double topMs = s_FollowingHostTime ? s_HostOffsetMs : s_HostOffsetTopMs;
        const double bottomMs = s_FollowingHostTime ? s_HostOffsetMs : s_HostOffsetBottomMs;
        double frames = std::max(0.0, std::floor((offsetMs - topMs) / frameMs));
        const double aboveMs = offsetMs - frames * frameMs - topMs;
        const double belowMs = std::max(0.0, bottomMs - (offsetMs - (frames + 1) * frameMs));
        const double biasMs = std::max(kFrameCountBiasMs, (s_HostOffsetTopMs - s_HostOffsetBottomMs) / 2);
        if (!s_FollowingHostTime && aboveMs > 0 && aboveMs > belowMs + biasMs) {
          frames += 1;
        }
        stampExcessMs = offsetMs - topMs;
        skipped = frames > 0;
        if (steady && frames == 1) {
          frames = 0;
          wait = true;
        }
        next = gridMs + frames * frameMs;
      }
      if (steady && s_HostElapsedMs - next > kHostTimeLeadMs) {
        wait = true;
      }
      if (wait) {
        // Keep the grid and the range, and let the next frame tell
        s_HostTimeWaiting = true;
        s_WaitWasSteady = steady;
        s_WaitStampExcessMs = stampExcessMs;
        s_WaitArrivalExcessMs = arrivalMs - gridMs - referenceMs;
        next = std::max(gridMs, s_PtsMs + 1.0);
        s_HostOffsetMs = s_HostElapsedMs - next;
        s_PtsMs = next;
      } else {
        const bool wasFollowing = s_FollowingHostTime;
        const HostOffsetState before = {s_HostOffsetTopMs, s_HostOffsetBottomMs,
                                        {s_HostConfirmedTopMs[0], s_HostConfirmedTopMs[1]}, s_HostPeriodHighestMs,
                                        s_HostPeriodStartMs, s_HostIrregularMs, s_HostDecayUntilMs, referenceMs};
        // The frame after one that waited shows the same: unless the two frames arrived late as well, the capture times
        // moved without the frames (see kHostSteadyMs), so the summed capture times move back by it and the frame keeps
        // the grid
        if (s_HostTimeWaiting && stepMs > 0 && (skipped || s_HostElapsedMs - next > kHostTimeLeadMs)) {
          const double arrivalExcessMs = arrivalMs - gridMs - referenceMs;
          if ((s_WaitArrivalExcessMs + arrivalExcessMs) / 2 <
              std::max(kHostStampConfirmMs, (s_WaitStampExcessMs + stampExcessMs) / 4)) {
            s_HostElapsedMs -= stampExcessMs;
            next = gridMs;
            skipped = false;
          }
        }
        // A skipped tick, after a frame that waited or not, starts the time that the host has to keep to the grid again
        if (skipped) {
          s_HostIrregularMs = s_HostElapsedMs;
          s_HostDecayUntilMs = s_HostElapsedMs + kHostSteadyMs;
        }
        // While the timestamps follow the capture times, a frame more than one frame duration after the one before
        // whose timestamp from the capture time lies within kHostStampResolutionMs of the grid takes the grid, after
        // another such interval (the timestamps never move further from the capture times than the rounding of them)
        bool keepGrid = false;
        if (wasFollowing && stepMs > 0) {
          const double followMs = s_HostElapsedMs - kHostTimeLeadMs;
          const double gridPointMs = gridMs + std::max(0.0, std::round((followMs - gridMs) / frameMs)) * frameMs;
          const bool onGrid =
            stepMs > frameMs + kHostStampResolutionMs && std::abs(gridPointMs - followMs) <= kHostStampResolutionMs;
          keepGrid = onGrid && s_HostIntervalOnGrid;
          s_HostIntervalOnGrid = onGrid;
          if (keepGrid) {
            next = gridPointMs;
          }
        } else {
          s_HostIntervalOnGrid = false;
        }
        if (keepGrid || s_HostElapsedMs - next > kHostTimeLeadMs) {
          // Two frames that ran ahead of a steady host may have been late capture times only (see kHostSteadyMs)
          s_LateFramesFollowed = !wasFollowing && s_HostTimeWaiting && s_WaitWasSteady && !skipped;
          s_LateFramesGridMs = gridMs;
          s_BeforeLateFrames = before;
          if (!keepGrid) {
            next = s_HostElapsedMs - kHostTimeLeadMs;
          }
          s_FollowingHostTime = true;
        } else {
          // The frame after two late frames that the timestamps followed is back on the grid of before, and arrives on
          // it: they go on from it, with the range and the steady host of before
          if (wasFollowing && s_LateFramesFollowed) {
            const double beforeGridMs = gridMs - (s_GridPtsMs - s_LateFramesGridMs);
            const double beforeOffsetMs = s_HostElapsedMs - beforeGridMs;
            if (beforeOffsetMs <= s_BeforeLateFrames.topMs + kHostOffsetBandMs &&
                beforeOffsetMs >= s_BeforeLateFrames.bottomMs - frameMs / 2 &&
                arrivalMs - beforeGridMs - s_BeforeLateFrames.arrivalReferenceMs < frameMs / 2) {
              next = beforeGridMs;
              s_HostOffsetTopMs = s_BeforeLateFrames.topMs;
              s_HostOffsetBottomMs = s_BeforeLateFrames.bottomMs;
              s_HostConfirmedTopMs[0] = s_BeforeLateFrames.confirmedTopMs[0];
              s_HostConfirmedTopMs[1] = s_BeforeLateFrames.confirmedTopMs[1];
              s_HostPeriodHighestMs = s_BeforeLateFrames.periodHighestMs;
              s_HostPeriodStartMs = s_BeforeLateFrames.periodStartMs;
              s_HostIrregularMs = s_BeforeLateFrames.irregularMs;
              s_HostDecayUntilMs = s_BeforeLateFrames.decayUntilMs;
            }
          }
          s_LateFramesFollowed = false;
          if (!s_FollowingHostTime && !reused &&
              s_HostElapsedMs - next < s_HostOffsetTopMs - kHostOffsetResetFrames * frameMs) {
            s_HostElapsedMs += std::floor((s_HostOffsetTopMs - (s_HostElapsedMs - next)) / frameMs) * frameMs;
          }
          // Keep the top of the range within the band, as far as one correction per frame goes, and move the whole
          // range with the timestamps
          s_FollowingHostTime = false;
          double correctionMs = 0;
          // The top as far as the frames that arrived on time confirm it, where they lie within kHostTimeLeadMs of
          // it (a host whose capture times lie on the ticks); the capture times of a display grid spread further
          const double confirmedTopMs = std::min(s_HostConfirmedTopMs[0], s_HostConfirmedTopMs[1]);
          const double followedTopMs = confirmedTopMs - s_HostOffsetBottomMs > kHostTimeLeadMs ?
            s_HostOffsetTopMs : std::min(s_HostOffsetTopMs, confirmedTopMs);
          if (followedTopMs > kHostOffsetBandMs) {
            correctionMs = std::min(followedTopMs - kHostOffsetBandMs, kHostOffsetCorrectionMs);
          } else if (s_HostOffsetTopMs < -kHostOffsetBandMs) {
            correctionMs = -std::min(-kHostOffsetBandMs - s_HostOffsetTopMs, kHostOffsetCorrectionMs);
          }
          s_HostOffsetTopMs -= correctionMs;
          s_HostOffsetBottomMs = std::min(s_HostOffsetBottomMs - correctionMs, s_HostOffsetTopMs);
          s_HostConfirmedTopMs[0] -= correctionMs;
          s_HostConfirmedTopMs[1] -= correctionMs;
          s_HostPeriodHighestMs -= correctionMs;
          next += correctionMs;
        }
        s_HostTimeWaiting = false;
        // At least 1 ms after the timestamp before
        next = std::max(next, s_PtsMs + 1.0);
        const double previousOffsetMs = s_HostOffsetMs;
        s_HostOffsetMs = s_HostElapsedMs - next;
        if (s_FollowingHostTime) {
          s_HostOffsetTopMs = s_HostOffsetMs;
          s_HostOffsetBottomMs = s_HostOffsetMs;
          s_HostConfirmedTopMs[0] = s_HostOffsetMs;
          s_HostConfirmedTopMs[1] = s_HostOffsetMs;
          s_HostPeriodHighestMs = s_HostOffsetMs;
          s_HostPeriodStartMs = s_HostElapsedMs;
          s_HostIrregularMs = s_HostElapsedMs;
          s_HostDecayUntilMs = s_HostElapsedMs + kHostSteadyMs;
        } else if (!reused) {
          // The top rises to what this frame and the one before both exceed it by, and falls back only while the host
          // is irregular; the bottom rises back at any time
          const double decayMs = kHostOffsetDecayMs * hostStepMs / kHostOffsetDecayFrameMs;
          const double topMs = s_HostElapsedMs < s_HostDecayUntilMs ? s_HostOffsetTopMs - decayMs : s_HostOffsetTopMs;
          // The offset that two frames that arrived on time reached in the current period, which starts anew after
          // kHostTopConfirmMs: a frame arrived on time unless it came later than usual by at least kHostStampConfirmMs
          // and half of how far its offset is above the top (a capture that came late sends the frame that much later)
          const bool onTime =
            arrivalMs - next - referenceMs < std::max(kHostStampConfirmMs, (s_HostOffsetMs - topMs) / 2);
          const double onTimeOffsetMs = onTime ? s_HostOffsetMs : kNoHostOffset;
          if (s_HostElapsedMs - s_HostPeriodStartMs >= kHostTopConfirmMs) {
            s_HostConfirmedTopMs[1] = s_HostConfirmedTopMs[0];
            s_HostConfirmedTopMs[0] = kNoHostOffset;
            s_HostPeriodHighestMs = onTimeOffsetMs;
            s_HostPeriodStartMs = s_HostElapsedMs;
          } else {
            s_HostConfirmedTopMs[0] =
              std::max(s_HostConfirmedTopMs[0], std::min(s_HostPeriodHighestMs, onTimeOffsetMs));
            s_HostPeriodHighestMs = std::max(s_HostPeriodHighestMs, onTimeOffsetMs);
          }
          s_HostOffsetTopMs = std::max(std::min(s_HostOffsetMs, previousOffsetMs), topMs);
          s_HostOffsetBottomMs = std::min(s_HostOffsetMs, s_HostOffsetBottomMs + decayMs);
        }
        s_PtsMs = next;
      }
    }
  }
  if (!duplicate) {
    s_GridPtsMs = s_PtsMs;
  }
  s_HostTimeBreak = false;
  bool pacingSample = true;
  if (!reused) {
    s_ArrivalLatenessMs[s_ArrivalCount % kArrivalHistory] = arrivalMs - s_PtsMs;
    s_ArrivalCount++;
  } else if (arrivalMs - s_PtsMs > referenceMs + frameMs / 2) {
    pacingSample = false;
  }
  s_pktPts = TimeStamp(s_PtsMs / 1000.0);
  return pacingSample;
}

// Calculate the time difference that the frame pacer releases the frames at, relative to their presentation
// timestamps, from the arrival times of the frames in the last time window. It covers the usual arrival jitter
// (the median plus three standard deviations, estimated from the median absolute deviation, so that a few
// stalled frames can't inflate it), which releases the frames at an even pace, and it's capped at half a frame
// above the median, so that frames skipped by the host within the window can't hold back the next window.
// Taking the time difference of whichever frame ended the window instead latched onto the delay of a stalled
// frame, and only recovered by the frame time margin per window, which held back every frame by up to tens of
// milliseconds over Wi-Fi.
static TimeStamp CalculatePacingOffset(std::vector<double>& lateness) {
  // Find the median arrival time, which is the usual phase of the frames
  std::nth_element(lateness.begin(), lateness.begin() + lateness.size() / 2, lateness.end());
  const double median = lateness[lateness.size() / 2];
  // Find the median absolute deviation, which estimates the jitter without being skewed by stalled frames
  for (double& value : lateness) {
    value = std::abs(value - median);
  }
  std::nth_element(lateness.begin(), lateness.begin() + lateness.size() / 2, lateness.end());
  const double jitter = 3.0 * 1.4826 * lateness[lateness.size() / 2];
  // Kept for a fall of the arrival time within the next window (see VidDecSubmitDecodeUnit)
  s_PacingJitterAllowance = std::min(jitter, s_frameDuration.count() / 2);
  return TimeStamp(median + s_PacingJitterAllowance);
}

// Follow a fall of the arrival time with the frame that shows it (see VidDecSubmitDecodeUnit): the time difference
// becomes its arrival time plus the jitter allowance of the last window, and the window starts again with it, so that
// its end sees only the frames after the fall
static void FollowLatencyFall(TimeStamp lateness, TimeStamp fromStart) {
  s_ptsDiff = lateness + TimeStamp(s_PacingJitterAllowance);
  s_PacingLateness.clear();
  s_PacingLateness.push_back(lateness.count());
  s_lastSec = fromStart;
  s_FollowingLatencyFall = true;
}

// The figures of the compact statistics line (see compact_stats.hpp) from the stats of the last two windows, with the
// same formulas as the matching lines of FormatVideoStats()
static CompactVideoStats GetCompactVideoStats(const VIDEO_STATS& stats) {
  CompactVideoStats compact = {};
  compact.width = s_Width;
  compact.height = s_Height;
  compact.fps = s_Framerate;
  compact.codec = (s_VideoFormat & VIDEO_FORMAT_MASK_AV1) ? "AV1" : (s_VideoFormat & VIDEO_FORMAT_MASK_H265) ? "HEVC" : "H.264";
  compact.tenBit = (s_VideoFormat & VIDEO_FORMAT_MASK_10BIT) != 0;
  compact.hdr = compact.tenBit && LiGetCurrentHostDisplayHdrMode();
  compact.renderedFps = stats.receivedFps > 0 ? stats.renderedFps : -1.0f;
  compact.bitrateMbps = stats.receivedFps > 0 ? stats.receivedBitrate : -1.0f;
  compact.rttMs = stats.lastRtt;
  compact.networkDropPercent = stats.totalFrames != 0 ? (float)stats.networkDroppedFrames / stats.totalFrames * 100 : -1.0f;
  compact.waitPacingMs = stats.renderedFrames != 0 && stats.decodedFrames != 0
    ? (float)(stats.totalDecodeTimeUs + stats.totalPacerTimeUs) / stats.decodedFrames / 1000.0f
    : -1.0f;
  return compact;
}

int MoonlightInstance::VidDecSubmitDecodeUnit(PDECODE_UNIT decodeUnit) {
  // Discard the frames that arrive while the video track of the TV is closed (e.g. while the app is hidden). They
  // count as neither network nor TV drops: the frame number and the client drops are followed here, so that the
  // first frame after the track reopens only shows the real losses in its gap.
  if (!g_Instance->m_VideoStarted) {
    // The capture time of the first frame after the track reopens jumps by the time that it was closed, so its
    // timestamp goes on by one frame duration (see UpdatePresentationTimestamp)
    s_HostTimeBreak = true;
    if (s_VideoSourceFailed.exchange(false)) {
      s_TerminatingStream = true;
      LiTerminateConnectionAsync(ERROR_VIDEO_PLAYER_FAILED);
    }
    if (m_LastFrameNumber != 0) {
      s_FramesDiscardedWhileClosed += (uint32_t)(decodeUnit->frameNumber - m_LastFrameNumber);
      m_LastFrameNumber = decodeUnit->frameNumber;
      s_LastClientDroppedFrames = LiGetClientDroppedVideoFrames();
    }
    return DR_OK;
  }
  if (s_FramesDiscardedWhileClosed != 0) {
    ClLogMessage("Discarded %u frames while the video track was closed\n", s_FramesDiscardedWhileClosed);
    s_FramesDiscardedWhileClosed = 0;
  }

  // The stream is ending because the player rejected its mode, so don't hand it any more frames
  if (s_TerminatingStream) {
    return DR_OK;
  }

  // Record when this thread picked up the frame, which is the end of its wait in the decode unit queue: in milliseconds
  // for the timestamps, the pacer and the keyframe rules below, as before, and in microseconds for the statistics. One
  // reading gives both: LiGetMillis() at this moment is LiGetMicroseconds() / 1000 (see SteadyUs())
  const uint64_t dequeueUs = LiGetMicroseconds();
  const uint64_t dequeueMs = dequeueUs / 1000;

  // Declare variables for entry data, offset, and total length
  PLENTRY entry;
  unsigned int offset;
  unsigned int totalLength;

  // Build one packet from multiple data chunks
  totalLength = decodeUnit->fullLength;

  // HDR metadata is only inserted into the IDR frames of an HEVC or AV1 stream, when the host provides it: as SEI
  // messages before the first slice in HEVC, as metadata OBUs after the sequence header in AV1
  SS_HDR_METADATA hdrMetadata;
  const bool hevcStream = (s_VideoFormat & VIDEO_FORMAT_MASK_H265) != 0;
  const bool av1Stream = (s_VideoFormat & VIDEO_FORMAT_MASK_AV1) != 0;
  bool insertHdrMetadata = s_HdrMetadataEnabled && decodeUnit->frameType == FRAME_TYPE_IDR &&
    (hevcStream || av1Stream) && LiGetHdrMetadata(&hdrMetadata) &&
    hdrMetadata.maxDisplayLuminance != 0 && hdrMetadata.displayPrimaries[0].x != 0;

  // Check if the frame type from the decoding unit is IDR frame
  if (decodeUnit->frameType == FRAME_TYPE_IDR) {
    // Add some extra space in case we need to do an SPS fixup
    totalLength += MAX_SPS_EXTRA_SIZE;
    // Add the space for the HDR metadata SEI NAL units
    totalLength += MAX_HDR_METADATA_SEI_SIZE;
  }

  // A frame larger than the decode buffer may grow to is dropped, and moonlight-common-c asks the host for a keyframe
  if (totalLength > MAX_DECODE_BUFFER_LEN) {
    if (!s_OversizedFrameLogged) {
      s_OversizedFrameLogged = true;
      ClLogMessage("Dropped a video frame of %u bytes, more than the decode buffer takes (%u bytes)\n",
                   (unsigned)decodeUnit->fullLength, (unsigned)MAX_DECODE_BUFFER_LEN);
    }
    return DR_NEED_IDR;
  }

  // Ensure the decode buffer is large enough to hold the full packet
  if (totalLength > s_DecodeBuffer.size()) {
    // Grow the capacity to an explicit size, at most MAX_DECODE_BUFFER_LEN: resize() alone grows it geometrically
    // (libc++ to twice the old capacity), which could pass the cap and, while the old block is copied, need about
    // three times the cap of the fixed heap. reserve() allocates exactly what it is asked for.
    if (totalLength > s_DecodeBuffer.capacity()) {
      s_DecodeBuffer.reserve(std::min<size_t>(std::max<size_t>(2 * s_DecodeBuffer.capacity(), totalLength),
                                              MAX_DECODE_BUFFER_LEN));
    }
    // Resize decode buffer to accommodate the larger data
    s_DecodeBuffer.resize(totalLength);
  }

  // Initialize the entry pointer to the start of the buffer list
  entry = decodeUnit->bufferList;

  // Initialize the offset to 0 before starting to copy data
  offset = 0;

  // Iterate through the buffer list of video data entries
  while (entry != NULL) {
    // Insert the HDR metadata SEI NAL units after the parameter sets, right before the first slice of the frame
    if (insertHdrMetadata && hevcStream && entry->bufferType == BUFFER_TYPE_PICDATA) {
      offset += WriteHdrMetadataSei(&s_DecodeBuffer[offset], hdrMetadata);
      insertHdrMetadata = false;
    }
    // Copy the data of the current entry to the decode buffer at the specified offset
    memcpy(&s_DecodeBuffer[offset], entry->data, entry->length);
    // Update the offset based on the length of the copied data
    offset += entry->length;
    // Move to the next entry in the buffer list
    entry = entry->next;
  }

  // An AV1 frame comes as one temporal unit that moonlight-common-c doesn't parse, so the metadata OBUs go in once the
  // whole frame is in the decode buffer, which has room for them (MAX_HDR_METADATA_SEI_SIZE)
  if (insertHdrMetadata && av1Stream) {
    size_t length = offset;
    const Av1HdrMetadataResult result = InsertAv1HdrMetadata(s_DecodeBuffer.data(), length, hdrMetadata);
    offset = static_cast<unsigned int>(length);
    const unsigned resultBit = 1u << static_cast<unsigned>(result);
    if ((s_Av1HdrMetadataLogged & resultBit) == 0) {
      s_Av1HdrMetadataLogged |= resultBit;
      if (result == Av1HdrMetadataResult::kInserted) {
        ClLogMessage("HDR static metadata: inserted into AV1 keyframes (peak %u nits, MaxCLL %u, MaxFALL %u)\n",
                     hdrMetadata.maxDisplayLuminance, hdrMetadata.maxContentLightLevel,
                     hdrMetadata.maxFrameAverageLightLevel);
      } else if (result == Av1HdrMetadataResult::kAlreadyPresent) {
        ClLogMessage("HDR static metadata: the host already sends it in AV1 keyframes, nothing added\n");
      } else {
        ClLogMessage("HDR static metadata: an AV1 keyframe without a readable sequence header, nothing added\n");
      }
    }
  }

  // Get the current time
  auto now = std::chrono::steady_clock::now();

  // Check if this is the first video frame
  if (!s_hasFirstFrame) {
    // Record the time of the first frame
    s_firstAppend = std::chrono::steady_clock::now();
    // Update the flag to indicate that the first frame has been processed
    s_hasFirstFrame = true;
  }

  // Count the IDR frames after the first one that the host sent to recover the stream (e.g. after packet
  // loss), because each one is a visible hiccup in the session. The ones this client requested itself
  // when the video track (re)opened or the HDR metadata changed are expected and not counted. Neither are the
  // ones after moonlight-common-c reset the video pipeline (a decode unit queue overflow or a frame the player
  // rejected), which requests the IDR frame itself: the video pipeline reset count shows those hiccups. Nor is the
  // first one of a new encoder of the host, which no loss caused (host_encoder_restart.hpp): the message of the
  // restart can also come up to a second after its keyframe, which then no longer counts from that frame on.
  if (GetHostEncoderRestarts().LateRestartKeyframe(dequeueMs) && s_RecoveryIdrFrames > 0) {
    s_RecoveryIdrFrames--;
  }
  if (decodeUnit->frameType == FRAME_TYPE_IDR) {
    const uint64_t idrMs = LiGetMillis();
    const uint32_t resets = LiGetClientVideoResets();
    const uint32_t newCauses = (s_ExpectedIdrFrame.exchange(false) ? 1 : 0) + (resets - s_ResetsAtLastIdr);
    s_ResetsAtLastIdr = resets;
    if (s_PendingIdrCauses != 0 && idrMs - s_PendingIdrCausesMs > kIdrCauseTimeoutMs) {
      s_PendingIdrCauses = 0;
    }
    // This IDR frame answers one of its own causes first, then one left over from an earlier IDR frame
    uint32_t ownCauses = newCauses;
    if (!s_ReceivedFirstIdrFrame) {
      // The host starts every stream with an IDR frame, which answers none of the causes
      s_ReceivedFirstIdrFrame = true;
    } else if (ownCauses != 0) {
      ownCauses--;
    } else if (s_PendingIdrCauses != 0) {
      s_PendingIdrCauses--;
    } else if (!GetHostEncoderRestarts().IsRestartKeyframe(idrMs)) {
      s_RecoveryIdrFrames++;
    }
    // Causes left over from this IDR frame replace older ones, so that none outlives the expiry after the IDR frame
    // that booked it
    if (ownCauses != 0) {
      s_PendingIdrCauses = ownCauses;
      s_PendingIdrCausesMs = idrMs;
    }
  }

  // The presentation timestamp of this frame, from the capture time of the host, the frames lost since the frame before
  // (frames the client dropped itself, e.g. when the decode unit queue overflowed, count too: the host sent them), the
  // time it arrived in the decode unit queue (since the first frame, the same time base as the timestamps) and whether
  // it is a duplicate of Sunshine, which reports the processing latency of every frame but a duplicate (stream.cpp)
  if (decodeUnit->frameHostProcessingLatency != 0) {
    s_HostReportsLatency = true;
  }
  const uint64_t queuedMs = dequeueMs > decodeUnit->enqueueTimeMs ? dequeueMs - decodeUnit->enqueueTimeMs : 0;
  const bool pacingSample = UpdatePresentationTimestamp(decodeUnit->presentationTimeMs,
    m_LastFrameNumber != 0 ? (uint32_t)(decodeUnit->frameNumber - (m_LastFrameNumber + 1)) : 0,
    std::chrono::duration<double, std::milli>(now - s_firstAppend).count() - (double)queuedMs,
    s_HostReportsLatency && decodeUnit->frameHostProcessingLatency == 0, decodeUnit->frameType == FRAME_TYPE_IDR);

  // The start of the time the frame pacing holds the frame, for the statistics (the pacer itself follows the steady
  // clock and the times in milliseconds above): the reading of the steady clock above, since only the bookkeeping of
  // the keyframes and the timestamp of the frame came after it (see SteadyUs())
  const uint64_t pacingStartUs = SteadyUs(now);
  // Whether the pacer started a new time window after its last reading of the clock, the one computation of its own
  // that goes over a list (the arrival times of the window)
  bool pacingWindowEnded = false;

  // Check if the frame pacing is enabled. The video player of the TV shows a frame as soon as it is appended, in both
  // latency modes that the app uses: Samsung's elementary_media_stream_source.h says of kLow that packets "are rendered
  // as soon as possible, so fps is dependent entirely on when packets are appended", and that kUltraLow "works in the
  // same way as low-latency mode"; the timestamps only set the time of the media element. So pacing by the moment of
  // the append is the design: it is the only thing that evens out the arrival jitter of the network.
  if (s_FramePacingEnabled) {
    // Calculate the time elapsed since the first frame
    TimeStamp fromStart = now - s_firstAppend;
    // Record when the frame arrived relative to its presentation timestamp. This uses the time it was queued
    // rather than the time this thread got to it, so that the delay the pacer adds to the previous frames
    // doesn't feed back into the pace of the next ones. A frame that isn't a new image on the grid and came late,
    // e.g. a duplicate of Sunshine, says nothing about the usual arrival time (see UpdatePresentationTimestamp).
    const TimeStamp lateness = fromStart - TimeStamp(queuedMs / 1000.0) - s_pktPts;
    if (pacingSample) {
      s_PacingLateness.push_back(lateness.count());
    }
    // A frame that arrived more than two frame durations earlier than the time difference expects, and more than a
    // frame duration earlier than any frame of the last two windows, shows that the arrival time fell, e.g. when the
    // latency of a congested network fell back. Follow such a fall at once instead of at the end of the window: until
    // then, every frame was held back by the old latency for up to a second and piled up in the decode unit queue,
    // which holds 15 frames (125 ms at 120 FPS) and is flushed with a keyframe request when it overflows. One frame
    // duration would also catch the usual jitter at 120 FPS, and without the earlier windows a single early frame of a
    // broad jitter (beyond about 3 frame durations, e.g. 0 to 30 ms at 120 FPS) took the time difference down with it,
    // which turned the pacing mostly off. A higher latency is only followed once two windows show it (see below), and
    // after a rise of more than two frame durations both windows count with the earliest arrival of the later one, so
    // that the frames from before the rise don't hide a fall after it. The frames queued behind the late ones arrive
    // earlier and earlier, so while the fall goes on, one frame duration below the time difference is enough to follow
    // it further.
    const double earliestLateness = std::min(s_WindowMinLateness[0], s_WindowMinLateness[1]);
    if (s_ptsDiff - lateness > (s_FollowingLatencyFall ? 1 : 2) * s_frameDuration &&
        lateness.count() < earliestLateness - s_frameDuration.count()) {
      FollowLatencyFall(lateness, fromStart);
    } else {
      s_FollowingLatencyFall = false;
    }
    // Wait until the packet timestamp is within the frame time margin
    while (s_pktPts > fromStart - s_ptsDiff + kFrameTimeMargin) {
      // Frames that pile up behind a frame held more than two frame durations, which arrived earlier than every frame
      // of the last two windows, show a fall of the arrival time that the rule above missed: when the latency fell
      // right at the end of a window, the window has frames from both sides of the fall. Follow it before the decode
      // unit queue overflows. 4 frames are 33 ms at 120 FPS: the frames behind a single early frame of a broad jitter
      // don't pile up that far within its wait.
      if (s_ptsDiff - lateness > 2 * s_frameDuration && lateness.count() < earliestLateness &&
          LiGetPendingVideoFrames() >= kPacingPendingFramesForFall) {
        FollowLatencyFall(lateness, fromStart);
        continue;
      }
      // Calculate the remaining wait time until the packet timestamp is within the frame time margin
      TimeStamp waitTime = s_pktPts - (fromStart - s_ptsDiff + kFrameTimeMargin);
      // Sleep through most of the wait to free up the CPU for the other streaming threads, and only spin for
      // the final stretch in case the sleep wakes up late. In a worker thread, usleep of this Emscripten version
      // (1.39) waits with Atomics.wait and spins only its last 0.1 ms itself, so a short guard is enough; the
      // former 1 ms spin cost up to ~0.9 ms of CPU per paced frame. A sleep lasts at most a frame duration, so that
      // the frames piling up in the queue are seen (see above).
      if (waitTime > kPacingSpinTime) {
        usleep(std::chrono::duration_cast<std::chrono::microseconds>(
          std::min(waitTime - kPacingSpinTime, s_frameDuration)).count());
      }
      // Update the current time and recalculate the elapsed time
      now = std::chrono::steady_clock::now();
      fromStart = now - s_firstAppend;
    }
    // Synchronize packet presentation timing every time window
    if (fromStart > s_lastSec + kTimeWindow && s_PacingLateness.size() >= kPacingWindowMinFrames) {
      // Start the next time window from the current time
      s_lastSec = fromStart;
      // Update the time difference from the arrival times of the frames in the last time window. A rise is only
      // followed as far as the previous window supports it too, because the burst of frames delivered after a
      // network stall raises the offset of the window it lands in, which would hold back every frame of the next
      // window (and overflow the decode unit queue at 120 FPS). A permanent rise, e.g. a network latency that stays
      // higher, shows up in two consecutive windows and is followed by the second one (frames lost on the network
      // no longer raise it, since the timestamps follow the capture times). A latency that already fell back at the
      // end of the second window is not followed up: the rise goes no further than the latest frames of the window
      // (plus the jitter allowance) when they arrived more than two frame durations earlier. A drop takes effect right
      // away, and a fall of more than two frame durations already with the frame that shows it (see above).
      const size_t latestFrames = std::min<size_t>(s_PacingLateness.size(), 4);
      const double latestLateness = *std::max_element(s_PacingLateness.end() - latestFrames, s_PacingLateness.end());
      s_WindowMinLateness[1] = s_WindowMinLateness[0];
      s_WindowMinLateness[0] = *std::min_element(s_PacingLateness.begin(), s_PacingLateness.end());
      const TimeStamp windowOffset = CalculatePacingOffset(s_PacingLateness);
      if (windowOffset > s_ptsDiff) {
        TimeStamp rise = std::min(windowOffset, s_lastWindowOffset);
        const TimeStamp latest = TimeStamp(latestLateness + s_PacingJitterAllowance);
        if (latest < rise - 2 * s_frameDuration) {
          rise = latest;
        }
        // A rise of more than two frame durations (a higher latency) can have frames from before it in the earlier of
        // the two windows, whose earliest arrival would hide a fall of the latency within the next window
        if (rise - s_ptsDiff > 2 * s_frameDuration) {
          s_WindowMinLateness[1] = s_WindowMinLateness[0];
        }
        s_ptsDiff = std::max(s_ptsDiff, rise);
      } else {
        s_ptsDiff = windowOffset;
      }
      s_lastWindowOffset = windowOffset;
      s_PacingLateness.clear();
      pacingWindowEnded = true;
    }
  }

  // The end of that time, which counts in the stats window of the frame with its other times (below): the last reading
  // of the steady clock (the one above, or the one after the last wait of the pacer), unless the pacer started a new
  // time window after it, which ends with a reading of its own
  const uint64_t pacingEndUs = pacingWindowEnded ? LiGetMicroseconds() : SteadyUs(now);

  // Update the timestamp of the last packet append
  s_lastTime = now;

  // Track the total number of bytes received by the decoding unit
  total_bytes += decodeUnit->fullLength;

  // Measure the frame rate of the host from its capture timestamps
  UpdateHostFrameRate(decodeUnit->frameNumber, decodeUnit->presentationTimeMs, decodeUnit->frameHostProcessingLatency);

  // Record the interval of the host from the capture times. Frames the host encoded again from the previous image carry
  // no host processing latency and a send time instead (see UpdateHostFrameRate), so they are left out.
  if (decodeUnit->frameHostProcessingLatency != 0) {
    RecordHostFrameInterval(s_HostIntervalClock, s_HostIntervals[s_FrameIntervalWindow], decodeUnit->presentationTimeMs,
      decodeUnit->frameNumber);
  }

  // Frames the client dropped itself so far, e.g. when the decode unit queue overflowed
  const uint32_t clientDroppedFrames = LiGetClientDroppedVideoFrames();

  // Start performance stats collection if this is the first frame
  if (!m_LastFrameNumber) {
    // Record the timestamp when measurement started
    m_ActiveWndVideoStats.measurementStartTimestamp = LiGetMillis();
    m_LastFrameNumber = decodeUnit->frameNumber;
    s_LastClientDroppedFrames = clientDroppedFrames;
  } else {
    // Any frame number greater than the last frame number + 1 represents a dropped frame. The ones the client
    // dropped itself were not lost on the network, so they are counted separately. The receive thread can
    // count such frames before their gap shows up here (e.g. while this thread waits in the pacer), so the
    // client drops not covered by this gap are carried over to the next gap rather than discarded.
    const uint32_t gap = (uint32_t)(decodeUnit->frameNumber - (m_LastFrameNumber + 1));
    const uint32_t tvDroppedFrames = std::min(gap, clientDroppedFrames - s_LastClientDroppedFrames);
    m_ActiveWndVideoStats.networkDroppedFrames += gap - tvDroppedFrames;
    m_ActiveWndVideoStats.totalFrames += gap;
    s_SessionTvDroppedFrames += tvDroppedFrames;
    s_LastClientDroppedFrames += tvDroppedFrames;
    m_LastFrameNumber = decodeUnit->frameNumber;
  }

  // Track the longest decode unit queue of the stats window, since a single reading per window misses a backlog
  // that builds up and is flushed in between
  s_PendingFramesMax = std::max(s_PendingFramesMax, LiGetPendingVideoFrames());

  // Get the current time in milliseconds to check whether the stats window has elapsed (LiGetMillis() at this moment,
  // see SteadyUs()), which also starts the hand-over to the player below unless the stats window ends here
  const uint64_t statsUs = LiGetMicroseconds();
  uint32_t nowMs = (uint32_t)(statsUs / 1000);
  bool statsWindowEnded = false;

  // Flip performance stats window roughly every second
  if (m_ActiveWndVideoStats.measurementStartTimestamp + 1000 < nowMs) {
    statsWindowEnded = true;
    // Accumulate active window stats into global stats for overall tracking, before the statistics are written, so that
    // their session totals include the window that just ended, like their figures of the last two windows
    AddVideoStats(m_ActiveWndVideoStats, m_GlobalVideoStats);
    // Update performance stats overlay at its level: the figures of the compact line at every window, or the text of
    // the full statistics at every second one (IsFullStatsWindowDue()). Both cover the last two windows, which for the
    // full statistics are the ones since their last message.
    const int statsLevel = g_Instance->m_PerformanceStatsLevel.load();
    const bool fullStatsDue = IsFullStatsWindowDue(statsLevel, s_FullStatsWindowsToSkip);
    if (statsLevel == kPerformanceStatsCompact || fullStatsDue) {
      // Create a container to hold aggregated stats for display
      VIDEO_STATS lastTwoWndStats = {};
      // Add last window and current window to the aggregated stats
      AddVideoStats(m_LastWndVideoStats, lastTwoWndStats);
      AddVideoStats(m_ActiveWndVideoStats, lastTwoWndStats);
      // Calculate the bitrate in megabits per second from the bytes received over the actual length of these two
      // windows (of the one that is there, at the first window), like the frame rates
      lastTwoWndStats.receivedBitrate = (((uint64_t)s_LastWndBytes + total_bytes) * 8.0f) /
        ((nowMs - lastTwoWndStats.measurementStartTimestamp) * 1000.0f);
      // Send the stats to the JS frontend for overlay display, without waiting for the main thread, since that would
      // hold up the next frames on this decoder thread
      if (statsLevel == kPerformanceStatsCompact) {
        char compactMessage[256];
        if (FormatCompactStatsMessage(GetCompactVideoStats(lastTwoWndStats), compactMessage, sizeof(compactMessage)) > 0) {
          PostToJsAsync(compactMessage);
        }
      } else {
        // Convert the aggregated stats to a display string, after the point of the graph: the round-trip time and the
        // frames lost on the network in the two windows of this message
        FormatVideoStats(lastTwoWndStats, s_StatString.data(), s_StatString.length());
        const StatsGraphPoint graphPoint = { lastTwoWndStats.lastRtt, lastTwoWndStats.networkDroppedFrames };
        PostToJsAsync(FormatFullStatsMessage(graphPoint, s_StatString.data()));
        // Clear the stats string buffer for the next use
        std::fill(s_StatString.begin(), s_StatString.end(), 0);
      }
    }
    // Start the next window of the frame intervals, which replaces the one before the previous window
    s_FrameIntervalWindow ^= 1;
    ResetFrameIntervals(s_HostIntervals[s_FrameIntervalWindow]);
    ResetFrameIntervals(s_PlayerIntervals[s_FrameIntervalWindow]);
    // Reset byte count for the next measurement interval, even while the overlay is hidden,
    // so that enabling the overlay mid-stream doesn't report every byte since the stream started
    s_LastWndBytes = total_bytes;
    total_bytes = 0;
    s_LastWndPendingFramesMax = s_PendingFramesMax;
    s_PendingFramesMax = 0;
    // Keep the highest average frame receive time of a window for the report of the session
    if (IsReceiveTimeWindowCounted(m_ActiveWndVideoStats.decodedFrames, s_Framerate)) {
      s_ReceiveTimePeakX100 = std::max(s_ReceiveTimePeakX100, AverageUsX100(m_ActiveWndVideoStats.totalReassemblyTimeUs,
        m_ActiveWndVideoStats.decodedFrames));
    }
    // Move current active stats to last window stats and reset active window stats for new interval
    memcpy(&m_LastWndVideoStats, &m_ActiveWndVideoStats, sizeof(m_ActiveWndVideoStats));
    memset(&m_ActiveWndVideoStats, 0, sizeof(m_ActiveWndVideoStats));
    m_ActiveWndVideoStats.measurementStartTimestamp = LiGetMillis();
  }

  // Update min host processing latency if a valid value was provided
  if (decodeUnit->frameHostProcessingLatency != 0) {
    // Take the minimum of current min latency and new latency
    if (m_ActiveWndVideoStats.minHostProcessingLatency != 0) {
      m_ActiveWndVideoStats.minHostProcessingLatency = MIN(m_ActiveWndVideoStats.minHostProcessingLatency, decodeUnit->frameHostProcessingLatency);
    } else {
      m_ActiveWndVideoStats.minHostProcessingLatency = decodeUnit->frameHostProcessingLatency;
    }
    // Count how many frames included host processing latency data
    m_ActiveWndVideoStats.framesWithHostProcessingLatency += 1;
  }

  // Update max and total host processing latency
  m_ActiveWndVideoStats.maxHostProcessingLatency = MAX(m_ActiveWndVideoStats.maxHostProcessingLatency, decodeUnit->frameHostProcessingLatency);
  m_ActiveWndVideoStats.totalHostProcessingLatency += decodeUnit->frameHostProcessingLatency;

  // Count the received frame and increment total frames
  m_ActiveWndVideoStats.receivedFrames++;
  m_ActiveWndVideoStats.totalFrames++;

  // Create an ElementaryMediaPacket and start decoding with the decoded video data
  samsung::wasm::ElementaryMediaPacket pkt {
    s_pktPts, // presentation timestamp
    s_pktPts, // decoding timestamp
    s_frameDuration, // packet duration
    decodeUnit->frameType == FRAME_TYPE_IDR, // packet of frame type
    offset, // packet size
    s_DecodeBuffer.data(), // pointer to packet payload
    s_Width, // packet of width
    s_Height, // packet of height
    s_Framerate, // packet of framerate numerator
    1, // packet of framerate denominator
    g_Instance->m_VideoSessionId.load() // session identifier
  };

  // Track the time from the first to the last packet of this frame (its transfer over the network), the
  // time the complete frame waited in the decode unit queue until this thread picked it up (with frame pacing
  // on, that includes the time this thread was still holding the previous frame when this one arrived early) and the
  // time the frame pacing held it, each with the longest of the window, in microseconds
  AddFrameTime(m_ActiveWndVideoStats.totalReassemblyTimeUs, m_ActiveWndVideoStats.maxReassemblyTimeUs,
    decodeUnit->receiveTimeUs, decodeUnit->enqueueTimeUs);
  AddFrameTime(m_ActiveWndVideoStats.totalDecodeTimeUs, m_ActiveWndVideoStats.maxDecodeTimeUs,
    decodeUnit->enqueueTimeUs, dequeueUs);
  AddFrameTime(m_ActiveWndVideoStats.totalPacerTimeUs, m_ActiveWndVideoStats.maxPacerTimeUs,
    pacingStartUs, pacingEndUs);
  m_ActiveWndVideoStats.decodedFrames++;
  // Add how fast the data packets of this frame arrived, when moonlight-common-c measured it (frame_arrival.hpp): a
  // time of 0 with bytes counts as well, since a coarse clock rounds some frames down and others up
  if (decodeUnit->arrivalBytes > 0) {
    m_ActiveWndVideoStats.totalArrivalTimeUs += decodeUnit->arrivalTimeUs;
    m_ActiveWndVideoStats.totalArrivalBytes += decodeUnit->arrivalBytes;
    m_ActiveWndVideoStats.arrivalFrames++;
  }

  // Calculate time before rendering: the reading of the stats window above, since only the counters of the frame came
  // after it, unless the stats window ended there (its statistics and messages take a reading of their own)
  const uint64_t beforeRenderUs = statsWindowEnded ? LiGetMicroseconds() : statsUs;

  // Attempt to append the packet to the video track for rendering
  auto appendPacket = [&pkt]() {
    return static_cast<int>(g_Instance->m_VideoTrack.AppendPacket(pkt).operation_result);
  };
  constexpr int kAppendSuccess = static_cast<int>(samsung::wasm::OperationResult::kSuccess);
  int appendResult = appendPacket();

  // The buffer of the player is full: retry the same frame, since the player only has to take the frames it holds, and
  // Samsung's operation_result.h says that such a packet "should be sent again". A frame that isn't appended breaks the
  // references of the frames after it, so giving up means a reset of the video pipeline and a keyframe. The retry lasts
  // one frame duration, but at least kAppendBufferFullMinRetryMs, so that 120 FPS (8 ms per frame) tolerates the same
  // stall as 60 FPS. The wait counts into the average rendering time.
  if (appendResult == kAppendResultBufferFull) {
    s_AppendBufferFull++;
    const uint64_t deadline = LiGetMillis() +
      std::max<uint32_t>(kAppendBufferFullMinRetryMs, 1000 / std::max<uint32_t>(1, s_Framerate));
    while (appendResult == kAppendResultBufferFull && g_Instance->m_VideoStarted && LiGetMillis() < deadline) {
      usleep(1000);
      appendResult = appendPacket();
    }
    if (appendResult == kAppendSuccess) {
      s_AppendBufferFullRecovered++;
    }
  }

  if (appendResult == kAppendSuccess) {
    // The moment the player took the frame: one reading for the time of the hand-over, the interval of the player and
    // the last append (in milliseconds, LiGetMillis() at this moment, see SteadyUs())
    const uint64_t handedOverUs = LiGetMicroseconds();
    // Track the time of the hand-over (the retries of a full buffer included) with the longest of the window, and
    // count rendered frames
    AddFrameTime(m_ActiveWndVideoStats.totalRenderTimeUs, m_ActiveWndVideoStats.maxRenderTimeUs, beforeRenderUs,
      handedOverUs);
    m_ActiveWndVideoStats.renderedFrames++;
    // Record the interval at which the frames reach the video player
    RecordPlayerFrameInterval(s_PlayerIntervalClock, s_PlayerIntervals[s_FrameIntervalWindow], handedOverUs);
    s_LastAppendSuccessMs = handedOverUs / 1000;
    s_RejectedModeFailures = 0;
    s_AnyAppendSucceeded = true;
    return DR_OK;
  }

  RecordAppendFailure(appendResult);

  // The player rejects the format of the frames as unsupported. End the stream with a message once that keeps up,
  // instead of requesting keyframes forever on a black screen. The connection is ended through moonlight-common-c,
  // since this thread must not stop it itself.
  if (IsRejectedModeResult(appendResult)) {
    s_RejectedModeFailures++;
    const uint64_t nowMs = LiGetMillis();
    const uint64_t lastProgressMs = std::max(s_LastAppendSuccessMs, s_VideoTrackOpenMs.load());
    if (s_RejectedModeFailures >= kRejectedModeMinFailures && nowMs - lastProgressMs >= kRejectedModeTimeoutMs) {
      ClLogMessage("The video player of the TV keeps rejecting the stream (%s), ending it\n", AppendResultName(appendResult));
      s_TerminatingStream = true;
      LiTerminateConnectionAsync(s_AnyAppendSucceeded ? ERROR_VIDEO_PLAYER_FAILED : ERROR_VIDEO_SETUP_FAILED);
      return DR_OK;
    }
  }

  return DR_NEED_IDR;
}

void MoonlightInstance::AddVideoStats(VIDEO_STATS& src, VIDEO_STATS& dst) {
  // Accumulate video stats from src into dst for aggregated metrics
  dst.receivedFrames += src.receivedFrames;
  dst.decodedFrames += src.decodedFrames;
  dst.renderedFrames += src.renderedFrames;
  dst.totalFrames += src.totalFrames;
  dst.networkDroppedFrames += src.networkDroppedFrames;
  dst.totalReassemblyTimeUs += src.totalReassemblyTimeUs;
  dst.totalDecodeTimeUs += src.totalDecodeTimeUs;
  dst.totalPacerTimeUs += src.totalPacerTimeUs;
  dst.totalRenderTimeUs += src.totalRenderTimeUs;
  dst.maxReassemblyTimeUs = std::max(dst.maxReassemblyTimeUs, src.maxReassemblyTimeUs);
  dst.maxDecodeTimeUs = std::max(dst.maxDecodeTimeUs, src.maxDecodeTimeUs);
  dst.maxPacerTimeUs = std::max(dst.maxPacerTimeUs, src.maxPacerTimeUs);
  dst.maxRenderTimeUs = std::max(dst.maxRenderTimeUs, src.maxRenderTimeUs);
  dst.totalArrivalTimeUs += src.totalArrivalTimeUs;
  dst.totalArrivalBytes += src.totalArrivalBytes;
  dst.arrivalFrames += src.arrivalFrames;

  // Update minimum host processing latency if it's not set or if the source has a valid smaller value
  if (dst.minHostProcessingLatency == 0) {
    dst.minHostProcessingLatency = src.minHostProcessingLatency;
  } else if (src.minHostProcessingLatency != 0) {
    dst.minHostProcessingLatency = MIN(dst.minHostProcessingLatency, src.minHostProcessingLatency);
  }

  // Update the maximum host processing latency if the current source value is higher
  dst.maxHostProcessingLatency = MAX(dst.maxHostProcessingLatency, src.maxHostProcessingLatency);
  dst.totalHostProcessingLatency += src.totalHostProcessingLatency;
  dst.framesWithHostProcessingLatency += src.framesWithHostProcessingLatency;

  // Attempt to retrieve the latest estimated RTT and variance
  if (!LiGetEstimatedRttInfo(&dst.lastRtt, &dst.lastRttVariance)) {
    // Set RTTs to 0 if unavailable
    dst.lastRtt = 0;
    dst.lastRttVariance = 0;
  } else {
    // Our logic to determine if RTT is valid depends on us never
    // getting an RTT of 0. ENet currently ensures RTTs are >= 1.
    assert(dst.lastRtt > 0);
  }

  // Get the current time in milliseconds
  auto now = LiGetMillis();

  // Initialize the measurement start point if this is the first video stat window
  if (!dst.measurementStartTimestamp) {
    dst.measurementStartTimestamp = src.measurementStartTimestamp;
  }

  // Ensure the global measurement timestamp has already started first
  assert(dst.measurementStartTimestamp <= src.measurementStartTimestamp);

  // Compute frames per second metrics for various stages of the video pipeline
  dst.totalFps = (float)dst.totalFrames / ((float)(now - dst.measurementStartTimestamp) / 1000);
  dst.receivedFps = (float)dst.receivedFrames / ((float)(now - dst.measurementStartTimestamp) / 1000);
  dst.decodedFps = (float)dst.decodedFrames / ((float)(now - dst.measurementStartTimestamp) / 1000);
  dst.renderedFps = (float)dst.renderedFrames / ((float)(now - dst.measurementStartTimestamp) / 1000);
}

void MoonlightInstance::FormatVideoStats(VIDEO_STATS& stats, char* output, int length) {
  int ret;
  int offset = 0;
  const char* codecString;

  // Start with an empty string
  output[offset] = 0;

  // Determine the video format being used and assign a readable string
  switch (s_VideoFormat) {
    case VIDEO_FORMAT_H264: // H.264 codec
      codecString = "H.264";
      break;
    case VIDEO_FORMAT_H265: // HEVC codec
      codecString = "HEVC";
      break;
    case VIDEO_FORMAT_H265_MAIN10: // HEVC Main10 codec
      if (LiGetCurrentHostDisplayHdrMode()) {
        codecString = "HEVC 10-bit HDR";
      } else {
        codecString = "HEVC 10-bit SDR";
      }
      break;
    case VIDEO_FORMAT_AV1_MAIN8: // AV1 codec
      codecString = "AV1";
      break;
    case VIDEO_FORMAT_AV1_MAIN10: // AV1 Main10 codec
      if (LiGetCurrentHostDisplayHdrMode()) {
        codecString = "AV1 10-bit HDR";
      } else {
        codecString = "AV1 10-bit SDR";
      }
      break;
    default: // Unknown codec
      assert(false);
      codecString = "UNKNOWN";
      break;
  }

  // If there is a meaningful received frame rate, print basic stream info
  if (stats.receivedFps > 0) {
    if (codecString != nullptr) {
      // Print video resolution, frame rate, and codec name
      ret = snprintf(
        &output[offset], length - offset,
        "Video stream: %dx%d %.2f FPS (Codec: %s)\n",
        s_Width, s_Height, stats.totalFps, codecString
      );
      // Abort if string formatting failed or buffer overflowed
      if (ret < 0 || ret >= length - offset) {
        assert(false);
        return;
      }
      offset += ret;
    }

    // Print frame rates at various stages of the pipeline, and the bitrate that arrives next to the one set in the app.
    // What arrives counts the video frames only, while the host fits its error correction (FEC) and the audio into the
    // set bitrate as well, so it stays below it: about 9 % with 5 % error correction, more with a higher share. The line
    // says so in few words, since the longest line sets the width of the overlay.
    ret = snprintf(
      &output[offset], length - offset,
      "Incoming frame rate from network: %.2f FPS\n"
      "Decoding frame rate: %.2f FPS\n"
      "Rendering frame rate: %.2f FPS\n"
      "Bitrate: %.2f Mbps video received, %.1f Mbps configured (with FEC and audio)\n",
      stats.receivedFps, stats.decodedFps, stats.renderedFps, stats.receivedBitrate,
      g_Instance->m_StreamConfig.bitrate / 1000.0f
    );
    // Abort if string formatting failed or buffer overflowed
    if (ret < 0 || ret >= length - offset) {
      assert(false);
      return;
    }
    offset += ret;
  }

  // Show the frame rate of the host once the first measurement window is complete
  if (s_HostFrameRate > 0.0f) {
    ret = snprintf(
      &output[offset], length - offset,
      "Host frame rate (30 s): %.2f FPS\n",
      s_HostFrameRate
    );
    // Abort if string formatting failed or buffer overflowed
    if (ret < 0 || ret >= length - offset) {
      assert(false);
      return;
    }
    offset += ret;
  }

  // Only display host processing latency if latency data exists
  if (stats.framesWithHostProcessingLatency > 0) {
    // Print min, max, and average host processing latency in milliseconds
    ret = snprintf(
      &output[offset], length - offset,
      "Host processing latency min/max/average: %.1f/%.1f/%.1f ms\n",
      (float)stats.minHostProcessingLatency / 10, (float)stats.maxHostProcessingLatency / 10,
      (float)stats.totalHostProcessingLatency / 10 / stats.framesWithHostProcessingLatency
    );
    // Abort if string formatting failed or buffer overflowed
    if (ret < 0 || ret >= length - offset) {
      assert(false);
      return;
    }
    offset += ret;
  }

  // Show remaining statistics only if some frames have been rendered
  if (stats.renderedFrames != 0) {
    char rttString[32];
    // Format the round-trip time string
    if (stats.lastRtt != 0) {
      // Print the last RTT including variance in milliseconds
      snprintf(
        rttString, sizeof(rttString),
        "%u ms (variance: %u ms)",
        stats.lastRtt, stats.lastRttVariance
      );
    } else {
      // Otherwise, print as "N/A" if RTT is unavailable
      snprintf(rttString, sizeof(rttString), "N/A");
    }

    // Print detailed drop rates and the time a frame spends in each stage on the TV: the transfer of its
    // packets, the wait for the video thread, the frame pacing and the hand-over to the hardware decoder. The transfer
    // also shows as a share of the time between two frames of the stream (1000 ms / frame rate), which is what the
    // bitrate costs: bigger frames take longer to arrive. The times come from a clock in microseconds whose steps on
    // the TV may be about 0.1 ms, so the averages show hundredths of a millisecond and the longest time of a single
    // frame in these windows tenths. The pacing and the wait count per frame that reached this thread, the hand-over
    // per frame that the player took. After the frame receive time comes the rate at which the data packets of these
    // frames arrived (frame_arrival.hpp), when there were enough of them to tell.
    const float receiveTimeMs = (float)stats.totalReassemblyTimeUs / stats.decodedFrames / 1000.0f;
    char arrivalLine[48] = "";
    const uint32_t arrivalMbps =
      FrameArrivalMbps(stats.totalArrivalBytes, stats.totalArrivalTimeUs, stats.arrivalFrames);
    if (arrivalMbps > 0) {
      snprintf(arrivalLine, sizeof(arrivalLine), "Frames arrive at: %u Mbps\n", arrivalMbps);
    }
    ret = snprintf(
      &output[offset], length - offset,
      "Frames dropped by your network connection: %.2f%%\n"
      "Average network latency: %s\n"
      "Average frame receive time: %.2f ms (%.0f%% of the frame time)\n"
      "%s"
      "Average frame wait time: %.2f ms\n"
      "Average frame pacing delay: %.2f ms\n"
      "Average rendering time: %.2f ms\n"
      "Longest frame times (ms): receive %.1f, wait %.1f, pacing %.1f, rendering %.1f\n"
      "Pending frames: %d (max %d)\n",
      (float)stats.networkDroppedFrames / stats.totalFrames * 100,
      rttString,
      receiveTimeMs, receiveTimeMs * s_Framerate / 10.0f,
      arrivalLine,
      (float)stats.totalDecodeTimeUs / stats.decodedFrames / 1000.0f,
      (float)stats.totalPacerTimeUs / stats.decodedFrames / 1000.0f,
      (float)stats.totalRenderTimeUs / stats.renderedFrames / 1000.0f,
      stats.maxReassemblyTimeUs / 1000.0f, stats.maxDecodeTimeUs / 1000.0f, stats.maxPacerTimeUs / 1000.0f,
      stats.maxRenderTimeUs / 1000.0f,
      LiGetPendingVideoFrames(), std::max(s_PendingFramesMax, s_LastWndPendingFramesMax)
    );
    // Abort if string formatting failed or buffer overflowed
    if (ret < 0 || ret >= length - offset) {
      assert(false);
      return;
    }
    offset += ret;
  }

  // Print how evenly the frames leave the host and reach the video player over the last two windows, once there are
  // intervals to compare (see frame_intervals.hpp)
  const uint32_t frameUs = 1000000 / std::max<uint32_t>(1, s_Framerate);
  const int previousWindow = s_FrameIntervalWindow ^ 1;
  const FrameIntervalSummary hostIntervals = SummarizeFrameIntervals(s_HostIntervals[previousWindow],
    s_HostIntervals[s_FrameIntervalWindow], frameUs);
  const FrameIntervalSummary playerIntervals = SummarizeFrameIntervals(s_PlayerIntervals[previousWindow],
    s_PlayerIntervals[s_FrameIntervalWindow], frameUs);
  ret = FormatFrameIntervalLine("Host", hostIntervals, &output[offset], length - offset);
  if (ret < 0) {
    assert(false);
    return;
  }
  offset += ret;
  ret = FormatFrameIntervalLine("TV player", playerIntervals, &output[offset], length - offset);
  if (ret < 0) {
    assert(false);
    return;
  }
  offset += ret;

  // Show the totals of the whole session, so that brief drops between the overlay updates aren't missed
  if (m_GlobalVideoStats.totalFrames != 0) {
    // Print the network frame drops and the recovery keyframes since the stream started
    ret = snprintf(
      &output[offset], length - offset,
      "Session frames dropped by network: %u (%.2f%%)\n"
      "Session frames dropped by the TV: %u (video pipeline resets: %u)\n"
      "Session recovery keyframes: %u\n",
      m_GlobalVideoStats.networkDroppedFrames,
      (float)m_GlobalVideoStats.networkDroppedFrames / m_GlobalVideoStats.totalFrames * 100,
      s_SessionTvDroppedFrames, LiGetClientVideoResets(),
      s_RecoveryIdrFrames
    );
    // Abort if string formatting failed or buffer overflowed
    if (ret < 0 || ret >= length - offset) {
      assert(false);
      return;
    }
    offset += ret;

    // Print the frames the player of the TV rejected, by kind, once there are any
    const uint32_t appendFailures = s_AppendBufferFull + s_AppendKeyframeRequired + s_AppendTrackNotReady + s_AppendOtherFailures;
    if (appendFailures != 0) {
      ret = snprintf(
        &output[offset], length - offset,
        "TV player rejections: buffer full %u (%u recovered), keyframe required %u, track not ready %u, other %u (last code %d)\n",
        s_AppendBufferFull, s_AppendBufferFullRecovered, s_AppendKeyframeRequired, s_AppendTrackNotReady,
        s_AppendOtherFailures, s_AppendLastFailureCode
      );
      if (ret < 0 || ret >= length - offset) {
        assert(false);
        return;
      }
      offset += ret;
    }

    // Print the FEC recoveries of the session: losses the parity packets repaired mostly without a visible effect,
    // how long the longest repair blocked the receive thread, and how close the worst block came to losing a frame
    VIDEO_NETWORK_STATS networkStats = {};
    LiGetVideoNetworkStats(&networkStats);
    ret = snprintf(
      &output[offset], length - offset,
      "Session FEC recoveries: %u blocks, %u packets (longest %u ms, %u slow, %u failed)\n",
      networkStats.fecRecoveredBlocks, networkStats.fecRecoveredPackets, networkStats.fecLongestRecoveryMs,
      networkStats.fecSlowRecoveries, networkStats.fecRecoveryFailures
    );
    if (ret < 0 || ret >= length - offset) {
      assert(false);
      return;
    }
    offset += ret;
    if (networkStats.fecWorstParityPackets != 0) {
      ret = snprintf(
        &output[offset], length - offset,
        "Worst FEC block: %u of %u parity packets used\n",
        networkStats.fecWorstMissingPackets, networkStats.fecWorstParityPackets
      );
      if (ret < 0 || ret >= length - offset) {
        assert(false);
        return;
      }
      offset += ret;
    }
    // (The receive buffer of the video socket stays the same for the whole stream, so only the log of the stream start
    // names it)
  }

  // Print the audio stream: the negotiated format, the data rate of its packets and the packets the network lost
  ret = FormatAudioStreamStats(g_AudioStreamStats, s_AudioRateWindow, LiGetMillis(), &output[offset], length - offset);
  if (ret < 0) {
    assert(false);
    return;
  }
  offset += ret;

  // Print the top of the WASM heap against the fixed memory size. It never goes down, since freed memory is reused
  // below it, so a steady climb over hours is the warning sign of a leak before an allocation aborts the module.
  const uintptr_t heapTop = (uintptr_t)sbrk(0);
  ret = snprintf(
    &output[offset], length - offset,
    "WASM heap top: %u of %u MB (+%u MB this stream)\n",
    (unsigned)(heapTop >> 20), kWasmMemoryMb, (unsigned)((heapTop > s_HeapTopAtSetup ? heapTop - s_HeapTopAtSetup : 0) >> 20)
  );
  if (ret < 0 || ret >= length - offset) {
    assert(false);
    return;
  }
  offset += ret;
}

void MoonlightInstance::TogglePerformanceStats() {
  // Step the performance stats overlay to its next level: Off, Compact, Full, Off. The remote (main thread) and the
  // gamepad combo (gamepad thread) can press at the same time, so each press moves one level in one atomic step.
  const int level = CyclePerformanceStatsLevel(m_PerformanceStatsLevel);

  // Tell the JS code the new level. The figures for it follow from the video decoder thread at the next stats window,
  // and the ones for the previous level that are still on their way are ignored there.
  PostToJs(FormatPerformanceStatsLevelMessage(level));
}

bool MoonlightInstance::WaitFor(std::condition_variable* variable, std::function<bool()> condition, std::chrono::milliseconds timeout) {
  std::unique_lock<std::mutex> lock(m_Mutex);
  variable->wait_for(lock, timeout, [&]() { return m_ConnectionCancelled.load() || condition(); });
  // Report whether the condition was met, rather than the connection being cancelled or the wait timing out
  return !m_ConnectionCancelled.load() && condition();
}

DECODER_RENDERER_CALLBACKS MoonlightInstance::s_DrCallbacks = {
  .setup = MoonlightInstance::VidDecSetup,
  .cleanup = MoonlightInstance::VidDecCleanup,
  .submitDecodeUnit = MoonlightInstance::VidDecSubmitDecodeUnit,
  .capabilities = 0,
};
