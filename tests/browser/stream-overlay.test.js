'use strict';

// Pins the parts of the UI around a running stream (from the earlier rounds of fixes): the network line and the labels
// of the performance statistics overlay, the screensaver of the TV, the Back key guard, the refresh of the codec modes
// of the host before a stream, the audio clock sync setting and the help texts that were corrected. Since 2.3.1 the
// full statistics of a translated app also translate the count of the video pipeline resets and the kinds of the TV
// player rejections, and since 2.3.3 the FEC recoveries of the session, the worst FEC block and the top of the WASM heap
// as whole lines. Since 2.3.11 the page draws nothing over the picture: the video, which has the focus during a stream,
// had the focus ring of the browser, a thin dark line along the four edges of the screen.

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { fakeHostScript } = require('./fake-host');
const { openApp, reloadApp, startHarness } = require('./harness');

let harness;
before(async () => {
  harness = await startHarness();
});
after(async () => {
  if (harness) {
    await harness.close();
  }
});

const overlayText = (page) => page.evaluate(() => $('#performance-stats').text());

// Put the performance statistics on the level Full during a running stream, as the module reports it after the stats
// key, so that the overlay shows the text of the full statistics ('StatMsg: '), which it does only during a stream
const showFullStats = (page) => page.evaluate(() => {
  isInGame = true;
  wasmSessionStarted = true;
  handleMessage('StatLevelMsg: 2');
});

// Run replaceKnownStatsLabels() with a translation function that marks every key, to see which labels it translates
function translatedLabels(page, text) {
  return page.evaluate((input) => {
    const original = window.t;
    window.t = (key) => 'T[' + key + ']';
    const result = replaceKnownStatsLabels(input);
    window.t = original;
    return result;
  }, text);
}

