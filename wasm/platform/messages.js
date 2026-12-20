/* eslint-disable */

const SyncFunctions = {
  // no parameters
  'makeCert': (...args) => Module.makeCert(...args),
  // cert, privateKey, myUniqueid
  'httpInit': (...args) => Module.httpInit(...args),
  /* host, httpPort, width, height, fps, bitrate, rikey, rikeyid, appversion, gfeversion, rtspurl, serverCodecModeSupport,
  framePacing, optimizeGames, rumbleFeedback, mouseEmulation, controllerMappings, audioBackend,
  audioConfig, audioSync, audioJitter, playHostAudio, decryptHostAudio, videoCodec, hdrMode, fullRange, gameMode,
  disableWarnings, performanceStats, refFrameInvalidation, hdrMetadata, controllerType, surroundQuality, audioQos */
  'startRequest': (...args) => Module.startStream(...args),
  // no parameters
  'cancelRequest': (...args) => Module.cancelRequest(...args),
};

const AsyncFunctions = {
  // url, ppk, binaryResponse
  'openUrl': (id, url, ppk, binary) => Module.openUrl(id, url, ppk, binary),
  // no parameters
  'STUN': (...args) => Module.stun(...args),
  // serverMajorVersion, address, httpPort, randomNumber
  'pair': (...args) => Module.pair(...args),
  // macAddress, subnetBroadcast
  'wakeOnLan': (...args) => Module.wakeOnLan(...args),
};

var callbacks = {}
var callbacks_ids = 1;

