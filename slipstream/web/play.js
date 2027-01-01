// Playing: from the press on a game until the start screen is back, with everything that can happen in between.
'use strict';

const COME_BACK = 60000;    // ms: so long the app tries to get back into the game after an interruption
const AWAY = 600000;        // ms: who comes back from another app within this time goes on playing at once
const PC_STARTS = 180000;   // ms: so long a PC may take to wake up
const WAKE_EACH = 10000;    // ms: a sleeping network card easily misses one signal
const PC_SETTLES = 90000;   // ms after waking: so long "no display" only means "not yet"
const SIGNS_IN = 30000;     // ms after waking: so long a refused start may only mean that Windows hasn't signed anybody in yet
const SHUTDOWN_AFTER = 90;  // seconds: time for the game to end and for the PC to give its screen the usual settings back
// How long a PC that was told to go off still needs for it, in ms, with 30 s for Windows itself. The clock of the TV can stand wrong for a while
// after it was switched on, and then the difference means nothing
const goesOff = pc => {
  const left = pc.offUntil - Date.now();
  return left > 0 && left <= (SHUTDOWN_AFTER + 30) * 1000 ? left : 0;
};
const pause = ms => new Promise(done => setTimeout(done, ms));
const visible = () => new Promise(done => {
  const look = () => document.hidden || (document.removeEventListener('visibilitychange', look), done());
  document.addEventListener('visibilitychange', look);
  look();
});

const CODECS = ['H.264', 'HEVC', 'AV1'];
const CHOICES = {
  size: ['Auflösung', [[480, '480p', '854 × 480'], [720, '720p', '1280 × 720'], [1080, '1080p', '1920 × 1080'], [1440, '1440p', '2560 × 1440'], [1800, '1800p', '3200 × 1800'],
    [2160, '4K', '3840 × 2160, wie der Fernseher']]],
  fps: ['Bilder pro Sekunde', [[30, '30'], [60, '60'], [90, '90', 'Der Fernseher zeigt 60 oder 120. Bei 90 ruckelt es darum leicht'], [120, '120', 'Mehr Arbeit für den PC. Vermutlich zeigt der Fernseher in einer App nur 60 davon']]],
  mbits: ['Datenmenge', [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 180, 200].map(n => [n, n + ' Mbit/s'])],
  hdr: ['HDR', YES_NO],
  codec: ['Codec', [['auto', 'Automatisch', 'Nimmt AV1, wenn PC und Fernseher es können, sonst HEVC'], ['av1', 'AV1', 'Das beste Bild bei gleicher Datenmenge'],
    ['hevc', 'HEVC', 'Fast so gut wie AV1'], ['h264', 'H.264', 'Für alte Grafikkarten. Ohne HDR, ohne 10 Bit und höchstens 1440p']]],
  full: ['Voller Farbbereich', YES_NO],
  even: ['Priorität beim Spielen', [[true, 'Flüssige Bewegung', 'Lässt die Bilder kurz warten, damit Schwenks seltener ruckeln'], [false, 'Schnelle Reaktion', 'Gibt die Bilder etwas früher aus. Bei Schwenks ruckelt es dafür öfter kurz']]],
  light: ['Helligkeitsdaten für den Fernseher', [[0, 'Keine'], [1000, '1.000 Nits'], [4000, '4.000 Nits']], 'Zum Ausprobieren bei HDR: sagt dem Fernseher, wie hell das Spiel höchstens wird'],
};
const sizeName = lines => (lines === 2160 ? '4K' : lines + 'p');
const formatName = ({ height, fps, codec, tenBit, hdr, full }) => `${sizeName(height)} · ${fps} Bilder/s · ${CODECS[codec]}${tenBit ? ' 10 Bit' : ''}${hdr ? ' HDR' : ''}${full ? ' · voller Farbbereich' : ''}`;
const comma = (value, places = 1) => value.toFixed(places).replace('.', ',');

// What the user reads when something doesn't work: a reason in plain words, and what helps
class Trouble extends Error {
  constructor(title, help, more = {}) {
    super(title);
    Object.assign(this, { title, help: [].concat(help) }, more);
  }
}
class Left extends Error {}

const STAY_ON = 'Soll er doch anbleiben? Schließe am PC das schwarze Fenster, und wähle dann „Trotzdem starten“.';

// What ending a game means. Sunshine closes only what it has started itself, and for the entry „Desktop“ that is nothing
const endsWith = (pc, app) => (Pcs.isDesktop(pc, app) ? 'Sunshine schließt dabei nichts: Was am PC offen ist, läuft dort weiter.'
  : 'Beim Beenden geht nicht gespeicherter Fortschritt verloren. Läuft das Spiel über Steam, beende es im Spiel selbst, denn Sunshine kann es dann nicht schließen.');