test('over Ethernet the overlay names the 100 Mbps port and shows the session totals', async () => {
  const app = await openApp(harness, { tv: { tv: 's90c', conn: 'ethernet' } });
  try {
    await showFullStats(app.page);
    await app.page.evaluate(() => {
      updateStreamNetworkInfo();
      handleMessage('StatMsg: Video stream: 3840x2160 60.00 FPS (Codec: HEVC 10-bit HDR)\nSession frames dropped by network: 0 (0.00%)\nSession recovery keyframes: 0\n');
    });
    const stats = await overlayText(app.page);
    assert.ok(stats.indexOf('Network connection: Ethernet (Samsung TVs usually have a 100 Mbps port)') >= 0, stats);
    assert.ok(stats.indexOf('Session recovery keyframes: 0') >= 0, stats);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});

test('over Wi-Fi the overlay shows the signal strength, refreshed at most every 5 seconds', async () => {
  const app = await openApp(harness, { tv: { tv: 's90c', conn: 'wifi' } });
  try {
    await showFullStats(app.page);
    await app.page.evaluate(() => updateStreamNetworkInfo());
    await app.page.waitForTimeout(200);
    await app.page.evaluate(() => handleMessage('StatMsg: Video stream: 3840x2160 60.00 FPS (Codec: HEVC 10-bit HDR)\n'));
    let stats = await overlayText(app.page);
    assert.ok(stats.indexOf('Network connection: Wi-Fi (signal strength: 78 percent)') >= 0, stats);
    await app.page.evaluate(() => {
      const original = tizen.systeminfo.getPropertyValue;
      tizen.systeminfo.getPropertyValue = (property, onSuccess, onError) => (property === 'WIFI_NETWORK'
        ? onSuccess({ status: 'ON', signalStrength: 0.42 })
        : original(property, onSuccess, onError));
      handleMessage('StatMsg: Video stream: 3840x2160 60.00 FPS (Codec: HEVC 10-bit HDR)\n');
    });
    await app.page.waitForTimeout(200);
    stats = await overlayText(app.page);
    assert.ok(stats.indexOf('78 percent') >= 0, 'no refresh within 5 s: ' + stats);
    await app.page.evaluate(() => {
      lastWifiSignalRefreshMs = 0;
      handleMessage('StatMsg: Video stream: 3840x2160 60.00 FPS (Codec: HEVC 10-bit HDR)\n');
    });
    await app.page.waitForTimeout(200);
    await app.page.evaluate(() => handleMessage('StatMsg: Video stream: 3840x2160 60.00 FPS (Codec: HEVC 10-bit HDR)\n'));
    stats = await overlayText(app.page);
    assert.ok(stats.indexOf('42 percent') >= 0, 'refreshed after 5 s: ' + stats);
  } finally {
    await app.context.close();
  }
});

test('a Wi-Fi signal strength of NaN (reported by the S90C on Tizen 9) is left out', async () => {
  const app = await openApp(harness, { tv: { tv: 's90c', conn: 'wifi', wifiSignal: 'nan' } });
  try {
    await showFullStats(app.page);
    await app.page.evaluate(() => updateStreamNetworkInfo());
    await app.page.waitForTimeout(200);
    await app.page.evaluate(() => handleMessage('StatMsg: Video stream: 3840x2160 60.00 FPS (Codec: HEVC 10-bit HDR)\n'));
    const stats = await overlayText(app.page);
    assert.ok(stats.indexOf('Network connection: Wi-Fi') >= 0 && stats.indexOf('signal strength') < 0, stats);
  } finally {
    await app.context.close();
  }
});

test('the overlay labels go through the translation', async () => {
  const app = await openApp(harness, { tv: { tv: 's90c', conn: 'wifi' } });
  try {
    await showFullStats(app.page);
    await app.page.evaluate(() => handleMessage('StatMsg: Bitrate: 92.10 Mbps video received, 100.0 Mbps configured (with FEC and audio)\nHost frame rate (30 s): 59.94 FPS\n'));
    const stats = await overlayText(app.page);
    assert.ok(stats.indexOf('Bitrate: 92.10 Mbps video received, 100.0 Mbps configured (with FEC and audio)') >= 0 &&
      stats.indexOf('Host frame rate (30 s): 59.94 FPS') >= 0, stats);
    const labels = await translatedLabels(app.page, [
      'Bitrate: 92.10 Mbps video received, 100.0 Mbps configured (with FEC and audio)', 'Host frame rate (30 s): 2',
      'Average frame receive time: 8.65 ms (52% of the frame time)', 'Session frames dropped by the TV: 1',
      'Session FEC recoveries: 2 blocks, 3 packets (longest 1 ms, 0 slow, 0 failed)', 'Worst FEC block: 2 of 4 parity packets used', 'TV player rejections: buffer full 1 (1 recovered)', 'WASM heap top: 40 of 128 MB (+2 MB this stream)',
      'Audio CPU: decode 11.80 ms/s (max 0.21 ms), output 0.42 ms/s (max 0.05 ms)',
    ].join('\n'));
    ['Bitrate: %1$s Mbps video received, %2$s Mbps configured (with FEC and audio)', 'Host frame rate (30 s):',
      'Average frame receive time:', '(%1$s% of the frame time)', 'Session frames dropped by the TV:',
      'Session FEC recoveries: %1$s blocks, %2$s packets (longest %3$s ms, %4$s slow, %5$s failed)',
      'Worst FEC block: %1$s of %2$s parity packets used', 'TV player rejections:', 'WASM heap top: %1$s of %2$s MB (+%3$s MB this stream)',
      'Audio CPU: decode %1$s ms/s (max %2$s ms), output %3$s ms/s (max %4$s ms)'].forEach((label) => {
      assert.ok(labels.indexOf('T[' + label + ']') >= 0, label + ' in ' + labels);
    });
    // One line for the bitrate, with both figures in the language of the app
    assert.equal(await app.page.evaluate(() => {
      const original = window.t;
      window.t = (key, ...values) => key === 'Bitrate: %1$s Mbps video received, %2$s Mbps configured (with FEC and audio)'
        ? 'Bitrate: ' + values[0] + ' Mbps Video empfangen, ' + values[1] + ' Mbps eingestellt (mit FEC und Audio)' : key;
      const result = replaceKnownStatsLabels('Bitrate: 61.40 Mbps video received, 100.0 Mbps configured (with FEC and audio)\nPending frames: 1 (max 3)');
      window.t = original;
      return result;
    }), 'Bitrate: 61.40 Mbps Video empfangen, 100.0 Mbps eingestellt (mit FEC und Audio)\nPending frames: 1 (max 3)');
  } finally {
    await app.context.close();
  }
});

test('in German the full statistics name the video pipeline resets and the kinds of the TV player rejections in German', async () => {
  // A TV set to German, which the app follows. These two parts of the lines stayed English in every language.
  const app = await openApp(harness, { tv: { tv: 's90c', conn: 'wifi', locale: 'de_DE' } });
  try {
    await app.page.waitForFunction(() => document.documentElement.getAttribute('lang') === 'de-DE' && t('Settings') === 'Einstellungen', null, { timeout: 5000 });
    await showFullStats(app.page);
    // The two lines as FormatVideoStats() of wasm/wasmplayer.cpp writes them (tests/unit/menu-texts.test.js)
    await app.page.evaluate(() => handleMessage('StatMsg: Session frames dropped by the TV: 4 (video pipeline resets: 1)\n' +
      'TV player rejections: buffer full 4 (3 recovered), keyframe required 1, track not ready 0, other 2 (last code -3)\n'));
    const stats = await overlayText(app.page);
    assert.ok(stats.indexOf('Vom TV verworfene Frames (Sitzung): 4 (Video-Neustarts: 1)') >= 0, stats);
    assert.ok(stats.indexOf('Ablehnungen des TV-Players: Puffer voll 4 (3 behoben), Keyframe nötig 1, Spur nicht bereit 0, sonstige 2 (letzter Code -3)') >= 0, stats);
    assert.doesNotMatch(stats, /video pipeline resets|buffer full|recovered|keyframe required|track not ready|last code/);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});

test('the overlay adds the audio and the TV drop lines', async () => {
  const app = await openApp(harness, { tv: { tv: 's90c', conn: 'wifi' } });
  try {
    await showFullStats(app.page);
    const stats = await app.page.evaluate(() => {
      const original = window.getAudioStatsLines;
      window.getAudioStatsLines = () => 'Audio buffer: 100 ms, lead avg 99 ms, min 97 ms, browser latency 30 ms';
      handleMessage('StatMsg: Session frames dropped by the TV: 0 (video pipeline resets: 0)\nSession FEC recoveries: 2 blocks, 3 packets (longest 1 ms, 0 slow, 0 failed)\n');
      window.getAudioStatsLines = original;
      return $('#performance-stats').text();
    });
    ['Audio buffer: 100 ms', 'Session frames dropped by the TV: 0', 'Session FEC recoveries: 2 blocks'].forEach((line) => {
      assert.ok(stats.indexOf(line) >= 0, line + ' in ' + stats);
    });
  } finally {
    await app.context.close();
  }
});

test('the screensaver of the TV is turned off once the stream connects and on again when it ends', async () => {
  const app = await openApp(harness, { tv: { tv: 's90c', conn: 'wifi' } });
  try {
    const states = await app.page.evaluate(() => {
      const calls = [];
      webapis.appcommon.setScreenSaver = (state, onSuccess) => {
        calls.push(state);
        if (onSuccess) {
          onSuccess();
        }
      };
      const originalApi = api;
      api = { refreshServerInfo: () => new Promise(() => {}) };
      const safe = (message) => {
        try {
          handleMessage(message);
        } catch (error) {
          calls.push('error: ' + error.message);
        }
      };
      showAppsMode();
      const beforeStream = calls.slice();
      isInGame = true;
      safe('Connection Established');
      safe('Connection Established');
      const during = calls.slice();
      isInGame = false;
      safe('streamTerminated: 0');
      const afterStream = calls.slice();
      safe('Connection Established');
      showAppsMode();
      api = originalApi;
      return { beforeStream, during, afterStream, end: calls.slice() };
    });
    assert.deepEqual(states.beforeStream, [], 'nothing requested before a stream');
    assert.deepEqual(states.during, [0], 'off once when the connection is established');
    assert.deepEqual(states.afterStream, [0, 1], 'on again when the stream ends');
    assert.deepEqual(states.end, [0, 1], 'a late connection after the stop does not turn it off');
  } finally {
    await app.context.close();
  }
});

// How many pixels the page draws over the picture of the stream. The TV shows the picture behind the page, which is
// transparent there, and so is a screenshot without the white background of the browser.
async function pixelsOverThePicture(page) {
  const png = await page.screenshot({ omitBackground: true });
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + base64;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d').drawImage(image, 0, 0);
    const data = canvas.getContext('2d').getImageData(0, 0, image.width, image.height).data;
    let count = 0;
    for (let i = 3; i < data.length; i += 4) {
      count += data[i] === 0 ? 0 : 1;
    }
    return count;
  }, png.toString('base64'));
}

