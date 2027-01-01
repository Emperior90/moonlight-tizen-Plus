// What the app remembers: settings, PCs with their games, the last streams (localStorage) and the pictures of the games
// (IndexedDB). Nothing of it leaves the TV.
'use strict';

// ---- what happened, to look at afterwards ----
// The TV shows no messages of an app, so the app keeps its own: a page of the settings shows them

const Log = {
  lines: [],                      // [ms since the start of the app, text]
  say(text) {
    // The TV puts addresses of the home network into some of its messages: nobody needs them on a photo
    text = String(text).replace(/\b(?:10|127|172|192)(?:\.\d{1,3}){3}\b/g, '…').slice(0, 400);
    this.lines.push([Math.round(performance.now()), text]);
    if (this.lines.length > 400) this.lines.splice(60, 1);  // the beginning stays
    console.log(text);
  },
  // What would come again and again
  once(text) {
    if (!this.told.has(text)) this.told.add(text), this.say(text);
  },
  told: new Set(),
  before: undefined,              // the one of the last run, once it is known. Until then nothing may be written over it
  keep() {
    if (this.before !== undefined) Store.write('log', { when: Date.now(), lines: this.lines.slice(-250) });
  },
};
let lastError = '';  // one that comes back all the time shall not push the others out
['error', 'unhandledrejection'].forEach(name => window.addEventListener(name, e => {
  const what = e.reason || e.error || e, at = /[\w-]+\.js:\d+/.exec(what.stack || '') || [''], text = `Fehler: ${what.message || what.type || what} ${at[0]}`;
  if (text === lastError) return;
  Log.say(lastError = text);
  // Without any screen the app didn't even start: then the black page itself has to tell
  if (!document.querySelector('body > div')) document.body.append(text);
}));

// Asks something of the TV that not every one has or allows. The log gets the reason once
const denied = new Set();
function tv(name, how, otherwise) {
  try {
    return how();
  } catch (e) {
    if (!denied.has(name)) denied.add(name), Log.say(`${name} geht nicht: ${e.message}`);
    return otherwise;
  }
}

// ---- small values ----
// The TV writes localStorage to its memory whenever it likes, and leaving an app is a kill for it: what was written last can be
// gone, and then an older value is back. So everything has a copy that really is on the memory of the TV before anybody goes on

const Store = {
  times: {},  // when each value was written
  read(name, otherwise) {
    try {
      const text = localStorage.getItem(name);
      return text === null ? otherwise : JSON.parse(text);
    } catch (e) {
      delete this.times[name];
      return otherwise;
    }
  },
  write(name, value) {
    const text = JSON.stringify(value), at = this.times[name] = Math.max(Date.now(), (this.times[name] || 0) + 1);
    try {
      localStorage.setItem(name, text);
      localStorage.setItem('times', JSON.stringify(this.times));
    } catch (e) {
      if (name !== 'log') Log.say('Nicht gespeichert: ' + name);
    }
    Shelf.act('copies', 'readwrite', all => all.put({ at, text }, name)).catch(() => {});
  },
  // Brings back every value that has a newer copy. Returns the names of those
  async repair() {
    const found = await Shelf.act('copies', 'readonly', all => [all.getAllKeys(), all.getAll()]), changed = [];
    found[0].forEach((name, i) => {
      const { at, text } = found[1][i];
      if (at <= (this.times[name] || 0) || localStorage.getItem(name) === text) return;
      localStorage.setItem(name, text);
      this.times[name] = at;
      changed.push(name);
    });
    return changed;
  },
};

