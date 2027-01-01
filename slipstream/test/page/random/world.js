// Runs in the page before the scripts of the app: a virtual clock, a made-up TV, PCs that behave like Sunshine, workers, and the watch over
// everything that must never happen. Everything depends only on window.CONF, so a run can be repeated.
(() => {
const CONF = window.CONF, seed = CONF.seed;
const real = { setTimeout: setTimeout.bind(window), clearTimeout: clearTimeout.bind(window), now: performance.now.bind(performance), Date, raf: requestAnimationFrame.bind(window) };

// ---- chance: one row of numbers for each purpose, so that a step that is left out doesn't change the others ----
const hash = text => { let h = 2166136261; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return h >>> 0; };
const row = n => () => { n = n + 0x6d2b79f5 | 0; let t = Math.imul(n ^ n >>> 15, 1 | n); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const rows = {}, chance = name => (rows[name] = rows[name] || row(hash(seed + ':' + name)))();
const between = (name, a, b) => a + chance(name) * (b - a), often = (name, share) => chance(name) < share, one = (name, list) => list[Math.floor(chance(name) * list.length)];
Math.random = () => chance('Math.random');
Object.defineProperty(crypto, 'getRandomValues', { value: list => { for (let i = 0; i < list.length; i++) list[i] = Math.floor(chance('crypto') * 4294967296); return list; } });

// ---- the clock ----
const ORIGIN = CONF.origin || 1.79e12, clock = { t: 0, wall: 0, count: 0, timers: new Map(), id: 0 };
Object.defineProperty(performance, 'now', { value: () => clock.t });
Object.defineProperty(performance, 'timeOrigin', { value: ORIGIN });
const wall = () => Math.floor(ORIGIN + clock.t + clock.wall);
window.Date = class extends real.Date { constructor(...a) { a.length ? super(...a) : super(wall()); } static now() { return wall(); } };
const add = (kind, how, ms, args, every) => {
  const id = ++clock.id;
  clock.timers.set(id, { id, kind, how, due: clock.t + Math.max(kind === 'frame' ? 0 : 1, +ms || 0), args, every: every && Math.max(1, +ms || 0), n: ++clock.count, from: kind === 'interval' || ms > 4000 || window.TRACE ? new Error().stack.split('\n').slice(3, 7).map(l => l.trim().replace(/http:\/\/[^/]*\//, '')).join(' < ') : '' });
  return id;
};
window.setTimeout = (how, ms, ...args) => add('timeout', how, ms, args);
window.setInterval = (how, ms, ...args) => add('interval', how, ms, args, true);
window.clearTimeout = window.clearInterval = id => { clock.timers.delete(id); };
window.requestAnimationFrame = how => { const frame = 1000 / ((CONF.tv || {}).hz || 60), due = (Math.floor(clock.t / frame + 1e-6) + 1) * frame, id = add('frame', () => how(due), due - clock.t, []); return id; };
window.cancelAnimationFrame = window.clearTimeout;
const channel = new MessageChannel(); let woken = null;
channel.port1.onmessage = () => { const how = woken; woken = null; how(); };
const settle = () => new Promise(done => { woken = done; channel.port2.postMessage(0); });
let outside = 0;  // work of the browser itself that takes real time: the clock waits for it
const waitsFor = promise => { outside++; const end = () => { outside--; }; promise.then(end, end); return promise; };
const bitmap = window.createImageBitmap.bind(window); window.createImageBitmap = (...a) => waitsFor(bitmap(...a));
const blob = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function (done, ...a) { waitsFor(new Promise(end => blob.call(this, b => { end(); done(b); }, ...a))); };
const decode = HTMLImageElement.prototype.decode; HTMLImageElement.prototype.decode = function () { return waitsFor(decode.call(this)); };
const calm = async () => { await settle(); while (outside) { await new Promise(done => real.setTimeout(done, 1)); await settle(); } };

const sim = window.sim = { clock, log: [], faults: [], done: [], pressed: [], commands: [], players: [], workers: [], streams: 0, exits: 0, net: true, hidden: false, last: null };
const note = (...a) => { sim.log.push([Math.round(clock.t), a.join(' ')]); };
sim.note = note;
const fault = (what, more = '') => { const text = more === '' ? what : what + ' :: ' + (typeof more === 'string' ? more : JSON.stringify(more)); if (sim.faults.some(f => f.what === what)) return; sim.faults.push({ what, text, t: Math.round(clock.t), step: sim.step }); note('FAULT ' + text); };
sim.fault = fault;
window.addEventListener('error', e => { if (e.message) fault('error in the page: ' + e.message, (e.error && e.error.stack || '').split('\n').slice(0, 4).join(' ').replace(/http:\/\/[^/]*\//g, '')); });
window.addEventListener('unhandledrejection', e => fault('unhandled rejection: ' + (e.reason && e.reason.message || e.reason), (e.reason && e.reason.stack || '').split('\n').slice(0, 4).join(' ').replace(/http:\/\/[^/]*\//g, '')));

// The clock goes on by `ms`. Every timer that is due runs, in its order, and everything it started ends before the next one
sim.run = async (ms, stop) => {
  const end = clock.t + ms;
  for (;;) {
    let next = null;
    for (const timer of clock.timers.values()) if (timer.due <= end && (!next || timer.due < next.due || timer.due === next.due && timer.n < next.n)) next = timer;
    if (!next) break;
    if (next.due > clock.t) clock.t = next.due;
    if (next.every) next.due = Math.max(clock.t, next.due + next.every), next.n = ++clock.count; else clock.timers.delete(next.id);
    try { next.how(...next.args); } catch (e) { fault('error in a timer: ' + e.message, (e.stack || '').split('\n').slice(0, 4).join(' ').replace(/http:\/\/[^/]*\//g, '')); }
    await calm();
    sim.glance();
    if (stop && stop()) return true;
  }
  clock.t = Math.max(clock.t, end);
  return false;
};
// The TV puts the page to sleep: time passes, and nothing runs
sim.freeze = ms => { clock.t += ms; sim.frozenAt = clock.t; };

// ---- the memory of the TV ----
if (CONF.storage) { localStorage.clear(); for (const name in CONF.storage) localStorage.setItem(name, CONF.storage[name]); }
const shelves = { copies: new Map(Object.entries(CONF.copies || {})), pictures: new Map() };
const doneAt = {};  // a database works off what it is asked in that order: the last value of three in a row stays
sim.shelves = shelves;
Object.defineProperty(window, 'indexedDB', { value: { open() {
  const request = {}, tv = CONF.tv || {};
  if (tv.idbMs < 0) return request;
  setTimeout(() => {
    if (tv.noIdb) return request.error = new Error('no database'), request.onerror && request.onerror();
    request.result = { createObjectStore() {}, transaction(name, mode) {
      const work = { objectStore: () => store }, all = shelves[name], asks = [];
      const ask = how => { const one = {}; asks.push(() => { one.result = how(); }); return one; };
      const store = { put: (value, key) => { if (tv.fullIdb) return ask(() => { throw new Error('QuotaExceededError'); }); const copy = structuredClone(value); return ask(() => { all.set(key, copy); return key; }); }, get: key => ask(() => all.get(key)), getAll: () => ask(() => [...all.keys()].sort().map(key => all.get(key))),
        getAllKeys: () => ask(() => [...all.keys()].sort()), delete: range => ask(() => { for (const key of [...all.keys()]) if (typeof range === 'string' ? key === range : key >= range.lower && key <= range.upper) all.delete(key); }) };
      setTimeout(() => { try { asks.forEach(how => how()); } catch (e) { work.error = e; return work.onabort && work.onabort(); } work.oncomplete && work.oncomplete(); }, (doneAt[name] = Math.max(doneAt[name] || 0, clock.t + between('idb', 1, 12))) - clock.t);
      return work;
    } };
    if (request.onupgradeneeded) request.onupgradeneeded();
    if (request.onsuccess) request.onsuccess();
  }, tv.idbMs || 20);
  return request;
} } });

// ---- the PCs. Each has: id, name, ip, mac, up, refuses, knows, apps, game, wakes (ms, 0 = never), infoMs, launchMs, quitMs … ----
const pcs = sim.pcs = structuredClone(CONF.pcs || []).map(pc => Object.assign({ queue: Promise.resolve(), received: [], http: 47989, https: 47984, knows: true, infoMs: 8, launchMs: 60, quitMs: 50, display: true }, pc, { signedAt: 0, starting: 0 }));
const at = ip => pcs.find(pc => pc.ip === ip);
const later = (ms, how) => setTimeout(how, ms);
class Failure extends Error { constructor(reason, text) { super(text || reason); this.reason = reason; } }

// One request to a PC. `work` runs when the PC gets to it, and says [ms, answer or Failure]. HTTPS requests wait for each other at the PC
const request = (ip, secure, timeout, connect, work) => new Promise((done, broken) => {
  const pc = at(ip); let over = false;
  const end = (how, what) => { if (!over) over = true, clearTimeout(limit), how(what); };
  const fail = (ms, reason, text) => later(ms, () => end(broken, new Failure(reason, text)));
  const limit = later(timeout, () => end(broken, new Failure('silent', 'silent 0')));
  if (!sim.net || !pc || !pc.up) return fail(Math.min(connect, timeout), pc && pc.device ? 'refused' : 'silent', 'silent -113');
  if (pc.refuses || pc.device) return fail(4, 'refused', 'refused -111');
  const go = () => new Promise(free => {
    if (over) return free();
    const [ms, answer] = work(pc);
    if (secure && ms > 1900) pc.starting = clock.t + ms;  // until then it answers no other question of this kind
    later(ms, () => {
      const result = typeof answer === 'function' ? answer() : answer;
      free();
      if (!pc.up) return;  // the answer gets lost; the limit ends it
      if (result === 'lost') return sim.net ? end(broken, new Failure('broken', 'broken -80')) : undefined;
      if (!sim.net) { const again = () => { if (over || !pc.up) return; sim.net ? result instanceof Failure ? end(broken, result) : end(done, result) : later(700, again); }; return later(700, again); }  // TCP sends it again until it arrives
      result instanceof Failure ? end(broken, result) : end(done, result);
    });
  });
  if (secure) pc.queue = pc.queue.then(go); else go();
});
const drawings = {}, drawn = kind => {
  if (kind === 'bad') return new Uint8Array([1, 2, 3, 4]).buffer;
  if (!drawings[kind]) {
    const canvas = document.createElement('canvas'), [w, h] = { big: [300, 400], wide: [460, 215], grey: [130, 180] }[kind];
    canvas.width = w; canvas.height = h; const b = canvas.getContext('2d'); b.fillStyle = kind === 'grey' ? '#888' : '#a35'; b.fillRect(0, 0, w, h); b.fillStyle = '#3cf'; b.fillRect(w / 4, h / 3, w / 3, h / 4);
    drawings[kind] = Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), c => c.charCodeAt(0)).buffer;
  }
  return drawings[kind].slice(0);
};
const codecs = { h264: true, hevc: true, hevc10: true, av1: true, av110: true };
const describe = (pc, open) => ({ id: pc.id, name: pc.name, version: '7.1.431.-1', mac: open ? '00:00:00:00:00:00' : pc.mac || '00:00:00:00:00:00', https: pc.https, game: open ? 0 : pc.game, paired: !open, codecs: Object.assign({}, codecs, pc.codecs) });
// The name of a game, also if the list has changed since it was started
const nameOf = sim.nameOf = (pc, id) => (pc.names = Object.assign({}, pc.names, Object.fromEntries(pc.apps.map(app => [app.id, app.name]))))[id];
const command = (kind, pc, more = {}) => { if (kind === 'launch' && window.PLAY_ && (!PLAY_() || PLAY_().gone)) fault('a game starts after somebody left', [!!PLAY_()]); const c = Object.assign({ kind, pc: pc.id, t: Math.round(clock.t), hidden: sim.hidden, screen: window.UI_ ? window.UI_().layers.map(l => l.root.className.split(' ')[0]).join('|') : '', game: pc.game, name: nameOf(pc, pc.game) }, more); sim.commands.push(c); note('PC ' + pc.name + ' gets ' + kind, JSON.stringify(more)); return c; };
let tokens = 0;
const tasks = {
  async info({ pc, patience }) {
    if (pc.certificate) {
      try {
        return await request(pc.ip, true, patience || 4000, patience ? Math.min(patience, 2000) : 2000, p => (p.id !== pc.id && pc.id ? [p.infoMs, new Failure('other-pc', 'other-pc 0')] : !p.knows ? [p.infoMs, new Failure('unknown-here', 'unknown')] : [p.infoMs, () => describe(p)]));
      } catch (e) {
        if (!['tls', 'other-pc', 'unknown-here', 'refused'].includes(e.reason)) throw e;
        const open = await request(pc.ip, false, 4000, 3000, p => [p.infoMs, () => describe(p, true)]), other = pc.id && open.id !== pc.id;
        if (e.reason === 'refused' && !other) throw e;
        return Object.assign(open, { paired: false, trouble: other ? 'other-pc' : e.reason, text: e.message });
      }
    }
    return Object.assign(await request(pc.ip, false, patience || 4000, 2000, p => [p.infoMs, () => describe(p, true)]), { paired: false });
  },
  async pair({ pc, pin, attempt }) {
    sim.pairsAt = clock.t;
    return request(pc.ip, false, 310000, 3000, p => {
      command('pair', p, { pin });
      if (p.pairing) return [30, new Failure('busy')];
      p.pairing = attempt;
      if (p.typesPin < 0) return [305000, () => { p.pairing = ''; return new Failure('pc-408', 'timeout'); }];
      return [p.typesPin || 3000, () => { if (p.pairing !== attempt) return new Failure('pc-400', 'gone'); p.pairing = ''; if (p.wrongPin) return p.wrongPin--, new Failure('pin'); p.knows = true; return { certificate: 'c' + p.id, identity: { certificate: 'c', key: 'k' + attempt } }; }];
    });
  },
  apps: ({ pc }) => request(pc.ip, true, 8000, 3000, p => (!p.knows ? [5, new Failure('unknown-here')] : p.noApps ? [5, new Failure('pc-503', 'busy')] : [p.appsMs || 10, structuredClone(p.apps)])),
  picture: ({ pc, app }) => request(pc.ip, true, 15000, 3000, p => {
    const kind = (p.pictures || {})[app]; note('picture asked', app, kind || 'none');
    if (!p.knows) return [5, new Failure('unknown-here')];
    if (kind === 'fails') return [p.pictureMs || 10, new Failure('pc-500', 'no')];
    return [p.pictureMs || 10, kind ? drawn(kind) : drawn('grey')];
  }),
  async launch({ pc, app, resume, order }) {
    return request(pc.ip, true, 120000, 3000, p => {
      const best = !(TVs.refusesAtOnce || []).length && !(TVs.refusesPictures || []).length && PLAY_() && wishedFormats(Settings.all, PLAY_().codecs)[0];
      if (best && !sim.lacks && (best.codec !== order.codec || best.tenBit !== order.tenBit)) fault('a format was given up though the TV takes it', [best, order.codec, order.tenBit]);
      const token = ++tokens, c = command('launch', p, { app, resume: !!resume, format: order.codec + (order.tenBit ? '+' : ''), mode: `${order.width}x${order.height}@${order.fps}`, channels: order.channels });
      if (!p.knows) return [10, new Failure('unknown-here')];
      if (resume && !p.game) return [15, new Failure('pc-503', 'No running app to resume')];
      if (!resume && p.game) return [15, new Failure('pc-400', 'An app is already running on this host')];
      if (!resume && !p.apps.some(a => a.id === app)) return [15, new Failure('pc-404', 'Cannot find requested application')];
      if (!p.display) return [300, new Failure('pc-503', 'Failed to initialize video capture/encoding. Is a display connected and turned on?')];
      if (!resume && clock.t < p.signedAt && (p.strict || nameOf(p, app) !== 'Desktop')) return [300, new Failure('pc--1', 'Failed to start the specified application')];  // nobody is signed in yet. strict: a command belongs to „Desktop“, too
      const odd = p.launchOdd && p.launchOdd.length ? p.launchOdd.shift() : null;
      if (odd) p.oddUntil = clock.t + (odd.ms || 0) + 30000;
      return [odd && odd.ms || p.launchMs, () => {
        if (p.up) c.answered = Math.round(clock.t);
        if (odd && odd.fails) return new Failure(odd.fails, odd.text);
        if (!p.up) return 'lost';
        if (!resume) { p.game = app; p.gameSince = clock.t; p.away = p.byHand = p.ghost = false; }
        if (!(p.pending && p.pending.until > clock.t)) p.pending = { token, until: clock.t + 10000 };
        note('the PC holds', p.pending.token, 'answers', token);
        if (odd && odd.lost) return 'lost';
        return { key: [token], url: 'rtsp://1.2.3.4:48010' };
      }];
    });
  },
  async quit({ pc }) {
    await request(pc.ip, true, 30000, 3000, p => {
      command('quit', p, {});
      if (!p.knows) return [10, new Failure('unknown-here')];
      return [p.quitMs, () => { sim.endGame(p); return true; }];
    });
    return (await tasks.info({ pc })).game === 0;
  },
  async wake({ mac, targets }) {
    if (!/[1-9a-f]/i.test(String(mac).replace(/[^\da-f]/gi, ''))) throw new Failure('mac');
    if (!sim.net) throw new Failure('socket');
    const p = pcs.find(one => one.mac === mac);
    if (p) command('wake', p, { targets: targets.length });
    if (p && !p.up && p.wakes && !p.waking) { p.waking = true; later(p.wakes, () => { p.waking = false; if (p.up) return; p.up = true; if (p.moves) p.ip = p.moves, p.moves = ''; note(p.name, 'woke up'); if (p.settles) { p.display = false; later(p.settles, () => (p.display = true)); } if (p.wakes % 3 === 0) p.signedAt = clock.t + p.wakes % 20000; }); }
    return new Promise(done => later(160, () => done(3 * targets.length)));
  },
};
// The game is over at the PC, whoever ended it
sim.endGame = (p, code = 0x80030023) => { if (p.game) note(p.name, 'game ends', p.game); p.game = 0; p.away = p.byHand = false; p.ghost = !(p.session && p.session.connected); if (p.session) p.session.bye('pc', code); };
// Windows puts the PC to sleep: the game stays, the connection is gone
sim.sleeps = p => { p.up = false; p.pending = null; p.session = null; note(p.name, 'falls asleep'); };
sim.goesDown = p => { p.up = false; p.game = 0; p.away = p.byHand = false; p.pending = null; p.session = null; if (p.held) p.held.keys.clear(); note(p.name, 'is off'); };

window.fetch = (address, { mode, signal } = {}) => new Promise((done, broken) => {
  const url = String(address), stopped = () => broken(new DOMException('aborted', 'AbortError'));
  if (signal) signal.addEventListener('abort', stopped);
  if (!/^http:/.test(url)) return void later(between('file', 1, 30), () => done({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
  const [, host, port, path] = /^http:\/\/([^:/]+)(?::(\d+))?(.*)$/.exec(url), known = /^[\d.]+$/.test(host) ? at(host) : CONF.tv && CONF.tv.dns && pcs.find(p => p.name.toLowerCase() === host.toLowerCase().replace(/\..*/, ''));
  if (path.startsWith('/pair')) { if (known && known.pairing && path.includes(known.pairing)) known.pairing = ''; return void later(5, () => done({ ok: true, text: async () => '' })); }
  if (!known || !known.up || !sim.net) return;  // nobody answers: the caller has a limit
  if (known.refuses || known.device) return void later(3, () => broken(new TypeError('Failed to fetch')));
  if (mode === 'no-cors') return void later(known.infoMs, () => done({ type: 'opaque', ok: false, text: async () => '' }));
  if (CONF.tv.unread) return void later(known.infoMs, () => broken(new TypeError('Failed to fetch')));  // the PC doesn't say that a page may read this
  later(known.infoMs, () => done({ ok: true, text: async () => `<?xml version="1.0"?><root status_code="200"><hostname>${known.name}</hostname><uniqueid>${known.id}</uniqueid><HttpsPort>${known.https}</HttpsPort><LocalIP>${known.ip}</LocalIP></root>` }));
});
WebAssembly.compile = () => new Promise(done => later((CONF.tv || {}).moduleMs || 40, () => done({ module: true })));

// ---- the TV ----
let gamepads = sim.gamepads = [];
navigator.getGamepads = () => gamepads;
sim.pad = (i, { id = 'Xbox Wireless Controller', buttons = [], axes = [0, 0, 0, 0], n = 17, motors = true } = {}) => {
  const before = gamepads[i];
  gamepads[i] = { id, index: i, connected: true, mapping: 'standard', axes, buttons: Array.from({ length: n }, (_, k) => ({ pressed: buttons.includes(k), value: buttons.includes(k) ? 1 : 0 })), vibrationActuator: motors ? before && before.vibrationActuator || {
    until: 0, playEffect(kind, { duration, strongMagnitude, weakMagnitude }) { this.until = strongMagnitude || weakMagnitude ? clock.t + duration : clock.t; return new Promise(done => later(Math.min(duration, 100), () => done('complete'))); }, reset() { this.until = clock.t; return Promise.resolve('complete'); } } : null };
};
sim.unplug = i => { gamepads[i] = null; window.dispatchEvent(new Event('gamepaddisconnected')); };
Object.defineProperty(document, 'hidden', { get: () => sim.hidden });
Object.defineProperty(document, 'visibilityState', { get: () => (sim.hidden ? 'hidden' : 'visible') });
sim.hide = on => { if (on === sim.hidden) return; sim.hidden = on; note(on ? 'HIDDEN' : 'SHOWN'); sim.players.forEach(p => p.suspend(on)); document.dispatchEvent(new Event('visibilitychange')); };
let locked = null;
Object.defineProperty(document, 'pointerLockElement', { get: () => locked });
Element.prototype.requestPointerLock = function () { later(5, () => { if (this.isConnected) locked = this, document.dispatchEvent(new Event('pointerlockchange')); }); };
document.exitPointerLock = () => { locked = null; document.dispatchEvent(new Event('pointerlockchange')); };
window.webapis = {
  network: { getIp: () => (CONF.tv.own || (() => { throw new Error('no address'); })()), getSubnetMask: () => '255.255.255.0', getWiFiFrequency: () => [2437, 5500, 5180, 0][seed % 4], getWiFiSignalStrengthLevel: () => seed % 6, getActiveConnectionType: () => (sim.net || !CONF.tv.knowsNet ? 1 : 0) },
  productinfo: { getFirmware: () => 'T-X-1', getModel: () => 'M' }, appcommon: { AppCommonScreenSaverState: { SCREEN_SAVER_ON: 1, SCREEN_SAVER_OFF: 0 }, setScreenSaver: how => { sim.saver = how; } },
};
window.tizen = { systeminfo: { getCapability: () => '9.0' }, tvinputdevice: { registerKey() {} }, tvaudiocontrol: { getOutputMode: () => 'PCM' }, application: { getCurrentApplication: () => ({ exit() { sim.exits++; note('EXIT'); } }) } };

class Track extends EventTarget { constructor(kind) { super(); this.kind = kind; this.trackId = Math.floor(chance('track') * 1e6); this.sessionId = 1; this.isOpen = false; } }
const say = (o, name, more = {}) => o.dispatchEvent(Object.assign(new Event(name), more));
const TVs = CONF.tv || {};
class Source extends EventTarget {
  constructor() { super(); this.readyState = 'detached'; this.tracks = []; this.shown = this.dropped = 0; sim.players.push(this); note('player', sim.players.length, sim.hidden ? 'WHILE HIDDEN' : ''); }
  attach() { this.readyState = 'closed'; later(1, () => !this.dead && say(this, 'sourceclosed')); }
  addVideoTrack(c) { this.mime = c.mimeType; const no = (TVs.refusesAtOnce || []).some(part => c.mimeType.includes(part)) || c.height > 2160 || TVs.mostFps && !TVs.lateFps && c.framerateNum / (c.framerateDen || 1) > TVs.mostFps; note('track', c.mimeType, `${c.width}x${c.height}@${c.framerateNum}`, no ? 'refused' : ''); if (no) throw Object.assign(new Error('unsupported'), { name: 'NotSupportedError' }); const t = new Track('v'); this.tracks.push(t); return t; }
  addAudioTrack(c) { if (TVs.most && +(/(\d)_1$/.exec(c.channelLayout) || [0, 1])[1] + 1 > TVs.most) throw Object.assign(new Error('unsupported channel layout'), { name: 'NotSupportedError' }); const t = new Track('a'); this.tracks.push(t); return t; }
  open() { this.readyState = 'open-pending'; if (TVs.playerRejects > 0) { TVs.playerRejects--; return Promise.reject(new Error('InvalidStateError')); } if (TVs.playerNever > 0) { TVs.playerNever--; return Promise.resolve(); } later(TVs.openMs || 30, () => { this.wants = true; if (!sim.hidden) this.openAll(); }); return Promise.resolve(); }
  openAll() { if (this.dead || this.readyState === 'open' || !this.wants) return; this.readyState = 'open'; this.tracks.forEach(t => { t.sessionId++; say(t, 'sessionidchanged', { sessionId: t.sessionId }); }); this.tracks.forEach(t => { t.isOpen = true; say(t, 'trackopen'); }); say(this, 'sourceopen'); }
  closeAll(reason) { if (this.dead) return; this.readyState = 'open-pending'; this.tracks.forEach(t => { if (!t.isOpen) return; t.isOpen = false; say(t, 'trackclosed', { reason }); }); }
  suspend(on) { if (this.dead || !this.wants) return; if (!on) return void later(100, () => sim.hidden || this.openAll()); this.closeAll(one('suspend', ['sourcesuspended', 'sourcesuspended', 'sourcesuspended', 'sourcedetached'])); }
  destroy() { this.dead = true; }
}
window.tizentvwasm = { ElementaryMediaStreamSource: Source, availableApis: [{ name: 'ElementaryMediaStreamSource', apiLevels: [1, 2], features: ['a'] }] };
const url = URL.createObjectURL.bind(URL); let pending = null;
URL.createObjectURL = o => (o instanceof Source ? (pending = o, 'blob:fake') : url(o));
const media = HTMLMediaElement.prototype, image = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
Object.defineProperty(media, 'src', { set() { this.source = pending; if (pending) pending.attach(), pending.video = this; }, get() { return ''; }, configurable: true });
media.play = () => Promise.resolve(); media.load = () => {}; media.pause = () => {};
HTMLVideoElement.prototype.getVideoPlaybackQuality = function () { return { totalVideoFrames: this.source ? this.source.shown : 0, droppedVideoFrames: this.source ? this.source.dropped : 0 }; };
sim.breakPlayer = how => {
  const p = sim.players.filter(one => !one.dead).pop();
  if (!p) return;
  note('player breaks:', how);
  if (how === 'error') say(p, 'error', { error: 'decode', message: 'made up' });
  else if (how === 'closed') p.closeAll('sourceerror');
  else if (how === 'detached') p.closeAll('sourcedetached'), p.wants = false;
  else if (how === 'black') p.black = true;
  else if (how === 'reopen') { p.closeAll('sourcesuspended'); later(300, () => p.openAll()); }
  // … without a word: only what becomes of the pictures shows it. `number`: the tracks have new ones as well
  else if (how === 'quiet' || how === 'number') { if (p.readyState !== 'open') return; p.readyState = 'open-pending'; later(300, () => { if (p.dead || p.readyState !== 'open-pending' || sim.hidden) return; if (how === 'number') p.tracks.forEach(t => t.sessionId++); p.readyState = 'open'; }); }
};

sim.crash = file => { const w = sim.workers.filter(one => one.file === file && !one.dead).pop(); if (w && w.onerror) note('crash of', file), w.onerror({ message: 'boom' }); };
// ---- the workers ----
window.Worker = class {
  constructor(file) { this.file = file; this.n = sim.workers.push(this); this.timers = new Set(); this.queue = Promise.resolve(); }
  say(data, ms = 0) { const id = later(ms, () => { this.timers.delete(id); if (!this.dead && this.onmessage) this.onmessage({ data }); }); this.timers.add(id); }
  every(how, ms) { const id = setInterval(how, ms); this.timers.add(id); }
  terminate() { this.dead = true; this.timers.forEach(id => clearTimeout(id)); }
  postMessage(data) {
    if (this.dead) return fault('a message to a worker that was stopped', this.file);
    try { if (!data.module) data = structuredClone(data); } catch (e) { return fault('a message that can not be sent: ' + e.message); }
    if (data.module) {
      const deaf = (TVs.deaf || {})[this.file];
      if (deaf > 0) { TVs.deaf[this.file]--; this.dumb = true; return; }
      if (!data.memory) return this.say({ kind: 'unprepared', text: 'no memory' });  // like the real ones
      return this.say({ kind: 'prepared', way: 'direct', report: ['direct: ok'] }, TVs.prepMs || 20);
    }
    if (!this.dumb) this[this.file.slice(0, -3)](data);
  }
  host({ id, task, ...more }) {
    this.queue = this.queue.then(() => new Promise(next => {
      if (this.dead) return next();
      if ((sim.hangs || 0) > 0 && task !== 'wake') { sim.hangs--; note('the PC worker hangs in', task); return; }
      tasks[task](more).then(result => ({ id, result: structuredClone(result) }), e => { if (!(e instanceof Failure)) fault('fake: ' + e.message, e.stack); return { id, reason: e.reason, text: e.message }; })
        .then(data => { if (!this.dead) this.onmessage({ data }); next(); });
    }));
  }
  control({ order, link }) {
    const pc = at(order.ip), odd = (CONF.stream && CONF.stream.odd || []).length ? CONF.stream.odd.shift() : null, S = Object.assign({}, CONF.stream, odd);
    sim.streams++; this.link = link; this.pc = pc;
    note('connection', JSON.stringify(odd || {}));
    if (S.hang) { sim.hungAt = clock.t; return; }
    if (S.fails) return sim.lacks = true, this.say({ kind: 'error', step: 'SETUP', reason: S.fails, text: 'SETUP: ' + S.fails }, S.arrangedMs || 60);
    if (!pc || !pc.up || !sim.net) return this.say({ kind: 'error', step: 'OPTIONS', reason: 'silent', text: 'OPTIONS: silent' }, 7000);
    if (!pc.pending || pc.pending.token !== order.key[0] || pc.pending.until < clock.t) return note('the PC does not know this key', order.key[0]), this.say({ kind: 'error', step: 'OPTIONS', reason: 'key', text: 'OPTIONS: key' }, 60);
    const arranged = S.arrangedMs || 40, alive = () => sim.net && pc.up && pc.session === this;
    later(arranged, () => {
      if (this.dead) return;
      if (!pc.up || !sim.net || Atomics.load(link, LINK.STOP)) return this.say({ kind: Atomics.load(link, LINK.STOP) ? 'end' : 'error', step: 'PLAY', reason: Atomics.load(link, LINK.STOP) ? 'app' : 'silent', text: 'PLAY: silent', code: 0 });
      pc.pending = null; if (pc.session) pc.session.replaced = true; pc.session = this;
      this.say({ kind: 'arranged', video: { port: 1, ping: 'a' }, audio: { port: 2, ping: 'a' } });
      if (S.neverConnects) return this.say({ kind: 'error', step: 'CONTROL', reason: 'silent', text: 'CONTROL: silent' }, 5000);
      this.say({ kind: 'connected' }, S.connectMs || 10);
      later(S.connectMs || 10, () => { this.connected = true; });
      if (S.dies) later((S.connectMs || 10) + S.dies.after, () => { note('dies', JSON.stringify(S.dies)); if (S.dies.player) sim.breakPlayer(S.dies.player); else if (S.dies.crash) sim.crash(S.dies.crash); else this.bye(S.dies.reason, S.dies.code || 0); });
      if (!S.noHdr) this.say({ kind: 'hdr', on: pc.hdr !== false && order.tenBit, light: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] }, (S.connectMs || 10) + 5);
      let n = 0, silent = 0; const kept = [];  // what the PC hasn't got yet: it arrives as soon as there is a network again
      this.every(() => {
        const stop = Atomics.load(link, LINK.STOP);
        if (this.over || !this.connected && !stop) return;
        for (let i = Atomics.load(link, LINK.READ), end = Atomics.load(link, LINK.WRITTEN); i < end; i++) {
          const from = LINK.INPUT + i % LINK.SLOTS * LINK.WORDS, head = link[from];
          kept.push([new Uint8Array(link.buffer.slice(4 * from + 4, 4 * from + 4 + (head & 255))), head >> 8 & 255]);
          Atomics.store(link, LINK.READ, i + 1);
        }
        if (alive()) { for (const one of kept.splice(0)) sim.hear(pc, ...one); Atomics.store(link, LINK.THERE, Atomics.load(link, LINK.READ)); }
        if (stop) return this.over = true, pc.session === this && (pc.session = null), this.say({ kind: 'end', reason: 'app', code: 0 }, S.slowEnd || 5);
        if (alive()) Atomics.store(link, LINK.HEARD, ++n), Atomics.store(link, LINK.TRIP, 3), silent = clock.t;
        else if (clock.t - silent > 10000 && !this.over) this.over = true, this.say({ kind: 'end', reason: 'gone', code: 0 });
      }, 20);
    });
  }
  bye(reason, code) { if (this.over || !this.connected) return; this.over = true; this.pc.session = null; if (this.pc.held) this.pc.held.keys.clear(); this.say({ kind: 'end', reason, code }, 5); }
  core(names, step) {
    const w = new Int32Array(new SharedArrayBuffer(4096)), from = 100, add = (name, v = 1) => { w[from + names.indexOf(name)] += v; }, set = (name, v) => { w[from + names.indexOf(name)] = v; };
    const go = () => this.every(() => { if (w[0] & 1 && !this.over) this.over = true, this.say({ kind: 'end' }); if (w[0] & 2) this.closed = 0, Atomics.and(w, 0, ~2); if (!this.over) step(add, set); }, 16);
    if (CONF.stream && CONF.stream.lateWorkers) return void later(CONF.stream.lateWorkers, () => this.dead || (this.say({ kind: 'running', buffer: w.buffer, figures: 400, command: 0, leftOutByTv: 4, tvTick: 8, tvRate: 12, even: 16, light: 800 }), go()));
    this.say({ kind: 'running', buffer: w.buffer, figures: 400, command: 0, leftOutByTv: 4, tvTick: 8, tvRate: 12, even: 16, light: 800 });
    go();
  }
  get flows() { const pc = pcs.find(one => one.session && !one.session.dead); return pc && pc.up && sim.net && pc.display ? pc : null; }
  refused(text, full = false) { if (text !== this.lastError) this.say({ kind: 'refused', full, text: this.lastError = text }); }
  video({ session, zero }) {
    const p = sim.players[sim.players.length - 1], begun = clock.t; let first = true, shown = false;
    this.core(PICTURE, (add, set) => {
      if (!this.flows) return;
      if (sim.standsStill) return;  // this worker hangs in a function of the TV
      add('packets', 100); add('kilobytes', 300); add('arriveBytes', 300000); add('arriveUs', 8000);
      if (first) first = false, this.say({ kind: 'first' });
      if (sim.weak || CONF.stream && CONF.stream.weak) return add('lost');
      if (this.closed && clock.t - this.closed < 1000) return add('left');  // once per second it tries again, and that is no new refusal
      if (p.dead || !p.isOpenVideo()) { add(this.closed ? 'left' : 'refused'); this.closed = clock.t; this.refused('AppendInvalidTrackStateError: Track is not open'); return; }
      this.closed = 0;
      if (Atomics.load(session, 0) !== p.tracks.find(t => t.kind === 'v').sessionId) { add('refused'); this.refused('AppendIgnoredError: wrong session_id'); return; }
      const no = (TVs.refusesPictures || []).some(part => p.mime.includes(part));
      if (no || sim.full) { add('refused'); this.refused(sim.full ? 'AppendBufferFullError: buffer full' : 'AppendInvalidVideoParametersError: is unsupported', !!sim.full); return; }
      add('frames'); set('gaveAt', (clock.t - begun) * 100); add('hostTenths', 40); add('hostFrames'); if (!p.black) p.shown++;
      if (!shown) shown = true, this.say({ kind: 'shown' });
    });
  }
  audio() {
    const p = sim.players[sim.players.length - 1];
    this.core(SOUND, (add, set) => { if (sim.standsStill) return; add('wakes', 3); set('leadUs', 25000); if (!this.flows) return; add('packets', 3); if (!p.isOpenVideo()) return; if (sim.mute) add('refused', 3), this.refused('AppendInvalidDataError: not this one'); else add('appends', 3); });
  }
  speakers({ channels, rear, groups }) {
    const names = groups || (rear ? ['front', 'behind'] : { 6: ['FL', 'FC', 'FR', 'BR', 'BL', 'LFE'], 8: ['FL', 'FC', 'FR', 'SR', 'BR', 'BL', 'SL', 'LFE'] }[channels]); let i = 0;
    if (TVs.speakerRefuses) return this.say({ kind: 'refused', what: 'sound', text: 'AppendInvalidDataError' }, 300);
    this.every(() => { if (i < names.length) this.say({ kind: 'speaker', name: names[i++] }); else if (!this.over) this.over = true, this.say({ kind: 'end' }); }, 500);
  }
};
Source.prototype.isOpenVideo = function () { return !this.dead && this.readyState === 'open' && this.tracks.some(t => t.kind === 'v' && t.isOpen); };

// ---- what the PC hears of the controllers, the mouse and the keyboard ----
sim.winDs = [];
sim.winD = pc => {
  const byHand = clock.t - (sim.handAt === undefined ? -1e9 : sim.handAt) < 1500, name = pc.game ? nameOf(pc, pc.game) : '';
  pc.away = !pc.away; sim.winDs.push({ t: clock.t, pc: pc.id, game: pc.game, away: pc.away, byHand }); if (byHand) pc.byHand = true;
  note(pc.name, 'gets Win + D:', pc.away ? 'the game is minimized' : 'the game is in front', byHand ? '(by hand)' : '');
  if (byHand) return;
  if (!pc.game && !pc.ghost && !pc.refuses) fault('Win + D though no game runs', [pc.name]); else if (name === 'Desktop' && PLAY_() && PLAY_().app.id === pc.game) fault('Win + D for the desktop', [pc.name]);
  if (PLAY_() && PLAY_().power) fault('Win + D while the PC is switched off', [pc.name]);
};
sim.hear = (pc, bytes, channel) => {
  const view = new DataView(bytes.buffer), kind = view.getUint32(4, true);
  const held = pc.held = pc.held || { pads: {}, keys: new Set(), mouse: new Set() };
  if (kind === 0x0c) { const u16 = i => view.getUint16(8 + 2 * i, true); const pad = { buttons: u16(4) | u16(11) << 16, triggers: u16(5), sticks: [6, 7, 8, 9].map(i => view.getInt16(8 + 2 * i, true)), present: u16(2) }; held.pads[u16(1)] = pad; pc.received.push([Math.round(clock.t), 'pad', u16(1), pad.buttons, pad.triggers, pad.sticks.join(), pad.present]); }
  else if (kind === 3 || kind === 4) { const code = view.getUint16(9, true) & 0xff; kind === 3 ? held.keys.add(code) : held.keys.delete(code); if (kind === 3 && code === 0x44 && held.keys.has(0x5b)) sim.winD(pc); if (kind === 3 && code === 0x0d && pc.typed) command('shutdown', pc, { text: pc.typed }), pc.typed = ''; if (kind === 3 && code === 0x1b) pc.typed = '', pc.run = false; if (kind === 3 && code === 0x52 && held.keys.has(0x5b)) pc.run = true; pc.received.push([Math.round(clock.t), kind === 3 ? 'keydown' : 'keyup', code]); }
  else if (kind === 8 || kind === 9) { kind === 8 ? held.mouse.add(bytes[8]) : held.mouse.delete(bytes[8]); pc.received.push([Math.round(clock.t), kind === 8 ? 'mousedown' : 'mouseup', bytes[8]]); }
  else if (kind === 0x17) { const text = new TextDecoder().decode(bytes.slice(8)); pc.received.push([Math.round(clock.t), 'text', text]); if (/shutdown/.test(text)) pc.typed = pc.run ? text : '', pc.run || fault('the command is typed without the window for it', text); }
  else pc.received.push([Math.round(clock.t), 'kind' + kind.toString(16)]);
  if (pc.received.length > 4000) pc.received.splice(0, 2000);
};

// ---- the watch ----
Object.defineProperty(HTMLElement.prototype, 'press', { configurable: true, get() { return this.press_; }, set(how) { this.press_ = how && (() => { const text = (this.innerText || this.className).trim().replace(/\s*\n\s*/g, ' | ').slice(0, 80), layer = UI.top && UI.top.root.className; const box = UI.top && UI.top.root.querySelector('h2, h1'); if (/^Win \+ D$/.test(text)) sim.handAt = clock.t; sim.pressed.push({ t: Math.round(clock.t), okBefore: sim.okBefore, byKey: sim.inAct, text, layer, title: box ? box.innerText.replace(/\s+/g, ' ') : '', tile: this.matches('.tile') ? this.querySelector('.name').innerText : '', games: pcs.map(p => p.game) }); note('PRESS', text, '@', layer);
  const n = sim.starts; if (/^(Nochmal versuchen|Zum Desktop|Trotzdem starten)$/.test(text)) later(1000, () => sim.starts === n && fault('an answer does nothing', text));
  return how(); }); } });
const listeners = sim.listeners = {};
for (const target of [document, window]) {
  const add = target.addEventListener, remove = target.removeEventListener, name = target === document ? 'document ' : 'window ', known = new Map();
  target.addEventListener = function (type, how, more) { if (this === target && how) { const key = type + (more === true || more && more.capture ? '!' : ''); const set = known.get(key) || known.set(key, new Set()).get(key); if (!set.has(how)) set.add(how), listeners[name + key] = (listeners[name + key] || 0) + 1; } return add.call(this, type, how, more); };
  target.removeEventListener = function (type, how, more) { const key = type + (more === true || more && more.capture ? '!' : ''), set = known.get(key); if (this === target && set && set.delete(how)) listeners[name + key]--; return remove.call(this, type, how, more); };
}
// What moves on the screen moves in real time: here everything is at once where it will be
Element.prototype.animate = () => ({ cancel() {}, playState: 'finished' });
document.addEventListener('DOMContentLoaded', () => { const style = document.createElement('style'); style.textContent = '* { transition: none !important; animation: none !important; }'; document.head.append(style); });
window.PLAY_ = () => { try { return Play.now; } catch (e) { return null; } };
window.UI_ = () => { try { return UI; } catch (e) { return { layers: [] }; } };
sim.glance = () => {};
})();