test('the page draws nothing over the picture of a stream, whose video has the focus without the ring of the browser', async () => {
  // The browser shows its ring after a start with the remote, which presses keys, as after one with a controller, which
  // doesn't (only a click of the pointer on a control before it leaves the ring out)
  for (const startedWith of ['remote', 'controller']) {
    const app = await openApp(harness, { tv: { tv: 's90c', conn: 'wifi' }, initScripts: [fakeHostScript] });
    try {
      if (startedWith === 'remote') {
        await app.page.keyboard.press('ArrowRight');
      }
      await app.page.evaluate(async () => {
        const host = window.__createFakeHost();
        api = host;
        showApps = () => Promise.resolve();
        // Without the messages at the lower edge, which have tests of their own
        document.querySelector('#snackbar').MaterialSnackbar.showSnackbar = () => {};
        startGame(host, 8);
        await new Promise((resolve) => setTimeout(resolve, 400));
        handleMessage('Connection Established');
      });
      const picture = async () => {
        await app.page.waitForTimeout(300);
        const video = await app.page.evaluate(() => {
          const element = document.getElementById('wasm_module');
          return { focused: document.activeElement === element, focusVisible: element.matches(':focus-visible'), outline: getComputedStyle(element).outlineStyle };
        });
        return Object.assign(video, { drawn: await pixelsOverThePicture(app.page) });
      };
      const clean = { focused: true, focusVisible: true, outline: 'none', drawn: 0 };
      assert.deepEqual(await picture(), clean, 'started with the ' + startedWith);
      // The Stream Menu takes the focus (and shows that the count sees what the page draws) and gives it back
      await app.page.evaluate(() => toggleStreamMenu());
      const withMenu = await picture();
      assert.equal(withMenu.focused, false);
      assert.ok(withMenu.drawn > 100000, withMenu.drawn + ' pixels of the Stream Menu');
      await app.page.evaluate(() => toggleStreamMenu());
      assert.deepEqual(await picture(), clean, 'after the Stream Menu, started with the ' + startedWith);
      assert.deepEqual(app.errors, []);
    } finally {
      await app.context.close();
    }
  }
});

