// One stream: it brings the PC, the player and the workers together, watches over them and cleans up. It ends exactly once,
// and after an interruption the app starts a new one.
'use strict';

const PICTURE = ['frames', 'keys', 'skips', 'lost', 'left', 'refused', 'packets', 'missing', 'repaired', 'kilobytes', 'arriveUs', 'arriveBytes',
  'hostTenths', 'hostFrames', 'hostMax', 'holdUs', 'appendUs', 'repairUs', 'appendMaxUs', 'repairMaxUs', 'late', 'calls', 'sleeps', 'polls',
  'guardMoves', 'waitUs', 'spreadUs', 'lastFrame', 'asked', 'strange', 'skipped', 'again', 'overtaken', 'beats', 'beatTicks', 'answerUs', 'workUs', 'sleptMaxUs', 'where',
  'gaveAt', 'gaveBytes', 'crowdedUs', 'place', 'hops', 'gap11', 'gap21', 'gap37', 'gapMore', 'rows', 'slowRows', 'drift'];
const SOUND = ['packets', 'repaired', 'replaced', 'late', 'left', 'silent', 'dry', 'appends', 'refused', 'workUs', 'appendUs', 'appendMaxUs',
  'wakes', 'bent', 'leadUs', 'spareUs', 'strange', 'size', 'sleptMaxUs'];
const PEAKS = ['hostMax', 'appendMaxUs', 'repairMaxUs', 'sleptMaxUs'], NOW = ['waitUs', 'spreadUs', 'leadUs', 'spareUs', 'lastFrame', 'answerUs', 'size', 'where', 'gaveAt', 'gaveBytes', 'place', 'drift'],
  CHOSEN = ['width', 'fps', 'bitrate', 'codec', 'tenBit', 'hdr', 'full', 'tone'];  // what tells two parts of a game apart

const HIDDEN_FOR = 10000;    // ms: so long the PC goes on sending while another app is in front
const NO_PICTURE = 12;       // seconds after the arrangement without a first picture. Those in which the TV lets the page stand still don't count
const WORKERS_START = 6;     // … and so many the threads of picture and sound have to begin
const PC_HOLDS = 11000;      // ms: an unfinished start blocks the next one at the PC for ten seconds
const SILENCE = 2000;        // ms without a packet: the PC sends pictures also when nothing moves, so something is wrong
const DISPLAY_CHANGE = 8000; // ms: so long the pictures may stay away while the PC still answers, for example changes its display
const PC_FORGETS = 10000;    // ms: after that the PC has certainly given us up
const GAME_ENDED = 0x80030023;
const JERKS = { V: 'Bild ging unterwegs verloren', P: 'Bild fehlte schon am PC', S: 'Bild kam zu spät an', F: 'Fernseher ließ ein Bild aus' };

// What the TV hears about the brightness, in the order of core/video.c: the colours of a cinema screen, the brightest value, a black of nearly nothing
const lightOf = peak => (peak ? [34000, 16000, 13250, 34500, 7500, 3000, 15635, 16450, peak, 1, peak, 400] : []);

