// One stream: it brings the PC, the player and the workers together, watches over them and cleans up. It ends exactly once,
// and after an interruption the app starts a new one.
'use strict';

const PICTURE = ['frames', 'keys', 'skips', 'lost', 'left', 'refused', 'packets', 'missing', 'repaired', 'kilobytes', 'arriveUs', 'arriveBytes',
  'hostTenths', 'hostFrames', 'hostMax', 'holdUs', 'appendUs', 'repairUs', 'appendMaxUs', 'repairMaxUs', 'late', 'calls', 'sleeps', 'polls',
  'guardMoves', 'waitUs', 'spreadUs', 'lastFrame', 'asked', 'strange', 'skipped', 'again', 'overtaken', 'beats', 'beatTicks', 'answerUs', 'workUs', 'sleptMaxUs'];
const SOUND = ['packets', 'repaired', 'replaced', 'late', 'left', 'silent', 'dry', 'appends', 'refused', 'workUs', 'appendUs', 'appendMaxUs',
  'wakes', 'bent', 'leadUs', 'spareUs', 'strange', 'size', 'sleptMaxUs'];
const PEAKS = ['hostMax', 'appendMaxUs', 'repairMaxUs', 'sleptMaxUs'], NOW = ['waitUs', 'spreadUs', 'leadUs', 'spareUs', 'lastFrame', 'answerUs', 'size'],
  OF_RATE = ['hostTenths', 'hostFrames', 'hostMax', 'beats', 'beatTicks'];

const HIDDEN_FOR = 10000;    // ms: so long the PC goes on sending while another app is in front
const NO_PICTURE = 12000;    // ms after the arrangement without a first picture
const WORKERS_START = 6000;  // ms after the arrangement: so long the threads of picture and sound have to begin
const PC_HOLDS = 11000;      // ms: an unfinished start blocks the next one at the PC for ten seconds
const SILENCE = 2000;        // ms without a packet: the PC sends pictures also when nothing moves, so something is wrong
const DISPLAY_CHANGE = 8000; // ms: so long the pictures may stay away while the PC still answers, for example changes its display
const PC_FORGETS = 10000;    // ms: after that the PC has certainly given us up
const GAME_ENDED = 0x80030023;

class Stream {
  // `modules`: the compiled modules; `ask(task, more)`: the PC worker; `tell(what, more)` hears 'step', 'playing', 'second',
  // 'gap', 'hidden', 'menu', 'numbers', 'leave' and 'mouse'; `family` is what the PC shall take the controllers for (0 = what they are), `pads` what somebody changed at them
  constructor({ modules, ask, parent, tell, rumble, family = 0, pads = {} }) {
    Object.assign(this, { modules, ask, parent, tell, rumble, family, pads });
    this.link = makeLink();
    this.session = new Int32Array(new SharedArrayBuffer(8));
    this.workers = {};
    this.picture = this.sound = null;   // the figures of the two cores
    this.menuOpen = false;
    this.gap = '';                      // no pictures come at the moment: 'empty' = the PC sends none, 'lost' = nothing comes at all
    this.seconds = this.asleep = this.refusals = 0;
    this.undo = [];
    this.refusal = '';
    this.ended = new Promise(done => (this.finish = done));
  }

