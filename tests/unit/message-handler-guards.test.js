'use strict';

// Checks the JavaScript side of the handlers that the native code reaches (wasm/platform/messages.js): a handler that
// throws is logged and the app goes on. handleMessage() catches what a branch throws, and the end of a stream runs each
// of its steps on its own, so that an error in closeStreamMenu() or in one of the steps of leaveStreamView() no longer
// leaves the app in the stream view without a message, and since 2.3.10 an error in the view after the power command of
// the PC doesn't keep the app on the PC from being quit. handlePromiseMessage() takes the callback of a request off the
// list before it calls it, and only logs an answer that no request waits for any more. The native side wraps the
// calls themselves (unit/em-asm-guards.test.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPlatformScripts } = require('./helpers/platform-loader');

// Load messages.js and menus.js with stubs that record what the end of a stream does. `throwing` names the stubs that
// throw: 'closeStreamMenu', 'Rumble.stopAll', 'setTvScreenSaver', 'stopAudioScheduler' or 'Rumble.play'.
function loadMessages(throwing) {
  const broken = new Set(throwing || []);
  const steps = [];
  const step = (name, run) => function() {
    steps.push(name);
    if (broken.has(name)) {
      throw new Error(name + ' is broken');
    }
    return run ? run.apply(null, arguments) : undefined;
  };
  // jQuery for the DOM steps of leaveStreamView(): records the elements whose display changes
  const jquery = (selector) => {
    const chain = {
      css: (property, value) => {
        if (property === 'display') {
          steps.push(selector + ' display ' + value);
        }
        return chain;
      },
      removeClass: () => chain, addClass: () => chain, text: () => chain, hide: () => chain, show: () => chain,
    };
    return chain;
  };
  const platform = loadPlatformScripts(['wasm/platform/messages.js', 'wasm/platform/menus.js'], {
    globals: {
      t: (key) => key,
      snackbarLogLong: (key) => steps.push('message: ' + key),
      snackbarLogFor: (timeoutMs, key) => steps.push('message for ' + Math.round(timeoutMs / 1000) + ' s: ' + key),
      snackbarLogUntilAnswer: (timeoutMs, key) => {
        steps.push('message until the answer, at most ' + Math.round(timeoutMs / 1000) + ' s: ' + key);
        return { key };
      },
      dismissSnackbar: () => steps.push('dismissSnackbar'),
      endSnackbarMessage: (message) => steps.push('endSnackbarMessage: ' + message.key),
      QUIT_APP_TIMEOUT_MS: 30000,
      $: jquery,
      Rumble: { stopAll: step('Rumble.stopAll'), play: step('Rumble.play') },
      setTvScreenSaver: step('setTvScreenSaver'),
      stopAudioScheduler: step('stopAudioScheduler'),
      streamLaunchHost: null,
      api: null,
      streamLaunchId: 0,
      isInGame: true,
      wasmSessionStarted: true,
    },
  });
  // Record the Stream Menu closing at the end of the stream (menus.js)
  platform.context.closeStreamMenu = step('closeStreamMenu');
  return { platform, steps, errors: () => platform.consoleMessages.filter((entry) => entry.level === 'error').map((entry) => entry.text) };
}

test('an error in closeStreamMenu() at the end of a stream still leaves the stream view and shows the message', () => {
  const app = loadMessages(['closeStreamMenu']);
  assert.doesNotThrow(() => app.platform.get('handleMessage')('streamTerminated: -101'));
  assert.deepEqual(app.steps, ['closeStreamMenu', 'Rumble.stopAll', 'setTvScreenSaver', 'stopAudioScheduler',
    '#connection-warnings, #performance-stats display none', '#loadingSpinner display none', '#wasm_module display none',
    'message: Your network connection isn\'t performing well. Reduce your video bitrate setting or try a faster connection.']);
  assert.equal(app.platform.get('isInGame'), false);
  assert.equal(app.errors().length, 1);
  assert.match(app.errors()[0], /\[messages\.js, closeStreamMenu\].*Error: closeStreamMenu failed: Error: closeStreamMenu is broken/);
});

