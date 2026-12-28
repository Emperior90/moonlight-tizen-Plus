// What the page asks a PC: directly what a page can ask, everything else through the PC worker (host.js).
'use strict';

const LIMITS = { info: 14000, pair: 335000, apps: 17000, picture: 25000, launch: 135000, quit: 50000, wake: 10000 };  // ms

class PcError extends Error {
  constructor(reason, text) {
    super(text || reason);
    this.reason = reason;
  }
}

let usualWay;  // to the sockets of this TV, 'direct' or 'script'. The first worker that gets ready by itself tells
// The memory of each module, in units of 64 KB as in build.sh, and what the last worker of each kind has left to the next one: the
// browser takes back what nobody uses any more only now and then, and after a few interruptions that would be some hundred megabytes
const PAGES = { host: 192, control: 32, video: 768, audio: 32 }, memories = {};
const room = pages => {
  try {
    return new WebAssembly.Memory({ initial: pages, maximum: pages, shared: true });
  } catch (e) {
    return null;  // the TV has no more. The worker says so, and then everything goes on as usual
  }
};

// A worker with its module. One that doesn't get ready hangs in a function of the TV: then a second one tries the other way to
// the sockets and hears again what was said to the first. That counts only for this one, the TV may just have been busy.
// `heard` gets what it says, `failed` a reason and a text. The check of the TV sets `ready`, which gets the report about the ways
class Helper {
  constructor(name, module, heard, failed) {
    Object.assign(this, { name, module, heard, failed, said: [], took: 0 });
    this.begin(usualWay);
  }

  begin(way) {
    const worker = this.worker = new Worker(this.name + '.js'), begun = performance.now();
    const other = text => {
      worker.terminate();
      Log.once(`${this.name}: ${text}`);
      if (this.forced) return this.failed('socket', text);
      this.forced = true;
      this.begin('script');
      this.said.forEach(job => this.worker.postMessage(job));
    };
    // If the TV stopped the whole page meanwhile, the answer is already there: one more look
    this.patience = setTimeout(() => (this.patience = setTimeout(() => other('keine Antwort'), 100)), 4000);
    worker.onerror = e => worker === this.worker && this.failed('error', e.message);
    worker.onmessage = ({ data }) => {
      if (worker !== this.worker) return;
      if (data.kind === 'prepared' || data.kind === 'unprepared') clearTimeout(this.patience);
      if (data.kind === 'unprepared') return other(data.text);
      if (data.kind !== 'prepared') return this.heard(data);
      this.said = null;
      this.took = Math.round(performance.now() - begun);
      if (!this.forced) usualWay = data.way;
      Log.once('Netzzugang: ' + data.report.join(', '));
      if (this.ready) this.ready(data.report);
    };
    const used = memories[this.name];
    delete memories[this.name];
    this.memory = used || room(PAGES[this.name]);
    worker.postMessage({ module: this.module, way, memory: this.memory, used: !!used });
  }

  say(job) {
    if (this.said) this.said.push(job);
    this.worker.postMessage(job);
  }

  // `idle`: it surely doesn't write into its memory any more
  stop(idle) {
    clearTimeout(this.patience);
    this.worker.terminate();
    this.worker = null;
    if (idle && !this.said) memories[this.name] = this.memory;
  }
}

// The PC worker does one task after the other. If it hangs in a function of the TV, a new one takes its place
class PcWorker {
  constructor(module) {
    Object.assign(this, { module, waiting: new Map(), count: 0, noted: '' });
  }

  // The log hears of every failure, but not again and again of the same one: the start screen asks every few seconds
  note(task, reason, text = '') {
    const line = `PC, ${task}: ${text.startsWith(reason) ? text : reason + ' ' + text}`.trim();
    if (line !== this.noted) Log.say(this.noted = line);
  }

  start() {
    const helper = this.helper = new Helper('host', this.module, data => {
      const task = this.waiting.get(data.id), { result, reason, text } = data;
      if (!task) return;
      this.waiting.delete(data.id);
      this.watch();
      if (data.waits) Log.once('Verbindungen gehen nur mit Warten');
      if (task.name === 'info' && !reason && !this.timed) this.timed = true, Log.say(`Erste Antwort des PCs nach ${Math.round(performance.now() - task.begun)} ms`);
      if (reason) this.note(task.name, reason, text), task.broken(new PcError(reason, text));
      else if (result && result.trouble) this.note(task.name, result.trouble, result.text), task.done(result);
      else task.done(result);
      if (this.aside && !this.waiting.size) this.helper.stop(), this.helper = null;
    }, (reason, text) => helper === this.helper && this.drop(reason, text));
  }

  // Somebody has left a start that isn't answered yet. Its connection may be dead, so nothing else shall wait behind it: from now
  // on another one works. This one still hears whether the PC has started the game
  leaveStart() {
    if (![...this.waiting.values()].some(task => task.name === 'launch')) return this;
    this.aside = true;
    return Object.assign(new PcWorker(this.module), { timed: this.timed, left: this });
  }

