'use strict';

// Checks the start of the app and of a stream with the threads of the WebAssembly module (fillThreadPool() and
// waitForThreadPool() in wasm/platform/index.js, since 2.4.0): the hosts show with the two threads that the module
// starts with, the others load after that, and the start request of a stream waits for them, after a launch as after a
// resume, but never for longer than 5 seconds. RETURN ends such a wait like any other start, and no stream begins later.
// Everything of the app is real here, against the simulated Sunshine of mocks/sunshine-host.js; the threads of
// mocks/thread-pool.js finish loading when the test says so. unit/thread-pool.test.js has the details of the loading.

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { SUNSHINE_HOSTS, openApp, startHarness } = require('./harness');

let harness;
before(async () => {
  harness = await startHarness();
});
after(async () => {
  if (harness) {
    await harness.close();
  }
});

// Open the app with the simulated PC, which runs the app of currentGame, if any. The threads don't finish loading.
async function openWithPc(currentGame) {
  const app = await openApp(harness, {
    tv: { tv: 's90c', conn: 'wifi' },
    moduleScripts: ['sunshine-host.js', 'thread-pool.js'],
    stored: { hosts: SUNSHINE_HOSTS },
    initScripts: [`window.__sunshineConfig = { currentGame: ${currentGame || 0} };`],
  });
  await app.page.waitForFunction((game) => hosts.HOST1 && hosts.HOST1.online === true && Number(hosts.HOST1.currentGame) === game,
    currentGame || 0, { timeout: 10000 });
  return app;
}

// Open the PC and start its first app, until the host answered the launch or resume request and the codec modes after it
async function startUntilAnswered(app, request) {
  await app.page.evaluate(() => hostChosen(hosts.HOST1));
  await app.page.waitForSelector('#game-container-101', { timeout: 10000 });
  const answered = app.page.waitForEvent('console', { predicate: (message) => message.text().indexOf('Codec modes of the host for this stream') >= 0, timeout: 10000 });
  await app.page.evaluate(() => startGame(hosts.HOST1, 101));
  await answered;
  assert.equal((await app.page.evaluate(() => __sunshine.http)).filter((line) => line.indexOf(request) === 0).length, 1, request);
}

const threadsOf = (page) => page.evaluate(() => ({
  created: __threads.created, loading: __threads.loading.length, most: __threads.most, free: PThread.unusedWorkers.length,
  freeAreLoaded: PThread.unusedWorkers.every((worker) => worker.loaded),
}));

const streamState = (page) => page.evaluate(() => ({
  starts: window.__wasmCalls.filter((call) => call.name === 'startStream').map((call) => call.args.length), wasmSessionStarted, isInGame,
  message: $('#loadingSpinnerMessage').text(),
}));

const linesWith = (app, text) => app.logs.filter((line) => line.indexOf(text) >= 0);

// The lines of the log with this text, as soon as there is one
async function untilLogged(app, text) {
  const deadline = Date.now() + 5000;
  while (linesWith(app, text).length === 0) {
    assert.ok(Date.now() < deadline, 'no line in the log with: ' + text);
    await app.page.waitForTimeout(20);
  }
  return linesWith(app, text);
}

test('the hosts show before the threads of a stream load, which then come three at a time', async () => {
  const app = await openWithPc();
  try {
    // The app is up with the PC in its list, and only the first three of the other threads load
    assert.equal(await app.page.evaluate(() => $('#host-grid').is(':visible') && $('#host-container-HOST1').is(':visible')), true);
    assert.deepEqual(await threadsOf(app.page), { created: 3, loading: 3, most: 3, free: 1, freeAreLoaded: true });
    await app.page.evaluate(() => __threads.finish(4));
    assert.deepEqual(await threadsOf(app.page), { created: 7, loading: 3, most: 3, free: 5, freeAreLoaded: true });
    assert.deepEqual(linesWith(app, 'fillThreadPool'), []);
    await app.page.evaluate(() => __threads.finish());
    assert.deepEqual(await threadsOf(app.page), { created: 18, loading: 0, most: 3, free: 19, freeAreLoaded: true });
    const loaded = await untilLogged(app, 'fillThreadPool');
    assert.equal(loaded.length, 1);
    assert.match(loaded[0], /All 20 threads of the module are loaded, \d+ ms after the hosts showed\./);
    const shown = app.logs.findIndex((line) => line.indexOf('Entering "Show Hosts" mode.') >= 0);
    assert.ok(shown >= 0 && shown < app.logs.indexOf(loaded[0]), 'the hosts first');
  } finally {
    await app.context.close();
  }
});

