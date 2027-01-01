// Runs in the page before the scripts of the app: a made-up player, controller, PC and workers. `sim` steers them and notes what
// the app does. The core (*.wasm) isn't part of it
window.pads = []; navigator.getGamepads = () => window.pads;
window.pad = (...b) => { pads[0] = { id: 'Xbox Wireless Controller', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: b.includes(i), value: b.includes(i) ? 1 : 0 })) }; };
window.sim = { log: [], asks: [], streams: 0, launchMs: 60, info: { game: 0, up: true }, tv: { destroyThrows: false, refuse: false }, control: {}, players: [] };
const T0 = performance.now(), note = (...a) => sim.log.push([Math.round(performance.now() - T0), ...a].join(' '));
sim.note = note;
let hid = false;
Object.defineProperty(document, 'hidden', { get: () => hid });
sim.hide = on => { hid = on; note(on ? 'HIDE' : 'SHOW'); sim.players.forEach(p => p.suspend(on)); document.dispatchEvent(new Event('visibilitychange')); };
class Track extends EventTarget { constructor(k) { super(); this.kind = k; this.trackId = Math.random() * 1e6 | 0; this.sessionId = 1; this.isOpen = false; } }
const say = (o, n, more = {}) => o.dispatchEvent(Object.assign(new Event(n), more));
class Source extends EventTarget {
  constructor() { super(); this.readyState = 'detached'; this.tracks = []; this.shown = 0; sim.players.push(this); note('player', sim.players.length, hid ? 'WHILE HIDDEN' : ''); }
  attach() { this.readyState = 'closed'; setTimeout(() => say(this, 'sourceclosed')); }
  addVideoTrack(c) { this.mime = c.mimeType; note('track', c.mimeType); const t = new Track('v'); this.tracks.push(t); return t; }
  addAudioTrack(c) { if (sim.tv.most && +(/(\d)_1$/.exec(c.channelLayout) || [0, 1])[1] + 1 > sim.tv.most) throw Object.assign(new Error('unsupported channel layout'), { name: 'NotSupportedError' }); const t = new Track('a'); this.tracks.push(t); return t; }
  open() { if (sim.tv.rejects) return Promise.reject(new Error('InvalidStateError')); if (sim.tv.never) { this.readyState = 'open-pending'; return Promise.resolve(); } this.readyState = 'open-pending'; note('open()', hid ? 'WHILE HIDDEN' : ''); setTimeout(() => { this.wants = true; if (!hid) this.openAll(); }, sim.openMs || 30); return Promise.resolve(); }
  openAll() { if (this.dead) return; this.readyState = 'open'; this.tracks.forEach(t => { t.isOpen = true; say(t, 'trackopen'); }); say(this, 'sourceopen'); }
  closeAll(reason) { this.readyState = 'open-pending'; this.tracks.forEach(t => { t.isOpen = false; say(t, 'trackclosed', { reason }); }); }
  suspend(on) { if (this.dead || !this.wants) return; on ? this.closeAll('sourcesuspended') : setTimeout(() => this.openAll(), 100); }
  get isOpen() { return this.readyState === 'open' && !this.dead; }
  destroy() { this.dead = true; if (sim.tv.destroyThrows) throw new Error('InvalidStateError: destroy'); }
}
window.tizentvwasm = { ElementaryMediaStreamSource: Source, availableApis: [] };
const real = URL.createObjectURL.bind(URL); let pending = null;
URL.createObjectURL = o => (o instanceof Source ? (pending = o, 'blob:fake') : real(o));
const VP = HTMLMediaElement.prototype;
Object.defineProperty(VP, 'src', { set(v) { this.source = pending; if (pending) pending.attach(); }, get() { return ''; }, configurable: true });
VP.play = () => Promise.resolve(); VP.load = () => {}; VP.pause = () => {};
HTMLVideoElement.prototype.getVideoPlaybackQuality = function () { return { totalVideoFrames: this.source ? this.source.shown : 0, droppedVideoFrames: this.source ? this.source.dropped || 0 : 0 }; };
const player = () => sim.players[sim.players.length - 1];
// The TV closes both tracks for a moment. What it tells the page of that: 'closed', 'open', 'number' (it gives them new ones), or nothing
sim.blink = (tells, { ms = 300, number = false } = {}) => {
  const p = player(), all = (name, more) => p.tracks.forEach(t => say(t, name, more && more(t)));
  p.readyState = 'open-pending'; if (tells.includes('closed')) all('trackclosed', () => ({ reason: 'sourcesuspended' }));
  setTimeout(() => { if (p.dead) return; p.tracks.forEach(t => (t.sessionId += +number)); if (tells.includes('number')) all('sessionidchanged', t => ({ sessionId: t.sessionId })); p.readyState = 'open'; if (tells.includes('open')) all('trackopen'); }, ms);
};
window.Worker = class {
  constructor(file) { this.file = file; this.timers = []; (sim.workers = sim.workers || []).push(this); if (file === 'host.js') this.queue = Promise.resolve(); }
  say(data, ms = 0) { this.timers.push(setTimeout(() => !this.dead && this.onmessage && this.onmessage({ data }), ms)); }
  every(f, ms) { const t = setInterval(() => this.dead ? clearInterval(t) : f(), ms); this.timers.push(t); }
  terminate() { this.dead = true; this.timers.forEach(t => (clearTimeout(t), clearInterval(t))); }
  postMessage(d) {
    if (d.module) sim.made = (sim.made || []).concat(this.file + ':' + d.way), sim.memories = (sim.memories || []).concat({ file: this.file, memory: d.memory, used: d.used });
    if (d.module && sim.deaf && sim.deaf[this.file] && sim.deaf[this.file]-- > 0) return void (this.dumb = true);
    if (this.dumb) return;
    if (d.module && !(d.memory instanceof WebAssembly.Memory)) return this.say({ kind: 'unprepared', text: 'no memory' });  // like the real ones
    if (d.module) return this.say({ kind: 'prepared', way: 'direct', report: ['direct: ok'] }, (sim.readyMs && (sim.readyMs[this.file] || +sim.readyMs)) || 20);
    (this.jobs = this.jobs || []).push(d);
    if (sim.begins && sim.begins[this.file]) return void this.timers.push(setTimeout(() => this[this.file.slice(0, -3)](d), sim.begins[this.file]));
    this[this.file.slice(0, -3)](d);
  }
  host({ id, task, resume, app, pc, patience }) {
    sim.asks.push([Math.round(performance.now() - T0), task, resume ? 'resume' : '']); if (task !== 'info') note('ask', task, resume ? 'resume' : '', hid ? 'WHILE HIDDEN' : '');
    const usual = () => (task === 'info' ? (sim.info.up ? [10, { id: 'x', name: 'PC', mac: '00:11:22:33:44:55', https: 47984, game: sim.info.game, paired: true, codecs: { h264: true, hevc: true, hevc10: true, av1: true, av110: true } }] : [1500, 0, 'silent'])
      : task === 'launch' ? [sim.launchMs, { key: [1], url: 'rtsp://1.2.3.4:48010' }] : task === 'quit' ? [50, true] : task === 'apps' ? [10, pc.apps] : task === 'wake' ? [5, 3] : [5, null]);
    this.queue = this.queue.then(() => new Promise(next => {
      const own = sim.host && sim.host(task, { resume, app, pc, patience }), dead = (own || usual())[2] || task === 'wake';
      const finish = ([, result, reason, text]) => { if (task === 'launch' && !reason && !(resume && sim.info.game)) sim.info.game = app; if (task === 'quit' && !reason) sim.info.game = 0; if (!this.dead) this.onmessage({ data: { id, result, reason, text } }); next(); };
      if (dead) return void setTimeout(() => finish(own || usual()), (own || usual())[0]);
      // The PC does one thing after the other, whichever worker asks. A question for its state waits only so long
      let given = false; const late = task === 'info' ? setTimeout(() => (given = true, finish([0, 0, 'silent', 'busy'])), patience || 4000) : 0;
      sim.pc = (sim.pc || Promise.resolve()).then(() => new Promise(free => { if (given) return free(); clearTimeout(late); const answer = own || usual(); setTimeout(() => (finish(answer), free()), answer[0]); }));
    }));
  }
  control({ link }) {
    note('control job', hid ? 'WHILE HIDDEN' : ''); sim.streams++;
    if (sim.control.hang) return;
    if (performance.now() < (sim.pendingUntil || 0)) return note('PC still holds the first start: wrong key'), this.say({ kind: 'error', step: 'OPTIONS', reason: 'key', text: 'OPTIONS: key' }, 60);
    this.say({ kind: 'arranged', video: { port: 1, ping: sim.ping || 'a' }, audio: { port: 2, ping: sim.ping || 'a' } }, 40);
    this.say({ kind: 'connected' }, 50); this.say({ kind: 'hdr', on: true, light: [] }, 55);
    sim.link = link; sim.say = m => this.say(m); let n = 0;
    this.every(() => { if (!sim.control.silent) Atomics.store(link, LINK.HEARD, ++n); Atomics.store(link, LINK.READ, Atomics.load(link, LINK.WRITTEN)); if (!sim.control.holds) Atomics.store(link, LINK.THERE, Atomics.load(link, LINK.READ)); if (Atomics.load(link, LINK.STOP) && !this.bye) this.bye = true, this.say({ kind: 'end', reason: 'app', code: 0 }); }, 20);
  }
  core(names, step, rate = 0) {
    const w = new Int32Array(new SharedArrayBuffer(4096)), at = 100; const add = (n, v = 1) => { w[at + names.indexOf(n)] += v; }, set = (n, v) => { w[at + names.indexOf(n)] = v; };
    w[3] = Math.round(rate * 1e6);
    this.say({ kind: 'running', buffer: w.buffer, figures: 400, command: 0, leftOutByTv: 4, tvTick: 8, tvRate: 12, even: 16, light: 800 });
    this.every(() => { if (w[0] & 1 && !this.bye && sim.hangs !== this.file) this.bye = true, this.say({ kind: 'end' }); if (w[0] & 2) this.closed = 0, Atomics.and(w, 0, ~2); if (!this.bye) step(add, set); }, 16);
  }
  video({ session, settings }) {
    sim.settings = settings; const p = player(), track = p.tracks.find(one => one.kind === 'v'); let first = true, shown = true, told = false;
    const refuses = () => typeof sim.tv.refuse === 'string' && sim.tv.refuse !== 'full' ? p.mime.includes(sim.tv.refuse) : sim.tv.refuse;
    this.core(PICTURE, (add, set) => {
      if (sim.noVideo) return; add('packets', 100); if (sim.weak) {
        if (!first) return add('lost');
        first = false; this.say({ kind: 'first' });
        // the first picture comes whole, but before the TV has opened its track
        if (sim.weak === 'after the first' && !p.isOpen) add('refused'), this.closed = performance.now(), this.say({ kind: 'refused', text: 'AppendInvalidTrackStateError: Track is not open' });
        return;
      }
      if (first) first = false, this.say({ kind: 'first' });
      // A closed track is tried again once per second. It stays one refusal
      if (this.closed && performance.now() - this.closed < 1000) return add('left');
      if (p.isOpen && Atomics.load(session, 0) !== track.sessionId) { this.closed = 0; add('refused'); if (!told) told = true, this.say({ kind: 'refused', text: 'AppendIgnoredError: wrong session_id' }); return; }
      if (refuses() || !p.isOpen) { add(this.closed ? 'left' : 'refused'); this.closed = p.isOpen ? 0 : performance.now(); if (!p.isOpen) return; if (shown === true) shown = 1, this.say({ kind: 'refused', full: sim.tv.refuse === 'full', text: sim.tv.refuse === 'full' ? 'Error: buffer overflow' : sim.tv.words || 'AppendInvalidVideoParametersError: is unsupported' }); return; }
      this.closed = 0; add('frames'); add('kilobytes', 300); sim.takenAt = performance.now(); if (Play.now && Play.now.stream) set('gaveAt', (sim.takenAt - Play.now.stream.zero) * 100); if (!sim.tv.black) p.shown++; if (shown) shown = false, this.say({ kind: 'shown' });
    }, settings.rate);
  }
  // the worker of the loudspeaker test: one loudspeaker after the other, half a second each. With `groups` it is the film of „Fernseher prüfen“,
  // and of the pictures that come at once this TV shows only the newest
  speakers({ channels, rear, groups }) {
    if (sim.tv.stuck) return;  // the hand-over never comes back
    const p = player(), names = groups || (rear ? ['front', 'behind'] : { 6: ['FL', 'FC', 'FR', 'BR', 'BL', 'LFE'], 8: ['FL', 'FC', 'FR', 'SR', 'BR', 'BL', 'SL', 'LFE'] }[channels]); let i = 0;
    sim.tests = (sim.tests || 0) + 1;
    this.every(() => { if (sim.tv.dead && !this.told) this.told = true, this.say({ kind: 'refused', what: 'sound', text: 'Ton InvalidStateError: closed' }); if (i < names.length) { this.say({ kind: 'speaker', name: names[i++] }); if (groups) { const n = groups[i - 1]; setTimeout(() => { p.shown += n > 1 ? 8 * n : 60; p.dropped = (p.dropped || 0) + (n > 1 ? 8 * n - 8 : 0); if (sim.film) sim.film(p, n); }, 200); } } else if (!this.bye) this.bye = true, this.say({ kind: 'end' }); }, 500);
  }
  audio({ session }) {
    const p = player(), track = p.tracks.find(one => one.kind === 'a'); let next = 0, told = false;
    this.core(SOUND, add => {
      if (sim.deafSound) return; add('wakes', 3); add('packets', 3);
      if (performance.now() < next) return;
      if (p.isOpen && Atomics.load(session, 1) === track.sessionId && !sim.tv.mute) return sim.heardAt = performance.now(), add('appends');
      add('refused'); next = performance.now() + 100;
      if (!told) told = true, note('sound refused'), this.say({ kind: 'refused', text: sim.tv.mute && p.isOpen ? 'AppendInvalidDataError: not this one' : p.isOpen ? 'AppendIgnoredError: wrong session_id' : 'AppendInvalidTrackStateError: invalid track state' });
    });
  }
};
localStorage.setItem('pcs', JSON.stringify([{ id: 'x', name: 'PC', ip: '1.2.3.4', mac: '00:11:22:33:44:55', https: 47984, certificate: 'c', identity: {}, apps: [{ id: 7, name: 'Spiel', hdr: true }, { id: 8, name: 'Desktop' }] }]));
window.sent = [];
document.addEventListener('DOMContentLoaded', () => { const real = Input.prototype.send; sim.full = 0; Input.prototype.send = function (c, b) { sent.push([c, ...b]); const took = real.call(this, c, b); if (!took) sim.full++; return took; }; });
sim.typed = () => sent.filter(b => b[5] === 0x17).map(b => String.fromCharCode(...b.slice(9))).join('');
sim.toast = () => (document.querySelector('.toast') || {}).innerText || '';
sim.notice = () => (document.querySelector('.notice') || {}).innerText || '';
sim.back = () => { const e = new KeyboardEvent('keydown', { keyCode: 10009, which: 10009, key: 'XF86Back', bubbles: true, cancelable: true }); (document.activeElement || document.body).dispatchEvent(e); };
sim.focus = () => UI.top && UI.top.focus ? UI.top.focus.innerText.replace(/\s*\n\s*/g, ' | ') : '-';
sim.screen = () => ({ streaming: document.body.classList.contains('streaming'), now: !!Play.now, top: UI.layers.map(l => l.root.className).join('|'), text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 330) });
