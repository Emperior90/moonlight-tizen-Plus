'use strict';

// Checks the rows of the full performance statistics of 2.3.8 in the real page (showPerformanceStats() in
// wasm/platform/messages.js, after the technique of the fork of fidoboy, moonlight-tizen-ac3, d2029ee3):
// - each line of the full statistics is a row of its own (div.stats-row) with one text node, which keeps the line break
//   after its line, so that the text of the overlay is the same as with the single text of 2.3.7, the box has the
//   same size within a pixel (the kept size is rounded up) and each line the same number of rows on the screen, in
//   every language and with text 10 % wider;
// - an update writes only the text nodes whose line changed: no row and no canvas of the graph is made anew, and an
//   update with the same text writes nothing;
// - rows are added or removed at the end only when the number of lines changes; a line that leaves the middle rewrites
//   the rows below it, not the ones above;
// - the box doesn't get smaller during a stream: a line that wraps makes it larger, and it keeps that size when the
//   line is gone, without anything running out of it;
// - a change of the level and a new stream start the box at the size of its text again;
// - the compact line stays one text, and the full statistics after it build their rows anew.
// The rest of the overlay (its place, size and texts) is checked by stats-overlay.test.js and
// stats-graph-position.test.js.

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { openApp, startHarness } = require('./harness');
const { forEachTextWidth } = require('./text-stress');
const { FULL_TEXT } = require('./full-stats-text');

let harness;
before(async () => {
  harness = await startHarness();
});
after(async () => {
  if (harness) {
    await harness.close();
  }
});

const TV = { tv: 's90c', conn: 'wifi' };
const LANGUAGES = ['en-US', 'de-DE', 'es-ES', 'fr-FR', 'pt-BR'];
const COMPACT_MESSAGE = 'StatCompactMsg: {"w":3840,"h":2160,"fps":120,"codec":"HEVC","bits":10,"hdr":1,"rfps":119.88,"mbps":148.5,' +
  '"rtt":12,"drop":0.42,"delay":6.3}';
// The full statistics without the line of the rejections of the player, which is the one line of FULL_TEXT that is
// longer than the box is wide: a box narrower than its 860 pixels of text in every language
const SHORT_TEXT = FULL_TEXT.replace(/TV player rejections:[^\n]*\n/, '');
// FULL_TEXT with three figures changed
const CHANGED_TEXT = FULL_TEXT
  .replace('Decoding frame rate: 119.88 FPS', 'Decoding frame rate: 119.50 FPS')
  .replace('Average frame wait time: 0.42 ms', 'Average frame wait time: 0.51 ms')
  .replace('Pending frames: 1 (max 3)', 'Pending frames: 0 (max 3)');