const troubleOf = {
  silent: () => new Trouble('Der PC antwortet nicht', ['Ist er an und im selben Netz wie der Fernseher?', 'Falls er gerade erst startet: noch einen Moment warten und dann nochmal versuchen.']),
  // It did a moment ago. Perhaps somebody has switched it off since, so the app asks before it switches it on again
  quiet: ({ mac }) => (App.online() ? new Trouble('Der PC antwortet nicht mehr', 'Vielleicht ist er aus oder schläft, oder das Netz ist gerade gestört.', { again: mac && 'Wecken und starten' })
    : new Trouble('Der PC antwortet nicht mehr', 'Der Fernseher hat gerade keine Netzwerkverbindung.')),
  // Also a PC that somebody has always switched on by hand has a known time
  asleep: woke => new Trouble('Der PC ist nicht aufgewacht', [`Der Fernseher hat ihm ${woke ? 'sechs' : 'drei'} Minuten lang Wecksignale geschickt.${woke ? ' Vielleicht richtet er gerade Updates ein: Versuch es in ein paar Minuten nochmal, oder schalte ihn von Hand ein.' : ''}`,
    (woke ? 'Musst du das jedes Mal? Dann prüfe' : 'Prüfe') + ' am PC: Ist Wake-on-LAN im BIOS und beim Netzwerkadapter eingeschaltet, und startet Sunshine mit Windows?']),
  stuck: name => new Trouble(`Der PC hat ${name} nicht gestartet`, 'Er hat zwei Minuten lang nicht geantwortet. Vielleicht wartet dort ein Befehl, den Sunshine vor dem Spiel ausführt, zum Beispiel für einen Bildschirmwechsel.'),
  goingOff: seconds => new Trouble('Der PC geht gleich aus', [`In etwa ${seconds} Sekunden ist er ganz aus. Danach weckt OK ihn wieder.`, STAY_ON], { anyway: true }),
  goingRound: seconds => new Trouble('Der PC startet gerade neu', [`Das dauert noch etwa ${seconds} Sekunden, und dann etwas, bis Windows bereit ist.`, STAY_ON], { anyway: true }),
  // The PC never confirmed the last key of the command
  unsure: (seconds, how) => new Trouble(`Der PC ${how === '/r' ? 'startet vielleicht gleich neu' : 'geht vielleicht gleich aus'}`, [`Er hat den Befehl nicht bestätigt. Kam der Befehl an, ist es in etwa ${seconds} Sekunden so weit.`, STAY_ON], { anyway: true }),
  gone: name => new Trouble(`${name} gibt es am PC nicht mehr`, 'Die Liste der Spiele ist jetzt wieder auf dem neuesten Stand.', { final: true }),
  refused: () => new Trouble('Sunshine läuft am PC nicht', 'Der PC ist an, aber Sunshine nimmt keine Verbindung an. Starte Sunshine oder den PC neu.'),
  stranger: pc => new Trouble('Unter dieser Adresse antwortet ein anderer PC', `Gesucht wird ${pc.name || 'dein PC'}. In den Einstellungen unter „PC“ kannst du neu suchen.`),
  unpaired: () => new Trouble('Der PC kennt diesen Fernseher nicht mehr', 'Einmal neu koppeln, dann geht es weiter.', { pair: true }),
  display: () => new Trouble('Der PC findet keinen Bildschirm', 'Sunshine kann gerade kein Bild aufnehmen. Ist der Bildschirm (oder der virtuelle Bildschirm) am PC eingeschaltet?'),
  start: text => new Trouble('Das Spiel ließ sich am PC nicht starten', text ? 'Der PC meldet: ' + text : 'Starte es einmal direkt am PC. Oft wartet dort eine Meldung.'),
  // Sunshine can start a program only for somebody who is signed in. The entry „Desktop“ needs no program and shows the sign-in screen
  nobody: desktop => new Trouble('Das Spiel ließ sich am PC nicht starten', ['Vielleicht ist am PC noch niemand angemeldet.' + (desktop ? ' Das kannst du auch von hier: „Zum Desktop“, dort im Menü „Tasten senden“ → Enter, danach „Text eingeben“ → PIN.' : ''),
    'Sonst scheitert am PC ein Befehl, der in Sunshine bei diesem Spiel steht.'], { desktop }),
  // Sunshine means to let this entry through, but until v2026.1214.917 a command that belongs to it stops it all the same
  closed: () => new Trouble('Der Desktop ließ sich am PC nicht starten', 'Sunshine führt davor einen Befehl aus, und der ist gescheitert. Meistens ist dann am PC noch niemand angemeldet: Melde dich dort einmal an.'),
  short: () => new Trouble('Das Spiel wurde gleich wieder beendet', 'Der PC hat es geöffnet und sofort wieder geschlossen. Starte es einmal direkt am PC.'),
  torn: () => new Trouble('Die Verbindung reißt immer wieder ab', ['Am PC läuft das Spiel wahrscheinlich weiter.', 'Prüfe das WLAN, oder stelle in den Einstellungen unter „Bild“ eine kleinere Datenmenge ein.']),
  picture: () => new Trouble('Es kommt kein Bild an', ['Der PC hat das Spiel gestartet, aber seine Bilder erreichen den Fernseher nicht.', 'Oft hilft ein zweiter Versuch. Sonst lässt vielleicht die Firewall am PC Sunshine nicht durch.']),
  weak: () => new Trouble('Das Bild kommt nicht vollständig an', ['Der PC schickt Bilder, aber unterwegs geht so viel verloren, dass keines ganz ankommt.', 'Stelle in den Einstellungen unter „Bild“ eine kleinere Datenmenge ein, oder prüfe das WLAN.']),
  format: text => new Trouble('Der Fernseher nimmt dieses Bildformat nicht an', [`Wähle in den Einstellungen unter „Bild“ ${Settings.all.fps > 60 ? '60 Bilder pro Sekunde, ' : ''}einen anderen Codec oder eine kleinere Auflösung.`, text]),
  player: text => new Trouble('Der Videoplayer des Fernsehers hat abgebrochen', [`Nochmal versuchen hilft fast immer. Sonst den Fernseher einmal ganz aus- und wieder einschalten, oder in den Einstellungen unter ${
    !/\bTon\b|sound/.test(text) ? '„Bild“ einen anderen Codec' : Settings.all.tone === 'stereo' ? '„Erweitert“ mehr „Reserve beim Ton“' : '„Ton“ Stereo'} wählen.`, text]),
  socket: text => new Trouble('Der Fernseher gibt der App keinen Zugang zum Netz', ['Beende die App ganz und starte sie neu.', text]),
  busy: () => new Trouble('Der PC ist noch beschäftigt', 'Er beendet gerade etwas. Versuch es in ein paar Sekunden nochmal.'),
  other: text => new Trouble('Das hat nicht geklappt', ['Versuch es nochmal.', text]),
};
function explain(reason, text, pc, app) {
  if (/^pc-503/.test(reason)) return troubleOf.display();
  if (reason === 'pc--1') return Pcs.isDesktop(pc, app) ? troubleOf.closed() : troubleOf.nobody(Pcs.desktop(pc));
  if (/^pc-|^launch$|^http$/.test(reason)) return troubleOf.start(text);
  return ({ silent: troubleOf.silent, refused: troubleOf.refused, broken: troubleOf.silent, 'other-pc': troubleOf.stranger, 'unknown-here': troubleOf.unpaired,
    tls: troubleOf.unpaired, socket: troubleOf.socket }[reason] || troubleOf.other)(reason === 'other-pc' ? pc : text);
}

// What the player shall try, best first. The PC names its codecs; if it only knows H.264 its test of the encoder may have failed
function wishedFormats({ codec, size, fps, hdr, tenBit }, codecs) {
  const known = codecs && (codecs.hevc || codecs.av1) ? codecs : { h264: true, hevc: true, hevc10: true, av1: true, av110: true };
  const ten = hdr || tenBit, wish = { av1: 2, hevc: 1, h264: 0 }[codec];
  // Samsung promises H.264 only up to 983,040 squares of 16 pixels per second: 1440p with 60 pictures, 1080p with 120
  const fits = lines => Math.ceil(lines / 9) * Math.ceil(lines / 16) * fps <= 983040, most = number => (number ? size : [size, 1440, 1080].find(lines => lines <= size && fits(lines)) || 720);
  const all = [ten && known.av110 && [2, true], ten && known.hevc10 && [1, true], known.av1 && [2, false], known.hevc && [1, false], [0, false]].filter(Boolean);
  // The wished codec comes first, but 10 bits, and HDR with them, are worth more than the choice between AV1 and HEVC
  const rank = ([number, deep]) => (number === wish ? 0 : 1) + (deep && wish ? 0 : 2);
  return all.sort((a, b) => rank(a) - rank(b))
    .map(([number, deep]) => ({ codec: number, tenBit: deep, width: 2 * Math.round(most(number) * 8 / 9), height: most(number), fps }));  // no codec takes an odd width
}

const Play = {
  now: null,  // the running one

  // `power`: 'shutdown' or 'restart' instead of playing
  start(pc, app, power) {
    if (Play.now) return Promise.resolve({});
    Play.now = new Session(pc, app, power);
    return Play.now.run().finally(() => (Play.now = null));
  },
};

class Session {
  constructor(pc, app, power) {
    Object.assign(this, { pc, app, power, errand: !!power, stream: null, total: null, booked: 0, breaks: 0, numbers: false });
    this.left = new Promise((_, broken) => (this.leave = () => {
      if (this.gone) return;  // it is on its way already, and that takes a second at most
      this.gone = true;
      if (this.power && this.power !== 'sent') {
        this.message = this.unsent(this.codecs ? 'Abgebrochen. Der PC bleibt an.' : 'Abgebrochen.');  // before its answer it may be off
        this.quits = this.errand && !!this.stream && !this.wasThere;  // what only runs for the command needn't go on
      }
      const go = () => broken(new Left());
      this.rest().then(go, go);
    }));
    this.left.catch(() => {});
  }

  // Everything that takes time ends at once when the user has enough of it
  wait(promise) {
    return Promise.race([promise, this.left]);
  }

  ask(task, more) {
    return App.host.ask(task, Object.assign({ pc: this.pc }, more));
  }

  async run() {
    let trouble = null;
    App.host.noted = '';
    try {
      this.begin('Ich frage beim PC nach …', 0.08);
      await this.play();
    } catch (e) {
      if (!(e instanceof Left)) trouble = e instanceof Trouble ? e : explain(e.reason || 'error', e.message, this.pc);
    }
    if (this.power && this.power !== 'sent' && !trouble && !this.message) this.message = this.abandoned();
    // One of these can fail without stopping the others: the start screen must come back in any case
    for (const step of [() => this.stream && this.stream.stop(), () => (App.host = App.host.leaveStart()), () => this.quits && this.quit(), () => this.cleanUp(), () => this.remember()]) {
      try {
        await step();
      } catch (e) {
        Log.say('Aufräumen: ' + e.message);
      }
    }
    return { trouble, total: this.errand ? null : this.total, message: this.message, played: this.app, order: this.power !== 'sent' && this.power, before: this.wasThere };
  }