  // Plays until something ends it. `order.channels` is what the PC sends and `order.outputs` what the player gets of it.
  // Returns { reason, text, code, summary }
  async run({ pc, app, resume, order }) {
    this.pc = pc;
    this.order = order;
    try {
      for (const name of ['control', 'video', 'audio']) {
        const worker = this.workers[name] = new Helper(name, this.modules[name], data => this.hear(name, data),
          (reason, text) => this.end(reason === 'socket' ? 'socket' : 'worker', reason === 'socket' ? text : name + ': ' + text));
        worker.ready = () => this.allDone && this.allDone();
      }
      const seen = () => (document.hidden ? this.hide() : this.show());
      document.addEventListener('visibilitychange', seen);
      this.undo.push(() => document.removeEventListener('visibilitychange', seen));
      if (document.hidden) this.hide();

      this.player = new Player(this.parent, this.session, (what, text) => this.fromPlayer(what, text));
      const format = await this.player.prepare(order.formats, order.outputs).catch(e => this.end(e.message === 'format' ? 'format' : 'player', e.message));
      if (this.over) return this.ended;
      if (order.channels === order.outputs) order.channels = this.player.channels;
      Object.assign(order, format, { hdr: order.hdr && format.tenBit, outputs: this.player.channels });

      // The PC still holds a start that never finished: it would answer the next one and then forget it
      const held = (pc.heldUntil || 0) - Date.now();
      if (held > 0) this.tell('step', 'held');
      if (held > 0) await Promise.race([this.ended, new Promise(done => setTimeout(done, Math.min(held, PC_HOLDS)))]);
      if (this.over) return this.ended;
      this.tell('step', 'launch');
      const asked = performance.now(), { key, url } = await this.ask('launch', { pc, app, resume, order });
      pc.heldUntil = Date.now() + PC_HOLDS;
      Log.say(`${resume ? 'Fortsetzen' : 'Start'} nach ${Math.round(performance.now() - asked)} ms angenommen: ${this.player.name}, ${order.width}x${order.height}@${order.fps}, ${order.bitrate / 1000} Mbit/s, HDR ${order.hdr ? 'gewünscht' : 'aus'}, Ton ${order.channels} in ${order.outputs}, Reserve ${order.lead} ms`);
      if (this.over) return this.ended;

      this.tell('step', 'connect');
      Log.keep();  // should the TV kill the app now, the next start shows how far it came. So also at the next two steps
      this.player.open().catch(e => this.end('player', e.message));
      this.work('control', { order: Object.assign({ key, url, ip: pc.ip }, order), link: this.link });
      // The handshake has limits of its own. This one is for a function of the TV that never comes back
      const limit = setTimeout(() => this.arranged || this.end('handshake', 'no answer', 'silent'), 25000);
      this.undo.push(() => clearTimeout(limit));
    } catch (e) {
      this.end(e.reason === undefined ? 'error' : 'launch', e.message, e.reason);
    }
    return this.ended;
  }

  // ---- workers ----

  work(name, job) {
    this.workers[name].busy = true;
    this.workers[name].say(job);
  }

  hear(name, m) {
    const { order } = this;
    if (m.kind === 'end') {
      this.workers[name].done = true;
      if (this.allDone) this.allDone();
      if (name === 'control' && m.reason !== 'app') this.end(m.reason === 'gone' ? 'gone' : 'pc', '', m.code);
    } else if (m.kind === 'error') {
      if (name === 'control') this.end('handshake', m.text, m.reason, m.step);
      else this.end('worker', name + ': ' + m.text);
    } else if (this.over) {
      return;
    } else if (m.kind === 'refused') {
      if (name === 'video') this.refusal = m.text;
      this.player.note(name + ' refused: ' + m.text);
    } else if (m.kind === 'running') {
      if (name === 'video') this.picture = { words: new Int32Array(m.buffer), at: m.figures / 4, command: m.command / 4, dropped: m.leftOutByTv / 4, light: m.light, last: {}, sum: {}, names: PICTURE };
      else this.sound = { words: new Int32Array(m.buffer), at: m.figures / 4, command: m.command / 4, last: {}, sum: {}, names: SOUND };
      if (m.room) Log.once(`Empfangspuffer: ${m.room} Byte`);
      this.speak();
    } else if (m.kind === 'first') {
      Log.say(`Erstes Paket ${Math.round(performance.now() - this.arranged)} ms nach der Vereinbarung`);
      Log.keep();
      this.pcSends = true;
      this.speak();
    } else if (m.kind === 'shown') {
      Log.say(`Erstes Bild ${Math.round(performance.now() - this.arranged)} ms nach der Vereinbarung`);
      Log.keep();
      this.shown = true;
      this.ready();
    } else if (m.kind === 'arranged') {
      const moment = performance.timeOrigin + performance.now(), zero = () => ({ moment, sent: performance.timeOrigin + performance.now() });
      const bytes = text => Array.from(text, c => c.charCodeAt(0)), { channels, outputs, codec, fps } = order;
      this.work('video', { session: this.session, link: this.link, zero: zero(), trackId: this.player.picture.trackId, settings: {
        ip: this.pc.ip, port: m.video.port, payload: order.packetSize - 16, codec, fps, canSkip: m.canSkip ? 1 : 0, even: order.even ? 1 : 0, ping: bytes(m.video.ping),
      } });
      this.work('audio', { session: this.session, zero: zero(), trackId: this.player.sound.trackId, settings: {
        ip: this.pc.ip, port: m.audio.port, channels, outputs, ms: order.soundMs, lead: order.lead, hold: order.hold, ping: bytes(m.audio.ping),
      } });
      this.arranged = this.good = this.fedAt = this.heardAt = performance.now();
      Log.say('Bereit: ' + Object.values(this.workers).map(({ name, took }) => `${name} nach ${took} ms`).join(', '));
      const watcher = setInterval(() => this.second(), 1000);
      this.undo.push(() => clearInterval(watcher));
    } else if (m.kind === 'connected') {
      Log.say(`Verbunden ${Math.round(performance.now() - this.arranged)} ms nach der Vereinbarung`);
      this.pc.heldUntil = 0;
      this.input = new Input({ link: this.link, rumble: this.rumble, family: this.family, pads: this.pads, tell: this.tell });
      this.input.listen(this.player.video);
      this.input.pause(this.menuOpen || document.hidden);
      this.ready();
    } else if (m.kind === 'rumble') {
      this.rumble.set(m.pad, m.low, m.high);
    } else if (m.kind === 'hdr') {
      this.hdr = m.on;
      Log.say(`Der PC meldet HDR ${m.on ? 'an, Daten ' + m.light.join(' ') : 'aus'}`);
      if (order.light && m.on && this.picture) this.lightUp(m.light);
      else if (this.picture) Atomics.store(this.picture.words, this.picture.light / 4, 0);
    } else if (m.kind === 'other') {
      Log.say(`Der PC schickt auch 0x${m.number.toString(16)}: ${m.data}`);
    }
  }