// Start a stream of app 8 on a simulated host that reaches 'Connection Established' (as stats-overlay.test.js does)
async function startStream(app) {
  await app.page.evaluate(async () => {
    let launch = null;
    const host = {
      paired: true, online: true, serverUid: 'HOST1', hostname: 'GAMING-PC', address: '10.0.0.2', httpPort: 47989, currentGame: 0,
      appVersion: '7.1.431.-1', gfeVersion: '', serverCodecModeSupport: 0x1F03,
      refreshServerInfo: () => Promise.resolve(),
      getAppById: (id) => Promise.resolve(id ? { id: id, title: 'Game ' + id } : null),
      launchApp: () => new Promise((resolve) => {
        launch = resolve;
      }),
      resumeApp: () => Promise.resolve('<root status_code="200" status_message="OK"><sessionUrl0>rtsp://10.0.0.2:48010</sessionUrl0></root>'),
      quitApp: () => Promise.resolve(),
      toString: () => 'GAMING-PC',
    };
    api = host;
    showApps = () => Promise.resolve();
    startGame(host, 8);
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (launch) {
      launch('<root status_code="200" status_message="OK"><sessionUrl0>rtsp://10.0.0.2:48010</sessionUrl0></root>');
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
    host.currentGame = 8;
    handleMessage('Connection Established');
  });
}

const sendFullStats = (page, text) => page.evaluate((body) => handleMessage('StatMsg: {"rtt":12,"lost":2}\n' + body), text);

// Open the app at the full statistics in the given language and start a stream
async function openStream(language) {
  const stored = { performanceStats: 2, audioConfig: '71Surround' };
  if (language) {
    stored.languagePreference = language;
  }
  const app = await openApp(harness, { tv: TV, stored: stored });
  if (language) {
    await app.page.waitForFunction((lang) => document.documentElement.getAttribute('lang') === lang, language, { timeout: 5000 });
  }
  await startStream(app);
  return app;
}

// The children of the text element of the overlay: 'div.stats-row' and for each its child nodes ('#text')
const rowShape = (page) => page.evaluate(() => {
  const text = document.querySelector('#performance-stats .stats-text');
  return {
    text: text.textContent,
    children: Array.prototype.map.call(text.childNodes, (child) => (child.nodeType === 3 ? '#text' : child.tagName.toLowerCase() + '.' + child.className)),
    rowNodes: Array.prototype.map.call(text.children, (row) => Array.prototype.map.call(row.childNodes, (child) => (child.nodeType === 3 ? '#text' : child.tagName.toLowerCase()))),
    rowTexts: Array.prototype.map.call(text.children, (row) => row.textContent),
  };
});

// Send each text as full statistics and describe what each update changed in the text element of the overlay: the
// rows (by their place after the update) whose text node was written, the rows added and removed, whether the rows
// that stayed and the canvas of the graph are the same objects, and the texts of the rows afterwards
const updateAndRecord = (page, texts) => page.evaluate((list) => {
  const overlay = document.getElementById('performance-stats');
  const text = overlay.querySelector('.stats-text');
  return list.map((body) => {
    const rowsBefore = Array.prototype.slice.call(text.children);
    const canvasBefore = overlay.querySelector('canvas');
    const observer = new MutationObserver(() => {});
    observer.observe(text, { subtree: true, childList: true, characterData: true });
    handleMessage('StatMsg: {"rtt":12,"lost":2}\n' + body);
    const records = observer.takeRecords();
    observer.disconnect();
    const rowsAfter = Array.prototype.slice.call(text.children);
    const describe = (node) => (node.nodeType === 3 ? '#text' : node.tagName.toLowerCase() + '.' + node.className);
    return {
      written: records.filter((record) => record.type === 'characterData').map((record) => rowsAfter.indexOf(record.target.parentNode)),
      childList: records.filter((record) => record.type === 'childList').map((record) => ({
        added: Array.prototype.map.call(record.addedNodes, describe),
        removed: Array.prototype.map.call(record.removedNodes, (node) => (rowsBefore.indexOf(node) >= 0 ? 'row ' + rowsBefore.indexOf(node) : describe(node))),
      })),
      sameRows: rowsAfter.filter((row, index) => rowsBefore[index] === row).length,
      rowsBefore: rowsBefore.length,
      rowsAfter: rowsAfter.length,
      sameCanvas: !!canvasBefore && overlay.querySelector('canvas') === canvasBefore,
      children: Array.prototype.map.call(overlay.children, describe),
      lines: text.textContent.split('\n'),
      rowTexts: rowsAfter.map((row) => row.textContent),
    };
  });
}, texts);

// The size of the box of the statistics and of its text, rounded to 0.1 pixel, the minimum size kept on the text and
// what runs out of the box or the text
const boxSize = (page) => page.evaluate(() => {
  const overlay = document.getElementById('performance-stats');
  const text = overlay.querySelector('.stats-text');
  const round = (value) => Math.round(value * 10) / 10;
  const box = overlay.getBoundingClientRect();
  return {
    width: round(box.width), height: round(box.height), textWidth: round(text.getBoundingClientRect().width),
    minWidth: text.style.minWidth, minHeight: text.style.minHeight,
    overflow: [overlay.scrollWidth - overlay.clientWidth, text.scrollWidth - text.clientWidth],
  };
});

const sameSize = (actual, expected, where) => {
  assert.ok(Math.abs(actual.width - expected.width) < 1 && Math.abs(actual.height - expected.height) < 1,
    where + ': ' + JSON.stringify(actual) + ' against ' + JSON.stringify(expected));
};

test('each line of the full statistics is a row with the text, size and wraps of the single text of 2.3.7, in every language', async () => {
  for (const language of LANGUAGES) {
    const app = await openStream(language);
    try {
      await sendFullStats(app.page, FULL_TEXT);
      const shape = await rowShape(app.page);
      const lines = shape.text.split('\n');
      // The line about the app, the 29 lines of the module and the network connection
      assert.equal(lines.length, 31, language);
      assert.deepEqual(shape.children, lines.map(() => 'div.stats-row'), language);
      assert.deepEqual(shape.rowNodes, lines.map(() => ['#text']), language);
      // Each row keeps the line break after its line, the last one has none
      assert.deepEqual(shape.rowTexts, lines.map((line, index) => (index < lines.length - 1 ? line + '\n' : line)), language);
      await forEachTextWidth(app.page, async (stress) => {
        // The box and the rows of each line as the app shows them, then with the same text as one text node, as 2.3.7
        // showed it (without the minimum size, which only the rows have); the rows come back afterwards
        const result = await app.page.evaluate(() => {
          const overlay = document.getElementById('performance-stats');
          const text = overlay.querySelector('.stats-text');
          const lineHeight = parseFloat(getComputedStyle(text).lineHeight);
          const size = () => {
            const box = overlay.getBoundingClientRect();
            return { width: box.width, height: box.height };
          };
          const rows = Array.prototype.slice.call(text.children);
          const shown = { size: size(), rows: rows.map((row) => Math.round(row.getBoundingClientRect().height / lineHeight)) };
          const content = text.textContent;
          const floor = [text.style.minWidth, text.style.minHeight];
          text.textContent = content;
          text.style.minWidth = '';
          text.style.minHeight = '';
          const node = text.firstChild;
          let offset = 0;
          const single = {
            size: size(),
            rows: content.split('\n').map((line) => {
              const range = document.createRange();
              range.setStart(node, offset);
              range.setEnd(node, offset + line.length);
              offset += line.length + 1;
              return Math.round(range.getBoundingClientRect().height / lineHeight);
            }),
          };
          text.textContent = '';
          rows.forEach((row) => text.appendChild(row));
          text.style.minWidth = floor[0];
          text.style.minHeight = floor[1];
          return { shown, single, same: text.textContent === content };
        });
        const where = language + stress;
        assert.equal(result.same, true, where);
        // The same number of rows on the screen for each line; the box the same or larger by less than a pixel, since the
        // minimum size of the rows is the size of their text rounded up to whole pixels (keepStatsTextSize())
        assert.deepEqual(result.shown.rows, result.single.rows, where);
        const larger = [result.shown.size.width - result.single.size.width, result.shown.size.height - result.single.size.height];
        assert.ok(larger.every((value) => value > -0.01 && value < 1), where + ': ' + JSON.stringify(result.shown.size) +
          ' against ' + JSON.stringify(result.single.size));
        // (the line of the rejections of the player wraps, so the comparison covers a wrapped line)
        assert.ok(result.single.rows.some((count) => count >= 2), where + ' ' + JSON.stringify(result.single.rows));
      });
      assert.deepEqual(app.errors, [], language);
    } finally {
      await app.context.close();
    }
  }
});

test('an update writes only the rows whose line changed, and the same text again writes nothing', async () => {
  const app = await openStream();
  try {
    await sendFullStats(app.page, FULL_TEXT);
    const [changed, again] = await updateAndRecord(app.page, [CHANGED_TEXT, CHANGED_TEXT]);
    const index = (start) => changed.lines.findIndex((line) => line.indexOf(start) === 0);
    const expected = [index('Decoding frame rate: 119.50 FPS'), index('Average frame wait time: 0.51 ms'), index('Pending frames: 0 (max 3)')];
    assert.ok(expected.every((row) => row > 0), JSON.stringify(expected));
    // Exactly the text nodes of the three rows, no row added or removed, the same row elements and canvas
    assert.deepEqual(changed.written.slice().sort((a, b) => a - b), expected);
    assert.deepEqual(changed.childList, []);
    assert.equal(changed.rowsAfter, changed.rowsBefore);
    assert.equal(changed.sameRows, changed.rowsBefore);
    assert.equal(changed.sameCanvas, true);
    assert.deepEqual(changed.children, ['canvas.stats-graph', 'div.stats-text']);
    // The same text once more: nothing written at all
    assert.deepEqual([again.written, again.childList, again.sameRows, again.sameCanvas], [[], [], again.rowsBefore, true]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});

test('rows are added or removed only when the number of lines changes, and a line that leaves the middle shifts the rows below it', async () => {
  const app = await openStream();
  try {
    await sendFullStats(app.page, FULL_TEXT);
    // One more line at the end: the line about the stream in the background
    await app.page.evaluate(() => {
      streamHiddenCount = 1;
    });
    const [longer] = await updateAndRecord(app.page, [FULL_TEXT]);
    const count = longer.rowsBefore;
    assert.deepEqual(longer.childList, [{ added: ['div.stats-row'], removed: [] }]);
    assert.equal(longer.rowsAfter, count + 1);
    // The former last row gets its line break, the new row its line
    assert.deepEqual(longer.written.slice().sort((a, b) => a - b), [count - 1, count]);
    assert.equal(longer.sameRows, count);
    assert.match(longer.rowTexts[count], /^Moonlight hidden during the stream: 1 times/);
    // Back to the lines before: the last row goes, and the row before it loses its line break
    await app.page.evaluate(() => {
      streamHiddenCount = 0;
    });
    const [shorter] = await updateAndRecord(app.page, [FULL_TEXT]);
    assert.deepEqual(shorter.childList, [{ added: [], removed: ['row ' + count] }]);
    assert.deepEqual(shorter.written, [count - 1]);
    assert.equal(shorter.sameRows, count);
    // A line that leaves the middle: one row less at the end, the rows from its place on rewritten, the ones above not
    const gap = shorter.rowTexts.findIndex((line) => line.indexOf('Frames arrive at: 1234 Mbps') === 0);
    assert.ok(gap > 0 && gap < count - 2, String(gap));
    const [middle] = await updateAndRecord(app.page, [FULL_TEXT.replace('Frames arrive at: 1234 Mbps\n', '')]);
    assert.deepEqual(middle.childList, [{ added: [], removed: ['row ' + (count - 1)] }]);
    assert.deepEqual(middle.written.slice().sort((a, b) => a - b), Array.from({ length: count - 1 - gap }, (value, index) => gap + index));
    assert.deepEqual(middle.rowTexts.slice(0, gap), shorter.rowTexts.slice(0, gap));
    assert.deepEqual(middle.rowTexts.slice(gap), shorter.rowTexts.slice(gap + 1));
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});

test('the box of the full statistics only grows during a stream: it keeps the size of a line that wrapped after the line is gone', async () => {
  const app = await openStream();
  try {
    await sendFullStats(app.page, SHORT_TEXT);
    const short = await boxSize(app.page);
    await sendFullStats(app.page, FULL_TEXT);
    const full = await boxSize(app.page);
    // The line of the rejections wraps at the 860 pixels of text that the box allows
    assert.ok(full.width > short.width + 20 && full.width <= 893, JSON.stringify([short, full]));
    assert.ok(full.height > short.height, JSON.stringify([short, full]));
    await sendFullStats(app.page, SHORT_TEXT);
    const kept = await boxSize(app.page);
    sameSize(kept, full, 'after the long line');
    assert.match(kept.minWidth, /^\d+px$/);
    assert.match(kept.minHeight, /^\d+px$/);
    // The minimum is never more than the text needed: nothing runs out of the box or the text
    assert.ok(kept.textWidth <= 860.5, JSON.stringify(kept));
    assert.deepEqual(kept.overflow, [0, 0]);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});

test('a change of the level and a new stream start the box of the full statistics at the size of its text again', async () => {
  const app = await openStream();
  try {
    await sendFullStats(app.page, SHORT_TEXT);
    const short = await boxSize(app.page);
    const grow = async (where) => {
      await sendFullStats(app.page, FULL_TEXT);
      const full = await boxSize(app.page);
      await sendFullStats(app.page, SHORT_TEXT);
      sameSize(await boxSize(app.page), full, where + ': kept');
      assert.ok(full.width > short.width + 20, where);
    };
    await grow('first');
    // Off and Full again (YELLOW steps through the levels)
    await app.page.evaluate(() => {
      handleMessage('StatLevelMsg: 0');
      handleMessage('StatLevelMsg: 2');
    });
    await sendFullStats(app.page, SHORT_TEXT);
    sameSize(await boxSize(app.page), short, 'after Off and Full');
    // Compact and Full again
    await grow('second');
    await app.page.evaluate((message) => {
      handleMessage('StatLevelMsg: 1');
      handleMessage(message);
      handleMessage('StatLevelMsg: 2');
    }, COMPACT_MESSAGE);
    await sendFullStats(app.page, SHORT_TEXT);
    sameSize(await boxSize(app.page), short, 'after Compact and Full');
    // A new stream
    await grow('third');
    await app.page.evaluate(() => handleMessage('streamTerminated: 0'));
    await startStream(app);
    await sendFullStats(app.page, SHORT_TEXT);
    sameSize(await boxSize(app.page), short, 'in a new stream');
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});

test('the compact line stays one text, and the full statistics after it build their rows in a text element of their own', async () => {
  const app = await openStream();
  try {
    await sendFullStats(app.page, FULL_TEXT);
    await app.page.evaluate(() => {
      window.__fullText = document.querySelector('#performance-stats .stats-text');
    });
    await app.page.evaluate((message) => {
      handleMessage('StatLevelMsg: 1');
      handleMessage(message);
    }, COMPACT_MESSAGE);
    const compact = await app.page.evaluate((message) => {
      const overlay = document.getElementById('performance-stats');
      const text = overlay.querySelector('.stats-text');
      return {
        compact: overlay.classList.contains('is-compact'),
        nodes: Array.prototype.map.call(text.childNodes, (child) => child.nodeType),
        rows: overlay.querySelectorAll('.stats-row').length,
        text: text.textContent,
        expected: formatCompactStatsLine(parseCompactStats(message.replace('StatCompactMsg: ', ''))),
        floor: [text.style.minWidth, text.style.minHeight],
        sameElement: text === window.__fullText,
      };
    }, COMPACT_MESSAGE);
    assert.deepEqual([compact.compact, compact.nodes, compact.rows, compact.sameElement], [true, [3], 0, false]);
    assert.equal(compact.text, compact.expected);
    assert.match(compact.text, /^4K120 HEVC HDR/);
    assert.deepEqual(compact.floor, ['', '']);
    // Full again: rows in a new text element
    await app.page.evaluate(() => handleMessage('StatLevelMsg: 2'));
    await sendFullStats(app.page, SHORT_TEXT);
    const full = await rowShape(app.page);
    assert.ok(full.children.length > 20 && full.children.every((child) => child === 'div.stats-row'), JSON.stringify(full.children));
    assert.equal(await app.page.evaluate(() => document.querySelector('#performance-stats .stats-text') === window.__fullText), false);
    // A compact line that comes into the element of the rows (only a direct call does that: a change of the level
    // empties the overlay) leaves one text without the minimum size of the rows
    const direct = await app.page.evaluate(() => {
      showPerformanceStats('4K60 HEVC HDR', true);
      const text = document.querySelector('#performance-stats .stats-text');
      return { nodes: Array.prototype.map.call(text.childNodes, (child) => child.nodeType), text: text.textContent, floor: [text.style.minWidth, text.style.minHeight] };
    });
    assert.deepEqual(direct, { nodes: [3], text: '4K60 HEVC HDR', floor: ['', ''] });
    assert.deepEqual(app.errors, []);
  } finally {
    await app.context.close();
  }
});