  remember() {
    Store.write('playing', null);
    this.book(this.total);
    Log.keep();
  }

  // What was played so far. The TV can kill the app as soon as it is hidden, so this comes more than once
  book(total) {
    if (!total || this.errand) return;  // only here to switch the PC off
    const { seconds, played = seconds } = total;
    Pcs.played(this.pc, this.app, played - this.booked);
    this.booked = played;
    Store.write('last', Object.assign({ app: this.app.name, breaks: this.breaks, tvRate: App.rate }, total));
    Log.keep();
  }

  // ---- before the stream ----

  async play() {
    const { pc, app } = this;
    const off = goesOff(pc);
    if (off) throw troubleOf[pc.unsure ? 'unsure' : pc.offKind === '/r' ? 'goingRound' : 'goingOff'](Math.ceil(off / 5000) * 5, pc.offKind);
    delete pc.offUntil;
    delete pc.offKind;
    this.wifi = App.wifi();
    let info = await this.wait(this.reach());
    this.learn(info);
    if (info.game && info.game !== app.id && !this.power) {
      const other = pc.apps.find(one => one.id === info.game), name = other ? other.name : 'Ein anderes Programm';
      // The entry „Desktop“ has no program of its own. The PC closes nothing there, so nothing can get lost
      const answer = Pcs.isDesktop(pc, other) ? 'quit' : await this.wait(question(`${name} läuft noch`, endsWith(pc, other), [
        ...(other ? [[`Mit ${name} weiterspielen`, 'other']] : []), ['Zurück', 'back'], [`Beenden und ${app.name} starten`, 'quit', 'danger'],
      ]));
      if (answer === 'other') {
        this.app = other;
        this.begin('Zurück ins Spiel …', 0.3);
      } else if (answer === 'quit') {
        this.step(`${name} wird beendet …`, 0.2);
        await this.wait(this.ask('quit'));
        App.state.game = info.game = 0;
      } else {
        throw new Left();
      }
    } else if (this.power) {
      this.app = pc.apps.find(one => one.id === info.game) || Pcs.desktop(pc) || app;  // the game may have ended since the question
    }
    this.codecs = info.codecs;
    this.formats = wishedFormats(Settings.all, info.codecs);
    this.running = this.power ? !!info.game : info.game === this.app.id;  // for the command any program will do
    this.wasThere = !!info.game;

    this.tries = this.since = 0;
    for (;;) {
      // Nothing starts behind another app, also if somebody only looked in while the PC woke up. It has answered by now, so nobody wakes it unasked
      while (document.hidden) {
        if (!await this.returned() || !this.goesOn(await this.wait(this.reach(true)))) return;
      }
      const end = await this.once(this.running), next = this.judge(end);
      if (next === 'over') return;
      const hint = this.errand && !this.wasThere ? undefined : 'Zurück bricht ab. Am PC läuft das Spiel weiter.';
      if (next === 'again') {
        if (this.total) this.begin('Zurück ins Spiel …', 0.3, hint);
        continue;
      }
      if (next === 'soon') {
        this.step(this.total ? 'Der PC stellt gerade seinen Bildschirm um …' : 'Der PC startet noch …', 0.45);
        await this.wait(pause(3000));
        continue;
      }
      if (next === 'list') {
        // The number of a game changes with its name or its picture at the PC, and the list here can be an old one
        this.listed = true;
        const apps = pc.apps = await this.wait(this.ask('apps')), same = apps.find(one => one.name === this.app.name);
        Pcs.save();
        if (!same) throw troubleOf.gone(this.app.name);
        if (same.id === this.app.id) throw explain('pc-404', end.text, pc);
        this.app = same;
        continue;
      }
      if (next === 'change') {
        this.begin('Bild und Ton werden umgestellt …', 0.4);
        await this.wait(pause(1000));
        continue;
      }
      if (next === 'away') {
        this.begin('Zurück ins Spiel …', 0.3, this.total ? hint : undefined);
        if (!await this.returned() || !this.goesOn(await this.wait(this.reach(true)))) return;  // the PC may have fallen asleep meanwhile
        continue;
      }
      if (this.total) {
        this.breaks++;
        this.begin(end.reason === 'player' ? 'Der Videoplayer des Fernsehers hat abgebrochen. Ich starte ihn neu …' : 'Die Verbindung ist abgerissen. Ich verbinde neu …', 0.3, hint);
        if (this.tries > 1) await this.wait(pause(1000 * this.tries));
      } else {
        this.step('Noch ein Versuch …', 0.5);
        await this.wait(pause(1500));
      }
      // Whoever has played gets patience for the network, and nobody wakes a PC that is to go off. Otherwise it is like at every start
      if (this.total || this.power) {
        const time = this.clock();
        for (info = null; !info;) {
          info = await this.wait(this.ask('info', { patience: 2500 }).catch(() => null));
          const late = time() > COME_BACK;
          if (info) break;
          if (late) info = await this.wait(this.giveUp());
          else await this.wait(pause(1000));
        }
      } else {
        info = await this.wait(this.reach());
      }
      if (!this.goesOn(info)) return;
      // Only the answer to the start was lost: the PC holds that one for a while
      if (end.reason === 'launch' && end.code === 'broken' && this.running) pc.heldUntil = Date.now() + PC_HOLDS;
    }
  }

  // Waits until the user is back. Whoever comes back soon is at once in the game again; false = that took too long
  async returned() {
    await this.wait(visible());
    return !(Date.now() - App.hiddenAt > AWAY);
  }

  // Measures how long the PC takes, in ms. A time in which the TV let the app sleep says nothing about the PC, so it doesn't count, and
  // neither does it if the TV sets its clock. Whoever was in another app for long doesn't expect the game any more
  clock() {
    let last = Date.now(), sum = 0;
    return () => {
      const step = Date.now() - last;
      last += step;
      if (step > AWAY && Date.now() - App.hiddenAt > AWAY) throw new Left();
      return (sum += step > 20000 ? 0 : Math.max(0, step));
    };
  }

  // What the PC says about itself. Throws if it isn't ours any more
  learn(info) {
    if (!info.paired) throw info.trouble === 'other-pc' ? troubleOf.stranger(this.pc) : troubleOf.unpaired();
    App.learn(this.pc, info);
  }

  // The same after a break. false = the game has ended meanwhile
  goesOn(info) {
    this.learn(info);
    this.running = this.power ? !!info.game : info.game === this.app.id;
    if (this.running || !this.total) return true;  // another one may run there by now, started from another device
    this.message = this.endedWith('läuft am PC nicht mehr.');
    return false;
  }

  // The game has ended by itself. Whoever was just switching the PC off hears that it doesn't know that yet
  endedWith(words) {
    return `${this.app.name} ${words}${this.power ? ' ' + this.unsent('Der PC ist noch an.') : ''}`;
  }

  // The order was broken off. If only the PC's confirmation is missing, it may have it all the same
  unsent(words) {
    return goesOff(this.pc) ? `Vielleicht hat der PC den Befehl schon. Dann ${this.power === 'restart' ? 'startet er gleich neu' : 'geht er gleich aus'}.` : words;
  }

  // The PC never got the order, because the user went to another app or switched the TV off
  abandoned() {
    return this.unsent(`Der PC wurde nicht ${this.power === 'restart' ? 'neu gestartet' : 'ausgeschaltet'}, weil du die App verlassen hast.`);
  }

