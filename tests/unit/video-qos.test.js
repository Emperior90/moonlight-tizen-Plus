'use strict';

// Pins how the setting 'Prioritize picture on Wi-Fi' (since 2.3.7) reaches the SDP of the stream, which the native
// tests can't check since they don't build the Embind registration or StartStream() of wasm/main.cpp:
// - the start request keeps its 34 arguments (tests/unit/embind-arity.test.js), so the setting goes to the module
//   through setNextStreamOptions() of wasm/main.cpp, which both start requests of startGame() (index.js) call through
//   sendNextStreamOptions() right before the start request, with nothing in between that could start another stream;
//   StartStream() takes the options at its start and sets them back to their defaults, so that a start without the call
//   keeps the QoS of the picture;
// - StartStream() logs it and sets disableVideoQos of the stream configuration to its opposite after
//   LiInitializeStreamConfiguration(), which would clear it again;
// - disableVideoQos is a local patch of Moonlight Plus to STREAM_CONFIGURATION (moonlight-common-c/src/Limelight.h),
//   and SdpGenerator.c reads it only on the local network, for the video (tests/native/sdp_audio_qos_test.c runs the
//   SDP with both switches);
// - the patch is in the list of the local changes of moonlight-common-c (.github/dependency-baselines.json and
//   .github/CONTRIBUTING.md).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { REPO_ROOT } = require('../lib/dev-modules');

const read = (file) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');

// The body of a function, from its signature to the closing brace at the start of a line
function functionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, 'function not found: ' + signature);
  const end = source.indexOf('\n}\n', start);
  assert.ok(end > start, 'end of the function not found: ' + signature);
  return source.slice(start, end + 2);
}

test('both start requests hand the setting to the module right before them, through a call that a failure does not stop', () => {
  const index = read('wasm/platform/index.js');
  const start = functionBody(index, 'function startGame(');
  assert.match(start, /const videoQos = \$\('#videoQosSwitch'\)\.parent\(\)\.hasClass\('is-checked'\) \? 1 : 0;/);
  assert.match(start, /'\\n Prioritize picture on Wi-Fi \(video QoS on the local network\): ' \+ videoQos \+/);
  // Before each start request, with only the resets of the stream before between them
  const calls = start.match(/sendNextStreamOptions\(videoQos, alignThreadClocks\);\s+(\/\/[^\n]*\n\s+)*streamCodecFallback = '';\s*terminationBlockedPorts = '';\s*rejectedVideoTrack = null;\s*sendMessage\('startRequest', \[/g) || [];
  assert.equal(calls.length, 2);
  // The definition and the two calls, nothing else
  assert.equal((index.replace(/\/\/.*$/gm, '').match(/sendNextStreamOptions\(/g) || []).length, 3);
  // The start requests themselves keep their 34 values, without the new settings
  [...index.matchAll(/sendMessage\('startRequest', \[([\s\S]*?)\]\)\.catch\(/g)].forEach((match) => {
    assert.equal(match[1].split(',').filter((argument) => argument.trim() !== '').length, 34);
    assert.doesNotMatch(match[1], /videoQos|alignThreadClocks/);
  });
  const send = functionBody(index, 'function sendNextStreamOptions(');
  assert.match(send, /try \{\s+Module\.setNextStreamOptions\(videoQos, alignThreadClocks\);\s+\} catch \(error\) \{\s+console\.error\(/);
});

test('the module takes the options once per start and sets them back to the defaults', () => {
  const main = read('wasm/main.cpp');
  const header = read('wasm/moonlight_wasm.hpp');
  assert.match(main, /emscripten::function\("setNextStreamOptions", &setNextStreamOptions\);/);
  assert.match(header, /\nvoid setNextStreamOptions\(bool videoQos, bool alignThreadClocks\);\n/);
  assert.match(header, /bool m_NextVideoQos = true;\s+bool m_NextAlignThreadClocks = false;/);
  assert.match(functionBody(main, 'void MoonlightInstance::SetNextStreamOptions('), /m_NextVideoQos = videoQos;\s+m_NextAlignThreadClocks = alignThreadClocks;/);
  const start = functionBody(main, 'MessageResult MoonlightInstance::StartStream(');
  // Taken first, before the wait for the stream before and anything that can fail
  const taken = start.search(/const bool videoQos = m_NextVideoQos;\s+const bool alignThreadClocks = m_NextAlignThreadClocks;\s+m_NextVideoQos = true;\s+m_NextAlignThreadClocks = false;/);
  assert.ok(taken > 0 && taken < start.indexOf('m_StreamThreads.BeginStart()'), 'the options are taken at the start of StartStream()');
  assert.match(start, /PostToJs\("Setting the Prioritize picture on Wi-Fi to: " \+ std::to_string\(videoQos\)\);/);
  // Set after LiInitializeStreamConfiguration(), which clears the whole configuration, and only there
  const init = start.indexOf('LiInitializeStreamConfiguration(&m_StreamConfig);');
  const flag = start.indexOf('m_StreamConfig.disableVideoQos = !videoQos;');
  assert.ok(init >= 0 && flag > init, 'disableVideoQos is set after the configuration is cleared');
  assert.equal((main.match(/disableVideoQos\s*=/g) || []).length, 1);
});

test('disableVideoQos is a local patch of STREAM_CONFIGURATION that SdpGenerator.c reads for the video of a local stream', () => {
  const limelight = read('moonlight-common-c/src/Limelight.h');
  const config = limelight.slice(limelight.indexOf('typedef struct _STREAM_CONFIGURATION {'),
    limelight.indexOf('} STREAM_CONFIGURATION, *PSTREAM_CONFIGURATION;'));
  assert.match(config, /\/\/ Moonlight Plus: if true, a stream on the local network asks the host to send its video without QoS[\s\S]*?\n {4}bool disableVideoQos;\n/);
  assert.ok(config.indexOf('bool disableAudioQos;') < config.indexOf('bool disableVideoQos;'));
  const sdp = read('moonlight-common-c/src/SdpGenerator.c');
  const local = sdp.slice(sdp.indexOf('if (StreamConfig.streamingRemotely == STREAM_CFG_LOCAL) {'));
  assert.match(local, /^if \(StreamConfig\.streamingRemotely == STREAM_CFG_LOCAL\) \{\s+(\/\/[^\n]*\n\s+)+err \|= addAttributeString\(&optionHead, "x-nv-vqos\[0\]\.qosTrafficType", StreamConfig\.disableVideoQos \? "0" : "5"\);/);
  const library = fs.readdirSync(path.join(REPO_ROOT, 'moonlight-common-c/src'))
    .filter((name) => /\.[ch]$/.test(name) && !['Limelight.h', 'SdpGenerator.c'].includes(name));
  library.forEach((name) => assert.doesNotMatch(read('moonlight-common-c/src/' + name), /disableVideoQos/, name));
  assert.equal((sdp.match(/disableVideoQos/g) || []).length, 2);
});

test('the patch is in the list of the local changes of moonlight-common-c', () => {
  const baselines = JSON.parse(read('.github/dependency-baselines.json'));
  const commonC = baselines.dependencies.find((entry) => entry.id === 'moonlight-common-c');
  assert.match(commonC.note, /disableVideoQos of STREAM_CONFIGURATION/);
  assert.match(commonC.note, /Prioritize picture on Wi-Fi/);
  assert.match(read('.github/CONTRIBUTING.md'), /- `moonlight-common-c\/src\/Limelight\.h` and `moonlight-common-c\/src\/SdpGenerator\.c` \(`disableVideoQos`, next to `disableAudioQos` of 2\.3\.1\)/);
});
