'use strict';

// Checks how the threads of the WebAssembly module are loaded since 2.4.0 (fillThreadPool(), waitForThreadPool() and
// prepareStreamStart() in wasm/platform/index.js, PTHREAD_POOL_SIZE in CMakeLists.txt). Each thread is a web worker that
// has to load the whole script of the module. Up to 2.3.11 the module started with 20 of them, so the hosts showed only
// once the last one was ready, although the menus need one. Now it starts with two, the page loads the others once the
// hosts show, and a stream waits for them:
// - never more than three load at a time, and none is listed as free before it is loaded: a thread that got such a worker
//   would need the main thread to begin, which the next start of a stream blocks while it waits for that thread
// - they are loaded once, whoever asks, and the pool is as large as before
// - a worker that can't be created or never loads delays a stream by at most THREAD_POOL_WAIT_TIMEOUT_MS
// The runtime of Emscripten is a stand-in here with the part that the page uses, which behaves like that of Samsung's SDK
// 1.39.4.7 (src/library_pthread.js). The build in CI checks that the real one has these names
// (.github/workflows/module-build.yml), and browser/thread-pool.test.js checks the start of the app and of a stream.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { REPO_ROOT } = require('../lib/dev-modules');
const { INDEX_SCRIPTS, loadPlatformScripts, plain } = require('./helpers/platform-loader');

const read = (file) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');

// The runtime of the module as it is when the hosts show: `free` loaded workers and `running` threads. A new worker is
// listed as free at once and loads until the test calls finish(), as in allocateUnusedWorkers() of the SDK. With
// `failAt`, creating the worker of that number throws, e.g. on a TV that is out of memory.
function createRuntime(options) {
  const opts = Object.assign({ free: 1, running: 1, failAt: 0 }, options);
  const worker = (number, loaded) => ({ number, loaded });
  const runtime = {
    created: 0,
    loading: [],
    mostLoading: 0,
    PThread: {
      unusedWorkers: Array.from({ length: opts.free }, (_, index) => worker('free ' + index, true)),
      runningWorkers: Array.from({ length: opts.running }, (_, index) => worker('running ' + index, true)),
      allocateUnusedWorkers(count, onLoaded) {
        assert.equal(count, 1);
        if (runtime.created + 1 === opts.failAt) {
          throw new Error('Failed to construct \'Worker\'');
        }
        const created = worker(++runtime.created, false);
        runtime.loading.push({ worker: created, onLoaded });
        runtime.mostLoading = Math.max(runtime.mostLoading, runtime.loading.length);
        runtime.PThread.unusedWorkers.push(created);
      },
    },
    // The worker at this place of the loading ones is loaded
    finish(index) {
      const entry = runtime.loading.splice(index || 0, 1)[0];
      entry.worker.loaded = true;
      entry.onLoaded();
    },
    // A new thread takes the last free worker, like getNewWorker() of the SDK
    startThread() {
      const taken = runtime.PThread.unusedWorkers.pop();
      runtime.PThread.runningWorkers.push(taken);
      return taken;
    },
    allFreeAreLoaded: () => runtime.PThread.unusedWorkers.every((entry) => entry.loaded),
    total: () => runtime.PThread.unusedWorkers.length + runtime.PThread.runningWorkers.length,
  };
  return runtime;
}

// The app with this runtime (null: a module without threads) and with the clock of the test: tick(ms) runs the timers
// that are due and moves performance.now()
function openWith(runtime) {
  let now = 1000;
  let timers = [];
  const app = loadPlatformScripts(INDEX_SCRIPTS, {
    tv: { tv: 's90c', conn: 'wifi' },
    globals: Object.assign({
      performance: { now: () => now },
      setTimeout: (callback, ms) => {
        timers.push({ at: now + ms, callback });
        return timers.length;
      },
    }, runtime ? { PThread: runtime.PThread } : {}),
  });
  timers = [];
  app.consoleMessages.length = 0;
  app.tick = async (ms) => {
    now += ms;
    const due = timers.filter((timer) => timer.at <= now);
    timers = timers.filter((timer) => timer.at > now);
    due.forEach((timer) => timer.callback());
    await settle();
  };
  // The lines of the page, without the style of the console
  app.lines = () => app.consoleMessages.map((message) => message.level + ' ' + message.text.replace(/%c|color: green; /g, ''));
  return app;
}

// Let the promises that are ready run their handlers
const settle = () => new Promise((resolve) => setImmediate(resolve));