function escapeHTML(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeBackendMessageText(text) {
  return String(text || '')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .trim();
}

function replaceKnownStageLabels(text) {
  const stageLabels = [
    'none',
    'platform initialization',
    'name resolution',
    'audio stream initialization',
    'RTSP handshake',
    'control stream initialization',
    'video stream initialization',
    'input stream initialization',
    'control stream establishment',
    'video stream establishment',
    'audio stream establishment',
    'input stream establishment',
  ];

  const translatedStageLabels = [
    t('none'),
    t('platform initialization'),
    t('name resolution'),
    t('audio stream initialization'),
    t('RTSP handshake'),
    t('control stream initialization'),
    t('video stream initialization'),
    t('input stream initialization'),
    t('control stream establishment'),
    t('video stream establishment'),
    t('audio stream establishment'),
    t('input stream establishment'),
  ];

  const translateStages = (part) => {
    let result = part;
    stageLabels.forEach((label, i) => {
      const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      result = result.replace(new RegExp(escapedLabel, 'gi'), translatedStageLabels[i]);
    });
    return result;
  };
  // The progress line of a stage (ClStageStarting() in wasm/connectionlistener.cpp, 'Starting RTSP handshake...') is
  // translated as a whole, so that each language puts the stage into a sentence of its own (e.g. 'Démarrage : …')
  // instead of a word for 'Starting' in front of it
  const progress = /^Starting (.+?)\.\.\.$/.exec(text);
  if (progress) {
    return t('Starting the %1$s...', translateStages(progress[1]));
  }
  return translateStages(text);
}

// Translate the audio lines of the performance stats (FormatAudioStreamStats() in wasm/audio_stream_stats.hpp), e.g.
// 'Audio stream: Opus 5.1 surround (6 channels), 5 ms packets, 512 kbps' and
// 'Audio CPU: decode 11.80 ms/s (max 0.21 ms), output 0.42 ms/s (max 0.05 ms)'
function replaceKnownAudioStatsLabels(text) {
  const layouts = {
    'Mono': t('Mono'),
    'Stereo': t('Stereo'),
    '5.1 surround': t('5.1 surround'),
    '7.1 surround': t('7.1 surround'),
  };
  return text
    .replace(/Audio stream: Opus (?:(Mono|Stereo|5\.1 surround|7\.1 surround) \()?(\d+) channels\)?, ([\d.]+) ms packets/g, function(match, layout, channels, packetMs) {
      const channelText = t('%1$s channels', channels);
      return t('Audio stream:') + ' Opus ' + (layout ? layouts[layout] + ' (' + channelText + ')' : channelText) + ', ' +
        t('%1$s ms packets', packetMs);
    })
    .replace(/Audio CPU: decode ([\d.]+) ms\/s \(max ([\d.]+) ms\), output ([\d.]+) ms\/s \(max ([\d.]+) ms\)/g,
      function(match, decode, decodeMax, output, outputMax) {
        return t('Audio CPU: decode %1$s ms/s (max %2$s ms), output %3$s ms/s (max %4$s ms)', decode, decodeMax, output, outputMax);
      })
    .replace(/Session audio packets lost by network:/g, t('Session audio packets lost by network:'))
    .replace(/Session audio decode errors:/g, t('Session audio decode errors:'))
    .replace(/TV audio player rejections:/g, t('TV audio player rejections:'));
}

// Translate the lines of the frame intervals (FormatFrameIntervalLine() in wasm/frame_intervals.hpp), e.g.
// 'Host frame intervals: deviation 0.47 ms, p95 17.0 ms, 0.0% off cadence'
function replaceKnownFrameIntervalLabels(text) {
  const labels = {
    'Host': t('Host frame intervals:'),
    'TV player': t('TV player frame intervals:'),
  };
  return text.replace(/(Host|TV player) frame intervals: deviation ([\d.]+) ms, p95 ([\d.]+) ms, ([\d.]+)% off cadence/g,
    function(match, source, deviation, p95, offCadence) {
      return labels[source] + ' ' + t('deviation %1$s ms, p95 %2$s ms, %3$s% off cadence', deviation, p95, offCadence);
    });
}

function replaceKnownStatsLabels(text) {
  return replaceKnownFrameIntervalLabels(replaceKnownAudioStatsLabels(text))
    .replace(/Video stream:/g, t('Video stream:'))
    .replace(/Codec:/g, t('Codec:'))
    .replace(/Incoming frame rate from network:/g, t('Incoming frame rate from network:'))
    .replace(/Decoding frame rate:/g, t('Decoding frame rate:'))
    .replace(/Rendering frame rate:/g, t('Rendering frame rate:'))
    // The received figure counts the video alone, while the configured bitrate also has to hold the error correction
    // (FEC) and the audio of the host (FormatVideoStats() in wasm/wasmplayer.cpp), so the line says both
    .replace(/Bitrate: ([\d.]+) Mbps video received, ([\d.]+) Mbps configured \(with FEC and audio\)/g, function(match, received, configured) {
      return t('Bitrate: %1$s Mbps video received, %2$s Mbps configured (with FEC and audio)', received, configured);
    })
    .replace(/Host frame rate \(30 s\):/g, t('Host frame rate (30 s):'))
    .replace(/Host processing latency min\/max\/average:/g, t('Host processing latency min/max/average:'))
    .replace(/Frames dropped by your network connection:/g, t('Frames dropped by your network connection:'))
    .replace(/Average network latency:/g, t('Average network latency:'))
    .replace(/\bvariance:/g, t('variance:'))
    .replace(/\bN\/A\b/g, t('N/A'))
    .replace(/Average frame receive time:/g, t('Average frame receive time:'))
    // The share of the time between two frames of the stream that the frame receive time fills, which is what the
    // bitrate costs
    .replace(/\((\d+)% of the frame time\)/g, function(match, share) {
      return t('(%1$s% of the frame time)', share);
    })
    // The rate at which the data packets of the frames arrived (FormatVideoStats() in wasm/wasmplayer.cpp,
    // wasm/frame_arrival.hpp), as a whole, so that a language orders the words its own way
    .replace(/Frames arrive at: (\d+) Mbps/g, function(match, rate) {
      return t('Frames arrive at: %1$s Mbps', rate);
    })
    .replace(/Average frame wait time:/g, t('Average frame wait time:'))
    .replace(/Average frame pacing delay:/g, t('Average frame pacing delay:'))
    .replace(/Average rendering time:/g, t('Average rendering time:'))
    // The longest time of a single frame in each of these stages in the windows of the message (FormatVideoStats() in
    // wasm/wasmplayer.cpp), as a whole, so that a language orders the words its own way
    .replace(/Longest frame times \(ms\): receive ([\d.]+), wait ([\d.]+), pacing ([\d.]+), rendering ([\d.]+)/g,
      function(match, receive, wait, pacing, rendering) {
        return t('Longest frame times (ms): receive %1$s, wait %2$s, pacing %3$s, rendering %4$s', receive, wait, pacing,
          rendering);
      })
    .replace(/Pending frames:/g, t('Pending frames:'))
    .replace(/Session frames dropped by network:/g, t('Session frames dropped by network:'))
    .replace(/Session frames dropped by the TV:/g, t('Session frames dropped by the TV:'))
    // The count behind the frames that the TV dropped, and the kinds of the rejections of the player
    // (FormatVideoStats() in wasm/wasmplayer.cpp), each as a whole, so that a language orders them its own way
    .replace(/\(video pipeline resets: (\d+)\)/g, function(match, resets) {
      return t('(video pipeline resets: %1$s)', resets);
    })
    .replace(/buffer full (\d+) \((\d+) recovered\), keyframe required (\d+), track not ready (\d+), other (\d+) \(last code (-?\d+)\)/g,
      function(match, bufferFull, recovered, keyframeRequired, trackNotReady, other, lastCode) {
        return t('buffer full %1$s (%2$s recovered), keyframe required %3$s, track not ready %4$s, other %5$s (last code %6$s)',
          bufferFull, recovered, keyframeRequired, trackNotReady, other, lastCode);
      })
    .replace(/Session recovery keyframes:/g, t('Session recovery keyframes:'))
    // The FEC recoveries of the session, the worst FEC block (FormatVideoStats() in wasm/wasmplayer.cpp) and the top of
    // the WASM heap, each as a whole, so that a language orders the words its own way
    .replace(/Session FEC recoveries: (\d+) blocks, (\d+) packets \(longest (\d+) ms, (\d+) slow, (\d+) failed\)/g,
      function(match, blocks, packets, longest, slow, failed) {
        return t('Session FEC recoveries: %1$s blocks, %2$s packets (longest %3$s ms, %4$s slow, %5$s failed)', blocks, packets,
          longest, slow, failed);
      })
    .replace(/Worst FEC block: (\d+) of (\d+) parity packets used/g, function(match, used, parity) {
      return t('Worst FEC block: %1$s of %2$s parity packets used', used, parity);
    })
    .replace(/TV player rejections:/g, t('TV player rejections:'))
    .replace(/WASM heap top: (\d+) of (\d+) MB \(\+(\d+) MB this stream\)/g, function(match, top, size, growth) {
      return t('WASM heap top: %1$s of %2$s MB (+%3$s MB this stream)', top, size, growth);
    })
    .replace(/Slow connection to PC\.\nReduce your bitrate!/g, t('Slow connection to PC.\nReduce your bitrate!'));
}

function replaceKnownWolErrorLabels(text) {
  const wolErrorLabels = [
    'Invalid MAC address format',
    // kWakeOnLanUnknownMacError of wasm/wake_on_lan.hpp
    'The PC hasn\'t reported its MAC address (00:00:00:00:00:00)',
    'Failed to create socket',
    'Failed to enable broadcast',
    'Failed to send magic packet to MAC address',
    'Failed to send IPv6 magic packet to MAC address',
    'Unknown error'
  ];

  const translatedWolErrorLabels = [
    t('Invalid MAC address format'),
    t('The PC hasn\'t reported its MAC address (00:00:00:00:00:00)'),
    t('Failed to create socket'),
    t('Failed to enable broadcast'),
    t('Failed to send magic packet to MAC address'),
    t('Failed to send IPv6 magic packet to MAC address'),
    t('Unknown error')
  ];

  let translated = text;
  wolErrorLabels.forEach((label, i) => {
    const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    translated = translated.replace(new RegExp(escapedLabel, 'gi'), translatedWolErrorLabels[i]);
  });

  return translated;
}

// The resolutions of the settings by their short names, for the compact statistics line
const COMPACT_STATS_RESOLUTIONS = {
  '854x480': '480p',
  '1280x720': '720p',
  '1920x1080': '1080p',
  '2560x1440': '1440p',
  '3200x1800': '1800p',
  '3840x2160': '4K',
};

// Read the figures of a 'StatCompactMsg: ' message (FormatCompactStatsMessage() in wasm/compact_stats.hpp), or return null
// for a text that is not such an object
function parseCompactStats(text) {
  try {
    const data = JSON.parse(text);
    return data && typeof data === 'object' && isFinite(data.w) && isFinite(data.h) && isFinite(data.fps) ? data : null;
  } catch (e) {
    return null;
  }
}

// Build the compact statistics line from its figures, e.g.
// '4K60 HEVC HDR · 59.9 fps · 74 Mb/s · RTT 3 ms · Net drops 0.1% · Wait+pacing 6.3 ms'
// (the stream, the frames handed to the video player per second, the bitrate received, the round-trip time, the frames
// lost on the network, and the time a frame waited for the video thread plus the frame pacing delay). A figure that is
// not known yet (null) is left out. The idea of a compact line comes from Artemis, StreamLight and moonlight-tv.
function formatCompactStatsLine(data) {
  const known = (value) => typeof value === 'number' && isFinite(value);
  const resolution = COMPACT_STATS_RESOLUTIONS[data.w + 'x' + data.h];
  const stream = [resolution ? resolution + data.fps : data.w + 'x' + data.h + '@' + data.fps, data.codec,
    data.hdr ? 'HDR' : data.bits === 10 ? '10-bit' : ''];
  const parts = [stream.filter((text) => !!text).join(' ')];
  if (known(data.rfps)) {
    parts.push(data.rfps.toFixed(1) + ' fps');
  }
  if (known(data.mbps)) {
    parts.push((data.mbps < 10 ? data.mbps.toFixed(1) : String(Math.round(data.mbps))) + ' Mb/s');
  }
  if (known(data.rtt)) {
    parts.push('RTT ' + data.rtt + ' ms');
  }
  if (known(data.drop)) {
    parts.push(t('Net drops') + ' ' + data.drop.toFixed(1) + '%');
  }
  if (known(data.delay)) {
    parts.push(t('Wait+pacing') + ' ' + data.delay.toFixed(1) + ' ms');
  }
  return parts.join(' \u00b7 ');
}

// The graph of the full statistics: one bar per message of the full statistics for the round-trip time and a red mark
// above it when frames were lost on the network in the 2 seconds of that message, over the last 60 messages (2 minutes),
// drawn on a small canvas above the text each time the text comes. The points come with the text ('StatMsg: ',
// FormatFullStatsMessage() in wasm/compact_stats.hpp) instead of a message of their own, as in the graph of the fork of
// fidoboy (moonlight-tizen-ac3, GPL-3.0, 262477c and 5bc0c57), whose colour steps of the RTT for a local network (below
// 5 ms, 5 to 9 ms, 10 to 19 ms, 20 ms or more) come from its 441d5c0.
const STATS_GRAPH_SLOTS = 60;
// The time of one slot: the module sends the full statistics at every second stats window of about a second
// (kFullStatsWindows in wasm/compact_stats.hpp), so that the TV draws the overlay half as often as with each window
const STATS_GRAPH_SLOT_MS = 2000;
const STATS_GRAPH_RTT_STEPS_MS = [5, 10, 20];
// Mint, amber, orange and red of the theme for the steps, grey for an RTT that isn't known
const STATS_GRAPH_RTT_COLORS = ['#2EE6A0', '#FFC547', '#FF8A4C', '#FF5C7A'];
const STATS_GRAPH_UNKNOWN_COLOR = '#8D96B8';
const STATS_GRAPH_DROP_COLOR = '#FF5C7A';
// The size of the canvas in CSS pixels (style.css): a label row, the lane of the drop marks and the bars
const STATS_GRAPH_WIDTH = 480;
const STATS_GRAPH_HEIGHT = 72;
const STATS_GRAPH_DROP_TOP = 24;
const STATS_GRAPH_BARS_TOP = 36;
// The points of the graph, oldest first: { rtt, lost } (rtt null while unknown), or null for a slot without figures,
// e.g. while the video track was closed. The start of a stream and a change of the level empty it.
var statsGraphPoints = [];
// When the last point came, in ms, to find the slots without figures before the next one
var statsGraphLastPointMs = 0;

// Split the text of a 'StatMsg: ' message into the point of the graph on its first line and the text of the full
// statistics after it: { point: { rtt, lost } or null, text }. A text without a point is shown as it is.
function parseFullStatsMessage(body) {
  const text = String(body);
  const lineEnd = text.indexOf('\n');
  if (text.charAt(0) !== '{' || lineEnd < 0) {
    return { point: null, text: text };
  }
  try {
    const data = JSON.parse(text.slice(0, lineEnd));
    const rtt = data && typeof data.rtt === 'number' && isFinite(data.rtt) && data.rtt > 0 ? data.rtt : null;
    const lost = data && typeof data.lost === 'number' && isFinite(data.lost) && data.lost > 0 ? data.lost : 0;
    return { point: data && typeof data === 'object' ? { rtt: rtt, lost: lost } : null, text: text.slice(lineEnd + 1) };
  } catch (e) {
    return { point: null, text: text };
  }
}

// The colour step of a round-trip time: 0 below 5 ms, 1 from 5 ms, 2 from 10 ms, 3 from 20 ms, or -1 while unknown
function getStatsGraphRttStep(rtt) {
  if (typeof rtt !== 'number' || !(rtt > 0)) {
    return -1;
  }
  let step = 0;
  STATS_GRAPH_RTT_STEPS_MS.forEach((limit) => {
    if (rtt >= limit) {
      step++;
    }
  });
  return step;
}

// Add a point to the graph at the time nowMs. The time of a slot or more without figures before it (the decoder thread
// sends them only while frames arrive) shows as gaps, and only the last 60 slots stay.
function addStatsGraphPoint(point, nowMs) {
  if (statsGraphPoints.length > 0 && statsGraphLastPointMs > 0) {
    const missed = Math.min(STATS_GRAPH_SLOTS, Math.round((nowMs - statsGraphLastPointMs) / STATS_GRAPH_SLOT_MS) - 1);
    for (let i = 0; i < missed; i++) {
      statsGraphPoints.push(null);
    }
  }
  statsGraphPoints.push(point);
  statsGraphLastPointMs = nowMs;
  if (statsGraphPoints.length > STATS_GRAPH_SLOTS) {
    statsGraphPoints.splice(0, statsGraphPoints.length - STATS_GRAPH_SLOTS);
  }
}

// Forget the points of the graph
function resetStatsGraph() {
  statsGraphPoints = [];
  statsGraphLastPointMs = 0;
}

// The round-trip time at the top of the bars, in ms: 25 ms, or the next multiple of 25 ms above the highest RTT shown
function getStatsGraphScaleMs(points) {
  let highest = 0;
  points.forEach((point) => {
    if (point && point.rtt > highest) {
      highest = point.rtt;
    }
  });
  return Math.max(25, Math.ceil(highest / 25) * 25);
}

// The time that the graph covers as its label says it, e.g. '2 min', so that nobody takes a bar for a second
function getStatsGraphSpanLabel() {
  return Math.round(STATS_GRAPH_SLOTS * STATS_GRAPH_SLOT_MS / 60000) + ' min';
}

// Draw the points on the canvas of the graph: the label 'RTT' with the scale of the bars and the time that the graph
// covers on the left and the legend of the drop marks on the right, then one slot per point with the newest on the right
function drawStatsGraph(canvas, points) {
  const context = canvas.getContext ? canvas.getContext('2d') : null;
  if (!context) {
    return;
  }
  // As many pixels as the screen has, so that the bars and labels stay sharp on a 4K TV
  const ratio = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
  if (canvas.width !== Math.round(STATS_GRAPH_WIDTH * ratio)) {
    canvas.width = Math.round(STATS_GRAPH_WIDTH * ratio);
    canvas.height = Math.round(STATS_GRAPH_HEIGHT * ratio);
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, STATS_GRAPH_WIDTH, STATS_GRAPH_HEIGHT);
  const scaleMs = getStatsGraphScaleMs(points);
  const barsHeight = STATS_GRAPH_HEIGHT - STATS_GRAPH_BARS_TOP;
  context.textBaseline = 'top';
  context.font = '700 15px Manrope, Roboto, sans-serif';
  context.fillStyle = '#FFFFFF';
  context.textAlign = 'left';
  context.fillText('RTT', 0, 0);
  context.fillStyle = STATS_GRAPH_UNKNOWN_COLOR;
  context.fillText('0–' + scaleMs + ' ms \u00b7 ' + getStatsGraphSpanLabel(), context.measureText('RTT').width + 10, 0);
  context.textAlign = 'right';
  context.fillText(t('Net drops'), STATS_GRAPH_WIDTH, 0);
  context.fillStyle = STATS_GRAPH_DROP_COLOR;
  context.fillRect(STATS_GRAPH_WIDTH - context.measureText(t('Net drops')).width - 18, 3, 10, 10);
  // The top of the scale and the base line
  context.fillStyle = 'rgba(255, 255, 255, 0.16)';
  context.fillRect(0, STATS_GRAPH_BARS_TOP, STATS_GRAPH_WIDTH, 1);
  context.fillRect(0, STATS_GRAPH_HEIGHT - 1, STATS_GRAPH_WIDTH, 1);
  const slotWidth = STATS_GRAPH_WIDTH / STATS_GRAPH_SLOTS;
  const firstSlot = STATS_GRAPH_SLOTS - points.length;
  points.forEach((point, index) => {
    if (!point) {
      return;
    }
    const x = Math.round((firstSlot + index) * slotWidth) + 1;
    const width = Math.max(1, Math.round(slotWidth) - 2);
    const step = getStatsGraphRttStep(point.rtt);
    const height = step < 0 ? 2 : Math.max(2, Math.round(Math.min(1, point.rtt / scaleMs) * barsHeight));
    context.fillStyle = step < 0 ? STATS_GRAPH_UNKNOWN_COLOR : STATS_GRAPH_RTT_COLORS[step];
    context.fillRect(x, STATS_GRAPH_HEIGHT - height, width, height);
    if (point.lost > 0) {
      context.fillStyle = STATS_GRAPH_DROP_COLOR;
      context.fillRect(x, STATS_GRAPH_DROP_TOP, width, 6);
    }
  });
}

// Whether the figures of the performance statistics belong on the screen: only while a stream runs. The video decoder
// thread of the module can send one more 'StatMsg: ' or 'StatCompactMsg: ' after the end of the stream (until the stop
// thread ends it), which would show the overlay over the app list, and the one of a stream that ended without video
// would show over the launch screen of its retry (retryStreamStart() in index.js).
function isShowingStreamStats() {
  return isInGame === true && wasmSessionStarted === true;
}

// The rows of the full statistics in the text element of the overlay: one block per line with a text node of its own,
// built once and then rewritten only where its line changed, so that the TV lays out and draws again only those lines,
// not the whole text with each update; a row is added or removed only when the number of lines changes. The idea comes
// from the fork of fidoboy (moonlight-tizen-ac3, GPL-3.0, d2029ee3). The text element doesn't get narrower or lower
// during a stream: its size only grows (min-width and min-height), so that a line that gets shorter, or one that wraps
// and then doesn't, doesn't resize the box, and with it the layer of the overlay that the TV then draws anew as a whole.
// A text element of its own (the start of a stream and a change of the level empty the overlay) starts them again.
var statsTextRows = null;

// Write the lines of the full statistics into the rows of the text element
function writeStatsTextRows(textElement, text) {
  const lines = text.split('\n');
  let rows = statsTextRows;
  if (!rows || rows.element !== textElement) {
    textElement.textContent = '';
    textElement.style.minWidth = '';
    textElement.style.minHeight = '';
    rows = statsTextRows = { element: textElement, nodes: [], width: 0, height: 0 };
  }
  while (rows.nodes.length < lines.length) {
    const row = document.createElement('div');
    row.className = 'stats-row';
    const node = document.createTextNode('');
    row.appendChild(node);
    textElement.appendChild(row);
    rows.nodes.push(node);
  }
  while (rows.nodes.length > lines.length) {
    textElement.removeChild(rows.nodes.pop().parentNode);
  }
  // Each row keeps the line break after its line, so that the text of the overlay reads as before (a line break at the
  // end of a block adds no empty line)
  lines.forEach((line, index) => {
    const value = index < lines.length - 1 ? line + '\n' : line;
    if (rows.nodes[index].nodeValue !== value) {
      rows.nodes[index].nodeValue = value;
    }
  });
}

// Let the text element of the full statistics only grow during a stream: read its size once the overlay shows (the
// layout that the next frame would do anyway) and keep the largest as its minimum
function keepStatsTextSize() {
  const rows = statsTextRows;
  if (!rows) {
    return;
  }
  const box = rows.element.getBoundingClientRect();
  if (box.width > rows.width) {
    rows.width = Math.ceil(box.width);
    rows.element.style.minWidth = rows.width + 'px';
  }
  if (box.height > rows.height) {
    rows.height = Math.ceil(box.height);
    rows.element.style.minHeight = rows.height + 'px';
  }
}

// Show the performance statistics overlay with a text, as the compact line or as the full statistics with the graph of
// the given points above it (none for an empty list), or hide it while the text is empty. The text has an element of its
// own next to the canvas of the graph; a script that empties the overlay (e.g. at the start of a stream) removes both.
// The compact line is one text; the full statistics are rows that only change where a line changed (writeStatsTextRows()).
function showPerformanceStats(text, isCompact, graphPoints) {
  const overlay = document.getElementById('performance-stats');
  if (!overlay) {
    return;
  }
  overlay.classList.toggle('is-compact', !!isCompact);
  overlay.style.background = '';
  if (!text) {
    overlay.textContent = '';
    overlay.style.display = 'none';
    return;
  }
  let textElement = overlay.querySelector('.stats-text');
  let canvas = overlay.querySelector('.stats-graph');
  if (!textElement) {
    overlay.textContent = '';
    textElement = document.createElement('div');
    textElement.className = 'stats-text';
    overlay.appendChild(textElement);
    canvas = null;
  }
  if (isCompact) {
    // The compact line as one text, as before; the rows of the full statistics in this element go with it
    if (statsTextRows && statsTextRows.element === textElement) {
      statsTextRows = null;
      textElement.style.minWidth = '';
      textElement.style.minHeight = '';
    }
    textElement.textContent = text;
  } else {
    writeStatsTextRows(textElement, text);
  }
  if (graphPoints && graphPoints.length > 0) {
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'stats-graph';
      overlay.insertBefore(canvas, textElement);
    }
    drawStatsGraph(canvas, graphPoints);
  } else if (canvas) {
    overlay.removeChild(canvas);
  }
  overlay.style.display = 'inline-block';
  if (!isCompact) {
    keepStatsTextSize();
  }
}

