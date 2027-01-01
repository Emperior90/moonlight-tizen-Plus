// Checks what goes to the PC when controllers, mouse and text are used, and the worker that carries it there: node input_test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const { A, B, X, L1, R1, SELECT, START, PS, SHARE } = { A: 0, B: 1, X: 2, L1: 4, R1: 5, SELECT: 8, START: 9, PS: 16, SHARE: 17 };

function world() {
  const w = { now: 1000, pads: [null, null, null, null], timers: [], beats: [], heard: [], played: [], last: [], log: [], repeats: 0 };
  const context = vm.createContext({
    performance: { now: () => w.now }, navigator: { getGamepads: () => w.pads }, queueMicrotask: f => f(), console,
    setInterval: (f, every) => w.beats.push({ f, every, at: w.now + every }), clearInterval: id => { if (id) w.beats[id - 1].f = null; }, TextEncoder, SharedArrayBuffer, Atomics, Int32Array, Uint8Array, DataView,
    setTimeout: (f, ms) => w.timers.push({ f, at: w.now + ms }), clearTimeout: id => { if (w.timers[id - 1]) w.timers[id - 1].f = null; }, Log: { say: text => w.log.push(text), once: text => w.log.includes(text) || w.log.push(text) },
    addEventListener() {}, window: { addEventListener() {}, removeEventListener() {} },
  });
  for (const file of ['link.js', 'input.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../web', file), 'utf8'), context);
  vm.runInContext('make = { Input, Rumble, Pads, familyOf, makeLink, LINK, BUTTON }', Object.assign(context, { make: null }));
  const { Input, Rumble, makeLink, LINK } = context.make;
  Object.assign(w, context.make, { context, make: context.make });
  w.link = makeLink();
  w.rumble = new Rumble();
  w.input = new Input({ link: w.link, rumble: w.rumble, tell: (...what) => w.heard.push(what) });
  // The menus have seen before that it is a real one, unless a test forgets that again
  w.known = i => { w.make.Pads.proven[i] = w.pads[i].id; };
  w.pad = (i, more) => (w.pads[i] = Object.assign({
    id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', connected: true, timestamp: w.now, axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })),
    vibrationActuator: { playEffect: (kind, how) => (w.played.push([w.now, how.strongMagnitude, how.weakMagnitude]), Promise.resolve()) },
  }, more), w.known(i), w.pads[i]);
  w.hold = (i, ...buttons) => {
    w.pads[i].buttons.forEach((b, n) => (b.pressed = buttons.includes(n), b.value = +b.pressed));
  };
  // Lets time pass and returns what the PC gets
  w.pass = ms => {
    const got = [];
    for (const end = w.now + ms; w.now < end;) {
      w.now += 1;
      w.timers.forEach(timer => {
        const f = timer.f;
        if (f && timer.at <= w.now) timer.f = null, f();
      });
      w.beats.forEach(beat => {
        if (beat.f && beat.at <= w.now) beat.at += beat.every, beat.f();
      });
      got.push(...w.take());
    }
    return got;
  };
  w.take = () => {
    const got = [];
    for (; w.link[LINK.READ] < w.link[LINK.WRITTEN]; w.link[LINK.READ]++) {
      const at = LINK.INPUT + w.link[LINK.READ] % LINK.SLOTS * LINK.WORDS, length = w.link[at] & 255;
      const v = new DataView(w.link.buffer, 4 * at + 4, length), kind = v.getUint32(4, true);
      assert.equal(v.getUint32(0), length - 4);
      const u16 = i => v.getUint16(i, true);
      const m = { at: w.now, kind, channel: w.link[at] >> 8 & 255 };
      if (kind === 0x0c) {
        assert.deepEqual([u16(8), u16(14), u16(28), u16(32)], [0x1a, 0x14, 0x9c, 0x55]);
        Object.assign(m, { number: u16(10), present: u16(12), buttons: u16(16) | u16(30) << 16, left: v.getUint8(18), right: v.getUint8(19),
          sticks: [20, 22, 24, 26].map(i => v.getInt16(i, true)) });
        // What is held is said again now and then: that is only counted
        const text = JSON.stringify([m.present, m.buttons, m.left, m.right, m.sticks]);
        if (w.last[m.number] === text) {
          w.repeats++;
          continue;
        }
        w.last[m.number] = text;
      } else if (kind === 0x55000004) {
        Object.assign(m, { number: v.getUint8(8), family: v.getUint8(9), abilities: u16(10), buttons: v.getUint32(12, true) });
        w.last[m.number] = '';
      } else if (kind === 7) {
        Object.assign(m, { x: v.getInt16(8), y: v.getInt16(10) });
      } else if (kind === 0x17) {
        m.text = Buffer.from(w.link.buffer, 4 * at + 12, length - 8);
      } else {
        m.first = v.getUint8(8);
        m.amount = length > 9 ? v.getInt16(8) : 0;
        if (kind === 3 || kind === 4) m.code = u16(9);
      }
      got.push(m);
    }
    return got;
  };
  return w;
}
const states = got => got.filter(m => m.kind === 0x0c);
// The worker of the connection with a made-up module in place of control.wasm: a PC that agrees to everything. `other` changes what the
// module answers; look(c) sees every round and tells how it ends (0 = goes on)
function connection(other, look) {
  const buffer = new SharedArrayBuffer(65536), bytes = new Uint8Array(buffer), TEXT = 4096, c = { told: [], sent: [], calls: [], rounds: 0, open: 0 };
  const context = vm.createContext({ console, performance, MessageChannel, SharedArrayBuffer, Atomics, Int32Array, Uint8Array, Uint32Array, DataView, TextEncoder, TextDecoder, crypto: require('crypto').webcrypto,
    postMessage: what => c.told.push(what), importScripts: (...files) => (files.forEach(run), context.serve = (more, work) => (c.work = work)) });
  const run = file => vm.runInContext(fs.readFileSync(path.join(__dirname, '../web', file), 'utf8'), context);
  context.self = context;
  run('control.js');
  const { LINK, makeLink, sendInput } = vm.runInContext('({ LINK, makeLink, sendInput })', context), fields = { netError: 16, key: 32, seed: 64, inbox: 256, outbox: 1024, text: TEXT };
  const module = Object.assign(Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, { value }])), {
    set_key() {}, control_time: what => (what === 4 ? c.open : 7), control_next: () => (c.rounds++, look ? look(c) : 0),
    ask(ip, port, length) {
      const asked = Buffer.from(bytes.slice(TEXT, TEXT + length)).toString(), kind = /streamid=(audio|video|control)/.exec(asked.split('\n')[0]);
      const answer = 'RTSP/1.0 200 OK\r\n' + (/^SETUP/.test(asked) ? `Session: 1;timeout = 90\r\nTransport: server_port=${{ audio: 48000, video: 47998, control: 47999 }[kind[1]]}\r\nX-SS-Connect-Data: 5\r\n` : '') + '\r\n' + (/^DESCRIBE/.test(asked) ? 'a=rtpmap:98 AV1/90000\r\n' : '');
      return bytes.set(Buffer.from(answer), TEXT), answer.length;
    },
    control_open: (...how) => (c.calls.push('open ' + how.slice(1).join(' ')), 0), control_close: ms => (c.calls.push('close ' + ms), 0),
    control_send(kind, length, channel, important) { return kind === 0x0206 && c.sent.push([Buffer.from(bytes.slice(1024, 1024 + length)).toString(), channel, important]), 0; },
  }, other);
  c.link = makeLink(), c.at = name => Atomics.load(c.link, LINK[name]), c.set = (name, n) => Atomics.store(c.link, LINK[name], n), c.type = (text, channel = 2, important = true) => sendInput(c.link, channel, important, Buffer.from(text));
  c.error = n => new DataView(buffer).setInt32(16, n, true);
  c.run = () => c.work({ exports: module, memory: { buffer } }, { order: { ip: '10.0.0.2', url: 'rtsp://10.0.0.2:48010', key: new Uint8Array(16), codec: 2, bitrate: 1000, channels: 2 }, link: c.link });
  return c;
}
const tests = {
  'a controller arrives, moves and leaves'() {
    const w = world(), { BUTTON } = w;
    w.pad(1);
    let got = w.pass(8);
    assert.deepEqual(got.map(m => m.kind), [0x55000004, 0x0c]);
    assert.deepEqual([got[0].number, got[0].family, got[0].abilities, got[0].channel, got[0].buttons], [1, 1, 3, 0x11, 0x20f7ff]);
    assert.deepEqual([got[1].number, got[1].present, got[1].buttons], [1, 2, 0]);
    assert.equal(w.pass(500).length, 0);
    w.hold(1, A, PS, SHARE);
    w.pads[1].axes = [1, -1, -0.5, 0.25];
    w.pads[1].buttons[7] = { pressed: true, value: 0.5 };
    got = w.pass(8);
    assert.equal(got.length, 1);
    assert.equal(got[0].buttons, BUTTON.A | BUTTON.HOME | BUTTON.SHARE);
    assert.deepEqual([got[0].left, got[0].right, got[0].sticks.join()], [0, 128, '32767,32767,-16383,-8192']);
    // Gone: everything is let go at once, but only after some seconds it is unplugged
    w.pads[1] = null;
    got = w.pass(3900);
    assert.deepEqual(got.map(m => [m.number, m.present, m.buttons, m.right, m.sticks.join()]), [[1, 2, 0, 0, '0,0,0,0']]);
    got = w.pass(200);
    assert.deepEqual(got.map(m => [m.number, m.present, m.buttons]), [[1, 0, 0]]);
    assert.equal(w.pass(1000).length, 0);
  },
  'a gap in the connection of a controller'() {
    const w = world();
    const pad = w.pad(0);
    w.pass(10);
    w.hold(0, A);
    assert.equal(w.pass(8)[0].buttons, w.BUTTON.A);
    w.pads[0] = null;
    assert.deepEqual(w.pass(2000).map(m => [m.kind, m.present, m.buttons]), [[0x0c, 1, 0]]);
    // Back again: no new arrival, and it goes on where it was
    w.pads[0] = pad;
    assert.deepEqual(w.pass(10).map(m => [m.kind, m.present, m.buttons]), [[0x0c, 1, w.BUTTON.A]]);
    w.hold(0);
    assert.deepEqual(w.pass(6000).map(m => m.buttons), [0]);
    // The log tells how long it was away, but not of a moment that nobody feels
    const lost = () => w.log.filter(line => / weg$/.test(line)).map(line => line.replace(/\d{4}/, n => Math.round(n / 100) / 10 + '…')), back = Object.assign({}, pad);
    assert.deepEqual(lost(), ['Controller 0 war 2… ms weg']);
    w.pads[0] = null; w.pass(40); w.pads[0] = back; w.pass(40);
    assert.equal(lost().length, 1);
    // Two at once: none of them is unplugged because of the other
    w.pad(1);
    w.pass(10);
    w.pads = [null, null];
    assert.deepEqual(w.pass(3000).filter(m => m.present !== 3), []);
    assert.deepEqual(w.pass(2000).map(m => [m.number, m.present]), [[0, 0], [1, 0]]);
    assert.deepEqual(lost().slice(1), ['Controller 0 ist weg', 'Controller 1 ist weg']);
    for (let i = 0; i < 40; i++) w.pads[0] = back, w.pass(200), w.pads[0] = null, w.pass(200);
    assert.equal(lost().length, 30);
  },
  'controllers that the TV only pretends to have stay away until they move'() {
    const w = world();
    w.pad(0, { id: 'Unknown' });
    w.pad(1, { id: 'Broken', axes: [NaN, NaN] });
    w.pad(2, { axes: [0.1, 0, 0, 0] });
    w.pad(3);
    w.Pads.proven.length = 0;
    assert.equal(w.pass(1000).length, 0);
    w.pads.forEach(pad => (pad.timestamp += 500));  // its time says nothing
    w.pads[3].axes[1] = 0.009;
    assert.equal(w.pass(1000).length, 0);
    w.pads[3].axes[1] = 0.03;
    let got = w.pass(10);
    assert.deepEqual(got.map(m => [m.kind, m.number]), [[0x55000004, 3], [0x0c, 3]]);
    w.hold(2, B);
    got = w.pass(10);
    assert.deepEqual(got.map(m => [m.kind, m.number, m.present]), [[0x55000004, 2, undefined], [0x0c, 2, 12], [0x0c, 3, 12]]);
    assert.equal(w.log.length, 1);  // both are of the same kind
  },
  'the family by its name'() {
    const { familyOf } = world();
    const names = {
      'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)': 1, '045e-0b13-Xbox Wireless Controller': 1, 'Xbox Wireless Controller': 1,
      '8BitDo Pro 2': 1, 'Xbox 360 Wireless Receiver': 1, 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)': 2, 'Wireless Controller': 2,
      'Wireless Controller (STANDARD GAMEPAD)': 2, 'DualSense Wireless Controller': 2, 'Sony Interactive Entertainment DualSense': 2, 'Pro Controller': 3,
      'Nintendo Switch Pro Controller': 3, 'Joy-Con (L)': 3, 'USB Gamepad': 0, 'Some Wireless Controller': 0, '': 0,
    };
    for (const [name, family] of Object.entries(names)) assert.equal(familyOf(name), family, name);
  },
  'values that are no numbers, triggers above zero and trembling sticks'() {
    const w = world();
    w.pad(0);
    w.pass(10);
    w.pads[0].buttons[6].value = 0.015;
    w.pads[0].axes = [0.0015, NaN, undefined, 0];
    assert.equal(w.pass(1000).length, 0);
    w.pads[0].axes = [0.5, NaN, 0, 3];
    assert.deepEqual(w.pass(8).map(m => m.sticks.join()), ['16384,0,0,-32767']);
    w.pads[0].axes = [0.0001, NaN, 0, 0];
    assert.deepEqual(w.pass(8).map(m => m.sticks.join()), ['3,0,0,0']);
    w.pads[0].axes = [0, 0, 0, 0];
    assert.deepEqual(w.pass(8).map(m => m.sticks.join()), ['0,0,0,0']);
    w.pads[0].buttons[7].value = 1.2;
    assert.deepEqual(w.pass(8).map(m => [m.left, m.right]), [[0, 255]]);
  },
  'what chose the game is not meant for it'() {
    const w = world();
    w.pad(0);
    w.hold(0, A);
    assert.deepEqual(w.pass(500).map(m => [m.kind, m.buttons]), [[0x55000004, 0x20f7ff], [0x0c, 0]]);
    w.hold(0);
    w.pass(8);
    w.hold(0, A);
    assert.equal(w.pass(8)[0].buttons, w.BUTTON.A);
  },
  'another controller at the same place'() {
    const w = world();
    w.pad(0);
    w.pass(10);
    w.pad(0, { id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)' });
    const got = w.pass(10);
    assert.deepEqual(got.map(m => m.kind), [0x0c, 0x55000004, 0x0c]);
    assert.equal(got[1].family, 2);
    w.hold(0, SHARE);
    assert.equal(w.pass(8)[0].buttons, w.BUTTON.TOUCHPAD);
  },
  'START and SELECT alone, short and long'() {
    for (const [button, flag] of [[START, 'START'], [SELECT, 'SELECT']]) {
      const w = world();
      w.pad(0);
      w.pass(10);
      w.hold(0, button);
      assert.equal(w.pass(60).length, 0);
      w.hold(0);
      let got = w.pass(200);
      assert.deepEqual(got.map(m => m.buttons), [w.BUTTON[flag], 0]);
      assert.ok(got[1].at - got[0].at >= 50);
      w.hold(0, button);
      got = w.pass(400);
      assert.equal(got.length, 1);
      assert.equal(got[0].buttons, w.BUTTON[flag]);
      w.hold(0);
      assert.deepEqual(w.pass(100).map(m => m.buttons), [0]);
      assert.equal(w.heard.length, 0);
    }
  },
  'SELECT with another button goes on at once'() {
    const w = world();
    w.pad(0);
    w.pass(10);
    w.hold(0, SELECT);
    w.pass(20);
    w.hold(0, SELECT, A);
    assert.equal(w.pass(8)[0].buttons, w.BUTTON.SELECT | w.BUTTON.A);
  },
  'both for a second open the menu, the game notices nothing'() {
    const w = world();
    w.pad(0);
    w.pass(10);
    w.hold(0, START);
    w.pass(40);
    w.hold(0, START, SELECT);
    assert.equal(w.pass(990).length, 0);
    assert.equal(w.heard.length, 0);
    w.pass(20);
    assert.deepEqual(w.heard, [['menu']]);
    w.input.pause(true);
    assert.equal(w.pass(100).length, 0);
    w.hold(0, A);
    assert.equal(w.pass(100).length, 0);
    w.input.pause(false);
    assert.equal(w.pass(100).length, 0);
    w.hold(0);
    w.pass(10);
    w.hold(0, A);
    assert.equal(w.pass(8)[0].buttons, w.BUTTON.A);
    assert.equal(w.heard.length, 1);
  },
  'both for a short time go to the game'() {
    const w = world();
    w.pad(0);
    w.pass(10);
    w.hold(0, START, SELECT);
    assert.equal(w.pass(500).length, 0);
    w.hold(0);
    assert.deepEqual(w.pass(400).map(m => m.buttons), [w.BUTTON.START | w.BUTTON.SELECT, 0]);
  },
  'what is held is said again ten times a second, what is not held never'() {
    const w = world();
    w.pad(0);
    w.pass(1000);
    assert.equal(w.repeats, 0);
    w.hold(0, A);
    w.pass(1000);
    assert(w.repeats >= 9 && w.repeats <= 10, w.repeats);
    w.hold(0);
    w.pass(8);
    w.repeats = 0;
    w.pass(1000);
    assert.equal(w.repeats, 0);
  },
  'a keyboard: places instead of letters, no repeats, nothing from the remote'() {
    const w = world(), on = {};
    w.context.document = { addEventListener: (name, how) => (on[name] = how), removeEventListener() {} };
    const surface = { addEventListener: (name, how) => (on['surface ' + name] = how), removeEventListener() {} };
    w.input.listen(surface);
    const key = (kind, code, keyCode, more) => on[kind](Object.assign({ code, keyCode, preventDefault() {} }, more));
    key('keydown', 'KeyY', 90);  // the Z of a German keyboard
    key('keydown', 'KeyY', 90);
    key('keyup', 'KeyY', 90);
    key('keydown', '', 10009);   // Return on the remote
    key('keydown', '', 65);
    key('keydown', 'Semicolon', 192, { shiftKey: true });
    assert.deepEqual(w.take().map(m => [m.kind, m.code & 255]), [[3, 0x59], [4, 0x59], [3, 65], [3, 0xba]]);
    w.input.pause(true);         // the menu lets go of everything
    assert.deepEqual(w.take().filter(m => m.kind < 5).map(m => [m.kind, m.code & 255]), [[4, 65], [4, 0xba]]);
  },
  'a TV that makes a remote out of the controller as well'() {
    const w = world(), on = {};
    w.context.document = { addEventListener: (name, how) => (on[name] = how), removeEventListener() {} };
    w.input.listen({ addEventListener() {}, removeEventListener() {} });
    const key = (kind, code, keyCode, key = '') => on[kind]({ code, keyCode, key, preventDefault() {} });
    w.pad(0);
    w.pass(10);
    w.hold(0, A);
    assert.deepEqual(w.pass(8).map(m => m.kind), [0x0c]);
    key('keydown', 'Enter', 13);
    key('keyup', 'Enter', 13);
    assert.equal(w.take().length, 0);
    w.pass(300);
    key('keydown', 'Enter', 13);  // a real one
    key('keyup', 'Enter', 13);
    assert.deepEqual(w.take().map(m => m.kind), [3, 4]);
    // The left stick becomes an arrow for it. The other directions still come from the remote itself
    const typed = (code, keyCode) => (key('keydown', code, keyCode), key('keyup', code, keyCode), w.take().filter(m => m.kind < 5).map(m => m.kind).join(' '));
    w.pads[0].axes = [0, -0.6, 0, 0];
    w.pass(300);
    assert.deepEqual([typed('ArrowUp', 38), typed('ArrowDown', 40), typed('ArrowLeft', 37)], ['', '3 4', '3 4']);
    w.pads[0].axes = [0.02, 0.02, 0, 0];
    w.pass(8);
    assert.equal(typed('ArrowUp', 38), '3 4');
    // The colours and Return have places of a keyboard, and the pause button of the remote has a number of one
    key('keydown', 'F2', 404, 'ColorF1Green');
    key('keydown', 'Escape', 10009, 'XF86Back');
    key('keydown', '', 19, 'MediaPause');
    assert.equal(w.take().length, 0);
    key('keydown', 'Pause', 19, 'Pause');
    key('keydown', '', 229, 'Unidentified');
    assert.deepEqual(w.take().map(m => m.code & 255), [0x13]);
  },
  'through the menus: aslant, springing back, bouncing, twice'() {
    const w = world(), steps = [];
    Object.assign(w.context, { document: { hidden: false }, Element: class {}, out: {} });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../web/ui.js'), 'utf8') + ';Object.assign(out, { UI, MenuPads });', w.context);
    const { UI, MenuPads } = w.context.out, pad = w.pad(0);
    UI.act = (name, repeated) => steps.push(name + (repeated ? '+' : ''));
    MenuPads.start();
    const after = (ms, change) => (steps.length = 0, change && change(), w.pass(ms), steps.join(' '));
    assert.equal(after(100), '');
    // Aslant and trembling: one direction, and it stays
    for (let i = 0; i < 20; i++) after(16, () => (pad.axes = i & 1 ? [0.69, 0.71, 0, 0] : [0.71, 0.69, 0, 0]));
    assert.equal(after(330, () => (pad.axes = [0.6, 0.62, 0, 0])).replace(/right\+/g, '').trim(), '');
    assert.equal(after(120, () => (pad.axes = [-0.6, 0, 0, 0])), '');  // springs back
    assert.equal(after(300, () => (pad.axes = [0, 0, 0, 0])), '');
    assert.equal(after(100, () => (pad.axes = [-0.6, 0, 0, 0])), 'left');
    after(100, () => (pad.axes = [0, 0, 0, 0]));
    // A bounce of the cross
    assert.equal(after(50, () => w.hold(0, 13)), 'down');
    assert.equal(after(20, () => w.hold(0)), '');
    assert.equal(after(100, () => w.hold(0, 13)), '');
    assert.equal(after(100, () => w.hold(0)), '');
    assert.equal(after(600, () => w.hold(0, 13)), 'down down+ down+');
    after(100, () => w.hold(0));
    // The same button twice within a moment, and the same press as a key
    assert.equal(after(30, () => w.hold(0, A)), 'ok');
    after(30, () => w.hold(0));
    assert.equal(after(30, () => w.hold(0, A)), '');
    after(200, () => w.hold(0));
    steps.length = 0;
    UI.hear('key', 'ok', false);
    assert.equal(steps.join(), 'ok');
    assert.equal(after(30, () => w.hold(0, A)), '');
    after(200, () => w.hold(0));
    assert.equal(after(30, () => w.hold(0, B)), 'back');
  },
  'a controller that somebody changed in the settings: buttons'() {
    const w = world(), { BUTTON } = w, id = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', map = [1, 0, 2, 3, 4, 7, 5, 6, 8, 9, 10, -1, 12, 13, 14, 8];
    w.input.own = { [id]: { map } };
    w.pad(0);
    w.pad(1, { id: 'Another one' });
    w.pass(10);
    const press = (i, buttons, pulls = {}) => {
      w.hold(i, ...buttons);
      for (const [n, value] of Object.entries(pulls)) w.pads[i].buttons[n] = { pressed: value > 0.5, value };
      const got = states(w.pass(8)), last = got[got.length - 1];
      w.hold(i);
      w.pass(300);
      return last && [last.buttons, last.left, last.right];
    };
    assert.deepEqual(press(0, [A]), [BUTTON.B, 0, 0]);
    assert.deepEqual(press(0, [B]), [BUTTON.A, 0, 0]);
    assert.deepEqual(press(0, [A, B, X]), [BUTTON.A | BUTTON.B | BUTTON.X, 0, 0]);
    assert.equal(press(0, [11]), undefined);  // R3 is nothing now
    assert.deepEqual(press(0, [PS, SHARE, 11]), [BUTTON.HOME | BUTTON.SHARE, 0, 0]);  // what isn't in the list stays
    assert.deepEqual(press(1, [A, 11]), [BUTTON.A | BUTTON.R3, 0, 0]);  // the other one isn't touched
    // R1 pulls the right trigger all the way, the left trigger presses R1 after a third of its way, the right one pulls the left one
    assert.deepEqual(press(0, [R1]), [0, 0, 255]);
    assert.equal(press(0, [], { 6: 0.29 }), undefined);
    assert.deepEqual(press(0, [], { 6: 0.31 }), [BUTTON.R1, 0, 0]);
    assert.deepEqual(press(0, [], { 7: 0.5 }), [0, 128, 0]);
    // SELECT is on two buttons now. Alone at its old place it waits for START as ever, at the new one it doesn't
    assert.deepEqual(press(0, [15]), [BUTTON.SELECT, 0, 0]);
    w.hold(0, SELECT);
    assert.equal(states(w.pass(60)).length, 0);
    // The combinations of the app mean the real buttons
    w.hold(0, SELECT, START);
    w.heard.length = 0;
    assert.equal(states(w.pass(1300)).length, 0);
    assert.deepEqual(w.heard, [['menu']]);
    w.hold(0);
    w.pass(300);
    w.hold(0, 15, START);  // SELECT and START for the game, but not for the app
    w.heard.length = 0;
    assert.equal(states(w.pass(1500)).pop().buttons, BUTTON.SELECT | BUTTON.START);
    assert.deepEqual(w.heard, []);
    w.hold(0);
    w.pass(300);
    // As a mouse it is what it was: A clicks, and not B
    w.input.setMouse(true);
    w.pass(50);
    w.hold(0, A);
    assert.deepEqual(w.pass(50).filter(m => m.kind === 8).map(m => m.first), [1]);
  },
  'a controller that somebody changed in the settings: sticks'() {
    const w = world(), id = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', at = share => Math.round(share * 32767);
    w.input.own = { [id]: { sticks: [[at(0.1), at(-0.7), at(0.9)], [at(-0.05), at(-1), at(0.8)], [0, -32767, 32767], [0, -32767, 32767]] } };
    w.pad(0);
    w.pass(10);
    const move = (...axes) => (w.pads[0].axes = axes, states(w.pass(8)).pop().sticks), near = (got, want) => got.forEach((value, i) => assert.ok(Math.abs(value - at(want[i])) < 40, got + ' instead of ' + want.map(at)));
    near(move(0.1, 0.05, 0, 0), [0, 0, 0, 0]);
    near(move(0.9, -0.8, 1, -1), [1, 1, 1, 1]);
    near(move(1, -1, 0.5, 0), [1, 1, 0.5, 0]);  // further than ever measured: still the end
    near(move(-0.7, 1, 0, 0.5), [-1, -1, 0, -0.5]);
    near(move(0.5, 0.05, 0, 0), [0.5, 0, 0, 0]);
    near(move(-0.3, 0.05, 0, 0), [-0.5, 0, 0, 0]);
    // Without a break in the middle
    const near0 = [0.08, 0.09, 0.1, 0.11, 0.12].map(x => move(x, 0.05, 0, 0)[0]);
    assert.ok(near0.every((value, i) => !i || value > near0[i - 1] && value - near0[i - 1] < 500), near0.join());
  },
  'leave and numbers'() {
    const w = world();
    w.pad(0);
    w.pass(10);
    w.hold(0, SELECT, L1, R1, X);
    w.pass(300);
    w.hold(0, SELECT, L1, R1, START);
    w.pass(300);
    assert.deepEqual(w.heard, [['numbers'], ['leave']]);
  },
  'the buttons of leave and numbers belong to the app until they are let go'() {
    const w = world(), { BUTTON } = w;
    w.pad(0);
    w.pass(10);
    for (const last of [X, START]) {
      // All at once, then one after the other let go: the game gets nothing
      for (const now of [[SELECT, L1, R1, last], [L1, R1, last], [R1], []]) {
        w.hold(0, ...now);
        assert.deepEqual(states(w.pass(300)), []);
      }
      // One after the other: what comes before the last one still is for the game, and then it lets go of it. SELECT stays held, and for the game a new press counts again
      w.hold(0, SELECT);
      w.pass(8);
      w.hold(0, SELECT, L1, R1);
      assert.deepEqual(states(w.pass(50)).map(m => m.buttons), [BUTTON.SELECT | BUTTON.L1 | BUTTON.R1]);
      w.hold(0, SELECT, L1, R1, last);
      assert.deepEqual(states(w.pass(300)).map(m => m.buttons), [0]);
      w.hold(0, SELECT, A);
      assert.deepEqual(states(w.pass(300)).map(m => m.buttons), [BUTTON.A]);
      w.hold(0);
      w.pass(300);
      // SELECT a moment earlier than the rest: it was still held back, and stays so
      w.hold(0, SELECT);
      w.pass(16);
      w.hold(0, SELECT, L1, R1, last);
      assert.deepEqual(states(w.pass(300)), []);
      w.hold(0);
      assert.deepEqual(states(w.pass(300)), []);
      w.hold(0, L1);
      assert.deepEqual(states(w.pass(300)).map(m => m.buttons), [BUTTON.L1]);
      w.hold(0);
      w.pass(300);
    }
    assert.deepEqual(w.heard.map(String), ['numbers', 'numbers', 'numbers', 'leave', 'leave', 'leave']);
    // As a mouse: the combination doesn't click
    w.input.setMouse(true);
    w.hold(0, SELECT, L1, R1, X);
    assert.deepEqual(w.pass(300), []);
    w.hold(0);
    assert.deepEqual(w.pass(300), []);
    w.hold(0, A);
    assert.equal(w.pass(300).length, 1);
  },
  'a menu releases everything'() {
    const w = world();
    w.pad(0);
    w.pads[0].axes[0] = 1;
    w.hold(0, B);
    w.pass(10);
    w.input.pause(true);
    const got = states(w.take());
    assert.deepEqual(got.map(m => [m.buttons, m.sticks.join()]), [[0, '0,0,0,0']]);
    w.input.pause(false);
    assert.deepEqual(states(w.take()).map(m => [m.buttons, m.sticks[0]]), [[0, 32767]]);
  },
  'the controller as a mouse'() {
    const w = world();
    w.pad(0);
    w.pass(10);
    w.input.setMouse(true);
    w.pads[0].axes = [1, 0, 0, -1];
    w.hold(0, A);
    const got = w.pass(500);
    const x = got.filter(m => m.kind === 7).reduce((sum, m) => sum + m.x, 0), wheel = got.filter(m => m.kind === 10).reduce((sum, m) => sum + m.amount, 0);
    assert.ok(Math.abs(x - 1000) < 12, x);
    assert.ok(Math.abs(wheel - 900) < 40, wheel);
    assert.deepEqual(got.filter(m => m.kind === 8).map(m => m.first), [1]);
    assert.equal(states(got).length, 0);
    w.pads[0].axes = [0, 0, 0, 0];
    w.hold(0);
    assert.deepEqual(w.pass(10).map(m => [m.kind, m.first]), [[9, 1]]);
    w.hold(0, START);
    w.pass(1010);
    assert.equal(w.input.mouse, false);
    assert.equal(states(w.pass(300)).length, 0);
    w.hold(0);
    w.pass(10);
    w.hold(0, B);
    assert.equal(w.pass(8)[0].buttons, w.BUTTON.B);
    assert.deepEqual(w.heard, [['mouse', true], ['mouse', false]]);
  },
  'nobody touches anything: fewer looks, and the first press still arrives'() {
    const w = world();
    let looks = 0;
    const read = w.input.pads.read, during = ms => (looks = 0, w.pass(ms), looks);
    w.input.pads.read = function () { looks++; return read.call(this); };
    w.pass(100);
    assert.equal(during(1000), 20);  // no controller at all
    w.pad(0);
    w.pass(50);
    assert.equal(during(9000), 1125);
    w.pass(2000);
    assert.equal(during(1000), 50);
    w.hold(0, A);
    assert.equal(w.pass(20).length, 1);
    assert.equal(during(1000), 125);
    w.input.pause(true);
    w.pass(100);
    assert.equal(during(1000), 0);  // the menu looks itself
    w.input.pause(false);
    assert.equal(during(1000), 125);
  },
  'a full queue loses nothing'() {
    const w = world();
    w.pad(0);
    const { LINK } = w;
    w.link[LINK.WRITTEN] = LINK.SLOTS;
    for (let i = 0; i < 5; i++) w.input.read(w.now += 5);
    w.link[LINK.READ] = LINK.SLOTS;
    assert.deepEqual(w.pass(10).map(m => m.kind), [0x55000004, 0x0c]);
  },
  async 'the connection: input goes out in order, and counts as arrived only when the PC has confirmed it'() {
    const seen = [], c = connection({}, c => {
      seen.push([c.at('READ'), c.at('THERE')].join());
      if (c.rounds === 3) c.open = 1, c.type('three', 5, false);  // from now on something is on its way
      if (c.rounds === 6) c.open = 0;
      if (c.rounds === 8) c.type('four'), c.set('STOP', 1);
      return 0;
    });
    c.type('one'), c.type('two');
    await c.run();
    assert.deepEqual(c.sent, [['one', 2, 1], ['two', 2, 1], ['three', 5, 0], ['four', 2, 1]], 'what was pressed in the last moment still goes out');
    assert.equal(seen.join(' '), '2,0 2,2 2,2 3,2 3,2 3,2 3,3 3,3');  // what is seen in one round was written in the one before
    assert.deepEqual(c.calls, ['open 47999 5 5000', 'close 300']);
    assert.deepEqual(c.told.map(one => one.kind + (one.reason ? ' ' + one.reason : '')), ['arranged', 'connected', 'end app']);
  },
  async 'the connection: what the module can\u2019t send any more is not taken for sent'() {
    let n = 0;
    const c = connection({ control_send: kind => (kind === 0x0206 && ++n === 2 ? -1 : 0) }, c => (c.rounds < 5 ? 0 : -1));
    c.type('one'), c.type('two'), c.type('three');
    await c.run();
    assert.deepEqual([c.at('READ'), c.at('THERE') < 2, n], [1, true, 2]);
    assert.deepEqual([c.calls.pop(), c.told.pop()], ['close 0', { kind: 'end', reason: 'gone', code: 0 }]);
  },
  async 'the connection: a try that fails gives its socket back'() {
    for (const [answer, reason] of [[-1, 'socket'], [-2, 'refused'], [-3, 'silent']]) {
      const c = connection({ control_open: () => (c.calls.push('open'), c.error(-14), answer) });
      const e = await c.run().then(() => null, e => e);
      assert.deepEqual([e && e.step, e && e.reason, e && e.message, c.calls.join()], ['CONTROL', reason, `CONTROL: ${reason} (-14)`, 'open,close 0']);
    }
  },
  'text in whole characters'() {
    const w = world(), text = 'Grüße aus Köln 😀😀 – und noch ein längerer Satz ß';
    w.input.type(text);
    const got = w.take();
    assert.ok(got.length > 1 && got.every(m => m.text.length <= 32 && !m.text.toString().includes('\ufffd')));
    assert.equal(Buffer.concat(got.map(m => m.text)).toString(), text);
    w.input.press(0x5b);
    assert.deepEqual(w.take().map(m => [m.kind, m.code]), [[3, 0x805b], [4, 0x805b]]);
  },
  async 'rumble: not too often, again before it ends, quiet in the menu'() {
    const w = world();
    // Time passes here with answers of the browser in between
    const pass = async ms => {
      for (const end = w.now + ms; w.now < end;) w.pass(5), await new Promise(setImmediate);
    };
    w.pad(0);
    await pass(100);
    for (let i = 1; i <= 100; i++) w.rumble.set(0, i * 600, 0), await pass(5);
    assert.ok(w.played.length >= 5 && w.played.length <= 6, w.played.length);
    await pass(100);
    assert.ok(Math.abs(w.played.pop()[1] - 60000 / 65535) < 0.01);
    w.played.length = 0;
    await pass(3000);
    assert.equal(w.played.length, 4);
    // Off and on again at once: off never waits, on keeps its distance
    w.played.length = 0;
    w.rumble.set(0, 30000, 0);
    await pass(100);
    w.rumble.set(0, 0, 0);
    assert.deepEqual(w.played.map(p => p[1] > 0), [true, false]);
    w.played.length = 0;
    await pass(2000);
    assert.equal(w.played.length, 0);
    w.rumble.set(0, 60000, 0);
    w.input.pause(true);
    assert.equal(w.played.pop()[1], 0);
    w.played.length = 0;
    w.rumble.set(0, 0, 65535);
    await pass(1500);
    assert.equal(w.played.length, 0);  // the motors stand already
    w.input.pause(false);
    assert.deepEqual(w.played.pop().slice(1), [0, 1]);
    w.rumble.set(0, 0, 0);
    assert.deepEqual(w.played.pop().slice(1), [0, 0]);
    w.played.length = 0;
    await pass(3000);
    assert.equal(w.played.length, 0);
  },
  async 'rumble: a browser that never answers, one that refuses, and a controller without motors'() {
    const w = world();
    const pass = async ms => {
      for (const end = w.now + ms; w.now < end;) w.pass(5), await new Promise(setImmediate);
    };
    w.pad(0);
    const motors = w.pads[0].vibrationActuator;
    motors.playEffect = (kind, how) => (w.played.push(how.strongMagnitude), new Promise(() => {}));
    for (let i = 1; i <= 200; i++) w.rumble.set(0, i * 300, 0), await pass(5);
    assert.ok(w.played.length >= 2 && w.played.length <= 4, w.played.length);  // not more than two unanswered ones
    w.rumble.set(0, 0, 0);
    assert.equal(w.played.pop(), 0);
    await pass(1000);
    motors.playEffect = () => Promise.resolve('invalid-parameter');
    assert.equal(w.log.filter(text => text.includes('Vibration')).length, 0);
    w.rumble.set(0, 9000, 0);
    await pass(1000);
    assert.equal(w.log.filter(text => text.includes('Vibration')).length, 1);
    w.pads[0].vibrationActuator = null;
    w.rumble.set(0, 0, 9000);
    await pass(1000);
  },
};
(async () => {
  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test();
      console.log('ok   ' + name);
    } catch (e) {
      failed++;
      console.log('FAIL ' + name + '\n' + (e.stack || e).split('\n').slice(0, 12).join('\n'));
    }
  }
  process.exit(failed ? 1 : 0);
})();