  // What follows from the end of a stream: 'over', 'again' (at once, with what it taught), 'soon' (the PC isn't ready yet),
  // 'list' (the PC doesn't know this game), 'change' (with other settings), 'away' (when the user is back) or 'back' (into the
  // game, as soon as the PC answers).
  // Throws if nothing helps
  judge(end) {
    // A format that has played for a while isn't wrong, nor is one whose pictures the TV only "ignores", because of the number of their
    // session: then the player hangs, and a new one gets the same again. But only once
    const { code, text } = end, reason = end.reason === 'format' && (end.played > 30 || /Ignored|session/i.test(text)) && !this.spared ? end.reason = this.spared = 'player' : end.reason, { total, app } = this, now = performance.now();
    if (end.summary) this.since = now;
    if (code === 'mute') this.mended = true;
    // What comes back within half a minute is still the same trouble
    if (end.played > 30) this.tries = 0;
    if (reason === 'app' || this.power === 'sent') return 'over';
    if (reason === 'hidden' && this.power) {
      this.message = this.abandoned();
      this.quits = this.errand && !this.wasThere;
      return 'over';
    }
    if (reason === 'hidden') return 'away';
    if (reason === 'change') {
      this.formats = wishedFormats(Settings.all, this.codecs);
      this.words = '';
      this.running = true;
      return 'change';
    }
    // The PC says that the game is over
    if (reason === 'pc') {
      if (code !== GAME_ENDED) throw troubleOf.other('Der PC hat den Stream beendet (0x' + (code >>> 0).toString(16) + ').');
      if (!total && !this.power) throw troubleOf.short();
      App.state.game = 0;
      this.message = this.endedWith('wurde am PC beendet.');
      return 'over';
    }
    // Something of the wish doesn't work: the next best
    const unknown = reason === 'handshake' && /^codecs?$/.test(code);  // the PC started the game, but doesn't have this codec at all, or (codecs) only H.264
    if (reason === 'format' || unknown) {
      const refused = this.stream.order;
      this.formats = this.formats.filter(one => (code === 'codecs' ? !one.codec : one.codec !== refused.codec || !unknown && one.tenBit !== refused.tenBit));
      if (!unknown && text !== reason) this.words = text;  // of the TV: they still count if the PC doesn't have what comes after it
      if (!this.formats.length || reason === 'format' && refused.codec === undefined) throw troubleOf.format(this.words);
      this.running = this.running || unknown || !!this.stream.arranged;
      return 'again';
    }
    if (reason === 'launch') {
      if (code === 'pc-503' && this.running && /no running/i.test(text)) {
        // Nothing runs any more that one could go back to
        if (total) return this.message = this.endedWith('läuft am PC nicht mehr.'), 'over';
        this.running = false;
        return 'again';
      }
      // It has no picture to send. That passes if it has just woken up, or if it changes its screens after a stream
      if (code === 'pc-503' && (now - App.awoke < PC_SETTLES || total && now - this.since < PC_SETTLES)) return 'soon';
      if (code === 'pc--1' && now - App.awoke < SIGNS_IN) return 'soon';
      if (code === 'pc-404' && !this.running && !this.listed) return 'list';
      if (code === 'silent' && !total && now - this.begun > 60000) throw troubleOf.stuck(app.name);
      if (code === 'pc-400' && !this.running) this.running = true;
      else if (!(total || code === 'broken' && !this.tries) || !['silent', 'refused', 'broken', 'socket'].includes(code)) throw explain(code, text, this.pc, app);
    } else if (reason === 'socket') {
      throw troubleOf.socket(text);
    } else if (reason === 'worker' || reason === 'error') {
      throw troubleOf.other(text);
    }
    // An interruption, or a start without a picture: the PC may just be changing its screen. If the connection broke twice, another look
    // at the PC tells whether it is still there at all
    this.tries++;
    if (this.tries <= (total ? 5 : reason === 'gone' || reason === 'handshake' ? 2 : 1)) return 'back';
    if (reason === 'player' || reason === 'no-picture' && text) throw troubleOf.player(text);
    if (reason === 'no-picture' && code > 100) throw troubleOf.weak();
    throw total && reason !== 'no-picture' ? troubleOf.torn() : troubleOf.picture();
  }

  // The PC stays silent. Behind another app nobody reads that, and until somebody is back it may be wrong: then the app asks once more
  async giveUp() {
    if (!document.hidden) throw troubleOf.quiet(this.power ? {} : this.pc);
    if (!await this.returned()) throw new Left();
    return this.reach(true);
  }

  // Finds the PC and wakes it if it sleeps. Whoever comes back into a game had it awake a moment ago: then it is more likely that the TV
  // has no network yet, or that Sunshine begins anew. And if somebody has switched it off since, the app doesn't switch it on unasked.
  // The same goes for a start that somebody left before its first picture (`back`), and for the wish to switch the PC off: nobody wakes one for that
  async reach(back = false) {
    const { pc } = this, before = !!(this.total || this.power || back), time = this.clock(), wake = () => {
      signalAt = performance.now();
      App.wake(pc).then(n => Log.say(`${n} Wecksignale gesendet`), e => Log.say('Kein Wecksignal: ' + e.message));
    };
    let refused = 0, asleep = false, signalAt = -WAKE_EACH, lookedAt = 0, search = null, silent = 0;
    const look = () => (search = search || App.findAgain(pc).then(found => found && (refused = 0)));  // once
    // The signal costs nothing if the PC is awake, and otherwise it wins the time until the first question has failed
    if (pc.mac && !App.state.here && !before) wake();
    for (;;) {
      const why = this.gone ? null : await this.ask('info', { patience: asleep ? 2000 : 2500 }).then(info => info, e => e);
      if (this.gone) throw new Left();  // nobody wants to wake it any more
      const t = time();
      if (!(why instanceof Error)) {
        if (asleep) {
          // Just started: Sunshine answers before Windows has everything ready
          Log.say(`Der PC antwortet nach ${Math.round(t / 1000)} s`);
          App.awoke = performance.now();
          this.step('Der PC ist da …', 0.45);
          const woken = Math.round((performance.now() - App.calledAt) / 1000);  // from the first signal on, also if that came from the start screen
          // Sooner it was awake, and only the TV's network was late. And while somebody looked at another app nobody asked the PC
          if (woken >= 10 && !(Date.now() - App.hiddenAt < 1000 * woken)) pc.wakes = woken, Pcs.save();
          await pause(1500);
        }
        return why;
      }
      if (why.reason === 'socket' && t > 8000) throw why;
      if (why.reason === 'refused' && !asleep) {
        // Sunshine is starting anew, or isn't there. If it was there a moment ago, or the PC has just woken up, it gets more time.
        // Or the router has given the PC another address, and this one to somebody else
        if (look(), ++refused > (this.total || this.tries || App.slept ? 20 : 4) && (await search, refused)) throw why;
      }
      // The patience with a silent PC begins when the TV has a network, and anew whenever something answers. While the PC still works on a start
      // that somebody has left, it can't answer
      if (why.reason === 'refused' || App.host.busy || !App.online()) silent = t;
      if (before && why.reason !== 'refused') {
        if (App.online()) App.slept = true;  // perhaps somebody wakes it by hand: then its picture takes a moment
        if (t - silent > 5000) look();
        if (t - silent > 15000 || t > COME_BACK) return this.giveUp();
        this.step('Der PC antwortet noch nicht …', 0.15 + Math.min(0.25, t / 60000));
        await pause(1000);
        continue;
      }
      if (!pc.mac && t > 6000 && !/socket|refused/.test(why.reason)) throw troubleOf.silent();
      if (t > (pc.wakes ? 2 : 1) * PC_STARTS) throw why.reason === 'refused' ? why : troubleOf.asleep(pc.wakes);
      if (why.reason !== 'refused' && pc.mac) {
        asleep = App.slept = true;  // somebody may leave this start and begin another one just when it wakes up
        if (performance.now() - signalAt >= WAKE_EACH) wake();
        const woken = (performance.now() - App.calledAt) / 1000, { wakes } = pc;
        this.step(App.host.busy && t < 15000 ? 'Der PC antwortet noch nicht …' : t < 90000 || woken < 1.5 * wakes ? `Der PC wird geweckt … (${Math.round(woken)}${woken <= wakes ? ' von etwa ' + wakes : ''} s)` : 'Der PC antwortet noch nicht. Ist Wake-on-LAN an, und startet Sunshine mit Windows?', 0.15 + Math.min(0.25, t / 200000));
      } else if (asleep) {
        this.step(`Der PC ist wach und startet Sunshine … (${Math.round(t / 1000)} s)`, 0.42);
      }
      // Perhaps the router gives it another address, and that only once it is awake
      if (asleep && t - lookedAt > 12000) lookedAt = t, App.findAgain(pc);
      await pause(1000);
    }
  }