// Join each protocol to its port with a no-break space, so that a line never ends between 'TCP' and '48010'
function keepPortsTogether(ports) {
  return ports.replace(/(TCP|UDP) /g, '$1\u00a0');
}

// Translate the message of a connection stage that failed and the ports of the host PC it needs
// (FormatStageFailedMessage() in wasm/connection_ports.hpp), e.g. 'RTSP handshake failed (error 10060)'
function replaceKnownConnectionErrorLabels(text) {
  return text
    .replace(/^(.+) failed \(error (-?\d+)\)$/m, function(match, stage, errorCode) {
      return t('%1$s failed (error %2$s)', stage, errorCode);
    })
    .replace(/^Check that the firewall of the host PC and your router don't block these ports: (.+)$/m, function(match, ports) {
      return t('Check that the firewall of the host PC and your router don\'t block these ports: %1$s', keepPortsTogether(ports));
    });
}

function translateBackendMessage(text) {
  const normalized = normalizeBackendMessageText(text);

  let translated = t(normalized);
  translated = replaceKnownConnectionErrorLabels(translated);
  translated = replaceKnownStageLabels(translated);
  translated = replaceKnownStatsLabels(translated);

  return translated;
}

// Turn a text into the HTML of a dialog text (warningDialog() in index.js sets it as innerHTML): its characters as they
// are, and each line break as <br>, so that a blank line stays a paragraph break
function formatDialogText(text) {
  return escapeHTML(text).replace(/\n/g, '<br>');
}

