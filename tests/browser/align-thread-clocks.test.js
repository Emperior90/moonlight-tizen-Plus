'use strict';

// Checks the switch 'Align thread clocks' of the Advanced Settings (since 2.3.7; wasm/index.html, index.js,
// navigation.js) in the real page: it is off for a fresh install and for an install of an earlier version, which stored
// nothing for it (the clocks of Emscripten, as before); its row is in the Experimental block, after HDR static metadata
// and before Decrypt host audio, also without audio output; turning it on is stored and loads after a restart; the
// optimal settings button leaves it as it is, and Restore Defaults turns it off and stores that; every start, of a
// launch and of a resume, hands it to the module right before the start request (setNextStreamOptions(), its second
// argument: 1 on, 0 off), and the log line of the start names it. What the module does with it is pinned by
// tests/unit/thread-clock.test.js and tests/native/thread_clock_test.c.

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { openApp, readStorage, reloadApp, startHarness, waitForStorage } = require('./harness');

const TV = { tv: 's90c', conn: 'wifi' };
const LABEL = 'Align thread clocks';
// The help text as the row shows it: without the dash that starts its key (refreshUI() in i18n.js)
const HELP = 'Puts the threads of a stream on one clock, so that the time a frame waits, which frame pacing uses, has no ' +
  'offset in it. The diagnostic log shows the offset at each start, also when this is off.';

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

// The row of the switch in the Advanced Settings, its state and the controls that UP and DOWN move through there
const clockRow = (page) => page.evaluate(() => {
  handleSettingsView('advancedSettings');
  const row = document.getElementById('alignThreadClocksOption');
  return {
    shown: $(row).is(':visible'), label: row.querySelector('label').textContent.trim(),
    help: row.querySelector('.mdl-list__item-text-body').textContent.trim(),
    on: document.getElementById('alignThreadClocksSwitch').checked, items: Views.AdvancedSettings.view.func().slice(-3),
  };
});

// Start a stream of app 7 by a launch, or by a resume when the app already runs, and return the number of arguments of
// the start request, the options that the module got right before it and the order of the two calls
const startRequestClocks = (page, resume) => page.evaluate(async (isResume) => {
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
  handleMessage('Connection Established');
  handleMessage('streamTerminated: 0');
  return args ? [args.length, window.__nextStreamOptions, names.join(' ')] : null;
}, resume);

const BOTH = 'setNextStreamOptions startStream';

test('a fresh install has it off, stores nothing and starts with the clocks of Emscripten', async () => {
  const app = await openApp(harness, { tv: TV });
  try {
    await openSettings(app.page);
    assert.deepEqual(await clockRow(app.page), { shown: true, label: LABEL, help: HELP, on: false,
      items: ['hdrMetadataBtn', 'alignThreadClocksBtn', 'decryptHostAudioBtn'] });
    assert.equal(Object.prototype.hasOwnProperty.call(await readStorage(app.page), 'alignThreadClocks'), false);
    assert.deepEqual(await startRequestClocks(app.page, false), [34, [1, 0], BOTH]);
    assert.deepEqual(await startRequestClocks(app.page, true), [34, [1, 0], BOTH]);
    assert.ok(app.logs.some((line) => line.indexOf('Align thread clocks: 0') >= 0));
    // Without audio output the row stays, and Decrypt host audio leaves the block after it
    await app.page.evaluate(() => {
      $('.audioBackendMenu li').filter(function() {
        return $(this).data('value') === 'Disabled';
      }).click();
    });
    assert.equal((await clockRow(app.page)).items.slice(-1)[0], 'alignThreadClocksBtn');
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});

test('turned on, it is stored, loads after a restart and asks the module to align at every start', async () => {
  const app = await openApp(harness, { tv: TV, stored: { hdrMetadata: true } });
  try {
    await openSettings(app.page);
    await app.page.evaluate(() => document.getElementById('alignThreadClocksBtn').click());
    await waitForStorage(app.page, (values) => values.alignThreadClocks === true);
    assert.equal((await clockRow(app.page)).on, true);
    assert.deepEqual(await startRequestClocks(app.page, false), [34, [1, 1], BOTH]);
    assert.deepEqual(await startRequestClocks(app.page, true), [34, [1, 1], BOTH]);
    assert.ok(app.logs.some((line) => line.indexOf('Align thread clocks: 1') >= 0));
    // The picture switch is a setting of its own: off, it goes as the first option, the clocks stay
    await app.page.evaluate(() => document.getElementById('videoQosBtn').click());
    await waitForStorage(app.page, (values) => values.videoQos === false);
    assert.deepEqual(await startRequestClocks(app.page, false), [34, [0, 1], BOTH]);

    await reloadApp(app);
    await openSettings(app.page);
    assert.equal((await clockRow(app.page)).on, true);
    assert.deepEqual(await startRequestClocks(app.page, false), [34, [0, 1], BOTH]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});

test('the optimal settings button leaves it on, and Restore Defaults turns it off and stores that', async () => {
  const app = await openApp(harness, { tv: TV, stored: { alignThreadClocks: true } });
  try {
    const { page } = app;
    await openSettings(page);
    assert.equal((await clockRow(page)).on, true);
    await page.evaluate(() => optimalSettingsDialog());
    await page.waitForFunction(() => isDialogOpen);
    assert.doesNotMatch(await page.evaluate(() => document.getElementById('warningDialogText').innerHTML), /clock/i);
    await page.evaluate(() => $('#continueWarning').trigger('click'));
    await page.waitForFunction(() => !isDialogOpen);
    await waitForStorage(page, (values) => values.autoAdjustBitrate === true && 'resolution' in values);
    assert.equal((await clockRow(page)).on, true);
    assert.equal((await readStorage(page)).alignThreadClocks, true);

    await page.evaluate(() => restoreDefaultsSettingsValues());
    await waitForStorage(page, (values) => values.alignThreadClocks === false);
    assert.equal((await clockRow(page)).on, false);
    assert.deepEqual(await startRequestClocks(page, false), [34, [1, 0], BOTH]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});