  // The picture is there, and the PC listens to the controller
  ready() {
    if (!this.shown || !this.input || this.playing) return;
    this.playing = performance.now();
    this.tell('playing');
  }

  // Sunshine for Windows can mix up the two if they knock at the same moment, so the sound follows the first picture
  speak() {
    if (this.sound && (this.pcSends || performance.now() - this.arranged > 3000)) this.command(this.sound, 4);
  }

  command(core, bits) {
    if (!core) return;
    Atomics.or(core.words, core.command, bits);
    Atomics.notify(core.words, core.command);
  }

  // The brightness data of the PC's screen go into every keyframe from now on
  lightUp(light) {
    const view = new DataView(this.picture.words.buffer), at = this.picture.light;
    light.slice(0, 12).forEach((value, i) => view.setUint16(at + 24 + 2 * i, value, true));
    Atomics.store(this.picture.words, at / 4, 1);
    askForKey(this.link);
  }

  fromPlayer(what, text) {
    if (what === 'open') {
      this.shut = '';
      if (/TrackState/.test(this.refusal)) this.refusal = '';  // it only came because the player wasn't open yet
      Log.keep();
      this.command(this.picture, 2);
      this.command(this.sound, 2);
    } else if (what === 'shut') {
      this.shut = text;
      // Another app took the decoder: nothing brings this player back
      if (document.hidden && text !== 'sourcesuspended') this.end('hidden', text);
      else if (!document.hidden) this.expectPlayer();
    } else {
      this.end('player', text);
    }
  }

  // ---- while it runs ----

  read(core) {
    const now = {}, step = {};
    core.names.forEach((name, i) => {
      if (PEAKS.includes(name)) {
        step[name] = Atomics.exchange(core.words, core.at + i, 0);
        core.sum[name] = Math.max(core.sum[name] || 0, step[name]);
        return;
      }
      now[name] = Atomics.load(core.words, core.at + i);
      step[name] = NOW.includes(name) ? now[name] : now[name] - (core.last[name] || 0) >>> 0;
      core.sum[name] = NOW.includes(name) ? now[name] : (core.sum[name] || 0) + step[name];
    });
    core.last = now;
    return step;
  }