// The requests of the one HTTP thread of the WebAssembly module (openUrl and pair), which run one at a time, each one
// once the one before it answered or timed out. A box art download waits behind every other request that comes in
// while it waits: opening a host with a cold box art cache queues the box art of every app (at most two at once,
// NvHTTP.getBoxArt() in utils.js), and the requests that start, resume or quit an app must not wait for them. Each
// entry is { boxArt, streamStart, start(finish), drop(reason), cancel(reason) }: start() sends the request and calls
// finish() once it is settled, drop() settles a box art download or a launch or resume request that leaves the queue
// unsent, and cancel() cancels the one that runs. The idea comes from the fork of mmadej20 (moonlight-tizen-modern,
// GPL-3.0, f4eff8e); the queue is new.
var _httpQueue = [];
// The entry of the request that runs, or null
var _httpCurrent = null;
// The pairing request waiting in the JS queue, if any, so that canceling can keep it from starting
var _queuedPairing = null;

// Whether a request downloads box art (NvHTTP.getBoxArt() in utils.js), the only one for /appasset
function isBoxArtRequest(params) {
  return /\/appasset\?/.test(String(params[0]));
}

// Whether a request starts a stream: the launch or resume request of NvHTTP.launchApp() and resumeApp() in utils.js
function isStreamStartRequest(params) {
  return /\/(?:launch|resume)\?/.test(String(params[0]));
}

// Start the request at the front of the queue, unless one runs
function runNextHttpRequest() {
  if (_httpCurrent || _httpQueue.length === 0) {
    return;
  }
  var entry = _httpQueue.shift();
  var finished = false;
  var finish = function() {
    if (finished) {
      return;
    }
    finished = true;
    _httpCurrent = null;
    // After the handlers of the answer, so that a request that one of them sends (e.g. the refresh after /cancel in
    // NvHTTP.quitApp()) goes before the box art downloads that wait
    Promise.resolve().then(runNextHttpRequest);
  };
  _httpCurrent = entry;
  try {
    entry.start(finish);
  } catch (error) {
    // E.g. a module without the function: the request fails, and the ones behind it still run
    console.error('%c[messages.js, runNextHttpRequest]', 'color: gray;', 'Error: Failed to send an HTTP request:', error);
    if (entry.drop) {
      entry.drop(error);
    }
    finish();
  }
}

// Queue a request: a box art download at the end, any other request before the box art downloads that wait. The queue
// starts it after the code that sent it, so that a request sent right after a box art download still goes first.
function queueHttpRequest(entry) {
  var index = _httpQueue.length;
  if (!entry.boxArt) {
    while (index > 0 && _httpQueue[index - 1].boxArt) {
      index--;
    }
  }
  _httpQueue.splice(index, 0, entry);
  Promise.resolve().then(runNextHttpRequest);
}

// Let go of the launch or resume request of a start that no longer waits for it (startGame() and cancelStreamLaunch()
// in index.js: RED, RETURN on the launch screen, the background, or the limit of STREAM_START_REQUEST_TIMEOUT_MS of
// utils.js). One that still waits in the queue is dropped, so that the host never gets it (STREAM_START_REQUEST_DROPPED).
// The one that runs is canceled in the module after graceMs (STREAM_START_REQUEST_CANCELLED), unless it was answered
// by then: a host that answers within the grace still tells whether it took the start, which the start remembers
// (rememberCancelledStartAnswer() in index.js), while a host that holds the request (e.g. for a command of the app that
// waits on the PC) no longer holds the one HTTP thread of the module, and with it the refresh of the server info that
// returns to the app list and every other request of every host. Returns how many requests it let go of.
function cancelStreamStartRequests(graceMs) {
  var dropped = _httpQueue.filter(function(entry) {
    return entry.streamStart;
  });
  _httpQueue = _httpQueue.filter(function(entry) {
    return !entry.streamStart;
  });
  dropped.forEach(function(entry) {
    entry.drop(STREAM_START_REQUEST_DROPPED);
  });
  var running = _httpCurrent && _httpCurrent.streamStart ? _httpCurrent : null;
  if (running) {
    var cancelRunning = function() {
      // Not once it was answered, or canceled by an earlier call
      if (_httpCurrent === running) {
        running.cancel(STREAM_START_REQUEST_CANCELLED);
      }
    };
    if (graceMs > 0) {
      setTimeout(cancelRunning, graceMs);
    } else {
      cancelRunning();
    }
  }
  return dropped.length + (running ? 1 : 0);
}

// Drop the box art downloads that wait and cancel the one that runs, so that they reject with `reason`: when a stream
// starts (cancelBoxArtDownloads() in utils.js), they would only hold up the requests that start it
function dropBoxArtRequests(reason) {
  var dropped = _httpQueue.filter(function(entry) {
    return entry.boxArt;
  });
  _httpQueue = _httpQueue.filter(function(entry) {
    return !entry.boxArt;
  });
  dropped.forEach(function(entry) {
    entry.drop(reason);
  });
  if (_httpCurrent && _httpCurrent.boxArt) {
    _httpCurrent.cancel(reason);
  }
  return dropped.length;
}

/**
 * var sendMessage - Sends a message with arguments to the Wasm module
 *
 * @param  {String} method A named method
 * @param  {(String|Array)} params An array of options or a single string
 * @return {void}        The Wasm module calls back through the handleMessage method
 */
var sendMessage = function(method, params) {
  if (SyncFunctions[method]) {
    // A cancel in C++ reaches only the requests handed over to the module so far (libgamestream/http.c), so a canceled
    // pairing request that is still waiting in the JS queue must not start afterwards
    if (method === 'cancelRequest' && _queuedPairing) {
      _queuedPairing.canceled = true;
    }
    return new Promise(function(resolve, reject) {
      const ret = SyncFunctions[method](...params);
      if (ret.type === "resolve") {
        resolve(ret.ret);
      } else {
        reject(ret.ret);
      }
    });
  } else if (method === 'openUrl') {
    // We MUST enforce the timeout in JavaScript because Emscripten's libcurl wrapper
    // completely ignores native timeouts (e.g., CURLOPT_CONNECTTIMEOUT) and relies on
    // the browser's native XHR timeout, which can take up to 1 minute.
    var timeout_ms = params[3] || 0;

    return new Promise(function(resolve, reject) {
      var url = params[0];
      var isFinished = false;
      var timeoutId = null;
      var finishRequest = null;
      // Settle the request once, and unlock the JS queue if it runs
      var settle = function(settleWith, value) {
        if (isFinished) {
          return;
        }
        isFinished = true;
        if (timeoutId) clearTimeout(timeoutId);
        settleWith(value);
        if (finishRequest) {
          finishRequest();
        }
      };

      var isBoxArt = isBoxArtRequest(params);
      queueHttpRequest({
        boxArt: isBoxArt,
        streamStart: isStreamStartRequest(params),
        start: function(finish) {
          finishRequest = finish;
          if (timeout_ms > 0) {
            timeoutId = setTimeout(function() {
              if (!isFinished) {
                console.warn('%c[messages.js, sendMessage]', 'color: gray;', 'Warning: HTTPS request timed out, canceling C++ HTTP request for URL:', url);
                SyncFunctions['cancelRequest']();
                settle(reject, -1); // GS_FAILED
              }
            }, timeout_ms);
          }

          const id = callbacks_ids++;
          callbacks[id] = {
            'resolve': function(msg) {
              settle(resolve, msg);
            },
            'reject': function(err) {
              settle(reject, err);
            }
          };

          AsyncFunctions['openUrl'](id, ...params);
        },
        drop: function(reason) {
          settle(reject, reason);
        },
        cancel: function(reason) {
          console.log('%c[messages.js, sendMessage]', 'color: gray;', isBoxArt ? 'Canceling the box art download that runs.' :
            'Canceling the launch or resume request that runs, which the start no longer waits for.');
          SyncFunctions['cancelRequest']();
          settle(reject, reason);
        }
      });
    });
  } else if (method === 'pair') {
    // Pairing runs on the same C++ HTTP thread as openUrl and waits until the PIN is entered on the host,
    // so it must wait in the same JS queue. Otherwise an openUrl request queued behind it would time out
    // and its cancelRequest would abort the pairing request instead.
    var pairing = { canceled: false };
    _queuedPairing = pairing;

    return new Promise(function(resolve, reject) {
      queueHttpRequest({
        boxArt: false,
        start: function(finish) {
          if (_queuedPairing === pairing) {
            _queuedPairing = null;
          }
          // Don't start a pairing request that was canceled while it was waiting in the queue
          if (pairing.canceled) {
            reject(-1); // GS_FAILED
            finish();
            return;
          }

          const id = callbacks_ids++;
          callbacks[id] = {
            'resolve': function(msg) {
              resolve(msg);
              finish(); // Unlock the JS queue
            },
            'reject': function(err) {
              reject(err);
              finish(); // Unlock the JS queue
            }
          };

          AsyncFunctions['pair'](id, ...params);
        }
      });
    });
  } else {
    return new Promise(function(resolve, reject) {
      const id = callbacks_ids++;
      callbacks[id] = {
        'resolve': resolve,
        'reject': reject
      };

      AsyncFunctions[method](id, ...params);
    });
  }
}