test('an error in a step of leaveStreamView() doesn\'t keep the steps after it from running', () => {
  for (const broken of ['Rumble.stopAll', 'setTvScreenSaver', 'stopAudioScheduler']) {
    const app = loadMessages([broken]);
    assert.doesNotThrow(() => app.platform.get('handleMessage')('streamTerminated: 0'), broken);
    assert.deepEqual(app.steps, ['closeStreamMenu', 'Rumble.stopAll', 'setTvScreenSaver', 'stopAudioScheduler',
      '#connection-warnings, #performance-stats display none', '#loadingSpinner display none', '#wasm_module display none'], broken);
    assert.equal(app.errors().length, 1, broken);
    assert.ok(app.errors()[0].indexOf('Error: ' + broken + ' failed:') >= 0, app.errors()[0]);
  }
});

test('a branch of handleMessage() that throws is logged instead of reaching the native caller', () => {
  const app = loadMessages(['Rumble.play']);
  assert.doesNotThrow(() => app.platform.get('handleMessage')('controllerRumble: 0,0.5,0.25'));
  assert.deepEqual(app.steps, ['Rumble.play']);
  assert.equal(app.errors().length, 1);
  assert.match(app.errors()[0], /\[messages\.js, handleMessage\].*Error: handleMessage failed: Error: Rumble\.play is broken/);
});

test('handlePromiseMessage() settles a request once, and only logs an answer that no request waits for', () => {
  const app = loadMessages([]);
  const handlePromiseMessage = app.platform.get('handlePromiseMessage');
  const settled = [];
  app.platform.context.__settled = settled;
  app.platform.run(`
    callbacks[41] = { resolve: (msg) => __settled.push('resolve ' + msg), reject: (msg) => __settled.push('reject ' + msg) };
    callbacks[42] = { resolve: () => { throw new Error('broken callback'); }, reject: () => {} };
  `);
  handlePromiseMessage(41, 'resolve', 'answer');
  assert.deepEqual(settled, ['resolve answer']);
  // A second answer to the same request, or one to a request that never existed
  assert.doesNotThrow(() => handlePromiseMessage(41, 'reject', 'late'));
  assert.doesNotThrow(() => handlePromiseMessage(99, 'resolve', 'unknown'));
  assert.deepEqual(settled, ['resolve answer']);
  const warnings = app.platform.consoleMessages.filter((entry) => entry.level === 'warn').map((entry) => entry.text);
  assert.equal(warnings.length, 2);
  assert.ok(warnings[1].indexOf('No request waits for the answer resolve of request 99.') >= 0, warnings[1]);
  // A callback that throws is logged and taken off the list all the same
  assert.doesNotThrow(() => handlePromiseMessage(42, 'resolve', 'answer'));
  assert.equal(app.platform.get('Object.keys(callbacks).length'), 0);
  assert.equal(app.errors().length, 1);
  assert.match(app.errors()[0], /Error: handlePromiseMessage failed: Error: broken callback/);
});

test('an error in endPcPowerCommand() at the end of a stream still leaves the stream view and shows the message', () => {
  const app = loadMessages([]);
  app.platform.context.endPcPowerCommand = () => {
    app.steps.push('endPcPowerCommand');
    throw new Error('endPcPowerCommand is broken');
  };
  assert.doesNotThrow(() => app.platform.get('handleMessage')('streamTerminated: -101'));
  assert.deepEqual(app.steps, ['closeStreamMenu', 'endPcPowerCommand', 'Rumble.stopAll', 'setTvScreenSaver', 'stopAudioScheduler',
    '#connection-warnings, #performance-stats display none', '#loadingSpinner display none', '#wasm_module display none',
    'message: Your network connection isn\'t performing well. Reduce your video bitrate setting or try a faster connection.']);
  assert.equal(app.errors().length, 1);
  assert.match(app.errors()[0], /Error: endPcPowerCommand failed: Error: endPcPowerCommand is broken/);
});

// A PC of the test whose quitApp() (/cancel) records its limit and answers as the test says
function makeQuitHost(steps, answer) {
  return {
    hostname: 'GAMING-PC',
    quitApp: (limitMs) => {
      steps.push('quitApp ' + Math.round(limitMs / 1000) + ' s');
      return answer || new Promise(() => {});
    },
    refreshServerInfo: () => {
      steps.push('refreshServerInfo');
      return Promise.resolve(true);
    },
  };
}

