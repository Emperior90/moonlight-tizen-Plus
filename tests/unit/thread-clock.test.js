'use strict';

// Checks the JavaScript of the clock of the threads of moonlight-common-c (since 2.3.7), which tests/native can't run:
// - the EM_ASM_DOUBLE block of alignThreadClock() in moonlight-common-c/src/Platform.c, run as Emscripten 1.39 makes a
//   function of it (function($0, $1) { ... }) in a stand-in for the global scope of a worker, with the drift that
//   Emscripten set (__performance_now_clock_drift, src/worker.js:159 of Samsung's Emscripten) and the time origin of the
//   worker: with the setting off ($1 0) it measures and changes nothing; on, it sets the drift to the difference of the
//   two time origins when the latency it removes lies from -0.25 to 50 ms and the worker started after the page,
//   and keeps the drift of Emscripten otherwise (the cases of the review of 2.3.6);
//   without a time origin or a drift it answers -1000000; a kept latency is at most 100000 ms either way
// - the EM_ASM_DOUBLE block of main() in wasm/main.cpp, which reads the time origin of the main thread (0 without one)
// - ThreadProc() runs alignThreadClock() before the entry of the thread, under __EMSCRIPTEN__ only, and main() sets the
//   time origin before it creates the instance; the setting reaches the library in the stream configuration, which
//   StartStream() fills from setNextStreamOptions() after LiInitializeStreamConfiguration(), which would clear it again
//   (tests/native/thread_clock_test.c runs the C side)
// - the patch is in the list of the local changes of moonlight-common-c (.github/dependency-baselines.json and
//   .github/CONTRIBUTING.md)

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { REPO_ROOT } = require('../lib/dev-modules');
const { findBlocks } = require('../tools/check-em-asm');

const read = (file) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');

// The one EM_ASM_DOUBLE block of a file whose code names `marker`, as the function that Emscripten makes of it
function blockFunction(file, marker) {
  const blocks = findBlocks(read(file)).filter((block) => block.macro === 'EM_ASM_DOUBLE' && block.code.indexOf(marker) >= 0);
  assert.equal(blocks.length, 1, file + ': one EM_ASM_DOUBLE block with ' + marker);
  return 'function($0, $1) ' + blocks[0].code;
}

const ALIGN = blockFunction('moonlight-common-c/src/Platform.c', '__performance_now_clock_drift');
const MAIN_ORIGIN = 1795766000000.5;

// Run the block in a worker that started `startMs` after the page, whose 'run' message took `latencyMs`; its time
// origin is `errorMs` off a base shared with the page (0 for a shared base)
function runAlign({ startMs = 150, latencyMs = 0.2, errorMs = 0, align = 1, worker = {} }) {
  const context = Object.assign({
    performance: { timeOrigin: MAIN_ORIGIN + startMs + errorMs },
    __performance_now_clock_drift: -startMs + latencyMs,
    Math,
    isFinite,
  }, worker);
  vm.createContext(context);
  const result = vm.runInContext('(' + ALIGN + ')(' + MAIN_ORIGIN + ', ' + align + ')', context);
  // The error of the clock of the thread after the block: its drift against the right one (the start of the worker)
  return { result, error: context.__performance_now_clock_drift - (-startMs) };
}

const close = (actual, expected) => Math.abs(actual - expected) < 1e-6;

test('on, the block aligns a plausible latency and returns it', () => {
  for (const latencyMs of [0.2, -0.1, -0.2000000001, -0.25, 12, 50]) {
    const run = runAlign({ latencyMs });
    assert.ok(close(run.result, latencyMs), latencyMs + ': ' + run.result);
    assert.ok(close(run.error, 0), latencyMs + ': the clock of the thread is the one of the main thread');
  }
});

test('on, the block keeps the drift of Emscripten for a latency that is not plausible and returns it 1000000 higher', () => {
  const cases = [
    // [what, options, the latency it sees]
    ['heavy load beyond 50 ms', { latencyMs: 120 }, 120],
    ['below -0.25 ms', { latencyMs: -0.3 }, -0.3],
    ['a time origin of the worker 200 ms late (a wall clock that stepped)', { errorMs: 200 }, 200.2],
    ['a time origin of the worker 40 ms early', { errorMs: -40 }, -39.8],
    ['a worker whose time origin lies before the one of the page', { startMs: -5 }, 0.2],
  ];
  for (const [what, options, latencyMs] of cases) {
    const before = runAlign(Object.assign({}, options, { align: 0 }));
    const run = runAlign(options);
    assert.ok(close(run.result, 1000000 + latencyMs), what + ': ' + run.result);
    assert.ok(close(run.error, before.error), what + ': the drift stays');
  }
  // A forward step of the time origin under 50 ms looks like a latency and is taken (the reason the TV logs the value)
  assert.ok(close(runAlign({ errorMs: 40 }).result, 40.2));
});

test('off, the block only measures', () => {
  for (const latencyMs of [0.2, 12, 120, -0.3]) {
    const run = runAlign({ latencyMs, align: 0 });
    assert.ok(close(run.result, 1000000 + latencyMs), latencyMs + ': ' + run.result);
    assert.ok(close(run.error, latencyMs), latencyMs + ': the thread keeps the clock of Emscripten');
  }
});