// Run one step of a handler that the native code reaches (handleMessage(), handlePromiseMessage()), and log what it
// throws instead of passing it on, so that a failing step doesn't keep the steps after it from running: e.g. an error
// in closeStreamMenu() at the end of a stream left the app in the stream view. Returns what the step returned, or
// undefined after an error. The native calls themselves catch as well (PostToJs() in wasm/main.cpp); the idea comes
// from the fork of mmadej20 (moonlight-tizen-modern, gamepad_sampling.hpp of 0b2d840).
function runGuarded(name, step) {
  try {
    return step();
  } catch (e) {
    console.error('%c[messages.js, ' + name + ']', 'color: gray;', 'Error: ' + name + ' failed:', e);
    return undefined;
  }
}

// Settle the promise of a request that the native code answered (PostPromiseMessage() in wasm/main.cpp). The callback
// is taken off the list first, so that one that throws doesn't stay there, and an answer that no request waits for
// any more is only logged.
var handlePromiseMessage = function(callbackId, type, msg) {
  var callback = callbacks[callbackId];
  delete callbacks[callbackId];
  if (!callback || typeof callback[type] !== 'function') {
    console.warn('%c[messages.js, handlePromiseMessage]', 'color: gray;', 'Warning: No request waits for the answer ' + type + ' of request ' + callbackId + '.');
    return;
  }
  runGuarded('handlePromiseMessage', function() {
    callback[type](msg);
  });
}

// Remove the stream from the screen at its end (leaveStreamView(), leaveStreamViewToHosts()): its heartbeat, the rumble,
// the screensaver, the audio scheduler, the overlays and the video. Each of these steps on its own, so that the video is
// removed and the next view shows also when one of them fails.
function removeStreamView() {
  // The stream ended in a way the app saw, which its heartbeat notes (diagnostics.js)
  if (typeof StreamHeartbeat !== 'undefined') {
    runGuarded('StreamHeartbeat.stop', function() { StreamHeartbeat.stop('the stream ended'); });
  }
  // Stop the rumble that the host left on, which would otherwise keep being played
  runGuarded('Rumble.stopAll', function() { Rumble.stopAll(); });
  // Let the screensaver of the TV work again, since the menus are static
  runGuarded('setTvScreenSaver', function() { setTvScreenSaver(true); });
  // Release the audio scheduler of the Web Audio backend, which is a no-op for the EMSS backend
  runGuarded('stopAudioScheduler', function() { stopAudioScheduler(); });
  // Remove the on-screen overlays
  $('#connection-warnings, #performance-stats').css('display', 'none');
  // Remove the video stream now
  $('#listener').removeClass('fullscreen');
  $('#loadingSpinner').css('display', 'none');
  $('#loadingSpinnerMessage').text('');
  $('body').css('backgroundColor', '');
  $('#wasm_module').css('display', 'none');
}

// Leave the stream view for the PC list after 'Shut down or restart the PC' sent its command (end, the ending 'off' of
// endPcPowerCommand() in menus.js), whoever ended the stream: the app list of a PC that goes off in a moment would only
// wait for it. The polling of the PC list shows the PC offline once it is down, and online again after a restart. The
// app on the PC is quit once, here and nowhere else (also after 'Quit app on the PC'), and its messages say when the PC
// goes off and how to cancel it (quitAppForPcPower() in menus.js). With a dialog over the stream, the app list shows as
// usual. The view and the quit each on its own (runGuarded()): the quit lets the host run the undo commands of the app
// before the PC goes off, so an error in the view must not keep it from going out.
function leaveStreamViewToHosts(host, end) {
  if (window.isDialogOpen) {
    runGuarded('leaveStreamView', function() { leaveStreamView(host, false); });
  } else {
    runGuarded('showHosts', function() {
      removeStreamView();
      showHosts();
    });
  }
  if (typeof quitAppForPcPower === 'function') {
    runGuarded('quitAppForPcPower', function() { quitAppForPcPower(end, host); });
  }
}

/**
 * leaveStreamView - Leaves the stream view and returns to the app list, after a stream ended or its start was cancelled
 *
 * @param  {Object} host The host of the stream
 * @param  {boolean} quitApp Whether to quit the app on the host first ('Quit app on the PC' of the
 *     Stream Menu)
 * @return {void}
 */
function leaveStreamView(host, quitApp) {
  removeStreamView();
  if (!host) {
    return;
  }
  // Show that the app list is on its way, since the refresh can wait behind a launch request that is still in flight
  if (typeof setUiView === 'function') {
    setUiView('loading');
  }
  $('#wasmSpinner').css('display', 'inline-block');
  $('#wasmSpinnerLogo').hide();
  $('#wasmSpinnerMessage').text(t('Loading Apps...'));
  if (quitApp) {
    // Quit the app on the host, which then shows the app list without it, or with it and the reason it still runs
    stopGame(host, function() {
      // Scroll to the current game row
      Navigation.switch();
      // Switch to Apps view
      if (!window.isDialogOpen) {
        Navigation.change(Views.Apps);
      }
    });
    return;
  }
  // Show the app list, also once the refresh failed; a list that fails shows why itself (showApps() in index.js)
  var backToApps = function() {
    showApps(host).then(() => {
      // Scroll to the current game row
      Navigation.switch();
      // Switch to Apps view
      if (!window.isDialogOpen) {
        Navigation.change(Views.Apps);
      }
    }, function(failedAppList) {
      console.warn('%c[messages.js, leaveStreamView]', 'color: gray;', 'Warning: The app list failed to show: ' + failedAppList);
    });
  };
  // Refresh the server info to update the current game and app list
  host.refreshServerInfo().then(backToApps, function(failedRefreshInfo) {
    console.error('%c[messages.js, leaveStreamView]', 'color: gray;', 'Error: Failed to refresh server info! Returned error was: ' + failedRefreshInfo + '!');
    // The PC no longer accepts this TV (HOST_REFUSED_TV_ERROR of utils.js), e.g. after "Unpair All" during the stream:
    // its app list can't be read, so the PC list shows, as leaveStreamViewToHosts() goes there, where the PC shows
    // Unpaired after its next check and OK pairs it again. Before 2.3.3 an empty app list showed. With a dialog over the
    // stream, the app list shows as below.
    if (typeof HOST_REFUSED_TV_ERROR !== 'undefined' && failedRefreshInfo === HOST_REFUSED_TV_ERROR) {
      if (typeof snackbarHostRefusedTv === 'function') {
        snackbarHostRefusedTv(host);
      }
      if (!window.isDialogOpen) {
        showHosts();
        return;
      }
    }
    // Return to the app list anyway
    backToApps();
  });
}

// Video format that the TV rejected when the current stream added its video track (the 'VideoTrackRejected: ' message
// of wasm/video_track_rejection.hpp), for the message of the stream termination with error -200 that follows it, or
// null. The start of a stream clears it (startGame() in index.js).
var rejectedVideoTrack = null;
// The codec that the host provided for the current stream instead of the selected one, 'HEVC' or 'H264' (the
// 'CodecFallbackMsg: ' message of ReportVideoFormatFallback() in wasm/wasmplayer.cpp, which comes before the video track
// is added), or '' for a stream in the selected codec. The message of a rejected video track must not tell to choose a
// codec that the host couldn't provide. The start of a stream clears it (startGame() in index.js).
var streamCodecFallback = '';
// The ports of the host PC that the cause of the next stream termination points to (the 'TerminationPortsMsg: ' of
// ClConnectionTerminated() in wasm/connectionlistener.cpp), e.g. 'UDP 47998, UDP 48000' when no video arrived. The
// start of a stream clears it (startGame() in index.js).
var terminationBlockedPorts = '';

// Read the video format of a 'VideoTrackRejected: ' message, e.g. 'AV1 Main10,3840,2160,60', into
// { codec, width, height, fps }, or return null for a text in another format
function parseVideoTrackRejection(text) {
  const match = /^([^,]+),(\d+),(\d+),(\d+)$/.exec(String(text).trim());
  if (!match) {
    return null;
  }
  return { codec: match[1], width: parseInt(match[2], 10), height: parseInt(match[3], 10), fps: parseInt(match[4], 10) };
}

// Tell the user which video format the TV rejected when the stream added its video track, and what to change: HEVC
// instead of AV1, or instead of H.264, which Samsung TVs decode up to 1080p at 60 FPS (High Level 4.2) and above that
// only where they decode level 5.1, which wasmplayer.cpp offers first, so with H.264 also a resolution up to 1080p, or a
// lower frame rate for a stream that is already within 1080p, and otherwise a lower resolution or frame rate, and HDR
// off for a 10-bit stream. An H.264 stream that the host sent because it couldn't encode the selected codec
// (codecFallback 'H264': HEVC was selected, or AV1 with HEVC as its fallback) is not told to choose HEVC, which the
// host didn't provide: only the resolution or the frame rate is left to change on the TV.
function showVideoTrackRejection(rejection, codecFallback) {
  const codec = rejection.codec;
  console.warn('%c[messages.js, showVideoTrackRejection]', 'color: gray;', 'Warning: The TV rejected the video track: ' + codec + ' at ' + rejection.width + 'x' + rejection.height + '@' + rejection.fps +
    (codecFallback ? ' (the host provided ' + codecFallback + ' instead of the selected codec)' : ''));
  if (codec.indexOf('AV1') === 0) {
    snackbarLogLong('The TV rejected %1$s at %2$sx%3$s@%4$s FPS. Choose HEVC as the video codec.', codec, rejection.width, rejection.height, rejection.fps);
  } else if (codec === 'H.264' && codecFallback === 'H264' && (rejection.width > 1920 || rejection.height > 1080)) {
    snackbarLogLong('The PC can\'t encode the selected codec, so it sent %1$s, which the TV rejected at %2$sx%3$s@%4$s FPS. Choose a resolution up to 1080p.', codec, rejection.width, rejection.height, rejection.fps);
  } else if (codec === 'H.264' && codecFallback === 'H264') {
    snackbarLogLong('The PC can\'t encode the selected codec, so it sent %1$s, which the TV rejected at %2$sx%3$s@%4$s FPS. Lower the frame rate.', codec, rejection.width, rejection.height, rejection.fps);
  } else if (codec === 'H.264' && (rejection.width > 1920 || rejection.height > 1080)) {
    snackbarLogLong('The TV rejected %1$s at %2$sx%3$s@%4$s FPS. Choose HEVC as the video codec, or a resolution up to 1080p.', codec, rejection.width, rejection.height, rejection.fps);
  } else if (codec === 'H.264') {
    snackbarLogLong('The TV rejected %1$s at %2$sx%3$s@%4$s FPS. Choose HEVC as the video codec, or lower the frame rate.', codec, rejection.width, rejection.height, rejection.fps);
  } else if (codec.indexOf('Main10') >= 0) {
    snackbarLogLong('The TV rejected %1$s at %2$sx%3$s@%4$s FPS. Turn off HDR, or lower the resolution or frame rate.', codec, rejection.width, rejection.height, rejection.fps);
  } else {
    snackbarLogLong('The TV rejected %1$s at %2$sx%3$s@%4$s FPS. Lower the resolution or frame rate.', codec, rejection.width, rejection.height, rejection.fps);
  }
}

