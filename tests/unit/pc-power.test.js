'use strict';

// Pins the power sequence of 'Shut down or restart the PC…' (wasm/platform/menus.js, since 2.3.2), which the Stream
// Menu and the menu of a PC in the PC list share: Windows key + R, 2 s later the command as text (sendText() of the
// module, independent of the keyboard layout of the PC), 0.5 s later Enter, with the exact key events; nothing before the
// waits, nothing into another stream, nothing after the stream ended, Esc to close Run when the sequence stops after
// Windows key + R, and RETURN that cancels. Since 2.3.10 the command waits 90 s on the PC, the input stays away from the
// PC after Enter, the TV ends the stream 1 s after Enter, and its end (endPcPowerCommand()) quits the app on the PC once
// with the messages of when the PC goes off (quitAppForPcPower()), keeps every stream from that PC until it should be
// off (refuseStreamBeforePcPowerOff()), and asks once after a shutdown whether it is still on (checkPcStillOn()), not
// after Wake PC for it (forgetPcStillOnCheck()). The diagnostic log gets the steps, never the command. The app that a
// session of the PC list streams (choosePcPowerApp() in index.js). menus.js runs here with a clock of the test and a
// stub of the module; tests/browser/stream-menu-panels.test.js and pc-power.test.js run it in the page.

const test = require('node:test');
const assert = require('node:assert/strict');
const { INDEX_SCRIPTS, loadPlatformScripts, plain } = require('./helpers/platform-loader');

// A clock of the test for setTimeout(), clearTimeout() and performance.now(): advance() runs the timers that are due, in
// the order of their times
function createClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + (Number(ms) || 0), fn });
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let next = null;
        timers.forEach((timer, id) => {
          if (timer.at <= end && (!next || timer.at < next.timer.at)) {
            next = { id, timer };
          }
        });
        if (!next) {
          break;
        }
        timers.delete(next.id);
        now = next.timer.at;
        next.timer.fn();
      }
      now = end;
    },
    pending: () => timers.size,
  };
}

// The key events of the module as 'key <code in hex>,<action>,<modifiers>'
const WIN_R = ['key 805b,3,8', 'key 8052,3,8', 'key 8052,4,8', 'key 805b,4,0'];
const ENTER = ['key 800d,3,0', 'key 800d,4,0'];
const ESC = ['key 801b,3,0', 'key 801b,4,0'];
// The commands as the module gets them as text: the PC waits 90 s in a window of the command prompt, then goes off
const SHUTDOWN_TEXT = 'text cmd /c timeout /t 90 /nobreak >nul & shutdown /s /t 0';
const RESTART_TEXT = 'text cmd /c timeout /t 90 /nobreak >nul & shutdown /r /t 0';
// The countdowns of GAMING-PC, which show until Enter
const COUNTDOWN = {
  shutdown: 'GAMING-PC quits the app and shuts down in 90 seconds. To cancel (e.g. on the lock screen): RETURN or RED',
  restart: 'GAMING-PC quits the app and restarts in 90 seconds. To cancel (e.g. on the lock screen): RETURN or RED',
};

// Settle the pending promise callbacks
const tick = () => new Promise((resolve) => setImmediate(resolve));