  second() {
    const t = performance.now();
    if (document.hidden) this.ticks++;
    this.speak();
    if (!this.playing && t - this.arranged > NO_PICTURE) return this.end('no-picture', this.refusal, this.picture ? this.picture.sum.packets || 0 : 0);
    if (!this.picture || !this.sound) return t - this.arranged > WORKERS_START ? this.end('gone', 'a worker did not start') : undefined;
    const p = this.read(this.picture), s = this.read(this.sound), tv = this.player.counters();
    // The PC mixed the two up all the same: only a new start sorts them out
    if (p.strange + s.strange > 20) return this.end('gone', 'mixed up');
    // The TV took the format, but doesn't take a single picture of it. If its buffer is full, it is the player that hangs
    this.refusals = p.refused && !p.frames && !document.hidden ? this.refusals + 1 : 0;
    if (this.refusals >= 5) return this.end(/full/i.test(this.refusal) ? 'player' : 'format', this.refusal);
    if (!this.playing) return;
    if (tv.dropped >= 0) Atomics.store(this.picture.words, this.picture.dropped, tv.dropped + 1);
    const before = this.tv || tv;
    this.tv = tv;
    this.seconds++;
    this.tell('second', { picture: p, sound: s, shown: tv.shown - before.shown, dropped: tv.dropped - before.dropped, hdr: this.hdr });

    // A short gap heals by itself, so at first only the page hears of it. After that the PC tells what became of the game
    const heard = Atomics.load(this.link, LINK.HEARD);
    if (heard !== this.heard || document.hidden) this.heard = heard, this.heardAt = t;
    if (p.packets || document.hidden) this.fedAt = t;
    const gap = t - this.fedAt <= SILENCE ? '' : t - this.heardAt > SILENCE ? 'lost' : 'empty';
    if (gap !== this.gap) {
      Log.say(gap ? (gap === 'lost' ? 'Vom PC kommt nichts mehr' : 'Der PC antwortet, schickt aber kein Bild') : `Es geht weiter, Lücke ${comma((t - this.gapAt) / 1000)} s`);
      if (!this.gap) this.gapAt = t - SILENCE;
      this.tell('gap', this.gap = gap);
    }
    if (gap && (t - this.heardAt > SILENCE || t - this.fedAt > DISPLAY_CHANGE)) this.inquire();

    // Fifteen seconds without a picture: something hangs that a new start can mend
    if (p.frames || document.hidden) this.good = t;
    if (t - this.good > 15000) return this.end('gone', 'no picture');
    // A worker of the TV that stands still can't be woken up, only replaced
    this.asleep = document.hidden || s.wakes ? 0 : this.asleep + 1;
    if (this.asleep >= 4) return this.end('player', 'the sound stands still');
    // The player takes pictures and shows none
    this.moving = tv.shown > before.shown ? (this.moving || 0) + 1 : this.moving > 5 && p.frames > this.order.fps / 2 ? this.moving : 0;
    this.still = this.moving > 5 && tv.shown === before.shown ? (this.still || 0) + 1 : 0;
    if (this.still >= 4) this.end('player', 'the picture stands still');
  }

  async inquire() {
    if (this.asking) return;
    this.asking = true;
    const info = await this.ask('info', { pc: this.pc, patience: 1500 }).catch(() => null);
    const before = Atomics.load(this.link, LINK.HEARD);
    // If only the network was gone, our own connection notices its return within this time as well
    await new Promise(done => setTimeout(done, info ? 500 : 0));
    this.asking = false;
    const t = performance.now();
    if (this.over || !this.gap) return;
    if (!info) return t - Math.max(this.heardAt, this.fedAt) > PC_FORGETS ? this.end('gone', 'no answer') : undefined;
    if (!info.game && info.paired) return this.end('pc', 'no game runs any more', GAME_ENDED);
    if (Atomics.load(this.link, LINK.HEARD) === before) return this.end('gone', 'silent');
    if (t - this.fedAt > DISPLAY_CHANGE) return this.end('gone', 'no packets');
  }

  menu(open) {
    this.menuOpen = open;
    if (this.input && !this.over) this.input.pause(open || document.hidden);
  }

  // If the picture track of the player doesn't open again soon, only a new one helps
  expectPlayer() {
    clearTimeout(this.away);
    this.away = setTimeout(() => this.shut && this.end('player', 'the player did not come back'), 4000);
  }

  hide() {
    clearTimeout(this.away);
    this.hiddenAt = Date.now();
    this.ticks = 0;
    Log.say('Die App ist verdeckt');
    if (this.input) this.input.pause(true);
    this.tell('hidden');
    this.away = setTimeout(() => this.end('hidden', 'for too long'), HIDDEN_FOR);
  }

  show() {
    clearTimeout(this.away);
    Log.say(`Wieder da nach ${comma((Date.now() - this.hiddenAt) / 1000)} s, davon ${this.ticks} s wach`);
    // The TV may have put the whole page to sleep, and then only the clock knows how long
    if (Date.now() - this.hiddenAt > HIDDEN_FOR) return this.end('hidden', 'for too long');
    if (this.input) this.input.pause(this.menuOpen);
    this.expectPlayer();
  }

  // ---- the end ----

  stop() {
    return this.end('app');
  }