// Settle the pending promise callbacks
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('the end of a stream after the power command of the PC goes to the PC list, quits the app once and has no error, retry or reconnect', () => {
  // Any end after Enter: also one with the code of a start once more (-100), of the video player of the TV (-200), or
  // after 'Quit app on the PC', whose /cancel of stopGame() would be a second one
  for (const [code, quitAppAfterStream] of [[-100, false], [0, false], [-1, false], [-200, false], [0, true]]) {
    const app = loadMessages([]);
    const context = app.platform.context;
    const host = makeQuitHost(app.steps);
    context.endPcPowerCommand = (errorCode) => {
      app.steps.push('endPcPowerCommand ' + errorCode);
      // Enter a moment ago: the quit may wait until 30 s after the PC should be off, 120 s from now
      return { ending: 'off', kind: 'shutdown', host, sentAt: context.performance.now() };
    };
    context.showHosts = () => app.steps.push('showHosts');
    context.retryStreamStart = () => app.steps.push('retryStreamStart');
    context.resumeStreamAfterSettingsChange = () => app.steps.push('resumeStreamAfterSettingsChange');
    context.stopGame = () => app.steps.push('stopGame');
    context.pendingStreamRestart = { bitrateMbps: 20 };
    context.quitAppAfterStream = quitAppAfterStream;
    app.platform.get('handleMessage')('streamTerminated: ' + code);
    const name = code + (quitAppAfterStream ? ' after Quit app' : '');
    assert.deepEqual(app.steps, ['closeStreamMenu', 'endPcPowerCommand ' + code, 'Rumble.stopAll', 'setTvScreenSaver', 'stopAudioScheduler',
      '#connection-warnings, #performance-stats display none', '#loadingSpinner display none', '#wasm_module display none', 'showHosts',
      'message until the answer, at most 120 s: Quitting the app on %1$s...', 'quitApp 120 s'], name);
    assert.equal(context.pendingStreamRestart, null, name);
    assert.equal(context.quitAppAfterStream, false, name);
    assert.deepEqual(app.errors(), [], name);
  }
});

test('the PC list says when the PC goes off once the app on it was quit, and a dialog over the stream gets the app list', async () => {
  const app = loadMessages([]);
  const context = app.platform.context;
  const host = makeQuitHost(app.steps, Promise.resolve(true));
  context.endPcPowerCommand = () => ({ ending: 'off', kind: 'restart', host, sentAt: context.performance.now() });
  context.showHosts = () => app.steps.push('showHosts');
  app.platform.get('handleMessage')('streamTerminated: 0');
  await tick();
  assert.deepEqual(app.steps.slice(-4), ['message until the answer, at most 120 s: Quitting the app on %1$s...', 'quitApp 120 s',
    'endSnackbarMessage: Quitting the app on %1$s...',
    'message: %1$s restarts in about %2$s seconds. To cancel, close the command prompt window on the PC.']);
  assert.deepEqual(app.errors(), []);

  // A dialog shows over the stream: the app list of the PC, as at another end, with the one quit of the command
  const dialog = loadMessages([]);
  const dialogContext = dialog.platform.context;
  const dialogHost = makeQuitHost(dialog.steps, Promise.reject(599));
  dialogContext.isDialogOpen = true;
  dialogContext.streamLaunchHost = dialogHost;
  dialogContext.endPcPowerCommand = () => ({ ending: 'off', kind: 'shutdown', host: dialogHost, sentAt: dialogContext.performance.now() });
  dialogContext.showHosts = () => dialog.steps.push('showHosts');
  dialogContext.stopGame = () => dialog.steps.push('stopGame');
  dialogContext.showApps = () => {
    dialog.steps.push('showApps');
    return Promise.resolve();
  };
  dialogContext.Navigation = { switch() {}, change() {} };
  dialogContext.Views = { Apps: {} };
  dialog.platform.get('handleMessage')('streamTerminated: 0');
  await tick();
  assert.ok(!dialog.steps.includes('showHosts') && !dialog.steps.includes('stopGame'), dialog.steps.join('\n'));
  assert.deepEqual(dialog.steps.filter((entry) => /^(refreshServerInfo|showApps)/.test(entry)), ['refreshServerInfo', 'showApps']);
  // The app wasn't quit (599: it still runs): the PC goes off all the same
  assert.deepEqual(dialog.steps.filter((entry) => /^(quitApp|message|dismissSnackbar|endSnackbarMessage)/.test(entry)), [
    'message until the answer, at most 120 s: Quitting the app on %1$s...', 'quitApp 120 s', 'endSnackbarMessage: Quitting the app on %1$s...',
    'message: The app on %1$s couldn\'t be quit. The PC shuts down in about %2$s seconds anyway.']);
});