// The database of the TV, for copies and pictures
const Shelf = {
  open() {
    return this.database = this.database || new Promise((done, broken) => {
      const request = indexedDB.open('slipstream', 1);
      request.onupgradeneeded = () => ['copies', 'pictures'].forEach(name => request.result.createObjectStore(name));
      request.onsuccess = () => {
        const base = request.result;
        base.onclose = () => (this.database = null);  // the TV took it away: the next one opens it again
        this.database = Promise.resolve(base);  // also if it came too late for the first ones
        done(base);
      };
      request.onerror = () => {
        this.database = null;
        broken(request.error);
      };
      setTimeout(() => broken(new Error('the database does not answer')), 5000);
    });
  },
  // `how` gets the store and returns a request or a list of them. The result is there when it is on the memory of the TV
  async act(name, mode, how) {
    const work = (await this.open()).transaction(name, mode, { durability: name === 'copies' ? 'strict' : 'default' });
    return new Promise((done, broken) => {
      const asked = how(work.objectStore(name));
      work.oncomplete = () => done(Array.isArray(asked) ? asked.map(one => one.result) : asked.result);
      work.onerror = work.onabort = () => broken(work.error || new Error('the memory of the TV is full'));
    });
  },
};
Store.times = Store.read('times', {});

// ---- settings ----

const DEFAULTS = {
  size: 2160,         // lines of the picture
  fps: 60,
  mbits: 150,
  codec: 'auto',      // auto, av1, hevc or h264
  hdr: true,
  tenBit: true,       // also without HDR: finer steps in dark skies and shadows
  full: false,        // black and white are the lowest and the highest number, as on a computer. Video keeps a little space there
  tone: 'stereo',     // the kind of sound, a name of TONES
  rumble: true,
  family: 0,          // what the PC takes the controller for: 0 = what it is, 1 Xbox, 2 PlayStation
  even: true,         // the pictures wait as long as an even motion needs it. false = shorter: quicker, but with more jerks. Until 1.1.4 they didn't wait at all then
  reserve: 25,        // ms of sound in the player
  light: 0,           // what the TV hears about the brightness: 0 = nothing, else the brightest value (cd/m2)
  adapt: true,        // the PC may change the resolution of its screen
  rest: true,         // who only leaves the stream gets the game minimized at the PC, and back again with the return
  sort: 'last',       // the order of the games: last = the one played last comes first, name, or pc = as the PC tells them
  pads: {},           // what somebody changed at a controller, by its id. See adjusted() in input.js. Never changed in place
};

// What another version of the app may have left there doesn't count
const known = found => Object.fromEntries(Object.entries(found || {}).filter(([name, value]) => value !== null && typeof value === typeof DEFAULTS[name]));
const Settings = {
  all: Object.assign({}, DEFAULTS, known(Store.read('settings', {}))),
  reload() {
    Object.assign(this.all, DEFAULTS, known(Store.read('settings', {})));
  },
  set(name, value) {
    this.all[name] = value;
    // Only what differs from the defaults is kept, so that better defaults of a later version count
    Store.write('settings', Object.fromEntries(Object.entries(this.all).filter(([key, one]) => key in DEFAULTS && one !== DEFAULTS[key])));
  },
  reset() {
    Object.assign(this.all, DEFAULTS);
    Store.write('settings', {});
  },
};

// ---- PCs ----

