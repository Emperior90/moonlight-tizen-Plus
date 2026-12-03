'use strict';

// Checks the switch 'Prioritize picture on Wi-Fi' of the Video Settings (since 2.3.7; wasm/index.html, index.js,
// navigation.js) in the real page, as audio-qos.test.js does for the sound: it is on for a fresh install and for an
// install of an earlier version, which stored nothing for it (the video QoS that every version asked for on the local
// network); its row is the last control of the Video Settings, after the Ultra low latency mode, with a help text that
// points to the switch of the sound in the Audio Settings, and it stays there with every audio backend, while the Audio
// Settings end with 'Prioritize sound on Wi-Fi' as in 2.3.6; turning it off is stored and loads after a restart; the
// optimal settings button leaves it as it is, and Restore Defaults turns it on and stores that; every start, of a
// launch and of a resume, hands it to the module right before the start request (setNextStreamOptions(), its one
// argument: 1 on, 0 off), with no other call of the module between them, and the start request keeps its 34 arguments;
// the log line of the start names it; a module that refuses the call (e.g. an Embind BindingError of a build without
// it) still gets both start requests, and the failure is logged. What the module does with it is pinned by
// tests/unit/video-qos.test.js and run through the SDP by tests/native/sdp_audio_qos_test.c.

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { openApp, readStorage, reloadApp, startHarness, waitForStorage } = require('./harness');

const TV = { tv: 's90c', conn: 'wifi' };
const LABEL = 'Prioritize picture on Wi-Fi';
// The help text as the row shows it: without the dash that starts its key (refreshUI() in i18n.js)
const HELP = 'On the home network, asks the PC to send the picture with priority (DSCP), as before. Turn it off as a test ' +
  'if frames arrive slowly over Wi-Fi at a high bitrate: the PC then sends the picture like any other data. The sound has ' +
  'its own switch, Prioritize sound on Wi-Fi, in the Audio Settings.';

let harness;
before(async () => {
  harness = await startHarness();
});
after(async () => {
  if (harness) {
    await harness.close();
  }
});

async function openSettings(page) {
  await page.evaluate(() => showSettings());
  await page.waitForFunction(() => $('#settings-list').is(':visible') && !$('#wasmSpinner').is(':visible'));
}

// The row of the switch in the Video Settings, its state, the controls that UP and DOWN move through there, and those
// of the Audio Settings
const videoQosRow = (page) => page.evaluate(() => {
  handleSettingsView('videoSettings');
  const row = document.getElementById('videoQosOption');
  return {
    shown: $(row).is(':visible'), pane: row.parentNode.id, label: row.querySelector('label').textContent.trim(),
    help: row.querySelector('.mdl-list__item-text-body').textContent.trim(),
    on: document.getElementById('videoQosSwitch').checked, items: Views.VideoSettings.view.func(), audioItems: Views.AudioSettings.view.func(),
  };
});