test('the Back key clicks into the stream only while the pointer is not locked', async () => {
  const app = await openApp(harness, { tv: { tv: 's90c', conn: 'wifi' } });
  try {
    const clicks = await app.page.evaluate(() => {
      const video = document.getElementById('wasm_module');
      let downs = 0;
      const onDown = () => {
        downs++;
      };
      video.addEventListener('mousedown', onDown);
      isInGame = true;
      video.dispatchEvent(new KeyboardEvent('keydown', { key: 'XF86Back', bubbles: true }));
      const unlocked = downs;
      Object.defineProperty(document, 'pointerLockElement', { get: () => video, configurable: true });
      video.dispatchEvent(new KeyboardEvent('keydown', { key: 'XF86Back', bubbles: true }));
      const locked = downs - unlocked;
      delete document.pointerLockElement;
      isInGame = false;
      video.removeEventListener('mousedown', onDown);
      return { unlocked, locked };
    });
    assert.deepEqual(clicks, { unlocked: 1, locked: 0 });
    assert.ok(await app.page.evaluate(() => window.__wasmCalls.some((call) => call.name === 'sendKeyboardEvent')), 'Escape was sent to the host');
  } finally {
    await app.context.close();
  }
});

test('the codec modes of the host are read again before a stream, bounded in time, with the earlier ones as fallback', async () => {
  const app = await openApp(harness, { tv: { tv: 's90c', conn: 'wifi' } });
  try {
    const result = await app.page.evaluate(async () => {
      const fresh = { serverCodecModeSupport: 0x101, refreshServerInfo() {
        this.serverCodecModeSupport = 0x30301;
        return Promise.resolve();
      } };
      const failing = { serverCodecModeSupport: 0x101, refreshServerInfo() {
        return Promise.reject(-1);
      } };
      const hanging = { serverCodecModeSupport: 0x101, refreshServerInfo() {
        return new Promise(() => {});
      } };
      const t0 = performance.now();
      const a = await refreshCodecModesBeforeStream(fresh);
      const b = await refreshCodecModesBeforeStream(failing);
      const t1 = performance.now();
      const c = await refreshCodecModesBeforeStream(hanging);
      const t2 = performance.now();
      return { a, b, c, quick: t1 - t0, hang: t2 - t1 };
    });
    assert.equal(result.a, 0x30301, 'the fresh value after the launch request');
    assert.equal(result.b, 0x101, 'the earlier value when the refresh fails');
    assert.ok(result.quick < 500, JSON.stringify(result));
    assert.equal(result.c, 0x101, 'the earlier value after the timeout');
    assert.ok(result.hang >= 1400 && result.hang < 2500, 'the 1.5 s timeout: ' + JSON.stringify(result));
  } finally {
    await app.context.close();
  }
});