// { id, name, ip, http, https, mac, certificate, identity, apps: [{ id, name, hdr }], played: { name of the game: { when, seconds } },
//   marks: { name of the game: 'first' or 'hidden' }, host: the name by which the router knows it, rests: the number of the game that the app has minimized there }
const Pcs = {
  all: [],
  // One that was there before stays the same object: a game may already run on it. What is gone in the newer copy is the mark of a game that rested
  reload() {
    this.all = [].concat(Store.read('pcs', [])).filter(pc => pc && pc.id && pc.ip).map(pc => Object.assign(this.all.find(one => one.id === pc.id) || {}, { rests: undefined }, pc));
  },
  get active() {
    return this.all[0] || null;  // the one used last stands first
  },
  save() {
    Store.write('pcs', this.all.map(({ heldUntil, ...pc }) => pc));
  },
  put(pc) {
    this.all = [pc, ...this.all.filter(one => one !== pc && one.id !== pc.id)];
    this.save();
  },
  // A PC has answered: the one that is known by now, perhaps with a new address, or a new one
  found(pc) {
    const known = this.all.find(one => one.id === pc.id);
    if (known) Object.assign(known, pc), this.save();
    return known || pc;
  },
  remove(pc) {
    this.all = this.all.filter(one => one !== pc);
    this.save();
    Pictures.forget(pc.id);
  },
  // The number of a game changes at the PC when its name or picture does, its name rarely does: so the name counts
  played(pc, app, seconds) {
    const before = (pc.played = pc.played || {})[app.name] || { seconds: 0 };
    pc.played[app.name] = { when: Date.now(), seconds: before.seconds + seconds };
    this.save();
  },
  // A favourite ('first'), a game nobody wants to see ('hidden'), or neither ('')
  mark(pc, app, how) {
    const { [app.name]: before, ...others } = pc.marks || {};
    pc.marks = how ? Object.assign(others, { [app.name]: how }) : others;
    this.save();
  },
  // The entry that shows the screen of the PC and starts nothing
  desktop: pc => (pc.apps || []).find(app => /^desktop$/i.test(app.name)),
  isDesktop: (pc, app) => !!app && app.id === (Pcs.desktop(pc) || {}).id,
  // The games as the start screen shows them: the one that runs, the favourites, then the others. Hidden are only those that don't
  // run, and never all of them
  games(pc, running) {
    const marks = pc.marks || {}, all = pc.apps || [], seen = all.filter(app => marks[app.name] !== 'hidden' || app.id === running);
    const when = app => (pc.played && pc.played[app.name] || { when: 0 }).when, { sort } = Settings.all;
    const byName = (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true });
    return (seen.length ? seen : all.slice()).sort((a, b) => (b.id === running) - (a.id === running) || (marks[b.name] === 'first') - (marks[a.name] === 'first')
      || (sort === 'last' ? when(b) - when(a) : 0) || (sort === 'pc' ? 0 : byName(a, b)));
  },
};
Pcs.reload();

// ---- pictures ----

const Pictures = {
  urls: new Map(),
  files: new Map(),  // address -> its file

  // The address of a stored picture; '' if the PC has none for this game, undefined if nobody asked it yet
  async url(pcId, appId) {
    const key = pcId + '/' + appId;
    if (!this.urls.has(key)) {
      const blob = await Shelf.act('pictures', 'readonly', all => all.get(key)).catch(() => undefined);
      if (blob === undefined) return undefined;
      this.show(key, blob);
    }
    return this.urls.get(key);
  },
  show(key, blob) {
    const url = blob ? URL.createObjectURL(blob) : '';
    this.urls.set(key, url);
    if (url) this.files.set(url, blob);
  },

  // Keeps a picture in the size in which the app shows it: a small file is there at once at the next start of the app
  async keep(pcId, appId, data) {
    const key = pcId + '/' + appId;
    let blob = null;
    if (data) {
      try {
        const image = await createImageBitmap(new Blob([data]));
        // Sunshine sends a tiny grey one if it has none
        if (image.width < 200) throw new Error('zu klein');
        const canvas = document.createElement('canvas');
        canvas.width = 600;
        canvas.height = 800;
        const scale = Math.max(600 / image.width, 800 / image.height), w = image.width * scale, h = image.height * scale;
        const brush = canvas.getContext('2d');
        brush.imageSmoothingQuality = 'high';
        brush.drawImage(image, (600 - w) / 2, (800 - h) / 2, w, h);
        image.close();
        blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.9));
      } catch (e) {
        Log.say('Bild nicht lesbar: ' + e.message);
      }
    }
    await Shelf.act('pictures', 'readwrite', all => all.put(blob, key)).catch(e => Log.say('Bild nicht gespeichert: ' + e.message));
    this.show(key, blob);
    return this.urls.get(key);
  },

  forget(pcId) {
    return Shelf.act('pictures', 'readwrite', all => all.delete(IDBKeyRange.bound(pcId + '/', pcId + '/\uffff'))).catch(() => {});
  },
};
