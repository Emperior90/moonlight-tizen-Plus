// The app itself: what it knows of the TV and the PC, and its screens outside a stream.
'use strict';

const VERSION = '1.1.1';

const App = {
  modules: {},
  host: null,  // the PC worker
  state: { asked: false, here: false, game: 0, trouble: '' },  // of the PC that is chosen. `trouble`: why it isn't usable
  gamesAt: 0,  // when its list of games was asked for
  chosen: 0,   // the game that is chosen on the start screen, also after another page or a game

  async start() {
    Keys.listen();
    this.registerKeys();
    MenuPads.start();
    this.loading = this.load();
    this.loading.catch(e => fatal(e));
    this.introduce();
    document.addEventListener('visibilitychange', () => {
      if (!Play.now) Log.say(document.hidden ? 'Die App ist verdeckt' : 'Die App ist wieder da');
      if (document.hidden) return this.hiddenAt = Date.now(), hushToast(), Log.keep();  // whoever is back only the next evening doesn't need the words of today
      this.screenSaver(this.saver);  // the TV can forget it meanwhile
      // After long nobody knows any more what the PC does. If it sleeps, OK then wakes it at once
      if (Date.now() - this.hiddenAt > AWAY) Object.assign(this.state, { asked: false, here: false, game: 0, trouble: '' }), this.changed && this.changed();
      if (!Play.now && this.watching) this.watching();
      if (this.ready) this.measure();
    });
    home();
    Log.say('Startseite steht');
    // Did the TV lose what was written last? Nothing new is written before this is known
    const repaired = Store.repair().then(names => {
      if (!names.length) return;
      Log.say('Wiederhergestellt: ' + names.join(', '));
      Settings.reload();
      Pcs.reload();
      if (!Play.now) home();
    }).catch(e => Log.say('Keine Zweitschrift: ' + e.message)).then(() => {
      const broken = Store.read('playing', null);
      Log.before = Store.read('log', null);
      if (broken && !Play.now) Log.say(`Beim letzten Mal wurde die App ${broken.starts ? 'beim Starten eines Spiels' : 'mitten im Spiel'} beendet`), Store.write('playing', null);
    });
    await this.loading;
    Log.say('Module bereit');
    await repaired;
    this.ready = true;
    if (this.watching) this.watching();
    await this.measure();
    if (!Play.now) Speakers.watchFirmware();
  },

  // How often does the TV change its picture? Another app, an HDMI device and a stream can change that, so this runs again after each of them
  async measure() {
    const rate = await pictureRate();
    if (!rate) return;  // the app was hidden meanwhile, and measures when it is back
    if (comma(rate, 2) !== comma(this.rate || 0, 2)) Log.say(`Der Fernseher wechselt das Bild ${comma(rate, 3)}-mal pro Sekunde`);
    this.rate = rate;
    if (rate > 45 && rate < 53 && !Play.now) toast('Der Fernseher läuft gerade mit nur 50 Bildern pro Sekunde. Schalte kurz auf ein eingeschaltetes HDMI-Gerät um und wieder zurück.');
  },

  // The first line of the log: which TV is this
  introduce() {
    this.firmware = tv('Firmware', () => webapis.productinfo.getFirmware(), '');
    this.about = [tv('Modell', () => webapis.productinfo.getModel()), 'Tizen ' + tv('Version', () => tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version'), '?'),
      this.firmware, (/Chrome\/(\d+)/.exec(navigator.userAgent) || ['?'])[0]].filter(Boolean).join(' · ');
    Log.say(`Slipstream ${VERSION} · ${this.about}`);
  },

  // The modules of the workers. The page fetches them once and hands them on
  async load() {
    const simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
    this.simd = simd;
    if (!simd) Log.say('Ohne Vektorrechnung');
    const files = { host: 'host.wasm', control: 'control.wasm', audio: 'audio.wasm', video: simd ? 'video.wasm' : 'video-plain.wasm' };
    await Promise.all(Object.entries(files).map(async ([name, file]) => {
      this.modules[name] = await WebAssembly.compile(await readFile(file));
    }));
    this.host = new PcWorker(this.modules.host);
  },

  registerKeys() {
    // One after the other: a name the TV doesn't know makes the whole call fail
    for (const name of ['MediaPlayPause', 'MediaPlay', 'ColorF2Yellow']) tv('Taste ' + name, () => tizen.tvinputdevice.registerKey(name));
  },

  saver: true,
  screenSaver(on) {
    this.saver = on;
    tv('Bildschirmschoner', () => {
      const { appcommon } = webapis, states = appcommon.AppCommonScreenSaverState;
      appcommon.setScreenSaver(on ? states.SCREEN_SAVER_ON : states.SCREEN_SAVER_OFF, () => {}, e => Log.once('Bildschirmschoner geht nicht: ' + (e && e.message)));
    });
  },

  // Has the TV itself a network? Only a clear "no" counts
  online: () => tv('Netzart', () => webapis.network.getActiveConnectionType()) !== 0,
  ownAddress: () => tv('Adresse', () => webapis.network.getIp(), '') || '',

  // What the PC says about itself is worth keeping
  learn(pc, info) {
    const news = info.trouble === 'other-pc' ? {} : { name: info.name || pc.name, https: info.https || pc.https };  // another one says nothing about ours
    if (info.trouble !== 'other-pc' && /[1-9a-f]/i.test(info.mac.replace(/[^\da-f]/gi, ''))) news.mac = info.mac;
    if (Object.keys(news).some(key => pc[key] !== news[key])) Object.assign(pc, news), Pcs.save();
    if (pc === Pcs.active && (this.slept || this.state.asked && !this.state.here)) this.awoke = performance.now();  // it slept, or it was off
    if (pc === Pcs.active) this.slept = false, Object.assign(this.state, { asked: true, here: true, game: info.paired ? info.game : 0, trouble: info.paired ? '' : info.trouble || 'unknown-here' });
  },

  // Its games, and the pictures that are missing, one after the other
  async learnGames(pc) {
    const apps = await this.host.ask('apps', { pc });
    if (JSON.stringify(apps) !== JSON.stringify(pc.apps)) pc.apps = apps, Pcs.save();
    if (this.changed) this.changed();
    for (const app of apps) {
      const known = await Pictures.url(pc.id, app.id);
      if (Play.now || !Pcs.all.includes(pc)) return;  // a game that starts doesn't wait behind a picture
      if (known !== undefined) continue;
      const data = await this.host.ask('picture', { pc, app: app.id }).catch(e => (e.reason === 'http' || e.reason.startsWith('pc-') ? null : undefined));
      if (data === undefined) return;
      const url = await Pictures.keep(pc.id, app.id, data);
      if (url && this.pictureCame) this.pictureCame(app, url);
    }
  },

  wake(pc) {
    if (!this.host) return this.loading.then(() => this.wake(pc));  // never later than needed: a PC that sleeps hears it before the first question
    const targets = ['255.255.255.255'], own = this.ownAddress();
    const [mask, ip] = [tv('Netzmaske', () => webapis.network.getSubnetMask(), ''), own].map(text => String(text).split('.').map(Number));
    if (ip.length === 4 && mask.length === 4) targets.push(ip.map((part, i) => (part & mask[i]) | (~mask[i] & 255)).join('.'));
    targets.push(pc.ip);
    // A question to a PC that sleeps keeps its worker busy for two seconds. The signal doesn't wait behind it
    const aside = this.host.waiting.size > 0, worker = aside ? new PcWorker(this.modules.host) : this.host;
    return worker.ask('wake', { mac: pc.mac, targets }).finally(() => aside && worker.drop('left'));
  },

  // The router may have given a PC another address. Its name is a cheap question, a look at the whole network is not
  async findAgain(pc, everywhere = true) {
    let found = null;
    const look = one => one && one.id === pc.id && (found = found || one);
    if (pc.host) look(await glance(pc.host, pc.http, 4000));
    if (!found && everywhere && this.ownAddress()) await searchNetwork(this.ownAddress(), look, () => found, pc.http);
    // A PC with a cable and Wi-Fi answers at two addresses. Then the one it had stays the right one
    if (found && (found.ip === pc.ip || (await glance(pc.ip, pc.http, 2500) || {}).id !== pc.id)) {
      Object.assign(pc, { ip: found.ip, http: found.http, https: found.https });
      Pcs.save();
    }
    return !!found;
  },

  leave() {
    try {
      tizen.application.getCurrentApplication().exit();
    } catch (e) {
      window.close();
    }
  },
};

async function readFile(name) {
  try {
    const answer = await fetch(name);
    if (answer.ok) return await answer.arrayBuffer();
  } catch (e) { /* the other way below */ }
  return new Promise((done, broken) => {
    const request = new XMLHttpRequest();
    request.open('GET', name);
    request.responseType = 'arraybuffer';
    request.onload = () => (request.response && request.response.byteLength ? done(request.response) : broken(new Error(name + ' fehlt')));
    request.onerror = () => broken(new Error(name + ' fehlt'));
    request.send();
  });
}

function fatal(e) {
  UI.show(sheet('fatal', 'Die App kann nicht starten', [make('p', null, 'Installiere sie bitte noch einmal. Der Fernseher meldet: ' + e.message)], null, button('App beenden', App.leave)), { back: App.leave });
}

// ---- words ----

function span(seconds) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'unter einer Minute';
  return minutes < 60 ? `${minutes} Minute${minutes === 1 ? '' : 'n'}` : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} Stunden`;
}
// The numbers of a game belong to one choice of settings
const lasted = ({ seconds, part }) => span(seconds) + (part ? ` ${part} dem Umstellen` : '');
function day(when) {
  const midnight = new Date().setHours(0, 0, 0, 0), days = Math.ceil((midnight - when) / 86400000);
  if (days <= 0) return 'heute';
  if (days === 1) return 'gestern';
  return days < 14 ? `vor ${days} Tagen` : new Date(when).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
}

const brand = () => make('div', { class: 'brand' }, make('i', { class: 'mark' }), 'Slipstream');
function clock() {
  const shown = make('div', { class: 'clock' });
  const tick = () => {
    if (shown.isConnected || !shown.textContent) shown.textContent = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    else clearInterval(timer);
  };
  const timer = setInterval(tick, 5000);
  tick();
  return shown;
}

// A screen built like the start screen: words on the left, slices beside them, and below what one can do
const sheet = (kind, title, words, slices, ...answers) => make('div', { class: 'screen ' + kind }, make('div', { class: 'about' }, headline(title), ...words), slices,
  make('div', { class: 'foot' }, make('div', { class: 'answers' }, ...answers), make('div', { class: 'bar' }, brand(), clock())));

// ---- start screen ----

const WIDE = 680, WORDS = 744;  // px: a whole cover, and the place for words beside it

function home() {
  const pc = Pcs.active;
  if (!pc) return welcome();
  const { state } = App;
  const title = make('h1'), line = make('div', { class: 'state' }), go = make('div', { class: 'go' }), words = make('div', { class: 'about' }, title, line, go);
  const shelf = make('div', { class: 'shelf' }), sky = make('canvas', { class: 'sky', width: 48, height: 162 }), stage = make('div', { class: 'stage' }, sky, make('i', { class: 'edge' }));
  const dot = make('i', { class: 'dot' }), actions = make('div', { class: 'actions' });
  const machine = button(pc.name || 'PC', () => settings('pc'), { kind: 'machine' }), power = button('', () => powerQuestion(pc, begin));
  const liked = app => (pc.marks || {})[app.name] === 'first', like = button('Favorit', () => (Pcs.mark(pc, chosen, liked(chosen) ? '' : 'first'), App.changed()), { image: 'star' });
  machine.prepend(dot);
  const tiles = new Map();
  let chosen = null, timer = 0, painted = null;

  // The chosen game shows its whole cover and has a place for words beside it, the others are strips. Each lies under its left neighbour:
  // so a step moves them by one strip only, and the TV has nothing to paint. With more than five games the row goes sideways
  const place = () => {
    const all = [...shelf.children], n = all.length, at = Math.max(0, all.indexOf(tiles.get(chosen ? chosen.id : App.chosen)));
    const beside = Math.min(n - 1, n > 4 ? 4 : 3), step = (1920 - WORDS - WIDE) / Math.max(1, beside), left = at - Math.max(0, Math.min(at - 1, n - 1 - beside));
    if (shelf.step !== step) shelf.style.setProperty('--strip', (shelf.step = step) + 'px'), shelf.style.setProperty('--end', Math.min(1, 0.44 + 0.0017 * step));
    all.forEach((one, i) => {
      const from = one.x, x = one.x = (left + i - at) * step + (i < at ? step - WIDE : WORDS), jumps = from !== undefined && from < 0 !== x < 0;
      const was = one.seen, seen = one.seen = x < 1920 + step && x + WIDE > -step, way = (x, opacity, offset) => ({ transform: `translate3d(${x}px,0,0)`, opacity, offset });
      one.className = `choice tile${i === at ? ' wide' : i < at ? ' before' : ''}${i < at - left || i > at - left + beside ? ' beyond' : i > at && i === at - left + beside ? ' last' : ''}${jumps || !was && !shelf.matches('.new') || !seen ? ' jumps' : ''}${one.matches('.on') ? ' on' : ''}`;
      Object.assign(one.style, { zIndex: n - i, transform: `translate3d(${x}px,0,0)`, visibility: seen ? '' : 'hidden' });
      if (one.way) one.way.cancel();
      // To the other side of the words: it leaves on this side and comes in on that one
      one.way = jumps && one.animate(x < 0 ? [way(from, 1, 0), way(from - 90, 0, 0.5), way(x + 90, 0, 0.5), way(x, 1, 1)] : [way(x - 90, 0, 0), way(x, 1, 1)], { duration: 180, easing: 'ease-out' });
      if (seen && one.dress) one.dress();
    });
    words.x = left * step;
    stage.style.transform = words.style.transform = `translate3d(${words.x}px,0,0)`;
  };
  const say = () => {
    const away = state.asked && !state.here;
    dot.className = 'dot ' + (!state.asked ? '' : state.trouble ? 'bad' : state.here ? 'good' : 'warn');
    machine.lastChild.textContent = pc.name || 'PC';
    power.lastChild.textContent = away && state.trouble !== 'refused' ? 'PC wecken' : 'PC ausschalten';
    line.textContent = go.textContent = '';
    if (!chosen) {
      headline(pc.name || 'Dein PC', title);
      line.textContent = state.trouble === 'refused' ? 'Der PC ist an, aber Sunshine läuft dort nicht.' : state.trouble ? 'Dieser Fernseher ist noch nicht gekoppelt.' : away ? 'Der PC ist aus oder nicht im Netz.' : pc.apps ? 'In Sunshine ist am PC noch kein Spiel eingetragen.' : 'Ich hole die Spiele vom PC …';
      return;
    }
    const played = pc.played && pc.played[chosen.name], runs = chosen.id === state.game, off = state.asked && goesOff(pc);
    headline(chosen.name, title);
    if (like.star !== liked(chosen)) like.firstChild.replaceWith(icon((like.star = liked(chosen)) ? 'starred' : 'star'));
    line.textContent = !state.asked && !runs ? (played ? past(played) : '')
      : state.trouble === 'refused' ? 'Der PC ist an, aber Sunshine läuft dort nicht.'
        : off ? (pc.offKind === '/r' ? 'Der PC startet gerade neu.' : 'Der PC geht gerade aus. Danach weckt OK ihn wieder.')
        : away ? (!App.online() ? 'Der Fernseher hat gerade keine Netzwerkverbindung.' : pc.mac ? 'Der PC schläft.' : 'Der PC antwortet nicht. Ist er an?')
          : state.trouble === 'other-pc' ? `Unter der Adresse von ${pc.name || 'deinem PC'} antwortet ein anderer PC.`
            : state.trouble ? 'Der PC kennt diesen Fernseher nicht\u00a0mehr.'
              : runs ? 'Läuft gerade am PC.' : played ? past(played) : '';
    if (runs) line.prepend(make('i', { class: 'runs' }));
    // What OK does. Nothing stands there while OK can't start a game
    go.textContent = lost() || (state.trouble || off || away && !App.online() ? '' : away && pc.mac ? 'Wecken und starten' : runs ? 'Weiterspielen' : 'Starten');
    go.stands = tiles.get(chosen.id);
  };
  const past = ({ when, seconds }) => `Zuletzt ${day(when).replace(/^\d/, 'am $&')}, insgesamt ${span(seconds).replace(/ (?=\S+$)/, '\u00a0')} gespielt`;  // the number stays with its unit
  // The PC is there, but it isn't ours any more. Then OK mends that first
  const lost = () => (!state.here ? '' : state.trouble === 'other-pc' ? 'PC suchen' : state.trouble ? 'Neu koppeln' : '');
  const mend = () => (state.trouble === 'other-pc' ? welcome() : pairing(pc));
  const buttons = () => {
    const running = (pc.apps || []).find(app => app.id === state.game), wanted = !chosen && lost() || state.game && 'quit ' + (running ? running.id : '') || '';
    if (actions.dataset.shows === wanted) return;
    actions.dataset.shows = wanted;
    const had = UI.top && actions.contains(UI.top.focus);
    actions.replaceChildren(...(!wanted ? [] : [wanted === lost() ? button(wanted, mend)
      : button(running ? 'Spiel beenden' : 'Laufendes Programm beenden', () => quitGame(pc, running), { image: 'stop' })]));
    if (had || wanted && wanted === lost() && UI.top && UI.top.focus === machine) UI.select(chosen && tiles.get(chosen.id));  // without games it is the first thing to do
  };
  const paint = url => {
    if (url === painted) return;
    painted = url;
    clearTimeout(timer);
    sky.classList.remove('seen');
    timer = setTimeout(async () => {
      const colours = url && await wind(url);
      if (url !== painted) return;
      wake(sky, colours);
      sky.classList.add('seen');
    }, 180);
  };
  const tile = app => {
    let one = tiles.get(app.id);
    if (!one) {
      tiles.set(app.id, one = make('button', { class: 'choice tile' }, cover(app.name), strip(app.name)));
      // Its picture comes when it is to be seen for the first time: forty at once would keep the TV busy
      one.dress = () => (one.dress = null, Pictures.url(pc.id, app.id).then(url => url && App.pictureCame(app, url)));
    }
    one.press = () => (lost() ? mend() : begin(app));
    one.look = () => {
      const all = [...shelf.children], from = all.indexOf(tiles.get(chosen && chosen.id)), to = all.indexOf(one);
      chosen = app;
      App.chosen = app.id;
      place();
      say();
      const at = x => `translate3d(${words.x + x}px,0,0)`;
      if (from !== to) words.animate({ opacity: [0, 1], transform: [at(from > to ? -48 : 48), at(0)] }, { duration: 180, easing: 'ease-out' });
      paint(one.url);
    };
    // Before its name stands whether it runs, or that it is a favourite. The name leaves room for that
    const name = one.querySelector('.name'), sign = app.id === state.game ? 'runs' : liked(app) ? 'liked' : '';
    if (one.sign === sign) return one;
    one.sign = sign;
    name.replaceChildren(...(sign ? [make('i', { class: sign })] : []), app.name);
    name.style.setProperty('--long', 860 / (extent(app.name) + ({ runs: 0.46, liked: 0.9 }[sign] || 0)) + 'px');
    return one;
  };
  const begin = async (app, power) => {
    if (Play.now) return;
    if (!App.host) {
      toast('Einen Moment noch …');
      await App.loading;
      if (Play.now || !UI.top.root.querySelector('.shelf') || Pcs.active !== pc) return;  // OK was pressed twice meanwhile, or somebody has gone on to another page
    }
    const { trouble, total, message, played } = await Play.start(pc, app, power).catch(e => ({ trouble: troubleOf.other(e.message) }));
    App.state.asked = false;
    if (trouble) App.state.game = 0;  // who knows
    if (played && !power) app = played, App.chosen = app.id;  // can be another one, if that still ran
    home();
    await visible();
    const said = pc.offUntil && !goesOff(pc) ? '' : message;  // the next evening nobody wants to hear that the PC goes off in a moment
    if (trouble) {
      const answer = await question(trouble.title, trouble.help.filter(Boolean), trouble.pair ? [['Neu koppeln', 'pair'], ['Zurück']]
        : trouble.anyway ? [['Warten'], ['Trotzdem starten', 'anyway']] : trouble.final ? [['Zurück']] : [['Nochmal versuchen', 'again'], ...(trouble.desktop ? [['Zum Desktop', 'desktop']] : []), ['Zurück']]);
      if (answer === 'pair') pairing(pc);
      if (answer === 'anyway') delete pc.offUntil, delete pc.offKind, Pcs.save();  // somebody stopped it at the PC
      if (answer === 'again' || answer === 'anyway') begin(app, power);
      if (answer === 'desktop') begin(trouble.desktop);
    } else {
      const [text, , less] = total && total.seconds > 60 ? verdict(total) : [];
      const words = [said, text && `${lasted(total)} gespielt. ${text}`].filter(Boolean).join(' ');
      // Something was wrong, and less data helps: that is one press from here. Who doesn't want it isn't asked again
      if (less && total.bitrate === Settings.all.mbits * 1000 && less < Settings.all.mbits && Store.read('enough', 0) !== Settings.all.mbits) {
        const answer = await question(text, [said, `Mit weniger Datenmenge passiert das seltener. Jetzt sind ${Settings.all.mbits} Mbit/s eingestellt.`].filter(Boolean), [[`Auf ${less} Mbit/s senken`, 'less'], ['So lassen', 'keep']]);
        if (answer === 'less') Settings.set('mbits', less), toast(`Ab jetzt sind es ${less} Mbit/s.`);
        else if (answer === 'keep') Store.write('enough', Settings.all.mbits);
      } else if (words) {
        toast(words);
      }
    }
  };
  home.begin = begin;

  App.changed = () => {
    if (!screen.isConnected) return;
    const list = Pcs.games(pc, state.game), open = UI.top.root === screen, now = open && UI.top.focus;
    for (const [id, one] of tiles) if (!list.some(app => app.id === id)) one.remove(), tiles.delete(id);
    shelf.classList.toggle('new', !shelf.firstChild);  // the first ones drive in
    const all = list.map(tile);
    if (all.some((one, i) => shelf.children[i] !== one)) shelf.append(...all);
    if (chosen && !list.includes(chosen)) chosen = list.find(app => app.id === chosen.id) || null;
    place();
    like.hidden = !list.length;
    // Until a person has chosen one it is the first one, and so the running one, even if the PC tells that only later
    const free = !App.chosen, first = tiles.get(App.chosen) || shelf.firstElementChild;
    if (!chosen && list.length && !open) UI.layers[0].focus = first;  // behind a question
    else if (list.length && (!chosen || free && now && shelf.contains(now))) UI.select(first);
    else if (now) UI.select(now.isConnected ? now : chosen && tiles.get(chosen.id));
    if (free) App.chosen = 0;
    buttons();
    say();
  };
  App.pictureCame = (app, url) => {
    const one = tiles.get(app.id);
    if (!one || one.url) return;
    one.url = url;
    one.firstChild.append(make('img', { class: 'picture', src: url }));
    wind(url).then(colours => colours && one.lastChild.prepend(colours));
    if (chosen && chosen.id === app.id) paint(url);
  };

  const screen = make('div', { class: 'screen' }, shelf, stage, words, make('div', { class: 'foot' }, actions,
    make('div', { class: 'bar' }, like, machine, power, button('Einstellungen', () => settings()), brand(), clock())));
  UI.show(screen, { back: askToLeave, closed: () => clearInterval(watch), key: name => {
    // The slices overlap, so their order counts and not their place. Up from the ways below always leads back to the chosen one
    const at = UI.top.focus, inside = shelf.contains(at), next = name === 'left' ? at.previousElementSibling : name === 'right' ? at.nextElementSibling : null;
    if (inside && (name === 'left' || name === 'right')) return next && UI.select(next), true;
    if (inside || name !== 'up' || !chosen) return false;
    UI.select(tiles.get(chosen.id));
    return true;
  } });
  App.changed();

  // Asks the PC now and again how it is
  let busy = false, misses = 0;
  App.watching = async () => {
    if (busy || Play.now || document.hidden || !App.ready || !screen.isConnected || UI.layers[0].root !== screen) return;
    busy = true;
    const before = state.here;
    try {
      App.learn(pc, await App.host.ask('info', { pc, patience: 2500 }));
      misses = 0;
    } catch (e) {
      if (pc !== Pcs.active) return;  // somebody has chosen another one meanwhile, and that one has its own answer
      // It was to go off by now, and doesn't answer: so it did, whoever may switch it on again
      if (!App.host.busy && pc.offKind === '/s' && goesOff(pc) < 30000) pc.offKind = 'off', Pcs.save();
      // One lost answer doesn't mean that a PC is off
      if (!App.host.busy && (!state.here || misses++)) Object.assign(state, { asked: true, here: false, game: 0, trouble: e.reason === 'refused' ? 'refused' : '' });
      else return busy = false, void setTimeout(() => App.watching(), 1500);  // until then nothing is known
    }
    busy = false;
    if (!screen.isConnected) return;
    // It was told to go off. Did it?
    if (pc.offUntil && Date.now() > pc.offUntil + 30000) {
      Log.say('Nach dem Ausschalten ist der PC ' + (state.here ? 'an' : 'aus'));
      // Later than that somebody may have switched it on again
      if (state.here && pc.offKind === '/s' && Date.now() < pc.offUntil + 120000) toast(`${pc.name || 'Der PC'} ist nicht ausgegangen. Vielleicht wartet dort eine Frage von Windows.`, 'bad');
      delete pc.offUntil;
      delete pc.offKind;
      Pcs.save();
    }
    App.changed();
    // The router may have given it another address since the last time, and this one to a thing that refuses
    if (state.trouble === 'other-pc' || !state.here) {
      const everywhere = App.searched !== pc && !!App.ownAddress(), { ip } = pc;
      if (everywhere) App.searched = pc;
      App.findAgain(pc, everywhere).then(() => pc.ip !== ip && App.watching());
    }
    // Somebody may add a game at the PC while the app is open
    if (state.here && !state.trouble && (!before || Date.now() - App.gamesAt > 60000)) {
      App.gamesAt = Date.now();
      App.learnGames(pc).catch(e => (App.gamesAt = 0, Log.once('Spieleliste: ' + e.message)));
    }
  };
  const watch = setInterval(() => App.watching(), 10000);
  App.watching();
}

async function askToLeave() {
  const pc = Pcs.active, app = pc && App.state.here && (pc.apps || []).find(one => one.id === App.state.game);  // of a PC that sleeps nobody knows
  if (await question('Slipstream beenden?', app && !Pcs.isDesktop(pc, app) ? `${app.name} läuft am PC mit voller Last weiter.` : '', [['Beenden', true], ['Bleiben', false]])) App.leave();
}

async function quitGame(pc, app) {
  const name = app ? app.name : 'Das laufende Programm';
  if (!await question(`${name} beenden?`, endsWith(pc, app), [['Abbrechen', false], ['Beenden', true, 'danger']])) return;
  toast(`${name} wird beendet …`);
  try {
    toast(await App.host.ask('quit', { pc }) ? `Sunshine hat ${app ? name : 'das laufende Programm'} beendet.` : 'Am PC läuft noch etwas.');
  } catch (e) {
    const { title } = explain(e.reason, e.message, pc);
    toast(title, 'bad');
  }
  App.watching();
}

// A PC that is on can be switched off, one that is off can be woken
async function powerQuestion(pc, begin) {
  const { state } = App, apps = pc.apps || [];
  if (state.trouble === 'refused') return toast('Dafür muss Sunshine am PC laufen.');
  if (!state.here) {
    if (!state.asked) return toast('Einen Moment noch: Ich frage den PC gerade.');
    if (!pc.mac) return toast('Der PC lässt sich erst wecken, wenn er einmal an war und die App ihn erreicht hat.');
    toast('Der PC wird geweckt …');
    App.searched = null;  // awake it may have another address: then the start screen looks for it once more
    delete pc.offUntil;
    delete pc.offKind;
    Pcs.save();
    App.changed();
    return App.wake(pc).catch(e => toast('Der Fernseher konnte das Wecksignal nicht senden (' + e.reason + ').', 'bad'));
  }
  const app = apps.find(one => one.id === state.game) || Pcs.desktop(pc);
  if (!app) return toast('Dafür braucht Sunshine am PC den Eintrag „Desktop“.');
  const answer = await question('PC ausschalten?', [
    `Die App verbindet sich kurz und gibt dem PC den Befehl. Lass den Fernseher an, bis die Startseite wieder da ist. Nach ${comma(SHUTDOWN_AFTER / 60)} Minuten geht der PC aus.`,
    state.game ? `${app.name} wird dabei beendet. Nicht gespeicherter Fortschritt geht verloren.`
      : state.asked ? 'Dafür muss jemand am PC angemeldet sein.' : 'Ein Spiel, das dort noch läuft, wird dabei beendet.',  // somebody was quicker than the answer of the PC
  ], [...(state.game ? [['Abbrechen']] : []), ['Ausschalten', 'shutdown'], ['Neu starten', 'restart'], ...(state.game ? [] : [['Abbrechen']])]);
  if (answer) begin(app, answer);
}

// ---- finding and pairing a PC ----

function welcome() {
  const first = !Pcs.all.length, list = make('div', { class: 'found' }), text = make('p', null, 'Ich suche im Heimnetz nach deinem PC …');
  const found = new Map(), pcs = () => new Set(found.values()).size;  // by address: a PC with a cable and Wi-Fi has two
  let stopped = false;
  const back = () => (first ? askToLeave() : home());
  const type = button('Adresse oder Name eingeben', () => (stopped = true, address()));
  const again = button('Nochmal suchen', () => (stopped = true, welcome())), test = button('Diagnose', () => (stopped = true, settings('test')));
  UI.show(sheet('welcome', first ? 'Willkommen' : 'PC hinzufügen', [text], list, again, type, test), { back, closed: () => (stopped = true) });
  UI.select(type);
  const own = App.ownAddress();
  if (!own) return void (text.textContent = 'Der Fernseher ist mit keinem Netz verbunden, oder er verrät seine Adresse nicht. Die Adresse oder den Namen des PCs kannst du selbst eingeben.');
  const begun = performance.now();
  searchNetwork(own, pc => {
    if (found.has(pc.ip) || !list.isConnected) return;
    const known = Pcs.all.find(one => one.id === pc.id);
    const one = make('button', { class: 'choice', press: () => (stopped = true, pairing(Pcs.found(pc))) }, make('div', { class: 'name' }, pc.name || pc.ip),
      make('small', null, pc.ip + (known ? ' · schon gekoppelt' : '')), make('div', { class: 'go' }, known ? 'Neu koppeln' : 'Koppeln'));
    found.set(pc.ip, pc.id);
    list.append(one);
    text.textContent = pcs() < found.size ? 'Ein PC mit Kabel und WLAN steht zweimal da. Nimm dann die Adresse des Kabels.' : found.size === 1 ? 'Diesen PC habe ich gefunden:' : 'Diese PCs habe ich gefunden:';
    if (found.size === 1 && UI.top.focus === type) UI.select(one);
  }, () => stopped).then(() => {
    if (stopped) return;
    Log.say(`Suche im Heimnetz: ${pcs()} PC nach ${comma((performance.now() - begun) / 1000)} s`);
    if (found.size) return;
    text.replaceChildren('Ich habe keinen PC gefunden. Läuft am PC ', make('b', null, 'Sunshine'), ', und ist er im selben Netz wie der Fernseher?');
  });
}

function address() {
  const start = App.ownAddress().replace(/\d+$/, '');  // most addresses in the home network begin so
  const field = make('input', { class: 'choice field', type: 'text', value: start, maxLength: 60, autocomplete: 'off', spellcheck: false });
  const text = make('p', null, 'Beides steht am PC in den Einstellungen: die IPv4-Adresse unter Netzwerk und Internet → Eigenschaften, der Name unter System → Info.');
  // Who types letters means a name: then the beginning of an address goes
  const typed = () => (!/\p{L}/u.test(field.value) || !start || !field.value.startsWith(start) ? field.value : field.value.slice(start.length)).trim();
  field.addEventListener('input', e => {
    if (!e.isComposing && typed() !== field.value.trim()) field.value = typed();
    field.style.fontSize = Math.min(150, 960 / extent(field.value + 'mm')) + 'px';
  });
  let asks = false;
  const check = async () => {
    if (asks) return;  // the keyboard of the TV and the button may both say so
    const [, host, port] = /^([^:/]+?)(?::(\d+))?$/.exec(typed()) || [], http = +port || 47989, number = isNumber(host);
    if (!number && !/\p{L}/u.test(host || '')) return void (text.textContent = 'Eine Adresse besteht aus vier Zahlen mit Punkten, zum Beispiel 192.168.1.20. Oder tippe den Namen ein.');
    asks = true;
    text.textContent = number ? 'Ich frage nach …' : `Ich suche ${host} …`;
    // If the page gets no answer that it can read, the PC worker asks: the log then has its reason
    const answered = found => (found.id ? { ip: host, id: found.id, name: found.name, http, https: found.https } : null);
    const pc = number ? await glance(host, http, 4000) || await App.loading.then(() => App.host.ask('info', { pc: { ip: host, http } })).then(answered, () => null)
      : await findByName(host, http, App.ownAddress());
    if (!number) Log.say('PC über seinen Namen: ' + (!pc ? 'nicht gefunden' : pc.host ? 'der Router kennt ihn' : 'durch die Suche im Heimnetz'));
    asks = false;
    if (!field.isConnected) return;  // somebody went back meanwhile
    if (!pc) return void (text.textContent = number ? `Unter ${host} antwortet kein Sunshine. Stimmt die Adresse, und ist der PC an?` : `Einen PC mit dem Namen ${host} finde ich nicht. Stimmt der Name, und ist der PC an? Sonst nimm die Adresse.`);
    pairing(Pcs.found(pc));
  };
  field.press = () => (field.focus(), field.click());
  field.done = () => (field.blur(), check());
  UI.show(sheet('address', 'Adresse oder Name des\u00a0PCs', [text], make('div', { class: 'slab' }, field), button('Verbinden', check), button('Zurück', welcome)), { back: welcome, first: field });
  field.press();
}

async function pairing(pc) {
  const pin = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0'), attempt = randomHex(16);
  let over = false;
  const leave = () => {
    if (over) return;
    over = true;
    Log.say(`Koppeln nach ${Math.round((performance.now() - begun) / 1000)} s abgebrochen`);
    cancelPairing(pc, attempt);
    if (App.host) App.host.drop('left');  // the modules may still be loading
    Pcs.active ? home() : welcome();
  };
  UI.show(sheet('pairing', `Mit ${pc.name || pc.ip} koppeln`, [
    make('p', null, 'Öffne am PC im Browser die Seite von Sunshine: ', make('b', null, 'https://localhost:47990'), '. Klicke dort auf ', make('b', null, 'PIN'), ', tippe diese vier Zahlen ein und gib dem Fernseher einen\u00a0Namen.'),
    make('p', null, 'Das ist nur einmal nötig. Danach geht es hier von selbst weiter.'),
  ], make('div', { class: 'pin' }, [...pin].map(digit => make('span', null, digit))), button('Abbrechen', leave)), { back: leave });
  const begun = performance.now();
  try {
    await App.loading;
    if (over) return;
    const keys = await App.host.ask('pair', { pc, pin, name: 'Slipstream', attempt });
    if (over) return;
    over = true;
    Pcs.put(Object.assign(pc, keys));
    Object.assign(App.state, { asked: false, here: true, game: 0, trouble: '' });
    App.gamesAt = 0;
    home();
    toast(`${pc.name || 'Der PC'} ist gekoppelt.`);
  } catch (e) {
    if (over) return;
    over = true;
    const [title, help] = e.reason === 'pin' ? ['Die PIN stimmte nicht', 'Beim nächsten Versuch gibt es eine neue PIN.']
      : e.reason === 'busy' ? ['Der PC koppelt gerade schon', 'Schließe am PC die Seite mit der PIN und versuch es nochmal.']
        : ['silent', 'broken', 'pc-408'].includes(e.reason) && performance.now() - begun > 290000 ? ['Es kam keine PIN an', 'Der PC hat fünf Minuten gewartet und dann aufgehört.']
          : ['silent', 'refused', 'socket'].includes(e.reason) ? (({ title, help }) => [title, help])(explain(e.reason, e.message, pc))
            : ['Das Koppeln hat nicht geklappt', `Der PC hat abgelehnt oder nicht geantwortet (${e.message}).`];
    if (await question(title, help, [['Nochmal', true], ['Zurück', false]])) pairing(pc);
    else Pcs.active ? home() : welcome();
  }
}

// ---- settings ----

const ORDERS = [['last', 'Zuletzt gespielte zuerst'], ['name', 'Von A bis Z'], ['pc', 'Wie in Sunshine']];
const MARKS = [['first', 'Favorit', 'Steht vor allen anderen'], ['', 'Normal', '', true], ['hidden', 'Ausgeblendet', 'Fehlt auf der Startseite, bis du es hier wieder änderst']];

function settings(section = 'picture') {
  const s = Settings.all, set = name => value => Settings.set(name, value);
  const choose = (name, note) => pick(CHOICES[name][0], note, CHOICES[name][1], s[name], value => (Settings.set(name, value), draw()));
  const sections = {
    picture: ['Bild', () => [
      choose('size'),
      choose('fps', 'Das Bild des PCs sollte genauso oft wechseln'),
      choose('mbits', rateNote(s)),
      choose('hdr', 'Der Bildschirm am PC muss dafür auf HDR stehen'),
      s.hdr ? null : pick('10 Bit', 'Feinere Abstufungen, zum Beispiel im Nachthimmel', YES_NO, s.tenBit, set('tenBit')),
      choose('codec'),
      choose('full', 'Etwas feinere Abstufungen, wenn der Fernseher es kann. Werden dunkle Stellen schwarz oder das Bild blass: wieder ausschalten'),
    ]],
    sound: ['Ton', () => [
      pick('Ton', undefined, Speakers.values(), s.tone, name => Speakers.choose(name)),
      s.tone === 'stereo' ? null : button('Nochmal prüfen', () => Speakers.check(s.tone)),
      make('div', { class: 'hint' }, 'Viele Samsung-Fernseher machen aus dem Mehrkanalton einer App nur Stereo, ohne es zu sagen. Darum prüft die App 5.1 und 7.1 erst mit dir zusammen: Ein Lautsprecher nach dem anderen rauscht, und du sagst, ob es stimmt.'),
      make('div', { class: 'hint' }, 'Ein Spiel, das schon läuft, übernimmt eine andere Einstellung vielleicht erst nach einem Neustart.'),
    ]],
    control: ['Steuerung', () => [
      pick('Vibration', '', YES_NO, s.rumble, set('rumble')),
      pick('Controller am PC', 'Davon hängt ab, welche Tasten ein Spiel anzeigt', [[0, 'Automatisch'], [1, 'Xbox-Controller'], [2, 'PlayStation-Controller']], s.family, set('family')),
      make('h3', null, 'Am Fernseher'), ...padRows(),
      make('h3', null, 'Während des Spiels'),
      make('div', { class: 'hint' }, 'SELECT und START zusammen eine Sekunde halten oder „Zurück“ auf der Fernbedienung öffnet das Menü. SELECT + START + L1 + R1 verlässt den Stream. SELECT + L1 + R1 + X (PlayStation: Quadrat) zeigt die Zahlen.'),
    ]],
    games: ['Spiele', () => {
      const pc = Pcs.active, apps = (pc && pc.apps || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })), marks = pc && pc.marks || {};
      return [
        pick('Reihenfolge', 'Ganz vorn steht immer das Spiel, das gerade läuft. Dann kommen die Favoriten', ORDERS, s.sort, set('sort')),
        make('h3', null, apps.length ? 'Auf ' + (pc.name || 'deinem PC') : 'Hier stehen die Spiele, sobald der PC sie einmal genannt hat.'),
        ...apps.map(app => pick(app.name, '', MARKS, marks[app.name] || '', how => (Pcs.mark(pc, app, how), settings.draw()))),  // two games of the same name share it
      ];
    }],
    pc: ['PC', () => [
      ...Pcs.all.map(pc => {
        const line = make('button', { class: 'choice line', press: () => pcMenu(pc) }, make('span', { class: 'words' }, pc.name || pc.ip, make('small', null, pc.ip + (pc === Pcs.active ? ' · wird gerade benutzt' : ''))));
        return line;
      }),
      button('PC hinzufügen', welcome),
    ]],
    more: ['Erweitert', () => [
      pick('Bilder in gleichem Abstand ausgeben', 'Gleicht das Zittern des WLANs aus. Aus: jedes Bild so früh wie möglich', YES_NO, s.even, set('even')),
      pick('Reserve beim Ton', 'Mehr hilft gegen Knacken, weniger lässt den Ton früher kommen', [[15, '15 ms'], [25, '25 ms'], [40, '40 ms'], [60, '60 ms'], [100, '100 ms']], s.reserve, set('reserve')),
      pick('PC darf die Auflösung anpassen', 'Nur, wenn Sunshine dafür eingestellt ist', YES_NO, s.adapt, set('adapt')),
      pick(CHOICES.light[0], CHOICES.light[2], CHOICES.light[1], s.light, set('light')),
      button('Alles auf Anfang', async () => {
        if (await question('Alle Einstellungen zurücksetzen?', 'Auch angepasste Controller sind dann wieder wie am Anfang. Gekoppelte PCs, Favoriten und ausgeblendete Spiele bleiben.', [['Abbrechen', false], ['Zurücksetzen', true, 'danger']])) Settings.reset(), draw(), toast('Die Einstellungen stehen wieder auf Anfang.');
      }),
    ]],
    last: ['Letztes Spiel', () => lastGame()],
    test: ['Diagnose', () => selfTest()],
    about: ['Über', () => [make('div', { class: 'hint' }, `Slipstream ${VERSION}. Freie Software unter der GNU GPL Version 3, ohne jede Garantie.`),
      make('div', { class: 'hint' }, 'Enthält ENet (MIT), Mbed TLS (Apache 2.0) und Opus (BSD). Das Protokoll stammt von Moonlight und Sunshine. Beide sind eigenständige Projekte: Die App gehört weder zu ihnen noch zu Samsung oder NVIDIA.'),
      make('div', { class: 'hint' }, 'Die Schriften Saira und Titillium Web stehen unter der SIL Open Font License.'),
      make('div', { class: 'hint' }, 'Die Lizenztexte liegen der App bei (Datei LICENSES.txt).')]],
  };
  const list = make('div', { class: 'rows slant' }), box = make('div', { class: 'list scroll' }, list), side = make('div', { class: 'side' }, make('h1', null, 'Einstellungen'));
  const entries = {};
  let now = section;
  const draw = () => {
    const at = [...list.children].indexOf(UI.top && UI.top.focus);
    list.replaceChildren(...sections[now][1]().filter(Boolean));
    slant(list);
    if (at >= 0) UI.select(list.children[at] && list.children[at].classList.contains('choice') ? list.children[at] : list.querySelector('.choice'));
  };
  settings.draw = draw;
  for (const [name, [title]] of Object.entries(sections)) {
    side.append(entries[name] = make('button', { class: 'choice', press: () => list.querySelector('.choice') && UI.select(list.querySelector('.choice')), look: () => {
      if (now === name && list.children.length) return;
      entries[now].classList.remove('here');
      now = name;
      entries[now].classList.add('here');
      box.at = 0;
      list.style.transform = '';
      draw();
    } }, title));
  }
  entries[now].classList.add('here');
  const back = () => (list.contains(UI.top.focus) ? UI.select(entries[now]) : home());
  UI.show(make('div', { class: 'screen' }, make('div', { class: 'page' }, side, box), make('div', { class: 'bar' }, brand(), clock())), { back, first: entries[now],
    // To the right always leads into the section and to the left back to the list of sections, however far up or down they are.
    // Up and down stay on their side
    key: name => {
      const at = UI.top.focus, inside = list.contains(at);
      if (name === 'up' || name === 'down') return UI.move(0, name === 'down' ? 1 : -1, one => list.contains(one) === inside), true;
      if (inside ? name !== 'left' : name !== 'right') return false;
      UI.select(inside ? (at.closest('.pair') && at.previousElementSibling) || entries[now] : list.querySelector('.choice') || at);
      return true;
    } });
}

// What the bitrate means for this picture. The wishes are those for AV1, which needs the least
function rateNote({ size, fps, mbits }) {
  const wish = { 480: 10, 720: 20, 1080: 40, 1440: 70, 1800: 100, 2160: 130 }[size] * { 30: 0.6, 60: 1, 90: 1.3, 120: 1.6 }[fps];
  return mbits < wish * 0.45 ? 'Wenig für dieses Bild: Bewegungen werden weicher' : mbits < wish * 0.95 ? 'Gut für die meisten Spiele'
    : mbits <= wish * 1.6 ? 'Sehr gutes Bild. Braucht ein starkes WLAN' : 'Mehr, als man sieht. Kostet nur WLAN-Reserve';
}

async function pcMenu(pc) {
  const answer = await question(pc.name || pc.ip, pc.ip, [
    ...(pc === Pcs.active ? [] : [['Diesen PC benutzen', 'use']]), ...(pc.mac ? [['Wecken', 'wake']] : []), ['Neu koppeln', 'pair'], ['Vergessen', 'forget', 'danger'], ['Zurück'],
  ]);
  if (answer === 'use') {
    Pcs.put(pc);
    Object.assign(App.state, { asked: false, here: false, game: 0, trouble: '' });
    App.gamesAt = 0;
    home();
  } else if (answer === 'wake') {
    App.searched = null;
    if (pc.offKind === '/s') pc.offKind = 'off', Pcs.save();  // if it is on later, that is because of this
    App.wake(pc).then(() => toast('Das Wecksignal ist unterwegs.'), e => toast('Das Wecksignal ließ sich nicht senden (' + e.reason + ').', 'bad'));
  } else if (answer === 'pair') {
    pairing(pc);
  } else if (answer === 'forget' && await question(`${pc.name || pc.ip} vergessen?`, 'Der Fernseher muss danach neu gekoppelt werden, und Favoriten, ausgeblendete Spiele und Spielzeiten sind weg. Am PC bleibt er eingetragen, bis du ihn dort in Sunshine entfernst.', [['Abbrechen', false], ['Vergessen', true, 'danger']])) {
    Pcs.remove(pc);
    Object.assign(App.state, { asked: false, here: false, game: 0, trouble: '' });
    App.gamesAt = 0;
    Pcs.active ? settings.draw() : welcome();
  }
}

// ---- what the app tells about itself ----

const table = rows => make('table', { class: 'facts' }, make('tbody', null, rows.filter(Boolean).map(([name, value, kind]) => make('tr', null, make('td', null, name), make('td', { class: kind || '' }, String(value).replace(/-mal/g, '-\u2060mal'))))));  // "3-mal" stays in one line

function lastGame() {
  const g = Store.read('last', null);
  if (!g) return [make('div', { class: 'hint' }, 'Hier stehen nach dem ersten Spiel seine Zahlen.')];
  const p = g.picture, s = g.sound, frames = p.frames || 1, words = verdict(g);
  // Both screens change their picture 60 times per second, but not exactly: the difference shows as a small jerk now and then
  const pcRate = p.beats > 1000 ? p.beats * 90000 / p.beatTicks : 0, tvRate = g.tvRate || App.rate || 0, times = pcRate / tvRate;
  const apart = tvRate ? Math.abs(pcRate - tvRate * (times < 0.8 ? 1 / Math.round(1 / times) : Math.round(times))) : 0;
  const n = value => value.toLocaleString('de-DE'), slow = slowly(g);
  return [table([
    ['Spiel', `${g.app}, ${day(g.when)}, ${lasted(g)}`],
    ['Ergebnis', words[0], words[1]],
    ['Format', formatName(g) + ', ' + g.tone],
    ['Datenmenge', `${comma(g.mbits, 0)} von ${comma(g.bitrate / 1000, 0)} Mbit/s, kam mit ${comma(g.speed, 0)} Mbit/s an`],
    ['Bilder', `${n(frames)} angekommen${g.seconds > 60 ? ` (${comma(frames / g.seconds, 0)} pro Sekunde${slow ? ', ' + slow : ''})` : ''}, ${n(g.shown)} gezeigt, ${n(p.lost)} verloren, ${n((p.skipped || 0) + ((g.game || [])[3] || 0))} vom PC und ${n(g.dropped)} vom Fernseher ausgelassen${g.early ? ` (${n(g.early)} beim Start)` : ''}, ${n(p.asked)}-mal ein Vollbild nachbestellt`],
    ['Pakete', `${n(p.packets + gone(p))}, davon ${n(gone(p))} verloren und ${n(p.repaired)} repariert`],
    ['Arbeit des PCs je Bild', `${comma(g.hostMs)} ms, höchstens ${comma(g.hostMaxMs)} ms`],
    pcRate && ['Bildwechsel', `PC ${comma(pcRate, 2)}-mal pro Sekunde` + (tvRate ? `, Fernseher ${comma(tvRate, 2)}-mal` : '') + (apart > 0.02 ? `. Darum kann es ${apart > 1 ? 'dauernd' : `etwa alle ${Math.round(1 / apart)} s kurz`} ruckeln` : ''), apart > 0.02 ? 'warn' : ''],
    ['Ankunft eines Bildes', `${comma(g.arriveMs)} ms, danach ${comma(g.holdMs)} ms gehalten`],
    ['Übergabe an den Fernseher', `${comma(g.appendMs, 2)} ms, höchstens ${comma(g.appendMaxMs, 1)} ms`],
    ['Ton', `Reserve ${g.lead} ms, ${n(s.packets)} Pakete, ${n(s.repaired)} repariert, ${n(s.replaced)} ersetzt, ${n(s.dry)}-mal leer`],
    ['Arbeit des Fernsehers', `${comma(p.workUs / 10000 / (g.seconds || 1))} % eines Rechenkerns für das Bild, ${comma((s.workUs + s.appendUs) / 10000 / (g.seconds || 1))} % für den Ton`],
    g.breaks ? ['Unterbrechungen', g.breaks, 'warn'] : null,
    ['Player', g.format],
  ])];
}

// Whether the game itself drew too few pictures for the stream, for a minute or more in all
const slowly = ({ game: [all, few, pictures] = [0, 0, 0] }) => (few < 60 || few < 0.1 * all ? '' : `in ${Math.round(100 * few / all)} % der Zeit nur ${comma(pictures / few, 0)}`);

// How a game went, in one sentence, whether that is good, and the data rate that would help
function verdict(g) {
  const p = g.picture, all = (p.frames || 1) + p.lost, left = g.dropped - (g.early || 0), time = 1000 / g.fps, less = Math.max(40, Math.round(g.bitrate * 0.8 / 10000) * 10);
  // Once in ten seconds or more often is worth words, now and then is normal
  const often = (n, seconds) => { const every = Math.round(seconds / n); return n >= 10 && every < 10 && (every > 1 ? `etwa alle ${every} s` : 'jede Sekunde'); };
  // After a film the TV can stay at 50 pictures per second, and none of ours fits that
  const { tvRate = App.rate } = g;
  if (tvRate > 45 && tvRate < 53) return ['Der Fernseher lief nur mit 50 Bildern pro Sekunde, darum ruckelte es dauernd. Schalte kurz auf ein eingeschaltetes HDMI-Gerät um und wieder zurück.', 'warn'];
  // Its screen changes 120 times per second, but it seems to show an app only 60 different pictures
  if (g.fps > 60 && left / all > 0.2) return ['Dein Fernseher zeigt hier wohl nur 60 Bilder pro Sekunde. Mit 60 hat der PC weniger Arbeit.', 'warn'];
  if (p.lost >= 10 && p.lost / all >= 0.005) return ['Das WLAN hat viele Bilder verloren.', 'warn', less];
  if (p.refused >= 10 && p.refused / all >= 0.005) return ['Der Fernseher kam mit dem Bild nicht mit.', 'warn', less];
  if (g.hostMs > 0.75 * time) return [`Der PC war ${g.hostMs > time ? 'zu langsam' : 'fast am Limit'}: ${comma(g.hostMs)} von ${comma(time)} ms für jedes Bild. Weniger Last im Spiel hilft, zum Beispiel DLSS „Performance“.`, 'warn'];
  const behind = g.behind > left / 2;  // the TV skipped them because they came so late that the next one was already there
  if (left >= 10 && left / all >= 0.01) {
    // Less data only helps where the Wi-Fi hardly carries it. A fast one that pauses makes them late whatever their size
    if (behind) return ['Viele Bilder kamen zu spät an, dann ruckelt es. Meist liegt das am WLAN.', 'warn', g.speed < 1.7 * g.bitrate / 1000 && less];
    const sound = (g.sound.workUs + g.sound.appendUs) / 1e6 / (g.seconds || 1);  // the share of one core
    return ['Der Fernseher hat viele Bilder ausgelassen, die ankamen.' + (sound > 0.3 && g.tone !== 'Stereo' ? ' Der Ton kostet ihn viel Zeit. Mit Stereo wird das besser.' : ''), 'warn'];
  }
  if (slowly(g)) return [`Das Spiel kam am PC nicht immer auf ${g.fps} Bilder pro Sekunde, ${slowly(g).replace('nur', 'nur auf')}. Dann ruckelt es. ${g.fps > 60 ? `Läuft der Bildschirm am PC mit mindestens ${g.fps} Hz? Wenn nicht, stelle ihn um. Sonst helfen weniger Details.` : 'Weniger Details helfen, oder DLSS „Performance“.'}`, 'warn'];
  // A game without V-Sync has a clock of its own beside the screen of the PC. Where they cross, a picture is missing there
  const [played, , , missing = 0, late = 0] = g.game || [0], times = [often(late, played), often(p.lost, g.seconds), often(left, g.seconds)];
  if (g.sound.dry >= 10 && g.sound.dry * 20 > g.seconds) return ['Der Ton ist oft kurz ausgefallen. Mehr „Reserve beim Ton“ hilft: 60 oder 100 ms (Einstellungen, Erweitert).', 'warn'];
  // After a lost picture everything stands three times as long as when one came late or the TV left one out
  if (times[0] && !(times[1] && 3 * p.lost > late)) return [`Am PC kam ${times[0]} ein Bild zu spät, das ruckelt kurz. V-Sync im Spiel kann helfen, oder weniger Details.`, 'warn'];
  if (times[1]) return [`Im WLAN gingen ${p.lost.toLocaleString('de-DE')} Bilder verloren, dann ruckelt es.`, 'warn'];
  if (times[2]) return [behind ? `Es kam ${times[2]} ein Bild zu spät an, das ruckelt kurz. Meist liegt das am WLAN.` : `Der Fernseher hat ${times[2]} ein Bild ausgelassen. In ruhigen Schwenks kann das kurz ruckeln.`, 'warn'];
  // Now and then is normal and needs no advice. But whoever read of a jerk in the menu shall not hear afterwards that nothing was missing.
  // One or two that the TV left out can come from the menu itself
  const skipped = left + (p.refused || 0), most = Math.max(p.lost, missing, skipped);
  const why = most === p.lost ? 'ging im WLAN ein Bild verloren' : most === missing ? 'fehlte ein Bild schon am PC' : behind ? 'kam ein Bild zu spät an' : 'ließ der Fernseher ein Bild aus';
  return [p.lost || most > 2 ? `Fast alles lief glatt. Ab und zu ${why}.` : 'Kein Bild ging verloren.', 'good'];
}

// What the app noted, for a photo of the screen, with the seconds since its start. "v" stands for the run before this one. Up
// and down turn the pages
function logScreen() {
  const rows = (Log.before && Log.before.lines || []).slice(-60).map(([at, text]) => ['v ' + comma(at / 1000), text]).concat(Log.lines.map(([at, text]) => [comma(at / 1000), text]));
  const box = make('div', { class: 'log' }, ...rows.map(([at, text]) => make('div', null, make('b', null, at), text)));
  UI.show(make('div', { class: 'screen' }, box), { back: () => settings('test'), key: name => {
    if (name !== 'up' && name !== 'down') return false;
    box.scrollTop += (name === 'up' ? -0.9 : 0.9) * box.clientHeight;
    return true;
  } });
  box.scrollTop = box.scrollHeight;
}

function selfTest() {
  const holder = make('div', { class: 'told' }), rows = [];
  let running = null;  // its own words ask for a button of the controller, and that one presses „Fernseher prüfen“ again
  holder.append(make('div', { class: 'hint' }, 'Die Prüfung zeigt in ein paar Sekunden, was der Fernseher der App erlaubt. Im Protokoll steht, was die App zuletzt getan hat: Ein Foto davon hilft bei der Fehlersuche.'));
  const tell = (name, value, kind) => (rows.push([name, value, kind]), holder.replaceChildren(table(rows)), Log.say(`${name}: ${value}`));  // takes the place of the words, so that all of it is on one photo
  const run = async () => {
    rows.length = 0;
    tell('Fernseher', App.about);
    const shared = typeof SharedArrayBuffer !== 'undefined';
    tell('Technik', `${shared ? 'gemeinsamer Speicher' : 'KEIN gemeinsamer Speicher'}, ${App.simd ? 'Vektorrechnung' : 'ohne Vektorrechnung'}, ${navigator.hardwareConcurrency} Kerne`, shared ? 'good' : 'bad');
    const kind = tv('Netzart', () => ({ 0: 'keins', 1: 'WLAN', 2: 'Mobilfunk', 3: 'Kabel' }[webapis.network.getActiveConnectionType()]));
    usualWay = undefined;  // it shall try both ways to the sockets
    const net = await App.loading.then(() => new Promise(done => {
      const helper = new Helper('host', App.modules.host, () => {}, (reason, text) => done({ text }));
      helper.ready = report => (helper.stop(true), done({ report }));
    }));
    tell('Netzwerk', [kind, net.report ? 'Zugang: ' + net.report.join(', ') : net.text].filter(Boolean).join(' · '), net.report ? 'good' : 'bad');
    const parts = playerParts();
    parts.forEach(({ name, can }) => Log.say(`${name}: ${can.join(' ')}`));
    tell('Videoplayer', parts.map(({ name, levels }) => `${name} ${levels.join('/')}`).join(', ') || 'nicht vorhanden', parts.length ? 'good' : 'bad');
    Log.keep();  // the trials below ask a lot of the TV
    if (parts.length) {
      const formats = [[2, true, 'AV1 10 Bit'], [1, true, 'HEVC 10 Bit'], [2, false, 'AV1'], [1, false, 'HEVC'], [0, false, 'H.264']];
      for (const fps of [60, 120]) {
        const taken = [];
        for (const [codec, tenBit, name] of formats) if (await accepts({ codec, tenBit, width: 3840, height: 2160, fps })) taken.push(name);
        tell(`Nimmt bei 4K und ${fps}`, taken.join(', ') || 'nichts', taken.length ? 'good' : 'warn');
      }
      const sounds = [];
      for (const channels of [2, 6, 8]) if (await accepts(null, channels)) sounds.push({ 2: 'Stereo', 6: '5.1', 8: '7.1' }[channels]);
      tell('Nimmt als Ton', sounds.join(', ') || 'nichts', sounds.length ? 'good' : 'bad');
    }
    // Taking it is one thing, passing it on another. Only the test with the loudspeakers shows that
    const { proven, failed } = Speakers.heard, names = list => list.map(name => TONES[name].name).join(', ');
    const browser = tv('Tonausgabe des Browsers', () => {
      const context = new AudioContext(), most = context.destination.maxChannelCount;
      context.close();
      return most;
    }, '?');
    tell('Gibt den Ton weiter', [tv('Tonausgabe', () => tizen.tvaudiocontrol.getOutputMode()), `Browser bis ${browser} Kanäle`,
      proven.length && 'kommt an: ' + names(proven), failed.length && 'kommt nicht an: ' + names(failed)].filter(Boolean).join(' · '));
    tell('Bildwechsel', `${comma(await pictureRate(), 3)}-mal pro Sekunde`);
    // Only what was moved once is surely there. It vibrates for a moment, and the TV says whether that works
    const pads = [];
    for (const { pad, family } of new Pads().read()) {
      const motors = pad.vibrationActuator, late = pause(1500).then(() => 'keine Antwort');
      const how = motors ? await Promise.race([late, motors.playEffect('dual-rumble', { duration: 300, strongMagnitude: 0.6, weakMagnitude: 0.6 })]).catch(e => 'Error ' + (e ? e.message : '')) : 'ohne';
      pads.push(`${pad.id} (${FAMILIES[family]}, ${pad.mapping || 'ohne Zuordnung'}, ${pad.buttons.length} Tasten, Vibration: ${how})`);
    }
    const listed = Array.from(navigator.getGamepads()).filter(Boolean).map(pad => pad.id).join(', ');
    tell('Controller', pads.join(', ') || `keiner${listed && ', der sich bewegt hat (der Fernseher nennt: ' + listed + ')'}. Drücke eine Taste an ihm und prüfe nochmal`, pads.length ? 'good' : '');
    const kept = await Shelf.act('copies', 'readonly', all => all.getAllKeys()).then(names => names.length > 0, () => false);
    tell('Speicher', kept ? 'Einstellungen bleiben erhalten' : 'Einstellungen können verloren gehen', kept ? 'good' : 'warn');
    tell('Fertig', 'Jetzt fotografieren');
    Log.keep();
  };
  return [
    make('div', { class: 'row pair' }, button('Fernseher prüfen', () => (running = running || run().catch(e => tell('Fehler', e.message, 'bad')).then(() => (running = null)))), button('Protokoll zeigen', logScreen)), holder,
  ];
}

// How often the TV changes its picture, exactly: over five seconds, and steps that a busy page left out count as well
function pictureRate() {
  return new Promise(done => {
    const steps = [];
    let last = 0, sum = 0;
    const step = t => {
      if (last) steps.push(t - last), sum += t - last;
      last = t;
      if (document.hidden) return done(0);
      if (sum < 5000) return requestAnimationFrame(step);
      const usual = steps.slice().sort((a, b) => a - b)[steps.length >> 1];
      done(1000 * steps.reduce((n, one) => n + Math.round(one / usual), 0) / sum);
    };
    requestAnimationFrame(step);
  });
}

// Would the player take this format, or this sound? If not, the log tells why
async function accepts(format, channels = 2) {
  const player = new Player(document.body, new Int32Array(new SharedArrayBuffer(8)), () => {});
  player.quiet = true;
  player.video.className = 'behind';
  try {
    await player.prepare([format || { codec: 0, tenBit: false, width: 1920, height: 1080, fps: 60 }], channels);
    return player.channels === channels;
  } catch (e) {
    player.note(e.message);
    return false;
  } finally {
    player.close();
  }
}

App.start();