for (const [name, currentGame, request] of [['launch', 0, '/launch'], ['resume', 101, '/resume']]) {
  test('a stream starts once its threads are loaded, after a ' + name, async () => {
    const app = await openWithPc(currentGame);
    try {
      await startUntilAnswered(app, request);
      await app.page.waitForTimeout(300);
      // The host answered everything, and the launch screen stays while the threads load
      const waiting = await streamState(app.page);
      assert.deepEqual([waiting.starts, waiting.wasmSessionStarted, waiting.isInGame], [[], false, true]);
      assert.equal(waiting.message.indexOf('Starting Cyberpunk 2077...'), 0, waiting.message);
      await app.page.evaluate(() => __threads.finish(17));
      await app.page.waitForTimeout(100);
      assert.deepEqual((await streamState(app.page)).starts, [], 'one thread still loads');
      await app.page.evaluate(() => __threads.finish());
      await app.page.waitForFunction(() => wasmSessionStarted, null, { timeout: 5000 });
      assert.deepEqual((await streamState(app.page)).starts, [34]);
      const waited = await untilLogged(app, 'waitForThreadPool');
      assert.equal(waited.length, 1);
      const time = /The start of the stream waited (\d+) ms for the threads of the module\./.exec(waited[0]);
      assert.ok(time && Number(time[1]) >= 400 && Number(time[1]) < 5000, waited[0]);
    } finally {
      await app.context.close();
    }
  });
}

test('RETURN while a stream waits for its threads ends the start, and no stream begins once they are loaded', async () => {
  const app = await openWithPc();
  try {
    await startUntilAnswered(app, '/launch');
    await app.page.evaluate(() => {
      const event = new KeyboardEvent('keydown', { key: 'XF86Back', bubbles: true, cancelable: true });
      Object.defineProperty(event, 'keyCode', { value: 10009 });
      (document.activeElement || document.body).dispatchEvent(event);
    });
    await app.page.waitForFunction(() => isInGame === false, null, { timeout: 5000 });
    await app.page.evaluate(() => __threads.finish());
    assert.equal((await untilLogged(app, 'Not starting the stream of a cancelled launch request.')).length, 1);
    await app.page.waitForTimeout(100);
    const state = await streamState(app.page);
    assert.deepEqual([state.starts, state.wasmSessionStarted, state.isInGame], [[], false, false]);
  } finally {
    await app.context.close();
  }
});

test('a thread that never loads holds a stream for 5 seconds at most', async () => {
  const app = await openWithPc();
  try {
    const startTime = Date.now();
    await startUntilAnswered(app, '/launch');
    await app.page.evaluate(() => __threads.finish(17));
    await app.page.waitForFunction(() => wasmSessionStarted, null, { timeout: 12000 });
    assert.ok(Date.now() - startTime >= 5000, 'the wait took its time');
    assert.deepEqual((await streamState(app.page)).starts, [34]);
    const waited = await untilLogged(app, 'waitForThreadPool');
    assert.equal(waited.length, 1);
    const time = /Warning: Only 19 of 20 threads of the module are loaded after (\d+) ms, so the stream starts without the others\./.exec(waited[0]);
    assert.ok(time && Number(time[1]) >= 4990, waited[0]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});