  // The first reason counts. Everything that follows is only the noise of the others stopping
  end(reason, text = '', code = 0, step = '') {
    if (this.over) return this.ended;
    Log.say(`Stream zu Ende: ${reason} ${text} ${code || ''} ${step}`.trim());
    // Whatever breaks behind another app isn't worth a word: whoever comes back starts anew
    if (document.hidden && reason !== 'app' && reason !== 'pc') reason = 'hidden';
    this.over = { reason, text, code, step, summary: null };
    clearTimeout(this.away);
    // Whatever refuses to be cleaned up: the stream has to end, or the app stays on a black picture
    const attempt = how => {
      try {
        how();
      } catch (e) {
        Log.say('Aufräumen: ' + e.message);
      }
    };
    this.undo.forEach(attempt);
    attempt(() => this.input && this.input.stop());
    Atomics.store(this.link, LINK.STOP, 1);
    wakeLink(this.link);
    this.command(this.picture, 1);
    this.command(this.sound, 1);

    const list = Object.values(this.workers), begun = performance.now(), busy = () => list.filter(worker => (worker.busy ? !worker.done : worker.said));  // one that isn't ready yet still writes into its memory
    new Promise(ready => {
      this.allDone = () => busy().length || ready();
      this.allDone();
      setTimeout(ready, 700);
    }).then(() => {
      const late = busy().map(worker => worker.name);
      list.forEach(worker => attempt(() => worker.stop(!worker.busy || worker.done)));
      if (this.arranged) attempt(() => this.balance());
      attempt(() => (this.over.summary = this.summary()));
      attempt(() => this.player && this.player.close());
      Log.say(`Aufgeräumt nach ${Math.round(performance.now() - begun)} ms${late.length ? ', nicht von selbst fertig: ' + late.join(', ') : ''}`);
      this.finish(this.over);
    });
    return this.ended;
  }

  // For the log: how far picture and sound came. A black picture leaves no other trace
  balance() {
    const [p, s] = [this.picture, this.sound].map(core => core ? (this.read(core), core.sum) : {}), tv = this.player.counters(), n = value => value || 0;
    Log.say(`Bilanz: Pakete für das Bild ${n(p.packets)}, für den Ton ${n(s.packets)}; Bilder übergeben ${n(p.frames)}, abgelehnt ${n(p.refused)}, verloren ${n(p.lost)}; ` +
      `der Fernseher zeigte ${tv.shown} und ließ ${tv.dropped} aus, seine Uhr steht bei ${comma(tv.time)} s; Ton übergeben ${n(s.appends)}-mal, abgelehnt ${n(s.refused)}`);
  }

  summary() {
    if (!this.playing || !this.picture || !this.sound) return null;
    this.read(this.picture);
    this.read(this.sound);
    const { width, height, fps, codec, tenBit, fullRange, channels, outputs, bitrate, lead } = this.order, tv = this.player.counters();
    // The seconds are counted and not taken from the clock: it also runs while the TV has put the page to sleep
    return withMeans({
      when: Date.now(), seconds: this.seconds, width, height, fps, codec, tenBit, hdr: !!this.hdr, full: !!fullRange, tone: toneOf(channels, outputs), bitrate, lead,
      format: this.player.name, shown: tv.shown, dropped: tv.dropped, picture: this.picture.sum, sound: this.sound.sum,
    });
  }
}

// What the sums of a summary mean for one picture
function withMeans(all) {
  const p = all.picture, frames = p.frames || 1, speed = p.arriveUs ? p.arriveBytes * 8 / p.arriveUs : 0;
  return Object.assign(all, {
    mbits: p.kilobytes * 8.192 / Math.max(1, all.seconds) / 1000, speed,
    hostMs: p.hostFrames ? p.hostTenths / p.hostFrames / 10 : 0, hostMaxMs: p.hostMax / 10,
    arriveMs: speed ? p.kilobytes * 8.192 / frames / speed : 0, holdMs: p.holdUs / frames / 1000, appendMs: p.appendUs / frames / 1000, appendMaxMs: p.appendMaxUs / 1000,
  });
}

// Two summaries of the same game, one after the other. After a change of the rate the times that belong to one count for the last part only
function addUp(before, now) {
  const sum = (a, b) => {
    const all = Object.assign({}, b);
    for (const key in a) if (!NOW.includes(key) && (before.fps === now.fps || !OF_RATE.includes(key))) all[key] = PEAKS.includes(key) ? Math.max(a[key], b[key] || 0) : a[key] + (b[key] || 0);
    return all;
  };
  return withMeans(Object.assign(now, {
    seconds: before.seconds + now.seconds, shown: before.shown + now.shown, dropped: before.dropped + now.dropped,
    picture: sum(before.picture, now.picture), sound: sum(before.sound, now.sound),
    settled: (before.bitrate !== now.bitrate || !!before.settled) && !verdict(now)[2],  // the losses came before a change of the data rate
  }));
}
