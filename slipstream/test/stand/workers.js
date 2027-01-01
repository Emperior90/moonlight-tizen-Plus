// node workers.js : what only the real workers can show, without a PC. The page tests put made-up ones in their place.
// Does the measured rate of the TV reach the picture module? What does the connection say when the PC lacks a format, or both of the good
// ones? And is the film of „Fernseher prüfen“ what the page says about it, and silent?
'use strict';
const net = require('net'), { parentPort, Worker } = require('worker_threads'), stand = require('./stand');
if (parentPort) return void (module.exports = tv => { tv.SideThreadElementaryMediaTrack = { appendPacketSync: (id, { pts }, data) => parentPort.postMessage({ kind: 'given', id, pts, t: performance.now(), loud: id === 2 && new Int16Array(data.slice().buffer).some(v => v) }) }; });
let bad = 0;
const expect = (what, fine, seen) => { if (!fine) bad++; console.log(`${fine ? 'ok  ' : 'BAD '} ${what}${fine ? '' : '   ' + JSON.stringify(seen)}`); };
const link = () => new Int32Array(new SharedArrayBuffer(4 * (16 + 128 * 16))), text = 'a=x-ss-general.encryptionRequested:0\na=fmtp:97 surround-params=21101\n';

async function rate() {
  const module = stand.wasm('video'), wants = {}, memory = new WebAssembly.Memory({ initial: 768, maximum: 768, shared: true });
  for (const { module: from, name, kind } of WebAssembly.Module.imports(module)) (wants[from] = wants[from] || {})[name] = kind === 'memory' ? memory : () => 0;
  const at = new WebAssembly.Instance(module, wants).exports.tvRate.value / 4, now = Date.now(), video = stand.start('video.js', null, __filename); await video.ready;
  video.postMessage({ session: new Int32Array(new SharedArrayBuffer(16)).fill(1), link: link(), zero: { moment: now, sent: now }, trackId: 1, settings: { ip: '127.0.0.1', port: 47998, payload: 1376, codec: 0, fps: 60, canSkip: 0, even: 1, rate: 59.94, ping: [1, 2, 3, 4] } });
  const { buffer, even } = await video.until('running', 'error'), told = buffer && new Uint32Array(buffer)[at]; expect('the picture module knows the rate that the page has measured', told === 59940000, told);
  expect('the page writes „Priorität beim Spielen“ where the module looks for it', buffer && new Int32Array(buffer)[even / 4] === 1, even); await video.terminate();
}

async function formats() {
  let offer = ''; const server = net.createServer(socket => { let got = ''; socket.on('error', () => {}).on('data', d => {
    if (!/\r\n\r\n/.test(got += d)) return; const [method, target] = got.split(' '), kind = (/streamid=(\w+)/.exec(target) || [])[1];
    socket.end(`RTSP/1.0 ${method === 'ANNOUNCE' ? '455 No' : '200 OK'}\r\nSession: ABC;timeout = 90\r\nTransport: server_port=${{ audio: 48000, video: 47998, control: 47999 }[kind]}\r\n\r\n${method === 'DESCRIBE' ? text + offer : ''}`);
  }); });
  await new Promise(done => server.listen(0, '127.0.0.1', done)); const HEVC = 'sprop-parameter-sets=AAAAAU\n', AV1 = 'a=rtpmap:98 AV1/90000\n', seen = [];
  for (const [has, codec] of [[HEVC + AV1, 2], [HEVC, 2], [AV1, 1], ['', 2], ['', 1], ['', 0]]) {
    offer = has; const control = stand.start('control.js'); await control.ready;
    control.postMessage({ link: link(), order: { ip: '127.0.0.1', key: new Uint8Array(16), url: `rtsp://127.0.0.1:${server.address().port}`, width: 1280, height: 720, fps: 60, bitrate: 20000, codec, channels: 2, soundMs: 5, packetSize: 1392 } });
    seen.push((await control.until('error', 'connected')).reason); await control.terminate();
  }
  server.close(); expect('a PC without HEVC and AV1 is told apart from one that only lacks one of them', seen.join() === '455,codec,codec,codecs,codecs,455', seen);
}

async function film() {
  const said = [], given = [[], [], []], worker = new Worker(__dirname + '/worker.js', { workerData: { web: stand.web, addon: `${process.env.STAND_TMP || '/tmp'}/slipstream-sockets.node`, script: 'speakers.js', tv: __filename } });
  await new Promise((done, broken) => {
    worker.on('error', broken).on('message', m => (m.kind === 'given' ? given[m.id].push(m) : (said.push(m.name || m.kind), m.kind === 'end' && done())));
    worker.postMessage({ session: new Int32Array(new SharedArrayBuffer(8)), picture: 1, sound: 2, channels: 2, groups: [1, 3, 8] });
  });
  await worker.terminate();
  const parts = [0, 1, 2].map(n => given[1].filter(one => Math.floor(one.pts / 1.5) === n)), at = (all, n) => all.map((one, i) => i % n && one.t - all[i - i % n].t).every(ms => ms < 15);
  expect('the film: 60 pictures one after the other, eight times three and eight times eight at once', said.join() === '1,3,8,end' && parts.map(all => all.length).join() === '60,24,64' && at(parts[1], 3) && at(parts[2], 8), [said, parts.map(all => all.length)]);
  expect('… without a sound', given[2].length > 300 && !given[2].some(one => one.loud), [given[2].length, given[2].filter(one => one.loud).length]);
}

rate().then(formats).then(film).then(() => (console.log(bad ? bad + ' bad' : 'all ok'), process.exit(bad ? 1 : 0)), e => (console.error('FAILED', e), process.exit(1)));