  // ---- one stream ----

  async once(resume) {
    const s = Settings.all, { channels, outputs } = TONES[s.tone] || TONES.stereo;
    const order = {
      formats: this.formats, channels, outputs, hdr: s.hdr, bitrate: s.mbits * 1000, packetSize: 1392, soundMs: 5,
      lead: s.reserve, hold: Math.max(3, s.reserve - 18),
      even: s.even, colors: 1, fullRange: s.full ? 1 : 0, adapt: s.adapt, light: s.light,
    };
    this.begun = performance.now();
    Store.write('playing', { since: Date.now(), starts: true });
    Log.keep();  // the TV may already kill the app when the player begins
    this.held = this.latest = this.sums = null;  // the figures of the stream before
    this.stream = new Stream({
      modules: App.modules, parent: document.body, rumble: new Rumble(s.rumble), family: s.family, pads: s.pads, mended: this.mended,
      ask: (task, more) => App.host.ask(task, more), tell: (what, more) => this.hear(what, more),
    });
    const end = await Promise.race([this.stream.run({ pc: this.pc, app: this.app.id, resume, order }), this.left.catch(e => this.stream.stop().then(() => ({ reason: 'app', summary: null, own: e })))]);
    document.body.classList.remove('streaming');
    const summary = end.summary || (this.stream.over || {}).summary;
    end.played = summary ? summary.seconds : 0;
    if (summary) this.add(summary);
    return end;
  }

  // Several streams after interruptions count as one
  add(now) {
    this.total = Object.assign(this.with(now), this.wifi);
    this.book(this.total);
  }

  with(now) {
    return this.total ? addUp(this.total, now) : now;
  }

  hear(what, more) {
    if (what === 'step') {
      const again = this.total;
      if (more === 'connect') App.state.game = this.app.id;  // it runs now. The start screen knows that without asking
      if (more === 'held') this.step('Der PC gibt den vorigen Start noch frei …', 0.4);
      else if (more === 'launch') this.step(this.power ? 'Ich verbinde mich mit dem PC …' : this.running ? 'Zurück ins Spiel …' : 'Wird gestartet …', 0.55);
      else if (!again && !this.power) this.step('Verbindung steht, das Bild kommt gleich …', 0.8);
    } else if (what === 'playing') {
      this.running = true;
      this.show();
    } else if (what === 'second') {
      this.figures(more);
      this.minute(more);
      // Washed out colours have this reason nearly always, and nobody would look for it at the PC
      if (this.stream.seconds === 4 && this.stream.order.hdr && !more.hdr && !this.toldHdr) this.toldHdr = true, toast('HDR ist am PC gerade aus. Das Bild kommt darum ohne HDR.');
      // Any graphics card of the last years can do more. Its test at the PC has failed, and now the processor does the work
      if (this.stream.seconds === 4 && !this.stream.order.codec && Settings.all.codec !== 'h264' && !this.codecs.hevc && !this.codecs.av1 && !this.toldCodec) this.toldCodec = true, toast('Sunshine findet am PC gerade keine Grafikkarte für das Bild: höchstens 1440p, ohne HDR. Vielleicht hilft ein Neustart des PCs.');
      if (this.stream.seconds === 10) App.measure();
      const { packets, size, appends } = this.stream.sound.sum, begun = this.stream.seconds === 8;
      if (begun) Log.say(`Ton: ${packets} Pakete mit je ${size} Byte`);
      if ((begun && !appends || this.mended && this.stream.mute === 5) && !this.toldSound) this.toldSound = true, toast(!packets ? 'Vom PC kommt kein Ton. Hat er gerade ein Gerät für die Tonausgabe?'
        : `Der Fernseher nimmt den Ton nicht an. ${Settings.all.tone === 'stereo' ? 'Verlasse den Stream und starte ihn neu.' : 'Wähle im Menü unter „Bild und Ton“ Stereo.'}`);
    } else if (what === 'hidden') {
      const now = this.stream.summary();
      if (now) this.book(this.with(now));
    } else if (what === 'away') {
      return this.rest();
    } else if (what === 'gap') {
      this.notice({ lost: 'Verbindung unterbrochen …', empty: 'Der PC schickt gerade kein Bild …' }[more] || '');
    } else if (what === 'menu') {
      this.openMenu();
    } else if (what === 'numbers') {
      this.setNumbers(!this.numbers);
    } else if (what === 'leave') {
      if (!this.sending) this.leave();
    } else if (what === 'mouse') {
      toast(more ? 'Controller als Maus: linker Stick bewegt, A (PlayStation: Kreuz) klickt. START 1 Sekunde halten beendet es.' : 'Der Controller steuert wieder das Spiel.');
    }
  }

  // ---- what is on the screen ----

  begin(text, part, hint = 'Zurück bricht ab' + (this.power ? '' : '. Im Spiel: SELECT + START eine Sekunde halten öffnet das Menü.')) {
    this.hideMenu();
    if (!this.power) hushToast();  // how the game went can still be read while the PC gets its order
    this.notice('');
    this.numberBox && this.numberBox.remove();
    this.numberBox = null;
    document.body.classList.remove('streaming');
    const again = this.power === 'restart' || this.power === 'sent' && this.pc.offKind === '/r', url = Pictures.urls.get(this.pc.id + '/' + this.app.id);
    const sky = make('canvas', { class: 'sky seen', width: 48, height: 162 }), before = document.querySelector('.screen .stage'), x = before ? before.getBoundingClientRect().left : 0;
    Promise.resolve(url && wind(url)).then(colours => wake(sky, colours));
    // The chosen game and its wake stay. Beside them now stand the five lights of a race: the more are lit, the nearer is the start
    this.stepText = make('div', { class: 'step' }, text);
    this.lights = make('div', { class: 'lights' }, Array.from({ length: 5 }, () => make('i')));
    this.waiting = UI.show(make('div', { class: 'begin' }, make('div', { class: 'track' }, make('div', { class: 'car' }, cover(this.app.name, url)), this.lights), make('div', { class: 'stage' }, sky),
      make('div', { class: 'about' }, headline(this.power ? (again ? 'PC neu starten' : 'PC ausschalten') : this.app.name), this.stepText),
      make('div', { class: 'foot' }, make('div', { class: 'hint' }, hint))), { back: () => this.leave() });
    if (x) this.waiting.root.animate({ transform: [`translate3d(${x}px,0,0)`, 'none'] }, { duration: 180, easing: 'ease-out' });  // from its place in the row
    MenuPads.start();
    this.step(text, part);
  }

  step(text, part) {
    if (!this.stepText) return this.begin(text, part);  // the picture was already there, but so short that nothing counts
    const [, words, end] = /^(.*?)(\S+ ….*|\S*)$/s.exec(text);
    if (this.stepText) this.stepText.replaceChildren(words, make('span', null, end));  // the end stays on one line
    const now = Math.min(4, Math.ceil(part * 5 - 0.5));
    if (this.lights) [...this.lights.children].forEach((one, i) => (one.className = i < now ? 'past' : i === now ? 'lit' : ''));
  }