  // The PC still works on a start that somebody has left. So it doesn't answer, and yet it is awake
  get busy() {
    return !!this.left && this.left.waiting.size > 0;
  }

  // Every task has its limit, and that counts from its turn on
  watch() {
    clearTimeout(this.timer);
    const [first] = this.waiting.values(), hangs = () => this.drop('silent', 'hängt');
    // One more look, as above
    if (first) this.timer = setTimeout(() => (this.timer = setTimeout(hangs, 100)), LIMITS[first.name]);
  }

  // Everything that waits ends with this reason; the next task gets a new worker
  drop(reason, text) {
    if (this.helper) this.helper.stop();
    this.helper = null;
    clearTimeout(this.timer);
    const all = [...this.waiting.values()];
    this.waiting.clear();
    all.forEach(task => {
      if (reason !== 'left') this.note(task.name, reason, text);
      task.broken(new PcError(reason, text));
    });
  }

  ask(name, more) {
    if (!this.helper) this.start();
    return new Promise((done, broken) => {
      const id = ++this.count;
      this.waiting.set(id, { name, done, broken, begun: performance.now() });
      this.helper.say(Object.assign({ id, task: name }, more));
      if (this.waiting.size === 1) this.watch();
    });
  }
}

// A short look whether something answers at this address, without a worker. Returns what it tells everybody, or null. `host` can be a
// name as well: the browser asks the router for it, and the PC says itself which address it has. Everything else goes by that number
let unread = true;  // nobody has shown yet that the page may read what a PC answers
async function glance(host, port = 47989, patience = 1000, again = true) {
  const stop = new AbortController(), limit = () => setTimeout(() => stop.abort(), patience);
  let timer = limit();
  const get = mode => fetch(`http://${host}:${port}/serverinfo`, { mode, signal: stop.signal, cache: 'no-store' });
  try {
    const xml = new DOMParser().parseFromString(await (await get('cors')).text(), 'text/xml');
    const field = name => (xml.querySelector('root > ' + name) || {}).textContent || '';
    unread = unread && !field('uniqueid');  // the page of a printer or a router says nothing about PCs
    const ip = isNumber(host) ? host : field('LocalIP');
    if (!field('uniqueid') || !isNumber(ip) || ip.startsWith('127.') && ip !== host) return null;  // over IPv6 the PC doesn't tell a usable one
    return Object.assign({ ip, id: field('uniqueid'), name: field('hostname'), http: port, https: +field('HttpsPort') || port - 5 }, ip !== host && { host });
  } catch (e) {
    // Perhaps something answers, and the page only may not read it. Then the PC worker asks. Whoever was slow gets as much time again
    if (!again || !unread || !isNumber(host) || stop.signal.aborted) return null;
    clearTimeout(timer);
    timer = limit();
    if (!await get('no-cors').catch(() => null)) return null;
    Log.once('Die Seite darf die Antwort eines PCs nicht lesen, darum fragt der PC-Worker');
    return inquire(host, port, 2500);
  } finally {
    clearTimeout(timer);
  }
}

// The same question by the PC worker, which reads every answer. The log then has the reason if there is none
const inquire = (ip, http, patience) => App.loading.then(() => App.host.ask('info', { pc: { ip, http }, patience }))
  .then(pc => (pc.id ? { ip, id: pc.id, name: pc.name, http, https: pc.https } : null), () => null);

const isNumber = host => /^\d+(\.\d+){3}$/.test(host);

// Looks at all 254 addresses of the home network, 64 at a time. `found` hears every PC at once
async function searchNetwork(ownAddress, found, stopped = () => false, port = 47989) {
  const net = ownAddress.replace(/\d+$/, ''), all = Array.from({ length: 254 }, (_, i) => net + (i + 1)).filter(ip => ip !== ownAddress);
  await Promise.all(Array.from({ length: 64 }, async () => {
    while (all.length && !stopped()) {
      const pc = await glance(all.shift(), port);
      if (pc && !stopped()) found(pc);
    }
  }));
}

// A PC by its name, or null. Not every router knows the names in its network: so at the same time the app looks for a PC that calls
// itself so in Sunshine
function findByName(name, port, ownAddress) {
  const short = text => text.toLowerCase().replace(/\..*$/, '');  // without the domain of the router
  return new Promise(done => {
    let found = null;
    const end = pc => (found = found || pc) && done(found);
    Promise.all([glance(name, port, 4000).then(end), ownAddress && searchNetwork(ownAddress, pc => short(pc.name) === short(name) && end(pc), () => found, port)]).then(() => done(null));
  });
}

// Calls off a pairing while the PC still waits for the PIN
const cancelPairing = (pc, attempt) => fetch(`http://${pc.ip}:${pc.http || 47989}/pair?uniqueid=${attempt}`, { mode: 'no-cors' }).catch(() => {});

const randomHex = length => Array.from(crypto.getRandomValues(new Uint8Array(length / 2)), b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