/**
 * handleMessage - Handles messages from the Wasm module
 *
 * @param  {Object} msg An object given by the Wasm module
 * @return {void}
 */
function handleMessage(msg) {
  // A handler that throws is logged, and the app goes on (see runGuarded())
  runGuarded('handleMessage', function() {
    dispatchMessage(msg);
  });
}

// Tell the user why a stream ended, unless it ended normally. codecFallback is the codec that the host provided
// instead of the selected one, if any (streamCodecFallback).
function showStreamTerminationMessage(errorCode, videoTrackRejection, blockedPorts, codecFallback) {
  switch (errorCode) {
    case 0: // ML_ERROR_GRACEFUL_TERMINATION
      break;
    case -100: // ML_ERROR_NO_VIDEO_TRAFFIC
      showNoVideoMessage(blockedPorts);
      break;
    case -101: // ML_ERROR_NO_VIDEO_FRAME
      snackbarLogLong('Your network connection isn\'t performing well. Reduce your video bitrate setting or try a faster connection.');
      break;
    case -102: // ML_ERROR_UNEXPECTED_EARLY_TERMINATION
      snackbarLogLong('Something went wrong on your host PC when starting the stream. Restart your host PC and try again.');
      break;
    case -103: // ML_ERROR_PROTECTED_CONTENT
      snackbarLogLong('An issue occurred on your host PC while starting the stream. Make sure you don\'t have any DRM-protected content open on your host PC.');
      break;
    case -104: // ML_ERROR_FRAME_CONVERSION
      snackbarLogLong('The host PC reported a fatal video encoding error. Try disabling HDR mode, changing the streaming resolution, or changing your host PC\'s display resolution.');
      break;
    case -200: // ERROR_VIDEO_SETUP_FAILED
      if (videoTrackRejection) {
        // Name the video format that the TV rejected and what to change
        showVideoTrackRejection(videoTrackRejection, codecFallback);
      } else {
        snackbarLogLong('The TV was unable to start the streaming with the selected video settings. Try reducing the resolution or frame rate and consider changing the codec.');
      }
      break;
    case -201: // ERROR_VIDEO_PLAYER_FAILED
      snackbarLogLong('The video player of the TV stopped with an error during the stream. Start the stream again; if it keeps happening, try a lower bitrate, resolution or frame rate.');
      break;
    case -300: // ML_ERROR_RTSP_DECRYPT_FAILED of the local patch of moonlight-common-c (Limelight.h)
      showHeldStartMessage();
      break;
    default:
      // Name the error code, which a report of the problem needs
      snackbarLogLong('The connection to the PC was lost (error %1$s).', errorCode);
      break;
  }
}

// Tell the user that no video arrived from the host (ML_ERROR_NO_VIDEO_TRAFFIC), with the ports of the host PC that
// the connection named for it, if any
function showNoVideoMessage(blockedPorts) {
  if (blockedPorts) {
    snackbarLogLong('No video received from the PC. Check that the firewall of the host PC and your router don\'t block these ports: %1$s', keepPortsTogether(blockedPorts));
  } else {
    snackbarLogLong('No video received from the PC. Check the host PC\'s firewall and port forwarding rules.');
  }
}

// Tell the user that the PC still held an earlier start, which made it drop this one (ML_ERROR_RTSP_DECRYPT_FAILED,
// error -300): instead of the ports of the RTSP handshake, which aren't blocked when the PC answers it
function showHeldStartMessage() {
  snackbarLogLong('The PC is still holding an earlier start, e.g. from another device. Wait a few seconds and start again.');
}

// Tell the user once per session that the sound of a surround stream keeps the TV busy, with the two ways to make it
// lighter. The module sends 'AudioOverloadMsg: <channels>,<ms per second>' once per stream start, when decoding the
// sound and handing it to the player took more than its limit per second of audio over 10 seconds (CheckAudioLoad() in
// wasm/auddec.cpp, whose log line has the figures), whatever the level of the performance statistics. A reconnect of the
// Stream Menu stays in the session, so the message doesn't come again after it. A stereo stream gets none, since it has
// no lighter sound to change to, and a message that arrives after the end of the stream is ignored. A stream that
// already runs in the quality Efficient (streamSurroundQuality in index.js) is told the one way that is left, stereo.
function showAudioOverloadMessage(channels) {
  if (isInGame !== true || !wasmSessionStarted || audioOverloadWarning || !(channels > 2)) {
    return;
  }
  audioOverloadWarning = true;
  if (streamSurroundQuality === 'Efficient') {
    snackbarLogLong('The sound is keeping the TV busy. If it stutters, set Audio configuration to Stereo.');
  } else {
    snackbarLogLong('The sound is keeping the TV busy. If it stutters, set Surround audio quality to Efficient, or Audio configuration to Stereo.');
  }
}

// The messages that the module sends again and again during a stream: the statistics every one or two seconds, and the
// rumble of a game with each change of its strength, up to 60 times per second. They get no console line of their own,
// since writing it costs more than handling the message: the console hook of the diagnostic log makes a text of each
// line (diagnostics.js), and a debugger that is attached receives it. The log never kept these lines.
const FREQUENT_MESSAGE = /^(?:StatMsg|StatCompactMsg|controllerRumble): /;
// For a debugging session: set to true in the console of the debugger, every message of the module gets its console
// line again, and so does every change of a rumble
var logFrequentMessages = false;
// The rumble of the stream in the log, by gamepad index (rumbleLogOf()): whether the host has it on, whether the first
// start and the first stop of the stream were logged, and what came after them. A game can start and stop a rumble
// several times per second (4 to 8 times while riding a horse), which gave the log two lines each and pushed every
// other line out of it. So the first start and the first stop of a gamepad get their lines, and the starts and stops
// after them are counted with the strongest magnitudes and summed up in one line per gamepad at most once a minute
// while they go on (RUMBLE_SUMMARY_MS after the first one that was counted), and in a last line when the stream ends
// (flushRumbleSummaries()). The rumble itself is played as before (Rumble.play() in gamepad.js). The end of a stream
// resets them, and whether the rumble that arrived after the end of the stream was logged.
const RUMBLE_SUMMARY_MS = 60000;
var rumbleLog = {};
var lateRumbleLogged = false;

// The log state of the rumble of a gamepad in this stream; weakNow and strongNow are the magnitudes it has now
function rumbleLogOf(gamepadIdx) {
  if (!Object.prototype.hasOwnProperty.call(rumbleLog, gamepadIdx)) {
    rumbleLog[gamepadIdx] = {
      on: false, firstStartLogged: false, firstStopLogged: false, weakNow: 0, strongNow: 0,
      starts: 0, stops: 0, weakMagnitude: 0, strongMagnitude: 0, sinceMs: 0, timer: null,
    };
  }
  return rumbleLog[gamepadIdx];
}

// Count a start, a change of strength or a stop of the rumble of a gamepad after its first start and first stop. Each
// of them raises the strongest magnitudes, but only a start or a stop opens a summary, which logRumbleSummary() writes
// after RUMBLE_SUMMARY_MS: a change comes from a counted rumble that was on when the last line was written, and it
// counts in the summary that its stop opens
function countRumble(gamepadIdx, state, kind, weakMagnitude, strongMagnitude) {
  state.weakMagnitude = Math.max(state.weakMagnitude, weakMagnitude);
  state.strongMagnitude = Math.max(state.strongMagnitude, strongMagnitude);
  if (kind === 'change') {
    return;
  }
  if (state.starts === 0 && state.stops === 0) {
    state.sinceMs = Date.now();
    state.timer = setTimeout(function() {
      logRumbleSummary(gamepadIdx);
    }, RUMBLE_SUMMARY_MS);
  }
  if (kind === 'start') {
    state.starts++;
  } else {
    state.stops++;
  }
}