// Start a stream of app 7 with a host that answers at once, by a launch, or by a resume when the app already runs, and
// return the number of arguments of the start request, the options that the module got for it, and whether they came
// right before it
const startRequestVideoQos = (page, resume) => page.evaluate(async (isResume) => {
  const ok = '<root status_code="200" status_message="OK"><sessionUrl0>rtsp://10.0.0.2:48010</sessionUrl0></root>';
  const host = {
    paired: true, online: true, serverUid: 'HOST1', hostname: 'GAMING-PC', address: '10.0.0.2', httpPort: 47989,
    currentGame: isResume ? 7 : 0, appVersion: '7.1.431.-1', gfeVersion: '', serverCodecModeSupport: 0x1F03,
    refreshServerInfo: () => Promise.resolve(), getAppById: (id) => Promise.resolve({ id: id, title: 'Game ' + id }),
    // The request to the host goes into the list of the calls of the module too, so that the order shows whether the
    // options came after it, right before the start request
    launchApp: () => (window.__wasmCalls.push({ name: 'launchApp', args: [] }), Promise.resolve(ok)),
    resumeApp: () => (window.__wasmCalls.push({ name: 'resumeApp', args: [] }), Promise.resolve(ok)), toString: () => 'GAMING-PC',
  };
  showApps = () => Promise.resolve();
  window.__startStreamArgs = null;
  window.__nextStreamOptions = null;
  const calls = window.__wasmCalls.length;
  startGame(host, 7);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const args = window.__startStreamArgs;
  const all = window.__wasmCalls.slice(calls).map((call) => call.name);
  // The two calls in their order, or every call when another one, e.g. the request to the host, came between them
  const pair = all.filter((name) => name === 'setNextStreamOptions' || name === 'startStream');
  const names = all[all.indexOf('startStream') - 1] === 'setNextStreamOptions' ? pair : all;
  // The stream connects before it ends, which releases its start on the host, so the next start doesn't wait
  // (held-host-start.test.js)
  handleMessage('Connection Established');
  handleMessage('streamTerminated: 0');
  // The one option of the call (since 2.3.8 without the second one of Align thread clocks)
  const options = window.__nextStreamOptions;
  return args ? [args.length, options && options.length === 1 ? options[0] : 'options ' + JSON.stringify(options), names.join(' ')] : null;
}, resume);

const logLine = (value) => 'Prioritize picture on Wi-Fi (video QoS on the local network): ' + value;