// Whether a promise is settled by now, and with what
async function stateOf(promise) {
  let state = { settled: false };
  promise.then((value) => {
    state = { settled: true, value };
  }, (error) => {
    state = { settled: true, error };
  });
  await settle();
  return state;
}

const LOADED = (ms) => 'log [index.js, fillThreadPool] All 20 threads of the module are loaded, ' + ms + ' ms after the hosts showed.';

test('the module starts with two threads, and the pool has one for every place that creates a thread', () => {
  const sizes = read('CMakeLists.txt').match(/-s PTHREAD_POOL_SIZE=\d+/g);
  assert.deepEqual(sizes, ['-s PTHREAD_POOL_SIZE=2'], 'one for the requests to the hosts and a spare one');
  const app = openWith(null);
  assert.equal(app.get('THREAD_POOL_SIZE'), 20, 'as many as the module started with up to 2.3.11');
  assert.equal(app.get('THREAD_POOL_PARALLEL_LOADS'), 3);
  // Every place that creates a thread has at most one at a time: the streaming library, the thread of the requests to the
  // hosts, the input thread, and the connection and the stop thread (stream_threads.hpp)
  const files = (folder) => fs.readdirSync(path.join(REPO_ROOT, folder), { withFileTypes: true }).filter((entry) => entry.isFile() && /\.(c|cpp|hpp|h)$/.test(entry.name))
    .map((entry) => read(folder + '/' + entry.name).replace(/\/\/.*$/gm, '')).join('\n');
  const count = (text, pattern) => (text.match(pattern) || []).length;
  const library = count(files('moonlight-common-c/src'), /= PltCreateThread\(/g);
  const module = files('wasm') + files('wasm/dispatcher');
  const own = count(module, /\bthread_ = std::thread\(/g) + count(module, /\bpthread_create\(&/g) + count(module, /\bThreads::Create\(&/g);
  assert.deepEqual({ library, own }, { library: 13, own: 4 });
  assert.equal(count(module + files('libgamestream'), /\bpthread_create\(|std::thread\(|std::async\(/g), 3, 'no other place, with pthread_create() of stream_threads.hpp itself');
  assert.ok(library + own <= 20, library + own + ' threads at most');
});

test('the threads load three at a time, and none is free before it is loaded', async () => {
  const runtime = createRuntime();
  const app = openWith(runtime);
  const fill = app.run('fillThreadPool()');
  // Two are there, 18 are to come
  assert.equal(runtime.loading.length, 3);
  assert.equal(runtime.PThread.unusedWorkers.length, 1, 'the new ones are off the list of the free ones');
  assert.ok(runtime.allFreeAreLoaded());
  await app.tick(100);
  assert.equal((await stateOf(fill)).settled, false);
  // They finish in any order, and each makes room for the next one
  for (let i = 0; i < 18; i++) {
    assert.equal(runtime.loading.length, Math.min(3, 18 - i), 'after ' + i);
    runtime.finish(i % runtime.loading.length);
    assert.equal(runtime.PThread.unusedWorkers.length, 2 + i);
    assert.ok(runtime.allFreeAreLoaded(), 'after ' + i);
    assert.equal((await stateOf(fill)).settled, i === 17, 'after ' + i);
    await app.tick(10);
  }
  assert.deepEqual([runtime.created, runtime.mostLoading, runtime.total(), runtime.loading.length], [18, 3, 20, 0]);
  assert.deepEqual(await stateOf(fill), { settled: true, value: true });
  assert.equal(new Set(runtime.PThread.unusedWorkers).size, 19, 'each worker is listed once');
  assert.deepEqual(app.lines(), [LOADED(270)]);
});

test('whoever asks gets the same loading, and nothing is loaded twice', async () => {
  const runtime = createRuntime();
  const app = openWith(runtime);
  assert.equal(app.run('fillThreadPool() === fillThreadPool()'), true);
  assert.equal(runtime.created, 3);
  while (runtime.loading.length > 0) {
    runtime.finish();
  }
  assert.deepEqual(await stateOf(app.run('fillThreadPool()')), { settled: true, value: true });
  assert.deepEqual([runtime.created, runtime.total()], [18, 20]);
  assert.deepEqual(app.lines(), [LOADED(0)]);
});

test('a thread that starts during the loading gets a loaded worker, and the pool is complete all the same', async () => {
  const runtime = createRuntime();
  const app = openWith(runtime);
  const fill = app.run('fillThreadPool()');
  const taken = [runtime.startThread()];
  assert.equal(runtime.PThread.unusedWorkers.length, 0);
  while (runtime.loading.length > 0) {
    runtime.finish();
    if (taken.length < 5) {
      taken.push(runtime.startThread());
    }
  }
  assert.ok(taken.every((worker) => worker.loaded), JSON.stringify(taken));
  assert.deepEqual(await stateOf(fill), { settled: true, value: true });
  assert.deepEqual([runtime.created, runtime.total(), runtime.PThread.runningWorkers.length], [18, 20, 6]);
});

test('a module without threads or with all of them loads nothing, and nothing waits', async () => {
  for (const runtime of [null, createRuntime({ free: 19 }), createRuntime({ free: 25 })]) {
    const app = openWith(runtime);
    assert.deepEqual(await stateOf(app.run('fillThreadPool()')), { settled: true, value: true });
    assert.equal((await stateOf(app.run('waitForThreadPool()'))).settled, true);
    assert.equal(runtime ? runtime.created : 0, 0);
    assert.deepEqual(app.lines(), []);
  }
});

test('the last threads load in smaller numbers: no more than are missing', async () => {
  const runtime = createRuntime({ free: 17 });
  const app = openWith(runtime);
  const fill = app.run('fillThreadPool()');
  assert.equal(runtime.loading.length, 2);
  runtime.finish();
  runtime.finish();
  assert.deepEqual(await stateOf(fill), { settled: true, value: true });
  assert.deepEqual([runtime.created, runtime.total()], [2, 20]);
});

test('a worker that can\'t be created ends the loading with one warning, and a stream starts with the threads that are there', async () => {
  const warning = 'warn [index.js, fillThreadPool] Warning: Failed to load the threads of the module, so a stream creates the missing ones itself! Returned error was: Error: Failed to construct \'Worker\'';
  // The seventh one fails while two others load
  const runtime = createRuntime({ failAt: 7 });
  const app = openWith(runtime);
  const fill = app.run('fillThreadPool()');
  for (let i = 0; i < 4; i++) {
    runtime.finish();
  }
  assert.deepEqual([runtime.created, runtime.loading.length], [6, 2]);
  assert.equal((await stateOf(fill)).settled, false, 'the two that load are waited for');
  runtime.finish();
  runtime.finish();
  assert.deepEqual(await stateOf(fill), { settled: true, value: false });
  assert.deepEqual([runtime.created, runtime.total(), runtime.allFreeAreLoaded()], [6, 8, true]);
  assert.equal((await stateOf(app.run('waitForThreadPool()'))).settled, true, 'the stream starts');
  assert.deepEqual(app.lines(), [warning], 'once');
  // Already the first one fails: nothing loads, and the start of the app goes on
  const none = createRuntime({ failAt: 1 });
  const other = openWith(none);
  assert.deepEqual(await stateOf(other.run('fillThreadPool()')), { settled: true, value: false });
  assert.deepEqual([none.created, none.total()], [0, 2]);
  assert.deepEqual(other.lines(), [warning]);
});

test('the start of a stream waits until the threads are loaded, and logs a wait that took time', async () => {
  const runtime = createRuntime();
  const app = openWith(runtime);
  app.run('fillThreadPool()');
  await app.tick(400);
  const wait = app.run('waitForThreadPool()');
  await app.tick(700);
  while (runtime.loading.length > 1) {
    runtime.finish();
  }
  assert.equal((await stateOf(wait)).settled, false, 'the last one still loads');
  runtime.finish();
  assert.equal((await stateOf(wait)).settled, true);
  assert.deepEqual(app.lines(), [LOADED(1100), 'log [index.js, waitForThreadPool] The start of the stream waited 700 ms for the threads of the module.']);
  // Once they are there, a start waits for nothing and logs nothing
  app.consoleMessages.length = 0;
  assert.equal((await stateOf(app.run('waitForThreadPool()'))).settled, true);
  await app.tick(10000);
  assert.deepEqual(app.lines(), []);
  // The log leaves out a wait of less than 50 ms
  for (const [waited, lines] of [[49, 1], [50, 2]]) {
    const short = createRuntime({ free: 18 });
    const other = openWith(short);
    const shortWait = other.run('waitForThreadPool()');
    await other.tick(waited);
    short.finish();
    assert.equal((await stateOf(shortWait)).settled, true);
    assert.equal(other.lines().length, lines, 'after ' + waited + ' ms: ' + other.lines().join(' | '));
  }
});

test('the start of a stream waits 5 seconds at most for a thread that never loads', async () => {
  const runtime = createRuntime();
  const app = openWith(runtime);
  app.run('fillThreadPool()');
  // One of them never answers, the others load
  const silent = runtime.loading[0].worker;
  while (runtime.loading.length > 1) {
    runtime.finish(1);
  }
  assert.equal(app.get('THREAD_POOL_WAIT_TIMEOUT_MS'), 5000);
  const wait = app.run('waitForThreadPool()');
  await app.tick(4999);
  assert.equal((await stateOf(wait)).settled, false);
  await app.tick(1);
  assert.equal((await stateOf(wait)).settled, true);
  assert.deepEqual(app.lines(), ['warn [index.js, waitForThreadPool] Warning: Only 19 of 20 threads of the module are loaded after 5000 ms, so the stream starts without the others.']);
  assert.equal(runtime.PThread.unusedWorkers.indexOf(silent), -1, 'no thread gets the worker that never loaded');
  // It loads after all: then it is free as well
  runtime.finish();
  assert.deepEqual(await stateOf(app.run('fillThreadPool()')), { settled: true, value: true });
  assert.equal(runtime.PThread.unusedWorkers.indexOf(silent) >= 0, true);
  // Far shorter than the time that a host holds the start for the TV
  assert.ok(app.get('THREAD_POOL_WAIT_TIMEOUT_MS') * 2 <= app.get('HOST_START_HOLD_MS'));
});

test('a stream starts with the codec modes of the host, once those and the threads are there', async () => {
  const runtime = createRuntime();
  const app = openWith(runtime);
  const host = { serverCodecModeSupport: 0x101, refreshes: 0 };
  host.refreshServerInfo = () => {
    host.refreshes++;
    return new Promise((resolve) => {
      host.answer = () => {
        host.serverCodecModeSupport = 0x30301;
        resolve();
      };
    });
  };
  app.context.host = host;
  // The threads are there first: the start waits for the host
  let start = app.run('prepareStreamStart(host)');
  assert.equal(host.refreshes, 1, 'both waits begin at once');
  assert.equal(runtime.loading.length, 3, 'also when nobody asked for the threads before');
  while (runtime.loading.length > 0) {
    runtime.finish();
  }
  assert.equal((await stateOf(start)).settled, false);
  host.answer();
  assert.deepEqual(plain(await stateOf(start)), { settled: true, value: 0x30301 });

  // The host answers first: the start waits for the threads
  const slow = createRuntime();
  const other = openWith(slow);
  other.context.host = host;
  host.serverCodecModeSupport = 0x101;
  start = other.run('prepareStreamStart(host)');
  host.answer();
  assert.equal((await stateOf(start)).settled, false);
  while (slow.loading.length > 0) {
    slow.finish();
  }
  assert.deepEqual(plain(await stateOf(start)), { settled: true, value: 0x30301 });

  // Neither answers: the start goes on with the earlier codec modes after the longer limit
  const stuck = openWith(createRuntime());
  stuck.context.host = { serverCodecModeSupport: 0x101, refreshServerInfo: () => new Promise(() => {}) };
  start = stuck.run('prepareStreamStart(host)');
  await stuck.tick(1500);
  await stuck.tick(3499);
  assert.equal((await stateOf(start)).settled, false);
  await stuck.tick(1);
  assert.deepEqual(plain(await stateOf(start)), { settled: true, value: 0x101 });
});

test('the hosts show before the threads load, and both start requests of a stream wait for them', () => {
  const source = read('wasm/platform/index.js');
  const shown = source.slice(source.indexOf('function restoreUiAfterWasmLoad() {'), source.indexOf('// Handles the selection of a host'));
  const order = ['showHostsMode();', 'isStartupUiShown = true;', 'fillThreadPool();'].map((text) => shown.indexOf(text));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], String(order));
  // Between the wait and the start request there is only the check whether the launch is still the current one
  const parts = source.split('sendMessage(\'startRequest\'');
  assert.equal(parts.length, 3, 'two start requests');
  parts.slice(0, 2).forEach((part) => {
    const waits = part.slice(part.lastIndexOf('.then(function('));
    assert.match(part.slice(0, part.length - waits.length), /\n +prepareStreamStart\(host\)$/);
    assert.match(waits, /^\.then\(function\(codecModes\) \{\n +if \(launchId !== streamLaunchId\) \{/);
  });
});