// Write the summary of the rumble of a gamepad that countRumble() counted, if anything, and start the next one with the
// next start or stop. A rumble that is still on goes on with its strength into the next summary.
function logRumbleSummary(gamepadIdx) {
  const state = rumbleLog[gamepadIdx];
  if (!state) {
    return;
  }
  if (state.timer !== null) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  if (state.starts === 0 && state.stops === 0) {
    return;
  }
  const seconds = Math.max(1, Math.round((Date.now() - state.sinceMs) / 1000));
  console.log('%c[messages.js, handleMessage]', 'color: gray;', 'Rumble on gamepad ' + gamepadIdx + ': ' +
    state.starts + ' more ' + (state.starts === 1 ? 'start' : 'starts') + ' and ' + state.stops + ' ' + (state.stops === 1 ? 'stop' : 'stops') +
    ' in the last ' + seconds + ' s, strongest weak magnitude ' + state.weakMagnitude + ' and strong magnitude ' + state.strongMagnitude + '.');
  state.starts = 0;
  state.stops = 0;
  state.weakMagnitude = state.on ? state.weakNow : 0;
  state.strongMagnitude = state.on ? state.strongNow : 0;
}

// Write the summaries that are still open, when the stream ends
function flushRumbleSummaries() {
  Object.keys(rumbleLog).forEach(function(gamepadIdx) {
    logRumbleSummary(gamepadIdx);
  });
}

// Log the rumble that the host sent for a gamepad: the first strength above 0 of the stream and the 0 that ends it,
// then a summary of the further starts and stops (see rumbleLog). The changes of the strength are left out (see
// FREQUENT_MESSAGE), unless logFrequentMessages asks for them, which logs every message of the rumble instead.
function logRumble(gamepadIdx, weakMagnitude, strongMagnitude) {
  const state = rumbleLogOf(gamepadIdx);
  const isOn = weakMagnitude > 0 || strongMagnitude > 0;
  const wasOn = state.on;
  state.on = isOn;
  state.weakNow = weakMagnitude;
  state.strongNow = strongMagnitude;
  if (logFrequentMessages) {
    if (isOn) {
      console.log('%c[messages.js, handleMessage]', 'color: gray;', 'Playing rumble on gamepad ' + gamepadIdx + ' with weak magnitude ' + weakMagnitude + ' and strong magnitude ' + strongMagnitude + '...');
    } else {
      console.log('%c[messages.js, handleMessage]', 'color: gray;', 'The host stopped the rumble on gamepad ' + gamepadIdx + '.');
    }
  } else if (isOn && !wasOn) {
    if (!state.firstStartLogged) {
      state.firstStartLogged = true;
      console.log('%c[messages.js, handleMessage]', 'color: gray;', 'Playing rumble on gamepad ' + gamepadIdx + ' with weak magnitude ' + weakMagnitude + ' and strong magnitude ' + strongMagnitude +
        ' (the changes of its strength are not logged until it stops)...');
    } else {
      countRumble(gamepadIdx, state, 'start', weakMagnitude, strongMagnitude);
    }
  } else if (isOn) {
    if (state.firstStopLogged) {
      countRumble(gamepadIdx, state, 'change', weakMagnitude, strongMagnitude);
    }
  } else if (wasOn) {
    if (!state.firstStopLogged) {
      state.firstStopLogged = true;
      console.log('%c[messages.js, handleMessage]', 'color: gray;', 'The host stopped the rumble on gamepad ' + gamepadIdx + '.');
    } else {
      countRumble(gamepadIdx, state, 'stop', 0, 0);
    }
  }
}