// Load menus.js and remote_controller.js with a running stream (launch 5 of GAMING-PC), the clock, a module stub that
// records its calls with their times, the snackbar messages (with the timeout of snackbarLogFor() and
// snackbarLogUntilAnswer(), which marks its own), the times at which the message that shows was ended (dismissSnackbar()
// of index.js), and the messages that endSnackbarMessage() ended alone (ended). options.video is the video element of
// the page, options.host the host of the stream. hosts holds the PCs that getHostByUid() of index.js finds, by unique ID.
function loadPower(options) {
  const opts = options || {};
  const clock = createClock();
  const calls = [];
  const messages = [];
  const dismissals = [];
  const ended = [];
  const state = { textAnswer: 0 };
  const hosts = {};
  const record = (text) => calls.push({ at: clock.now(), text });
  const translate = (key, args) => args.reduce((text, arg, index) => text.replace('%' + (index + 1) + '$s', arg), key);
  const doc = {
    visibilityState: 'visible',
    pointerLockElement: null,
    getElementById: (id) => (id === 'wasm_module' ? opts.video || null : null),
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const platform = loadPlatformScripts(['wasm/platform/menus.js', 'wasm/platform/remote_controller.js'], {
    globals: {
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      performance: { now: clock.now },
      TextEncoder,
      document: doc,
      Module: {
        sendKeyboardEvent: (code, action, modifiers) => record('key ' + code.toString(16) + ',' + action + ',' + modifiers),
        sendText: (text) => {
          record('text ' + text);
          return state.textAnswer;
        },
        setStreamMenuOpen: (open) => record('paused ' + open),
        stopStream: () => record('stopStream'),
      },
      isInGame: true,
      wasmSessionStarted: true,
      isStreamConnected: true,
      streamLaunchId: 5,
      streamLaunchHost: opts.host || { hostname: 'GAMING-PC' },
      api: null,
      t: (key, ...args) => translate(key, args),
      snackbarLog: (key, ...args) => messages.push({ at: clock.now(), text: translate(key, args) }),
      snackbarLogLong: (key, ...args) => messages.push({ at: clock.now(), long: true, text: translate(key, args) }),
      snackbarLogFor: (timeout, key, ...args) => messages.push({ at: clock.now(), timeout, text: translate(key, args) }),
      snackbarLogUntilAnswer: (timeout, key, ...args) => {
        const message = { at: clock.now(), timeout, untilAnswer: true, text: translate(key, args) };
        messages.push(message);
        return message;
      },
      dismissSnackbar: () => dismissals.push(clock.now()),
      endSnackbarMessage: (message) => ended.push({ at: clock.now(), text: message.text }),
      cancelStreamLaunch: () => record('cancelStreamLaunch'),
      QUIT_APP_TIMEOUT_MS: 30000,
      getHostByUid: (uid) => hosts[uid],
    },
  });
  const ctx = platform.context;
  return {
    platform, ctx, clock, calls, messages, dismissals, ended, state, doc, hosts,
    // The calls without their times, and those since a time
    sent: (since) => calls.filter((call) => call.at >= (since || 0)).map((call) => call.text),
    keysAndText: () => calls.filter((call) => /^(key|text) /.test(call.text)).map((call) => call.text),
    log: () => platform.consoleMessages.map((entry) => entry.text).join('\n'),
    // The stream ends as the module reports it (handleMessage() in messages.js): the flags first, then the command
    endStream: (code) => {
      ctx.isInGame = false;
      ctx.wasmSessionStarted = false;
      ctx.isStreamConnected = false;
      ctx.streamLaunchId++;
      return plain(ctx.endPcPowerCommand(code));
    },
    // The texts of the messages since a time
    texts: (since) => messages.filter((message) => message.at >= (since || 0)).map((message) => message.text),
  };
}

// A PC of the test with a unique ID, whose quitApp() records its limit and waits for the test (quits), and whose
// refreshServerInfo() is counted and answers as refreshAnswer says ('ok' or 'fail')
function makeHost(uid, name) {
  const host = {
    serverUid: uid, hostname: name || 'GAMING-PC', address: '10.0.0.' + uid.length, quits: [], refreshes: 0, refreshAnswer: 'ok',
    quitApp(limitMs) {
      return new Promise((resolve, reject) => host.quits.push({ limitMs, resolve, reject }));
    },
    refreshServerInfo() {
      host.refreshes++;
      return host.refreshAnswer === 'ok' ? Promise.resolve(true) : Promise.reject(-1);
    },
  };
  return host;
}

// A command of the Stream Menu that was sent (Enter at 2800 ms), whose stream the TV ended 1 s later: the end of the
// stream, which the app list hands to quitAppForPcPower() (leaveStreamViewToHosts() in messages.js)
function sendAndEnd(power, kind) {
  power.ctx.confirmStreamMenuPower(kind);
  power.clock.advance(3800);
  assert.equal(power.sent(3800).filter((text) => text === 'stopStream').length, 1);
  return power.endStream(0);
}

test('the function keys F1 to F12 of the Stream Menu are one key each, the virtual-key codes 0x70 to 0x7B, pressed and released', () => {
  const power = loadPower();
  const keys = plain(power.platform.get('STREAM_FUNCTION_KEYS'));
  assert.deepEqual(Object.keys(keys), Array.from({ length: 12 }, (value, index) => 'streamMenuKeyF' + (index + 1)));
  Object.keys(keys).forEach((id, index) => {
    assert.deepEqual(keys[id], [0x70 + index], id);
    assert.deepEqual(plain(power.ctx.buildKeyComboEvents(keys[id])), [
      { keyCode: 0x70 + index, action: 0x03, modifiers: 0 },
      { keyCode: 0x70 + index, action: 0x04, modifiers: 0 },
    ], id);
  });
  power.ctx.sendKeyComboToHost(keys.streamMenuKeyF11);
  assert.deepEqual(power.sent(), ['key 807a,3,0', 'key 807a,4,0']);
  // The panels and their entries
  // 'Quit app on the PC' asks first in a panel of its own since 2.3.5 (the question of the app list)
  assert.deepEqual(plain(power.platform.get('STREAM_MENU_PANELS')), { streamMenuShortcuts: 'streamShortcutsPanel', streamMenuFKeys: 'streamFKeysPanel',
    streamMenuPower: 'streamPowerPanel', streamMenuQuit: 'streamQuitPanel' });
  assert.equal(power.platform.get('STREAM_FUNCTION_KEY_COLUMNS'), 4);
});

test('the power commands wait 90 s in a command prompt, then shut down or restart without /f, which the text check lets through', () => {
  const power = loadPower();
  assert.equal(power.platform.get('PC_POWER_DELAY_S'), 90);
  assert.deepEqual(plain(power.platform.get('PC_POWER_COMMANDS')), {
    shutdown: 'cmd /c timeout /t 90 /nobreak >nul & shutdown /s /t 0',
    restart: 'cmd /c timeout /t 90 /nobreak >nul & shutdown /r /t 0',
  });
  Object.values(plain(power.platform.get('PC_POWER_COMMANDS'))).forEach((command) => {
    // '&' and '>' go to the PC as they are: the check refuses only control characters, malformed text and more than
    // 1024 bytes, and the module escapes nothing
    assert.equal(power.ctx.checkStreamText(command), 0, command);
    assert.equal(Buffer.byteLength(command, 'utf8'), 53, command);
    // shutdown /t 90 would wait as well, but a time above 0 implies /f, which closes apps with unsaved work unasked
    assert.ok(command.indexOf('/f') < 0, command);
    assert.match(command, /& shutdown \/[sr] \/t 0$/);
  });
  // The waits, which the browser tests may shorten; the hint after 30 s and the end within 120 s are gone since 2.3.10
  assert.deepEqual([power.ctx.PC_POWER_MENU_DELAY_MS, power.ctx.PC_POWER_LIST_DELAY_MS, power.ctx.PC_POWER_PICTURE_WAIT_MS,
    power.ctx.PC_POWER_TYPE_DELAY_MS, power.ctx.PC_POWER_ENTER_DELAY_MS, power.ctx.PC_POWER_QUIT_DELAY_MS,
    power.ctx.PC_POWER_OFF_GRACE_MS, power.ctx.PC_POWER_STILL_ON_CHECK_MS],
  [300, 5000, 10000, 2000, 500, 1000, 30000, 60000]);
  assert.equal(power.ctx.PC_POWER_HINT_MS, undefined);
  assert.equal(power.ctx.PC_POWER_END_MS, undefined);
  assert.equal(power.ctx.showPcPowerHint, undefined);
});

for (const kind of ['shutdown', 'restart']) {
  test('from the Stream Menu (' + kind + '): the countdown, Windows key + R at 300 ms, the command at 2300 ms, Enter at 2800 ms, the end at 3800 ms', () => {
    const power = loadPower();
    power.ctx.confirmStreamMenuPower(kind);
    // The controllers and the mouse stay away from the PC until the end of the stream
    assert.deepEqual(power.sent(), ['paused true']);
    // The countdown shows at once, in place of the message that shows, until Enter
    assert.deepEqual(power.messages, [{ at: 0, timeout: 2800, text: COUNTDOWN[kind] }]);
    assert.deepEqual(power.dismissals, [0]);
    assert.equal(power.ctx.isPcPowerSequenceRunning(), true);
    power.clock.advance(299);
    assert.deepEqual(power.keysAndText(), []);
    power.clock.advance(1);
    assert.deepEqual(power.calls.filter((call) => call.at === 300).map((call) => call.text), WIN_R);
    power.clock.advance(1999);
    assert.deepEqual(power.keysAndText(), WIN_R);
    power.clock.advance(1);
    assert.deepEqual(power.calls.filter((call) => call.at === 2300).map((call) => call.text),
      [kind === 'restart' ? RESTART_TEXT : SHUTDOWN_TEXT]);
    power.clock.advance(499);
    assert.equal(power.keysAndText().length, 5);
    power.clock.advance(1);
    // Enter, and the input stays away from the PC: a key could close the window of the command prompt
    assert.deepEqual(power.calls.filter((call) => call.at === 2800).map((call) => call.text), ENTER);
    assert.equal(power.messages[1].text, kind === 'restart' ? 'Restart command sent to the PC' : 'Shutdown command sent to the PC');
    assert.equal(power.messages[1].at, 2800);
    // The countdown ends before it, so that the message shows at once
    assert.deepEqual(power.dismissals, [0, 2800]);
    assert.equal(power.ctx.isPcPowerSequenceRunning(), false);
    assert.equal(power.ctx.isPcPowerCommandSent(), true);
    assert.equal(power.ctx.pcPowerCommand.sentAt, 2800);
    // 1 s later the TV ends the stream as RED does, whose end quits the app on the PC
    power.clock.advance(999);
    assert.ok(!power.sent().includes('stopStream'));
    power.clock.advance(1);
    assert.deepEqual(power.calls.filter((call) => call.at === 3800).map((call) => call.text), ['stopStream']);
    assert.equal(power.ctx.pcPowerCommand.stoppedByTv, true);
    assert.deepEqual(power.endStream(0), { ending: 'off', kind, host: { hostname: 'GAMING-PC' }, sentAt: 2800 });
    // The input comes back only once the stream is gone
    assert.deepEqual(power.sent(3800), ['stopStream', 'paused false']);
    assert.equal(power.ctx.isPcPowerCommandSent(), false);
    // The diagnostic log has the steps and never the command
    const log = power.log();
    ['Windows key + R sent', 'answer to the command: 0', 'Enter sent', 'ending the stream, so that the app on the PC is quit before the PC goes off',
      'ended by the TV): back to the PC list, the app on the PC is quit'].forEach((line) => assert.ok(log.indexOf(line) >= 0, line));
    assert.ok(log.indexOf('shutdown /') < 0 && log.indexOf('timeout /t') < 0, log);
    assert.ok(log.indexOf('PC power (' + kind + ', from the Stream Menu)') >= 0, log);
  });
}

test('from the PC list: the countdown starts once the video plays, or 10 s after the connection at the latest, and lasts 5 s', () => {
  const listeners = {};
  const video = {
    focus() {},
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    removeEventListener: (type, fn) => {
      if (listeners[type] === fn) {
        delete listeners[type];
      }
    },
  };
  const power = loadPower({ video });
  power.ctx.armPcPowerCommand({ kind: 'shutdown', launchedApp: true });
  assert.deepEqual(Object.keys(listeners).sort(), ['playing', 'timeupdate']);
  assert.equal(power.ctx.isPcPowerSequenceRunning(), true);
  // No picture yet: no countdown and nothing sent
  power.clock.advance(3000);
  assert.deepEqual(power.messages, []);
  assert.deepEqual(power.keysAndText(), []);
  // The video plays: the countdown starts, Windows key + R 5 s later, the command 2 s after it, Enter 0.5 s after that
  listeners.timeupdate({ type: 'timeupdate' });
  assert.deepEqual(Object.keys(listeners), []);
  // It lasts until Enter, 7.5 s from now
  assert.deepEqual(power.messages, [{ at: 3000, timeout: 7500, text: COUNTDOWN.shutdown }]);
  power.clock.advance(4999);
  assert.deepEqual(power.keysAndText(), []);
  power.clock.advance(1);
  assert.deepEqual(power.keysAndText(), WIN_R);
  power.clock.advance(2000);
  assert.deepEqual(power.keysAndText(), WIN_R.concat([SHUTDOWN_TEXT]));
  power.clock.advance(500);
  assert.deepEqual(power.keysAndText(), WIN_R.concat([SHUTDOWN_TEXT]).concat(ENTER));
  assert.equal(power.calls.find((call) => call.text === 'key 800d,3,0').at, 10500);
  assert.ok(power.log().indexOf('PC power (shutdown, from the PC list): the picture shows (the video plays (timeupdate))') >= 0);
  // The TV ends the stream of the session 1 s after Enter, whatever app it launched or resumed
  power.clock.advance(1000);
  assert.deepEqual(power.calls.filter((call) => call.at === 11500).map((call) => call.text), ['stopStream']);
  assert.deepEqual(power.endStream(0), { ending: 'off', kind: 'shutdown', host: { hostname: 'GAMING-PC' }, sentAt: 10500 });

  // Without an answer of the video, the countdown starts after PC_POWER_PICTURE_WAIT_MS
  const quiet = loadPower();
  quiet.ctx.armPcPowerCommand({ kind: 'restart', launchedApp: false });
  quiet.clock.advance(9999);
  assert.deepEqual(quiet.messages, []);
  quiet.clock.advance(1);
  assert.deepEqual(quiet.messages.map((message) => message.text), [COUNTDOWN.restart]);
  quiet.clock.advance(5000);
  assert.deepEqual(quiet.keysAndText(), WIN_R);
  quiet.clock.advance(2500);
  assert.deepEqual(quiet.keysAndText(), WIN_R.concat([RESTART_TEXT]).concat(ENTER));
  quiet.clock.advance(1000);
  assert.deepEqual(quiet.calls.filter((call) => call.at === 18500).map((call) => call.text), ['stopStream']);
  // A session that resumed the running app ends after Enter as one that launched the Desktop app
  assert.deepEqual(quiet.endStream(0), { ending: 'off', kind: 'restart', host: { hostname: 'GAMING-PC' }, sentAt: 17500 });
});

test('a command the module couldn\'t queue sends no Enter and closes Run; a stream that is gone gets no message', () => {
  const power = loadPower();
  power.state.textAnswer = -5;
  power.ctx.confirmStreamMenuPower('shutdown');
  power.clock.advance(2300);
  assert.deepEqual(power.keysAndText(), WIN_R.concat([SHUTDOWN_TEXT]));
  assert.equal(power.messages[1].text, 'The command couldn\'t be sent to the PC. Try again.');
  // The countdown ended before it
  assert.deepEqual(power.dismissals, [0, 2300]);
  power.clock.advance(500);
  // Run is closed with Esc 500 ms later, the input of the PC comes back, and Enter never follows, nor the end of the stream
  assert.deepEqual(power.sent(2300), [SHUTDOWN_TEXT, ...ESC, 'paused false']);
  power.clock.advance(60000);
  assert.ok(!power.keysAndText().includes(ENTER[0]));
  assert.ok(!power.sent().includes('stopStream'));
  assert.equal(power.messages.length, 2);
  assert.equal(power.ctx.isPcPowerSequenceRunning(), false);
  assert.equal(power.ctx.isPcPowerCommandSent(), false);

  // -1: no stream (it stops): no Enter, no message, no Esc into a stream that is gone
  const gone = loadPower();
  gone.state.textAnswer = -1;
  gone.ctx.confirmStreamMenuPower('shutdown');
  gone.clock.advance(2300);
  gone.ctx.isInGame = false;
  gone.clock.advance(60000);
  assert.deepEqual(gone.keysAndText(), WIN_R.concat([SHUTDOWN_TEXT]));
  assert.equal(gone.messages.length, 1);
});

for (const [step, at] of [['run', 299], ['type', 2299], ['enter', 2799]]) {
  test('a stream that ended before the step "' + step + '" gets nothing more, also when another stream runs by then', () => {
    for (const nextStream of [false, true]) {
      const power = loadPower();
      power.ctx.confirmStreamMenuPower('shutdown');
      power.clock.advance(at);
      const before = power.keysAndText();
      // The stream ends (its launch number changes), and maybe the next one runs already
      power.ctx.isInGame = false;
      power.ctx.streamLaunchId++;
      if (nextStream) {
        power.ctx.isInGame = true;
        power.ctx.streamLaunchId++;
      }
      power.clock.advance(60000);
      assert.deepEqual(power.keysAndText(), before, step + (nextStream ? ' with a next stream' : ''));
      assert.ok(power.log().indexOf('stopped before ' + step + ', since the stream ended') >= 0, power.log());
      assert.equal(power.ctx.isPcPowerSequenceRunning(), false);
    }
  });
}

test('the TV ends the stream during the sequence (RED, the background): Run is closed with Esc before the stream stops, nothing follows', () => {
  for (const at of [1000, 2500]) {
    const power = loadPower();
    power.ctx.confirmStreamMenuPower('shutdown');
    power.clock.advance(at);
    const before = power.keysAndText();
    // RED (endStartingOrRunningStream() of remote_controller.js)
    power.ctx.endStartingOrRunningStream();
    assert.deepEqual(power.sent(at), [...ESC, 'paused false', 'stopStream'], 'RED at ' + at);
    // The countdown, which is no longer true, ends at once
    assert.deepEqual(power.dismissals, [0, at], 'RED at ' + at);
    assert.equal(power.endStream(0), null, 'not sent: an ordinary end');
    power.clock.advance(60000);
    assert.deepEqual(power.keysAndText(), before.concat(ESC));
    assert.equal(power.ctx.pcPowerCommand, null);
  }
  // Before Windows key + R there is no Run to close
  const early = loadPower();
  early.ctx.confirmStreamMenuPower('shutdown');
  early.clock.advance(100);
  early.ctx.endStartingOrRunningStream();
  assert.deepEqual(early.sent(100), ['paused false', 'stopStream']);

  // Moonlight goes to the background after Windows key + R: the next step stops and closes Run in the stream that still
  // runs, until the background stop ends it. The stream that goes on gets the focus back, which the Stream Menu took, so
  // that the remote reaches it when Moonlight shows again.
  const focused = [];
  const hidden = loadPower({ video: { focus: () => focused.push('wasm_module'), dispatchEvent() {} } });
  hidden.ctx.confirmStreamMenuPower('shutdown');
  hidden.clock.advance(1000);
  hidden.doc.visibilityState = 'hidden';
  hidden.clock.advance(1300);
  assert.deepEqual(hidden.keysAndText(), WIN_R.concat(ESC));
  assert.ok(hidden.log().indexOf('stopped before type, since Moonlight is in the background') >= 0);
  assert.deepEqual(hidden.sent(2300), [...ESC, 'paused false']);
  assert.deepEqual(focused, ['wasm_module']);
  assert.deepEqual(hidden.dismissals, [0, 2300]);
  hidden.clock.advance(60000);
  assert.deepEqual(hidden.keysAndText(), WIN_R.concat(ESC));

  // The stream ended before a step: nothing gets the focus
  const endedFocus = [];
  const ended = loadPower({ video: { focus: () => endedFocus.push('wasm_module'), dispatchEvent() {} } });
  ended.ctx.confirmStreamMenuPower('shutdown');
  ended.clock.advance(1000);
  ended.ctx.isInGame = false;
  ended.clock.advance(1300);
  assert.deepEqual(endedFocus, []);

  // A refused text (-5) whose Esc still waits when the TV ends the stream: Run is closed at once, before the stream stops
  const refused = loadPower();
  refused.state.textAnswer = -5;
  refused.ctx.confirmStreamMenuPower('shutdown');
  refused.clock.advance(2400);
  refused.ctx.endStartingOrRunningStream();
  assert.deepEqual(refused.sent(2400), [...ESC, 'paused false', 'stopStream']);
  refused.clock.advance(60000);
  assert.deepEqual(refused.keysAndText(), WIN_R.concat([SHUTDOWN_TEXT]).concat(ESC), 'one Esc');
});

test('RETURN cancels a sequence of the Stream Menu (the stream goes on) and ends the stream of a session of the PC list', () => {
  const remoteReturn = (power, repeat) => power.ctx.remoteControllerHandler({ keyCode: 10009, key: 'XF86Back', repeat: !!repeat, preventDefault() {} });
  const power = loadPower();
  power.ctx.tvKey = { KEY_LEFT: 37, KEY_DOWN: 40, KEY_RETURN: 10009 };
  power.ctx.confirmStreamMenuPower('shutdown');
  power.clock.advance(1000);
  remoteReturn(power);
  assert.deepEqual(power.sent(1000), [...ESC, 'paused false']);
  assert.equal(power.messages[power.messages.length - 1].text, 'Cancelled');
  // The countdown ends at once, so that 'Cancelled' shows in its place
  assert.deepEqual(power.dismissals, [0, 1000]);
  assert.equal(power.ctx.pcPowerCommand, null);
  power.clock.advance(60000);
  assert.deepEqual(power.keysAndText(), WIN_R.concat(ESC), 'no text and no Enter');
  assert.ok(!power.sent().includes('stopStream'));

  // From the PC list, RETURN ends the stream of the session (its auto-repeat goes no further)
  const list = loadPower();
  list.ctx.tvKey = { KEY_LEFT: 37, KEY_DOWN: 40, KEY_RETURN: 10009 };
  list.ctx.armPcPowerCommand({ kind: 'shutdown', launchedApp: true });
  list.clock.advance(12000);
  remoteReturn(list);
  assert.deepEqual(list.sent(12000), ['paused false', 'stopStream']);
  // The countdown of the fallback at 10 s ends at once
  assert.deepEqual(list.dismissals, [10000, 12000]);
  assert.equal(list.platform.get('returnCancelledStart'), true);
  assert.deepEqual(list.endStream(0), { ending: 'quit', mayRetry: false, kind: 'shutdown', host: { hostname: 'GAMING-PC' } });

  // After Enter RETURN has nothing left to cancel, from either menu: no Esc, no message, the stream ends 1 s after Enter
  for (const origin of ['menu', 'list']) {
    const sent = loadPower();
    sent.ctx.tvKey = { KEY_LEFT: 37, KEY_DOWN: 40, KEY_RETURN: 10009 };
    sent.ctx.Navigation = { back: () => sent.calls.push({ at: sent.clock.now(), text: 'back' }) };
    let enterAt = 2800;
    if (origin === 'menu') {
      sent.ctx.confirmStreamMenuPower('shutdown');
    } else {
      sent.ctx.armPcPowerCommand({ kind: 'shutdown', launchedApp: true });
      enterAt = 17500;
    }
    sent.clock.advance(enterAt + 500);
    const messages = sent.messages.length;
    remoteReturn(sent);
    remoteReturn(sent, true);
    assert.deepEqual(sent.sent(enterAt + 500), [], origin);
    assert.equal(sent.messages.length, messages, origin);
    assert.equal(sent.ctx.isPcPowerCommandSent(), true, origin);
    sent.clock.advance(500);
    assert.deepEqual(sent.sent(enterAt + 500), ['stopStream'], origin);
  }
});

test('a second confirmation while a sequence runs or after Enter sends nothing more and leaves the input away from the PC', () => {
  const power = loadPower();
  power.ctx.confirmStreamMenuPower('shutdown');
  power.clock.advance(1000);
  power.ctx.confirmStreamMenuPower('restart');
  power.clock.advance(1900);
  // After Enter, until the end of the stream
  power.ctx.confirmStreamMenuPower('restart');
  assert.equal(power.ctx.startPcPowerCommand('restart', 'menu', false, false), null);
  power.clock.advance(60000);
  assert.deepEqual(power.keysAndText(), WIN_R.concat([SHUTDOWN_TEXT]).concat(ENTER));
  assert.deepEqual(power.sent().filter((text) => /^(paused|stopStream)/.test(text)), ['paused true', 'stopStream']);
  assert.equal(power.ctx.pcPowerCommand.kind, 'shutdown');
  assert.ok(power.log().indexOf('Not starting the restart command without a running stream or while one is sent.') >= 0);
  // The Stream Menu doesn't open after Enter either
  power.ctx.$ = () => ({ length: 0 });
  power.ctx.isStreamMenuOpen = false;
  power.ctx.isInGame = true;
  power.ctx.openStreamMenu();
  assert.equal(power.ctx.isStreamMenuOpen, false);
  assert.ok(power.log().indexOf('Not opening the Stream Menu while the power command is sent.') >= 0);
});

test('RED or the PC in the second after Enter end the stream once, and the end of the TV doesn\'t follow', () => {
  for (const by of ['tv', 'pc']) {
    for (const kind of ['shutdown', 'restart']) {
      const power = loadPower();
      power.ctx.confirmStreamMenuPower(kind);
      power.clock.advance(3300);
      if (by === 'tv') {
        // RED (endStartingOrRunningStream() of remote_controller.js): no Esc after Enter, Run ran the command already
        power.ctx.endStartingOrRunningStream();
        assert.deepEqual(power.sent(3300), ['stopStream'], by + ' ' + kind);
        // The module reports the end later in the page (tests/browser), so the timer of the end comes first here
        power.clock.advance(600);
      }
      const end = power.endStream(by === 'tv' ? 0 : -1);
      assert.deepEqual(end, { ending: 'off', kind, host: { hostname: 'GAMING-PC' }, sentAt: 2800 }, by + ' ' + kind);
      power.clock.advance(60000);
      assert.equal(power.sent().filter((text) => text === 'stopStream').length, by === 'tv' ? 1 : 0, by + ' ' + kind);
      assert.ok(power.log().indexOf('ended by the ' + by.toUpperCase() + '): back to the PC list') >= 0, power.log());
    }
  }
});

test('any end of the stream after Enter is the end \'off\', whoever ends it and with whatever code', () => {
  // [what ends it, ms after Enter, code]: the TV 1 s after Enter, RED or the background before, the PC itself, also with
  // an error of the video player of the TV
  const cases = [
    ['tv', 1000, 0],
    ['tv', 300, 0],
    ['pc', 100, 0],
    ['pc', 500, -1],
    ['pc', 900, -102],
    ['pc', 200, -200],
    ['pc', 200, -201],
  ];
  for (const [by, ms, code] of cases) {
    for (const kind of ['shutdown', 'restart']) {
      const power = loadPower();
      power.ctx.confirmStreamMenuPower(kind);
      power.clock.advance(2800 + ms);
      if (by === 'tv' && ms < 1000) {
        power.ctx.stopPcPowerCommandForTvStop();
      }
      const end = power.endStream(code);
      const name = [by, ms + ' ms', code, kind].join(' ');
      assert.deepEqual(end, { ending: 'off', kind, host: { hostname: 'GAMING-PC' }, sentAt: 2800 }, name);
      assert.equal(power.ctx.pcPowerCommand, null, name + ': no command goes into the next stream');
      // Only the check of a shutdown whether the PC is still on waits (checkPcStillOn())
      assert.equal(power.clock.pending(), kind === 'shutdown' ? 1 : 0, name + ': no other timer is left');
      assert.ok(power.log().indexOf('ended by the ' + by.toUpperCase() + '): back to the PC list') >= 0, power.log());
    }
  }
  // No command: nothing to say
  assert.equal(loadPower().endStream(0), null);
  // A command that wasn't sent: a session of the PC list that launched its app quits it again, unless the stream starts
  // once more (no video, a held start), and keeps its request for that start
  const list = loadPower();
  list.ctx.streamPcPower = { kind: 'shutdown', launchedApp: true };
  list.ctx.armPcPowerCommand({ kind: 'shutdown', launchedApp: true });
  assert.deepEqual(list.endStream(-100), { ending: 'quit', mayRetry: true, kind: 'shutdown', host: { hostname: 'GAMING-PC' } });
  assert.deepEqual(plain(list.ctx.streamPcPower), { kind: 'shutdown', launchedApp: true });
  const listEnd = loadPower();
  listEnd.ctx.streamPcPower = { kind: 'shutdown', launchedApp: true };
  listEnd.ctx.armPcPowerCommand({ kind: 'shutdown', launchedApp: true });
  assert.deepEqual(listEnd.endStream(0), { ending: 'quit', mayRetry: false, kind: 'shutdown', host: { hostname: 'GAMING-PC' } });
  assert.equal(listEnd.ctx.streamPcPower, null);
  // One that resumed the running app leaves it running, and one of the Stream Menu ends as usual
  const resumed = loadPower();
  resumed.ctx.armPcPowerCommand({ kind: 'shutdown', launchedApp: false });
  assert.equal(resumed.endStream(0), null);
  const menu = loadPower();
  menu.ctx.confirmStreamMenuPower('shutdown');
  menu.clock.advance(1000);
  assert.equal(menu.endStream(-1), null);
});

test('a reconnect for new settings keeps a command that was sent, whose end goes to the PC list, and drops one that stopped', () => {
  const power = loadPower();
  power.ctx.confirmStreamMenuPower('shutdown');
  power.clock.advance(2800 + 500);
  assert.equal(power.ctx.cancelPcPowerCommand('dropped for a reconnect with new settings'), false);
  assert.ok(power.log().indexOf('kept, since it was sent (dropped for a reconnect with new settings)') >= 0, power.log());
  // No Esc after Enter, and the stream still ends 1 s after Enter
  power.clock.advance(500);
  assert.deepEqual(power.keysAndText(), WIN_R.concat([SHUTDOWN_TEXT]).concat(ENTER));
  assert.deepEqual(power.sent(3300), ['stopStream']);
  assert.deepEqual(power.endStream(0), { ending: 'off', kind: 'shutdown', host: { hostname: 'GAMING-PC' }, sentAt: 2800 });

  // A text that the module refused before Enter: the reconnect drops the command, and its end is an ordinary one
  const refused = loadPower();
  refused.state.textAnswer = -5;
  refused.ctx.confirmStreamMenuPower('shutdown');
  refused.clock.advance(2300 + 500);
  assert.equal(refused.ctx.cancelPcPowerCommand('dropped for a reconnect with new settings'), true);
  assert.equal(refused.endStream(0), null);
  assert.deepEqual(refused.keysAndText(), WIN_R.concat([SHUTDOWN_TEXT]).concat(ESC));
});

test('the module input stays paused from the confirmation until the end of the stream, and no command starts without a running stream', () => {
  const power = loadPower();
  power.ctx.confirmStreamMenuPower('shutdown');
  power.clock.advance(2800);
  assert.deepEqual(power.sent().filter((text) => text.indexOf('paused') === 0), ['paused true']);
  power.clock.advance(1000);
  power.endStream(0);
  assert.deepEqual(power.sent().filter((text) => /^(paused|stopStream)/.test(text)), ['paused true', 'stopStream', 'paused false']);
  assert.equal(power.calls.find((call) => call.text === 'paused false').at, 3800);

  const none = loadPower();
  none.ctx.isStreamConnected = false;
  none.ctx.confirmStreamMenuPower('shutdown');
  none.clock.advance(60000);
  assert.deepEqual(none.keysAndText(), []);
  assert.equal(none.ctx.pcPowerCommand, null);
  assert.deepEqual(none.messages, []);
});

test('from the PC list, a picture that shows while Moonlight is hidden starts no countdown, and nothing is typed', () => {
  const power = loadPower();
  power.ctx.armPcPowerCommand({ kind: 'shutdown', launchedApp: true });
  power.clock.advance(3000);
  power.doc.visibilityState = 'hidden';
  // The longest wait for the picture ends while hidden
  power.clock.advance(7000);
  assert.deepEqual(power.messages, []);
  assert.ok(power.log().indexOf('stopped before the countdown, since Moonlight is in the background') >= 0, power.log());
  power.doc.visibilityState = 'visible';
  power.clock.advance(60000);
  assert.deepEqual(power.keysAndText(), []);
  assert.equal(power.ctx.isPcPowerSequenceRunning(), false);
});

test('a host without a name gets the countdown of the PC itself, never a name put together from another text', () => {
  const power = loadPower({ host: { hostname: '' } });
  power.ctx.confirmStreamMenuPower('shutdown');
  assert.deepEqual(power.messages.map((message) => message.text),
    ['The PC quits the app and shuts down in 90 seconds. To cancel (e.g. on the lock screen): RETURN or RED']);
  const restart = loadPower({ host: {} });
  restart.ctx.confirmStreamMenuPower('restart');
  assert.deepEqual(restart.messages.map((message) => message.text),
    ['The PC quits the app and restarts in 90 seconds. To cancel (e.g. on the lock screen): RETURN or RED']);
});

test('a held RETURN goes back one level, in the Stream Menu and after it, and a held RIGHT that opened a panel doesn\'t move on in it', () => {
  const power = loadPower();
  const steps = [];
  power.ctx.tvKey = { KEY_LEFT: 37, KEY_UP: 38, KEY_RIGHT: 39, KEY_DOWN: 40, KEY_ENTER: 13, KEY_RETURN: 10009 };
  power.ctx.Navigation = { back: () => steps.push('back'), right: () => steps.push('right'), down: () => steps.push('down'), accept: () => steps.push('accept') };
  const key = (keyCode, repeat) => power.ctx.remoteControllerHandler({ keyCode, key: '', repeat: !!repeat, preventDefault() {} });
  power.ctx.isStreamMenuOpen = true;
  // RETURN in a panel: one level back, its auto-repeat goes no further while the menu is open
  key(10009);
  key(10009, true);
  key(10009, true);
  assert.deepEqual(steps, ['back']);
  // Closed (the next RETURN closed it): its auto-repeat goes back no further either, as in every menu since 2.3.5 (the
  // held-key logic of index.js keeps the repeats from the PC)
  power.ctx.isStreamMenuOpen = false;
  key(10009, true);
  assert.deepEqual(steps, ['back']);

  // RIGHT opened a panel (streamMenuPanelKeyHeld): its auto-repeat doesn't move, a new press does
  steps.length = 0;
  power.ctx.isStreamMenuOpen = true;
  power.ctx.streamMenuPanelKeyHeld = true;
  key(39, true);
  key(39, true);
  assert.deepEqual(steps, []);
  key(39);
  key(39, true);
  assert.deepEqual(steps, ['right', 'right']);
  // Any other key pressed anew ends it as well
  power.ctx.streamMenuPanelKeyHeld = true;
  key(13);
  key(40, true);
  assert.deepEqual(steps, ['right', 'right', 'accept', 'down']);
});

test('the end after Enter quits the app once, waiting until 30 s after the PC should be off, and says when it goes off', async () => {
  for (const kind of ['shutdown', 'restart']) {
    const power = loadPower();
    const host = makeHost('uid-1');
    const end = sendAndEnd(power, kind);
    power.ctx.quitAppForPcPower(Object.assign({}, end, { host }), null);
    // One /cancel, which may take until 30 s after the PC should have gone off (Enter at 2.8 s + 90 s + 30 s - 3.8 s)
    assert.deepEqual(host.quits.map((quit) => quit.limitMs), [119000], kind);
    // Its message shows for as long, after the message of the command that may still show, and gives way to a message
    // that comes meanwhile (snackbarLogUntilAnswer() of index.js), e.g. the refusal of a start to the PC
    assert.deepEqual(power.messages.slice(-1), [{ at: 3800, timeout: 119000, untilAnswer: true, text: 'Quitting the app on GAMING-PC...' }], kind);
    const dismissals = power.dismissals.length;
    // Sunshine answers once the undo commands of the app ran, here 21 s later: the PC goes off in about 70 s
    power.clock.advance(21000);
    host.quits[0].resolve(true);
    await tick();
    // The message of the quit ends at once, and only it: dismissSnackbar() would drop the messages that came meanwhile
    assert.deepEqual(power.ended, [{ at: 24800, text: 'Quitting the app on GAMING-PC...' }], kind + ': the message of the quit ends at once');
    assert.equal(power.dismissals.length, dismissals, kind + ': nothing else ends');
    assert.deepEqual(power.messages.slice(-1), [{ at: 24800, long: true, text: kind === 'restart' ?
      'GAMING-PC restarts in about 70 seconds. To cancel, close the command prompt window on the PC.' :
      'GAMING-PC shuts down in about 70 seconds. To cancel, close the command prompt window on the PC.' }], kind);
    assert.ok(power.log().indexOf('quitting the app on GAMING-PC, with up to 119 s for the answer') >= 0, power.log());
    assert.equal(host.quits.length, 1, kind + ': once');
  }
});

test('the message after the quit: in about X seconds, rounded to 5, the app that couldn\'t be quit, and going off now', async () => {
  // [ms from the end of the stream until the answer, whether the app was quit, the message of a shutdown]
  const cases = [
    [30, true, 'GAMING-PC shuts down in about 90 seconds. To cancel, close the command prompt window on the PC.'],
    [6000, true, 'GAMING-PC shuts down in about 85 seconds. To cancel, close the command prompt window on the PC.'],
    // 7.5 s before the PC goes off rounds up to 10 s, 7.499 s down to 5 s, 2.5 s up to 5 s, and 2.499 s down to now
    [89000 - 7500, true, 'GAMING-PC shuts down in about 10 seconds. To cancel, close the command prompt window on the PC.'],
    [89000 - 7499, true, 'GAMING-PC shuts down in about 5 seconds. To cancel, close the command prompt window on the PC.'],
    [89000 - 2500, true, 'GAMING-PC shuts down in about 5 seconds. To cancel, close the command prompt window on the PC.'],
    [89000 - 2499, true, 'GAMING-PC is shutting down.'],
    [95000, true, 'GAMING-PC is shutting down.'],
    // Sunshine refused, the app still runs, or /cancel failed: the PC goes off all the same
    [30, false, 'The app on GAMING-PC couldn\'t be quit. The PC shuts down in about 90 seconds anyway.'],
    [40000, false, 'The app on GAMING-PC couldn\'t be quit. The PC shuts down in about 50 seconds anyway.'],
    [89000 - 2499, false, 'GAMING-PC is shutting down.'],
    // No answer within the limit (the request queue rejects with -1)
    [119000, false, 'GAMING-PC is shutting down.'],
  ];
  for (const [ms, quit, shutdownText] of cases) {
    for (const kind of ['shutdown', 'restart']) {
      const power = loadPower();
      const host = makeHost('uid-1');
      const end = sendAndEnd(power, kind);
      power.ctx.quitAppForPcPower(Object.assign({}, end, { host }), null);
      power.clock.advance(ms);
      if (quit) {
        host.quits[0].resolve(true);
      } else {
        host.quits[0].reject(ms >= 119000 ? -1 : 599);
      }
      await tick();
      const expected = kind === 'shutdown' ? shutdownText : shutdownText.replace('shuts down', 'restarts').replace('is shutting down', 'is restarting');
      assert.equal(power.texts().slice(-1)[0], expected, ms + ' ms ' + quit + ' ' + kind);
      assert.equal(power.messages.slice(-1)[0].long, true);
      if (!quit) {
        assert.ok(power.log().indexOf('Warning: PC power (' + kind + '): the app on GAMING-PC could not be quit') >= 0, power.log());
      }
    }
  }
  // The limit is QUIT_APP_TIMEOUT_MS at least, e.g. for an end that the app saw late
  const late = loadPower();
  const host = makeHost('uid-1');
  late.ctx.quitAppForPcPower({ ending: 'off', kind: 'shutdown', host, sentAt: -200000 }, null);
  assert.deepEqual(host.quits.map((quit) => quit.limitMs), [30000]);
  // Without the host of the command, the host of the stream view; without either, nothing
  const fallback = loadPower();
  const viewHost = makeHost('uid-2', 'OFFICE-PC');
  fallback.ctx.quitAppForPcPower({ ending: 'off', kind: 'restart', host: null, sentAt: 0 }, viewHost);
  assert.equal(viewHost.quits.length, 1);
  assert.equal(fallback.texts().slice(-1)[0], 'Quitting the app on OFFICE-PC...');
  fallback.ctx.quitAppForPcPower({ ending: 'off', kind: 'restart', host: null, sentAt: 0 }, null);
  assert.equal(fallback.messages.length, 1);
});

test('no stream starts to a PC that turns off in a moment, until 30 s after it should be off, and the other PCs are left alone', () => {
  for (const kind of ['shutdown', 'restart']) {
    const host = makeHost('uid-1');
    const power = loadPower({ host });
    const other = makeHost('uid-2', 'OFFICE-PC');
    assert.equal(power.ctx.refuseStreamBeforePcPowerOff(host), false, 'no command yet');
    sendAndEnd(power, kind);
    const before = power.messages.length;
    // The same PC, also as another object with another name or address (the unique ID counts)
    assert.equal(power.ctx.refuseStreamBeforePcPowerOff(host), true, kind);
    assert.equal(power.ctx.refuseStreamBeforePcPowerOff({ serverUid: 'uid-1', hostname: 'GAMING-PC', address: '10.0.0.99' }), true, kind);
    assert.equal(power.ctx.refuseStreamBeforePcPowerOff(other), false, kind + ': another PC');
    assert.deepEqual(power.messages.slice(before).map((message) => [message.long, message.text]), [
      [true, kind === 'restart' ? 'GAMING-PC is about to restart. Start a stream once it is back on.' :
        'GAMING-PC is about to shut down. Start a stream once it is back on.'],
      [true, kind === 'restart' ? 'GAMING-PC is about to restart. Start a stream once it is back on.' :
        'GAMING-PC is about to shut down. Start a stream once it is back on.'],
    ], kind);
    assert.ok(power.log().indexOf('Not starting a stream to GAMING-PC, which ' + (kind === 'restart' ? 'restarts' : 'shuts down') + ' in a moment.') >= 0);
    // Enter at 2.8 s, off at 92.8 s, streams again from 122.8 s
    power.clock.advance(122799 - 3800);
    assert.equal(power.ctx.refuseStreamBeforePcPowerOff(host), true, kind);
    power.clock.advance(1);
    assert.equal(power.ctx.refuseStreamBeforePcPowerOff(host), false, kind);
  }
  // A PC without a unique ID by its address, and else by its name
  assert.equal(loadPower().ctx.pcPowerOffKey({ serverUid: 'uid-1', address: '10.0.0.5', hostname: 'GAMING-PC' }), 'uid:uid-1');
  assert.equal(loadPower().ctx.pcPowerOffKey({ address: '10.0.0.5', hostname: 'GAMING-PC' }), 'address:10.0.0.5');
  assert.equal(loadPower().ctx.pcPowerOffKey({ hostname: 'GAMING-PC' }), 'name:GAMING-PC');
  assert.equal(loadPower().ctx.pcPowerOffKey({}), '');
  assert.equal(loadPower().ctx.pcPowerOffKey(null), '');
});

test('a PC that should have shut down is asked once a minute later whether it is still on, and only an answer says so', async () => {
  // Off at 92.8 s, asked at 152.8 s
  const power = loadPower({ host: makeHost('uid-1') });
  const host = makeHost('uid-1');
  power.hosts['uid-1'] = host;
  sendAndEnd(power, 'shutdown');
  power.clock.advance(152799 - 3800);
  assert.equal(host.refreshes, 0);
  power.clock.advance(1);
  assert.equal(host.refreshes, 1);
  await tick();
  assert.deepEqual(power.messages.slice(-1), [{ at: 152800, long: true,
    text: 'GAMING-PC hasn\'t shut down. If Windows asks about open apps, answer on the PC.' }]);
  // Once, and the PC streams again meanwhile
  power.clock.advance(600000);
  await tick();
  assert.equal(host.refreshes, 1);
  assert.equal(power.clock.pending(), 0);
  assert.equal(power.ctx.refuseStreamBeforePcPowerOff(host), false);

  // A PC that doesn't answer is off, as it should be: no message
  const off = loadPower({ host: makeHost('uid-1') });
  const offHost = makeHost('uid-1');
  offHost.refreshAnswer = 'fail';
  off.hosts['uid-1'] = offHost;
  sendAndEnd(off, 'shutdown');
  const offMessages = off.messages.length;
  off.clock.advance(600000);
  await tick();
  assert.equal(offHost.refreshes, 1);
  assert.equal(off.messages.length, offMessages);
  assert.ok(off.log().indexOf('GAMING-PC no longer answers after its shutdown command') >= 0, off.log());

  // Not after a restart, after which the PC answers again
  const restart = loadPower({ host: makeHost('uid-1') });
  const restartHost = makeHost('uid-1');
  restart.hosts['uid-1'] = restartHost;
  sendAndEnd(restart, 'restart');
  assert.equal(restart.clock.pending(), 0);
  restart.clock.advance(600000);
  await tick();
  assert.equal(restartHost.refreshes, 0);
  assert.ok(restart.texts().every((text) => text.indexOf('hasn\'t') < 0));

  // Not while a stream to that PC runs, also one that starts while the PC is asked; a stream to another PC doesn't count
  for (const streamTo of ['uid-1', 'uid-1 later', 'uid-2']) {
    const busy = loadPower({ host: makeHost('uid-1') });
    const busyHost = makeHost('uid-1');
    busy.hosts['uid-1'] = busyHost;
    sendAndEnd(busy, 'shutdown');
    const streamHost = makeHost(streamTo.split(' ')[0]);
    if (streamTo !== 'uid-1 later') {
      busy.ctx.isInGame = true;
      busy.ctx.streamLaunchHost = streamHost;
    }
    busy.clock.advance(152800 - 3800);
    if (streamTo === 'uid-1 later') {
      busy.ctx.isInGame = true;
      busy.ctx.streamLaunchHost = streamHost;
    }
    await tick();
    const asked = busy.texts().some((text) => text.indexOf('hasn\'t shut down') >= 0);
    assert.equal(busyHost.refreshes, streamTo === 'uid-1' ? 0 : 1, streamTo);
    assert.equal(asked, streamTo === 'uid-2', streamTo);
  }

  // Not for a PC that was deleted meanwhile
  const deleted = loadPower({ host: makeHost('uid-1') });
  sendAndEnd(deleted, 'shutdown');
  deleted.clock.advance(600000);
  await tick();
  assert.ok(deleted.log().indexOf('Not asking whether the PC is still on, since it was deleted.') >= 0, deleted.log());

  // A newer command for the same PC replaces the check of the earlier one
  const again = loadPower({ host: makeHost('uid-1') });
  const againHost = makeHost('uid-1');
  again.hosts['uid-1'] = againHost;
  sendAndEnd(again, 'shutdown');
  again.ctx.isInGame = true;
  again.ctx.wasmSessionStarted = true;
  again.ctx.isStreamConnected = true;
  again.ctx.confirmStreamMenuPower('restart');
  again.clock.advance(3800);
  again.endStream(0);
  again.clock.advance(600000);
  await tick();
  assert.equal(againHost.refreshes, 0, 'the restart replaced the check of the shutdown');
});

test('Wake PC for a PC that should have shut down drops the check whether it is still on, and the start guard stays until its end', async () => {
  // Wake PC for GAMING-PC at 100 s, after it went off at 92.8 s (forgetPcStillOnCheck(), which the Wake PC dialog of
  // index.js calls before its request): the PC answers once it woke, but it isn't asked at 152.8 s and gets no message
  const power = loadPower({ host: makeHost('uid-1') });
  const host = makeHost('uid-1');
  power.hosts['uid-1'] = host;
  sendAndEnd(power, 'shutdown');
  power.clock.advance(100000 - 3800);
  power.ctx.forgetPcStillOnCheck(host);
  assert.equal(power.clock.pending(), 0);
  assert.ok(power.log().indexOf('Not asking whether GAMING-PC is still on, since it was woken.') >= 0, power.log());
  // The start guard stays as it is: no start until 122.8 s, 30 s after the PC should have gone off
  power.clock.advance(122799 - 100000);
  assert.equal(power.ctx.refuseStreamBeforePcPowerOff(host), true);
  power.clock.advance(1);
  assert.equal(power.ctx.refuseStreamBeforePcPowerOff(host), false);
  power.clock.advance(152800 - 122800);
  await tick();
  assert.equal(host.refreshes, 0);
  assert.ok(power.texts().every((text) => text.indexOf('hasn\'t shut down') < 0), power.texts().join('\n'));
  // Once more changes nothing, and the log has the line once
  power.ctx.forgetPcStillOnCheck(host);
  assert.equal(power.log().split('since it was woken').length, 2, power.log());

  // Wake PC for another PC keeps the check of GAMING-PC, which says so when it answers
  const other = loadPower({ host: makeHost('uid-1') });
  const otherHost = makeHost('uid-1');
  other.hosts['uid-1'] = otherHost;
  sendAndEnd(other, 'shutdown');
  other.ctx.forgetPcStillOnCheck(makeHost('uid-2', 'OFFICE-PC'));
  assert.equal(other.clock.pending(), 1);
  other.clock.advance(152800 - 3800);
  assert.equal(otherHost.refreshes, 1);
  await tick();
  assert.deepEqual(other.texts().slice(-1), ['GAMING-PC hasn\'t shut down. If Windows asks about open apps, answer on the PC.']);
  // Once the check ran, Wake PC does nothing
  other.ctx.forgetPcStillOnCheck(otherHost);
  assert.ok(other.log().indexOf('since it was woken') < 0, other.log());

  // After a restart, which has no check, it does nothing, and the start guard stays as it is
  const restart = loadPower({ host: makeHost('uid-1') });
  const restartHost = makeHost('uid-1');
  restart.hosts['uid-1'] = restartHost;
  sendAndEnd(restart, 'restart');
  const noted = plain(restart.ctx.pcPowerOffHosts['uid:uid-1']);
  restart.ctx.forgetPcStillOnCheck(restartHost);
  assert.deepEqual(plain(restart.ctx.pcPowerOffHosts['uid:uid-1']), noted);
  assert.equal(restart.ctx.refuseStreamBeforePcPowerOff(restartHost), true);
  assert.ok(restart.log().indexOf('since it was woken') < 0, restart.log());
  // Nor for a PC without a command
  const none = loadPower();
  none.ctx.forgetPcStillOnCheck(makeHost('uid-1'));
  assert.ok(none.log().indexOf('since it was woken') < 0, none.log());
});

test('choosePcPowerApp(): the app that runs is resumed, else the app named Desktop is launched, never the tiles of Apollo', () => {
  const app = loadPlatformScripts(INDEX_SCRIPTS, { tv: { tv: 's90c', conn: 'wifi' } });
  const choose = (list, currentGame) => plain(app.get('choosePcPowerApp')(list, currentGame));
  const apps = [{ id: 1, title: 'Cyberpunk 2077' }, { id: 2, title: ' desktop ' }, { id: 8, title: 'Steam Big Picture' }];
  assert.deepEqual(choose(apps, 8), { app: { id: 8, title: 'Steam Big Picture' }, launched: false });
  assert.deepEqual(choose(apps, '8'), { app: { id: 8, title: 'Steam Big Picture' }, launched: false });
  assert.deepEqual(choose(apps, 0), { app: { id: 2, title: ' desktop ' }, launched: true });
  // No Desktop app, or an app that runs but isn't in the list
  assert.equal(choose([{ id: 1, title: 'Cyberpunk 2077' }, { id: 3, title: 'Desktop 2' }], 0), null);
  assert.equal(choose(apps, 99), null);
  assert.equal(choose([], 0), null);
  // The Permission Denied tile and the Terminate tile of Apollo and Vibepollo are never streamed
  assert.equal(choose([{ id: 5, title: 'Desktop', uuid: 'E16CBE1B-295D-4632-9A76-EC4180C857D3' }], 0), null);
  assert.equal(choose([{ id: 114514, title: 'Permission Denied' }], 114514), null);
});