test('audio clock sync is offered only with the Web Audio backend, off by default, and kept after a restart', async () => {
  const app = await openApp(harness, { tv: { tv: 's90c', conn: 'wifi' } });
  try {
    const visibility = () => app.page.evaluate(() => ({
      sync: $('#audioClockSyncOption').is(':visible'),
      jitter: $('#audioJitterOption').is(':visible'),
      checked: document.getElementById('audioClockSyncSwitch').checked,
    }));
    const openAudioSettings = async () => {
      await app.page.evaluate(() => showSettings());
      await app.page.waitForTimeout(500);
      await app.page.evaluate(() => handleSettingsView('audioSettings'));
      await app.page.waitForTimeout(300);
    };
    await openAudioSettings();
    await app.page.evaluate(() => saveAudioBackend.call($('.audioBackendMenu li[data-value="EMSS"]')[0]));
    assert.equal((await visibility()).sync, false, 'hidden with EMSS');
    await app.page.evaluate(() => saveAudioBackend.call($('.audioBackendMenu li[data-value="WebAudio"]')[0]));
    assert.deepEqual(await visibility(), { sync: true, jitter: true, checked: false });
    await app.page.evaluate(() => {
      document.querySelector('#audioClockSyncBtn').MaterialSwitch.on();
      saveAudioClockSync();
    });
    await app.page.waitForTimeout(300);
    await reloadApp(app);
    await openAudioSettings();
    assert.deepEqual(await visibility(), { sync: true, jitter: true, checked: true });
    const items = await app.page.evaluate(() => Views.AudioSettings.view.func());
    assert.ok(items.indexOf('audioClockSyncBtn') > items.indexOf('selectAudioJitter') && items.indexOf('audioClockSyncBtn') >= 0, 'reachable in the navigation: ' + JSON.stringify(items));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});

test('the corrected help texts of SOPS, the ultra low latency mode and HDR keep their point in about one sentence', async () => {
  const app = await openApp(harness, { tv: { tv: 's90c', conn: 'wifi' } });
  try {
    const texts = await app.page.evaluate(() => ({
      sops: $('#optimizeGamesMenu').prev().text().trim(),
      presets: $('#optimizeBitrateMenu').length,
      gameMode: $('#gameModeMenu').prev().text().trim(),
      hdr: $('#videoHdrMenu').prev().text().trim(),
    }));
    assert.ok(texts.sops.indexOf('Lets Sunshine switch the display of the PC to the stream resolution') >= 0, texts.sops);
    // It says that without the display device configuration of Sunshine only app scripts can read it (2.3.0)
    assert.ok(texts.sops.indexOf('Without its display device configuration, only app scripts can read it') >= 0, texts.sops);
    // The optimized presets are gone (2.2.0)
    assert.equal(texts.presets, 0);
    assert.ok(texts.gameMode.indexOf('On Tizen 9 and newer it can freeze the picture') >= 0, texts.gameMode);
    assert.ok(texts.hdr.indexOf('HDR must be on for the display of the PC as well, otherwise the stream is 10-bit SDR') >= 0, texts.hdr);
    // Read from 3 m away: each of them, which had 51 to 66 words, has about one sentence now
    [texts.sops, texts.gameMode, texts.hdr].forEach((text) => assert.ok(text.split(/\s+/).length <= 33, text));
  } finally {
    await app.context.close();
  }
});