function dispatchMessage(msg) {
  if (logFrequentMessages || !FREQUENT_MESSAGE.test(msg)) {
    console.log('%c[messages.js, handleMessage]', 'color: gray;', 'Message data: ', msg);
  }
  // If it's a recognized event, notify the appropriate function
  if (msg.indexOf('streamTerminated: ') === 0) {
    // The stream is over: ignore further RED presses and late replies of its launch right away, not only once the
    // app list has loaded. This runs synchronously inside Module.stopStream(), before the next key press.
    isInGame = false;
    wasmSessionStarted = false;
    isStreamConnected = false;
    isStreamVideoTrackClosed = false;
    streamLaunchId++;
    var errorCode = parseInt(msg.replace('streamTerminated: ', ''));
    // A video format that the TV rejected belongs to this stream only
    var videoTrackRejection = rejectedVideoTrack;
    rejectedVideoTrack = null;
    // Like the codec that the host provided instead of the selected one
    var codecFallback = streamCodecFallback;
    streamCodecFallback = '';
    // The ports named for this termination belong to this stream only
    var blockedPorts = terminationBlockedPorts;
    terminationBlockedPorts = '';
    var quitApp = quitAppAfterStream;
    quitAppAfterStream = false;
    streamMouseEmulationActive = false;
    // The summaries of the rumble of this stream that are still open, and the log of the next one starts anew
    // (logRumble())
    runGuarded('flushRumbleSummaries', flushRumbleSummaries);
    rumbleLog = {};
    lateRumbleLogged = false;
    // A start that the host accepted and whose stream never connected may still be held by the host, which would drop
    // the next start meanwhile (rememberEndedStreamStart() in index.js)
    if (typeof rememberEndedStreamStart === 'function') {
      runGuarded('rememberEndedStreamStart', function() { rememberEndedStreamStart(errorCode); });
    }
    // Each step on its own (runGuarded()), so that an error in one of them can't leave the app in the stream view.
    // The Stream Menu belongs to the stream, and 'Quit app on the PC' to this end of it (menus.js)
    runGuarded('closeStreamMenu', function() { closeStreamMenu(false); });
    // 'Shut down or restart the PC' sent its command a moment ago, and the PC goes off once it waited: the TV ended the
    // stream for it, or RED, the background or the PC came first. The app goes to the PC list without an error, a retry
    // or a reconnect, and quits the app on the PC once, also after 'Quit app on the PC' (quitApp is left alone, so that
    // stopGame() sends no second /cancel). A session of the menu of a PC that launched its app and ended before the
    // command quits that app again (endPcPowerCommand() in menus.js, which tests may leave out).
    var pcPowerEnd = typeof endPcPowerCommand === 'function' ?
      runGuarded('endPcPowerCommand', function() { return endPcPowerCommand(errorCode); }) : null;
    if (pcPowerEnd && pcPowerEnd.ending === 'off') {
      pendingStreamRestart = null;
      runGuarded('leaveStreamViewToHosts', function() { leaveStreamViewToHosts(streamLaunchHost || api, pcPowerEnd); });
      return;
    }
    var quitAfterPcPower = !!(pcPowerEnd && pcPowerEnd.ending === 'quit');
    if (quitAfterPcPower && !pcPowerEnd.mayRetry) {
      quitApp = true;
    }
    // The bitrate or the surround quality entry of the Stream Menu ended the stream to resume it with new settings: the
    // launch screen shows until it reconnects (resumeStreamAfterSettingsChange() in index.js)
    if (!quitApp && typeof resumeStreamAfterSettingsChange === 'function' && runGuarded('resumeStreamAfterSettingsChange', function() {
      return resumeStreamAfterSettingsChange(errorCode);
    }) === true) {
      // As for the retry below: the rumble of this session is ignored from now on, so stop what the host left on
      runGuarded('Rumble.stopAll', function() { Rumble.stopAll(); });
      return;
    }
    // No video arrived from the host at the start of the stream (-100), e.g. since its display or encoder was still
    // warming up, or the host answered the RTSP handshake with the key of an earlier start that it still held (-300):
    // start it once more without a word (after the host released that start), and show the message below only if that
    // fails as well (retryStreamStart() in index.js, with its kinds STREAM_RESTART_NO_VIDEO and STREAM_RESTART_HELD_START)
    var retryKind = errorCode === -100 ? 'noVideo' : errorCode === -300 ? 'heldStart' : '';
    if (retryKind && !quitApp && typeof retryStreamStart === 'function' && runGuarded('retryStreamStart', function() {
      return retryStreamStart(retryKind, blockedPorts);
    }) === true) {
      // Stop the rumble that the host left on, as leaveStreamView() does at the end of a stream: the retry is a new
      // session with a new controller, for which the host sends no 0, and the rumble of this one is ignored from now on
      runGuarded('Rumble.stopAll', function() { Rumble.stopAll(); });
      return;
    }
    // The app that a session of the menu of a PC launched for its command, which didn't start once more
    if (quitAfterPcPower) {
      quitApp = true;
    }
    runGuarded('leaveStreamView', function() { leaveStreamView(streamLaunchHost || api, quitApp); });
    // Show a termination snackbar message if the termination was unexpected
    runGuarded('showStreamTerminationMessage', function() {
      showStreamTerminationMessage(errorCode, videoTrackRejection, blockedPorts, codecFallback);
    });
  } else if (msg === 'ControlStreamConnected') {
    // The control stream of the starting stream connected (ClStageComplete() in wasm/connectionlistener.cpp), which
    // releases the start on the host: a stream that ends from now on, before 'Connection Established' (RED while the
    // video stream starts, or a later stage that fails), leaves no start behind that the next one would have to wait
    // for (rememberEndedStreamStart() in index.js). Only for a stream that is still starting, as below.
    if (isInGame === true) {
      streamLaunchAnsweredAt = 0;
    }
  } else if (msg === 'Connection Established') {
    // A connection that completes after the user already stopped the stream or cancelled its start must neither
    // show the video nor turn the screensaver off in the menus
    if (isInGame !== true) {
      return;
    }
    isStreamConnected = true;
    // The Wasm module reads the gamepads from now on: the launch screen read them for B (watchGamepadsOfLaunchScreen())
    runGuarded('stopGamepadsOfLaunchScreen', function() { stopGamepadsOfLaunchScreen(); });
    // The control stream connected before, which released the start on the host ('ControlStreamConnected' above)
    streamLaunchAnsweredAt = 0;
    // Keep the screensaver of the TV off during a session played only with a gamepad
    setTvScreenSaver(false);
    // Prepare the screen for video stream
    $('#loadingSpinner').css('display', 'none');
    $('body').css('backgroundColor', 'transparent');
    $('#wasm_module').css('display', '');
    $('#wasm_module').focus();
    // A session of the menu of a PC types its power command once the picture of the PC shows (menus.js)
    if (typeof streamPcPower !== 'undefined' && streamPcPower) {
      var powerRequest = streamPcPower;
      runGuarded('armPcPowerCommand', function() { armPcPowerCommand(powerRequest); });
    }
  } else if (msg.indexOf('ProgressMsg: ') === 0) {
    // Show progress message under loading spinner
    $('#loadingSpinnerMessage').text(translateBackendMessage(msg.replace('ProgressMsg: ', '')));
  } else if (msg.indexOf('CodecFallbackMsg: ') === 0) {
    // Tell the user that the host could only provide a fallback for the selected codec or HDR mode, and keep the
    // codec for the message of a video track that the TV then rejects (showVideoTrackRejection())
    switch (msg.replace('CodecFallbackMsg: ', '')) {
      case 'HEVC':
        streamCodecFallback = 'HEVC';
        snackbarLogLong('The host PC can\'t encode the selected codec, so the stream uses HEVC instead.');
        break;
      case 'H264':
        streamCodecFallback = 'H264';
        snackbarLogLong('The host PC can\'t encode the selected codec, so the stream uses H.264 instead, which Samsung TVs generally decode only up to 1080p.');
        break;
      case 'SDR':
        snackbarLogLong('The host PC can\'t encode 10-bit video with this codec, so the stream runs without HDR.');
        break;
      default:
        break;
    }
  } else if (msg.indexOf('DialogMsg: ') === 0) {
    // Show dialog message using the warning dialog, which shows HTML: the line breaks of the message (e.g. the blank
    // line before the ports of a failed connection stage) become <br>, which the dialog would show as spaces otherwise
    warningDialog(t('Connection Error'), formatDialogText(translateBackendMessage(msg.replace('DialogMsg: ', ''))));
  } else if (msg.indexOf('TerminationPortsMsg: ') === 0) {
    // The connection is about to end for a cause that points to these ports of the host PC, which the termination
    // message that follows names
    terminationBlockedPorts = msg.replace('TerminationPortsMsg: ', '');
  } else if (msg.indexOf('VideoTrackRejected: ') === 0) {
    // The TV rejected every profile of the video track. Keep its video format for the stream termination with error
    // -200 that follows, which then names it.
    rejectedVideoTrack = parseVideoTrackRejection(msg.replace('VideoTrackRejected: ', ''));
  } else if (msg.indexOf('VideoTrackClosed: ') === 0) {
    // The TV closed the video track of the running stream, e.g. because another app took over the video decoder
    onStreamVideoTrackStateChanged(true, parseInt(msg.replace('VideoTrackClosed: ', ''), 10));
  } else if (msg === 'VideoTrackOpened') {
    // The TV reopened the video track of the running stream
    onStreamVideoTrackStateChanged(false, -1);
  } else if (msg === 'displayVideo') {
    // Show the video stream now
    $('#listener').addClass('fullscreen');
  } else if (msg.indexOf('NoWarningMsg: ') === 0) {
    // Hide the connection warnings overlay: without a text it doesn't show (style.css)
    $('#connection-warnings').text('');
  } else if (msg.indexOf('WarningMsg: ') === 0) {
    // Show the connection warnings overlay, on the surface of the statistics (style.css)
    $('#connection-warnings').text(translateBackendMessage(msg.replace('WarningMsg: ', '')));
  } else if (msg.indexOf('StatLevelMsg: ') === 0) {
    // The stats key (YELLOW, the Stream Menu, the gamepad or keyboard combo) stepped the performance statistics to their
    // next level: keep it as the setting, and hide the overlay until the figures of the new level arrive
    savePerformanceStatsLevel(parseInt(msg.replace('StatLevelMsg: ', ''), 10));
    showPerformanceStats('', false);
    // The graph starts again with the next figures of the full statistics, so that it never joins seconds that lie
    // apart
    resetStatsGraph();
    if (isStreamMenuOpen) {
      updateStreamMenu();
    }
  } else if (msg.indexOf('StatCompactMsg: ') === 0) {
    // The figures of the compact line, about once per second. Ones still on their way from another level are ignored,
    // and so are the last ones of a stream that is over (isShowingStreamStats())
    if (!isShowingStreamStats()) {
      return;
    }
    var compactStats = parseCompactStats(msg.replace('StatCompactMsg: ', ''));
    if (compactStats && getPerformanceStatsLevel() === PERFORMANCE_STATS_COMPACT) {
      showPerformanceStats(formatCompactStatsLine(compactStats), true);
    }
  } else if (msg.indexOf('StatMsg: ') === 0) {
    // The text of the full statistics, about every 2 seconds (STATS_GRAPH_SLOT_MS). Text still on its way from another
    // level is ignored, and so is the last one of a stream that is over (isShowingStreamStats()).
    if (!isShowingStreamStats() || getPerformanceStatsLevel() !== PERFORMANCE_STATS_FULL) {
      return;
    }
    // Show the performance statistics overlay: the line with the app version and the sound of the stream
    // (streamBuildInfo in index.js), the text of the module, followed by the network connection of the TV if it's known
    // and the audio statistics of the Web Audio backend, under the graph with the point of this message
    var fullStats = parseFullStatsMessage(msg.replace('StatMsg: ', ''));
    if (fullStats.point) {
      addStatsGraphPoint(fullStats.point, Date.now());
    }
    var buildInfoLine = typeof streamBuildInfo === 'string' ? streamBuildInfo : '';
    var audioStatsLines = typeof getAudioStatsLines === 'function' ? getAudioStatsLines() : '';
    var backgroundStatsLine = typeof getBackgroundStatsLine === 'function' ? getBackgroundStatsLine() : '';
    showPerformanceStats((buildInfoLine ? buildInfoLine + '\n' : '') + translateBackendMessage(fullStats.text) + (streamNetworkInfo ? '\n' + streamNetworkInfo : '') + (audioStatsLines ? '\n' + audioStatsLines : '') + (backgroundStatsLine ? '\n' + backgroundStatsLine : ''), false, statsGraphPoints);
    // Keep the Wi-Fi signal strength of the network connection current while the overlay is shown
    refreshStreamNetworkInfo();
  } else if (msg.indexOf('controllerRumble: ') === 0) {
    const eventData = msg.split(' ')[1].split(',');
    const gamepadIdx = parseInt(eventData[0]);
    const weakMagnitude = parseFloat(eventData[1]);
    const strongMagnitude = parseFloat(eventData[2]);
    // The WASM module keeps receiving the rumble of the host for a moment after the stream ended, until its connection
    // is torn down, and the host sends no 0 for a stream that is over. Such a late rumble would be replayed in the menus
    // without end, since the end of the stream already stopped every rumble, so only a running stream plays one.
    if (isInGame !== true || !wasmSessionStarted) {
      // Logged for the first one after the end of a stream, not for each (see FREQUENT_MESSAGE)
      if (!lateRumbleLogged || logFrequentMessages) {
        lateRumbleLogged = true;
        console.log('%c[messages.js, handleMessage]', 'color: gray;', 'Ignoring the rumble for gamepad ' + gamepadIdx + ' that arrived after the end of the stream.');
      }
      return;
    }
    // Play the rumble on the gamepad until the host sends 0 for both motors (see Rumble in gamepad.js)
    logRumble(gamepadIdx, weakMagnitude, strongMagnitude);
    Rumble.play(gamepadIdx, weakMagnitude, strongMagnitude);
  } else if (msg.indexOf('mouseEmulationOn') === 0) {
    // Show the new state of the mouse emulation in the Stream Menu while it's open, whose entry shows On and Off, or
    // else as a notice (e.g. after holding Start)
    streamMouseEmulationActive = true;
    if (isStreamMenuOpen) {
      console.log('%c[messages.js, handleMessage]', 'color: gray;', 'Mouse emulation is activated (shown in the Stream Menu).');
      updateStreamMenu();
    } else {
      snackbarLogLong('Mouse emulation is activated');
    }
  } else if (msg.indexOf('mouseEmulationOff') === 0) {
    // Likewise for the mouse emulation that was switched off
    streamMouseEmulationActive = false;
    if (isStreamMenuOpen) {
      console.log('%c[messages.js, handleMessage]', 'color: gray;', 'Mouse emulation is deactivated (shown in the Stream Menu).');
      updateStreamMenu();
    } else {
      snackbarLogLong('Mouse emulation is deactivated');
    }
  } else if (msg.indexOf('AudioOverloadMsg: ') === 0) {
    // The sound of the stream keeps the audio thread of the module too busy (wasm/audio_load.hpp)
    showAudioOverloadMessage(parseInt(msg.replace('AudioOverloadMsg: ', ''), 10));
  } else if (msg.indexOf('SessionReportMsg: ') === 0) {
    // The totals of the stream that ended, for the report of the last session in System information (index.js)
    keepSessionReport(msg.replace('SessionReportMsg: ', ''));
  } else if (msg === 'streamMenuRequested') {
    // A gamepad held Select + Start for the Stream Menu (wasm/gamepad.cpp)
    openStreamMenu();
  }
}