  // The picture is there: everything else goes away
  show() {
    Store.write('playing', { since: Date.now() });
    App.screenSaver(false);
    document.body.classList.add('streaming');
    this.surface = UI.show(make('div', { class: 'clear' }), {
      remote: true, back: () => this.openMenu(), key: name => {
        if (name === 'play') this.openMenu();
        else if (name === 'yellow') this.setNumbers(!this.numbers);
        return name !== 'back';
      },
    });
    this.stepText = this.lights = null;
    this.sending = false;
    MenuPads.stop();
    this.setNumbers(this.numbers);
    // Last time the connection broke between the command and its Enter: this closes the window it stands in
    if (this.pc.typing) {
      this.stream.input.press(0x1b);
      delete this.pc.typing;
      Pcs.save();
    }
    this.wakeGame();
    if (this.power) this.switchOff(2).catch(e => e instanceof Left || toast('Das hat nicht geklappt: ' + e.message, 'bad'));
  }

  notice(text) {
    if (this.noticeBox) this.noticeBox.remove();
    this.noticeBox = text ? make('div', { class: 'notice' }, text) : null;
    if (text) document.body.appendChild(this.noticeBox);
  }

  // Ten seconds are enough to read them. Then they go by themselves: nothing shall stand on an OLED all evening, and they cost the TV work
  setNumbers(on) {
    this.numbers = on;
    this.readings = 0;
    if (this.numberBox) this.numberBox.remove();
    this.numberBox = on ? make('div', { class: 'numbers' }, this.latest ? this.describe() : '…') : null;
    if (on) document.body.insertBefore(this.numberBox, this.noticeBox || null);  // a notice then stands below them
  }

  // The figures of two seconds. More often would only cost the TV work
  figures(second) {
    const [a, b] = [this.held, second];
    if (!a) return void (this.held = b);
    this.held = null;
    const both = name => a.picture[name] + b.picture[name], frames = both('frames') || 1, seconds = (a.time + b.time) / 1000;  // one look can come late
    const hosted = both('hostFrames'), watched = both('arriveBytes') * 8;
    this.latest = {
      // A picture that the PC sends again because nothing moves isn't a new one
      rate: (both('frames') - both('again')) / seconds, skipped: both('skipped') + a.hops + b.hops, mbits: both('kilobytes') * 8.192 / 1000 / seconds, lost: both('lost'), dropped: a.dropped + b.dropped,
      pcMs: hosted ? both('hostTenths') / hosted / 10 : 0, arriveMs: watched ? both('kilobytes') * 8.192 / frames * both('arriveUs') / watched : 0, waitMs: b.picture.waitUs / 1000,
      soundMs: b.sound.leadUs / 1000, repaired: both('repaired'), trip: Atomics.load(this.stream.link, LINK.TRIP), hdr: b.hdr,
    };
    if (this.numberBox) {
      this.stream.drew = true;
      if (!this.menu && ++this.readings > 5) this.setNumbers(false);
      else this.numberBox.textContent = this.describe();
    }
    if (this.menuLine) this.menuLine.textContent = this.shortly();
  }

  format(full) {
    return formatName(Object.assign({}, this.stream.order, { hdr: !!this.stream.hdr, full }));
  }

  describe() {
    const f = this.latest;
    return `${this.format(this.stream.order.fullRange)} · ${comma(f.mbits, 0)} Mbit/s\n` +
      `${f.rate < 2 ? 'Das Bild steht' : comma(f.rate) + ' Bilder/s'} · verloren ${f.lost} · vom PC ausgelassen ${f.skipped} · vom Fernseher ausgelassen ${f.dropped} · repariert ${f.repaired}\n` +
      `${f.pcMs ? `PC ${comma(f.pcMs)} ms · ` : ''}Weg höchstens ${f.trip} ms · ${f.arriveMs >= 0.05 ? `Bild kommt an in ${comma(f.arriveMs)} ms · ` : ''}Reserve Bild ${comma(f.waitMs, 0)} ms, Ton ${comma(f.soundMs, 0)} ms`;
  }

  // Two lines, and a third one for the last jerk: whoever opens the menu because of it reads where it came from
  shortly() {
    const f = this.latest, { order, hdr, jerk } = this.stream, ago = jerk ? Math.round((performance.now() - jerk.at) / 1000) : 99;
    return [this.format(), f && `${f.rate < 2 ? 'Das Bild steht' : comma(f.rate, 0) + ' Bilder/s'} · ${comma(f.mbits, 0)} Mbit/s${f.pcMs ? ` · PC ${comma(f.pcMs)} ms` : ''}`,
      ago < 30 ? `Ruckler vor ${Math.max(1, ago)} s: ${jerk.why}` : order.hdr && !hdr && 'HDR ist am PC aus'].filter(Boolean).join('\n');
  }

  // For the log: after 1, 2, 5 and 10 minutes, then every ten minutes
  minute(second) {
    const { picture, sound, dropped, shown } = second, all = this.sums = this.sums || { n: 0, minutes: 0 };
    const now = { frames: picture.frames, again: picture.again, lost: picture.lost, skipped: picture.skipped, packets: picture.packets, missing: picture.missing, kilobytes: picture.kilobytes, gap11: picture.gap11, gap21: picture.gap21, gap37: picture.gap37, gapMore: picture.gapMore,
      arriveBytes: picture.arriveBytes, arriveUs: picture.arriveUs, holdUs: picture.holdUs, appendUs: picture.appendUs, late: picture.late, hops: picture.hops, crowdedUs: picture.crowdedUs, asked: picture.asked, overtaken: picture.overtaken, moves: picture.guardMoves, replaced: sound.replaced, dry: sound.dry, dropped, shown,
      beats: picture.beats, beatTicks: picture.beatTicks, rows: picture.rows, slowRows: picture.slowRows, pictureUs: picture.workUs, soundUs: sound.workUs + sound.appendUs };
    for (const name in now) all[name] = (all[name] || 0) + now[name];
    for (const [name, value] of [['appendMaxUs', picture.appendMaxUs], ['hostMax', picture.hostMax], ['pictureLate', picture.sleptMaxUs], ['soundLate', sound.sleptMaxUs]]) all[name] = Math.max(all[name] || 0, value);
    all.behind = Math.min(second.behind, 'behind' in all ? all.behind : second.behind);  // the TV may tell its clock only now and then: the freshest reading counts
    if (++all.n % 60) return;
    const minutes = ++all.minutes, n = all.frames || 1, { picture: { words, rate }, report } = this.stream, tvRate = Atomics.load(words, rate) / 1e6;
    this.stream.report = '';  // the next minute may have none, with the menu open at the wrong moment
    if (minutes % 10 && ![1, 2, 5].includes(minutes)) return void (minutes < 10 && Log.keep());
    Log.say(`Minute ${minutes}: ${all.frames} Bilder, ${all.again} wiederholt, ${all.lost} verloren, PC ließ ${all.skipped} aus, TV ${all.dropped} (ungleiche Übergabe kostet ${comma(all.crowdedUs * this.stream.order.fps / n / 1000)} von 1000), zeigte ${all.shown}; Pakete fehlten ${gone(all)}${all.gap11 + all.gap21 + all.gap37 + all.gapMore ? ` (Lücken bis 11: ${all.gap11}, bis 21: ${all.gap21}, bis 37: ${all.gap37}, länger: ${all.gapMore})` : ''}, Vollbilder bestellt ${all.asked}${all.asked ? `, das letzte kam nach ${comma(picture.answerUs / 1000, 0)} ms` : ''}${all.overtaken ? `, doppelt oder überholt ${all.overtaken}` : ''}${all.moves ? `, Ausgabe ${all.moves}-mal verschoben` : ''}${picture.where & 3 ? `, sie folgt dem Fernseher (${picture.where & 3})` : ''}${picture.where > 3 ? ', seinen Takt zählt die App selbst' : ''}`);
    Log.say(`… ${comma(all.kilobytes * 8.192 / 1000 / all.n, 0)} Mbit/s, ${all.arriveUs ? `kamen mit ${comma(all.arriveBytes * 8 / all.arriveUs, 0)} an` : 'Tempo nicht gemessen'}, Weg höchstens ${Atomics.load(this.stream.link, LINK.TRIP)} ms, Takt ${comma(all.beats * 90000 / (all.beatTicks || 1), 2)} mit ${all.hops} Lücken, gehalten ${comma(all.holdUs / n / 1000)} ms, Reserve ${comma(picture.waitUs / 1000)} ms, ${picture.drift ? `Uhren ${comma(picture.drift / 10)} ppm auseinander, ` : ''}übergeben ${comma(all.appendUs / n / 1000, 2)} bis ${comma(all.appendMaxUs / 1000)} ms, zu spät ${all.late}, ` +
      `PC bis ${comma(all.hostMax / 10)} ms, Ton ${comma(sound.leadUs / 1000, 0)} ms, ersetzt ${all.replaced}, leer ${all.dry}, Arbeit Bild ${comma(all.pictureUs / 1000 / all.n)} und Ton ${comma(all.soundUs / 1000 / all.n)} ms/s, verschlafen Bild ${comma(all.pictureLate / 1000)} und Ton ${comma(all.soundLate / 1000)} ms, Controller höchstens ${Math.round(this.stream.input.longest)} ms nicht gelesen`);
    // What only the TV can tell: how often it changes its picture, how far its player is behind, what it says of our pictures, how long it takes for a
    // packet, and how many rows of 16 were slow (core/video.c)
    Log.say(`… Fernseher: Bildwechsel ${tvRate ? comma(tvRate, 3) : 'unbekannt'}, Uhr des Players ${comma(all.behind, 0)} ms zurück, gemeldete Bilder ${report || '?'}, Empfang ${comma((all.pictureUs - all.appendUs) / (all.packets || 1))} µs je Paket, ${comma(100 * all.slowRows / (all.rows || 1))} % der Reihen langsam`);
    this.stream.input.longest = 0;
    this.sums = { n: 0, minutes };
    Log.keep();
  }