test('without a time origin or a drift the block answers -1000000, and a kept latency stays within 100000 ms', () => {
  assert.equal(runAlign({ worker: { performance: undefined } }).result, -1000000);
  assert.equal(runAlign({ worker: { performance: { timeOrigin: Infinity } } }).result, -1000000);
  assert.equal(runAlign({ worker: { __performance_now_clock_drift: undefined } }).result, -1000000);
  assert.equal(runAlign({ errorMs: -1e9 }).result, 1000000 - 100000);
  assert.equal(runAlign({ errorMs: 1e9 }).result, 1000000 + 100000);
});

test('main() reads the time origin of the main thread first, and ThreadProc() aligns the clock before the entry', () => {
  const main = read('wasm/main.cpp');
  const origin = 'function() ' + findBlocks(main).filter((block) => block.macro === 'EM_ASM_DOUBLE' && /timeOrigin/.test(block.code))[0].code;
  const run = (performance) => {
    const context = { performance, isFinite };
    vm.createContext(context);
    return vm.runInContext('(' + origin + ')()', context);
  };
  assert.equal(run({ timeOrigin: MAIN_ORIGIN }), MAIN_ORIGIN);
  assert.equal(run(undefined), 0);
  assert.equal(run({ timeOrigin: NaN }), 0);
  const body = main.slice(main.indexOf('int main(int argc, char** argv) {'));
  assert.ok(body.indexOf('g_MainThreadTimeOrigin = EM_ASM_DOUBLE(') < body.indexOf('g_Instance = new MoonlightInstance();'));
  assert.match(main, /extern "C" double g_MainThreadTimeOrigin;/);

  const platform = read('moonlight-common-c/src/Platform.c');
  assert.match(platform, /#if defined\(__EMSCRIPTEN__\)\n\/\/ Moonlight Plus: [\s\S]*?\ndouble g_MainThreadTimeOrigin = 0;\n/);
  assert.match(platform, /#if defined\(__EMSCRIPTEN__\)\n {4}alignThreadClock\(ctx->name\);\n#endif\n\n {4}ctx->entry\(ctx->context\);/);
  // The setting of the stream configuration decides, and the four threads of a stream log the line
  assert.match(platform, /bool align = StreamConfig\.alignThreadClocks;/);
  assert.match(platform, /strcmp\(name, "VideoRecv"\) == 0 \|\| strcmp\(name, "VideoDec"\) == 0 \|\|\s+strcmp\(name, "AudioRecv"\) == 0 \|\| strcmp\(name, "AudioDec"\) == 0/);
  assert.match(platform, /Limelog\("Clock of the thread %s: %\.3f ms behind the main thread, aligned\\n", name, behindMs\);/);
  assert.match(platform, /Limelog\("Clock of the thread %s: %\.3f ms behind the main thread, kept\\n", name, behindMs - 1000000\);/);
  // No C11 atomics in Platform.c (tests/unit/frame-times.test.js), and the only EM_ASM of the library is this one
  assert.doesNotMatch(platform, /stdatomic|_Atomic|atomic_/);
  const library = fs.readdirSync(path.join(REPO_ROOT, 'moonlight-common-c/src')).filter((name) => /\.[ch]$/.test(name));
  assert.deepEqual(library.filter((name) => findBlocks(read('moonlight-common-c/src/' + name)).length > 0), ['Platform.c']);
});

test('StartStream() hands the setting to the library after the configuration is cleared, and only there', () => {
  const main = read('wasm/main.cpp');
  const signature = 'MessageResult MoonlightInstance::StartStream(';
  const begin = main.indexOf(signature);
  assert.ok(begin >= 0);
  const start = main.slice(begin, main.indexOf('\n}\n', begin) + 2);
  const init = start.indexOf('LiInitializeStreamConfiguration(&m_StreamConfig);');
  const flag = start.indexOf('m_StreamConfig.alignThreadClocks = alignThreadClocks;');
  assert.ok(init >= 0 && flag > init, 'alignThreadClocks is set after the configuration is cleared');
  assert.equal((main.match(/\.alignThreadClocks\s*=/g) || []).length, 1);
});

test('the patch is in the list of the local changes of moonlight-common-c', () => {
  const baselines = JSON.parse(read('.github/dependency-baselines.json'));
  const note = baselines.dependencies.find((entry) => entry.id === 'moonlight-common-c').note;
  assert.match(note, /since 2\.3\.7 also the clock of the threads of the WebAssembly build, alignThreadClock\(\) and g_MainThreadTimeOrigin in Platform\.c/);
  assert.match(note, /alignThreadClocks of STREAM_CONFIGURATION in Limelight\.h, for the setting Align thread clocks/);
  ['tests/native/thread_clock_test.c', 'tests/unit/thread-clock.test.js'].forEach((file) => {
    assert.ok(note.indexOf(file) > 0, file);
    assert.ok(fs.existsSync(path.join(REPO_ROOT, file)), file);
  });
  assert.match(read('.github/CONTRIBUTING.md'), /- `moonlight-common-c\/src\/Platform\.c` \(`alignThreadClock\(\)`, the only EM_ASM block of the library\) and `moonlight-common-c\/src\/Limelight\.h` \(`alignThreadClocks`\)/);
});