class Stream {
  // `modules`: the compiled modules; `ask(task, more)`: the PC worker; `tell(what, more)` hears 'step', 'playing', 'second',
  // 'gap', 'hidden', 'away' (the stream ends when that is done), 'menu', 'numbers', 'leave' and 'mouse'; `family` is what the PC shall take the controllers for (0 = what they are), `pads` what somebody changed at them,
  // `mended`: a new player was already there because of the sound
  constructor({ modules, ask, parent, tell, rumble, family = 0, pads = {}, mended = false }) {
    Object.assign(this, { modules, ask, parent, tell, rumble, family, pads, mended });
    this.link = makeLink();
    this.session = new Int32Array(new SharedArrayBuffer(8));
    this.workers = {};
    this.picture = this.sound = null;   // the figures of the two cores
    this.menuOpen = false;
    this.covered = this.drew = false;   // in the last second the menu was over the picture, the page wrote new figures over it
    this.gap = '';                      // no pictures come at the moment: 'empty' = the PC sends none, 'lost' = nothing comes at all
    this.seconds = this.asleep = this.refusals = this.mute = this.waited = 0;
    this.bright = 0;                    // seconds in HDR
    this.moving = this.still = 0;       // seconds in a row with new pictures on the screen (six are enough), and those without although they were handed over
    this.tells = 0;                     // seconds in which the TV counted clearly more pictures than it left out
    this.leftOut = 0;                   // pictures, by the TV, as far as the hand-over can be the reason
    this.game = [0, 0, 0, 0, 0];        // seconds with a game on the screen, those with fewer pictures than the stream could carry, the pictures of these, all that were missing at the PC, and seconds with enough pictures that still missed one
    this.jerks = [];                    // the last ones: second and reason. Something that comes every two minutes has another cause than chance
    this.looks = this.usual = 0;        // into the TV (see explore), and the usual bytes of a picture
    this.held = [[], []];               // of small and big pictures, for each ms after the hand-over: looks, and pictures inside the TV
    this.spots = Array.from({ length: 10 }, () => [0, 0]);  // for each place of the hand-over between two refreshes of the TV: seconds, and pictures that it left out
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
      const format = await this.player.prepare(order.formats, order.outputs).catch(e => (e.message === 'format' ? this.end('format', this.player.why) : this.end('player', e.message)));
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
      Log.say(`${resume ? 'Fortsetzen' : 'Start'} nach ${Math.round(performance.now() - asked)} ms angenommen: ${this.player.name}, ${order.width}x${order.height}@${order.fps}, ${order.bitrate / 1000} Mbit/s, HDR ${order.hdr ? 'gewünscht' : 'aus'}${order.hdr && order.light ? ` mit ${order.light} Nits` : ''}, Ton ${order.channels} in ${order.outputs}, Reserve ${order.lead} ms, ${order.even ? 'flüssige Bewegung' : 'schnelle Reaktion'}`);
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
      if (name === 'video') this.refusal = m.text, this.full = m.full;
      this.player.note(name + ' refused: ' + m.text);
    } else if (m.kind === 'running') {
      if (name === 'video') this.picture = { words: new Int32Array(m.buffer), at: m.figures / 4, command: m.command / 4, dropped: m.leftOutByTv / 4, tick: m.tvTick / 4, rate: m.tvRate / 4, even: m.even / 4, light: m.light, last: {}, sum: {}, names: PICTURE };
      else this.sound = { words: new Int32Array(m.buffer), at: m.figures / 4, command: m.command / 4, last: {}, sum: {}, names: SOUND };
      if (m.room) Log.once(`Empfangspuffer: ${m.room} Byte`);
      if (this.hdr === false) this.lightUp();  // the PC was quicker with that word
      this.speak();
    } else if (m.kind === 'first') {
      Log.say(`Erstes vollständiges Bild vom PC ${Math.round(performance.now() - this.arranged)} ms nach der Vereinbarung`);
      Log.keep();
      this.pcSends = true;
      this.speak();
    } else if (m.kind === 'shown') {
      Log.say(`Erstes Bild beim Player ${Math.round(performance.now() - this.arranged)} ms nach der Vereinbarung`);
      Log.keep();
      this.shown = true;
      this.ready();
    } else if (m.kind === 'arranged') {
      this.zero = performance.now();
      const moment = Date.now(), zero = () => ({ moment, sent: Date.now() });
      // The modules have room for 16 characters, and no PC sends more
      const bytes = text => Array.from(text.slice(0, 16), c => c.charCodeAt(0)), { channels, outputs, codec, fps } = order;
      this.told = order.hdr ? order.light : 0;
      this.work('video', { session: this.session, link: this.link, zero: zero(), trackId: this.player.picture.trackId, settings: {
        ip: this.pc.ip, port: m.video.port, payload: order.packetSize - 16, codec, fps, canSkip: 0, even: order.even ? 1 : 0, rate: App.rate || Store.read('rate', 0), ping: bytes(m.video.ping), light: this.told && lightOf(this.told),
      } });
      this.work('audio', { session: this.session, zero: zero(), trackId: this.player.sound.trackId, settings: {
        ip: this.pc.ip, port: m.audio.port, channels, outputs, ms: order.soundMs, lead: order.lead, hold: order.hold, ping: bytes(m.audio.ping),
      } });
      this.arranged = this.good = this.fedAt = this.heardAt = performance.now();
      Log.say('Bereit: ' + Object.values(this.workers).map(({ name, took }) => `${name} ${took ? `nach ${took} ms` : 'noch nicht'}`).join(', '));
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
      this.lightUp();
    } else if (m.kind === 'other') {
      Log.say(`Der PC schickt auch 0x${m.number.toString(16)}: ${m.data}`);
    }
  }

  // The picture is there, and the PC listens to the controller
  ready() {
    if (!this.shown || !this.input || this.playing) return;
    this.playing = performance.now();
    this.mute = 0;  // what the sound did before the first picture says nothing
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

  // What every keyframe tells the TV about the brightness from now on. The next one comes at once
  lightUp(peak = this.order.light) {
    this.order.light = peak;
    const now = this.hdr ? peak : 0;
    if (!this.picture || this.told === now) return;
    this.told = now;
    Log.say(`Helligkeitsdaten für den Fernseher: ${now || 'keine'}`);
    const { words, light: at } = this.picture, view = new DataView(words.buffer);
    lightOf(now).forEach((value, i) => view.setUint16(at + 24 + 2 * i, value, true));
    Atomics.store(words, at / 4, now ? 1 : 0);
    askForKey(this.link);
  }

  // The module looks at it once per second. What it has learned about the way stays
  prefer(even) {
    Log.say(`Priorität beim Spielen: ${even ? 'Flüssige Bewegung' : 'Schnelle Reaktion'}`);
    Object.assign(this.order, { even, mixed: true });
    if (this.picture) Atomics.store(this.picture.words, this.picture.even, even ? 1 : 0);
  }

  fromPlayer(what, text) {
    if (what === 'open') {
      this.shut = '';
      this.base = null;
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
    // Behind another app the TV may let this one sleep. What comes meanwhile is thrown away, and that is no fault of the Wi-Fi
    if (core === this.picture && this.isAway()) for (const name of ['lost', 'missing']) core.sum[name] -= step[name], step[name] = 0;
    return step;
  }

  // Behind another app, or just back from there
  isAway() {
    return document.hidden || performance.now() - this.backAt < 3000;
  }

  second() {
    const t = performance.now();
    if (document.hidden) this.ticks++;
    this.speak();
    this.waited++;
    if (!this.playing && this.waited > NO_PICTURE) return this.end('no-picture', this.refusal, this.picture ? this.picture.sum.packets || 0 : 0);
    if (!this.picture || !this.sound) return this.waited >= WORKERS_START ? this.end('gone', 'a worker did not start') : undefined;
    const p = this.read(this.picture), s = this.read(this.sound), tv = this.player.counters();
    // The PC mixed the two up all the same: only a new start sorts them out
    if (p.strange + s.strange > 20) return this.end('gone', 'mixed up');
    // The TV took the format, but doesn't take a single picture of it. If its buffer is full, it is the player that hangs
    this.refusals = p.refused && !p.frames && !document.hidden ? this.refusals + 1 : 0;
    if (this.refusals >= 5) return this.end(this.full ? 'player' : 'format', this.refusal);
    // The same for the sound. If it did go before, a new player may get it back, but only once: the game matters more
    this.mute = s.refused && !s.appends && !document.hidden ? this.mute + 1 : 0;
    if (p.refused || s.refused) this.player.renumber(this.refusals > 1, this.mute > 1);
    if (!this.playing) return;
    const before = this.tv || tv, dropped = tv.dropped - before.dropped, away = this.isAway(), over = this.covered || away, aside = over || this.drew;
    this.tv = tv;
    this.covered = this.menuOpen;
    this.drew = false;
    // Some TVs count what they leave out as taken as well. All of them left out? One that has hardly ever counted otherwise says that also of
    // the pictures that it shows, perhaps a moment later, and then its count only tells that they go on
    const taken = tv.taken - before.taken, vain = dropped > 0 && (!taken || dropped >= (this.tells < 6 ? 0.9 : 1) * taken && taken + dropped > 1.5 * p.frames);
    if (taken > 1.5 * dropped) this.tells++;
    // Too many left out: the hand-over looks for a better moment (core/pace.h). But not if the menu, another app or new figures over the
    // picture are the reason
    if (!aside) this.leftOut += Math.max(0, dropped);
    Atomics.store(this.picture.words, this.picture.dropped, this.leftOut + 1);
    if (App.rate) Atomics.compareExchange(this.picture.words, this.picture.rate, 0, App.rate * 1e6);  // it was measured only after the start
    // When does the TV change its picture? The hand-over can keep to that (core/pace.h)
    requestAnimationFrame(at => this.over || Atomics.store(this.picture.words, this.picture.tick, (at - this.zero) * 100 >>> 0));  // its memory soon belongs to the next stream
    // A game that draws too few pictures jerks, however evenly they arrive. 30 and fewer are a film, a menu or a limit that somebody has set
    const { fps } = this.order, time = t - (this.countedAt || t - 1000), made = (p.frames + p.lost + p.left + p.refused - p.again) * 1000 / time, plays = made > 0.55 * Math.min(60, fps);
    this.countedAt = t;
    const hops = plays ? p.hops : 0;
    if (plays) this.game[0]++, this.game[3] += hops;
    if (plays && made < 0.95 * fps) this.game[1]++, this.game[2] += made;
    else if (hops) this.game[4]++;
    if (this.hdr) this.bright++;
    if (++this.seconds <= 10) this.early = tv.dropped;  // while it starts, the TV leaves some out, and that says nothing about the game
    else {
      if (over) this.early += Math.max(0, dropped);  // nor does what the menu costs, or the new start after a look into another app
      // What the eye may have noticed just now, and where it came from: the menu over the game tells it. What is left out until the next full
      // picture belongs to the one that got lost before
      const out = over || vain && this.tells < 6 ? 0 : dropped;
      const why = p.lost ? 'V' : p.skipped + hops ? 'P' : out > 0 && p.late ? 'S' : out > 0 || p.refused && !over ? 'F' : '';
      // While its thread stands still, nobody takes the packets. For too long, and it was the TV that lost them and not the Wi-Fi
      const stood = why === 'V' ? Math.round(Math.max(p.appendMaxUs, p.sleptMaxUs) / 1000) : '';
      if (why) this.jerk = { at: t, why: JERKS[why] }, this.jerks = [...this.jerks.slice(-35), this.seconds + why + stood];
    }
    if (over) this.base = null;
    this.tell('second', { picture: p, sound: s, time, shown: tv.shown - before.shown, dropped, hops, hdr: this.hdr, behind: t - this.zero - tv.time * 1000 });
    this.explore(p, dropped, aside);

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

    // Fifteen seconds without a picture, or in which the player refuses one for every five: something hangs that a new start can mend
    if (p.frames > 5 * p.refused || document.hidden) this.good = t;
    if (t - this.good > 15000) return this.end('gone', 'no picture');
    // A worker of the TV that stands still can't be woken up, only replaced
    this.asleep = document.hidden || s.wakes ? 0 : this.asleep + 1;
    if (this.asleep >= 4) return this.end('player', 'Der Ton blieb stehen');
    if (this.mute >= 5 && this.sound.sum.appends && !this.mended) return this.end('player', 'Der Fernseher nahm keinen Ton mehr an', 'mute');
    // The player takes pictures and shows none. Only a TV that has counted in six seconds in a row before can tell that. Seconds with few
    // pictures say nothing, nor do those in which it refuses to count, or just begins anew behind another app. But if its track counts as
    // closed and takes pictures all the same, few are enough, and so is a TV that has counted at all. A second in which it left out everything
    // is one without a picture as well. But only half as much, for the TV may do that for a moment when it changes its mode. And under the
    // menu it says nothing at all, neither for the picture nor against it
    const flows = p.frames > (this.shut ? 0 : this.order.fps / 2);
    if (taken > 0 && (!vain || this.tells < 6)) this.moving++, this.still = 0;
    else if (!vain || !over) {
      if (this.moving < 6 && !(this.shut && tv.shown)) this.moving = 0;
      else if (flows && !away && !tv.blind) this.still += vain ? 0.5 : 1;
    }
    if (this.still >= 4) this.end('player', 'Das Bild blieb stehen');
  }

  // Only the TV can tell what it does with the pictures. The log keeps what its counters give away: how long it takes for one, and
  // whether it leaves out more of them when the hand-over falls on a certain moment between two of its refreshes
  explore(p, left, aside) {
    if (this.seconds <= 10) return;
    const { video } = this.player, late = p.late || p.lost, spot = this.spots[late ? 9 : p.place];
    if (late ? !this.isAway() : !aside) spot[0]++, spot[1] += left;
    const read = name => Atomics.load(this.picture.words, this.picture.at + PICTURE.indexOf(name));
    // Besides its counters it may tell of each picture by itself. Once a minute: how many of ours were there since the menu or another app came in
    // between? One that never answers isn't asked again
    if (video.requestVideoFrameCallback && !this.asked && (!this.base || this.seconds % 60 === 57)) {
      this.asked = true;
      video.requestVideoFrameCallback((t, m) => {
        if (this.over) return;
        const given = read('frames'), seen = m.presentedFrames, { base } = this;
        this.asked = false;
        if (base && seen >= base.seen) this.report = `${seen - base.seen} von ${given - base.given}, zu sehen ${comma(m.expectedDisplayTime - t)} ms danach`;
        else this.base = { given, seen };  // the first one, or its number went back
      });
    }
    setTimeout(() => {
      if (this.over) return;
      const n = read('frames'), age = this.sinceGiven(), bytes = read('gaveBytes'), tv = this.player.counters(), inside = n - tv.taken;
      if (tv.blind || n !== read('frames') || age >= 1000 / this.order.fps) return;  // the next one came in between, or it is late
      this.usual += (bytes - this.usual) / ++this.looks;
      const ages = this.held[+(bytes > this.usual)], at = ages[age | 0] = ages[age | 0] || [0, 0];
      at[0]++, at[1] += inside;
    }, Math.random() * 100);
  }

  // ms since the player took the last picture. The clock of the worker may be a little ahead of this one
  sinceGiven() {
    const { words, at } = this.picture;
    return ((performance.now() - this.zero) * 100 - Atomics.load(words, at + PICTURE.indexOf('gaveAt')) | 0) / 100;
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
    this.covered = true;
    if (this.input && !this.over) this.input.pause(open || document.hidden);
  }

  // If the picture track of the player doesn't open again soon, only a new one helps. Should it take pictures, it only forgot to say so
  expectPlayer() {
    clearTimeout(this.away);
    this.away = setTimeout(() => this.shut && !(this.shown && this.sinceGiven() < 1000) && this.end('player', 'Der Player kam nicht zurück'), 4000);
  }

  hide() {
    clearTimeout(this.away);
    this.hiddenAt = Date.now();
    this.ticks = 0;
    Log.say('Die App ist verdeckt');
    if (this.input) this.input.pause(true);
    this.tell('hidden');
    this.away = setTimeout(async () => {
      try {
        // If the TV let the app sleep meanwhile, the PC has given us up long ago and hears nothing any more
        if (Date.now() - this.hiddenAt < HIDDEN_FOR + 1000) await this.tell('away');
      } finally {
        this.end('hidden', 'for too long');
      }
    }, HIDDEN_FOR);
  }

  show() {
    clearTimeout(this.away);
    this.backAt = performance.now();
    this.still = 0;  // the player begins anew: what stood before that says nothing any more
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
    if (this.jerks.length) Log.say(`Letzte Ruckler, Sekunde und Grund (V unterwegs verloren und wie viele ms der Empfang dabei mindestens stand, P am PC, S zu spät, F Fernseher, der letzte zuerst): ${[...this.jerks].reverse().join(' ')}`);
    if (!this.looks) return;
    this.held.forEach((ages, big) => Log.say(`Im Fernseher, ${big ? 'große' : 'kleine'} Bilder, je ms nach der Übergabe (mal 100): ${Array.from(ages, at => (at ? Math.round(100 * at[1] / at[0]) : '-')).join(' ')}`));
    Log.say(`Ausgelassen je Achtel des Bildwechsels, Sekunden/Bilder: ${this.spots.slice(0, 8).map(spot => spot.join('/')).join(' ')}, unbekannt ${this.spots[8].join('/')}, nach späten ${this.spots[9].join('/')}`);
  }

  summary() {
    if (!this.playing || !this.picture || !this.sound) return null;
    this.read(this.picture);
    this.read(this.sound);
    const { width, height, fps, codec, tenBit, fullRange, channels, outputs, bitrate, lead, even, mixed } = this.order, tv = this.player.counters();
    // The seconds are counted and not taken from the clock: it also runs while the TV has put the page to sleep. HDR is what most of them
    // had: the PC may switch its screen back before the stream ends
    return withMeans({
      when: Date.now(), seconds: this.seconds, width, height, fps, codec, tenBit, hdr: 2 * this.bright + !!this.hdr > this.seconds, full: !!fullRange, tone: toneOf(channels, outputs), bitrate, lead, even: mixed ? null : even,
      format: this.player.name, shown: tv.shown, dropped: tv.dropped, early: this.early || 0, behind: this.spots[9][1], game: this.game, picture: this.picture.sum, sound: this.sound.sum,
    });
  }
}

// Packets that never came. What was only overtaken by others isn't lost
const gone = ({ missing, overtaken = 0 }) => Math.max(0, missing - overtaken);

// What the sums of a summary mean for one picture
function withMeans(all) {
  const p = all.picture, frames = p.frames || 1, speed = p.arriveUs ? p.arriveBytes * 8 / p.arriveUs : 0;
  return Object.assign(all, {
    mbits: p.kilobytes * 8.192 / Math.max(1, all.seconds) / 1000, speed,
    hostMs: p.hostFrames ? p.hostTenths / p.hostFrames / 10 : 0, hostMaxMs: p.hostMax / 10,
    arriveMs: speed ? p.kilobytes * 8.192 / frames / speed : 0, holdMs: p.holdUs / frames / 1000, appendMs: p.appendUs / frames / 1000, appendMaxMs: p.appendMaxUs / 1000,
  });
}

// Two summaries of the same game, one after the other. With other settings the numbers begin anew, and only the time played goes on. But less
// than a minute says nothing: then those from before the change stay, and nobody hears of so short a time before it
function addUp(before, now) {
  const played = (before.played || before.seconds) + now.seconds, short = now.seconds < 60 && now.seconds < before.seconds;
  if (CHOSEN.some(name => before[name] !== now[name])) return Object.assign({}, short ? before : now, { played, part: short ? 'vor' : played - now.seconds < 60 ? '' : 'seit' });
  const sum = (a, b) => {
    const all = Object.assign({}, b);
    for (const key in a) if (!NOW.includes(key)) all[key] = PEAKS.includes(key) ? Math.max(a[key], b[key] || 0) : a[key] + (b[key] || 0);
    return all;
  };
  return withMeans(Object.assign(now, {
    played, part: played - before.seconds - now.seconds < 60 ? '' : 'seit', even: before.even === now.even ? now.even : null, seconds: before.seconds + now.seconds, shown: before.shown + now.shown, dropped: before.dropped + now.dropped, early: (before.early || 0) + now.early, behind: (before.behind || 0) + now.behind,
    game: before.game ? now.game.map((value, i) => value + before.game[i]) : now.game,
    picture: sum(before.picture, now.picture), sound: sum(before.sound, now.sound),
  }));
}