  // ---- the menu over the picture ----

  openMenu(panel) {
    if (!this.surface || this.sending || !document.body.classList.contains('streaming')) return;
    if (this.menu && !panel) return this.closeMenu();
    this.hideMenu();
    this.stream.menu(true);
    MenuPads.start();
    const entry = (image, text, press, note) => make('button', { class: 'choice line', press }, icon(image), make('span', { class: 'words' }, text, note && make('small', null, note)));
    const input = this.stream.input, title = make('h2', null, panel ? { text: 'Text eingeben', keys: 'Tasten senden', power: 'PC ausschalten', format: 'Bild und Ton' }[panel] : this.app.name);
    const body = panel ? this[panel + 'Panel'](entry) : [
      entry('play', 'Weiter', () => this.closeMenu()),
      pick('Zahlen im Bild', 'Für zehn Sekunden', YES_NO, this.numbers, on => this.setNumbers(on), 'chart'),
      pick('Controller als Maus', '', YES_NO, input.mouse, on => input.setMouse(on), 'mouse'),
      entry('gear', 'Bild und Ton', () => this.openMenu('format')),
      entry('keyboard', 'Text eingeben', () => this.openMenu('text')),
      entry('keys', 'Tasten senden', () => this.openMenu('keys')),
      make('div', { class: 'gap' }),
      entry('leave', 'Stream verlassen', () => this.leave(), Pcs.isDesktop(this.pc, this.app) ? 'Was am PC offen ist, läuft dort weiter' : Settings.all.rest ? 'Das Spiel bleibt am PC offen und wird minimiert' : 'Das Spiel läuft am PC mit voller Last weiter'),
      entry('stop', Pcs.isDesktop(this.pc, this.app) ? 'Desktop beenden' : 'Spiel beenden', () => this.askToQuit()),
      entry('power', 'PC ausschalten', () => this.openMenu('power')),
    ];
    this.menuLine = panel ? null : make('div', { class: 'now' }, this.shortly());
    this.menu = UI.open(make('div', { class: 'menu' }, make('div', { class: 'rows slant' }, title, this.menuLine, ...body)), {
      ring: true, back: () => (panel ? this.openMain() : this.closeMenu()), key: name => name === 'play' && (this.closeMenu(), true),
    });
  }

  openMain() {
    this.hideMenu();
    this.openMenu();
  }

  hideMenu() {
    if (this.wish && Object.keys(this.wish).some(name => this.wish[name] !== Settings.all[name])) toast('Es bleibt, wie es war. Neue Werte gelten erst mit „Übernehmen“.');
    if (this.menu) UI.close(this.menu);
    this.menu = this.menuLine = this.wish = null;
  }

  closeMenu() {
    this.hideMenu();
    MenuPads.stop();
    if (this.stream && !this.gone) this.stream.menu(false);
  }

  // Other settings without leaving the game. They count from the moment the last line is pressed
  formatPanel(entry) {
    const wish = this.wish = Object.assign({}, Settings.all), set = name => value => {
      wish[name] = value;
      // The next press lets it count, but not the second half of a double one
      if (value !== Settings.all[name]) UI.select(apply), UI.top.since = performance.now();
    };
    const tones = Speakers.values().filter(([name]) => Speakers.usable(name));  // for the others somebody has to listen first
    const apply = entry('check', 'Übernehmen', () => {
      const changed = Object.keys(wish).filter(name => wish[name] !== Settings.all[name]);
      changed.forEach(name => Settings.set(name, wish[name]));
      this.closeMenu();
      if (changed.length) this.stream.end('change');
    }, 'Das Bild ist dafür kurz\u00a0weg. Das\u00a0Spiel\u00a0läuft\u00a0weiter');
    return [
      ...['mbits', 'size', 'fps', 'codec', 'hdr', 'full'].map(name => {
        const [title, values] = CHOICES[name];
        return pick(title, '', values, wish[name], set(name));
      }),
      tones.length > 1 && pick('Ton', '', tones, wish.tone, set('tone')),
      make('div', { class: 'gap' }),
      apply,
      pick(CHOICES.even[0], 'Wirkt sofort. Vergleiche in einem langsamen Schwenk', CHOICES.even[1], wish.even, how => (Settings.set('even', wish.even = how), this.stream.prefer(how))),
      this.stream.hdr && pick(CHOICES.light[0], 'Wirkt sofort. Vergleiche an einer hellen Lampe', CHOICES.light[1], wish.light, how => (Settings.set('light', wish.light = how), this.stream.lightUp(how)), '', true),
      entry('back', 'Zurück', () => this.openMain()),
    ];
  }

  textPanel() {
    const field = make('input', { class: 'choice field', type: 'text', placeholder: ' ', maxLength: 400, autocomplete: 'off', spellcheck: false });
    const send = enter => {
      // Digits go as keys: that is how the sign-in screen of Windows gets a PIN from every keyboard. The queue has room for 60 keys
      if (/^\d{1,40}$/.test(field.value)) for (const digit of field.value) this.stream.input.press(0x30 + +digit);
      else if (field.value) this.stream.input.type(field.value);
      if (enter) this.stream.input.press(0x0d);
      this.closeMenu();
    };
    field.press = () => (field.focus(), field.click());
    field.done = () => {
      field.blur();
      UI.select(first);
    };
    const first = button('Senden', () => send(false), { kind: 'main' });
    setTimeout(() => field.isConnected && field.press());
    return [make('div', { class: 'row well' }, field), first, button('Senden und Enter', () => send(true))];
  }

