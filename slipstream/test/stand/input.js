// Sends input of every kind to the test PC and compares it with what the PC says it got: HOSTLOG=/path/sunshine.log node input.js
// (the PC has to log everything: min_log_level = 0). OWN=1: with a controller that somebody changed in the settings: A and B have changed
// places, R2 is R1, and the left stick rests a tenth to the right and ends at nine tenths
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const stand = require('./stand'), { host, paired } = require('./pair');
global.Log = { say: text => console.log('log:', text), once: text => console.log('log:', text) };
global.addEventListener = () => {};
for (const file of ['link.js', 'input.js']) vm.runInThisContext(fs.readFileSync(path.join(stand.web, file), 'utf8'), { filename: file });
const pause = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const pcWorker = await host(), { pc, state } = await paired(pcWorker);
  const apps = await pcWorker.ask('apps', { pc });
  const order = { ip: pc.ip, width: 640, height: 360, fps: 30, bitrate: 2000, codec: 0, tenBit: false, hdr: false, colors: 1, fullRange: 0, channels: 2, soundMs: 5, packetSize: 1392, pads: 1, adapt: false };
  const { key, url } = await pcWorker.ask('launch', { pc, app: apps[0].id, resume: state.game === apps[0].id, order });
  const [link, Input, Rumble] = vm.runInThisContext('[makeLink(), Input, Rumble]');
  const session = new Int32Array(new SharedArrayBuffer(16)).fill(1), now = performance.timeOrigin + performance.now();
  const video = stand.start('video.js', m => ['prepared', 'running', 'first', 'shown', 'end'].includes(m.kind) || console.log('picture:', m.kind, m.text || ''), __dirname + '/track.js', { counts: new SharedArrayBuffer(256) });
  const control = stand.start('control.js', m => {
    if (m.kind === 'arranged') video.postMessage({ session, link, zero: { moment: now, sent: now }, trackId: 1,
      settings: { ip: pc.ip, port: m.video.port, payload: 1376, codec: 0, fps: 30, canSkip: 1, even: 1, ping: Buffer.from(m.video.ping, 'latin1') } });
    else if (!['prepared', 'connected'].includes(m.kind)) console.log('connection:', JSON.stringify(m));
  });
  await Promise.all([video.ready, control.ready]);
  control.postMessage({ link, order: Object.assign({ key, url }, order) });
  if ((await control.until('connected', 'error', 'end')).kind !== 'connected') process.exit(1);

  const log = process.env.HOSTLOG, from = fs.statSync(log).size;
  const pad = { id: 'Xbox Wireless Controller (Vendor: 045e Product: 0b13)', connected: true, timestamp: 1, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  const list = [pad, null, null, null];
  Object.defineProperty(global, 'navigator', { value: { getGamepads: () => list }, configurable: true });
  const own = { map: [1, 0, 2, 3, 4, 5, 6, 5, 8, 9, 10, 11, 12, 13, 14, 15], sticks: [[3277, -29490, 29490], [0, -29490, 29490], [0, -32767, 32767], [0, -32767, 32767]] };
  const input = new Input({ link, rumble: new Rumble(), pads: process.env.OWN ? { [pad.id]: own } : {}, tell: (...what) => console.log('app:', ...what) });
  await pause(100);
  const change = async (what, ms = 60) => (what(), pad.timestamp++, await pause(ms));
  await change(() => (pad.buttons[0].pressed = true));
  await change(() => (pad.axes = [0.5, -1, -0.25, 1]));
  await change(() => (pad.buttons[7].value = 0.6));
  await change(() => (pad.buttons[0].pressed = false, pad.buttons[16].pressed = true));
  await change(() => (pad.buttons[16].pressed = false, pad.buttons[7].value = 0, pad.axes = [0, 0, 0, 0]));
  input.setMouse(true);
  await change(() => (pad.axes = [0, 1, 0, 0.9]), 100);
  await change(() => (pad.buttons[1].pressed = true));
  await change(() => (pad.buttons[1].pressed = false, pad.axes = [0, 0, 0, 0]));
  input.setMouse(false);
  input.press(0x41, 1);
  input.type('Grüße 😀');
  await pause(100);
  list[0] = null;
  await pause(200);
  input.stop();
  Atomics.store(link, 1, 1);
  Atomics.add(link, 0, 1);
  Atomics.notify(link, 0);
  await control.until('end');

  // What the PC wrote down, in short
  const text = fs.readFileSync(log).subarray(from).toString();
  const got = [...text.matchAll(/--begin ([\w ]+) packet--\n([^]*?)--end/g)].map(([, kind, body]) => kind + ': ' + body.trim().split('\n').map(l => l.trim().replace(/\s*\[/, ' [')).join(' '));
  const short = [];
  for (const line of got) short.length && short[short.length - 1].kind === line.split(':')[0] && /move|scroll/.test(line) ? short[short.length - 1].times++ : short.push({ kind: line.split(':')[0], line, times: 1 });
  short.forEach(({ line, times }) => console.log((times > 1 ? times + ' x ' : '') + line));
  console.log('quit:', await pcWorker.ask('quit', { pc }));
  process.exit(0);
})().catch(e => (console.error(e), process.exit(1)));