test('an error while the PC list or the app list shows after the power command still quits the app on the PC, which then says so', async () => {
  // The quit runs the undo commands of the app before the PC goes off, so the view of the end can't keep it from
  // running: without a dialog the PC list (showHosts()), with one the app list (leaveStreamView(), whose refresh of the
  // server info throws here)
  for (const dialogOpen of [false, true]) {
    const app = loadMessages([]);
    const context = app.platform.context;
    const host = makeQuitHost(app.steps, Promise.resolve(true));
    host.refreshServerInfo = () => {
      app.steps.push('refreshServerInfo');
      throw new Error('refreshServerInfo is broken');
    };
    context.isDialogOpen = dialogOpen;
    context.streamLaunchHost = host;
    context.endPcPowerCommand = () => ({ ending: 'off', kind: 'shutdown', host, sentAt: context.performance.now() });
    context.showHosts = () => {
      app.steps.push('showHosts');
      throw new Error('showHosts is broken');
    };
    context.stopGame = () => app.steps.push('stopGame');
    const name = dialogOpen ? 'with a dialog' : 'without a dialog';
    assert.doesNotThrow(() => app.platform.get('handleMessage')('streamTerminated: 0'), name);
    await tick();
    assert.deepEqual(app.steps.filter((entry) => /^(showHosts|refreshServerInfo|stopGame|quitApp|message|endSnackbarMessage)/.test(entry)), [
      dialogOpen ? 'refreshServerInfo' : 'showHosts', 'message until the answer, at most 120 s: Quitting the app on %1$s...', 'quitApp 120 s',
      'endSnackbarMessage: Quitting the app on %1$s...',
      'message: %1$s shuts down in about %2$s seconds. To cancel, close the command prompt window on the PC.'], name);
    assert.equal(app.errors().length, 1, name);
    assert.match(app.errors()[0], dialogOpen ? /Error: leaveStreamView failed: Error: refreshServerInfo is broken/ :
      /Error: showHosts failed: Error: showHosts is broken/, name);
  }
});

test('a session of the PC list that launched its app quits it at an end before the command, unless the stream starts once more', () => {
  for (const retried of [true, false]) {
    const app = loadMessages([]);
    const context = app.platform.context;
    context.streamLaunchHost = { hostname: 'GAMING-PC', toString: () => 'GAMING-PC' };
    context.endPcPowerCommand = () => ({ ending: 'quit', mayRetry: true, kind: 'shutdown', host: context.streamLaunchHost });
    context.retryStreamStart = (kind) => {
      app.steps.push('retryStreamStart ' + kind);
      return retried;
    };
    context.stopGame = () => app.steps.push('stopGame');
    app.platform.get('handleMessage')('streamTerminated: -100');
    // Without the start once more, the app is quit (stopGame()) and the message of no video follows as usual
    const end = app.steps.filter((entry) => /^(retryStreamStart|stopGame)/.test(entry));
    assert.deepEqual(end, retried ? ['retryStreamStart noVideo'] : ['retryStreamStart noVideo', 'stopGame'], String(retried));
    assert.equal(app.steps.some((entry) => entry.indexOf('message: No video received') === 0), !retried, String(retried));
    // The stream view goes once (removeStreamView() of leaveStreamView()), or not at all for the start once more
    assert.equal(app.steps.filter((entry) => entry === 'setTvScreenSaver').length, retried ? 0 : 1, String(retried));
  }
});
