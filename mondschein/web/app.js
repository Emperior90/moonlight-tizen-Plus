// The app itself: what it knows of the TV and the PC, and its screens outside a stream.
'use strict';

const VERSION = '1.0.0';

const App = {
  modules: {},
  host: null,  // the PC worker
  state: { asked: false, here: false, game: 0, trouble: '' },  // of the PC that is chosen. `trouble`: why it isn't usable
  gamesAt: 0,  // when its list of games was asked for

  async start() {
    Keys.listen();
    this.registerKeys();
    MenuPads.start();
    this.loading = this.load();
    this.loading.catch(e => fatal(e));
    this.introduce();
    document.addEventListener('visibilitychange', () => {
      if (!Play.now) Log.say(document.hidden ? 'Die App ist verdeckt' : 'Die App ist wieder da');
      if (document.hidden) return this.hiddenAt = Date.now(), Log.keep();
      this.screenSaver(this.saver);  // the TV can forget it meanwhile
      if (!Play.now && this.watching) this.watching();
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
    this.rate = await pictureRate();
    Log.say(`Der Fernseher wechselt das Bild ${comma(this.rate, 3)}-mal pro Sekunde`);
    if (!Play.now) Speakers.watchFirmware();
    if (this.rate > 45 && this.rate < 53) toast('Der Fernseher läuft gerade mit nur 50 Bildern pro Sekunde. Schalte kurz auf ein eingeschaltetes HDMI-Gerät um und wieder zurück.');
  },

  // The first line of the log: which TV is this
  introduce() {
    this.firmware = tv('Firmware', () => webapis.productinfo.getFirmware(), '');
    this.about = [tv('Modell', () => webapis.productinfo.getModel()), 'Tizen ' + tv('Version', () => tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version'), '?'),
      this.firmware, (/Chrome\/(\d+)/.exec(navigator.userAgent) || ['?'])[0]].filter(Boolean).join(' · ');
    Log.say(`Mondschein ${VERSION} · ${this.about}`);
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
    const news = { name: info.name || pc.name, https: info.https || pc.https };
    if (/[1-9a-f]/i.test(info.mac.replace(/[^\da-f]/gi, ''))) news.mac = info.mac;
    if (Object.keys(news).some(key => pc[key] !== news[key])) Object.assign(pc, news), Pcs.save();
    if (pc === Pcs.active) Object.assign(this.state, { asked: true, here: true, game: info.game, trouble: info.paired ? '' : info.trouble || 'unknown-here' });
  },

  // Its games, and the pictures that are missing, one after the other
  async learnGames(pc) {
    const apps = await this.host.ask('apps', { pc });
    if (JSON.stringify(apps) !== JSON.stringify(pc.apps)) pc.apps = apps, Pcs.save();
    if (this.changed) this.changed();
    for (const app of apps) {
      if (Play.now || !Pcs.all.includes(pc)) return;
      if (await Pictures.url(pc.id, app.id) !== undefined) continue;
      const data = await this.host.ask('picture', { pc, app: app.id }).catch(e => (e.reason === 'http' || e.reason.startsWith('pc-') ? null : undefined));
      if (data === undefined) return;
      const url = await Pictures.keep(pc.id, app.id, data);
      if (url && this.pictureCame) this.pictureCame(app, url);
    }
  },

  wake(pc) {
    const targets = ['255.255.255.255'], own = this.ownAddress();
    const [mask, ip] = [tv('Netzmaske', () => webapis.network.getSubnetMask(), ''), own].map(text => String(text).split('.').map(Number));
    if (ip.length === 4 && mask.length === 4) targets.push(ip.map((part, i) => (part & mask[i]) | (~mask[i] & 255)).join('.'));
    targets.push(pc.ip);
    return this.host.ask('wake', { mac: pc.mac, targets });
  },

  // The router may have given a PC another address
  findAgain(pc) {
    const own = this.ownAddress();
    if (!own) return Promise.resolve(false);
    let found = false;
    return searchNetwork(own, one => {
      if (one.id !== pc.id) return;
      found = true;
      Object.assign(pc, { ip: one.ip, http: one.http, https: one.https });
      Pcs.save();
    }, () => found).then(() => found);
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
  UI.show(make('div', { class: 'screen' }, make('div', { class: 'center' }, make('h1', null, 'Die App kann nicht starten'),
    make('p', null, 'Installiere sie bitte noch einmal. Der Fernseher meldet: ' + e.message), make('div', { class: 'answers' }, button('App beenden', App.leave)))), { back: App.leave });
}

// ---- words ----

function span(seconds) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'unter einer Minute';
  return minutes < 60 ? `${minutes} Minute${minutes === 1 ? '' : 'n'}` : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} Stunden`;
}
function day(when) {
  const midnight = new Date().setHours(0, 0, 0, 0), days = Math.ceil((midnight - when) / 86400000);
  if (days <= 0) return 'heute';
  if (days === 1) return 'gestern';
  return days < 14 ? `vor ${days} Tagen` : new Date(when).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
}

const brand = () => make('div', { class: 'brand' }, make('div', { class: 'moon' }), 'Mondschein');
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

// ---- start screen ----

function home() {
  const pc = Pcs.active;
  if (!pc) return welcome();
  const { state } = App;
  const title = make('h1'), line = make('div', { class: 'state' }), actions = make('div', { class: 'actions' });
  const sky = make('canvas', { class: 'sky', width: 48, height: 19 }), shelf = make('div'), dot = make('i', { class: 'dot' });
  const machine = button(pc.name || 'PC', () => settings('pc'), { kind: 'small' });
  machine.prepend(dot);
  const tiles = new Map();
  let chosen = null, timer = 0, painted;

  const order = () => {
    const when = app => (pc.played && pc.played[app.name] || { when: 0 }).when;
    return (pc.apps || []).slice().sort((a, b) => (b.id === state.game) - (a.id === state.game) || when(b) - when(a) || a.name.localeCompare(b.name, 'de'));
  };
  const say = () => {
    dot.className = 'dot ' + (!state.asked ? '' : state.trouble ? 'bad' : state.here ? 'good' : 'warn');
    line.textContent = '';
    if (!chosen) {
      title.textContent = pc.name || 'Dein PC';
      line.textContent = state.trouble ? 'Dieser Fernseher ist noch nicht gekoppelt.' : state.asked && !state.here ? 'Der PC ist aus oder nicht im Netz.' : 'Ich hole die Spiele vom PC …';
      return;
    }
    const played = pc.played && pc.played[chosen.name], runs = chosen.id === state.game;
    title.textContent = chosen.name;
    line.textContent = !state.asked ? (played ? past(played) : '')
      : state.trouble === 'refused' ? 'Der PC ist an, aber Sunshine läuft dort nicht.'
        : pc.offUntil > Date.now() ? (pc.offKind === '/r' ? 'Der PC startet gerade neu.' : 'Der PC geht gerade aus. Danach weckt OK ihn wieder.')
        : !state.here ? (!App.online() ? 'Der Fernseher hat gerade keine Netzwerkverbindung.' : pc.mac ? 'Der PC schläft. OK weckt ihn und startet das Spiel.' : 'Der PC antwortet nicht. Ist er an?')
          : state.trouble === 'other-pc' ? `Unter der Adresse von ${pc.name || 'deinem PC'} antwortet ein anderer PC.`
            : state.trouble ? 'Der PC kennt diesen Fernseher nicht mehr.'
              : runs ? 'Läuft gerade am PC. OK bringt dich zurück ins Spiel.' : played ? past(played) : 'OK startet das Spiel';
  };
  const past = ({ when, seconds }) => `Zuletzt ${day(when)}, insgesamt ${span(seconds)} gespielt`;
  const buttons = () => {
    const running = (pc.apps || []).find(app => app.id === state.game);
    const wanted = state.trouble === 'other-pc' ? 'search' : state.trouble && state.here ? 'pair' : state.game ? 'quit ' + (running ? running.name : '') : '';
    if (actions.dataset.shows === wanted) return;
    actions.dataset.shows = wanted;
    const had = UI.top && actions.contains(UI.top.focus);
    actions.replaceChildren(...(wanted === 'pair' ? [button('Neu koppeln', () => pairing(pc), { kind: 'main' })]
      : wanted === 'search' ? [button('PC suchen', welcome, { kind: 'main' })]
      : wanted ? [button((running ? running.name : 'Laufendes Programm') + ' beenden', () => quitGame(pc, running), { image: 'stop' })] : []));
    if (had) UI.select(null);
  };
  const paint = url => {
    if (url === painted) return;
    painted = url;
    clearTimeout(timer);
    sky.classList.remove('seen');
    if (!url) return;
    timer = setTimeout(() => {
      const image = new Image();
      image.onload = () => {
        if (!sky.isConnected || url !== painted) return;
        const brush = sky.getContext('2d'), h = 48 / image.width * image.height;
        brush.drawImage(image, 0, (19 - h) * 0.3, 48, h);
        sky.classList.add('seen');
      };
      image.src = url;
    }, 180);
  };
  const tile = app => {
    let one = tiles.get(app.id);
    if (!one) {
      tiles.set(app.id, one = make('button', { class: 'choice tile', press: () => begin(app) }, make('div', { class: 'name' }, app.name)));
      Pictures.url(pc.id, app.id).then(url => url && App.pictureCame(app, url));
    }
    one.look = () => {
      chosen = app;
      say();
      paint(Pictures.urls.get(pc.id + '/' + app.id));
    };
    const sign = one.querySelector('.runs');
    if (app.id === state.game && !sign) one.append(make('div', { class: 'runs' }, 'Läuft'));
    else if (app.id !== state.game && sign) sign.remove();
    return one;
  };
  const begin = async (app, power) => {
    if (Play.now) return;
    if (!App.host) toast('Einen Moment noch …'), await App.loading;
    if (Play.now) return;  // OK was pressed twice meanwhile
    const { trouble, total, message } = await Play.start(pc, app, power).catch(e => ({ trouble: troubleOf.other(e.message) }));
    App.state.asked = false;
    home();
    await visible();
    if (trouble) {
      const answer = await question(trouble.title, trouble.help.filter(Boolean), trouble.pair ? [['Neu koppeln', 'pair'], ['Zurück']]
        : trouble.anyway ? [['Warten'], ['Trotzdem starten', 'anyway']] : trouble.final ? [['Zurück']] : [['Nochmal versuchen', 'again'], ['Zurück']]);
      if (answer === 'pair') pairing(pc);
      if (answer === 'anyway') delete pc.offUntil, delete pc.offKind, Pcs.save();  // somebody stopped it at the PC
      if (answer === 'again' || answer === 'anyway') begin(app, power);
    } else {
      const [text, , less] = total && total.seconds > 60 ? verdict(total) : [];
      const words = [message, text && `${span(total.seconds)} gespielt. ${text}`].filter(Boolean).join(' ');
      // Something was wrong, and less data helps: that is one press from here. Who doesn't want it isn't asked again
      if (less && less < Settings.all.mbits && Store.read('enough', 0) !== Settings.all.mbits) {
        const answer = await question(text, [message, `Mit weniger Datenmenge passiert das seltener. Jetzt sind ${Settings.all.mbits} Mbit/s eingestellt.`].filter(Boolean), [[`Auf ${less} Mbit/s senken`, 'less'], ['So lassen', 'keep']]);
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
    const list = order(), open = UI.top.root === screen, now = open && UI.top.focus;
    for (const [id, one] of tiles) if (!list.some(app => app.id === id)) one.remove(), tiles.delete(id);
    const all = list.map(tile);
    if (all.some((one, i) => shelf.children[i] !== one)) shelf.append(...all);
    buttons();
    const gone = chosen && !list.includes(chosen);
    if (gone) chosen = list.find(app => app.id === chosen.id) || null;
    if (!chosen && list.length && !open) UI.layers[0].focus = shelf.firstElementChild;  // behind a question
    else if (!chosen && list.length) UI.select(shelf.firstElementChild);
    else if (now) UI.select(now.isConnected ? now : chosen && tiles.get(chosen.id));
    say();
  };
  App.pictureCame = (app, url) => {
    const one = tiles.get(app.id);
    if (!one || one.querySelector('.picture')) return;
    one.append(make('img', { class: 'picture', src: url }));
    const sign = one.querySelector('.runs');
    if (sign) one.append(sign);
    if (chosen === app) paint(url);
  };

  const power = button('', () => powerQuestion(pc, begin), { image: 'power', kind: 'small round' });
  const screen = make('div', { class: 'screen' }, sky, make('div', { class: 'dusk' }),
    make('div', { class: 'bar' }, brand(), machine, power, button('', () => settings(), { image: 'gear', kind: 'small round' }), clock()),
    make('div', { class: 'about' }, title, line, actions), make('div', { class: 'shelf scroll', 'data-rows': 26 }, shelf));
  UI.show(screen, { back: askToLeave, closed: () => clearInterval(watch) });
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
      // One lost answer doesn't mean that a PC is off
      if (!App.host.busy && (!state.here || misses++)) Object.assign(state, { asked: true, here: false, game: 0, trouble: e.reason === 'refused' ? 'refused' : '' });
      else setTimeout(() => App.watching(), 1500);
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
    // The router may have given it another address since the last time
    if ((state.trouble === 'other-pc' || !state.here && !state.trouble) && !App.searched) {
      App.searched = true;
      App.findAgain(pc).then(found => found && App.watching());
    }
    // Somebody may add a game at the PC while the app is open
    if (state.here && !state.trouble && (!before || Date.now() - App.gamesAt > 60000)) {
      App.gamesAt = Date.now();
      App.learnGames(pc).catch(e => Log.say('Spieleliste: ' + e.message));
    }
  };
  const watch = setInterval(() => App.watching(), 10000);
  App.watching();
}

async function askToLeave() {
  if (await question('Mondschein beenden?', '', [['Beenden', true], ['Bleiben', false]])) App.leave();
}

async function quitGame(pc, app) {
  const name = app ? app.name : 'Das laufende Programm';
  if (!await question(`${name} beenden?`, 'Nicht gespeicherter Fortschritt geht verloren.', [['Abbrechen', false], ['Beenden', true, 'danger']])) return;
  toast(`${name} wird beendet …`);
  try {
    toast(await App.host.ask('quit', { pc }) ? `${name} ist beendet.` : 'Am PC läuft noch etwas.');
  } catch (e) {
    const { title } = explain(e.reason, e.message, pc);
    toast(title, 'bad');
  }
  App.watching();
}

// A PC that is on can be switched off, one that is off can be woken
async function powerQuestion(pc, begin) {
  const { state } = App;
  if (!state.here) {
    if (!pc.mac) return toast('Der PC lässt sich erst wecken, wenn er einmal an war und die App ihn erreicht hat.');
    toast('Der PC wird geweckt …');
    delete pc.offUntil;
    delete pc.offKind;
    Pcs.save();
    return App.wake(pc).catch(e => toast('Der Fernseher konnte das Wecksignal nicht senden (' + e.reason + ').', 'bad'));
  }
  const app = pc.apps.find(one => one.id === state.game) || pc.apps.find(one => /^desktop$/i.test(one.name));
  if (!app) return toast('Dafür braucht Sunshine am PC den Eintrag „Desktop“.');
  const answer = await question('PC ausschalten?', [
    `Die App verbindet sich kurz und gibt dem PC den Befehl. Nach ${comma(SHUTDOWN_AFTER / 60)} Minuten geht er aus.`,
    state.game ? `${app.name} wird dabei beendet. Nicht gespeicherter Fortschritt geht verloren.` : 'Dafür muss jemand am PC angemeldet sein.',
  ], [...(state.game ? [['Abbrechen']] : []), ['Ausschalten', 'shutdown'], ['Neu starten', 'restart'], ...(state.game ? [] : [['Abbrechen']])]);
  if (answer) begin(app, answer);
}

// ---- finding and pairing a PC ----

function welcome() {
  const first = !Pcs.all.length, list = make('div', { class: 'found' }), text = make('p', null, 'Ich suche im Heimnetz nach deinem PC …');
  const found = new Map();
  let stopped = false;
  const back = () => (first ? askToLeave() : home());
  const type = button('Adresse selbst eingeben', () => (stopped = true, address()));
  const again = button('Nochmal suchen', () => (stopped = true, welcome())), test = button('Diagnose', () => (stopped = true, settings('test')));
  UI.show(make('div', { class: 'screen' }, make('div', { class: 'bar' }, brand(), clock()),
    make('div', { class: 'center' }, make('h1', null, first ? 'Willkommen' : 'PC hinzufügen'), text, list, make('div', { class: 'answers' }, again, type, test))), { back, closed: () => (stopped = true) });
  UI.select(type);
  const own = App.ownAddress();
  if (!own) return void (text.textContent = 'Der Fernseher ist mit keinem Netz verbunden, oder er verrät seine Adresse nicht. Die Adresse des PCs kannst du selbst eingeben.');
  const begun = performance.now();
  searchNetwork(own, pc => {
    if (found.has(pc.id) || !list.isConnected) return;
    const known = Pcs.all.find(one => one.id === pc.id);
    const one = button(pc.name || pc.ip, () => (stopped = true, pairing(Object.assign(known || {}, pc))), { image: 'pc', note: pc.ip + (known ? ' · schon gekoppelt, neu koppeln' : '') });
    found.set(pc.id, one);
    list.append(one);
    text.textContent = found.size === 1 ? 'Diesen PC habe ich gefunden:' : 'Diese PCs habe ich gefunden:';
    if (found.size === 1 && UI.top.focus === type) UI.select(one);
  }, () => stopped).then(() => {
    if (stopped) return;
    Log.say(`Suche im Heimnetz: ${found.size} PC nach ${comma((performance.now() - begun) / 1000)} s`);
    if (found.size) return;
    text.replaceChildren('Ich habe keinen PC gefunden. Läuft am PC ', make('b', null, 'Sunshine'), ', und ist er im selben Netz wie der Fernseher?');
  });
}

function address() {
  const field = make('input', { class: 'choice field', type: 'text', value: App.ownAddress().replace(/\d+$/, ''), maxLength: 21, autocomplete: 'off', inputMode: 'decimal' });
  const text = make('p', null, 'Du findest sie am PC unter Einstellungen → Netzwerk und Internet → Eigenschaften, Zeile „IPv4-Adresse“.');
  let asks = false;
  const check = async () => {
    if (asks) return;  // the keyboard of the TV and the button may both say so
    const [, ip, port] = /^\s*(\d+\.\d+\.\d+\.\d+)(?::(\d+))?\s*$/.exec(field.value) || [];
    if (!ip) return void (text.textContent = 'Eine Adresse besteht aus vier Zahlen mit Punkten, zum Beispiel 192.168.1.20.');
    asks = true;
    text.textContent = 'Ich frage nach …';
    // If the page gets no answer that it can read, the PC worker asks: the log then has its reason
    const http = +port || 47989, answered = found => (found.id ? { ip, id: found.id, name: found.name, http, https: found.https } : null);
    const pc = await glance(ip, http, 4000) || await App.loading.then(() => App.host.ask('info', { pc: { ip, http } })).then(answered, () => null);
    asks = false;
    if (!field.isConnected) return;  // somebody went back meanwhile
    if (!pc) return void (text.textContent = `Unter ${ip} antwortet kein Sunshine. Stimmt die Adresse, und ist der PC an?`);
    pairing(Object.assign(Pcs.all.find(one => one.id === pc.id) || {}, pc));
  };
  field.press = () => (field.focus(), field.click());
  field.done = () => (field.blur(), check());
  UI.show(make('div', { class: 'screen' }, make('div', { class: 'bar' }, brand(), clock()), make('div', { class: 'center' }, make('h1', null, 'Adresse des PCs'), text, field,
    make('div', { class: 'answers' }, button('Verbinden', check, { kind: 'main' }), button('Zurück', welcome)))), { back: welcome });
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
    App.host.drop('left');
    Pcs.active ? home() : welcome();
  };
  UI.show(make('div', { class: 'screen' }, make('div', { class: 'bar' }, brand(), clock()), make('div', { class: 'center' },
    make('h1', null, `Mit ${pc.name || pc.ip} koppeln`), make('div', { class: 'pin' }, pin),
    make('p', null, 'Öffne am PC im Browser die Seite von Sunshine: ', make('b', null, 'https://localhost:47990'), '. Klicke dort auf ', make('b', null, 'PIN'), ', tippe diese vier Zahlen ein und gib dem Fernseher einen Namen.'),
    make('p', null, 'Das ist nur einmal nötig. Danach geht es hier von selbst weiter.'),
    make('div', { class: 'answers' }, button('Abbrechen', leave)))), { back: leave });
  const begun = performance.now();
  try {
    await App.loading;
    const keys = await App.host.ask('pair', { pc, pin, name: 'Mondschein', attempt });
    if (over) return;
    over = true;
    Pcs.put(Object.assign(pc, keys, { apps: pc.apps || [] }));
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
    ]],
    sound: ['Ton', () => [
      pick('Ton', undefined, Speakers.values(), s.tone, name => Speakers.choose(name)),
      s.tone === 'stereo' ? null : button('Nochmal prüfen', () => Speakers.check(s.tone)),
      make('div', { class: 'hint' }, 'Viele Samsung-Fernseher machen aus dem Mehrkanalton einer App nur Stereo, ohne es zu sagen. Darum prüft die App 5.1 und 7.1 erst mit dir zusammen: Ein Lautsprecher nach dem anderen rauscht, und du sagst, ob es stimmt.'),
      make('div', { class: 'hint' }, 'Ein Spiel, das schon läuft, übernimmt eine andere Tonart vielleicht erst nach einem Neustart.'),
      make('div', { class: 'hint' }, '3D-Klang für Kopfhörer: Lass hier Stereo und schalte am PC unter Einstellungen → System → Sound beim Gerät „Steam Streaming Speakers“ den Raumklang ein. Für die Soundbar wieder aus. Dolby Atmos geht von keiner App aus: Der PC schickt fertige Kanäle und keine einzelnen Klänge.'),
    ]],
    control: ['Steuerung', () => [
      pick('Vibration', '', YES_NO, s.rumble, set('rumble')),
      pick('Der Controller ist für den PC', 'Davon hängt ab, welche Tasten ein Spiel anzeigt', [[0, 'was er ist'], [1, 'ein Xbox-Controller'], [2, 'ein PlayStation-Controller']], s.family, set('family')),
      make('h3', null, 'Verbundene Controller'), padList(),
      make('h3', null, 'Während des Spiels'),
      make('div', { class: 'hint' }, 'SELECT und START zusammen eine Sekunde halten oder „Zurück“ auf der Fernbedienung öffnet das Menü. SELECT + START + L1 + R1 verlässt den Stream. SELECT + L1 + R1 + X zeigt die Zahlen.'),
    ]],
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
      pick('Helligkeitsdaten des PC-Bildschirms mitsenden', 'Zum Ausprobieren bei HDR: Der Fernseher kann damit anders abdunkeln', YES_NO, s.light, set('light')),
      pick('Verlorene Bilder ohne Vollbild reparieren', 'Zum Ausprobieren. Braucht am PC etwas mehr Grafikspeicher', YES_NO, s.skip, set('skip')),
      button('Alles auf Anfang', async () => {
        if (await question('Alle Einstellungen zurücksetzen?', 'Gekoppelte PCs bleiben.', [['Zurücksetzen', true], ['Abbrechen', false]])) Settings.reset(), draw(), toast('Alles steht wieder auf Anfang.');
      }),
    ]],
    last: ['Letztes Spiel', () => lastGame()],
    test: ['Diagnose', () => selfTest()],
    about: ['Über', () => [make('div', { class: 'hint' }, `Mondschein ${VERSION}. Freie Software unter der GNU GPL Version 3, ohne jede Garantie.`),
      make('div', { class: 'hint' }, 'Enthält ENet (MIT), Mbed TLS (Apache 2.0) und Opus (BSD). Das Protokoll stammt von Moonlight und Sunshine. Beide sind eigenständige Projekte: Die App gehört weder zu ihnen noch zu Samsung oder NVIDIA.'),
      make('div', { class: 'hint' }, 'Die Lizenztexte liegen der App bei (Datei LICENSES.txt).')]],
  };
  const list = make('div'), box = make('div', { class: 'list scroll' }, list), side = make('div', { class: 'side' }, make('h1', null, 'Einstellungen'));
  const entries = {};
  let now = section;
  const draw = () => {
    const at = [...list.children].indexOf(UI.top && UI.top.focus);
    list.replaceChildren(...sections[now][1]().filter(Boolean));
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
  UI.show(make('div', { class: 'screen' }, make('div', { class: 'bar' }, brand(), clock()), make('div', { class: 'page' }, side, box)), { back, first: entries[now],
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
  const wish = { 1080: 40, 1440: 70, 2160: 130 }[size] * (fps > 60 ? 1.6 : fps < 60 ? 0.6 : 1);
  return mbits < wish * 0.45 ? 'Wenig für dieses Bild: Bewegungen werden weicher' : mbits < wish * 0.95 ? 'Gut für die meisten Spiele'
    : mbits <= wish * 1.6 ? 'Sehr gutes Bild. Braucht ein starkes WLAN' : 'Mehr, als man sieht. Kostet nur WLAN-Reserve';
}

function padList() {
  const pads = new Pads(), box = make('div', { class: 'hint' });
  const show = () => {
    const found = pads.read();
    box.replaceChildren(...(found.length ? found.map(({ pad, family, buttons, left, right, sticks }) => {
      const pressed = Object.keys(BUTTON).filter(name => buttons & BUTTON[name]).concat(left ? ['L2'] : [], right ? ['R2'] : []);
      const moved = sticks.some(value => Math.abs(value) > 6000);
      return make('div', null, `${pad.id.replace(/\s*\(.*$/, '') || 'Controller'} · ${FAMILIES[family]} · ${pad.vibrationActuator ? 'kann vibrieren' : 'vibriert am Fernseher nicht'}${pad.mapping === 'standard' ? '' : ' · unbekannte Belegung'}` +
        (pressed.length || moved ? ` · gedrückt: ${pressed.concat(moved ? ['Stick'] : []).join(', ')}` : ''));
    }) : ['Keiner. Verbinde ihn am Fernseher unter Einstellungen → Alle Einstellungen → Verbindung → Externe Geräte, und drücke dann eine Taste.']));
    if (box.isConnected || !show.seen) show.seen = show.seen || box.isConnected;
    else clearInterval(timer);
  };
  const timer = setInterval(show, 200);
  show();
  return box;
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
    App.wake(pc).then(() => toast('Das Wecksignal ist unterwegs.'), e => toast('Das Wecksignal ließ sich nicht senden (' + e.reason + ').', 'bad'));
  } else if (answer === 'pair') {
    pairing(pc);
  } else if (answer === 'forget' && await question(`${pc.name || pc.ip} vergessen?`, 'Der Fernseher muss danach neu gekoppelt werden. Am PC bleibt er eingetragen, bis du ihn dort in Sunshine entfernst.', [['Vergessen', true, 'danger'], ['Abbrechen', false]])) {
    Pcs.remove(pc);
    Object.assign(App.state, { asked: false, here: false, game: 0, trouble: '' });
    App.gamesAt = 0;
    Pcs.active ? settings.draw() : welcome();
  }
}

// ---- what the app tells about itself ----

const table = rows => make('table', { class: 'facts' }, make('tbody', null, rows.filter(Boolean).map(([name, value, kind]) => make('tr', null, make('td', null, name), make('td', { class: kind || '' }, value)))));

function lastGame() {
  const g = Store.read('last', null);
  if (!g) return [make('div', { class: 'hint' }, 'Hier stehen nach dem ersten Spiel seine Zahlen.')];
  const p = g.picture, s = g.sound, frames = p.frames || 1, words = verdict(g);
  // Both screens change their picture 60 times per second, but not exactly: the difference shows as a small jerk now and then
  const pcRate = p.beats > 1000 ? p.beats * 90000 / p.beatTicks : 0, tvRate = App.rate || 0, times = pcRate / tvRate;
  const apart = tvRate ? Math.abs(pcRate - tvRate * (times < 0.8 ? 1 / Math.round(1 / times) : Math.round(times))) : 0;
  const n = value => value.toLocaleString('de-DE');
  return [table([
    [g.app, `${day(g.when)}, ${span(g.seconds)}`],
    ['Ergebnis', words[0], words[1]],
    ['Format', formatName(g) + ', ' + g.tone],
    ['Datenmenge', `${comma(g.mbits, 0)} von ${comma(g.bitrate / 1000, 0)} Mbit/s, kam mit ${comma(g.speed, 0)} Mbit/s an`],
    ['Bilder', `${n(frames)} angekommen, ${n(g.shown)} gezeigt, ${n(p.lost)} verloren, ${n(p.skipped || 0)} vom PC und ${n(g.dropped)} vom Fernseher ausgelassen, ${n(p.asked)}-mal ein Vollbild nachbestellt`],
    ['Pakete', `${n(p.packets)}, davon ${n(p.missing)} verloren und ${n(p.repaired)} repariert`],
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

// How a game went, in one sentence, whether that is good, and the data rate that would help
function verdict(g) {
  const p = g.picture, all = (p.frames || 1) + p.lost, time = 1000 / g.fps, less = Math.max(40, Math.round(g.bitrate * 0.8 / 10000) * 10);
  if (p.lost >= 10 && p.lost / all >= 0.005) return ['Das WLAN hat viele Bilder verloren.', 'warn', less];
  if (p.refused >= 10 && p.refused / all >= 0.005) return ['Der Fernseher kam mit dem Bild nicht mit.', 'warn', less];
  if (g.hostMs > 0.75 * time) return [`Der PC brauchte ${comma(g.hostMs)} ms für jedes Bild und hat nur ${comma(time)} ms Zeit.`, 'warn'];
  if (g.dropped >= 10 && g.dropped / all >= 0.01) {
    const sound = (g.sound.workUs + g.sound.appendUs) / 1e6 / (g.seconds || 1);  // the share of one core
    return ['Der Fernseher hat viele Bilder ausgelassen, die ankamen.' + (sound > 0.3 ? ' Der Ton kostet ihn viel Zeit. Mit Stereo wird das besser.' : ''), 'warn'];
  }
  if (g.sound.dry >= 10 && g.sound.dry * 20 > g.seconds) return ['Der Ton ist oft kurz ausgefallen. Mehr „Reserve beim Ton“ hilft (Einstellungen, Erweitert).', 'warn'];
  return p.lost ? ['Fast alles lief glatt, die Verluste waren kaum zu sehen.', 'good'] : ['Kein Bild ging verloren.', 'good'];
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
  const holder = make('div'), rows = [];
  const tell = (name, value, kind) => (rows.push([name, value, kind]), holder.replaceChildren(table(rows)), Log.say(`${name}: ${value}`));
  const run = async () => {
    rows.length = 0;
    tell('Fernseher', App.about);
    const shared = typeof SharedArrayBuffer !== 'undefined';
    tell('Technik', `${shared ? 'gemeinsamer Speicher' : 'KEIN gemeinsamer Speicher'}, ${App.simd ? 'Vektorrechnung' : 'ohne Vektorrechnung'}, ${navigator.hardwareConcurrency} Kerne`, shared ? 'good' : 'bad');
    const kind = tv('Netzart', () => ({ 0: 'keins', 1: 'WLAN', 2: 'Mobilfunk', 3: 'Kabel' }[webapis.network.getActiveConnectionType()]));
    const net = await new Promise(done => {
      const worker = new Worker('host.js'), timer = setTimeout(() => end({ kind: 'unprepared', text: 'keine Antwort' }), 6000);
      const end = data => (clearTimeout(timer), worker.terminate(), done(data));
      worker.onmessage = ({ data }) => end(data);
      worker.onerror = e => end({ kind: 'unprepared', text: e.message });
      App.loading.then(() => worker.postMessage({ module: App.modules.host }));
    });
    tell('Netzwerk', [kind, net.kind === 'prepared' ? 'Zugang: ' + net.report.join(', ') : net.text].filter(Boolean).join(' · '), net.kind === 'prepared' ? 'good' : 'bad');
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
    tell('Bildwechsel', `${comma(await pictureRate(), 3)}-mal pro Sekunde`);
    tell('Fertig', 'Jetzt fotografieren');
    Log.keep();
  };
  return [
    make('div', { class: 'pair' }, button('Fernseher prüfen', () => run().catch(e => tell('Fehler', e.message, 'bad'))), button('Protokoll zeigen', logScreen)),
    make('div', { class: 'hint' }, 'Die Prüfung zeigt in ein paar Sekunden, was der Fernseher der App erlaubt. Im Protokoll steht, was die App zuletzt getan hat: Ein Foto davon hilft bei der Fehlersuche.'), holder,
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

// Would the player take this format, or this sound?
async function accepts(format, channels = 2) {
  const player = new Player(document.body, new Int32Array(new SharedArrayBuffer(8)), () => {});
  player.quiet = true;
  player.video.className = 'behind';
  try {
    await player.prepare([format || { codec: 0, tenBit: false, width: 1920, height: 1080, fps: 60 }], channels);
    return player.channels === channels;
  } catch (e) {
    return false;
  } finally {
    player.close();
  }
}

App.start();