test('a fresh install has it on at the end of the Video Settings, stores nothing, keeps it with every audio backend and asks for the video QoS', async () => {
  const app = await openApp(harness, { tv: TV });
  try {
    await openSettings(app.page);
    assert.deepEqual(await videoQosRow(app.page), { shown: true, pane: 'videoSettings', label: LABEL, help: HELP, on: true,
      items: ['selectCodec', 'hdrModeBtn', 'framePacingBtn', 'gameModeBtn', 'videoQosBtn'],
      audioItems: ['selectAudioBackend', 'selectAudio', 'audioSyncBtn', 'playHostAudioBtn', 'audioQosBtn'] });
    // The network setting stays with the Web Audio backend and with the audio output disabled, and doesn't come back to
    // the Audio Settings
    for (const backend of ['WebAudio', 'Disabled']) {
      await app.page.evaluate((value) => {
        handleSettingsView('audioSettings');
        $('.audioBackendMenu li').filter(function() {
          return $(this).data('value') === value;
        }).click();
      }, backend);
      const row = await videoQosRow(app.page);
      assert.deepEqual([row.shown, row.items.slice(-1)[0], row.audioItems.slice(-1)[0]], [true, 'videoQosBtn', 'audioQosBtn'], backend);
    }
    assert.equal(Object.prototype.hasOwnProperty.call(await readStorage(app.page), 'videoQos'), false);
    assert.deepEqual(await startRequestVideoQos(app.page, false), [34, 1, 'setNextStreamOptions startStream']);
    assert.deepEqual(await startRequestVideoQos(app.page, true), [34, 1, 'setNextStreamOptions startStream']);
    assert.ok(app.logs.some((line) => line.indexOf(logLine(1)) >= 0));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});

test('turned off, it is stored, loads after a restart and asks for the video without QoS at every start', async () => {
  // An install of an earlier version that stored other audio settings, but nothing for this switch
  const app = await openApp(harness, { tv: TV, stored: { audioSync: true, playHostAudio: true } });
  try {
    await openSettings(app.page);
    assert.equal((await videoQosRow(app.page)).on, true);
    // OK on the switch, as the navigation clicks it (clickElement() in navigation.js)
    await app.page.evaluate(() => document.getElementById('videoQosBtn').click());
    await waitForStorage(app.page, (values) => values.videoQos === false);
    assert.equal((await videoQosRow(app.page)).on, false);
    assert.deepEqual(await startRequestVideoQos(app.page, false), [34, 0, 'setNextStreamOptions startStream']);
    assert.deepEqual(await startRequestVideoQos(app.page, true), [34, 0, 'setNextStreamOptions startStream']);
    assert.ok(app.logs.some((line) => line.indexOf(logLine(0)) >= 0));

    await reloadApp(app);
    await openSettings(app.page);
    assert.equal((await videoQosRow(app.page)).on, false);
    assert.deepEqual(await startRequestVideoQos(app.page, false), [34, 0, 'setNextStreamOptions startStream']);
    // On again is stored as well
    await app.page.evaluate(() => document.getElementById('videoQosBtn').click());
    await waitForStorage(app.page, (values) => values.videoQos === true);
    assert.deepEqual(await startRequestVideoQos(app.page, false), [34, 1, 'setNextStreamOptions startStream']);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});

test('the optimal settings button leaves it off, and Restore Defaults turns it on and stores that', async () => {
  const app = await openApp(harness, { tv: TV, stored: { videoQos: false } });
  try {
    const { page } = app;
    await openSettings(page);
    assert.equal((await videoQosRow(page)).on, false);
    // The dialog doesn't name it, and Apply leaves it as it is
    await page.evaluate(() => optimalSettingsDialog());
    await page.waitForFunction(() => isDialogOpen);
    assert.doesNotMatch(await page.evaluate(() => document.getElementById('warningDialogText').innerHTML), /picture on Wi-Fi|QoS/i);
    await page.evaluate(() => $('#continueWarning').trigger('click'));
    await page.waitForFunction(() => !isDialogOpen);
    await waitForStorage(page, (values) => values.autoAdjustBitrate === true && 'resolution' in values);
    assert.equal((await videoQosRow(page)).on, false);
    assert.equal((await readStorage(page)).videoQos, false);
    assert.deepEqual(await startRequestVideoQos(page, false), [34, 0, 'setNextStreamOptions startStream']);

    await page.evaluate(() => restoreDefaultsSettingsValues());
    await waitForStorage(page, (values) => values.videoQos === true);
    assert.equal((await videoQosRow(page)).on, true);
    assert.deepEqual(await startRequestVideoQos(page, false), [34, 1, 'setNextStreamOptions startStream']);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});

test('a module that refuses the options still gets the start request of a launch and of a resume, and the log says so', async () => {
  const app = await openApp(harness, { tv: TV });
  try {
    await app.page.evaluate(() => {
      Module.setNextStreamOptions = function() {
        throw new TypeError('Module.setNextStreamOptions is not a function');
      };
    });
    const started = (resume) => app.page.evaluate(async (isResume) => {
      const ok = '<root status_code="200" status_message="OK"><sessionUrl0>rtsp://10.0.0.2:48010</sessionUrl0></root>';
      const host = {
        paired: true, online: true, serverUid: 'HOST1', hostname: 'GAMING-PC', address: '10.0.0.2', httpPort: 47989,
        currentGame: isResume ? 7 : 0, appVersion: '7.1.431.-1', gfeVersion: '', serverCodecModeSupport: 0x1F03,
        refreshServerInfo: () => Promise.resolve(), getAppById: (id) => Promise.resolve({ id: id, title: 'Game ' + id }),
        launchApp: () => Promise.resolve(ok), resumeApp: () => Promise.resolve(ok), toString: () => 'GAMING-PC',
      };
      showApps = () => Promise.resolve();
      window.__startStreamArgs = null;
      startGame(host, 7);
      await new Promise((resolve) => setTimeout(resolve, 300));
      const args = window.__startStreamArgs;
      handleMessage('Connection Established');
      handleMessage('streamTerminated: 0');
      return args ? args.length : null;
    }, resume);
    assert.equal(await started(false), 34);
    assert.equal(await started(true), 34);
    assert.equal(app.logs.filter((line) => line.indexOf('Error: the module did not take the options of the next stream: TypeError') >= 0).length, 2);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});