  keysPanel() {
    const WIN = 0x5b, ALT = 0xa4, CTRL = 0xa2, SHIFT = 0xa0;
    const one = (text, codes, wide) => button(text, () => {
      this.chord(codes);
      toast(text + ' gesendet');
    }, { kind: wide ? 'wide' : '' });
    const F = first => [0, 1, 2, 3].map(i => one('F' + (first + i), [0x6f + first + i]));
    return [
      [one('Esc', [0x1b]), one('Enter', [0x0d]), one('Tab', [0x09]), one('Leer', [0x20])],
      [one('Windows', [WIN]), one('Alt + Tab', [ALT, 0x09]), one('Win + D', [WIN, 0x44]), one('Win + G', [WIN, 0x47])],
      [one('Alt + Enter', [ALT, 0x0d], true), one('Win + Alt + B (HDR)', [WIN, ALT, 0x42], true)],
      [one('Alt + F4', [ALT, 0x73], true), one('Strg + Umschalt + Esc', [CTRL, SHIFT, 0x1b], true)],
      F(1), F(5), F(9),
    ].map(keys => make('div', { class: 'row keys' }, keys));
  }

  // Presses several keys together, the way a person does it
  chord(codes) {
    const { input } = this.stream, flags = { 0xa0: 1, 0xa1: 1, 0xa2: 2, 0xa3: 2, 0xa4: 4, 0xa5: 4, 0x5b: 8, 0x5c: 8 };
    let held = 0;
    for (const code of codes) held |= flags[code] || 0, input.send(KEYBOARD, keyboardKey(code, held, true));
    for (const code of codes.slice().reverse()) held &= ~(flags[code] || 0), input.send(KEYBOARD, keyboardKey(code, held, false));
  }

  // ---- a game that rests ----

  // Minimized, most games draw nothing or much less. So whoever only leaves the stream gives the PC a rest as well: with Win + D, like a person
  // there. Only if the PC has confirmed these keys the app believes it, and presses them once more at the return
  async rest() {
    const { pc, app, stream } = this;
    if (!Settings.all.rest || pc.rests === app.id || this.power || this.quits || !stream || !stream.playing || stream.over || Pcs.isDesktop(pc, app)) return;
    stream.menu(true);  // nothing else may type meanwhile, also if somebody closes the menu now
    this.chord([0x5b, 0x44]);
    pc.rests = app.id;
    Pcs.save();
    for (const since = performance.now(); !stream.input.arrived(); await pause(10)) {
      if (!stream.over && performance.now() - since < 1000) continue;
      delete pc.rests;  // no answer, or the stream has ended before it
      return Pcs.save();
    }
    Log.say('Das Spiel ist minimiert: Win + D');
    await pause(50);  // newer versions of Sunshine forget at the end of a stream what they haven't pressed yet
  }

  wakeGame() {
    const { pc } = this;
    if (!pc.rests || this.power) return;
    if (pc.rests === this.app.id) this.chord([0x5b, 0x44]), Log.say('Das Spiel kommt wieder nach vorn: Win + D');
    delete pc.rests;
    Pcs.save();
  }

  powerPanel(entry) {
    const off = kind => () => {
      this.power = kind;
      this.closeMenu();
      this.switchOff(0).catch(() => {});
    };
    return [
      make('div', { class: 'now' }, `${Pcs.isDesktop(this.pc, this.app) ? 'Nach' : 'Das Spiel wird beendet, und nach'} ${comma(SHUTDOWN_AFTER / 60)} Minuten geht der PC aus. Lass den Fernseher an, bis die Startseite wieder da ist.`),
      entry('back', 'Zurück', () => this.openMain()),
      entry('power', 'Ausschalten', off('shutdown'), 'Nicht gespeicherter Fortschritt geht verloren'),
      entry('again', 'Neu starten', off('restart')),
    ];
  }

  async askToQuit() {
    const yes = await question(`${this.app.name} beenden?`, endsWith(this.pc, this.app), [['Weiterspielen', false], ['Beenden', true, 'danger']]);
    if (!yes) return;
    this.quits = true;
    this.leave();
  }

  // Types the command into the field "Run" of Windows. As text it arrives the same with every keyboard. It waits at the PC, and
  // meanwhile the game ends here in the usual way: so Sunshine still gives the screen its usual settings back
  async switchOff(countdown) {
    const { stream } = this, how = this.power === 'restart' ? '/r' : '/s';
    const rest = async ms => {
      await this.wait(Promise.race([pause(ms), stream.ended]));
      if (stream.over) throw new Left();  // nothing arrives at the PC any more
    };
    // Every step has to arrive before the next one: without the network they would all come at once later, or never. Whatever breaks the
    // connection before the PC has confirmed Enter: the app connects again and begins anew. A second command does no harm. A dead connection
    // ends by itself after ten seconds. Should one stand on and never confirm anything, the app gives up, and doesn't claim that the PC goes off
    const calm = async ms => {
      for (const since = performance.now(); !stream.input.arrived(); await rest(50)) {
        if (performance.now() - since < 20000) continue;
        Log.say('Ausschalten: keine Bestätigung vom PC');
        this.leave();
        this.message = this.unsent('Der PC hat den Befehl nicht bestätigt. Er bleibt an.');
        throw new Left();
      }
      await rest(ms);
    };
    this.sending = true;
    stream.menu(true);  // nothing else may type meanwhile
    MenuPads.start();   // for "back" on the controller
    for (let left = countdown; left > 0; left--) {
      this.notice(`In ${left} s bekommt der PC den Befehl. Lass den Fernseher an, bis die Startseite wieder da ist. Zurück bricht ab.`);
      this.surface.back = () => {
        this.message = this.unsent('Abgebrochen. Der PC bleibt an.');
        this.leave();
      };
      await calm(1000);
    }
    this.surface.back = null;  // half a command would stay on the screen of the PC
    this.notice('Der PC bekommt den Befehl. Lass den Fernseher noch an …');
    await calm(300);
    this.pc.typing = true;
    Pcs.save();
    this.chord([0x5b, 0x52]);
    Log.say('Ausschalten: Win + R');
    await calm(2000);
    stream.input.type(`cmd /c timeout /t ${SHUTDOWN_AFTER} /nobreak >nul & shutdown ${how} /t 0`);
    await calm(500);
    stream.input.press(0x0d);
    Log.say('Ausschalten: Befehl und Enter');
    Object.assign(this.pc, { offUntil: Date.now() + (SHUTDOWN_AFTER + 30) * 1000, offKind: how, unsure: true });
    Pcs.save();
    await calm(0);
    delete this.pc.unsure;
    this.power = 'sent';
    this.quits = true;
    this.message = `Der PC hat den Befehl. In 1,5 Minuten sollte er ${how === '/r' ? 'neu starten' : 'ausgehen'}.`;  // nobody tells whether Windows does it
    await calm(1000);  // Windows has to begin with it before the game ends
    delete this.pc.typing;
    Pcs.save();
    this.leave();
  }

  // ---- afterwards ----

  async quit() {
    const layer = this.begin(`${this.app.name} wird beendet …`, 0.6, '');
    this.waiting.back = null;
    const begun = performance.now();
    try {
      const over = await this.ask('quit');
      if (over) App.state.game = 0;
      Log.say(`Beenden nach ${Math.round(performance.now() - begun)} ms: ${over ? 'nichts läuft mehr' : 'es läuft noch etwas'}`);
      this.message = this.message || (over ? `Sunshine hat ${this.app.name} beendet.` : 'Am PC läuft noch etwas.');
    } catch (e) {
      Log.say('Beenden: ' + e.message);
      this.message = this.message || 'Der PC hat das Beenden nicht bestätigt.';
    }
    return layer;
  }

  cleanUp() {
    this.hideMenu();
    this.notice('');
    if (this.numberBox) this.numberBox.remove();
    document.body.classList.remove('streaming');
    App.screenSaver(true);
    MenuPads.start();
  }
}
