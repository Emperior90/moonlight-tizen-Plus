// Faults that reviews of the app have found, as lasting tests.   [CHROME=…] [APP=web folder] node cases.js [NAME …]
// `frozen` runs only by its name: it stops the processes of its own browser for a while, as the TV does with an app that is left
const { execSync } = require('child_process');
const mine = () => {
  const all = execSync('ps -eo pid,ppid,args', { maxBuffer: 1 << 26 }).toString().split('\n').slice(1).map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean).map(m => ({ pid: +m[1], ppid: +m[2], args: m[3] }));
  const of = new Map(all.map(p => [p.pid, p])), under = p => { for (let q = p; q; q = of.get(q.ppid)) if (q.pid === process.pid) return true; return false; };
  return all.filter(p => /--type=renderer/.test(p.args) && under(p)).map(p => p.pid);
};
const tracks = t => t.do(() => sim.log.filter(l => / track /.test(l)).map(l => (/av01.\d.\d\dM.\d\d|hev1.\d|avc1/.exec(l) || ['?'])[0]).join(' '));
const starts = t => t.do(() => sim.log.filter(l => /ask launch/.test(l)).map(l => (/resume/.test(l) ? 'resume' : 'launch')).join(' '));
// Two helpers: an interruption, until the stream with this number plays; and of which earlier worker each one of a kind has its memory (its
// own number: a new one), and whether it hears that it was used
const memories = t => [
  n => t.do(() => sim.say({ kind: 'end', reason: 'gone', code: 0 })).then(() => t.until(`sim.streams === ${n} && document.body.classList.contains('streaming')`, 20000)),
  file => t.do(file => { const all = sim.memories.filter(one => one.file === file); return all.map(one => all.findIndex(other => other.memory === one.memory) + (one.used ? ' used' : '')).join(', '); }, file)];
const like400 = t => t.do(() => { sim.host = (task, { resume }) => task === 'launch' && !resume && sim.info.game ? [30, 0, 'pc-400', 'An app is already running on this host'] : null; });
const press = (t, name) => t.do(name => { [...document.querySelectorAll('.choice')].find(one => one.innerText.trim() === name).press(); }, name);
// The keys that went to the PC since the last look: +5b pressed, -5b released
const keysSent = t => t.do(() => sent.splice(0).filter(b => b[5] === 3 || b[5] === 4).map(b => (b[5] === 3 ? '+' : '-') + b[10].toString(16)).join(' '));
const WIN_D = '+5b +44 -44 -5b', WIN_R = '+5b +52 -52 -5b +d -d';
// Until nothing moves any more
const still = async t => { while (await t.do(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(document.getAnimations().some(a => a.playState === 'running'))))))); };
// The clock of the TV can be put forward; and somebody switches the PC off in the stream, until the start screen is back
const clock = t => t.do(() => { const real = Date.now; window.ahead = 0; Date.now = () => real.call(Date) + ahead; });
const jump = (t, ms) => t.do(ms => { ahead += ms; }, ms);
const switchedOff = async t => { await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(300); await t.do(() => { Play.now.power = 'shutdown'; Play.now.switchOff(0).catch(() => {}); }); await t.until(() => !Play.now && document.querySelector('.shelf'), 15000); await t.wait(400); };
// The start screen with these games, and which one it shows: its slice, the words beside it and the line between them belong together
const games = (t, names, running) => t.do(({ names, running }) => { Pcs.active.apps = names.map((name, i) => ({ id: 20 + i, name, hdr: true })); sim.info.game = running ? 20 + names.indexOf(running) : 0; return App.watching(); }, { names, running }).then(() => still(t));
const shows = t => t.do(() => {
  const words = e => e.textContent.trim().replace(/\s+/g, ' '), on = document.querySelector('.choice.on'), wide = document.querySelector('.tile.wide'), edge = document.querySelector('.edge').getBoundingClientRect(), name = words(wide.querySelector('.name'));
  return { at: words(on.matches('.tile') ? on.querySelector('.name') : on), game: name, go: words(document.querySelector('.about .go')), line: words(document.querySelector('.state')),
    fits: words(document.querySelector('.about h1')) === name && Math.abs(edge.left + 14 - wide.getBoundingClientRect().left) < 2 && /255, 98, 0/.test(getComputedStyle(document.querySelector('.edge')).backgroundColor) === on.matches('.tile') };
});
// The share of light dots at the place of an element, where something else may lie over it, or at any place
const light = async (t, selector) => {
  const clip = typeof selector === 'object' ? selector : await t.do(selector => { const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect(); return { x, y, width, height }; }, selector), shot = (await t.page.screenshot({ clip })).toString('base64');
  return t.do(async shot => { const image = new Image(); image.src = 'data:image/png;base64,' + shot; await image.decode(); const c = document.createElement('canvas'); c.width = image.width; c.height = image.height; const b = c.getContext('2d'); b.drawImage(image, 0, 0); const dots = b.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < dots.length; i += 4) n += dots[i] > 150; return n * 4 / dots.length; }, shot);
};
// The colour at the left edge of what a text field stands on: it tells whether the field is chosen
const edge = (t, what) => t.do(what => getComputedStyle(document.querySelector(what), '::before').borderLeftColor, what);
// The page for a typed address, whose PC the page itself can't read
const typed = async (t, how) => {
  await t.until(() => App.host); await t.wait(700);
  await t.do(how => {
    Pcs.all = []; App.ownAddress = () => '192.168.1.5'; window.fetch = () => (window.asked++, Promise.reject(new TypeError('Failed to fetch'))); window.pairs = [];
    const real = App.host.ask.bind(App.host); App.host.ask = (task, more) => (task === 'pair' && pairs.push(more.pin), real(task, more));
    sim.host = task => (task === 'info' ? (how ? [600, 0, how] : [1500, { id: 'new', name: 'Rechner', https: 47984 }]) : task === 'pair' ? [60000, 0, 'silent'] : null);
    welcome();
  }, how);
  await t.wait(200); await press(t, 'Adresse oder Name eingeben'); await t.wait(100); await t.do(() => { document.querySelector('.field').value = '192.168.1.20'; });
};
// The page once more, but its modules only come with `letLoad()`
const unloaded = async (t, before) => {
  await t.page.addInitScript(() => { const gate = new Promise(done => (window.letLoad = done)), real = WebAssembly.compile; WebAssembly.compile = async bytes => (await gate, real.call(WebAssembly, bytes)); });
  if (before) await t.page.addInitScript(before);
  await t.page.reload(); await t.wait(900);
};
const cases = {
  async formatFirst(t) {
    await like400(t); await t.do(() => { sim.tv.refuse = 'av01'; }); await t.play();
    const there = await t.until(() => document.body.classList.contains('streaming'), 9000);
    t.expect('refused from the first picture on: HEVC within nine seconds', there && await tracks(t) === 'av01.0.13M.10 hev1.2', [there, await tracks(t)]);
    t.expect('… and the second start goes back into the running game', await starts(t) === 'launch resume', await starts(t));
  },
  async formatAll(t) {
    await like400(t); await t.do(() => { sim.tv.refuse = true; Settings.set('fps', 120); }); await t.play();
    const said = await t.until(() => /nimmt dieses Bildformat nicht an/.test(document.body.innerText), 42000), { text } = await t.screen();
    t.expect('refuses everything: all five formats, then the right words', said && (await tracks(t)).split(' ').length === 5 && /„Bild“ 60 Bilder pro Sekunde, einen anderen Codec oder/.test(text), [text, await tracks(t)]);
  },
  // It ignores every picture because of the number it bears. No other format would change that, but a new player does
  async numberWrong(t) {
    await like400(t); await t.do(() => { sim.tv.refuse = true; sim.tv.words = 'AppendIgnoredError: wrong session_id'; }); await t.play();
    const again = await t.until(() => sim.streams === 2, 9000); await t.do(() => { sim.tv.refuse = false; }); const there = await t.until(() => document.body.classList.contains('streaming'), 9000);
    t.expect('refused for the number of the session: a new player gets the same format', again && there && await tracks(t) === 'av01.0.13M.10 av01.0.13M.10', [again, there, await tracks(t)]);
  },
  // … and a TV that uses the same words for a format it doesn't like isn't asked for ever
  async numberOrFormat(t) {
    await like400(t); await t.do(() => { sim.tv.refuse = 'av01'; sim.tv.words = 'AppendIgnoredError: wrong session_id'; }); await t.play();
    const there = await t.until(() => sim.streams === 3 && document.body.classList.contains('streaming'), 16000);
    t.expect('the same words a second time: HEVC', there && /^av01\S+ av01\S+ h\S+$/.test(await tracks(t)), [there, await tracks(t)]);
  },
  // H.264 is the last resort, but somebody can wish for it. Then the others still come after it
  async formatWished(t) {
    await like400(t); await t.do(() => { sim.tv.refuse = 'avc1'; Settings.set('codec', 'h264'); }); await t.play();
    const there = await t.until(() => document.body.classList.contains('streaming'), 9000), all = await tracks(t);
    t.expect('H.264 was wished, and the TV refuses it: the next best takes its place', there && /^avc1\S* av01\S+$/.test(all), [there, all, (await t.screen()).text]);
  },
  // The TV refuses every format before the start: more tries wouldn't change that
  async formatNone(t) {
    await like400(t); await t.do(() => { tizentvwasm.ElementaryMediaStreamSource.prototype.addVideoTrack = () => { sim.tried = (sim.tried || 0) + 1; throw Object.assign(new Error('no'), { name: 'NotSupportedError' }); }; }); await t.play();
    const said = await t.until(() => /nimmt dieses Bildformat nicht an/.test(document.body.innerText), 5000);
    t.expect('refuses every format before the start: the words about it come at once, and the PC starts nothing', said && await t.do(() => sim.tried > 4 && !sim.info.game && !sim.streams && /refused: NotSupportedError no/.test(document.body.innerText)), await t.do(() => [sim.tried, sim.info.game, sim.streams, document.body.innerText.slice(0, 200)]));
  },
  // The PC only names H.264, the TV refuses that, and the PC doesn't have what is tried after it
  async lastWords(t) {
    await t.do(() => {
      Settings.set('codec', 'h264'); sim.tv.refuse = 'avc1';
      sim.host = (task, { resume }) => (task === 'info' ? [10, { id: 'x', name: 'PC', mac: '00:11:22:33:44:55', https: 47984, game: sim.info.game, paired: true, codecs: { h264: true } }] : task === 'launch' && !resume && sim.info.game ? [30, 0, 'pc-400', 'An app is already running on this host'] : null);
      const real = Worker.prototype.control; Worker.prototype.control = function (job) { if (!Play.now.stream.order.codec) return real.call(this, job); sim.streams++; Play.now.pc.heldUntil = 0; this.say({ kind: 'error', step: 'SETUP', reason: 'codec', text: 'SETUP: codec' }, 60); };
    });
    await t.play(); const said = await t.until(() => /nimmt dieses Bildformat nicht an/.test(document.body.innerText), 20000), text = await t.do(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400));
    t.expect('what the TV said about its refusal stays, also if the PC doesn’t have the formats after it', said && /AppendInvalidVideoParametersError: is unsupported/.test(text) && /^avc1 av01\S+ hev1\S+$/.test(await tracks(t)), [text, await tracks(t)]);
  },
  // The PC has neither AV1 nor HEVC, and tells it only when the stream begins: then H.264 is next, not the other one of the two
  async onlyH264(t) {
    await t.do(() => {
      window.said = []; const real = toast, begin = Worker.prototype.control; toast = (...all) => (said.push(all[0]), real(...all));
      Worker.prototype.control = function (job) { if (!Play.now.stream.order.codec) return begin.call(this, job); sim.streams++; Play.now.pc.heldUntil = 0; this.say({ kind: 'error', step: 'SETUP', reason: 'codecs', text: 'SETUP: codecs' }, 60); };
    });
    await t.play(); const there = await t.until(() => document.body.classList.contains('streaming') && Play.now.stream.playing, 9000), tried = await tracks(t); t.expect('the PC has neither AV1 nor HEVC: the next try is H.264', there && /^av01\S+ avc1$/.test(tried), [there, tried]);
    // Known before, it is worth a word for somebody who didn't wish for it
    const words = []; await t.do(() => { sim.host = task => (task === 'info' ? [10, { id: 'x', name: 'PC', mac: '00:11:22:33:44:55', https: 47984, game: sim.info.game, paired: true, codecs: { h264: true } }] : null); });
    for (const codec of ['h264', 'auto']) { await t.do(codec => { void Play.now.leave(); Settings.set('codec', codec); }, codec); await t.until(() => !Play.now); await t.do(() => { said.length = 0; }); await t.play(); await t.until(() => Play.now && Play.now.stream && Play.now.stream.seconds >= 6, 15000); words.push(await t.do(() => said.filter(text => /keine Grafikkarte für das Bild: höchstens 1440p, ohne HDR/.test(text)).length)); }
    t.expect('… and the app says why the picture is no better, once, but not to somebody who has chosen H.264', words.join() === '0,1', words);
  },
  // … but not beyond a change of the settings: then something else was wished
  async oldWords(t) {
    await t.do(() => { Settings.set('codec', 'h264'); sim.tv.refuse = 'avc1'; }); await t.play(); const plays = await t.until(() => document.body.classList.contains('streaming') && Play.now.stream.playing, 20000), kept = await t.do(() => Play.now.words);
    await t.do(() => { tizentvwasm.ElementaryMediaStreamSource.prototype.addVideoTrack = () => { throw Object.assign(new Error('no'), { name: 'NotSupportedError' }); }; Settings.set('codec', 'auto'); Play.now.stream.end('change'); });
    const said = await t.until(() => /nimmt dieses Bildformat nicht an/.test(document.body.innerText), 15000), text = await t.do(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400));
    t.expect('what the TV said about a format isn’t repeated after a change of the settings', plays && /is unsupported/.test(kept) && said && !/is unsupported/.test(text), [plays, kept, text]);
  },
  // The TV takes no sound any more, for no reason that anybody could see. A new player gets one try. If it takes none either, the game goes on, and words say why it is silent
  async mute(t) {
    await t.do(() => Settings.set('tone', '5.1')); await t.play(); await t.wait(1500); await t.do(() => { sim.tv.mute = true; });
    const again = await t.until(() => sim.streams === 2 && document.body.classList.contains('streaming'), 12000), log = await t.do(() => Log.lines.filter(line => /Stream zu Ende/.test(line[1])).map(line => line[1]).join('|')); await t.wait(1000); const early = await t.toast();
    const told = await t.until(() => /nimmt den Ton nicht an\. Wähle im Menü unter „Bild und Ton“ Stereo/.test(sim.toast()), 9000); await t.wait(1500);
    t.expect('the TV takes no sound any more: one new player, then words that say what helps, and the game goes on', again && /player Der Fernseher nahm keinen Ton mehr an/.test(log) && !/nimmt den Ton/.test(early) && told && await t.do(() => sim.streams === 2 && performance.now() - sim.takenAt < 200), [again, log, early, told, await t.do(() => sim.streams)]);
    const words = await t.do(() => { const one = text => /Einstellungen unter (.*)$/.exec(troubleOf.player(text).help[0])[1], first = ['Der Ton blieb stehen', 'Der Fernseher nahm keinen Ton mehr an', 'sound track: sourceerror', 'Das Bild blieb stehen', 'picture track: sourceerror'].map(one); Settings.set('tone', 'stereo'); return [...first, one('Der Ton blieb stehen')]; });
    t.expect('… and if a player gives up for good because of the sound, nobody is sent to the codec of the picture', words.join('|') === ['„Ton“ Stereo wählen.', '„Ton“ Stereo wählen.', '„Ton“ Stereo wählen.', '„Bild“ einen anderen Codec wählen.', '„Bild“ einen anderen Codec wählen.', '„Erweitert“ mehr „Reserve beim Ton“ wählen.'].join('|'), words);
    // Each new player takes the sound for a while and then no more. One more try, and that has to do: whoever plays wants no picture that breaks off all the time
    await t.do(() => { sim.tv.mute = false; void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(400); await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(1500);
    const breaks = async () => { await t.do(() => { sim.tv.mute = true; }); const more = await t.until(() => sim.streams === 4 || /nimmt den Ton nicht an/.test(sim.toast()), 9000); await t.do(() => { sim.tv.mute = false; }); await t.wait(1500); return more && [await t.do(() => sim.streams), /nimmt den Ton nicht an\. Verlasse den Stream/.test(await t.toast()), await t.do(() => performance.now() - sim.takenAt < 200)].join(); };
    await t.do(() => { sim.streams = 3; }); const one = await breaks(), two = await t.do(() => { sim.streams = 3; }) || await breaks();
    t.expect('it takes the sound for a while each time: a new player only once in a game, then words', one === '4,false,true' && two === '3,true,true', [one, two]);
  },
  // The TV closes its tracks for a moment, and doesn't tell all of it. What it takes afterwards has to be seen, not told
  async openUntold(t) {
    await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.do(() => sim.blink(['closed'])); await t.wait(5500);
    const taken = () => t.do(() => { const s = Play.now && Play.now.stream; return [sim.streams, !!(s && !s.over) && performance.now() - sim.takenAt < 200]; }), first = await taken();
    t.expect('the player says that its track closed, but not that it is open again: the stream goes on', String(first) === '1,true', first);
    await t.do(() => { const p = sim.players[0]; p.openAll = () => { p.readyState = 'open'; }; sim.hide(true); }); await t.wait(1500); await t.do(() => sim.hide(false)); await t.wait(5500); const second = await taken();
    t.expect('… also after a look into another app', String(second) === '1,true', second);
    await t.do(() => { const p = sim.players[0]; p.openAll = () => {}; sim.hide(true); }); await t.wait(500); await t.do(() => sim.hide(false));
    // … once without the worker of the picture, once with it, but nothing was ever handed over: then the time of that is that of the start
    const early = t.do(async () => {
      const ends = [], watch = more => Object.assign(Object.create(Stream.prototype), { shut: 'sourceclosed', end: (...why) => ends.push(why.join(' ')) }, more).expectPlayer();
      watch({ picture: null }); watch({ picture: { words: new Int32Array(new SharedArrayBuffer(800)), at: 0 }, zero: performance.now() + 3500 }); await new Promise(done => setTimeout(done, 4300)); return ends.join();
    });
    t.expect('… but one that stays closed is replaced', await t.until(() => sim.streams === 2, 9000) && await t.do(() => Log.lines.some(line => /Stream zu Ende: player Der Player kam nicht zurück/.test(line[1]))), await taken());
    t.expect('… also if that happens before the first picture', await early === 'player Der Player kam nicht zurück,player Der Player kam nicht zurück', await early);
    // The clocks of the page and of a worker may be a fraction of a millisecond apart
    const ages = await t.do(() => { const s = Object.assign(Object.create(Stream.prototype), { zero: performance.now() - 5000, picture: { words: new Int32Array(new SharedArrayBuffer(800)), at: 0 } }), at = PICTURE.indexOf('gaveAt'); return [-0.9, 40].map(ms => (s.picture.words[at] = (performance.now() - s.zero - ms) * 100, s.sinceGiven())); });
    t.expect('the time since the last picture, also if the clock of the worker is ahead', ages[0] < 1 && ages[0] > -1 && ages[1] >= 39.9 && ages[1] < 45, ages);
  },
  async numberUntold(t) {
    await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.do(() => sim.blink([], { number: true })); await t.wait(8000);
    const now = () => t.do(() => { const s = Play.now && Play.now.stream; return [sim.streams, !!(s && !s.over) && performance.now() - sim.takenAt < 200, performance.now() - sim.heardAt < 200, sim.log.filter(line => / track /.test(line)).length]; }), after = await now();
    t.expect('tracks with a new number that nobody told: the stream goes on with picture and sound, and the format isn’t given up', String(after) === '1,true,true,1', after);
    const alone = {}; for (const kind of ['a', 'v']) await t.do(kind => { sim.players[0].tracks.find(one => one.kind === kind).sessionId++; }, kind), await t.wait(1500), alone[kind] = String(await now());
    t.expect('… also if it is only the track of the sound, or only that of the picture', alone.a === '1,true,true,1' && alone.v === '1,true,true,1', alone);
    await t.do(() => sim.blink([], { number: -1 })); await t.wait(4000); const less = await now(); t.expect('… and if the new number is a smaller one', String(less) === '1,true,true,1', less);
  },
  // The TV tells the new number, but whoever asks the track gets the one before it. A picture that it refuses while the track is closed makes the page ask
  async numberTold(t) {
    await t.play(); await t.until(() => document.body.classList.contains('streaming') && Play.now.stream.playing); const seen = [];
    await t.do(() => sim.players[0].tracks.forEach(track => { let id = track.sessionId, old = id; Object.defineProperty(track, 'sessionId', { get: () => (/renumber/.test(new Error().stack) ? old : id), set: v => { old = id; id = v; } }); }));
    for (let time = 0; time < 2; time++) {
      await t.do(() => { const s = Play.now.stream, { second } = s; s.second = () => { delete s.second; second.call(s); sim.blink(['closed', 'number', 'open'], { number: true }); }; }); await t.wait(3500);
      seen.push(await t.do(() => { const s = Play.now && Play.now.stream; return [sim.streams, !!(s && !s.over) && performance.now() - sim.takenAt < 200, performance.now() - sim.heardAt < 200].join(); }));
    }
    t.expect('a number that the TV has told isn’t replaced by an old one that the track still shows, also the second time', seen.join(' ') === '1,true,true 1,true,true', seen);
    // It refuses pictures for two seconds, whatever number they have. That says nothing about the number of the sound, and even that of the picture may be right
    await t.do(() => { sim.tv.refuse = true; }); await t.until(() => Play.now.stream.refusals === 2, 5000); await t.do(() => { sim.tv.refuse = false; }); await t.wait(2600); const after = await t.do(() => [sim.streams, performance.now() - sim.takenAt < 200, performance.now() - sim.heardAt < 200].join());
    t.expect('… and if the player refuses pictures for another reason, both go on when that is over', after === '1,true,true', after);
    await t.do(() => Object.defineProperty(sim.players[0].tracks.find(one => one.kind === 'a'), 'sessionId', { get: () => 1 })); await t.wait(3500);
    const less = await t.do(() => [sim.streams, performance.now() - sim.takenAt < 200, performance.now() - sim.heardAt < 200].join());
    t.expect('… and a smaller number that only the sound got without a word is found as well', less === '1,true,true', less);
    // The sound goes, and only the picture has a number that nobody told: what helps it must not touch the sound
    await t.do(() => { const picture = sim.players[0].tracks.find(one => one.kind === 'v'), id = picture.sessionId - 1; delete picture.sessionId; picture.sessionId = id; }); await t.wait(4500);
    const other = await t.do(() => { const s = Play.now && Play.now.stream; return [sim.streams, !!(s && !s.over) && performance.now() - sim.takenAt < 200, performance.now() - sim.heardAt < 200].join(); });
    t.expect('… and a new number for the picture leaves the sound alone', other === '1,true,true', other);
  },
  async darkAfterwards(t) {
    const ends = () => t.do(() => Log.lines.filter(line => /Stream zu Ende/.test(line[1])).map(line => line[1])), stands = n => t.until(n => Log.lines.filter(line => /Stream zu Ende: player Das Bild blieb stehen/.test(line[1])).length === n, 9000, n);
    await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(7500);
    // The break falls in such a way that a second with few pictures comes before those without any on the screen
    await t.do(() => { const s = Play.now.stream, { second } = s; s.second = () => { delete s.second; second.call(s); setTimeout(() => { sim.blink([]); sim.tv.black = true; }, 700); }; }); const first = await stands(1); await t.do(() => { sim.tv.black = false; });
    t.expect('the player takes pictures after a break, but shows none: it is replaced', first, await ends());
    await t.until(() => sim.streams === 2 && document.body.classList.contains('streaming')); await t.wait(7500);
    await t.do(() => sim.hide(true)); await t.wait(1000); await t.do(() => { sim.tv.black = true; sim.hide(false); }); await t.wait(5000); const early = (await ends()).length, second = await stands(2); await t.do(() => { sim.tv.black = false; });
    t.expect('… also after a look into another app, but there it gets three seconds more', early === 1 && second, [early, await ends()]);
    // What stood before that look says nothing about the new start behind it
    await t.until(() => sim.streams === 3 && document.body.classList.contains('streaming')); await t.wait(7500);
    await t.do(() => { sim.tv.black = true; }); const stood = await t.until(() => Play.now.stream.still === 3, 6000); await t.do(() => sim.hide(true)); await t.wait(700); await t.do(() => sim.hide(false)); await t.wait(5400); await t.do(() => { sim.tv.black = false; }); await t.wait(1500);
    t.expect('… and it gets all of them, also if the picture stood for a moment before', stood && (await ends()).length === 2, [stood, await ends()]);
  },
  // Second by second, with what the TV has counted and how many pictures it got: when does the watch take the picture for one that stands?
  async standsStill(t) {
    await t.play(); await t.wait(1200);
    const seen = await t.do(() => {
      const s = Play.now.stream, tv = sim.players[sim.players.length - 1], at = name => s.picture.at + PICTURE.indexOf(name), real = s.end; let shown = 1000; s.end = (why, text) => { s.stood = why + ' ' + text; };
      // each entry: how many seconds, pictures that the TV counts in each, pictures that it gets, pictures that it refuses, does its track count as closed? Pictures that it
      // counts as left out, does it refuse the sound? Is the menu over the game open?
      return Object.fromEntries(Object.entries({
        'counts every sixth second': Array.from({ length: 60 }, (_, i) => [1, i % 6 ? 0 : 360, 60]), 'six seconds, then it stands': [[6, 60, 60], [4, 0, 60]], 'five seconds are too few': [[5, 60, 60], [20, 0, 60]],
        'three seconds': [[9, 60, 60], [3, 0, 60], [1, 1, 60], [3, 0, 60]], 'a gap before it stands': [[9, 60, 60], [1, 0, 20], [4, 0, 60]], 'few pictures': [[9, 60, 60], [12, 0, 25]], 'never counts': [[30, 0, 60]],
        'one picture per second, and refusals': [[9, 60, 60], [20, 1, 1, 1]], 'refuses one now and then': [[9, 60, 60], [30, 59, 50, 1]], 'few in a bad Wi-Fi': [[9, 60, 60], [30, 9, 9]], 'a film, and refuses one': [[9, 60, 60], [30, 23, 23, 1]],
        'counts every fifth second, a film first': Array.from({ length: 70 }, (_, i) => [1, i % 5 ? 0 : i < 40 ? 150 : 300, i < 40 ? 30 : 60]),
        'closed, a film, shows nothing': [[9, 25, 25], [4, 0, 25, 0, 1]], 'closed, just begun, shows nothing': [[2, 60, 60], [4, 0, 60, 0, 1]], 'closed, shows them': [[2, 25, 25], [20, 25, 25, 0, 1]], 'closed, never counts': [[20, 0, 60, 0, 1]], 'closed, takes nothing': [[9, 60, 60], [6, 0, 0, 0, 1]],
        'leaves out all it takes': [[9, 60, 60], [10, 60, 60, 0, 0, 60]], 'leaves out all for seven seconds': [[9, 60, 60], [7, 60, 60, 0, 0, 60], [9, 60, 60]], 'leaves out most': [[9, 60, 60], [20, 60, 60, 0, 0, 58]], 'counts all as left out': [[30, 60, 60, 0, 0, 60]], 'closed, counts all as left out': [[30, 60, 60, 0, 1, 60]],
        'shows every second one and counts the others apart': [[30, 60, 120, 0, 0, 60]], 'all at once, two seconds late': [[9, 60, 60], [2, 0, 60], [1, 180, 60, 0, 0, 180], [9, 60, 60]],
        'leaves out all under the menu': [[9, 60, 60], [12, 60, 60, 0, 0, 60, 0, 1], [9, 60, 60]], 'counts all as left out, also under the menu': [[9, 60, 60, 0, 0, 60], [12, 60, 60, 0, 0, 60, 0, 1], [20, 60, 60, 0, 0, 60]],
        'counts all as left out, and then it stands': [[9, 60, 60, 0, 0, 60], [6, 0, 60]], 'counts all as left out, but 60 of 120 at most': [[20, 60, 120, 0, 0, 60], [20, 60, 60, 0, 0, 60]],
        'counts all as left out, the first of them a moment later': [[20, 62, 60, 0, 0, 58], [20, 60, 60, 0, 0, 60]], 'shows all, then every second one and counts the others apart': [[9, 60, 60], [30, 60, 120, 0, 0, 60]],
        'counts apart what it leaves out: all of them': [[9, 60, 60], [10, 0, 60, 0, 0, 60]], '… for seven seconds': [[9, 60, 60], [7, 0, 60, 0, 0, 60], [9, 60, 60]], '… under the menu': [[9, 60, 60], [12, 0, 60, 0, 0, 60, 0, 1], [9, 60, 60]],
        'stands under the menu': [[9, 60, 60], [6, 0, 60, 0, 0, 0, 0, 1]],
        'no sound any more': [[9, 60, 60], [6, 60, 60, 0, 0, 0, 1]], 'four seconds without sound': [[9, 60, 60], [4, 60, 60, 0, 0, 0, 1], [1, 60, 60], [4, 60, 60, 0, 0, 0, 1]], 'never any sound': [[30, 60, 60, 0, 0, 0, 1]],
      }).map(([name, rows]) => {
        const seconds = performance.now.bind(performance); let gone = 0; performance.now = () => seconds() + gone; s.moving = s.still = s.refusals = 0; s.stood = s.shut = ''; if (/never counts|counts all/.test(name)) shown = tv.shown = tv.dropped = s.player.told = 0, s.player.counted = s.player.earlier = null; s.good = s.fedAt = s.heardAt = performance.now(); s.second();
        s.moving = s.still = s.tells = s.mute = 0; if (/never any sound/.test(name)) s.sound.sum.appends = 0; let count = 0, when = 0; const heard = name => s.sound.at + SOUND.indexOf(name);
        for (const [n, shows, gets, no = 0, shut = 0, out = 0, mute = 0, menu = 0] of rows) for (let i = 0; i < n; i++) { s.asleep = 0; s.covered = !!menu; s.shut = shut ? 'x' : ''; tv.dropped = (tv.dropped || 0) + out; s.sound.words[heard(mute ? 'refused' : 'appends')] += 5; s.picture.words[at('frames')] += gets; s.picture.words[at('refused')] += no; s.picture.words[at('packets')]++; shown += shows; tv.shown = shown; gone += 1000; count++; s.second(); if (s.stood && !when) when = count; }
        performance.now = seconds; return [name, when ? `${when}: ${s.stood}` : ''];
      }));
    });
    const told = name => seen[name], stood = 'player Das Bild blieb stehen';
    t.expect('a picture that stands is noticed after four seconds, also behind a short gap', told('six seconds, then it stands') === '10: ' + stood && told('a gap before it stands') === '14: ' + stood, seen);
    t.expect('… but only if the TV has counted every second for a while, and gets enough pictures', ['counts every sixth second', 'counts every fifth second, a film first', 'five seconds are too few', 'three seconds', 'few pictures', 'never counts'].every(name => !told(name)), seen);
    t.expect('… and if its track counts as closed, few pictures are enough, and so is a TV that has counted at all', told('closed, a film, shows nothing') === '13: ' + stood && told('closed, just begun, shows nothing') === '6: ' + stood && ['closed, shows them', 'closed, never counts', 'closed, takes nothing'].every(name => !told(name)), seen);
    t.expect('a picture also stands if the TV counts all it takes as left out', told('leaves out all it takes') === '17: ' + stood && ['leaves out all for seven seconds', 'leaves out most', 'counts all as left out', 'closed, counts all as left out', 'shows every second one and counts the others apart', 'shows all, then every second one and counts the others apart', 'all at once, two seconds late'].every(name => !told(name)), seen);
    t.expect('… but on a TV that calls all pictures left out, it stands when the count does', told('counts all as left out, and then it stands') === '13: ' + stood && !told('counts all as left out, but 60 of 120 at most') && !told('counts all as left out, the first of them a moment later'), seen);
    t.expect('… or counts them apart', told('counts apart what it leaves out: all of them') === '17: ' + stood && !told('… for seven seconds'), seen);
    t.expect('what the TV leaves out under the menu says nothing, but one that shows nothing stands there as well', ['leaves out all under the menu', 'counts all as left out, also under the menu', '… under the menu'].every(name => !told(name)) && told('stands under the menu') === '13: ' + stood, seen);
    t.expect('a sound that the TV takes no more is noticed after five seconds, if it took some before', told('no sound any more') === '14: player Der Fernseher nahm keinen Ton mehr an' && !told('four seconds without sound') && !told('never any sound'), seen);
    t.expect('a player that takes one picture per second and refuses the next is replaced after fifteen', /^2[45]: gone no picture$/.test(told('one picture per second, and refusals')) && !told('refuses one now and then') && !told('few in a bad Wi-Fi') && !told('a film, and refuses one'), seen);
  },
  // A page may ask any address, but perhaps not read what comes back. The PC worker may
  async searchUnread(t) {
    await t.wait(300);
    await t.do(() => {
      Pcs.all = []; App.ownAddress = () => '192.168.1.5'; window.asked = [];
      // 40 takes long for every answer, 50 for ever, and 70 only for the second
      window.fetch = (url, { mode, signal } = {}) => new Promise((done, no) => {
        const n = +(/\d+$/.exec(new URL(url).hostname) || [0])[0]; (window.fetched = window.fetched || []).push(new URL(url).host); signal.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError')));
        if (n !== 50 && !(n === 70 && mode === 'no-cors')) setTimeout(() => ([20, 30, 40].includes(n) && mode === 'no-cors' ? done({ type: 'opaque' }) : no(new TypeError('Failed to fetch'))), n === 40 ? 700 : 20);
      });
      sim.host = (task, more) => (task === 'info' ? (asked.push([more.pc.ip, more.pc.http, more.patience].join(':')), /\.[24]0$/.test(more.pc.ip) ? [30, { id: 'neu' + more.pc.ip, name: 'Rechner', https: 47984 }] : [30, 0, 'silent', 'silent']) : null);
      welcome();
    });
    // Looked at from inside the page: a moment later the slow one is there as well
    const [text, asked, told] = await t.do(async () => {
      for (let i = 0; i < 500 && !/Diesen PC habe ich gefunden/.test(document.body.innerText); i++) await new Promise(done => setTimeout(done, 10));
      return [document.body.innerText, window.asked.join(), Log.lines.filter(line => /darf die Antwort eines PCs nicht lesen/.test(line[1])).length];
    });
    t.expect('the page may not read the answers: the PC worker asks those that answer, and only those', /Diesen PC habe ich gefunden[^]*Rechner/.test(text) && asked === '192.168.1.20:47989:2500,192.168.1.30:47989:2500', [asked, text.slice(0, 200)]);
    t.expect('and the log says so, once', told === 1, told);
    // One question each, with nothing known about the page yet, and before the modules are there
    const seen = await t.do(async () => {
      const { host } = App; App.host = null; App.loading = new Promise(done => setTimeout(() => { App.host = host; done(); }, 900)); fetched = [];
      sim.host = (task, { pc }) => (task === 'info' ? [30, /\.30$/.test(pc.ip) ? { name: 'ohne Nummer', https: 48020 } : { id: 'neu', name: 'Rechner', https: 48020 }] : null);
      const all = await Promise.all([20, 40, 30, 50, 60, 70, 'rechner'].map(host => glance(isNaN(host) ? host : '192.168.1.' + host, 48015)));
      return [all, fetched.filter(host => /:48015$/.test(host)).sort().map(host => host.replace(/^192\.168\.1\.|:48015$/g, '')).join()];  // the search from before may still go on
    });
    t.expect('a PC that takes long for every answer is found as well, at its port, also while the modules load', JSON.stringify(seen[0]) === JSON.stringify([20, 40].map(n => ({ ip: '192.168.1.' + n, id: 'neu', name: 'Rechner', http: 48015, https: 48020 })).concat([null, null, null, null, null])), seen);
    t.expect('… and where nothing answers at all, or behind a name, nobody asks twice', seen[1] === '20,20,30,30,40,40,50,60,60,70,70,rechner', seen[1]);
    // A page of something else that can be read says nothing about the PC
    const mixed = await t.do(async () => { const real = window.fetch; window.fetch = (url, more) => (/\.70:/.test(url) ? Promise.resolve(new Response('<html></html>')) : real(url, more)); const both = [await glance('192.168.1.70', 48015), (await glance('192.168.1.20', 48015) || {}).id]; window.fetch = real; return both; });
    t.expect('… also if something else has given an answer that the page may read', String(mixed) === ',neu', mixed);
    const typed = await t.do(async () => { fetched = []; address(); const field = document.querySelector('.field'); field.value = '192.168.1.20'; await field.done(); return [fetched.filter(host => host === '192.168.1.20:47989').length, UI.top.root.innerText.split('\n')[0]]; });
    t.expect('… nor at a typed address, where the PC worker is the next to ask in any case', String(typed) === '1,Mit Rechner koppeln', typed);
  },
  // The module of the PC worker has a field of 16 KB for what comes from the PC. An answer that doesn't fit must not go beyond it
  async tooLong(t) {
    const told = await t.do(async () => {
      const text = (await (await fetch('host.js')).text()).replace("'use strict';", '').replace(/importScripts\([^)]*\);/, '');
      const memory = new Uint8Array(20000), self = {}, tools = new Function('self', 'postMessage', 'serve', 'importScripts', text + '; bytes = arguments[4]; core = { work: { value: 0 } }; return { put };')(self, () => {}, () => {}, () => {}, memory);
      const result = length => { memory.fill(0); try { tools.put(new Uint8Array(length).fill(7)); return 'fits'; } catch (e) { return `${e.reason}, ${memory.indexOf(7)}`; } };
      return [16384, 16385].map(result);
    });
    t.expect('an answer that is longer than the field of the module is refused, and nothing is written', told.join(' | ') === 'fits | broken, -1', told);
    // The number of the session goes into every further request, and the text of the first packets to two modules
    const longest = await t.do(async () => {
      const text = (await (await fetch('control.js')).text()).replace("'use strict';", '').replace(/importScripts\([^)]*\);/, ''), bytes = new Uint8Array(70000), lengths = [];
      const { handshake } = new Function('postMessage', 'serve', 'ipNumber', text + '; return { handshake };')(() => {}, () => {}, () => 0);
      const answer = new TextEncoder().encode(`RTSP/1.0 200 OK\r\nTransport: server_port=1\r\nSession: ${'x'.repeat(65400)};timeout = 90\r\n\r\n`);
      handshake({ text: { value: 0 }, ask: (ip, port, length) => (lengths.push(length), bytes.set(answer), answer.length) }, { buffer: bytes.buffer }, { url: 'rtsp://1.2.3.4:48010', ip: '1.2.3.4', codec: 0, channels: 2 });
      return Math.max(...lengths);
    });
    const usual = await t.do(async () => {
      const text = (await (await fetch('control.js')).text()).replace("'use strict';", '').replace(/importScripts\([^)]*\);/, ''), bytes = new Uint8Array(70000), requests = [];
      const { handshake } = new Function('postMessage', 'serve', 'ipNumber', text + '; return { handshake };')(() => {}, () => {}, () => 0), answer = new TextEncoder().encode('RTSP/1.0 200 OK\r\nTransport: server_port=1\r\nSession: DEADBEEFCAFE;timeout = 90\r\n\r\n');
      handshake({ text: { value: 0 }, ask: (ip, port, length) => (requests.push(new TextDecoder().decode(bytes.slice(0, length))), bytes.set(answer), answer.length) }, { buffer: bytes.buffer }, { url: 'rtsp://1.2.3.4:48010', ip: '1.2.3.4', codec: 0, channels: 2 });
      return requests.map(request => (/\r\nSession: (.*)\r\n/.exec(request) || [0, '-'])[1]).join(' ');
    });
    t.expect('… and the usual number of a session comes back as it is', /^-( -)*( DEADBEEFCAFE)+$/.test(usual), usual);
    t.expect('the longest request fits into the field of the module, whatever the PC calls the session', longest > 1000 && longest < 65536, longest);
    await t.do(() => (sim.ping = 'y'.repeat(5000))); await t.play(); await t.until(() => document.body.classList.contains('streaming'), 9000);
    const pings = await t.do(() => ['video.js', 'audio.js'].map(file => sim.workers.find(one => one.file === file).jobs[0].settings.ping.length));
    t.expect('the text of the first packets fits as well', pings.join() === '16,16', pings);
  },
  async fullPlayer(t) {
    await t.do(() => { sim.tv.refuse = 'full'; }); await t.play();
    const said = await t.until(() => /Videoplayer des Fernsehers hat abgebrochen/.test(document.body.innerText), 16000);
    t.expect('a player whose buffer stays full: the same format again, then the words about the player', said && !/hev1|avc1/.test(await tracks(t)), [said, await tracks(t)]);
  },
  // What the workers tell of a refusal: the page has to know whether the player was only full, however the TV writes that
  async toldRefusals(t) {
    const told = await t.do(async () => {
      const load = async file => (await fetch(file)).text(), tv = await load('tv.js'), all = [['AppendBufferFullError', ''], ['Error', 'buffer overflow'], ['Error', 'buffer overflow'], ['AppendInvalidTrackStateError', 'invalid track state'],
        ['AppendExpectsKeyframeError', 'keyframe expected'], ['Error', 'wrong pts 100'], ['Error', 'wrong pts 200'], ['Error', 'Buffer Full (7)'], ['', 'no name']];
      const run = async file => {
        const posts = [], self = { tizentvwasm: { SideThreadElementaryMediaTrack: { appendPacketSync: () => { const [name, message] = all[at]; throw { name, message }; } } } }; let at = 0;
        const imports = new Function('self', 'postMessage', 'importScripts', `${tv.replace("'use strict';", '')}\n${(await load(file)).replace("'use strict';", '').replace('serve(imports,', 'job = { session: new Int32Array(new SharedArrayBuffer(8)) }; return imports; serve(imports,')}`)(self, m => posts.push(m), () => {});
        const { append } = imports({ buffer: new ArrayBuffer(64) }), answers = all.map((_, i) => (at = i, append(0, 8, 1, 0, 16)));
        return [answers.join(''), posts.map(m => `${m.text}${m.full ? ' (full)' : ''}`).join(' | ')];
      };
      return { video: await run('video.js'), audio: await run('audio.js') };
    });
    t.expect('a full player is told as full, whatever the TV calls it, and the same reason comes once', told.video[0] === '333122232' && told.video[1] === 'AppendBufferFullError:  (full) | Error: buffer overflow (full) | AppendInvalidTrackStateError: invalid track state | AppendExpectsKeyframeError: keyframe expected | Error: wrong pts 100 | Error: Buffer Full (7) (full) | : no name', told.video);
    t.expect('… the same for the sound', told.audio[0] === '111111111' && told.audio[1].split(' | ').length === 7 && !/\(full\)/.test(told.audio[1]), told.audio);
  },
  // Which format is tried first, and what comes after it when the TV refuses: HDR in the other codec is better than the wished one without
  async formatOrder(t) {
    const all = await t.do(() => ['auto', 'av1', 'hevc', 'h264'].map(codec => [[true, true], [false, true], [false, false]].map(([hdr, tenBit]) => wishedFormats({ codec, size: 2160, fps: 60, hdr, tenBit }, { h264: true, hevc: true, hevc10: true, av1: true, av110: true }).map(f => ['H', 'E', 'A'][f.codec] + (f.tenBit ? 10 : 8)).join(' '))));
    const ten = ['A10 E10 A8 E8 H8', 'A10 E10 A8 E8 H8', 'E10 A10 E8 A8 H8', 'H8 A10 E10 A8 E8'], eight = ['A8 E8 H8', 'A8 E8 H8', 'E8 A8 H8', 'H8 A8 E8'];
    t.expect('the wished codec first, and with HDR or 10 bits the other one with them before it without', all.every((one, i) => one[0] === ten[i] && one[1] === ten[i] && one[2] === eight[i]), all);
    const few = await t.do(() => [{ h264: true, hevc: true, av1: true, av110: true }, { h264: true, hevc: true, hevc10: true }].map(codecs => wishedFormats({ codec: 'av1', size: 2160, fps: 60, hdr: true }, codecs).map(f => ['H', 'E', 'A'][f.codec] + (f.tenBit ? 10 : 8)).join(' ')));
    t.expect('… and only what the PC has', few.join() === 'A10 A8 E8 H8,E10 E8 H8', few);
  },
  // It played for a while, then the TV takes nothing more: its player hangs, and the format isn't to blame
  async refusedLate(t) {
    await t.play(); await t.wait(1500); await t.do(() => { window.said = new Set(); new MutationObserver(() => { const at = document.querySelector('.step'); at && said.add(at.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true }); Play.now.stream.seconds = 40; sim.tv.refuse = true; });
    const again = await t.until(() => sim.streams === 2, 12000), text = await t.do(() => Log.lines.map(line => line[1]).filter(line => /Stream zu Ende/.test(line)).pop()); await t.do(() => { sim.tv.refuse = false; });
    t.expect('a format that has played for a while isn\u2019t given up: a new player gets the same', again && await t.until(() => document.body.classList.contains('streaming'), 6000) && await tracks(t) === 'av01.0.13M.10 av01.0.13M.10', [again, text, await tracks(t)]);
    const said = await t.do(() => [...window.said].join(' | ')); t.expect('… and the screen tells that it was the player, not the network', /Der Videoplayer des Fernsehers hat abgebrochen\. Ich starte ihn neu/.test(said) && !/abgerissen/.test(said), said);
    await t.do(() => { Play.now.stream.seconds = 40; sim.tv.refuse = 'av01'; });
    t.expect('… but only once: if the new one breaks off as well, however late, the next format has its turn', await t.until(() => sim.streams === 3, 12000) && await t.until(() => document.body.classList.contains('streaming'), 6000) && /^av01\S+ av01\S+ hev1/.test(await tracks(t)), await tracks(t));
  },
  // Two starts break off, and in the second one the PC went off: nobody hears that its picture doesn't arrive, it is woken again
  async offInSecond(t) {
    await t.do(() => { sim.noVideo = true; }); await t.wait(900); await t.key('Enter'); await t.until(() => sim.streams === 1); await t.wait(300); await t.do(() => sim.say({ kind: 'end', reason: 'gone', code: 0 }));
    const again = await t.until(() => sim.streams === 2, 9000); await t.wait(300); await t.do(() => { sim.info.up = false; sim.say({ kind: 'end', reason: 'gone', code: 0 }); });
    const wakes = await t.until(() => /wird geweckt/.test(document.body.innerText), 9000), text = await t.do(() => document.body.innerText); await t.do(() => { sim.noVideo = false; sim.info.up = true; });
    t.expect('the PC goes off in the second start: it is woken, and then the game comes', again && wakes && !/Es kommt kein Bild/.test(text) && await t.until(() => document.body.classList.contains('streaming'), 9000), [again, wakes, text.slice(0, 200)]);
  },
  // Sunshine ends in the middle of a start and comes back, or the PC has just woken up and Sunshine doesn't listen yet: nobody needs to start it
  async refusesAWhile(t) {
    const refuses = on => t.do(on => { sim.host = on ? task => (task === 'info' ? [20, 0, 'refused', 'refused -111'] : null) : null; }, on), plays = () => t.until(() => document.body.classList.contains('streaming'), 7000), box = () => t.do(() => (document.querySelector('.box') || { innerText: '' }).innerText);
    await t.wait(900); await t.do(() => { sim.noVideo = true; }); await t.key('Enter'); await t.until(() => sim.streams === 1); await t.wait(200); await refuses(true); await t.do(() => sim.say({ kind: 'end', reason: 'gone', code: 0 }));
    await t.wait(9000); const first = await box(); await refuses(false); await t.do(() => { sim.noVideo = false; }); t.expect('Sunshine starts anew when a start broke: the app waits for it', !first && await plays(), first);
    await t.wait(500); await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await t.do(() => { sim.info.up = false; sim.info.game = 0; Object.assign(App.state, { asked: true, here: false, game: 0 }); void home.begin(Pcs.active.apps[0]); }); await t.until(() => /wird geweckt/.test(document.body.innerText), 8000);
    await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await refuses(true); await t.wait(2700); await t.do(() => { sim.info.up = true; App.state.asked = false; void home.begin(Pcs.active.apps[0]); }); await t.wait(9000); const second = await box(); await refuses(false);
    t.expect('… the same if the PC has just woken up, and the first start was left', !second && await plays(), second);
  },
  async brokenThrice(t) {
    await t.do(() => { sim.noVideo = true; }); await t.wait(900); await t.key('Enter'); const seen = [];
    for (let i = 1; i <= 3; i++) { seen.push(await t.until(`sim.streams === ${i}`, 9000)); await t.wait(300); await t.do(() => sim.say({ kind: 'end', reason: 'gone', code: 0 })); }
    t.expect('a connection that breaks three times at the start: then come the words about the way', seen.every(Boolean) && await t.until(() => /Es kommt kein Bild an/.test(document.body.innerText), 5000), [seen, (await t.screen()).text]);
  },
  async nothingLate(t) {
    await t.do(() => { sim.openMs = 300; sim.noVideo = true; }); await t.play();
    t.expect('no packet, tracks open late: words about the way', await t.until(() => /Es kommt kein Bild an/.test(document.body.innerText), 30000), (await t.screen()).text);
  },
  async weakLate(t) {
    await t.do(() => { sim.openMs = 300; sim.weak = true; }); await t.play();
    t.expect('never a whole picture, tracks open late: words about the data rate', await t.until(() => /Das Bild kommt nicht vollständig an/.test(document.body.innerText), 30000), (await t.screen()).text);
  },
  async lateTracks(t) {
    await t.do(() => { sim.openMs = 4200; }); await t.play(); await t.wait(7000);
    t.expect('tracks that open after 4.2 s: no false alarm', (await t.screen()).streaming && await tracks(t) === 'av01.0.13M.10', [await t.screen(), await tracks(t)]);
  },
  async brokenLaunch(t) {
    await t.do(() => { let n = 0; sim.host = (task, { app }) => { if (task !== 'launch') return null; if (n++) return null; sim.info.game = app; sim.pendingUntil = performance.now() + 2000 + 10000; return [2000, 0, 'broken', 'broken -80']; }; });
    await t.play();
    const waits = await t.until(() => /gibt den vorigen Start noch frei/.test(document.body.innerText), 8000), there = await t.until(() => document.body.classList.contains('streaming'), 16000);
    t.expect('the answer to the start got lost: waits for the PC, then plays', waits && there && await starts(t) === 'launch resume', [waits, there, await starts(t)]);
  },
  async usedMemory(t) {
    const [again, whose] = memories(t); await t.play(); await t.wait(500);
    let back = await again(2), seen = [await whose('video.js'), await whose('audio.js'), await whose('control.js')];
    t.expect('after an interruption every part works in the memory of the last one', back && seen.every(one => one === '0, 0 used'), [back, seen]);
    await t.do(() => { let n = 0; sim.host = task => (task === 'launch' && n++ < 2 ? [30, 0, 'silent'] : null); }); back = await again(3); seen = await whose('video.js');
    t.expect('… also after starts that the PC did not answer', back && /^0(, 0 used){4,}$/.test(seen), [back, seen]);
  },
  async ownMemory(t) {
    const [again, whose] = memories(t); await t.do(() => { sim.hangs = 'video.js'; }); await t.play(); await t.wait(500);
    let back = await again(2), seen = [await whose('video.js'), await whose('audio.js')];
    t.expect('a part that did not finish keeps its memory', back && seen[0] === '0, 1' && seen[1] === '0, 0 used', [back, seen]);
    await t.do(() => { sim.hangs = ''; sim.deaf = { 'video.js': 1 }; sim.memories = []; }); back = await again(3); seen = [await whose('video.js'), await whose('audio.js')];
    t.expect('… and so does one that never got ready', back && seen[0] === '0 used, 1' && seen[1] === '0 used', [back, seen]);
  },
  // The PC refuses a start before the parts are ready for it, again and again: one that isn't ready yet still writes into its memory
  async slowMemory(t) {
    const [again, whose] = memories(t); await t.do(() => { sim.readyMs = 400; }); await t.play(); await t.wait(1200);
    await t.do(() => { let n = 0; sim.host = task => (task === 'launch' && n++ < 2 ? [30, 0, 'silent'] : null); }); const back = await again(2), seen = [await whose('video.js'), await whose('audio.js')];
    const took = await t.do(() => Log.lines.map(l => /^Aufgeräumt nach (\d+) ms/.exec(l[1])).filter(Boolean).map(l => +l[1]));
    t.expect('parts that are slower than the answer of the PC: the app waits for them, but no longer, and uses their memory again', back && seen.every(one => /^0(, 0 used){3,}$/.test(one)) && took.length === 3 && took.every(ms => ms < 600), [back, seen, took]);
  },
  // The TV has no memory left: for a moment, or for good
  async noRoom(t) {
    await t.wait(900); await t.do(() => { const Real = WebAssembly.Memory; WebAssembly.Memory = function (size) { if (sim.noRoom-- > 0) throw new RangeError('could not allocate memory'); return new Real(size); }; WebAssembly.Memory.prototype = Real.prototype; sim.made = []; sim.noRoom = 1; });
    await t.key('Enter'); const plays = await t.until(() => document.body.classList.contains('streaming'), 5000), made = await t.do(() => sim.made.filter(one => !/^host/.test(one)).join());
    t.expect('no memory for a moment: a second try gets it', plays && made.split(',').length === 4, [plays, made]);
    await t.do(() => { window.same = Play.now.app; void Play.now.leave(); }); await t.until(() => !Play.now); await t.do(() => { for (const name in memories) delete memories[name]; sim.noRoom = 99; sim.made = []; void home.begin(same); });
    const told = await t.until(() => /keinen Zugang zum Netz/.test(document.body.innerText), 5000); await t.wait(5000); const later = await t.do(() => sim.made.filter(one => !/^host/.test(one)).length);
    t.expect('… for good: the app says so, and nothing goes on behind that', told && later <= 6, [told, later, (await t.screen()).text]);
    await t.do(() => { sim.noRoom = 0; }); await press(t, 'Nochmal versuchen'); t.expect('… and as soon as there is some again, it plays', await t.until(() => document.body.classList.contains('streaming'), 16000), (await t.screen()).text);  // the PC may still hold the start before
  },
  async cancelAfterBreak(t) {
    await t.play(); await t.wait(800); await t.do(() => { Play.now.openMenu('power'); }); await t.wait(200);
    await t.key('ArrowDown'); await t.wait(100); await t.key('Enter'); await t.wait(1200);
    await t.do(() => sim.say({ kind: 'end', reason: 'gone', code: 0 }));
    const counts = await t.until(() => /bekommt der PC den Befehl/.test(sim.notice())); await t.wait(300); await t.back(); await t.wait(1500);
    t.expect('switching off called off after a break: the game stays', counts && await t.do(() => sim.info.game) === 8 && /Der PC bleibt an/.test(await t.toast()), [counts, await t.do(() => sim.info.game), await t.toast()]);
  },
  async cancelErrand(t) {
    await t.wait(900); await t.do(() => { sim.info.game = 0; void home.begin(Pcs.active.apps[1], 'shutdown'); });
    const counts = await t.until(() => /bekommt der PC den Befehl/.test(sim.notice())); await t.wait(300);
    const [words, high] = await t.do(() => [sim.notice(), document.querySelector('.notice').offsetHeight]); t.expect('while the PC is told to go off one line says that the TV has to stay on', /Lass den Fernseher an, bis die Startseite wieder da ist/.test(words) && high < 100, [words, high]);
    await t.back(); await t.wait(1500);
    t.expect('… and what was started only for the command ends', counts && await t.do(() => sim.info.game) === 0 && /Der PC bleibt an/.test(await t.toast()), [counts, await t.do(() => sim.info.game), await t.toast()]);
  },
  async homeWhileSending(t) {
    await t.play(); await t.wait(800); await t.do(() => { Play.now.openMenu('power'); }); await t.wait(200);
    await t.key('ArrowDown'); await t.wait(100); await t.key('Enter'); await t.wait(1200);
    await t.do(() => sim.hide(true)); await t.wait(200); await t.do(() => sim.say({ kind: 'end', reason: 'gone', code: 0 })); await t.wait(1200); await t.do(() => sim.hide(false)); await t.wait(1200);
    t.expect('Home while the command goes out, and the connection breaks: the game stays', await t.do(() => sim.info.game) === 8 && /nicht ausgeschaltet/.test(await t.toast()), [await t.do(() => sim.info.game), await t.toast()]);
  },
  async refusedInTheMiddle(t) {
    await t.play(); await t.wait(2000); await t.do(() => { sim.launchMs = 6000; sim.tv.refuse = true; });
    await t.until(() => !document.body.classList.contains('streaming'), 12000); await t.do(() => { sim.tv.refuse = false; }); await t.wait(400);
    const { text, top } = await t.screen();
    t.expect('a format that is refused in the middle of a game: the screen says what happens', /Zurück ins Spiel/.test(text) && /begin/.test(top), [text, top]);
    await t.back(); await t.wait(1200); const after = await t.screen();
    t.expect('… and "back" leads to the start screen', !after.now && !/begin|clear/.test(after.top), after);
  },
  async slowQuit(t) {
    await t.do(() => { sim.info.game = 8; }); await t.wait(900); await t.do(() => App.watching()); await t.wait(2500);
    await t.do(() => { sim.host = task => task === 'quit' && [23500, true]; quitGame(Pcs.active, Pcs.active.apps[1]); }); await t.wait(150);
    await t.key('ArrowRight'); await t.wait(60); await t.key('Enter');
    const done = await t.until(() => /hat .* beendet/.test(sim.toast()) || /antwortet nicht/.test(sim.toast()), 30000);
    t.expect('ending a game that takes 23 s from the start screen', done && /hat .* beendet/.test(await t.toast()), await t.toast());
  },
  async hangingWorker(t) {
    await t.wait(900); await t.do(() => { LIMITS.quit = 1500; sim.host = task => task === 'quit' && [60000, 0, 'silent']; window.said = []; for (const name of ['quit', 'info']) App.host.ask(name, { pc: Pcs.active }).then(() => said.push(name + ' done'), e => said.push(name + ' ' + e.reason)); });
    await t.wait(2300); await t.do(() => { sim.host = null; App.host.ask('info', { pc: Pcs.active }).then(() => said.push('next done'), e => said.push('next ' + e.reason)); }); await t.wait(500);
    t.expect('a worker that hangs is replaced after its limit', (await t.do(() => said)).join() === 'quit silent,info silent,next done', await t.do(() => said));
  },
  async restartHeading(t) {
    await t.play(); await t.wait(800); await t.do(() => { sim.host = task => task === 'quit' && [2500, true]; Play.now.openMenu('power'); }); await t.wait(300);
    await t.key('ArrowDown'); await t.wait(100); await t.key('ArrowDown'); await t.wait(100); await t.key('Enter');
    await t.until(() => /wird beendet/.test(document.body.innerText) && (window.ends = sim.screen().text), 9000); const text = await t.do(() => window.ends || '');
    t.expect('"Neu starten": the heading says so to the end', /PC neu starten/.test(text), text);
  },
  async sky(t) {
    await t.wait(1200);
    await t.do(() => { const c = document.createElement('canvas'); c.width = 60; c.height = 80; const b = c.getContext('2d'); b.fillStyle = '#e0a040'; b.fillRect(0, 0, 60, 80); const url = c.toDataURL(), c2 = c.getContext('2d'); c2.fillStyle = '#2060c0'; c2.fillRect(0, 0, 60, 80); const other = c.toDataURL(); window.urls = [url, other]; Pcs.active.apps.forEach((a, i) => { Pictures.urls.set(Pcs.active.id + '/' + a.id, urls[i]); App.pictureCame(a, urls[i]); }); });
    await t.until(() => +getComputedStyle(document.querySelector('.sky')).opacity === 1); await t.wait(100); await t.do(() => { window.op = []; (function step() { op.push(+(+getComputedStyle(document.querySelector('.sky')).opacity).toFixed(2)); requestAnimationFrame(step); })(); });
    await t.wait(11500); const seen = await t.do(() => [Math.min(...op), Math.max(...op), sim.asks.filter(a => a[1] === 'info').length]);
    t.expect('the background of the start screen stays calm while the PC is asked', seen[0] === seen[1] && seen[0] > 0.3 && seen[2] >= 2, seen);
    const colour = () => t.do(() => [...document.querySelector('.sky').getContext('2d').getImageData(24, 9, 1, 1).data].slice(0, 3).join());
    const first = await colour(); await t.key('ArrowRight'); await t.wait(1200); const second = await colour(); await t.key('ArrowLeft'); await t.wait(30); await t.key('ArrowRight'); await t.wait(30); await t.key('ArrowLeft'); await t.wait(1200);
    t.expect('… and changes with the game', first !== second && await colour() === first, [first, second, await colour()]);
  },
  // Through the games, to the ways at the bottom and back
  async startKeys(t) {
    await t.wait(900); await games(t, ['Eins', 'Zwei', 'Drei', 'Spiel 10', 'Spiel 2'], 'Zwei');
    const way = async keys => { const out = []; let fine = true; for (const k of keys.split(' ')) { await t.key('Arrow' + k); await still(t); const r = await shows(t); out.push(r.at); fine = fine && r.fits; } return [out.join(' > '), fine]; };
    const first = await shows(t), across = await way('Right Right Right Right Right Left Left'), down = await way('Down Down Right Right Right Right Right Left Up'), back = await way('Left Left Left Down Up');
    t.expect('the running game is the first one, and OK goes back into it', first.at === 'Zwei' && first.fits && first.go === 'Weiterspielen' && /Läuft gerade/.test(first.line), first);
    t.expect('left and right go through the games, sorted by their numbers', across[0] === 'Drei > Eins > Spiel 2 > Spiel 10 > Spiel 10 > Spiel 2 > Eins' && across[1], across);
    t.expect('… down to the ways at the bottom, and up again to the same game', /^Spiel beenden > Spiel beenden > PC ausschalten > Einstellungen > Favorit > Favorit > Favorit > Einstellungen > Eins$/.test(down[0]) && down[1], down);
    t.expect('… and from the first game', back[0] === 'Drei > Zwei > Zwei > Spiel beenden > Zwei' && back[1], back);
    // The game ends at the PC while its button is chosen: the button goes, and the keys still have a place
    await t.key('ArrowRight'); await t.key('ArrowDown'); await t.do(() => { sim.info.game = 0; return App.watching(); }); await still(t); const after = await shows(t);
    t.expect('the running game ends while the button for that is chosen: the way to switch the PC off comes next, and the chosen game stays', after.at === 'PC ausschalten' && after.game === 'Drei' && after.fits && after.go === 'Starten', after);
    // The PC has a new game that comes first in the list, while the keys are at the bottom
    await t.key('ArrowDown'); await t.do(() => { Pcs.active.apps = [{ id: 40, name: 'Aal', hdr: true }, ...Pcs.active.apps]; return App.watching(); }); await still(t); const later = await shows(t), places = await t.do(() => [...document.querySelectorAll('.tile')].map(one => Math.round(one.getBoundingClientRect().left)));
    t.expect('the list changes while something else has the keys: the same game is still shown', later.at === 'PC ausschalten' && later.game === 'Drei' && later.fits && new Set(places).size === 6 && places[0] < -500, [later, places]);
    await t.do(() => { sim.info.up = false; }); await t.until(() => /PC wecken/.test(document.querySelector('.bar').innerText), 20000); const asleep = await shows(t);
    t.expect('the PC falls asleep: the same button wakes it, and OK on the game wakes and starts', asleep.at === 'PC wecken' && asleep.go === 'Wecken und starten' && /aus oder schläft/.test(asleep.line), asleep);
    await t.do(() => { Pcs.active.apps = Pcs.active.apps.filter(app => app.name !== 'Drei'); return App.watching(); }); await still(t); const now = await shows(t); await t.key('ArrowUp'); await still(t); const gone = await shows(t);
    t.expect('the chosen game is gone from the list: another one takes its place', now.game && now.game !== 'Drei' && now.fits && gone.game === now.game && gone.fits && gone.at === gone.game, [now, gone]);
  },
  // Who comes back finds the same game: from another page, or from playing, whatever the order is. If another game still ran and was played instead, it is that one
  async stays(t) {
    await t.wait(900); await t.do(() => Settings.set('sort', 'name')); await games(t, ['Anton', 'Berta', 'Cäsar', 'Dora', 'Emil']); for (let i = 0; i < 3; i++) await t.key('ArrowRight'); await still(t);
    const seen = [], look = async () => { await t.wait(300); await still(t); const { at, game, fits } = await shows(t); seen.push(at === game && fits ? at : [at, game, fits]); }, playing = async () => { await t.until(() => document.body.classList.contains('streaming')); await t.wait(300); };
    const leave = async ends => { await t.do(ends => { if (ends) sim.info.game = 0; void Play.now.leave(); }, ends); await t.until(() => !Play.now); };
    await look(); await t.do(() => settings('sound')); await t.wait(200); await t.back(); await look();
    await t.key('Enter'); await playing(); await leave(true); await look();
    await t.do(() => { sim.info.game = 21; return App.watching(); }); await look(); await t.key('Enter'); await t.until(() => /Berta läuft noch/.test(document.body.innerText)); await press(t, 'Mit Berta weiterspielen'); await playing(); await leave(); await look();
    t.expect('the chosen game stays chosen', seen.join() === 'Dora,Dora,Dora,Dora,Berta', seen);
    const wide = () => t.do(() => [...document.querySelectorAll('.tile')].map(one => one.offsetWidth).join()), widths = []; for (const names of [['Anton'], ['Anton', 'Berta']]) await games(t, names), widths.push(await wide());
    t.expect('the last slice goes on to the edge, a single one keeps to its place', widths.join(' ') === '682 682,790', widths);
  },
  // Many quick presses, and a held key: what is shown at the end is what is chosen
  async startQuick(t) {
    await t.wait(900); await games(t, Array.from({ length: 14 }, (_, i) => 'Spiel ' + (i + 1)));
    for (const k of 'Right Right Right Right Left Right Right Left Left Right Right Right Right Left'.split(' ')) await t.key('Arrow' + k), await t.wait(25);
    await still(t); const quick = await shows(t); t.expect('fourteen presses within half a second', quick.at === 'Spiel 7' && quick.game === 'Spiel 7' && quick.fits, quick);
    for (let i = 0, before = '', same = 0; i < 60 && same < 5; i++) { await t.page.keyboard.down('ArrowRight'); await t.wait(100); const now = (await shows(t)).at; same = now === before ? same + 1 : 0; before = now; } await t.page.keyboard.up('ArrowRight');
    await still(t); const held = await shows(t); t.expect('a held key goes to the end and stays there', held.at === 'Spiel 14' && held.fits, held);
    const places = await t.do(() => [...document.querySelectorAll('.tile')].filter(one => getComputedStyle(one).visibility !== 'hidden').map(one => one.querySelector('.name').textContent + (getComputedStyle(one.querySelector('.name')).visibility === 'hidden' ? '…' : '')).join());
    t.expect('… with its four neighbours beside it, and one that only peeps out without its name', places === 'Spiel 9…,Spiel 10,Spiel 11,Spiel 12,Spiel 13,Spiel 14', places);
  },
  // A pointer: moving over the games changes nothing, a click chooses one, a click on the chosen one starts it
  async pointer(t) {
    await t.wait(900); await games(t, Array.from({ length: 9 }, (_, i) => 'Spiel ' + (i + 1)));
    for (const k of 'Right Right Right'.split(' ')) await t.key('Arrow' + k); await still(t);
    // The middle of a name on its strip, if nothing covers it
    const place = name => t.do(name => { const one = [...document.querySelectorAll('.tile')].find(one => one.querySelector('.name').textContent === name), words = one.querySelector('.name'); if (getComputedStyle(words).visibility === 'hidden') return null; const box = words.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2, top = document.elementFromPoint(x, y); return top && one.contains(top) ? [x, y] : null; }, name);
    const places = []; for (const n of [3, 5, 6, 7]) places.push(await place('Spiel ' + n));
    t.expect('every strip on the screen can be pointed at', (await shows(t)).at === 'Spiel 4' && places.every(Boolean), places);
    for (let x = 20; x < 1900; x += 15) await t.page.mouse.move(x, 500);
    const moved = await shows(t); t.expect('moving over the games chooses none', moved.at === 'Spiel 4' && moved.fits, moved);
    await t.page.mouse.click(...(await place('Spiel 6'))); await still(t); const next = await shows(t);
    t.expect('a click on a strip chooses that game and doesn’t start it yet', next.at === 'Spiel 6' && next.fits && !await t.do(() => Play.now), next);
    await t.page.mouse.click(...(await place('Spiel 5'))); await still(t); const before = await shows(t);
    t.expect('… on the left side as well', before.at === 'Spiel 5' && before.fits, before);
    await t.page.mouse.click(1850, 1030); await t.wait(100); const beside = await shows(t);
    t.expect('a click beside everything changes nothing', beside.at === 'Spiel 5' && beside.fits, beside);
    for (let x = 900; x > 200; x -= 14) await t.page.mouse.move(x, 1026);
    const below = await shows(t); t.expect('the buttons at the bottom are chosen by moving over them, and the line of the game goes out', below.game === 'Spiel 5' && below.at !== 'Spiel 5' && below.fits, below);
    const go = await t.do(() => { const box = document.querySelector('.about .go').getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; });
    await t.page.mouse.click(...go); await t.wait(300); t.expect('a click on “Starten” starts the game', await t.do(() => Play.now && Play.now.app.name) === 'Spiel 5', await t.screen());
  },
  // What stands below the pointer is what a click takes, also in a long list and on the words of a PC that was found
  async pointedAt(t) {
    await t.wait(900); const taken = [];
    for (const aim of [330, 860]) {
      await t.do(() => { Settings.set('mbits', 150); settings('picture'); [...document.querySelectorAll('.list .choice')].find(one => /^Datenmenge/.test(one.innerText)).press(); }); await t.wait(400); await still(t);
      const row = await t.do(aim => { const one = [...document.querySelectorAll('.menu .choice')].find(one => one.getBoundingClientRect().bottom > aim), box = one.getBoundingClientRect(); return [one.innerText.trim(), (box.top + box.bottom) / 2]; }, aim);
      for (let i = 0; i <= 20; i++) await t.page.mouse.move(1000 + 35 * i, 540 + (row[1] - 540) * i / 20), await t.wait(16);
      await t.page.mouse.down(); await t.wait(60); await t.page.mouse.up(); await t.wait(100); taken.push([row[0], await t.do(() => Settings.all.mbits)]);
    }
    t.expect('a list of values stays below the pointer, and the value that was aimed at is taken', taken.every(([words, value]) => parseInt(words) === value), taken);
    await t.do(() => { Settings.set('mbits', 150); Pcs.all = []; App.ownAddress = () => '192.168.1.5'; window.paired = []; pairing = pc => paired.push(pc.name); searchNetwork = async (own, found) => found({ id: 'n', name: 'RECHNER', ip: '192.168.1.20' }); welcome(); }); await t.wait(500); await still(t);
    const go = await t.do(() => { const box = document.querySelector('.found .go').getBoundingClientRect(); return [(box.left + box.right) / 2, (box.top + box.bottom) / 2]; });
    for (let i = 10; i >= 0; i--) await t.page.mouse.move(go[0] - 6 * i, go[1]), await t.wait(16);
    await t.page.mouse.click(...go); t.expect('a click on “Koppeln” pairs', (await t.do(() => paired.join())) === 'RECHNER', await t.do(() => [paired, UI.top.focus.className]));
    const click = async name => { const at = await t.do(name => { const box = UI.choices(UI.top).find(one => one.innerText.trim() === name).getBoundingClientRect(); return [(box.left + box.right) / 2, (box.top + box.bottom) / 2]; }, name); await t.page.mouse.click(...at); await t.wait(400); return t.do(() => UI.top.root.innerText.replace(/\s+/g, ' ')); };
    await t.do(() => { Pcs.reload(); home(); }); await t.wait(500); const ways = [await click('Einstellungen'), await click('Erweitert'), await click('Alles auf Anfang'), await click('Abbrechen')];
    t.expect('… and so do the buttons at the bottom, the sections of the settings, a line in them and a question', /^Einstellungen Bild/.test(ways[0]) && /Reserve beim Ton/.test(ways[1]) && /^Alle Einstellungen zurücksetzen/.test(ways[2]) && /^Einstellungen Bild/.test(ways[3]), ways);
  },
  // The first games drive in from the right, whenever the start screen appears
  async driveIn(t) {
    await t.wait(900); const at = await t.do(async () => { home(); const seen = []; for (let i = 0; i < 25; i++) await new Promise(requestAnimationFrame), seen.push(Math.round(new DOMMatrix(getComputedStyle(document.querySelectorAll('.tile')[1]).transform).m41)); return seen; });
    t.expect('the games drive in from the right, or stand at their place at once in a browser that can’t do that yet', await t.do(() => !!window.CSSStartingStyleRule) ? at[0] > at[24] + 200 : at.every(one => one === at[24]), at);
  },
  // A message never lies over the menu of a stream, whichever of the two came first
  async besideMenu(t) {
    await t.play(); await t.until(() => document.body.classList.contains('streaming')); const seen = {};
    // One look, `ms` after `what`. The page waits itself: on a busy machine the message may be gone when the next order from outside comes
    const look = (what, ms = 0) => t.do(async ([what, ms]) => { new Function(what)(); if (ms) await new Promise(done => setTimeout(done, ms)); const box = one => one.getBoundingClientRect(), a = document.querySelector('.toast') && box(document.querySelector('.toast')); return a ? `${document.querySelectorAll('.toast').length} ${a.left < 960 ? 'left' : 'right'} over ${[...document.querySelectorAll('.menu .choice')].filter(one => box(one).left < a.right && box(one).right > a.left && box(one).top < a.bottom && box(one).bottom > a.top).length}` : 'none'; }, [what, ms]);
    seen.alone = await look("toast('Zuerst die Meldung.')"); seen.before = await look("toast('Zuerst die Meldung.'), Play.now.openMenu()", 300);
    seen.after = await look("toast('Zuerst das Menü.')"); seen.closed = await look("toast('Zuerst das Menü.'), UI.top.back()", 300);
    t.expect('a message steps aside for the menu, and back again', Object.values(seen).join() === '1 right over 0,1 left over 0,1 left over 0,1 right over 0', seen);
  },
  // The list of the PC gets shorter while the start screen stands there, down to one game
  async oneLeft(t) {
    await t.wait(900); const names = ['Anton', 'Berta', 'Cäsar', 'Dora', 'Emil', 'Friedrich', 'Gustav'], seen = [];
    for (const [n, steps, left] of [[7, 2, 1], [3, 2, 1], [2, 1, 1], [7, 4, 2]]) {
      await games(t, names.slice(0, n)); await t.do(() => UI.select(document.querySelector('.tile'))); await still(t); for (let i = 0; i < steps; i++) await t.key('ArrowRight'), await still(t);
      const at = () => t.do(() => ['.about', '.stage'].map(one => Math.round(document.querySelector(one).getBoundingClientRect().left)).join()), before = await at();
      await games(t, names.slice(0, left)); await t.wait(100); const { game, fits } = await shows(t); seen.push([before, await at(), game, fits].join(' '));
    }
    t.expect('games go from the list until one is left: its words stand beside it', seen.every(one => / 64,0 Anton true$/.test(one)) && seen.every(one => !one.startsWith('64,0')), seen);
  },
  // Whoever hurries past “Steuerung” leaves nothing behind that reads the controllers for ever
  async padsRead(t) {
    await t.wait(900); const left = await t.do(async () => {
      const readers = new Set(), read = Pads.prototype.read, wait = ms => new Promise(done => setTimeout(done, ms)); Pads.prototype.read = function () { readers.add(this); return read.call(this); };
      for (const ms of [0, 20, 500]) settings('control'), await wait(ms), settings('sound'), await wait(ms);
      home(); await wait(300); readers.clear(); await wait(500); return readers.size;
    });
    t.expect('only the menu still reads the controllers', left === 1, left);
  },
  // What the start screen says about the PC is true, and its words stand still whatever they say
  async pcState(t) {
    await t.wait(900); const bar = () => t.do(() => [...document.querySelectorAll('.bar .choice')].map(one => one.innerText.trim()).join()), line = () => t.do(() => document.querySelector('.state').innerText.trim());
    const places = () => t.do(() => ['h1', '.state'].map(one => document.querySelector('.about ' + one).getBoundingClientRect().top)), before = await places();
    await t.do(() => { sim.host = task => (task === 'info' ? [10, 0, 'refused'] : null); return App.watching(); }); await t.until(() => /Sunshine läuft dort nicht/.test(document.body.innerText)); const after = await places();
    t.expect('the words stand still when there is nothing to press', String(before) === String(after), [before, after]);
    const asked = await t.do(() => sim.asks.length), refused = await bar(); await press(t, 'PC ausschalten').catch(() => {}); await t.wait(100);
    t.expect('a PC without Sunshine is not woken, for it is on', /PC ausschalten/.test(refused) && /muss Sunshine am PC laufen/.test(await t.toast()) && !await t.do(n => sim.asks.slice(n).some(one => one[1] === 'wake'), asked), [refused, await t.toast()]);
    await t.do(() => { sim.host = null; sim.info.up = false; Object.assign(Pcs.active, { offUntil: Date.now() + 60000, offKind: '/s' }); return App.watching(); }); await t.until(() => /PC wecken/.test(document.body.innerText)); const goes = await line();
    await press(t, 'PC wecken'); await t.wait(100); const woken = await line(); t.expect('it goes off, and whoever wakes it reads that no longer', /geht gerade aus/.test(goes) && woken === 'Der PC ist aus oder schläft.', [goes, woken]);
    // The page looks itself: on a busy machine the answer of the PC is there before the next order from outside comes
    const asks = await t.do(async () => {
      sim.info.up = true; let ask = 0; sim.host = task => (task === 'apps' ? [ask++ ? 10 : 600, []] : null); delete Pcs.active.apps; App.gamesAt = 0; home(); await App.watching();
      const says = () => document.querySelector('.state').innerText.trim(); for (let i = 0; i < 25 && !/Ich hole/.test(says()); i++) await new Promise(done => setTimeout(done, 20)); return says();
    });
    await t.until(() => /kein Spiel/.test(document.body.innerText), 3000); const none = await line(); t.expect('a PC without games: first the app asks, then it says so', /Ich hole die Spiele/.test(asks) && /kein Spiel eingetragen/.test(none), [asks, none]);
    await press(t, 'PC ausschalten'); await t.wait(100); t.expect('… and switching off tells what is missing', /Eintrag „Desktop“/.test(await t.toast()), await t.toast());
  },
  // The PC no longer knows this TV, or another one answers at its address: OK mends that instead of failing to start a game
  async lost(t) {
    await t.wait(900); const as = (id, trouble) => t.do(({ id, trouble }) => { sim.host = task => (task === 'info' ? [10, { id, name: id === 'x' ? 'PC' : 'FREMDER', mac: id === 'x' ? '' : '66:55:44:33:22:11', https: id === 'x' ? 47984 : 1, game: 0, paired: false, trouble }] : task === 'pair' ? [60000, 0, 'silent'] : null); }, { id, trouble }).then(() => t.until(`(App.watching(), App.state.trouble === '${trouble}')`, 5000));  // it may still wait for the answer before
    await as('x', 'unknown-here'); await still(t); const one = await shows(t);
    t.expect('the PC doesn’t know this TV any more: OK pairs', one.go === 'Neu koppeln' && /kennt diesen Fernseher nicht/.test(one.line) && one.fits, one);
    await t.key('Enter'); await t.wait(400); t.expect('… and the number for it comes', await t.until(() => document.querySelector('.pin') && /^\s*\d\s*\d\s*\d\s*\d\s*$/.test(document.querySelector('.pin').innerText), 3000), await t.screen());
    await t.back(); await t.wait(400); await as('y', 'other-pc'); await still(t); const two = await shows(t); await t.key('Enter'); await t.wait(400); const { text } = await t.screen();
    t.expect('another PC answers at its address: OK searches', two.go === 'PC suchen' && /antwortet ein anderer PC/.test(two.line) && /PC hinzufügen/.test(text), [two, text]);
    const kept = await t.do(() => [Pcs.active.name, Pcs.active.mac, Pcs.active.https].join()); t.expect('… and what it says about itself is not taken for ours', /von PC antwortet/.test(two.line) && kept === 'PC,00:11:22:33:44:55,47984', [two.line, kept]);
  },
  // Sunshine sends a tiny grey picture if it has none
  // It doesn't know this TV any more, and something runs there: nothing is offered that it refuses. Without a list of games the pairing is chosen at once
  async lostGame(t) {
    await t.wait(900); await t.do(() => { const game = Pcs.active.apps[0].id; sim.host = task => (task === 'info' ? [10, { id: 'x', name: 'PC', mac: '', https: 47984, game, paired: false, trouble: 'unknown-here' }] : null); return App.watching(); }); await still(t);
    const ways = () => t.do(() => [UI.choices(UI.top).filter(one => one.closest('.foot')).map(one => one.innerText.trim()).join(), document.querySelectorAll('.tile .runs').length, UI.top.focus.innerText.trim()]), one = await ways();
    t.expect('the PC doesn’t know this TV any more, and a game runs there: its end isn’t offered', one[0] === 'PC ausschalten,Einstellungen,Favorit' && one[1] === 0, one);
    await t.do(() => { Pcs.active.apps = []; home(); }); await t.wait(400); await t.do(() => App.watching()); await t.wait(200); const two = await ways();
    t.expect('… and without a list of games "Neu koppeln" is chosen', two[0] === 'Neu koppeln,PC ausschalten,Einstellungen' && two[2] === 'Neu koppeln', two);
    await t.do(() => { sim.host = null; }); await t.until(() => (App.watching(), !App.state.trouble), 5000); await t.wait(200); const three = [await ways(), await t.do(() => !!UI.top.calm)]; t.expect('… it knows this TV again: that is not the end of a game', !/koppeln/.test(three[0][0]) && !three[1], three);
  },
  // Favourites stand in front, hidden games are gone, and the row can be sorted in three ways. The running game is always there, as the first one
  async favourites(t) {
    await t.wait(900); await games(t, ['Zebra', 'Affe', 'Igel', 'Bär', 'Wal']);
    const row = () => t.do(() => [...document.querySelectorAll('.shelf .tile')].map(one => (one.querySelector('.liked') ? '*' : one.querySelector('.runs') ? '>' : '') + one.querySelector('.name').textContent).join(' '));
    const star = () => t.do(() => { const one = [...document.querySelectorAll('.bar .choice')].find(one => /Favorit/.test(one.innerText)); return one.hidden ? 'none' : one.querySelector('.icon').innerHTML === icon('starred').innerHTML ? 'full' : 'empty'; });
    const list = async (...keys) => { for (const k of keys) { if (k === 'Enter') await t.wait(330); await t.key(k); } await still(t); };
    const before = await row(); await list('ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowRight'); const empty = await star(); await list('Enter'); const one = [await row(), await star(), await shows(t)];
    t.expect('a star for the chosen game: it goes to the front, stays chosen, and the button keeps the keys', before === 'Affe Bär Igel Wal Zebra' && empty === 'empty' && one[0] === '*Igel Affe Bär Wal Zebra' && one[1] === 'full' && one[2].at === 'Favorit' && one[2].game === 'Igel' && one[2].fits, [before, empty, one]);
    await list('ArrowUp', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'Enter'); const two = await row(); await list('ArrowUp', 'ArrowRight'); const next = await shows(t);
    t.expect('… a second one stands beside it, and the keys follow the new order', two === '*Igel *Zebra Affe Bär Wal' && next.at === 'Affe' && next.fits, [two, next]);
    t.expect('… the star shows what the chosen game is', await star() === 'empty', await star());
    // The same rows as somebody would change them in the settings
    const mark = (name, how) => t.do(([name, how]) => Pcs.mark(Pcs.active, { name }, how), [name, how]), sorted = async how => { await t.do(how => { Settings.set('sort', how); home(); }, how); await still(t); return row(); };
    await t.do(() => settings('games')); await t.wait(100); await list('ArrowRight', 'ArrowDown', 'ArrowDown', 'Enter'); await t.wait(300);
    const values = await t.do(() => [...UI.top.root.querySelectorAll('.choice')].map(one => one.innerText.trim().split('\n')[0]).join()); await list('ArrowDown', 'Enter');
    const shown = await t.do(() => [...document.querySelectorAll('.list .line')].map(one => one.querySelector('.words').firstChild.textContent + '=' + one.querySelector('.value').textContent).join()); await t.back(); await t.wait(100); await t.back(); await still(t);
    t.expect('hiding a game in the settings: from then on it is missing', values === 'Favorit,Normal,Ausgeblendet' && /^Reihenfolge=Zuletzt gespielte zuerst,Affe=Normal,Bär=Ausgeblendet,Igel=Favorit,Wal=Normal,Zebra=Favorit$/.test(shown) && await row() === '*Igel *Zebra Affe Wal', [values, shown, await row()]);
    await t.do(() => { Pcs.active.played = { Wal: { when: 5, seconds: 60 }, Zebra: { when: 9, seconds: 60 } }; }); const ways = [await sorted('last'), await sorted('name'), await sorted('pc')];
    t.expect('the three orders', ways[0] === '*Zebra *Igel Wal Affe' && ways[1] === '*Igel *Zebra Affe Wal' && ways[2] === '*Zebra *Igel Affe Wal', ways);
    await t.do(() => { sim.info.game = 23; return App.watching(); }); await still(t); const runs = await row(); await t.do(() => { sim.info.game = 0; return App.watching(); }); await still(t); const ended = await row();
    t.expect('a hidden game that runs is there, before all others, and gone again afterwards', runs === '>Bär *Zebra *Igel Affe Wal' && ended === '*Zebra *Igel Affe Wal', [runs, ended]);
    for (const name of ['Affe', 'Igel', 'Wal', 'Zebra']) await mark(name, 'hidden'); const none = await sorted('name');
    t.expect('nobody ends up without games: with all of them hidden, all are there', none === 'Affe Bär Igel Wal Zebra', none);
    const keys = () => t.do(() => UI.top.focus.innerText.trim()), none2 = [];
    await t.do(() => home()); await t.wait(300); await list('ArrowDown'); none2.push(await keys()); await t.do(() => { Pcs.active.apps = []; App.changed(); }); await t.wait(200); none2.push(await star(), await keys()); await t.do(() => home()); await t.wait(200); none2.push(await star(), await keys());
    t.expect('without games no star is offered, and the keys are not on it', none2.join() === 'PC ausschalten,none,PC ausschalten,none,Einstellungen', none2);
    const kept = await t.do(() => { Pcs.mark(Pcs.active, { name: 'Bär' }, 'first'); return JSON.stringify(Store.read('pcs')[0].marks); });  // at once, before anything else writes them
    t.expect('the marks are kept', kept === '{"Affe":"hidden","Igel":"hidden","Wal":"hidden","Zebra":"hidden","Bär":"first"}', kept);
  },
  // What the PC is asked for: every size, 90 pictures, and the full range of colours
  async pictures(t) {
    await t.wait(900); await t.do(() => { window.orders = []; const real = App.host.ask.bind(App.host); App.host.ask = (task, more) => (task === 'launch' && orders.push(more.order), real(task, more)); });
    const out = []; let words = '';
    for (const [size, fps, full] of [[480, 60, false], [720, 90, true], [1800, 120, false], [1440, 30, true], [2160, 60, false]]) {
      await t.do(([size, fps, full]) => { Settings.set('size', size); Settings.set('fps', fps); Settings.set('full', full); home(); }, [size, fps, full]); await still(t); await t.wait(300); await t.key('Enter');
      await t.until(() => document.body.classList.contains('streaming')); await t.wait(300); await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(100);
      const o = await t.do(() => orders[orders.length - 1]); out.push([o.width, o.height, o.fps, o.fullRange, o.colors].join(' ')); words += await t.do(() => formatName(Store.read('last'))) + '; ';
    }
    t.expect('the order names the size, the rate and the range', out.join() === '854 480 60 0 1,1280 720 90 1 1,3200 1800 120 0 1,2560 1440 30 1 1,3840 2160 60 0 1', out);
    t.expect('… and so does the last game', /^480p[^;]*60[^;]*; 720p[^;]*90[^;]*voller Farbbereich; 1800p[^;]*120[^;]*; 1440p[^;]*30[^;]*voller Farbbereich; 4K[^;]*60[^;]*; $/.test(words) && (words.match(/Farbbereich/g) || []).length === 2, words);
    // The same in the game, with the keys: 120 pictures and the full range
    await t.do(() => home()); await still(t); await t.wait(300); await t.key('Enter'); await t.until(() => document.body.classList.contains('streaming')); await t.wait(300);
    await t.do(() => { Play.now.openMenu('format'); window.before = orders.length; }); await t.wait(400);
    for (const key of ['ArrowDown', 'ArrowDown', 'Enter', '', 'ArrowDown', 'ArrowDown', 'Enter', '', 'ArrowUp', 'Enter', '', 'Enter']) await (key ? t.key(key) : t.wait(400));
    await t.until(() => orders.length > before && document.body.classList.contains('streaming')); await t.wait(200);
    const same = await t.do(() => [orders.length - before, ...orders.slice(-1).map(o => [o.width, o.height, o.fps, o.fullRange].join(' ')), !!Play.now]);
    t.expect('in the game the rate and the range can be changed as well', same.join() === '1,3840 2160 120 1,true', same);
    await t.until(() => Play.now.latest); const lines = await t.do(() => [Play.now.describe(), Play.now.shortly()].map(text => text.split('\n')[0]));
    t.expect('… and the figures over the picture name the range', /^4K · 120 Bilder\/s · .*voller Farbbereich · \d+ Mbit\/s$/.test(lines[0]) && !/Farbbereich/.test(lines[1]), lines);
    // A shaky thumb presses OK twice on a value: it stays a choice until somebody lets it count
    await t.do(() => { window.before = orders.length; Play.now.openMenu('format'); }); await t.wait(400); for (const key of ['ArrowDown', 'Enter', '', 'ArrowUp', '']) await (key ? t.key(key) : t.wait(400));
    await t.do(async () => { for (const type of ['keydown', 'keyup', 'keydown', 'keyup']) (document.activeElement || document.body).dispatchEvent(new KeyboardEvent(type, { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true })), await null; }); await t.wait(400);
    const twice = await t.do(() => [orders.length - before, !!UI.top.root.querySelector('.choice.on') && /Übernehmen/.test(UI.top.focus.innerText), Play.now.wish && Play.now.wish.size !== Settings.all.size].join()); await t.back(); await t.wait(300);
    t.expect('OK twice on a value chooses it, and nothing more', twice === '0,true,true', twice);
    // Left without "Übernehmen": nothing changes, and words say so. But only if something was chosen
    const left = []; for (const keys of [['ArrowDown'], ['ArrowDown', 'Enter', '', 'ArrowUp', 'Enter', '']]) { await t.do(() => { hushToast(); window.before = orders.length; Play.now.openMenu('format'); }); await t.wait(400); for (const key of keys) await (key ? t.key(key) : t.wait(400)); await t.back(); await t.wait(200); left.push([await t.toast(), await t.do(() => [Settings.all.size, orders.length - before, document.querySelector('.menu h2').innerText].join())]); }
    t.expect('… but only with "Übernehmen", and words say so', left.map(one => one[1]).join(' ') === '2160,0,Desktop 2160,0,Desktop' && !left[0][0] && /^Es bleibt, wie es war/.test(left[1][0]), left);
    await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now);
    const notes = await t.do(() => { const out = []; for (const size of CHOICES.size[1]) for (const fps of CHOICES.fps[1]) for (const mbits of CHOICES.mbits[1]) out.push(rateNote({ size: size[0], fps: fps[0], mbits: mbits[0] })); for (const size of CHOICES.size[1]) for (const fps of CHOICES.fps[1]) out.push(rateNote({ size: size[0], fps: fps[0], mbits: 5 }).replace(/^Mehr/, 'wrong')); return [out.length, out.filter(one => !/^(Wenig|Gut|Sehr gutes|Mehr)/.test(one)).length, rateNote({ size: 2160, fps: 60, mbits: 160 }), rateNote({ size: 480, fps: 60, mbits: 10 }), rateNote({ size: 2160, fps: 60, mbits: 10 }), rateNote({ size: 2160, fps: 60, mbits: 180 }), rateNote({ size: 2160, fps: 60, mbits: 150 })]; });
    t.expect('every combination of size, rate and data has words that fit', notes[0] > 200 && notes[1] === 0 && /^Sehr gutes Bild\. Braucht/.test(notes[2]) && notes[3] === 'Sehr gutes Bild' && /^Wenig/.test(notes[4]) && /^Mehr, als man sieht/.test(notes[5]) && notes[6] === notes[2], notes);
  },
  // The name of a PC in the place of its address
  async pcName(t) {
    await t.wait(700);
    await t.do(() => {
      Pcs.all = []; App.ownAddress = () => '192.168.1.5'; window.asked = []; window.net = {}; window.paired = [];
      const xml = ([name, ip, id]) => `<root status_code="200"><hostname>${name}</hostname><uniqueid>${id}</uniqueid><HttpsPort>47984</HttpsPort><LocalIP>${ip}</LocalIP></root>`;
      window.fetch = (url, { mode, signal } = {}) => new Promise((done, no) => { const { hostname, port } = new URL(url), there = net[hostname]; asked.push(hostname + ':' + port); if (signal) signal.addEventListener('abort', () => no(new Error('aborted'))); setTimeout(() => (there ? done({ text: () => Promise.resolve(mode === 'cors' ? xml(there) : '') }) : no(new TypeError('Failed to fetch'))), there ? 40 : 5); });
      const real = App.host.ask.bind(App.host); App.host.ask = (task, more) => (task === 'pair' && paired.push(more.pc), real(task, more)); sim.host = task => (task === 'pair' ? [60000, 0, 'silent'] : null);
    });
    const words = () => t.do(() => document.body.innerText.replace(/\s+/g, ' ')), ask = async (net, text) => {
      await t.do(net => { window.net = net; asked.length = paired.length = 0; address(); }, net); await t.wait(100); await t.page.keyboard.type(text); const typed = await t.do(() => document.querySelector('.field').value); await t.key('Enter');
      await t.until(() => !/Ich (suche|frage)/.test(document.body.innerText), 9000); await t.wait(100); return { typed, words: await words(), pc: await t.do(() => (paired[0] ? [paired[0].ip, paired[0].host || '', paired[0].http, paired[0].name].join() : '')), log: await t.do(() => Log.lines.slice(-3).map(([, line]) => line).join(' | ')) };
    };
    const begun = await t.do(() => { address(); return document.querySelector('.field').value; }), marks = [];
    for (const key of ['', 'ArrowDown', 'ArrowUp']) { if (key) await t.key(key), await t.wait(60); marks.push(await edge(t, '.slab')); }
    t.expect('what the field stands on is marked as long as the field is chosen, and only then', marks[0] === marks[2] && marks[0] !== marks[1], marks);
    const router = await ask({ 'spiele-pc': ['Spiele-PC', '192.168.1.20', 'one'] }, 'spiele-pc');
    t.expect('the first letter takes the place of the beginning of an address', begun === '192.168.1.' && router.typed === 'spiele-pc', [begun, router.typed]);
    t.expect('the router knows the name: the PC tells its address, and the name is kept', /Mit Spiele-PC koppeln/.test(router.words) && router.pc === '192.168.1.20,spiele-pc,47989,Spiele-PC', router);
    const search = await ask({ '192.168.1.77': ['SPIELE-PC', '192.168.1.77', 'one'], '192.168.1.8': ['Laptop', '192.168.1.8', 'two'] }, 'Spiele-PC');
    t.expect('the router doesn’t know it: the PC that calls itself so in Sunshine is found', /Mit SPIELE-PC koppeln/.test(search.words) && search.pc === '192.168.1.77,,47989,SPIELE-PC', search);
    const domain = await ask({ '192.168.1.77': ['SPIELE-PC', '192.168.1.77', 'one'] }, 'spiele-pc.fritz.box:48000');
    t.expect('… also with the domain of the router, and at another port', domain.pc === '192.168.1.77,,48000,SPIELE-PC' && await t.do(() => asked.length > 70 && asked.every(one => /:48000$/.test(one))), [domain, await t.do(() => asked.slice(0, 3))]);
    const v6 = await ask({ 'spiele-pc': ['Spiele-PC', '127.0.0.1', 'one'], '192.168.1.77': ['SPIELE-PC', '192.168.1.77', 'one'] }, 'spiele-pc');
    t.expect('a PC that was reached over IPv6 tells no usable address: the search finds it', v6.pc === '192.168.1.77,,47989,SPIELE-PC', v6);
    const space = await ask({ '192.168.1.77': ['Spiele PC', '192.168.1.77', 'one'] }, 'spiele pc');
    t.expect('in Sunshine a name may have a space', space.typed === 'spiele pc' && space.pc === '192.168.1.77,,47989,Spiele PC', space);
    const nobody = await ask({ '192.168.1.8': ['Laptop', '192.168.1.8', 'two'] }, 'spiele-pc');
    t.expect('nobody has this name: words that say so', /Einen PC mit dem Namen spiele-pc finde ich nicht/.test(nobody.words) && !nobody.pc && /nicht gefunden/.test(nobody.log), nobody);
    const wrong = []; for (const text of ['..', ' ', 'pc:x', '1.2.3']) wrong.push(/vier Zahlen mit Punkten/.test((await ask({}, text)).words));
    t.expect('what is neither an address nor a name is told', wrong.every(Boolean), wrong);
    const number = await ask({ '192.168.1.30': ['Laptop', '9.9.9.9', 'two'] }, '30');
    t.expect('an address is taken as before, whatever the PC says about itself', number.typed === '192.168.1.30' && number.pc === '192.168.1.30,,47989,Laptop', number);
    const slip = await ask({ '192.168.1.30': ['Laptop', '192.168.1.30', 'two'] }, '30 ');
    t.expect('a slip to the key beside it does not take the beginning of the address away', slip.typed === '192.168.1.30 ' && slip.pc === '192.168.1.30,,47989,Laptop', slip);
    // Later the router gives the PC another address
    const again = await t.do(async () => { const pc = { id: 'one', name: 'Spiele-PC', ip: '192.168.1.20', host: 'spiele-pc', http: 47989 }; Pcs.all = [pc]; net = { 'spiele-pc': ['Spiele-PC', '192.168.1.99', 'one'] }; asked.length = 0; const found = await App.findAgain(pc); return [found, pc.ip, asked.length]; });
    t.expect('a PC with a name is found at its new address by one question, and one more to the old one', again[0] && again[1] === '192.168.1.99' && again[2] === 2, again);
    const other = await t.do(async () => { const pc = Pcs.all[0]; net = { 'spiele-pc': ['Anderer', '192.168.1.50', 'three'], '192.168.1.60': ['Spiele-PC', '192.168.1.60', 'one'] }; asked.length = 0; const found = await App.findAgain(pc); return [found, pc.ip]; });
    t.expect('… and not mistaken for another one that has the name now', other[0] && other[1] === '192.168.1.60', other);
  },
  // Other meanings for the buttons of a controller: only games notice them
  async padButtons(t) {
    const text = () => t.do(() => document.querySelector('.list').innerText.replace(/\s+/g, ' ')), at = () => t.do(() => UI.top.focus.innerText.trim().replace(/\s+/g, ' ')), hold = (...b) => t.do(b => pad(...b), b);
    await t.wait(900); await hold(10); await t.wait(100); await hold(); await t.do(() => settings('control')); await t.wait(300);
    const calm = await text(); await hold(6, 10); await t.wait(400); const held = await text(); await hold(); await t.wait(400);
    t.expect('the settings show the controller, and what is pressed on it', /Xbox Wireless Controller Xbox · vibriert am Fernseher nicht/.test(calm) && /Gedrückt: L2, L3/.test(held), [calm, held]);
    await t.key('ArrowRight'); await t.key('ArrowDown'); await t.key('ArrowDown'); const row = await at(); await t.do(() => { pads[0] = null; }); await t.wait(400); const gone = [await text(), await at()]; await hold(); await t.wait(400); const back = await text();
    t.expect('it goes and comes back while the page is open', /^Xbox/.test(row) && /Keiner\. Verbinde ihn/.test(gone[0]) && /^Vibration/.test(gone[1]) && /Xbox Wireless Controller/.test(back), [row, gone, back]);
    await t.key('ArrowDown'); await t.key('ArrowDown'); await t.key('Enter'); await t.wait(350); await t.key('Enter'); await t.wait(350);
    const list = await t.do(() => [...UI.top.root.querySelectorAll('.choice')].map(one => one.innerText.trim().replace(/\s+/g, ' ')).join());
    t.expect('all sixteen buttons, none of them changed yet', list === 'A,B,X,Y,L1,R1,L2,R2,SELECT,START,L3,R3,Pfeil oben,Pfeil unten,Pfeil links,Pfeil rechts'.split(',').map(one => one + ' wie immer').join(), list);
    await hold(9); await t.wait(150); await hold(); await t.wait(100); const jumped = await at(); await t.key('Enter'); await t.wait(350); const now = await at(); await t.key('ArrowDown'); await t.key('ArrowDown'); const chosen = await at(); await t.key('Enter'); await t.wait(350);
    const question = await t.do(() => UI.top.root.innerText.replace(/\s+/g, ' ')); await t.key('Enter'); await t.wait(200); const map = await t.do(() => JSON.stringify(Settings.all.pads));
    t.expect('a press on the controller leads to its line', /^START/.test(jumped) && now === 'START' && chosen === 'R3', [jumped, now, chosen]);
    t.expect('two buttons change places', /Die beiden tauschen\? Dann ist R3 im Spiel START\. Sonst gibt es dort kein START mehr\./.test(question) && map === '{"Xbox Wireless Controller":{"map":[0,1,2,3,4,5,6,7,8,11,10,9,12,13,14,15]}}' && await t.do(() => localStorage.getItem('settings').includes('"pads"')), [question, map]);
    // R2 on A, and A stays what it is: no question if the old button is still somewhere, or if one becomes nothing
    await hold(7); await t.wait(150); await hold(); await t.wait(100); await t.key('Enter'); await t.wait(350); for (let i = 0; i < 9; i++) await t.key('ArrowDown'); await t.key('Enter'); await t.wait(350); const none = [await at(), await t.do(() => Settings.all.pads['Xbox Wireless Controller'].map[7])];
    t.expect('… and one can be nothing', /^R2 → Nichts/.test(none[0]) && none[1] === -1, none);
    await t.back(); await t.wait(100); const changed = await text(); t.expect('the line of the controller says that something is changed', /Xbox Wireless Controller .* angepasst/.test(changed), changed);
    await t.do(() => home()); await t.play(); await t.wait(700);
    const told = () => t.do(() => { const { link } = sim; for (let n = link[LINK.WRITTEN] - 1; n >= 0; n--) { const at = LINK.INPUT + n % LINK.SLOTS * LINK.WORDS, v = new DataView(link.buffer, 4 * at + 4, link[at] & 255); if (v.getUint32(4, true) === 0x0c) return [v.getUint16(16, true), v.getUint8(18), v.getUint8(19)].join(); } return ''; });
    const game = []; for (const b of [9, 11, 7, 6, 0]) { await hold(b); await t.wait(150); game.push(await told()); await hold(); await t.wait(150); }
    t.expect('in the game START is R3, R3 is START, R2 is nothing, and the others are what they were', game.join(' ') === '128,0,0 16,0,0 0,0,0 0,255,0 4096,0,0', game);
    await hold(8, 9); await t.wait(1300); const menu = await t.do(() => !!document.querySelector('.menu')); await hold(); await t.wait(200);
    t.expect('… SELECT and START still open the menu', menu); await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(500);
    await t.do(() => settings('control')); await t.wait(100); await t.key('ArrowRight'); await t.key('ArrowDown'); await t.key('ArrowDown'); await t.key('Enter'); await t.wait(350); const ways = await t.do(() => UI.top.root.innerText.replace(/\s+/g, ' ')); await t.key('ArrowRight'); await t.key('ArrowRight'); await t.key('Enter'); await t.wait(200);
    t.expect('back to the beginning by one button', /3 Tasten sind umbelegt\./.test(ways) && /Auf Anfang/.test(ways) && await t.do(() => JSON.stringify(Settings.all.pads)) === '{}' && !/angepasst/.test(await text()), [ways, await t.do(() => Settings.all.pads)]);
  },
  // Two buttons that changed places go back together, and what the reset of all settings says is what it does
  async padBack(t) {
    await t.wait(900); const id = 'Xbox Wireless Controller', map = () => t.do(id => (Settings.all.pads[id] || { map: [] }).map.join(), id), as = (...first) => first.concat(Array.from({ length: 16 }, (_, i) => i).slice(first.length));
    const pick = async (line, to, start) => { await t.do(([id, start]) => { Settings.set('pads', start ? { [id]: { map: start } } : {}); settings('control'); padButtons(id, 1); }, [id, start]); await t.do(line => { [...UI.top.root.querySelectorAll('.choice')][line].press(); }, line); await t.wait(350); await t.do(to => { [...UI.top.root.querySelectorAll('.choice')][to].press(); }, to); await t.wait(200); return [await map(), await t.do(() => !!document.querySelector('.box'))].join(' '); };
    const ways = [await pick(0, 0, as(1, 0)), await pick(1, 1, as(1, 0)), await pick(0, 0, as(1, 2, 0)), await pick(0, 1, as())], three = await pick(2, 1, as(1, 0)), question = await t.do(() => (document.querySelector('.box') || document.body).innerText.replace(/\s+/g, ' ')); await t.wait(200); await t.key('Enter'); await t.wait(200); const swapped = await map();
    t.expect('one of two that changed places goes back: the other one too, without a question', ways[0] === ' false' && ways[1] === ' false', ways);
    t.expect('… of three in a circle the other two change places, if wished', ways[2] === as(1, 2, 0).join() + ' true' && ways[3] === as().join() + ' true', ways);
    t.expect('a third one takes the place of one that is moved: the question names the one that has it now', /Dann ist A im Spiel X\. Sonst gibt es dort kein X mehr/.test(question) && swapped === as(2, 0, 1).join(), [three, question, swapped]);
    await t.do(() => { UI.top.back(); home(); }); await t.do(id => { Settings.set('pads', { [id]: { map: [1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] } }); Settings.set('fps', 120); Pcs.mark(Pcs.active, Pcs.active.apps[0], 'hidden'); settings('more'); }, id);
    await press(t, 'Alles auf Anfang'); await t.wait(400); const words = await t.do(() => document.querySelector('.box').innerText.replace(/\s+/g, ' ')); await press(t, 'Zurücksetzen'); await t.wait(200);
    const after = await t.do(() => [Settings.all.fps, JSON.stringify(Settings.all.pads), Object.values(Pcs.active.marks).join()]);
    t.expect('all settings back to the beginning: the controllers too, the marks of the games stay, and the question says so', /angepasste Controller .* Favoriten und ausgeblendete Spiele bleiben/.test(words) && after.join() === '60,{},hidden', [words, after]);
  },
  // Even motion or a quick reaction: the choice reaches the picture module at the next start and after a break, and lasts. Nonsense doesn't
  async priority(t) {
    await t.wait(900); const line = () => t.do(() => [...document.querySelectorAll('.choice')].find(one => /Priorität beim Spielen/.test(one.innerText)).innerText.replace(/\s+/g, ' ')), told = async () => { await t.do(() => { sim.settings = null; home(); }); await t.play(); await t.until(() => sim.settings && document.body.classList.contains('streaming')); return t.do(() => sim.settings.even); };
    const out = async () => { await t.do(() => Play.now.leave()); await t.until(() => !Play.now); await t.wait(400); };
    const first = await told(); await out(); await t.do(() => settings('more')); const before = await line();
    const turn = () => t.do(() => { [...document.querySelectorAll('.choice')].find(one => /Priorität beim Spielen/.test(one.innerText)).press(); }).then(() => t.wait(200)); await turn(); await turn(); const twice = await line(); await turn();
    const after = await line(), kept = await t.do(() => localStorage.getItem('slipstream.settings') || JSON.stringify(Store.read('settings', {}))), second = await told();
    await t.do(() => { sim.settings = null; sim.say({ kind: 'end', reason: 'gone', code: 0 }); }); await t.until(() => sim.settings, 9000); const third = await t.do(() => sim.settings.even); await out();
    t.expect('at first the motion counts, OK changes to the other choice and back, and each one says what it means', first === 1 && /kurz warten, .* seltener ruckeln Flüssige Bewegung$/.test(before) && twice === before && /etwas früher.* öfter kurz Schnelle Reaktion$/.test(after), [first, before, after]);
    t.expect('… the other choice is kept, and the picture module gets it at the next start and after a break',  kept === '{"even":false}' && second === 0 && third === 0, [after, kept, second, third]);
    const old = await t.do(() => [false, true, null, 0, 'Aus', undefined, []].map(even => { Store.write('settings', even === undefined ? {} : { even }); Settings.reload(); return Settings.all.even; }));
    await t.do(() => { Store.write('settings', { even: false }); Settings.reload(); Settings.reset(); }); const reset = await told(); await out();
    t.expect('… what another version has left there counts if it makes sense, and the reset brings the even motion back', old.join() === 'false,true,true,true,true,true,true' && reset === 1, [old, reset]);
  },
  // A stick that rests beside its middle and doesn't reach its ends
  async padSticks(t) {
    const words = () => t.do(() => UI.top.root.querySelector('.about').innerText.replace(/\s+/g, ' ')), at = () => t.do(() => UI.top.focus.innerText.trim()), id = 'Xbox Wireless Controller';
    const axes = (...a) => t.do(a => { pads[0].axes = a; }, a), turn = (left, right, rounds = 1.2) => t.do(async ([left, right, rounds]) => { for (let i = 0; i < 40 * rounds; i++) { const w = i / 40 * 2 * Math.PI; pads[0].axes = [0.1 + left * Math.sin(w), left * -Math.cos(w), right * Math.sin(w), right * -Math.cos(w)]; await new Promise(d => setTimeout(d, 25)); } pads[0].axes = [0.1, 0, 0, 0]; }, [left, right, rounds]);
    await t.wait(900); await t.do(() => { pad(10); }); await t.wait(100); await t.do(() => { pad(); }); await axes(0.1, 0, 0, 0); await t.do(id => { settings('control'); padSticks(id); }, id);
    const before = await words(); await t.do(async () => { for (let i = 0; i < 30; i++) { pads[0].axes = [i % 2 ? 0.5 : 0, 0, 0, 0]; await new Promise(d => setTimeout(d, 20)); } }); await t.key('Enter'); const moves = await words(); await axes(0.1, 0, 0, 0); await t.wait(700); await t.key('Enter'); const round = [await words(), await at()];
    t.expect('first both sticks have to rest', /Lass beide Sticks los/.test(before) && /Da bewegt sich noch etwas/.test(moves) && /Drück jetzt beide Sticks/.test(round[0]) && round[1] === 'Fertig', [before, moves, round]);
    await axes(0.1, -0.8, 0, 0); await t.wait(100); const up = await t.do(() => { const ring = document.querySelector('.ring'), middle = ring.getBoundingClientRect(), ball = ring.querySelector('b').getBoundingClientRect(), line = ring.querySelector('.lit').getBoundingClientRect(); return [ball.top + ball.height / 2 - middle.top - middle.height / 2, line.top + line.height / 2 - middle.top - middle.height / 2, line.left + line.width / 2 - middle.left - middle.width / 2].map(Math.round); });
    t.expect('the stick up: the dot goes up, and the line at the top lights', up[0] < -100 && up[1] < -200 && Math.abs(up[2]) < 5, up);
    await turn(0.8, 0.8, 0.4); await t.key('Enter'); const half = await words(); const kept = await t.do(() => JSON.stringify(Settings.all.pads));
    t.expect('half a round isn’t enough', /Es leuchten noch nicht alle Striche/.test(half) && kept === '{}', [half, kept]);
    await turn(0.8, 0.3); const lit = await t.do(() => [...document.querySelectorAll('.ring')].map(one => one.querySelectorAll('.lit').length).join()), where = await at(); await t.key('Enter'); await t.wait(100);
    const { [id]: { sticks } } = await t.do(() => Settings.all.pads), toast = await t.toast(), near = (a, b) => a.every((value, i) => Math.abs(value - b[i] * 32767) < 330);
    t.expect('the left one went all the way, the right one didn’t: the lines say so, and the sticks move nothing else here', /^16,\d$/.test(lit) && where === 'Fertig', [lit, where]);
    t.expect('… what is kept: where it rests, and just before its ends', /Der linke Stick ist eingestellt/.test(toast) && near(sticks[0], [0.1, 0.1 - 0.784, 0.1 + 0.784]) && near(sticks[1], [0, -0.784, 0.784]) && JSON.stringify(sticks.slice(2)) === '[[0,-32767,32767],[0,-32767,32767]]', [toast, sticks]);
    await t.do(id => padSticks(id), id); await t.wait(700); await t.key('Enter'); await turn(0.9, 0.9, 1.1); await t.back(); await t.wait(100); t.expect('called off: everything stays', JSON.stringify(sticks) === JSON.stringify(await t.do(id => Settings.all.pads[id].sticks, id)) && /Steuerung/.test(await t.do(() => document.body.innerText)));
    await t.do(() => { pads[0].axes = [0, 0, 0, 0]; home(); }); await t.play(); await t.wait(700);
    const told = () => t.do(() => { const { link } = sim; for (let n = link[LINK.WRITTEN] - 1; n >= 0; n--) { const at = LINK.INPUT + n % LINK.SLOTS * LINK.WORDS, v = new DataView(link.buffer, 4 * at + 4, link[at] & 255); if (v.getUint32(4, true) === 0x0c) return [20, 22, 24, 26].map(i => v.getInt16(i, true)); } return []; });
    const game = []; for (const a of [[0.1, 0, 0, 0], [0.9, -0.8, 0.5, -1], [-0.7, 0.8, -1, 0.5], [0.492, 0, 0, 0]]) { await axes(...a); await t.wait(150); game.push(await told()); }
    const fits = game.length === 4 && game[0].every(value => Math.abs(value) < 100) && game[1].join() === '32767,32767,16384,32767' && game[2].join() === '-32767,-32767,-32767,-16383' && Math.abs(game[3][0] - 16384) < 400;
    t.expect('in the game it rests in the middle and reaches its ends, and the other one is what it was', fits, game);
    await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(300);
    // A worn one rests far beside its middle, and beyond its end on this side the controller can't tell
    await t.do(id => { Settings.set('pads', {}); settings('control'); pads[0].axes = [0.3, 0, 0, 0]; padSticks(id); }, id); await t.wait(700); await t.key('Enter');
    await t.do(async () => { for (let i = 0; i < 48; i++) { const w = i / 40 * 2 * Math.PI; pads[0].axes = [Math.min(1, 0.3 + Math.sin(w)), -Math.cos(w), 0, 0]; await new Promise(d => setTimeout(d, 25)); } pads[0].axes = [0.3, 0, 0, 0]; }); await t.key('Enter'); await t.wait(100);
    const worn = await t.do(id => (Settings.all.pads[id] || { sticks: [] }).sticks[0], id); t.expect('a worn stick can be set up as well', worn && near(worn, [0.3, 0.3 - 0.98, 0.3 + 0.686]), worn);
    await t.do(id => { pads[0] = null; settings('control'); padSticks(id); }, id); await t.wait(400); await t.key('Enter'); t.expect('without the controller: words that say so', /nicht verbunden/.test(await words()), await words());
  },
  // Two controllers of the same kind have the same name, but each line is for its own. And no press of an arrow gets lost there
  async twoPads(t) {
    await t.wait(900); await t.do(() => { window.two = (i, axes, ...b) => { pads[i] = { id: 'Xbox Wireless Controller', index: i, connected: true, mapping: 'standard', axes, buttons: Array.from({ length: 17 }, (_, k) => ({ pressed: b.includes(k), value: b.includes(k) ? 1 : 0 })) }; }; window.rest = [0, 0, 0, 0]; two(0, rest, 10); two(1, rest, 10); });
    await t.wait(200); await t.do(() => { two(0, rest); two(1, rest); settings('control'); }); await t.wait(300);
    const open = async what => { await t.do(() => { const rows = [...document.querySelectorAll('.list .choice')].filter(one => /Xbox Wireless/.test(one.innerText)); UI.select(rows[1]); rows[1].press(); }); await t.wait(400); await press(t, what); await t.wait(700); };
    await open('Sticks einstellen'); await t.key('Enter'); await t.wait(100);
    const round = i => t.do(async i => { for (let k = 0; k < 48; k++) { const w = k / 40 * 2 * Math.PI, x = Math.sin(w), y = -Math.cos(w); two(i, [x, y, x, y]); await new Promise(d => setTimeout(d, 25)); } two(i, rest); return document.querySelectorAll('.lit').length; }, i), first = await round(0), second = await round(1);
    t.expect('the second of two equal controllers: its own sticks light the lines, those of the first one don’t', first === 0 && second === 32, [first, second]);
    const moved = await t.do(async () => { const out = [], sleep = ms => new Promise(d => setTimeout(d, ms)); for (let i = 0; i < 16; i++) { const before = UI.top.focus.innerText.trim(); two(1, rest, before === 'Fertig' ? 15 : 14); await sleep(90 + 3 * i); two(1, rest); await sleep(130 + 3 * i); out.push(before !== UI.top.focus.innerText.trim()); } return out; });
    t.expect('every press of an arrow counts', moved.every(Boolean), moved.filter(Boolean).length + ' of ' + moved.length);
    await t.back(); await t.wait(200); await open('Tasten umbelegen'); const at = async i => { await t.do(i => { two(i, rest, 4); }, i); await t.wait(200); await t.do(i => { two(i, rest); }, i); await t.wait(100); return t.do(() => UI.top.focus.innerText.trim().replace(/\s+/g, ' ')); }, jumps = [await at(0), await at(1)];
    t.expect('… and the list jumps to the button of this one', /^A /.test(jumps[0]) && /^L1 /.test(jumps[1]), jumps);
  },
  // The router has given the PC another address. The old one belongs to a thing that refuses now, or to nobody
  async newAddress(t) {
    await t.until(() => App.host); await t.wait(700);
    const begin = (host, net, old, watches, port = 47989, own = '192.168.1.5') => t.do(([host, net, old, watches, port, own]) => {
      const xml = ([name, ip]) => `<root status_code="200"><hostname>${name}</hostname><uniqueid>${Pcs.active.id}</uniqueid><HttpsPort>47984</HttpsPort><LocalIP>${ip}</LocalIP></root>`;
      Object.assign(window, { net, asked: [], begun: performance.now() }); window.own = own; App.ownAddress = () => window.own; App.searched = watches ? null : Pcs.active;
      window.fetch = url => new Promise((done, no) => { const { hostname: name, port } = new URL(url); asked.push(name); setTimeout(() => (window.net[name] && +port === Pcs.active.http ? done({ text: () => Promise.resolve(xml(window.net[name])) }) : no(new TypeError('x'))), 10); });
      window.really = window.really || App.host.ask.bind(App.host); window.infos = 0; App.host.ask = (task, more) => { window.to = more && more.pc && more.pc.ip; infos += task === 'info'; return really(task, more); };
      sim.host = task => (task === 'info' && to !== '192.168.1.99' ? old : null); Object.assign(Pcs.active, { ip: '192.168.1.20', http: port }); if (host) Pcs.active.host = host; else delete Pcs.active.host;
      Object.assign(App.state, { asked: false, here: false, trouble: '' }); home(); if (!watches) App.watching = () => {}, setTimeout(() => (asked.length = 0), 350);
    }, [host, net, old, watches, port, own]).then(() => t.wait(watches ? 0 : 400)), PC = { '192.168.1.99': ['PC', '192.168.1.99'] }, named = Object.assign({ 'spiele-pc': ['PC', '192.168.1.99'] }, PC), REFUSES = [10, 0, 'refused', 'refused 111'];
    await begin('spiele-pc', named, REFUSES, true); await t.until(() => App.state.here, 3000);
    const start = await t.do(() => [Pcs.active.ip, App.state.here, App.state.trouble, asked.join()]);
    t.expect('something refuses at the old address: the start screen asks for the name and has the PC again', start.join(' ') === '192.168.1.99 true  spiele-pc,192.168.1.20', start);
    await begin('spiele-pc', Object.assign({ '192.168.1.20': ['PC', '192.168.1.20'] }, named), null); const both = await t.do(async () => [await App.findAgain(Pcs.active), Pcs.active.ip]);
    t.expect('it answers at two addresses, by cable and by Wi-Fi: it stays at the one it had', both.join(' ') === 'true 192.168.1.20', both);
    await begin('', PC, REFUSES, true, 47989, ''); await t.wait(400); const none = await t.do(() => { own = '192.168.1.5'; App.watching(); return asked.length; });
    t.expect('the TV has no address of its own at first: it looks through the network as soon as it has one', none === 0 && await t.until(() => App.state.here && Pcs.active.ip === '192.168.1.99', 6000), [none, await t.do(() => [Pcs.active.ip, asked.length])]);
    await begin('spiele-pc', {}, REFUSES, true); await t.wait(500); const all = await t.do(() => asked.length); await t.do(() => { asked.length = 0; return App.watching(); }); await t.wait(500); const next = await t.do(() => asked.join());
    t.expect('nobody has the name: the whole network once, after that the name alone', all === 254 && next === 'spiele-pc', [all, next]);
    await begin('', {}, [10, 0, 'silent'], true); await t.wait(600); await t.do(PC => { net = PC; asked.length = 0; return App.watching(); }, PC); await t.wait(300); const quiet = await t.do(() => asked.length); await press(t, 'PC wecken'); await t.wait(200); await t.do(() => App.watching());
    t.expect('somebody wakes a PC that has another address then: the start screen looks for it once more', quiet === 0 && await t.until(() => App.state.here && Pcs.active.ip === '192.168.1.99', 6000), [quiet, await t.do(() => [Pcs.active.ip, asked.length, App.state])]);
    await begin('spiele-pc', { 'spiele-pc': ['PC', '192.168.1.20'] }, REFUSES, true); await t.wait(1500); const calm = await t.do(() => [infos, asked.length]);
    t.expect('the name leads to the same address, and only the module is refused there: no question after the other', calm.join() === '1,1', calm);
    await begin('', PC, REFUSES, false, 48000); await t.key('Enter'); const came = await t.until(() => document.body.classList.contains('streaming'), 7000);
    t.expect('… and a game starts at the new address, found by its number and its own port', came && await t.do(() => Pcs.active.ip) === '192.168.1.99', (await t.screen()).text);
    await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await begin('spiele-pc', {}, REFUSES); await t.key('Enter'); const told = await t.until(() => /Sunshine läuft am PC nicht/.test(document.body.innerText), 9000);
    t.expect('Sunshine doesn’t run anywhere: words soon, and one look at the network', told && await t.do(() => asked.filter(one => one !== 'spiele-pc').length === 253 && performance.now() - begun < 8000), await t.do(() => [asked.length, performance.now() - begun, document.querySelector('.box') && document.querySelector('.box').innerText]));
  },
  // … and it was off: it only comes back after the first look for it
  async lateAddress(t) {
    await t.until(() => App.host); await t.wait(700);
    await t.do(() => {
      const xml = `<root status_code="200"><hostname>PC</hostname><uniqueid>${Pcs.active.id}</uniqueid><HttpsPort>47984</HttpsPort><LocalIP>192.168.1.99</LocalIP></root>`, really = App.host.ask.bind(App.host); let up = false, to; setTimeout(() => (up = true), 18000);
      window.asked = []; App.ownAddress = () => '192.168.1.5'; window.fetch = url => new Promise((done, no) => { if (Play.now) asked.push(new URL(url).hostname); setTimeout(() => (up && /spiele-pc|\.99$/.test(new URL(url).hostname) ? done({ text: () => Promise.resolve(xml) }) : no(new TypeError('x'))), 10); });
      const begun = performance.now(); App.host.ask = (task, more) => { to = more && more.pc && more.pc.ip; return really(task, more); }; sim.host = task => (task !== 'info' || up && to === '192.168.1.99' ? null : performance.now() - begun < 8000 ? [1500, 0, 'silent'] : [10, 0, 'refused', 'refused 111']);
      Object.assign(Pcs.active, { ip: '192.168.1.20', host: 'spiele-pc' }); Object.assign(App.state, { asked: false, here: false, trouble: '' }); home(); App.watching = () => {};
    });
    await t.wait(300); await t.key('Enter'); const came = await t.until(() => document.body.classList.contains('streaming'), 42000), looks = await t.do(() => asked.filter(one => one === 'spiele-pc').length);
    t.expect('the PC wakes slowly and has another address then, and something else refuses at the old one: found by a later look', came && looks === 2, [came, looks, (await t.screen()).text]);
  },
  // Sunshine can have the same name twice. The mark belongs to the name, so both lines have to say it
  async sameName(t) {
    await t.wait(900); await games(t, ['Doppelt', 'Doppelt', 'Anderes']); await t.do(() => settings('games')); await t.until(() => document.querySelectorAll('.list .choice').length === 4); await t.wait(300);
    const rows = () => t.do(() => [...document.querySelectorAll('.list .choice')].slice(1).map(one => one.innerText.trim().replace(/\s+/g, ' ')).join(', ')), before = await rows();
    await t.do(() => { const one = [...document.querySelectorAll('.list .choice')].filter(one => /Doppelt/.test(one.innerText))[1]; UI.select(one); one.press(); }); await t.wait(400); await t.do(() => { [...UI.top.root.querySelectorAll('.choice')].find(one => /^Ausgeblendet/.test(one.innerText.trim())).press(); }); await t.wait(200);
    const after = await rows(), at = await t.do(() => [...document.querySelectorAll('.list .choice')].indexOf(UI.top.focus));
    t.expect('two games of the same name are hidden together, both lines say so, and the choice stays where it was', before === 'Anderes Normal, Doppelt Normal, Doppelt Normal' && after === 'Anderes Normal, Doppelt Ausgeblendet, Doppelt Ausgeblendet' && at === 3, [before, after, at]);
  },
  async tinyPicture(t) {
    await t.wait(900);
    const kept = await t.do(async () => {
      const paint = async (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').fillRect(0, 0, w, h); return new Uint8Array(await (await new Promise(d => c.toBlob(d))).arrayBuffer()); };
      const tiny = await Pictures.keep('x', 7, await paint(130, 180)), real = await Pictures.keep('x', 8, await paint(600, 900)), image = new Image(); image.src = real; await image.decode();
      return [tiny, image.width + 'x' + image.height, await Pictures.url('x', 7)];
    });
    t.expect('the tiny picture that stands for none counts as none, a real one is kept at the size of the screen', kept[0] === '' && kept[1] === '600x800' && kept[2] === '', kept);
  },
  // The first screen of all: its words can be read whether no PC, one or two are found
  // Every list of values, in the settings and over a game: all its words are on the screen when their line is chosen
  async values(t) {
    await t.wait(900); const cut = [], seen = [];
    const through = async where => {
      for (const n of await t.do(() => UI.choices(UI.top).flatMap((one, i) => (one.matches('.line') && !/^(|An|Aus)$/.test((one.querySelector('.value') || {}).textContent || '') ? [i] : [])))) {
        if (!await t.do(n => { const page = UI.top, one = UI.choices(page)[n]; UI.select(one); one.press(); return UI.top !== page || (one.press(), false); }, n)) continue;  // one of two values has no list
        await t.wait(30); await still(t); await t.do(() => UI.select(UI.choices(UI.top)[0]));
        for (let more = true; more;) {
          await still(t);
          const { words, right, bottom, last } = await t.do(() => { const one = UI.top.focus, range = document.createRange(); range.selectNodeContents(one); const a = range.getBoundingClientRect(), all = UI.choices(UI.top); return { words: one.innerText.replace(/\s+/g, ' '), right: a.right, bottom: one.getBoundingClientRect().bottom, last: one === all[all.length - 1] }; });
          seen.push(where + ': ' + words); if (right > 1910 || bottom > 1080) cut.push([where, words, Math.round(right), Math.round(bottom)]);
          more = !last; if (more) await t.key('ArrowDown');
        }
        await t.back(); await t.wait(30);
      }
    };
    for (const section of ['picture', 'sound', 'control', 'more']) await t.do(section => settings(section), section), await through(section);
    await t.do(() => void home()); await t.wait(400); await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.do(() => Play.now.openMenu('format')); await through('over a game');
    t.expect('all words of all lists of values are on the screen', !cut.length && seen.length > 60, cut.length ? cut : seen.length);
  },
  // The row at the bottom holds the usual names of a PC beside everything else, and a longer one gives way
  async foot(t) {
    await t.wait(700); const seen = []; await t.do(() => { Pcs.all.push({ id: 'y', name: 'Zweiter', ip: '1.2.3.9', apps: [] }); });
    for (const name of ['DESKTOP-ABCDEFG', 'WOHNZIMMER-PC-1', 'Der große Spiele-PC im Arbeitszimmer']) {
      await t.do(name => { sim.host = task => (task === 'info' ? [10, { id: Pcs.active.id, name, mac: '', https: 47984, game: 999, paired: true, codecs: { h264: true, hevc: true, hevc10: true, av1: true, av110: true } }] : null); home(); }, name); await t.wait(400);
      seen.push(await t.do(() => { const all = [...document.querySelectorAll('.foot .button, .foot .brand, .foot .clock')].filter(one => one.offsetWidth), at = all.map(one => one.getBoundingClientRect()), words = document.querySelector('.machine .words'); return [words.innerText, words.scrollWidth > words.clientWidth, all.length, at.every((box, i) => !i || box.left >= at[i - 1].right - 1), Math.round(at[at.length - 1].right)]; }));
    }
    t.expect('the row at the bottom has room for the name of the PC', seen.every(([, cut, n, apart, right], i) => cut === (i === 2) && n === 7 && apart && right <= 1860), seen);
  },
  // The last strip leans out of the screen: nothing of its name may be lost there. The list is in the order of the alphabet
  // Below a long name, and with a third line of figures, the last row of the menu over a game is on the screen too, and nothing moves when the figures change
  async longMenu(t) {
    await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(300); const wrong = [];
    for (const name of ['Desktop', 'Kingdom Come: Deliverance II', 'The Legend of the Seven Kingdoms and the Very Long Subtitle Nobody Reads']) {
      const looks = await t.do(name => [false, true].map(off => {
        const game = Play.now, look = () => [...document.querySelectorAll('.menu .choice')].map(one => one.getBoundingClientRect()).map(b => [b.left, b.top, b.bottom].map(Math.round));
        if (game.menu) game.closeMenu();
        Object.assign(game, { app: { ...game.app, name }, latest: { rate: 118, mbits: 147, pcMs: 13.4 } }); game.stream.jerk = off ? { at: performance.now(), why: 'Fernseher ließ ein Bild aus' } : null; game.stream.order.hdr = true; game.stream.hdr = off ? null : {}; game.openMenu();
        const first = look(), now = document.querySelector('.menu .now'), over = now.scrollHeight > now.clientHeight;
        game.stream.jerk = { at: performance.now() - 23000, why: 'Bild ging unterwegs verloren' }; game.stream.hdr = null; game.menuLine.textContent = game.shortly();
        return { first, moved: '' + look() !== '' + first, over };
      }), name);
      for (const { first, moved, over } of looks) if (first.length !== 9 || first[8][2] > 1060 || moved || over) wrong.push([name, first[8], moved, over]);
    }
    t.expect('the menu over a game: all rows are on the screen, whatever stands above them', !wrong.length, wrong);
  },
  // Whoever opens the menu over the game because of a jerk reads there where it came from
  async lastJerk(t) {
    await t.play(); await t.until(() => Play.now.stream && Play.now.stream.playing); await t.wait(300);
    const lines = await t.do(() => {
      const s = Play.now.stream, w = s.picture.words, real = [performance.now, s.player.counters], all = {}; let now = 2e6, tv = { taken: 0, dropped: 0, shown: 0, time: 0 }; performance.now = () => now;
      s.player.counters = () => tv; Object.assign(s, { countedAt: now, good: now, fedAt: now, heardAt: now, arranged: now, moving: 0, still: 0, asleep: 0, seconds: 0 }); clearInterval(s.timer); clearInterval(s.watch);
      const second = (more = {}, out = 0) => {
        now += 1000; for (const [name, n] of Object.entries(Object.assign({ frames: 60, packets: 100 }, more))) w[s.picture.at + PICTURE.indexOf(name)] += n;
        s.sound.words[s.sound.at] += 200; tv = { taken: tv.taken + 60, dropped: tv.dropped + out, shown: tv.shown + 60 - out, time: 0 }; Atomics.add(s.link, LINK.HEARD, 1); s.good = s.fedAt = s.heardAt = now; s.asleep = s.still = 0; s.second();
      };
      const line = name => (all[name] = Play.now.shortly().split('\n')[2] || '');
      for (let i = 0; i < 10; i++) second({}, 1);  // the first seconds say nothing
      line('begins'); second({}, 0); second({ lost: 1, left: 3, appendMaxUs: 84200, sleptMaxUs: 3000 }, 1); second({ left: 2 }); line('lost'); second({ frames: 59, hops: 1 }); line('late there'); for (let i = 0; i < 5; i++) second(); second({ skipped: 1, left: 5 }); line('left out there');
      for (let i = 0; i < 3; i++) second({ frames: 24, hops: 24 }); line('a film'); second({ late: 1 }, 1); line('late here'); const heard = [w[s.picture.dropped]], hear = () => heard.push(w[s.picture.dropped] - heard[0]); second({}, 1); hear(); line('the TV'); second({ late: 1 }); line('late, but nobody saw it'); for (let i = 0; i < 8; i++) second(); line('9 s ago'); s.menu(true); second({}, 2); hear(); second({ refused: 1 }); line('under the menu'); s.menu(false); second({}, 3); hear(); for (let i = 0; i < 3; i++) second({ frames: 0, left: 60 }); for (let i = 0; i < 30; i++) second(); line('long ago');
      s.balance(); all.log = (Log.lines.filter(l => /Letzte Ruckler/.test(l[1])).pop() || [0, ''])[1].split(': ').pop();
      // Behind another app the TV throws away what comes, and tells it when the app is back
      const had = s.picture.sum.lost, listed = s.jerks.length, more = () => [s.picture.sum.lost - had, s.jerks.length - listed].join();
      sim.hide(true); second({ frames: 0, lost: 300, refused: 60 }); sim.hide(false); second({ lost: 200, refused: 1 }, 3); hear(); all['behind another app'] = more(); for (let i = 0; i < 3; i++) second(); second({ lost: 2 }); all['back again'] = more(); second({}, 4); hear();
      Play.now.setNumbers(true); for (let i = 0; i < 9; i++) second({}, 1); hear(); Play.now.setNumbers(false); second(); for (let i = 0; i < 9; i++) second({}, 1); hear(); all.heard = heard.slice(1).join(); all.early = s.early;
      s.looks = s.looks || 1; s.balance(); all.table = [...(Log.lines.filter(l => /je Achtel/.test(l[1])).pop() || [0, ''])[1].split(', nach')[0].matchAll(/\d+\/(\d+)/g)].reduce((sum, one) => sum + +one[1], 0);
      for (let i = 0; i < 30; i++) second(); s.tells = 0; second({}, 60); line('calls all of them left out'); second({}, 58); line('… some of them a moment later'); s.tells = 6; second({}, 60); line('the same, but it can count');
      const lost = s.picture.sum.lost; sim.hide(true); w[s.picture.at + PICTURE.indexOf('lost')] += 450; sim.hide(false); all.end = s.summary().picture.lost - lost;
      performance.now = real[0]; s.player.counters = real[1]; Play.now.openMenu(); all.menu = document.querySelector('.menu .now').textContent; return all;
    });
    const wish = { log: '25F 24S 20P 14P 12V84', begins: '', lost: 'Ruckler vor 1 s: Bild ging unterwegs verloren', 'late there': 'Ruckler vor 1 s: Bild fehlte schon am PC', 'left out there': 'Ruckler vor 1 s: Bild fehlte schon am PC', 'a film': 'Ruckler vor 3 s: Bild fehlte schon am PC',
      'late here': 'Ruckler vor 1 s: Bild kam zu spät an', 'the TV': 'Ruckler vor 1 s: Fernseher ließ ein Bild aus', 'late, but nobody saw it': 'Ruckler vor 1 s: Fernseher ließ ein Bild aus', '9 s ago': 'Ruckler vor 9 s: Fernseher ließ ein Bild aus', 'under the menu': 'Ruckler vor 11 s: Fernseher ließ ein Bild aus', 'long ago': '', 'behind another app': '0,0', 'back again': '2,1', 'calls all of them left out': '', '… some of them a moment later': '', 'the same, but it can count': 'Ruckler vor 1 s: Fernseher ließ ein Bild aus' };
    t.expect('… and what the TV leaves out under the menu, behind another app or because of new figures over the picture doesn’t make the hand-over look for a better moment', /^1,1,1,1,5,(9,18|10,19)$/.test(lines.heard) && +lines.heard.split(',').pop() === lines.table, [lines.heard, lines.table]);
    t.expect('… a look into another app counts as a new start, and what gets lost behind it stays out of the figures at the end as well, like what the menu costs', lines.early === 18 && !lines.end, [lines.early, lines.end]);
    t.expect('the menu over the game says where the last jerk came from, and the log when and why it jerked', Object.keys(wish).every(name => lines[name] === wish[name]), lines);
  },
  // What the TV hears about the brightness of an HDR game: changed in the running picture, and already in the first one
  // A row that begins further left is wider, needs a line less, and all below it move up
  async leaning(t) {
    const off = () => t.do(() => [...UI.top.root.querySelectorAll('.slant > .choice, .slant > .row')].map(one => one.innerText.split('\n')[0].slice(0, 24) + ' ' + Math.round((parseFloat(one.style.marginLeft) + (one.offsetTop + one.offsetHeight / 2) * LEAN) * 10) / 10));
    const all = {}; for (const name of ['picture', 'sound', 'control', 'more']) { await t.do(name => settings(name), name); await t.wait(100); all[name] = await off(); }
    await t.do(() => home()); await t.play(); await t.until(() => document.body.classList.contains('streaming') && Play.now.stream.hdr); await t.wait(300);
    for (const name of ['main', 'format', 'power', 'keys']) { await t.do(name => (name === 'main' ? Play.now.openMain() : Play.now.openMenu(name)), name); await t.wait(100); all[name] = await off(); }
    t.expect('every row begins at the cut, also below one whose words need a line less than at first', Object.values(all).every(rows => rows.length && rows.every(one => Math.abs(+one.split(' ').pop()) < 1)), all);
  },
  async brightness(t) {
    const all = () => t.do(() => { const p = Play.now.stream.picture, v = new DataView(p.words.buffer); return { on: p.words[p.light / 4], data: Array.from({ length: 12 }, (_, i) => v.getUint16(p.light + 24 + 2 * i, true)).join(' '), keys: Atomics.load(sim.link, LINK.KEY), starts: sim.log.filter(l => /ask launch/.test(l)).length }; });
    const press = () => t.do(async () => { if (!Play.now.menu) Play.now.openMenu('format'); const row = () => [...UI.top.root.querySelectorAll('.choice')].find(one => /Helligkeitsdaten/.test(one.innerText)); row().press(); await new Promise(d => setTimeout(d, 200)); return row().innerText.split('\n').pop(); });
    const pc = on => t.do(on => sim.say({ kind: 'hdr', on, light: on ? [35400, 14600, 8500, 39850, 6550, 2300, 15635, 16450, 1671, 658, 0, 0, 0] : [] }), on).then(() => t.wait(200));
    await t.do(() => { Store.write('settings', { light: true, mbits: 100 }); Settings.reload(); }); const old = await t.do(() => [Settings.all.light, Settings.all.mbits]);
    await t.do(() => { const real = Worker.prototype.postMessage; window.given = []; Worker.prototype.postMessage = function (d) { if (d.settings && this.file === 'video.js') given.push(String(d.settings.light)); return real.call(this, d); }; });
    await t.play(); await t.until(() => document.body.classList.contains('streaming') && Play.now.stream.hdr); await t.wait(300);
    const none = await all(), w1 = await press(), one = await all(), w2 = await press(), four = await all(); await pc(true); const same = await all();
    await pc(false); const off = await all(), menu = await t.do(() => { Play.now.openMenu('format'); return UI.top.root.innerText; }); await pc(true); const again = await all();
    await t.do(() => Play.now.openMenu('format')); await t.wait(300); const fits = await t.do(() => [...UI.top.root.querySelectorAll('.choice')].pop().getBoundingClientRect().bottom < 1080); const w3 = await press(), last = await all();
    t.expect('at first the TV hears nothing, and a setting of an older version is dropped', none.on === 0 && old[0] === 0 && old[1] === 100, [none, old]);
    t.expect('… one press: our own values go in with one new complete picture, without a new start', w1 === '1.000 Nits' && one.on === 1 && one.data === '34000 16000 13250 34500 7500 3000 15635 16450 1000 1 1000 400' && one.keys === none.keys + 1 && one.starts === 1, [w1, one]);
    t.expect('… the next press: another value; what the PC says of its screen changes nothing', w2 === '4.000 Nits' && four.on === 1 && / 4000 1 4000 400$/.test(four.data) && four.keys === one.keys + 1 && same.data === four.data && same.keys === four.keys, [w2, four, same]);
    t.expect('… no HDR at the PC: no data and no such line in the menu. With HDR both are back', off.on === 0 && !/Helligkeitsdaten/.test(menu) && again.on === 1 && again.data === four.data, [off, again]);
    t.expect('… the third press ends it, and everything fits on the screen', w3 === 'Keine' && last.on === 0 && last.starts === 1 && await t.do(() => Settings.all.light) === 0 && fits, [w3, last, fits]);
    await t.do(async () => { Settings.set('light', 1000); await Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(300);
    await t.play(); await t.until(() => document.body.classList.contains('streaming') && Play.now.stream.hdr); await t.wait(500); const first = await all(), given = await t.do(() => window.given);
    t.expect('… chosen before a game: the first picture has it already, and none is asked for', given[0] === '0' && given[1] === '34000,16000,13250,34500,7500,3000,15635,16450,1000,1,1000,400' && first.keys === 0, [given, first]);
    const late = await t.do(() => { const s = Play.now.stream, p = s.picture; s.picture = null; p.words[p.light / 4] = 1; /* the module does that */ s.hear('control', { kind: 'hdr', on: false, light: [] }); const before = p.words[p.light / 4]; s.hear('video', { kind: 'running', buffer: p.words.buffer, figures: 4 * p.at, command: 4 * p.command, leftOutByTv: 4 * p.dropped, tvTick: 4 * p.tick, light: p.light }); return [before, p.words[p.light / 4]]; });
    t.expect('… and none stays when the PC says "no HDR" before the picture module runs', late[0] === 1 && late[1] === 0, late);
  },
  // The two pages with many figures end above the bottom line, also with long names and nearly all they can say: they are there for a photo
  async longPages(t) {
    const end = () => t.do(() => [Math.round([...document.querySelectorAll('.facts tr')].pop().getBoundingClientRect().bottom), Math.round(document.querySelector('.list').getBoundingClientRect().bottom)]);
    await t.wait(900); await t.do(() => {
      const picture = { frames: 4319841, lost: 12345, skipped: 31234, asked: 1234, packets: 1105000000, missing: 1241240, repaired: 1239240, beats: 4319841, beatTicks: 4319841 * 90000 / 119.86, workUs: 1.4e9, refused: 0 };
      Store.write('last', { app: 'The Legend of the Seven Kingdoms and the Very Long Subtitle Nobody Reads: Definitive Game of the Year Edition 2025 (Demo)', when: Date.now() - 3 * 86400000, seconds: 36000, picture, sound: { packets: 7200000, repaired: 12345, replaced: 1234, dry: 123, workUs: 1e8, appendUs: 1e7 },
        size: 2160, height: 2160, fps: 120, codec: 2, tenBit: true, hdr: true, tone: 'Raumklang in Stereo', mbits: 197, bitrate: 200000, speed: 1274, dropped: 14100, early: 12000, game: [36000, 12345, 1333260], shown: 4319000, hostMs: 13.4, hostMaxMs: 119.1, arriveMs: 8.6, holdMs: 11.6, appendMs: 0.31, appendMaxMs: 12.2, lead: 100, breaks: 12, format: 'video/mp4; codecs="av01.0.14M.10"' });
      App.rate = 119.88; settings('last');
    }); await still(t); const one = await end();
    await t.do(() => {
      const id = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'; pad(); Object.assign(pads[0], { id, vibrationActuator: { playEffect: async () => 'complete' } }); pads[1] = Object.assign({}, pads[0], { index: 1 }); Pads.proven[0] = Pads.proven[1] = id;
      App.about = 'QE00S00XXXXXX · Tizen 9.0 · T-XXXXXXXX-0000-0000.0, Firmware 0000 · Chrome/120'; tizentvwasm.availableApis = [{ name: 'ElementaryMediaStreamSource', apiLevels: [1, 2, 3] }, { name: 'TizenSockets', apiLevels: [1, 2] }];
      Store.write('speakers', { proven: ['rear'], failed: ['5.1', '7.1'], firmware: App.firmware }); window.webapis = { ...window.webapis, network: { getActiveConnectionType: () => 1 } }; window.tizen = { ...window.tizen, tvaudiocontrol: { getOutputMode: () => 'PCM' } };
      playFilm = async () => ['60 einzeln: 60/0/0/0, 8-mal 3 auf einmal: 24/16/0/0, 8-mal 8: 64/56/0/0 (gezählt/ausgelassen/gemeldet/Aufrufe), abgelehnt: Bild QuotaExceededError: The source buffer is full', 'warn']; pictureRate = async () => 0; App.rate = 59.94;
      settings('test'); [...document.querySelectorAll('.choice')].find(one => /Fernseher prüfen/.test(one.innerText)).press();
    }); await t.until(() => /Fertig/.test(document.querySelector('.told').innerText), 20000); await still(t); const two = await end(), rows = await t.do(() => document.querySelector('.facts').innerText.replace(/\t/g, ': '));
    t.expect('the check names two controllers with their numbers, and what the player refused', /Controller: (Xbox Wireless Controller \(Vendor: 045e Product: 0b13\) \(Xbox, standard, 17 Tasten, Vibration: complete\)(, |\n)){2}/.test(rows) && /abgelehnt: Bild Quota/.test(rows), rows);
    t.expect('the last game and the check of the TV fit on the screen, even with nearly all they can say', one[0] <= one[1] && two[0] <= two[1], [one, two]);
  },
  async lastName(t) {
    await t.wait(900); const near = [], seen = [];
    for (const n of [2, 3, 4, 5, 6]) for (const last of ['Indiana Jones und der Große Kreis', 'Kingdom Come: Deliverance II', 'Steam Big Picture', 'The Witcher 3: Wild Hunt', 'FINAL FANTASY VII REBIRTH']) {
      await games(t, []); await games(t, ['Aa', 'Ab', 'Ac', 'Ad'].slice(0, n - 1).concat(last, n > 5 ? 'Zz' : [])); await t.do(() => UI.select(document.querySelector('.tile'))); await still(t);
      const dots = await light(t, { x: 1910, y: 0, width: 10, height: 972 }), name = await t.do(() => document.querySelector('.last .name').textContent);
      seen.push(name); if (dots || name !== last) near.push([n, name, dots]);
    }
    t.expect('every name on the last strip ends before the edge of the screen', !near.length && seen.length === 25, near);
  },
  // Windows calls a PC DESKTOP- and seven signs. A word with a hyphen that is too long for one line counts as two, or it takes lines of its own
  async hyphen(t) {
    await t.wait(900); const names = ['Mit DESKTOP-7K2JQ3L koppeln', 'Landwirtschafts-Simulator 25', 'Counter-Strike 2', 'Spider-Man'];
    const lines = await t.do(names => names.map(name => { const title = headline(name, document.querySelector('.about h1')); return [Math.round(title.offsetHeight / parseFloat(getComputedStyle(title).lineHeight)), title.textContent === name]; }), names);
    t.expect('headlines with a hyphen take no more lines than they need', lines.join() === '2,true,2,true,1,true,1,true', lines);
  },
  async twoWays(t) {
    await t.until(() => App.host); await t.wait(700);
    await t.do(() => { App.ownAddress = () => '192.168.1.5'; window.fetch = url => new Promise((done, no) => { const ip = new URL(url).hostname; setTimeout(() => (/\.(20|100)$/.test(ip) ? done({ text: () => Promise.resolve(`<root status_code="200"><hostname>PC</hostname><uniqueid>new</uniqueid><HttpsPort>47984</HttpsPort><LocalIP>${ip}</LocalIP></root>`) }) : no(new TypeError('x'))), 5); }); welcome(); });
    await t.until(() => document.querySelectorAll('.found .choice').length > 1, 5000); await t.wait(800); const all = await t.do(() => [document.querySelector('.found').innerText, document.querySelector('.about p').innerText].join(' ').replace(/\s+/g, ' '));
    t.expect('a PC with a cable and Wi-Fi: both ways are offered, with words that say which one is better', /192\.168\.1\.20\b/.test(all) && /192\.168\.1\.100\b/.test(all) && /Nimm dann die Adresse des Kabels/.test(all), all);
  },
  async welcomeWords(t) {
    await t.wait(900); const seen = [];
    for (const n of [0, 1, 2]) {
      await t.do(n => { Pcs.all = []; App.ownAddress = () => '192.168.1.5'; searchNetwork = async (own, found) => { for (let i = 0; i < n; i++) found({ id: 'pc' + i, name: 'RECHNER ' + i, ip: '192.168.1.2' + i }); }; welcome(); }, n); await t.wait(100); await still(t);
      seen.push([n, +(await light(t, '.about h1')).toFixed(3), +(await light(t, '.about p')).toFixed(3), n ? +(await light(t, '.found .name')).toFixed(3) : 1, await t.do(() => document.querySelector('.about p').innerText)]);
    }
    t.expect('the words of the welcome screen are to be seen', seen.every(one => one[1] > 0.1 && one[2] > 0.02 && one[3] > 0.02) && /keinen PC gefunden/.test(seen[0][4]) && /Diesen PC/.test(seen[1][4]) && /Diese PCs/.test(seen[2][4]), seen);
    const at = () => t.do(() => document.querySelector('.choice.on').innerText.trim().replace(/\s+/g, ' ')), way = [await at()];
    for (const k of 'Right Down Up'.split(' ')) await t.key('Arrow' + k), await t.wait(80), way.push(await at());
    t.expect('… and the keys reach every PC and the ways at the bottom', /^RECHNER 0/.test(way[0]) && /^RECHNER 1/.test(way[1]) && way[2] === 'Nochmal suchen' && /RECHNER/.test(way[3]), way);
    const sizes = [];
    for (const n of [3, 4]) { await t.do(n => { searchNetwork = async (own, found) => { for (let i = 0; i < n; i++) found({ id: 'pc' + i, name: 'RECHNER ' + i, ip: '192.168.1.2' + i }); }; welcome(); }, n); await t.wait(100); sizes.push(await t.do(() => [...document.querySelectorAll('.found .name')].map(one => getComputedStyle(one).fontSize).join())); }
    t.expect('… four of them have smaller names than three', sizes.join(' ') === '100px,100px,100px 56px,56px,56px,56px', sizes);
  },
  async averages(t) {
    const g = await t.do(() => {
      const one = (seconds, host, most, mbits) => { const frames = 60 * seconds; return withMeans({ seconds, shown: frames, dropped: 1, fps: 60, bitrate: 150000, picture: { frames, lost: 0, refused: 0, kilobytes: mbits * seconds * 1000 / 8.192, arriveBytes: 270e6 / 8, arriveUs: 1e6, hostTenths: host * 10 * frames, hostFrames: frames, hostMax: most * 10, holdUs: 2000 * frames, appendUs: 100 * frames, appendMaxUs: most * 100, waitUs: seconds, beats: 5 }, sound: { dry: 1, workUs: 7, appendUs: 1, leadUs: seconds, appendMaxUs: seconds } }); };
      const a = one(7200, 4, 9, 140), b = one(70, 14, 30, 6), kept = JSON.stringify(a), sum = addUp(a, b); return { sum, whole: JSON.stringify(a) === kept, words: verdict(sum)[0] };
    });
    const s = g.sum, near = (x, y) => Math.abs(x - y) < 0.02;
    t.expect('two streams of one game: the averages are those of the whole game', s.seconds === 7270 && s.shown === 436200 && s.dropped === 2 && near(s.hostMs, (7200 * 4 + 70 * 14) / 7270) && s.hostMaxMs === 30 && near(s.mbits, (7200 * 140 + 70 * 6) / 7270) && near(s.holdMs, 2) && near(s.speed, 270) && s.picture.waitUs === 70 && s.sound.leadUs === 70 && s.sound.appendMaxUs === 7200 && s.picture.beats === 10 && s.sound.dry === 2 && g.whole && /^Kein Bild/.test(g.words), g);
  },
  async mixedRates(t) {
    await t.wait(700);
    const g = await t.do(() => {
      App.rate = 120; const zero = names => Object.fromEntries(names.map(name => [name, 0])), part = (fps, minutes, ms) => { const seconds = minutes * 60, f = fps * seconds; return withMeans({ when: Date.now(), seconds, width: 3840, height: 2160, fps, codec: 2, tenBit: true, hdr: true, full: false, tone: 'Stereo', bitrate: 150000, lead: 25, format: 'x', shown: f, dropped: 0, picture: Object.assign(zero(PICTURE), { frames: f, packets: f * 200, kilobytes: f * 300, hostFrames: f, hostTenths: f * ms * 10, hostMax: 10 * ms + 50, beats: f, beatTicks: seconds * 90000 }), sound: Object.assign(zero(SOUND), { packets: seconds * 200 }) }); };
      const show = one => { Store.write('last', Object.assign({ app: 'Spiel', breaks: 0 }, one)); return [verdict(one)[0], ...[...make('div', null, ...lastGame()).querySelectorAll('tr')].filter(row => /Bildwechsel|Zeit am PC|Bilder/.test(row.textContent)).map(row => row.textContent)].join(' | ').replace(/\u2060/g, ''); };
      return [show(addUp(part(60, 60, 9), part(120, 5, 5))), show(addUp(part(60, 60, 9), part(60, 5, 5)))];
    });
    const half = await t.do(() => { const s = Store.read('last', null), one = (fps, share, ms) => verdict(Object.assign({}, s, { fps, hostMs: ms, dropped: s.picture.frames * share }))[0]; return [one(120, 0.5, 8), one(90, 0.33, 4), one(120, 0.02, 4), one(60, 0.5, 4), one(60, 0.004, 4), one(60, 0.0005, 4), one(120, 0.009, 4), one(60, 0, 13), one(60, 0, 18)]; });
    t.expect('the TV leaves out half of 120 pictures: it says that 60 are enough', /wohl nur 60 Bilder/.test(half[0]) && /wohl nur 60 Bilder/.test(half[1]) && /viele Bilder ausgelassen/.test(half[2]) && /viele Bilder ausgelassen/.test(half[3]), half);
    t.expect('… and it leaves out one every few seconds: no praise. One in half a minute is normal', /etwa alle 4 s ein Bild/.test(half[4]) && /^Fast alles lief glatt/.test(half[5]) && /etwa alle 2 s ein Bild/.test(half[6]), half.slice(4));
    t.expect('a PC that is almost or really too slow: the words say which, and what helps', /^Der PC war fast am Limit: 13,0 von 16,7 ms .*DLSS/.test(half[7]) && /^Der PC war zu langsam: 18,0 von 16,7 ms/.test(half[8]), half.slice(7));
    t.expect('another rate in the middle of a game: every number is that of the last part', /^Kein Bild/.test(g[0]) && /120,00-mal pro Sekunde, Fernseher 120,00-mal$/.test(g[0]) && !/ruckeln/.test(g[0]) && /5,0 ms, höchstens 10,0 ms/.test(g[0]) && /36\.000 angekommen \(120 pro Sekunde\)/.test(g[0]) && /8,7 ms, höchstens 14,0 ms/.test(g[1]), g);
  },
  // Somebody tries 120 pictures for ten minutes after 40 minutes with 60, and the TV leaves out every second one: the words are about these ten
  async tried120(t) {
    await t.wait(900);
    const part = (seconds, fps, share) => t.do(([seconds, fps, share]) => { const s = Play.now.stream, f = seconds * fps, tv = sim.players[sim.players.length - 1]; s.seconds = seconds; Object.assign(s.picture.sum, { frames: f, lost: 0 }); s.game = [seconds, 0, 0, 0, 0]; tv.shown = f; tv.dropped = Math.round(f * share); s.early = 0; }, [seconds, fps, share]);
    const change = fps => t.do(fps => { Play.now.openMenu('format'); Play.now.wish.fps = fps; }, fps).then(() => t.wait(300)).then(() => t.do(() => { [...UI.top.root.querySelectorAll('.choice')].find(one => /Übernehmen/.test(one.innerText)).press(); })).then(() => t.until(fps => Play.now.total && Play.now.stream && Play.now.stream.playing && Play.now.stream.order.fps === fps, 9000, fps)).then(() => t.wait(400));
    const told = async () => { await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(700); return t.do(before => { const rows = make('div', null, ...lastGame()).textContent.replace(/\u2060/g, ''); return { toast: sim.toast(), length: rows.match(/heute, (.*?)Ergebnis/)[1], pictures: rows.match(/Bilder([\d.]+ angekommen \([^)]*\))/)[1], played: Pcs.active.played.Desktop.seconds - before }; }, before); };
    const begin = async () => { await t.do(() => Settings.set('fps', 60)); await t.play(); await t.until(() => Play.now && Play.now.stream && Play.now.stream.playing); await t.wait(400); before = await t.do(() => ((Pcs.active.played || {}).Desktop || { seconds: 0 }).seconds); await part(2400, 60, 0); };
    let before = 0;
    await begin(); await change(120); await part(600, 120, 0.5); const ten = await told();
    t.expect('after other settings the numbers begin anew: the words are about the ten minutes at 120', /^10 Minuten seit dem Umstellen gespielt\. Dein Fernseher zeigt hier wohl nur 60 Bilder/.test(ten.toast) && ten.length === '10 Minuten seit dem Umstellen' && /^72\.\d+ angekommen \(120 pro Sekunde\)$/.test(ten.pictures), ten);
    t.expect('… but all 50 minutes were played', ten.played >= 3000 && ten.played < 3010, ten);
    await begin(); await change(120); await part(20, 120, 0.5); const short = await told();
    t.expect('… a try of 20 seconds at the end says nothing: the numbers from before it stay', /^40 Minuten vor dem Umstellen gespielt\. (Kein Bild|Fast alles)/.test(short.toast) && short.length === '40 Minuten vor dem Umstellen' && /^144\.\d+ angekommen \(60 pro Sekunde\)$/.test(short.pictures) && short.played >= 2420 && short.played < 2430, short);
  },
  // The real sum over the parts of a game: each is a number of seconds and what was chosen differently
  async gameParts(t) {
    const g = await t.do(() => {
      const usual = { width: 3840, fps: 60, bitrate: 150000, codec: 2, tenBit: true, hdr: true, full: false, tone: 'Stereo' }, other = { width: 2560, fps: 120, bitrate: 80000, codec: 1, tenBit: false, hdr: false, full: true, tone: '5.1' };
      const part = ([seconds, ...names]) => withMeans(Object.assign({ seconds, height: 2160, shown: seconds * 60, dropped: 0, early: 0, behind: 0, game: [seconds, 0, 0, 0, 0], picture: { frames: seconds * 60, kilobytes: seconds * 18310 }, sound: {} }, usual, ...names.map(name => ({ [name]: other[name] }))));
      const evening = (...parts) => { const all = parts.map(part).reduce(addUp), stands = all.picture.frames === all.seconds * 60 && all.game[0] === all.seconds && all.shown === all.seconds * 60; return [all.part || 'all', all.seconds, all.played || all.seconds, stands].join(' '); };
      return {
        each: Object.keys(usual).map(name => evening([2400], [600, name])).filter(one => one !== 'seit 600 3000 true'), same: evening([2400], [600]),
        third: evening([2400], [600, 'fps'], [300, 'bitrate']), broken: evening([2400], [600, 'fps'], [300, 'fps']), back: evening([2400], [20, 'fps'], [300]), twice: evening([2400], [20, 'fps'], [30, 'codec']), first: evening([20], [30, 'fps']), early: evening([3, 'hdr'], [2400]), again: evening([2400], [600, 'fps'], [20, 'codec'], [300, 'fps']), long: evening([20], [2400, 'fps'], [600, 'fps']),
      };
    });
    t.expect('parts of a game: whatever was chosen differently tells them apart, and nothing else does', g.each.length === 0 && g.same === 'all 3000 3000 true', g);
    t.expect('… a third part begins anew as well, but everything counts as played', g.third === 'seit 300 3300 true', g);
    t.expect('… after an interruption the part goes on', g.broken === 'seit 900 3300 true', g);
    t.expect('… a short try and back again: the numbers are those of both long parts', g.back === 'all 2700 2720 true' && g.twice === 'vor 2400 2450 true' && g.first === 'all 30 50 true' && g.early === 'all 2400 2403 true', g);
    t.expect('… and the word is there as long as a minute or more is missing in them: not for the seconds until the PC says that HDR is on', g.again === 'seit 900 3320 true' && g.long === 'all 3000 3020 true', g);
  },
  // The PC switches its screen back when the game ends, and the stream goes on for a moment
  async hdrOfPart(t) {
    await t.play(); await t.until(() => document.body.classList.contains('streaming') && Play.now.stream.hdr);
    const seen = await t.do(() => {
      const s = Play.now.stream, after = (...rows) => { s.seconds = s.bright = 0; for (const [n, on] of rows) { s.hdr = on; for (let i = 0; i < n; i++) s.asleep = 0, s.second(); } return s.summary().hdr; };
      return [after([9, true], [2, false]), after([1, false], [9, true]), after([2, true], [9, false]), after([9, false]), after([0, true]), after([0, false])];
    });
    t.expect('a part of a game was in HDR if most of it was: what the PC does at the end doesn’t count', String(seen) === 'true,true,false,false,true,false', seen);
  },
  // The page tells the picture module once per second when the TV changed its picture. The hand-over can keep to that
  async beat(t) {
    await t.play(); await t.wait(1500);
    const g = await t.do(async () => {
      const s = Play.now.stream, seen = [], frames = []; let on = true; const watch = at => { frames.push(at); if (on) requestAnimationFrame(watch); }; requestAnimationFrame(watch);
      for (let i = 0; i < 80 && seen.length < 4; i++) { await new Promise(done => setTimeout(done, 100)); const v = Atomics.load(s.picture.words, s.picture.tick) >>> 0; if (v && v !== seen[seen.length - 1]) seen.push(v); }
      on = false; return { ticks: seen.map(v => v / 100 + s.zero), frames, moves: PICTURE.indexOf('where'), zero: s.zero, now: performance.now() };
    });
    const fresh = g.ticks.slice(1), near = fresh.map(v => Math.min(...g.frames.map(at => Math.abs(at - v))));
    t.expect('every second the picture module hears of a refresh of the TV', fresh.length >= 2 && near.every(d => d < 0.02), [g.ticks, near]);
    const says = where => t.do(where => { const s = Play.now.stream, w = s.picture.words, put = (name, v) => { w[s.picture.at + PICTURE.indexOf(name)] = v; }, from = Log.lines.length; put('guardMoves', 2); put('where', where); put('waitUs', 4300); put('gap21', 4); Play.now.sums = { n: 59, minutes: 0 }; return new Promise(done => setTimeout(() => done(Log.lines.slice(from).map(l => l.join(' ')).filter(l => /Minute 1:|… .*Reserve/.test(l))), 1200)); }, where);
    const line = await says(3), own = [(await says(4))[0], (await says(6))[0]];
    t.expect('… and the log says that the hand-over keeps to it', /Ausgabe 2-mal verschoben, sie folgt dem Fernseher \(3\)$/.test(line[0]) && /Reserve 4,3 ms/.test(line[1]) && /\(Lücken bis 11: 0, bis 21: 4, bis 37: 0, länger: 0\)/.test(line[0]), line);
    t.expect('… also when the app counts the beat itself', !/folgt/.test(own[0]) && /, seinen Takt zählt die App selbst$/.test(own[0]) && /, sie folgt dem Fernseher \(2\), seinen Takt zählt die App selbst$/.test(own[1]), own.map(one => one.slice(-90)));
  },
  // What only the TV can tell has a line of its own in the log. Picture and sound get their stamps from the clock of the app: does the clock of the
  // player keep pace with it? Of how many pictures does the TV tell by itself? How long does it take for a packet?
  async tvLine(t) {
    await t.do(() => { sim.asked = 0; HTMLVideoElement.prototype.requestVideoFrameCallback = f => { sim.asked++; sim.frame = f; }; Settings.set('even', false); App.rate = 59.9401; });
    await t.play(); await t.wait(1500);
    const line = (behind, before) => t.do(([behind, before]) => {
      const s = Play.now.stream, from = Log.lines.length, { words, at } = s.picture; let reads = 0;  // every second reading is an old one
      Object.defineProperty(s.player.video, 'currentTime', { get: () => (performance.now() - s.zero - behind - (++reads % 2 ? 400 : 0)) / 1000, configurable: true });
      if (before === 'silent') s.report = undefined;
      Play.now.sums = { n: 57, minutes: 0, packets: 0, pictureUs: 0, appendUs: 0 }; const add = (name, n) => Atomics.add(words, at + PICTURE.indexOf(name), n); add('packets', 1e6); add('workUs', 25e6); add('appendUs', 5e6); add('rows', 50000); add('slowRows', 1500);
      return new Promise(done => setTimeout(() => done((Log.lines.slice(from).map(l => l[1]).filter(l => /^… Fernseher/.test(l)))[0] || ''), 3600));
    }, [behind, before]);
    const early = await line(42, 'silent'), later = await line(150);
    t.expect('the log tells how far the clock of the player is behind the stamps, and so whether that grows during an evening', /Uhr des Players 4[0-4] ms zurück/.test(early) && /Uhr des Players 1(4[6-9]|5[0-2]) ms zurück/.test(later), [early, later]);
    t.expect('… how often the TV changes its picture, as the picture module knows it, how long it takes for a packet, and how many rows of them were slow', /^… Fernseher: Bildwechsel 59,940, /.test(early) && /, Empfang (19|20),\d µs je Paket, (2,9|3,0) % der Reihen langsam$/.test(early), early);
    const asks = await t.do(async () => {
      const s = Play.now.stream, { words, at } = s.picture, from = [], frames = n => Atomics.store(words, at + PICTURE.indexOf('frames'), n), step = (seconds, how) => { s.seconds = seconds; if (how) how(); s.asleep = 0; s.covered = s.menuOpen; s.backAt = -1e9; s.explore(s.read(s.picture), 0, false); return s.asked ? 'asked' : 'quiet'; };
      sim.asked = 0; s.base = s.report = undefined; s.asked = false; const say = (given, seen) => { frames(given); sim.frame(1000, { presentedFrames: seen, expectedDisplayTime: 1008.3 }); return s.report; };
      from.push(step(10), step(11), say(600, 590), step(12), step(57), say(3360, 3350), step(58), step(116), step(117), say(6960, 6860), sim.asked);
      s.base = null; from.push(step(130), say(7800, 7700), step(177), s.report, say(10800, 10610), sim.asked);  // the menu was open in between
      step(237); s.base = null; from.push(say(14000, 13000), s.report, s.base && s.base.given); step(297); from.push(step(357), step(417), sim.asked);  // it was open while the answer was on its way; and then no answer comes
      return from;
    });
    t.expect('… once a minute, of how many pictures the TV tells since the last menu', JSON.stringify(asks.slice(0, 11)) === JSON.stringify(['quiet', 'asked', undefined, 'quiet', 'asked', '2760 von 2760, zu sehen 8,3 ms danach', 'quiet', 'quiet', 'asked', '6270 von 6360, zu sehen 8,3 ms danach', 3].map(v => v === undefined ? null : v)), asks);
    t.expect('… which begins a new count', JSON.stringify(asks.slice(11, 17)) === JSON.stringify(['asked', '6270 von 6360, zu sehen 8,3 ms danach', 'asked', '6270 von 6360, zu sehen 8,3 ms danach', '2910 von 3000, zu sehen 8,3 ms danach', 5]), asks.slice(11));
    t.expect('… also if it was open while the question was under way. And a TV that never answers is asked only once', JSON.stringify(asks.slice(17)) === JSON.stringify(['2910 von 3000, zu sehen 8,3 ms danach', '2910 von 3000, zu sehen 8,3 ms danach', 14000, 'asked', 'asked', 7]), asks.slice(17));
    const back = await t.do(() => {
      const s = Play.now.stream, { words, at } = s.picture, say = (given, seen) => { Atomics.store(words, at + PICTURE.indexOf('frames'), given); s.asleep = 0; s.covered = s.menuOpen; s.backAt = -1e9; s.seconds = 477; s.asked = false; s.explore(s.read(s.picture), 0, false); sim.frame(1000, { presentedFrames: seen, expectedDisplayTime: 1008.3 }); return s.report; };
      s.base = s.report = undefined; return [say(100, 5000), say(200, 20), say(260, 80), say(300, undefined), say(360, 100), say(420, 150)];
    });
    t.expect('… and a number of the TV that goes back or is missing gives no nonsense, but a new beginning', JSON.stringify(back) === JSON.stringify([null, null, '60 von 60, zu sehen 8,3 ms danach', '60 von 60, zu sehen 8,3 ms danach', '60 von 60, zu sehen 8,3 ms danach', '50 von 60, zu sehen 8,3 ms danach']), back);
    const told = await line(42), none = await line(42); t.expect('… the log shows then that it says nothing, and never what it said a minute before', /, gemeldete Bilder 50 von 60, zu sehen 8,3 ms danach, /.test(told) && /, gemeldete Bilder \?, /.test(none), [told, none]);
    await t.do(() => { void Play.now.leave(); }); await t.wait(1200); await t.do(() => settings('last')); await t.wait(200);
    t.expect('… and both the log and the last game tell which priority it had', await t.do(() => /ms gehalten \(Schnelle Reaktion\)/.test(document.querySelector('.facts').innerText) && Log.lines.some(l => /Reserve 25 ms, schnelle Reaktion$/.test(l[1]))));
  },
  // The figures belong to the time between two looks, also when one comes late, when the TV begins anew to count, and after a new start with another rate
  async lateLook(t) {
    await t.play(); await t.wait(1200);
    const g = await t.do(() => {
      const me = Play.now, s = me.stream, words = s.picture.words, tv = sim.players[sim.players.length - 1], real = performance.now, minute = me.minute, told = []; let now = 1e6, frames = 1000, kilobytes = 300000;
      const put = (name, v) => { words[s.picture.at + PICTURE.indexOf(name)] = v; }, look = ms => { now += ms; frames += 60 * ms / 1000; kilobytes += 18310.5 * ms / 1000; put('frames', frames); put('kilobytes', kilobytes); s.fedAt = s.heardAt = s.good = now; s.asleep = 0; s.second(); };
      performance.now = () => now; me.minute = one => told.push([one.shown, one.dropped]);
      try {
        look(1000); me.held = null; delete s.countedAt; look(1000); look(1000); const first = Math.round(me.latest.rate);
        tv.shown = 5000; tv.dropped = 40; look(1000); me.held = null; look(1000); look(1500); const late = [me.latest.rate, Math.round(me.latest.mbits)];
        tv.shown = 7; tv.dropped = 1; look(1000); tv.shown = 67; look(1000); tv.shown = 3; tv.dropped = 0; look(1000); tv.shown = 63; look(1000); const anew = told.slice(-4);
        tv.shown = 62; look(1000); tv.shown = 122; look(1000); const lower = told.slice(-2);
        const frame = window.requestAnimationFrame; let then = null; window.requestAnimationFrame = how => { then = how; }; look(1000); window.requestAnimationFrame = frame; then(now); const during = Atomics.load(words, s.picture.tick); Atomics.store(words, s.picture.tick, 7654); s.over = { reason: 'app' }; then(now + 700); delete s.over;
        return { first, late, anew, lower, memory: [during !== 7654, Atomics.load(words, s.picture.tick)] };
      } finally { performance.now = real; me.minute = minute; s.countedAt = s.fedAt = s.heardAt = s.good = real.call(performance); s.asleep = 0; }
    });
    t.expect('a look that comes late counts the longer time: 60 pictures and 150 Mbit/s stay what they are, and the first look of a stream has a second as well', g.late.join() === '60,150' && g.first === 60, g);
    t.expect('… when the TV begins anew to count, and then once more, what it had before stays', g.anew.join() === '6,1,60,0,3,0,60,0', g);
    t.expect('… but a total that is lower by one is no new beginning, and nothing counts twice', g.lower.join() === '0,0,59,0', g);
    t.expect('… what comes after the end of a stream doesn\u2019t write into memory that the next one gets', g.memory.join() === 'true,7654', g);
    const half = await t.do(async () => { const me = Play.now, before = me.stream; me.held = { mark: true }; me.sums = { n: 50, minutes: 3 }; before.end('change'); for (let i = 0; i < 500 && me.stream === before; i++) await new Promise(done => setTimeout(done, 10)); return [me.stream !== before, me.held, me.latest, me.sums]; });
    t.expect('… and the first figures of a new stream don\u2019t contain the old one, nor do the line in the menu and the minutes of the log', JSON.stringify(half) === '[true,null,null,null]', half);
  },
  // Lost packets are counted also when a whole picture is lost with them, and those that only came later aren't lost
  async lostPackets(t) {
    await t.play(); await t.wait(1200);
    const rows = await t.do(() => [[44, 4], [0, 3], [3, undefined]].map(([missing, overtaken]) => {
      const all = Object.assign(Play.now.stream.summary(), { app: 'Spiel', breaks: 0, seconds: 3600, early: 0, hostMs: 4 }); all.picture = Object.assign({}, all.picture, { frames: 200000, packets: 1000000, lost: 0, refused: 0, repaired: 30, missing, overtaken });
      Store.write('last', all); return make('div', null, ...lastGame()).textContent.match(/Pakete([\d.]+, davon [\d.]+ verloren und [\d.]+ repariert)/)[1];
    }));
    t.expect('lost packets: those that came late are none, and they aren\u2019t among those that arrived', rows.join(' | ') === '1.000.040, davon 40 verloren und 30 repariert | 1.000.000, davon 0 verloren und 30 repariert | 1.000.003, davon 3 verloren und 30 repariert', rows);
    const away = await t.do(() => {
      const s = Play.now.stream, words = s.picture.words, put = (name, by) => { words[s.picture.at + PICTURE.indexOf(name)] += by; }, sum = s.picture.sum; s.read(s.picture); const before = [sum.lost, sum.missing];
      put('lost', 5); put('missing', 700); s.backAt = performance.now(); s.read(s.picture); const during = [sum.lost, sum.missing]; s.backAt = -1e9; put('lost', 1); put('missing', 9); s.read(s.picture); return [before, during, [sum.lost - during[0], sum.missing - during[1]]].map(String);
    });
    t.expect('… and what the TV threw away while the app stood behind another one is no fault of the Wi-Fi', away[0] === away[1] && away[2] === '1,9', away);
  },
  // Should the TV refuse to tell its counters, somebody still watches over the stream
  // The rate of the TV is known only after the start: a module that began without one gets it, and one that has it keeps it
  async rateLate(t) {
    await t.until(() => App.rate, 12000); await t.do(() => { pictureRate = async () => 0; App.rate = 0; Store.write('rate', 0); });
    const at = () => t.do(() => Atomics.load(Play.now.stream.picture.words, 3)), plays = async () => { await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(1300); };
    await plays(); const before = await at(); await t.do(() => { App.rate = 60.004; }); await t.wait(1300); const after = await at();
    t.expect('the rate of the TV comes late: the picture module hears of it', before === 0 && after === 60004000, [before, after]);
    await t.do(() => { Play.now.leave(); }); await t.until(() => !Play.now, 5000); await t.do(() => { App.rate = 59.94; }); await plays(); const first = await at(); await t.do(() => { App.rate = 50; }); await t.wait(1300);
    t.expect('… and one that has a rate keeps it', first === 59940000 && await at() === 59940000, [first, await at()]);
  },
  // The counters of the TV may stand at zero for a moment, begin anew, or both: nothing counts twice, and nothing gets lost
  async countersZero(t) {
    const run = list => t.do(list => { let now = [0, 0]; const player = Object.assign(Object.create(Player.prototype), { video: { currentTime: 1, getVideoPlaybackQuality: () => { if (!now) throw new Error('closed'); return { totalVideoFrames: now[0], droppedVideoFrames: now[1] }; } } });
      return list.map(one => { now = one; const { taken, dropped } = player.counters(); return taken + '/' + dropped; }).join(' '); }, list);
    const got = [await run([[6000, 90], [0, 0], [6060, 91]]), await run([[6000, 90], [0, 0], [7, 1], [67, 1]]), await run([[6000, 90], [0, 0], [0, 0], [0, 0]]), await run([[6000, 90], null, [0, 0], [6060, 91]]), await run([[6000, 90], [5990, 90], [6050, 91]]), await run([[0, 0], [0, 0], [60, 1]])];
    t.expect('counters that stand at zero for a moment, or begin anew after it', got.join('|') === '6000/90 6000/90 6060/91|6000/90 6000/90 6007/91 6067/91|6000/90 6000/90 6000/90 6000/90|6000/90 6000/90 6000/90 6060/91|6000/90 6000/90 6050/91|0/0 0/0 60/1', got);
  },
  async noCounters(t) {
    await t.play(); await t.wait(1200);
    const g = await t.do(async () => {
      const me = Play.now, s = me.stream, tv = sim.players[sim.players.length - 1], { video } = s.player; let shown = 5000;
      const look = n => { for (let i = 0; i < n && !s.over; i++) s.asleep = 0, s.picture.words[s.picture.at + PICTURE.indexOf('frames')] += 60, tv.shown = shown, s.second(); };
      for (let i = 0; i < 8; i++) shown += 60, tv.dropped = 40, look(1);
      const refuses = () => { throw Object.assign(new Error('is closed'), { name: 'InvalidStateError' }); }, counts = yes => { if (yes) delete video.getVideoPlaybackQuality; else video.getVideoPlaybackQuality = refuses; };
      counts(false); me.held = me.latest = null; look(12); const figures = me.latest && [me.latest.dropped, me.latest.rate >= 0], all = s.summary(), goesOn = !s.over;
      counts(true); for (let i = 0; i < 8; i++) shown += 60, look(1); const again = s.summary();
      counts(false); look(1); counts(true); look(2); counts(false); look(1); counts(true); look(3);  // it stands, and the TV refuses to count twice meanwhile
      return { figures, goesOn, shown: [all.shown, all.dropped, again.shown, again.dropped].join(), end: s.over && s.over.reason + ' ' + s.over.text, told: Log.lines.filter(line => /zählt nicht/.test(line[1])).length };
    });
    t.expect('counters that the TV refuses: the figures go on, the log tells it once, and nobody takes that for a picture that stands', String(g.figures) === '0,true' && g.goesOn && g.shown === '5440,40,5920,40' && g.told === 1, g);
    t.expect('… but when it counts again and the picture really stands, the player gets a new start', g.end === 'player Das Bild blieb stehen', g);
  },
  // The TV counts what it left out among all the pictures. What it left out while it started says nothing about the game
  async leftOut(t) {
    await t.play(); await t.wait(1200);
    const at = dropped => t.do(async dropped => { sim.players[sim.players.length - 1].dropped = dropped; await new Promise(done => setTimeout(done, 1200)); return Play.now.stream.early; }, dropped);
    const early = [await at(40)]; await t.do(() => { Play.now.stream.seconds = 10; }); early.push(await at(43));
    const late = await t.do(async () => {
      const s = Play.now.stream, before = s.summary().behind; s.picture.words[s.picture.at + PICTURE.indexOf('late')] += 2; sim.players[sim.players.length - 1].dropped = 45; await new Promise(done => setTimeout(done, 1200)); const after = s.summary().behind; sim.players[sim.players.length - 1].dropped = 43;
      const g = Object.assign(s.summary(), { seconds: 600, early: 0, dropped: 100, behind: 60 }); Object.assign(g.picture, { frames: 36000, lost: 0 }); g.hostMs = 4; const words = more => verdict(Object.assign({}, g, more))[0];
      return { before, after, words: [words({}), words({ behind: 40 }), words({ dropped: 1000, behind: 600 }), words({ dropped: 1000, behind: 400 }), words({ dropped: 30, behind: 30 })], fifty: [{ tvRate: 50.01, dropped: 6000 }, { tvRate: 59.94 }, {}].map(more => { App.rate = 50; const said = words(more); App.rate = 60; return said; }), sum: addUp(g, Object.assign({}, g)).behind };
    });
    t.expect('pictures that came so late that nobody saw them are not the fault of the TV', late.after - late.before === 2 && /^Es kam etwa alle 6 s ein Bild zu spät an.*WLAN/.test(late.words[0]) && /^Der Fernseher hat etwa alle 6 s/.test(late.words[1]) && /^Viele Bilder kamen zu spät an.*WLAN/.test(late.words[2]) && /^Der Fernseher hat viele/.test(late.words[3]) && /^Fast alles lief glatt\. Ab und zu kam ein Bild zu spät an\.$/.test(late.words[4]) && late.sum === 120, late);
    t.expect('a TV that stayed at 50 pictures per second is named as the reason, also right after the game', [0, 2].every(i => /^Der Fernseher lief nur mit 50 Bildern/.test(late.fifty[i])) && /^Es kam etwa/.test(late.fifty[1]), late.fifty);
    const g = await t.do(() => {
      const s = Object.assign(Play.now.stream.summary(), { app: 'Spiel', breaks: 0, seconds: 60 }), all = sim.players[sim.players.length - 1].shown; Object.assign(s.picture, { frames: 3600, lost: 0 }); s.hostMs = 4;
      const words = more => verdict(Object.assign({}, s, more))[0], sound = Object.assign({}, s.sound, { workUs: 24e6, appendUs: 0 }), twice = addUp(s, Object.assign({}, s));
      const row = more => { Store.write('last', Object.assign({}, s, more)); return make('div', null, ...lastGame()).textContent; }; return { shown: s.shown, all, dropped: s.dropped, early: s.early, fast: row({ speed: 275, arriveMs: 8.6 }), row: row({ speed: 0, arriveMs: 0 }), words: [words({}), words({ dropped: 90 }), words({ dropped: 90, sound, tone: 'Stereo' }), words({ dropped: 90, sound, tone: '5.1' })], lost: [[100, 600], [40, 600], [9, 60], [1000, 600]].map(([lost, seconds]) => words({ seconds, picture: Object.assign({}, s.picture, { frames: 60 * seconds, lost }) })), sum: [twice.dropped, twice.early] };
    });
    t.expect('pictures that the TV left out are not counted as shown', g.shown === g.all - 43 && g.dropped === 43, g);
    t.expect('… those of the first seconds are named and left out of the verdict', early.join() === '40,40' && g.early === 40 && /und 43 vom Fernseher ausgelassen \(40 beim Start oder im Menü\)/.test(g.row) && /^Fast alles lief glatt\. Ab und zu kam /.test(g.words[0]) && /viele Bilder ausgelassen/.test(g.words[1]) && g.sum.join() === '86,80', [early, g]);
    t.expect('… and what nobody could measure doesn’t stand there as zero', /Mbit\/sBilder/.test(g.row) && /Ankunft eines Bildesnicht gemessen, danach /.test(g.row) && /Mbit\/s, kam mit 275 Mbit\/s anBilder/.test(g.fast) && /Ankunft eines Bildes8,6 ms, danach /.test(g.fast), [g.row, g.fast]);
    t.expect('… lost pictures count as strictly: one in six seconds is worth words, one in fifteen isn’t', /^Unterwegs gingen 100 Bilder verloren/.test(g.lost[0]) && [g.lost[1], g.lost[2]].every(words => /^Fast alles lief glatt/.test(words)) && /viele Bilder verloren/.test(g.lost[3]), g.lost);
    const few = await t.do(() => {
      const s = Object.assign(Play.now.stream.summary(), { seconds: 3600, early: 0, dropped: 0, behind: 0, game: [3600, 0, 0, 0] }), p = Object.assign({}, s.picture, { frames: 216000, lost: 0, refused: 0 }); s.hostMs = 4;
      return [{}, { left: 2 }, { lost: 1 }, { refused: 5 }, { left: 5 }, { left: 5, behind: 5 }, { late: 5 }, { late: 5, left: 9 }, { late: 9, left: 5, lost: 3 }, { left: 3000, behind: 3000, speed: 140 }, { left: 700, behind: 700 }, { left: 3000, behind: 3000, speed: 275 }].map(({ lost = 0, refused = 0, left = 0, behind = 0, late = 0, speed = 0 }) => verdict(Object.assign({}, s, { picture: Object.assign({}, p, { lost, refused }), dropped: left, behind, speed, game: [3600, 0, 0, late, late] })).join(' '));
    });
    t.expect('… a few jerks are normal, but the words don’t say that nothing was missing: they name what was missing most often', few.slice(0, 9).join('|') === 'Kein Bild ging verloren.|Kein Bild ging verloren.|ging unterwegs ein Bild verloren|ließ der Fernseher ein Bild aus|ließ der Fernseher ein Bild aus|kam ein Bild zu spät an|fehlte ein Bild schon am PC|ließ der Fernseher ein Bild aus|fehlte ein Bild schon am PC'.split('|').map((what, i) => `${i > 1 ? `Fast alles lief glatt. Ab und zu ${what}.` : what} good`).join('|'), few);
    t.expect('… many that came too late: less data is offered, but not in a Wi-Fi that is fast enough, and not for some now and then', /^Viele Bilder kamen zu spät an.* warn 120$/.test(few[9]) && /^Es kam etwa alle 5 s ein Bild zu spät an.* warn$/.test(few[10]) && few[11] === few[9].replace('120', 'false'), few.slice(9));
    t.expect('… and Stereo is only recommended to somebody who hears something else', !/Stereo/.test(g.words[2]) && /Mit Stereo wird das besser/.test(g.words[3]), g.words);
    await t.do(() => { Play.now.openMenu(); }); await t.wait(1200); const menu = await at(50); await t.do(() => { UI.top.back(); }); await t.wait(1200); t.expect('… nor does what the menu over the game costs', menu === 47 && await at(60) === 47, [menu, await at(60)]);
  },
  // A game that draws 48 pictures per second jerks, however well they arrive. A film with 24, a menu that stands and a second in between don't count
  async slowGame(t) {
    await t.play(); await t.wait(1200);
    const g = await t.do(() => {
      const s = Play.now.stream, words = s.picture.words, real = performance.now; let now = 1e6, total = 0, again = 0, hops = 0;
      const put = (name, v) => { words[s.picture.at + PICTURE.indexOf(name)] = v; }, start = [0, 0, 0, 0, 0];
      const play = (parts, late = 0, fps = 60, lost = 0, dry = 0) => {
        s.order.fps = fps; s.game = start.slice(); performance.now = () => now;
        for (const [seconds, rate, stands] of parts) for (let i = 0; i < seconds; i++) { now += 1000 + 40 * Math.sin(i); const n = Math.round(rate * (1000 + 40 * Math.sin(i)) / 1000), jumps = late && !(i % late) ? 1 : 0; total += n - jumps; hops += jumps + Math.max(0, Math.min(n, fps - rate)); if (stands) again += n / 2; put('frames', total); put('again', again); put('hops', hops); s.fedAt = s.heardAt = s.good = now; s.asleep = s.still = 0; s.second(); s.countedAt = now; }
        performance.now = real;
        const all = Object.assign(s.summary(), { app: 'Spiel', breaks: 0, seconds: 3600, dropped: 0, early: 0, hostMs: 4 }); all.picture = Object.assign({}, all.picture, { frames: 200000, lost, refused: 0 }); all.sound = Object.assign({}, all.sound, { dry });
        Store.write('last', all); return [verdict(all)[0], make('div', null, ...lastGame()).textContent.replace(/\u00a0/g, ' ').match(/angekommen \([^)]*\)/)[0], all.game.map(Math.round).join()];
      };
      return { full: play([[1, 60], [600, 60]]), slow: play([[1, 60], [300, 60], [200, 48]]), film: play([[1, 60], [300, 60], [300, 24]]), menu: play([[1, 60], [300, 60], [300, 40, true]]), few: play([[1, 60], [3000, 60], [100, 48]]), short: play([[1, 60], [100, 60], [50, 48]]), late: play([[1, 60], [600, 60]], 2), single: play([[1, 60], [600, 60]], 1), rarely: play([[1, 60], [600, 60]], 15), half: play([[1, 60], [600, 60]], 0, 120), slow30: play([[1, 30], [300, 30], [200, 22]], 0, 30), full30: play([[1, 30], [300, 30]], 0, 30), last: (s.order.fps = 60), evening: play([[1, 60], [300, 48], [6900, 60]]), hitches: play([[1, 60], ...Array(200).fill([[35, 60], [1, 48]]).flat()]), beside: play([[1, 60], ...Array(100).fill([[11, 60], [1, 50]]).flat()])[0], dry: play([[1, 60], [600, 60]], 2, 60, 0, 1200)[0], both: [380, 500].map(lost => play([[1, 60], [2400, 60]], 2, 60, lost)[0]), twice: addUp(Object.assign(s.summary(), { game: [10, 5, 200, 3] }), Object.assign(s.summary(), { game: [20, 10, 500, 4] })).game.join(), other: addUp(Object.assign(s.summary(), { game: [10, 5, 200, 3], fps: 120 }), Object.assign(s.summary(), { game: [20, 10, 500, 4] })).game.join() };
    });
    t.expect('a game that draws too few pictures: the words and the figures say so', /^Das Spiel kam am PC nicht immer auf 60 Bilder pro Sekunde, in 40 % der Zeit nur auf 48\. Dann ruckelt es\. Zuerst helfen weniger Details oder DLSS „Performance“\. Bleibt es so, stell den Bildschirm am PC auf 120 Hz und begrenze das Spiel auf 60 Bilder\.$/.test(g.slow[0]) && /, in 40 % der Zeit nur 48\)/.test(g.slow[1]) && g.twice === '30,15,700,7' && g.other === '20,10,500,4', g);
    const tie = await t.do(words => { toast(words); return [document.querySelector('.toast').textContent, make('div', null, ...lastGame()).textContent]; }, g.slow[0]);
    t.expect('… and no line ends between a number and its percent sign, neither in the words nor in the table', tie.every(text => /\d\u00a0%/.test(text) && !/ %/.test(text)), tie);
    t.expect('… for 120 pictures the screen of the PC has to change as often: the words ask for that', /nicht immer auf 120 Bilder pro Sekunde, in 100 % der Zeit nur auf 60\. .*Läuft der Bildschirm am PC mit mindestens 120 Hz\? Wenn nicht, stelle ihn um/.test(g.half[0]) && /nicht immer auf 30 .* in 40 % der Zeit nur auf 22/.test(g.slow30[0]) && /^Kein Bild ging verloren/.test(g.full30[0]), [g.half, g.slow30, g.full30]);
    t.expect('… one that misses a picture now and then runs beside the screen of the PC: the words say so, but not when it is once in 15 s', /^Am PC kam etwa alle 2 s ein Bild zu spät.*V-Sync/.test(g.late[0]) && /^Fast alles lief glatt\. Ab und zu fehlte ein Bild schon am PC\.$/.test(g.rarely[0]), [g.late, g.rarely]);
    t.expect('… and if more than one of 100 is missing in rows, they say how many, and name the limit: 120 Hz without one would double the load of the PC', /^Am PC fehlten 1,4 % der Bilder, manchmal viele hintereinander\. .* stell ihn auf 120 und begrenze das Spiel auf 60, oder schalte im Spiel V-Sync ein\./.test(g.beside), g.beside);
    t.expect('… but with one missing in every second, nobody reads of many in a row', /^Am PC fehlten 1,7 % der Bilder\. Dann ruckelt es\./.test(g.single), g.single);
    t.expect('… five slow minutes at the start are no advice for the rest of the evening', /^Fast alles lief glatt\. Ab und zu fehlte ein Bild schon am PC\.$/.test(g.evening[0]) && g.evening[2].split(',').slice(3).join() === '3600,0', g.evening);
    t.expect('… 200 short stands in two hours are few, but the words know of them: the menu named each one', g.hitches[0] === 'Fast alles lief glatt. Ab und zu fehlte ein Bild schon am PC.' && g.hitches[2].split(',').slice(3).join() === '2400,0', g.hitches);
    t.expect('… and sound that keeps breaking off comes first, because there is a way to help it', /^Der Ton ist oft kurz ausgefallen\..* 60 oder 100 ms/.test(g.dry), g.dry);
    t.expect('… and if pictures got lost as well, the words name what stands longer in all', /^Am PC kam etwa alle 2 s/.test(g.both[0]) && /^Unterwegs gingen 500 Bilder verloren/.test(g.both[1]), g.both);
    t.expect('… but not for a film, a menu that stands, a few seconds, or a short game', [g.full, g.film, g.menu, g.few, g.short].every(([words, row], i) => words === ['Kein Bild ging verloren.', 'Fast alles lief glatt. Ab und zu fehlte ein Bild schon am PC.'][+(i > 2)] && !/der Zeit/.test(row)), g);
  },
  // A made-up TV takes 4 ms for a small picture and 9 ms for a big one, never counts two, and leaves some out when the hand-over falls on the third eighth
  // between two of its refreshes. The log has to tell exactly that
  async insight(t) {
    await t.play(); await t.wait(1500);
    const lines = await t.do(() => {
      const s = Play.now.stream, w = s.picture.words, real = [window.setTimeout, performance.now, s.player.counters], put = (name, v) => { w[s.picture.at + PICTURE.indexOf(name)] = v; }, step = 1000 / 60;
      let now = 0, n = 0; s.zero = 5000; s.held = [[], []]; s.looks = s.usual = 0; s.spots.forEach(spot => spot.fill(0)); s.explore({ place: 0 }, 9);
      window.setTimeout = f => f(); performance.now = () => now;
      s.player.counters = () => ({ taken: n - 2 - (now < 5000 + n * step + (n % 3 ? 4 : 9) ? 1 : 0), dropped: 0, shown: n, time: 1 });
      for (let i = 0; i < 4000; i++) {
        s.seconds = 11 + i; n = 60 * i + i % 7; now = 5000 + n * step + (i * 0.618 % 1) * step; put('frames', n); put('gaveAt', n * step * 100); put('gaveBytes', n % 3 ? 200000 : 500000);
        s.explore({ place: i % 8, late: i % 100 === 50, lost: 0 }, i % 8 === 2 ? 2 : i % 100 === 50 ? 1 : 0);
      }
      s.balance(); [window.setTimeout, performance.now, s.player.counters] = real; return Log.lines.slice(-3).map(line => line[1]);
    });
    const curve = text => text.split(': ')[1].split(' ').map(Number), [small, big] = lines.map(curve);
    t.expect('the log tells how long the TV takes for a small and for a big picture', /kleine Bilder/.test(lines[0]) && small.length === 17 && small.every((v, ms) => v === (ms < 4 ? 300 : 200)) && /große Bilder/.test(lines[1]) && big.every((v, ms) => v === (ms < 9 ? 300 : 200)), lines);
    const spots = (lines[2].match(/\d+\/\d+/g) || []).map(s => s.split('/').map(Number));
    t.expect('… and at which moment it leaves pictures out', spots.length === 10 && spots.slice(0, 8).every(([s, left], i) => s >= 480 && left === (i === 2 ? 2 * s : 0)) && spots[9][0] === 40, lines[2]);
  },
  // Losses before a change of the data rate are no reason to lower it once more
  async loweredRate(t) {
    await t.wait(900);
    const evening = async (first, second, rate = '80 Mbit/s', seconds = 1800) => {
      await t.do(() => { Settings.set('mbits', 150); Store.write('enough', 0); }); await t.play(); await t.wait(1200); await t.do(lost => { Play.now.stream.seconds = 1800; Play.now.stream.picture.sum.lost = lost; Play.now.openMenu('format'); }, first); await t.wait(400);
      await t.do(() => { UI.top.root.querySelector('.choice').press(); }); await t.wait(400); await press(t, rate); await t.wait(300); await t.do(() => { [...UI.top.root.querySelectorAll('.choice')].find(one => /Übernehmen/.test(one.innerText)).press(); });
      await t.until(() => Play.now.total && document.body.classList.contains('streaming')); await t.wait(1200); await t.do(([lost, seconds]) => { Play.now.stream.seconds = seconds; Play.now.stream.picture.sum.lost = lost; void Play.now.leave(); }, [second, seconds]); await t.until(() => !Play.now); await t.wait(700);
      const words = await t.do(() => (document.querySelector('.box') || { innerText: sim.toast() }).innerText.replace(/\s+/g, ' ')); if (await t.do(() => !!document.querySelector('.box'))) await t.back(); await t.wait(200); return words;
    }, clean = await evening(200, 0), lossy = await evening(200, 200), soon = await evening(200, 0, '140 Mbit/s', 30);
    await t.do(() => { Settings.set('mbits', 150); Store.write('enough', 0); }); await t.play(); await t.wait(1200); await t.do(() => { Play.now.stream.seconds = 1800; Play.now.stream.picture.sum.lost = 200; Play.now.openMenu('format'); Play.now.wish.codec = 'hevc'; }); await t.wait(400);
    await t.do(() => { [...UI.top.root.querySelectorAll('.choice')].find(one => /Übernehmen/.test(one.innerText)).press(); }); await t.until(() => Play.now.total && document.body.classList.contains('streaming')); await t.wait(900); await t.do(() => { Play.now.stream.seconds = 30; void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(700);
    const codec = await t.do(() => (document.querySelector('.box') || { innerText: sim.toast() }).innerText.replace(/\s+/g, ' ')); if (await t.do(() => !!document.querySelector('.box'))) await t.back();
    t.expect('lowered during the game, and nothing was lost since: the words say so, and nobody asks', /^30 Minuten seit dem Umstellen gespielt\. Kein Bild ging verloren\.$/.test(clean), clean);
    t.expect('… it still loses pictures at the lower rate: the question comes', /Auf 60 Mbit\/s senken/.test(lossy), lossy);
    t.expect('… only the codec was changed at the very end: the rate is still the one that lost them, so the question comes', /Auf 120 Mbit\/s senken/.test(codec), codec);
    t.expect('… lowered at the very end: the words are about the time before, and nobody asks, for he has just done it', /^30 Minuten vor dem Umstellen gespielt\. Unterwegs gingen viele Bilder verloren\. Meist liegt das am WLAN\.$/.test(soon), soon);
  },
  // The answers to that question, and other ways that nobody takes often
  async seldom(t) {
    await t.wait(900);
    const box = () => t.do(() => (document.querySelector('.box') || { innerText: '' }).innerText.replace(/\s+/g, ' ')), game = async () => { await t.play(); await t.wait(900); await t.do(() => { Play.now.stream.seconds = 1800; Play.now.stream.picture.sum.lost = 900; void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(700); return box(); };
    await t.do(() => { Settings.set('mbits', 150); Store.write('enough', 0); const real = Stream.prototype.summary; Stream.prototype.summary = function () { const s = real.call(this); if (s) s.bitrate = 1000 * Settings.all.mbits; return s; }; });
    const first = await game(); await press(t, 'Auf 120 Mbit/s senken'); await t.wait(300); const less = await t.do(() => [Settings.all.mbits, sim.toast()]);
    t.expect('losses: one press takes less data', /Auf 120/.test(first) && less[0] === 120 && /Ab jetzt sind es 120/.test(less[1]), [first, less]);
    const second = await game(); await press(t, 'So lassen'); await t.wait(300); const third = await game(), words = await t.toast();
    t.expect('… who doesn’t want it is told, but not asked again', /Auf 100/.test(second) && !third && /viele Bilder verloren/.test(words) && await t.do(() => Settings.all.mbits) === 120, [second, third, words]);
    await t.play(); await t.wait(900); await t.do(() => { window.typed = []; const i = Play.now.stream.input, type = i.type.bind(i), press = i.press.bind(i); i.type = x => (typed.push(x), type(x)); i.press = c => (typed.push(c), press(c)); Play.now.openMenu('text'); const f = document.querySelector('.field'); f.value = 'Grüße 1'; });
    await t.wait(200); const marked = [];
    for (const key of ['', 'ArrowDown', 'ArrowUp']) { if (key) await t.key(key), await t.wait(60); marked.push(await edge(t, '.well')); }
    t.expect('what the field for a text stands on is marked as long as the field is chosen, and only then', marked[0] === marked[2] && marked[0] !== marked[1], marked);
    const panel = (await t.screen()).text; await t.do(() => { [...UI.top.root.querySelectorAll('.choice')].filter(one => /Enter|Senden|schicken/i.test(one.innerText)).pop().press(); }); await t.wait(200); const typed = await t.do(() => [typed, !!Play.now.menu]);
    t.expect('text for the PC goes as text and not as keys', String(typed[0][0]) === 'Grüße 1' && !typed[1], [panel, typed]); await t.do(() => void Play.now.leave()); await t.until(() => !Play.now); await t.wait(600);
    await t.do(() => { Pcs.all.push(Object.assign({}, Pcs.active, { id: 'y', name: 'ZWEITER', ip: '192.168.1.77', apps: [{ id: 5, name: 'Anderes Spiel' }], marks: {}, played: {} })); Pcs.save(); settings('pc'); }); await t.wait(500);
    await t.do(() => { [...UI.top.root.querySelectorAll('.choice')].find(one => /ZWEITER/.test(one.innerText)).press(); }); await t.wait(300); await press(t, 'Diesen PC benutzen'); await t.wait(500); const other = await t.do(() => [Pcs.active.ip, Pcs.all.length, document.body.innerText.replace(/\s+/g, ' ')]);
    t.expect('another PC is one press away, with its own games', other[0] === '192.168.1.77' && other[1] === 2 && /Anderes Spiel/.test(other[2]), other);
    t.page.removeAllListeners('pageerror');  // the log shall have this one
    await t.page.route('**/host.wasm', r => r.abort()); await t.page.reload(); await t.until(() => /kann nicht starten/.test(document.body.innerText), 5000); const dead = (await t.screen()).text;
    t.expect('a module is missing: the app says so and can be left', /Die App kann nicht starten/.test(dead) && /App beenden/.test(dead), dead);
  },
  async messageKept(t) {
    await t.play(); await t.wait(1200);
    await t.do(() => { const real = Stream.prototype.summary; Stream.prototype.summary = function () { const s = real.call(this); s.seconds = 900; s.picture = Object.assign({}, s.picture, { frames: 54000, lost: 400 }); return s; }; sim.info.game = 0; sim.say({ kind: 'end', reason: 'pc', code: 0x80030023 }); });
    const asked = await t.until(() => /kleinere Datenmenge hilft/.test(document.body.innerText), 4000), { text } = await t.screen();
    t.expect('the question about the data rate also says that the game ended', asked && await t.do(() => /Desktop wurde am PC beendet\./.test(document.querySelector('.box').innerText)), text);
  },
  async refused71(t) {
    await t.wait(900); await t.do(() => { Store.write('speakers', { proven: ['5.1'], failed: [], firmware: '' }); Settings.set('tone', '5.1'); Speakers.play = async () => 'refused'; settings('sound'); void Speakers.check('7.1'); }); await t.wait(450);
    await t.key('Enter'); await t.wait(450); const box = await t.do(() => document.querySelector('.box').innerText.replace(/\s*\n\s*/g, ' | ')); await t.key('Enter'); await t.wait(300);
    t.expect('7.1 is refused, 5.1 stays: nothing contradicts itself', /nimmt 7.1/.test(box) && !/Stereo/.test(box) && /Es bleibt bei 5.1/.test(await t.toast()) && await t.do(() => Settings.all.tone) === '5.1', [box, await t.toast()]);
  },
  // ---- the last look at the corrections ----
  // The connection dies while the PC starts a game, and nothing tells the TV: the worker waits for two minutes
  async deadStart(t) {
    await t.do(() => { sim.host = (task, { app }) => { if (task !== 'launch') return null; sim.info.game = app; return [120000, 0, 'silent', 'silent']; }; });
    await t.play(); await t.wait(2000); await t.back(); await t.wait(500); await t.do(() => { sim.host = null; }); await t.wait(400); await t.key('Enter');
    t.expect('left, and the network is back: plays at once', await t.until(() => document.body.classList.contains('streaming'), 5000) && await starts(t) === 'launch resume', [await starts(t), (await t.screen()).text]);
  },
  async deadStartAsleep(t) {
    await t.do(() => { sim.host = (task, { app }) => { if (task !== 'launch') return null; sim.info.game = app; return [120000, 0, 'silent', 'silent']; }; });
    await t.play(); await t.wait(2000); await t.back(); await t.wait(500); await t.do(() => { sim.info.up = false; sim.info.game = 0; sim.host = null; }); await t.wait(400); await t.key('Enter');
    const woke = await t.until(() => sim.log.some(l => /ask wake/.test(l)), 5000), { text } = await t.screen();
    t.expect('left, and the PC has fallen asleep: a wake signal goes out, and nobody claims to know', woke && /antwortet noch nicht/.test(text) && !/geweckt/.test(text), [woke, text]);
  },
  // A healthy PC that takes its time: the start that was left is still heard, so the next one waits as long as the PC holds it
  async slowStartLeft(t) {
    await t.do(() => { sim.host = task => { if (task !== 'launch' || sim.later) return null; setTimeout(() => { sim.later = sim.made.filter(l => /^host/.test(l)).length; sim.back(); }, 1500); return [3000, { key: [1], url: 'rtsp://1.2.3.4:48010' }]; }; });
    await t.play(); await t.until(() => sim.later); const before = await t.do(() => sim.later); await t.wait(2000);
    const held = await t.do(() => Pcs.active.heldUntil - Date.now()), workers = await t.do(() => sim.made.filter(l => /^host/.test(l)).length);
    t.expect('a start that was left and answered later: the PC\'s ten seconds count', held > 5000 && held <= 11000 && workers === before + 1, [held, before, workers]);
    await t.key('Enter'); t.expect('… and the next one waits for them', await t.until(() => /gibt den vorigen Start noch frei/.test(document.body.innerText), 3000), (await t.screen()).text);
  },
  async errandLeftEarly(t) {
    await t.wait(900); await t.do(() => { sim.info.game = 0; sim.launchMs = 1500; void home.begin(Pcs.active.apps[1], 'shutdown'); }); await t.wait(900); await t.back();
    const told = await t.until(() => /Der PC bleibt an/.test((document.querySelector('.toast') || {}).innerText), 2500); await t.wait(1500);
    t.expect('switching off called off while the desktop still starts: it ends, and the PC stays on', told && await t.do(() => sim.info.game) === 0, [told, await t.do(() => sim.info.game)]);
  },
  async errandLeftRunning(t) {
    await t.wait(900); await t.do(() => { sim.info.game = 8; sim.launchMs = 1500; }); await t.do(() => App.watching()); await t.wait(500); await t.do(() => { void home.begin(Pcs.active.apps[1], 'shutdown'); }); await t.wait(900); await t.back();
    const told = await t.until(() => /Der PC bleibt an/.test((document.querySelector('.toast') || {}).innerText), 2500); await t.wait(2500);
    t.expect('… but a game that ran before goes on', told && await t.do(() => sim.info.game) === 8, [told, await t.do(() => sim.info.game)]);
  },
  async earlyRefusal(t) {
    await t.do(() => { sim.openMs = 300; sim.weak = 'after the first'; }); await t.play();
    t.expect('only the first picture comes whole, before the track is open: words about the data rate', await t.until(() => /Das Bild kommt nicht vollständig an/.test(document.body.innerText), 32000), (await t.screen()).text);
  },
  async otherRefusal(t) {
    await like400(t); await t.do(() => { sim.tv.refuse = true; sim.tv.words = 'AppendResourceAllocationError: Resource allocation failed'; }); await t.play();
    t.expect('refuses everything for another reason: its words stand on the screen', await t.until(() => /nimmt dieses Bildformat nicht an/.test(document.body.innerText) && /Resource allocation failed/.test(document.body.innerText), 42000), (await t.screen()).text);
  },
  // ---- the look at those ----
  // Whoever leaves a slow start sees the start screen while the PC is busy with that start. It isn't asleep
  // The first time with the app: OK, and back before the modules are there
  async pairEarly(t) {
    await unloaded(t, () => { localStorage.setItem('pcs', '[]'); window.webapis = { network: { getIp: () => '192.168.1.5' } }; });
    await t.do(() => { searchNetwork = async (own, found) => found({ id: 'new', name: 'Rechner', ip: '192.168.1.20' }); welcome(); }); await t.wait(500);
    await t.key('Enter'); const asked = await t.until(() => !!document.querySelector('.pin'), 2000); await t.wait(400); await t.back(); await t.wait(300);
    const { top } = await t.screen(); t.expect('pairing before the modules are loaded, and back: the way out is open', asked && /welcome/.test(top), [asked, top]);
    await t.do(() => letLoad()); await t.until(() => App.host); await t.wait(600);
    t.expect('… and nothing is paired afterwards', !await t.do(() => sim.log.some(l => /ask pair/.test(l))), await t.do(() => sim.log.filter(l => /ask/.test(l))));
  },
  async powerEarly(t) {
    await unloaded(t); await press(t, 'PC ausschalten'); await t.wait(300);
    const early = await t.toast(); await t.do(() => letLoad()); await t.until(() => App.state.asked, 3000); await t.wait(200);
    t.expect('"PC ausschalten" before the PC was asked: nobody wakes it', /Einen Moment noch/.test(early) && !await t.do(() => sim.log.some(l => /ask wake/.test(l))), [early, await t.do(() => sim.log.filter(l => /ask/.test(l)))]);
    await press(t, 'PC ausschalten'); await t.wait(300); const quiet = await t.do(() => (document.querySelector('.box') || { innerText: '' }).innerText.replace(/\s+/g, ' ')); t.expect('… and a moment later it is asked whether it shall go off', /PC ausschalten\? .* geht der PC aus\. Ausschalten Neu starten Abbrechen$/.test(quiet), quiet);
    await t.back(); await t.wait(400); await t.do(() => { App.state.asked = false; }); await press(t, 'PC ausschalten'); await t.wait(300); const unsure = await t.do(() => (document.querySelector('.box') || { innerText: '' }).innerText.replace(/\s+/g, ' ')); t.expect('… also while the PC doesn\'t answer because it still works on a start that was left. Nobody knows then whether a game runs', /PC ausschalten\?/.test(unsure) && /Ein Spiel, das dort noch läuft, wird dabei beendet/.test(unsure), unsure);
  },
  async wakeEarly(t) {
    await unloaded(t); await t.do(() => { void pcMenu(Pcs.active); }); await t.wait(500); await press(t, 'Wecken'); await t.wait(500);
    const early = await t.do(() => sim.log.some(l => /ask wake/.test(l))); await t.do(() => letLoad());
    t.expect('"Wecken" before the modules are loaded: the signal goes out as soon as they are', !early && await t.until(() => /Wecksignal ist unterwegs/.test(sim.toast()) && sim.log.some(l => /ask wake/.test(l)), 3000), [early, await t.toast()]);
  },
  // The start screen asks a sleeping PC how it is, and that takes two seconds. The signal doesn't wait behind it
  async wakeAside(t) {
    await t.wait(900); await t.do(() => { sim.info.up = false; }); for (let i = 0; i < 4 && await t.do(() => App.state.here); i++) await t.do(() => App.watching());
    const asks = await t.do(() => { void App.watching(); return App.host.waiting.size; }); await t.wait(100); await t.key('Enter');
    const sent = await t.until(() => App.host.waiting.size > 0 && Log.lines.some(l => /3 Wecksignale gesendet/.test(l[1])), 1800);
    t.expect('OK while the PC is just being asked: the signal goes out all the same', asks === 1 && sent, [asks, sent, await t.do(() => App.host.waiting.size)]);
    t.expect('… and what sent it is gone again', await t.until(() => sim.workers.filter(w => !w.dead).length === 1, 1000), await t.do(() => sim.workers.filter(w => !w.dead).length));
  },
  // The letters are asked for before the scripts run, or the first picture would have no words
  async firstWords(t) {
    const [letters, begins] = await t.do(() => [performance.getEntriesByType('resource').filter(one => /woff2/.test(one.name)).map(one => Math.round(one.startTime)), Log.lines[0][0]]);
    t.expect('all letters are on their way before the app begins', letters.length === 3 && letters.every(at => at < begins), [letters, begins]);
  },
  // Of forty games only those that can be seen fetch their covers, the others before they come into view
  async manyCovers(t) {
    await t.wait(900); const names = Array.from({ length: 40 }, (_, i) => 'Spiel ' + (i + 10));
    await t.do(async n => { const c = document.createElement('canvas'); Object.assign(c, { width: 600, height: 800 }); const b = c.getContext('2d');
      for (let i = 0; i < n; i++) { b.fillStyle = `hsl(${i * 9} 80% 50%)`; b.fillRect(0, 0, 600, 800); await Pictures.keep('x', 20 + i, new Uint8Array(await (await new Promise(done => c.toBlob(done))).arrayBuffer())); } }, 40);
    await games(t, names); await t.wait(500);
    const look = () => t.do(() => { const all = [...document.querySelectorAll('.tile')], seen = all.filter(one => { const { left, right } = one.getBoundingClientRect(); return right > 0 && left < 1920; }); return [all.filter(one => one.querySelector('.picture')).length, seen.length, seen.filter(one => !one.querySelector('.picture') || !one.querySelector('.wind')).length]; });
    const first = await look(), way = []; for (let i = 0; i < 30; i++) await t.key('ArrowRight'), await t.wait(120), way.push(await look());
    t.expect('only the covers that can be seen are fetched at the start', first[0] >= first[1] && first[0] < 15 && !first[2], first);
    t.expect('… and the others are there before they come into view', way.every(one => !one[2]) && way[29][0] > 35, way.filter(one => one[2]).concat([way[29]]));
  },
  // OK on a game before the modules are there: it starts as soon as they are, but not for somebody who has gone on to another page
  async startEarly(t) {
    const order = async () => { await t.key('Enter'); await t.wait(300); return /Einen Moment noch/.test(await t.toast()) && !await t.do(() => !!Play.now); };
    await unloaded(t); const waits = await order(); await t.do(() => letLoad()); t.expect('OK before the modules are loaded: the game starts as soon as they are', waits && await t.until(() => !!Play.now, 3000), [waits, (await t.screen()).text]);
    await t.page.reload(); await t.wait(900); const again = await order(); await press(t, 'Einstellungen'); await t.wait(400); await t.do(() => letLoad()); await t.until(() => App.ready, 5000); await t.wait(500);
    t.expect('… and for somebody who is in the settings by now nothing starts', again && !await t.do(() => !!Play.now) && /Auflösung/.test((await t.screen()).text), [again, (await t.screen()).text]);
    await t.page.reload(); await t.wait(900); const other = await order(); await t.do(() => { Pcs.put(Object.assign({}, Pcs.active, { id: 'y', name: 'ZWEITER' })); home(); }); await t.do(() => letLoad()); await t.until(() => App.ready, 5000); await t.wait(500);
    t.expect('… nor for somebody who has taken another PC', other && !await t.do(() => !!Play.now) && await t.do(() => Pcs.active.id) === 'y', [other, (await t.screen()).text]); await t.do(() => Pcs.remove(Pcs.active));
    // What the TV had lost comes back meanwhile, and with it a new start screen
    await t.page.addInitScript(() => {
      const pcs = JSON.parse(localStorage.getItem('pcs')); pcs[0].marks = {}; localStorage.setItem('pcs', JSON.stringify(pcs)); localStorage.setItem('times', '{}'); const real = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (...about) { const request = real.apply(this, about); Object.defineProperty(request, 'onsuccess', { set: how => request.addEventListener('success', e => setTimeout(how, 1800, e)) }); return request; };
    });
    await t.do(() => { Pcs.active.marks = { Desktop: 'first' }; Pcs.save(); return new Promise(done => setTimeout(done, 400)); }); await t.page.reload(); await t.wait(900); const third = await order(), came = await t.until(() => Log.lines.some(l => /Wiederhergestellt/.test(l[1])), 6000); await t.wait(300); await t.do(() => letLoad());
    t.expect('… also when values that the TV had lost come back in between', third && came && await t.until(() => !!Play.now, 3000) && await t.do(() => Play.now.pc === Pcs.active), [third, came, await t.do(() => Log.lines.map(l => l[1])), (await t.screen()).text]);
  },
  // The helper of the TV that asks the PC doesn't start, twice. That says nothing about the PC, whose hardware address nobody knows
  async slowTv(t) {
    await t.wait(900); await t.do(() => { delete Pcs.active.mac; sim.info.game = 0; sim.deaf = { 'host.js': 2 }; App.host.drop('left'); App.host.ask('info', { patience: 2500 }).catch(() => {}); }); await t.wait(700); await t.key('Enter');
    const came = await t.until(() => document.body.classList.contains('streaming'), 14000);
    t.expect('the TV is slow twice: the start goes on, and nobody says that the PC is silent', came && !await t.do(() => Log.lines.some(l => /Der PC antwortet nicht/.test(l[1]))) && await t.do(() => !sim.deaf['host.js']), await t.do(() => Log.lines.slice(-9).map(l => l[1])));
  },
  // The chosen PC sleeps, and while the app still waits for its answer somebody takes the other one: that one was awake all the time
  async otherAwake(t) {
    await t.wait(900); await t.do(() => { const other = { ...Pcs.active, id: 'zwei', name: 'ZWEITER', ip: '192.168.1.99' }; Pcs.all.push(other); sim.waits = [];
      App.host.ask = (task, { pc }) => (task !== 'info' ? Promise.resolve([]) : new Promise((done, no) => sim.waits.push([pc.name, () => (pc === other ? done({ id: 'zwei', name: 'ZWEITER', mac: pc.mac, https: 1, game: 0, paired: true }) : no(Object.assign(new Error('x'), { reason: 'silent' })))])));
      Object.assign(App.state, { asked: false, here: false, game: 0 }); App.awoke = -1; home(); });
    const first = await t.until(() => sim.waits.length === 1, 3000); await t.do(() => { Pcs.put(Pcs.all.find(one => one.id === 'zwei')); Object.assign(App.state, { asked: false, here: false, game: 0, trouble: '' }); home(); });
    await t.until(() => sim.waits.length === 2, 3000); await t.do(() => sim.waits[0][1]()); await t.wait(100); const between = await t.do(() => ({ ...App.state })); await t.do(() => sim.waits[1][1]()); await t.wait(100); const after = await t.do(() => ({ ...App.state, awoke: App.awoke, name: Pcs.active.name }));
    t.expect('the silence of one PC says nothing about the other', first && !between.asked && after.here && after.awoke === -1 && after.name === 'ZWEITER', [between, after]);
  },
  // OK while the pictures of the games are still coming: the start doesn't wait behind the next one, and whoever leaves it at once is heard
  async launchFirst(t) {
    await t.wait(900); await t.do(() => { Pcs.active.apps = [1, 2, 3, 4, 5, 6].map(id => ({ id, name: 'Spiel ' + id })); Pictures.url = () => new Promise(done => setTimeout(done, 60)); const usual = { id: 'x', name: 'PC', mac: '00:11:22:33:44:55', https: 47984, game: 0, paired: true, codecs: { h264: true, av1: true, av110: true } };
      sim.host = task => (task === 'info' ? [200, usual] : task === 'picture' ? [400, null, 'pc-404', 'none'] : null); sim.asks.length = 0; App.gamesAt = 0; App.state.here = false; home(); });
    const some = await t.until(() => sim.asks.some(one => one[1] === 'picture'), 4000); await t.wait(150); await t.key('Enter'); await t.until(() => sim.asks.some(one => one[1] === 'launch'), 5000); const order = await t.do(() => sim.asks.map(one => one[1]).join());
    t.expect('a start comes before the pictures of the other games', some && /picture,info,launch$/.test(order) && order.split('picture').length < 6, order);
  },
  // A step through the games only moves what is there: no cover that was painted may be painted again. The browser counts
  // that itself, but those before 2022 always say 0
  async stepPaints(t) {
    await t.do(() => { const pc = Pcs.active; pc.apps = Array.from({ length: 14 }, (_, i) => ({ id: 1000 + i, name: 'Spiel ' + (i + 1), hdr: true })); home(); }); await t.wait(500);
    for (let i = 0; i < 9; i++) await t.key('ArrowRight'), await t.wait(60);
    const cdp = await t.page.context().newCDPSession(t.page), slices = () => new Map(layers.filter(one => (one.width === 682 || one.width === 874) && one.height === 972).map(one => [one.backendNodeId, one.paintCount])); let layers = [];
    cdp.on('LayerTree.layerTreeDidChange', all => { layers = all.layers || layers; });
    await t.wait(800); await cdp.send('DOM.enable'); await cdp.send('LayerTree.enable'); for (let i = 0; i < 80 && slices().size < 6; i++) await t.wait(100);
    const seen = [], step = async key => { const before = slices(); await t.key(key); await t.wait(600); const after = slices(); seen.push([[...before.keys()].filter(id => after.has(id)).length, [...before].filter(([id, n]) => after.has(id) && after.get(id) > n).length]); };
    for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) await step(key);
    t.expect('a step to the left or to the right paints no cover that is there already', seen.every(([there, again]) => there >= 6 && !again), seen);
  },
  async gamesLate(t) {
    await t.wait(900); await t.do(() => { delete Pcs.active.apps; let first = true; sim.host = task => (task === 'apps' && first ? (first = false, [100, 0, 'silent', '-113']) : null); const real = App.host.ask.bind(App.host), names = [{ id: 7, name: 'Spiel' }]; App.host.ask = (task, more) => real(task, more).then(answer => (task === 'apps' ? names : answer)); App.gamesAt = 0; home(); });
    await t.wait(600); const before = await t.do(() => document.querySelectorAll('.tile').length);
    t.expect('the first question for the games fails: they come with the next look at the PC', before === 0 && await t.until(() => document.querySelectorAll('.tile').length === 1, 12000), [before, (await t.screen()).text]);
    await t.do(() => { delete Pcs.active.apps; sim.host = task => (task === 'info' ? [20, 0, 'refused', '-111'] : null); home(); });
    t.expect('… and without games it says that Sunshine doesn\'t run, not that the TV is unknown', await t.until(() => /Sunshine läuft dort nicht/.test(document.body.innerText), 5000), (await t.screen()).text);
  },
  // Back after a break in which the PC has fallen asleep
  async awayAsleep(t) {
    await t.play(); await t.wait(1500); await t.do(() => { sim.hide(true); Play.now.stream.end('hidden'); }); await t.wait(1000);
    // From here on the clock of the app runs four times as fast
    await t.do(() => { const real = Date.now.bind(Date), from = real(); Date.now = () => from + 4 * (real() - from); sim.info.up = false; sim.asks.length = 0; App.state.here = false; sim.hide(false); });
    const wakes = () => t.do(() => sim.asks.filter(one => one[1] === 'wake').length), waits = await t.until(() => /antwortet noch nicht/.test(document.body.innerText), 4000), asks = await t.until(() => !!document.querySelector('.box'), 9000), { text } = await t.screen();
    t.expect('back in the app, and the PC sleeps or is off: nothing wakes it without a question', waits && asks && !await wakes() && /antwortet nicht mehr/.test(text) && /Wecken/.test(text), [waits, asks, await wakes(), text]);
    await t.wait(400); await t.page.keyboard.press('Enter'); const signal = await t.until(() => sim.asks.some(one => one[1] === 'wake'), 6000); await t.do(() => { sim.info.up = true; });
    t.expect('… one press wakes it, and the game goes on', signal && await t.until(() => sim.streams === 2 && document.body.classList.contains('streaming'), 9000), [signal, await t.do(() => sim.log.slice(-8))]);
  },
  // Away right after OK, before the first picture or even before the stream has begun, and the PC is off when somebody is back: it had answered a
  // moment before, so nobody wakes it without a question, whether the app still takes it for awake or not
  async awayEarly(t) {
    await t.wait(900); const seen = [];
    for (const [early, here] of [[false, false], [false, true], [true, false], [true, true]]) {
      await t.do(early => { sim.noVideo = true; sim.info.up = true; sim.info.game = 0; sim.asks.length = 0; Object.assign(App.state, { asked: true, here: true }); void home.begin(Pcs.active.apps[0]); if (early) sim.hide(true); }, early);
      const began = await t.until(early => early ? sim.asks.some(one => one[1] === 'info') : Play.now && Play.now.stream && Play.now.stream.arranged, 5000, early) && (!early || await t.wait(600).then(() => t.do(() => !Play.now.stream))); await t.wait(400);
      if (!early) await t.do(() => { sim.hide(true); Play.now.stream.end('hidden', 'for too long'); }); await t.wait(900);
      // From here on the clock of the app runs four times as fast
      await t.do(here => { const real = window.realNow = window.realNow || Date.now.bind(Date), from = real(); Date.now = () => from + 4 * (real() - from); sim.info.up = false; sim.asks.length = 0; App.state.here = here; sim.hide(false); }, here);
      const asks = await t.until(() => !!document.querySelector('.box'), 9000), { text } = await t.screen(), wakes = await t.do(() => sim.asks.filter(one => one[1] === 'wake').length);
      seen.push([began, asks, wakes, /antwortet nicht mehr.*Wecken/.test(text)]);
      await t.do(() => { Date.now = realNow; if (Play.now) Play.now.leave(); }); await t.until(() => !Play.now, 5000); await t.wait(300);
    }
    t.expect('left before the first picture, and the PC is off by now: nothing wakes it without a question', seen.every(one => one.join() === 'true,true,0,true'), seen);
    await t.do(() => { sim.noVideo = false; sim.asks.length = 0; Object.assign(App.state, { asked: false, here: false }); void home.begin(Pcs.active.apps[0]); });
    t.expect('… and a new start from the start screen does', await t.until(() => sim.asks.some(one => one[1] === 'wake'), 6000), await t.do(() => sim.asks.map(one => one[1])));
  },
  // Away right after OK, back for a moment while the PC wakes up, and away again: the game waits until somebody looks
  async awayWhileWaking(t) {
    await t.wait(900); const launched = () => t.do(() => sim.asks.filter(one => one[1] === 'launch').length);
    await t.do(() => { sim.asks.length = 0; sim.info.up = false; Object.assign(App.state, { asked: true, here: true }); void home.begin(Pcs.active.apps[0]); sim.hide(true); }); await t.wait(1500);
    const first = await launched(); await t.do(() => sim.hide(false)); const wakes = await t.until(() => sim.asks.some(one => one[1] === 'wake'), 6000);
    await t.do(() => { sim.hide(true); sim.info.up = true; }); await t.wait(5000); const second = await launched();
    await t.do(() => sim.hide(false)); const plays = await t.until(() => document.body.classList.contains('streaming'), 6000);
    t.expect('away twice while the PC wakes up: nothing starts behind another app, and back in this one the game comes', !first && wakes && !second && plays && await launched() === 1, [first, wakes, second, plays, await launched()]);
  },
  // Back after a break, and the TV gets its network only some seconds later, or Sunshine begins anew just now
  async awayNoNet(t) {
    for (const [how, ms] of [['silent', 3], ['refused', 5]]) {
      await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(1200); await t.do(() => { sim.hide(true); Play.now.stream.end('hidden'); }); await t.wait(1000);
      await t.do(({ how, ms }) => { const till = performance.now() + 6000; sim.host = task => (task === 'info' && performance.now() < till ? [ms, 0, how] : null); window.t0 = performance.now(); sim.hide(false); }, { how, ms });
      await t.wait(4500); const { text } = await t.screen(), there = await t.until(() => document.body.classList.contains('streaming'), 5000), took = await t.do(() => Math.round(performance.now() - t0));
      t.expect(`back in the app, and the PC is ${how} for six seconds: the game goes on by itself, at once and without wrong words`, there && took < 7500 && !/geweckt/.test(text), [there, took, text]);
      await t.do(() => { sim.host = null; void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(500);
    }
  },
  // Back after a break, and Sunshine first refuses for long and then answers late, the PC has another address, or somebody has just woken it by
  // hand and it has no picture yet: the game comes in each case, without a question
  async awayOdd(t) {
    await t.do(() => { const d = Date.now.bind(Date), p = performance.now.bind(performance); window.skew = 0; Date.now = () => d() + skew; performance.now = () => p() + skew; window.really = window.fetch; }); const seen = [];
    for (const how of ['late', 'moved', 'woken']) {
      await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(1200); await t.do(() => { sim.hide(true); Play.now.stream.end('hidden'); }); await t.wait(1000);
      await t.do(how => {
        skew += 100000; const from = performance.now(), after = ms => performance.now() - from > ms, xml = '<root status_code="200"><hostname>PC</hostname><uniqueid>x</uniqueid><HttpsPort>47984</HttpsPort><LocalIP>1.2.3.77</LocalIP></root>'; let late = 1;
        App.ownAddress = () => '1.2.3.50'; window.fetch = (url, more) => (!/^http:..1\.2\.3\./.test(url) ? really(url, more) : new Promise((done, no) => { setTimeout(() => (how === 'moved' && /1\.2\.3\.77/.test(url) ? done({ text: () => Promise.resolve(xml) }) : no(new TypeError('x'))), 20); }));
        sim.host = (task, { pc }) => (how === 'late' && task === 'info' ? !after(16000) ? [20, 0, 'refused'] : late-- > 0 ? [2500, 0, 'silent'] : null : how === 'moved' && pc.ip === '1.2.3.4' && task !== 'wake' ? [2000, 0, 'silent']
          : how === 'woken' && !after(6000) && task === 'info' ? [2000, 0, 'silent'] : how === 'woken' && !after(14000) && task === 'launch' ? [30, 0, 'pc-503', 'Failed to initialize video capture/encoding. Is a display connected and turned on?'] : null);
        sim.asks.length = 0; sim.hide(false);
      }, how);
      const there = await t.until(() => document.body.classList.contains('streaming') || document.querySelector('.box'), 30000); await t.wait(300); seen.push(await t.do(([how, there]) => [how, there && document.body.classList.contains('streaming') ? 'plays' : (document.querySelector('.box') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 60), sim.asks.some(one => one[1] === 'wake') ? 'woken' : '', Pcs.active.ip].join(' ').replace(/ +/g, ' '), [how, there]));
      await t.do(() => { sim.host = null; const { ip } = Pcs.active; if (Play.now && document.body.classList.contains('streaming')) void Play.now.leave(); else sim.back(); Pcs.active.ip = ip === '1.2.3.77' ? '1.2.3.4' : ip; }); await t.until(() => !Play.now, 5000); await t.wait(600);
    }
    t.expect('back in the app: it refuses for long and then answers late, it has moved, or it was just woken by hand. The game goes on, and nobody asks', seen.join() === 'late plays 1.2.3.4,moved plays 1.2.3.77,woken plays 1.2.3.4', seen);
  },
  // Meanwhile somebody has started another game at the PC, from another device. Then this one is over: the app says so and doesn't blame the Wi-Fi
  async otherSince(t) {
    for (const how of ['hidden', 'gone']) {
      await t.do(() => { sim.info.game = 0; sim.host = null; }); await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(1200);
      await t.do(how => {
        if (how === 'hidden') sim.hide(true);
        sim.asks.length = 0; sim.info.game = 7; sim.host = (task, { resume }) => (task === 'launch' && !resume ? [30, 0, 'pc-400', 'An app is already running on this host'] : null);
        Play.now.stream.end(how); if (how === 'hidden') sim.hide(false);
      }, how);
      const over = await t.until(() => !Play.now, 4000), [words, starts] = await t.do(() => [sim.toast(), sim.asks.filter(one => one[1] === 'launch').length]);
      t.expect(`back after "${how}", and another game runs at the PC by now: said at once, and nothing is started`, over && words === 'Desktop läuft am PC nicht mehr.' && !starts, [over, words, starts]);
      await t.until(() => !Play.now, 30000); if (await t.do(() => !!document.querySelector('.box'))) await t.back(); await t.wait(500);
    }
  },
  // Back after a break, and the TV itself has no network for 20 s. Then the PC gets its time from there on: the first question fails all the same
  async awayLateNet(t) {
    await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(1200); await t.do(() => { sim.hide(true); Play.now.stream.end('hidden'); }); await t.wait(500);
    await t.do(() => {
      const date = Date.now, from = date(), back = performance.now(); window.passed = () => 4 * (performance.now() - back); Date.now = () => from + 4 * (date() - from);  // the clock of the app runs four times as fast
      window.webapis = { network: { getActiveConnectionType: () => (passed() < 20000 ? 0 : 1), getIp: () => '10.0.0.9', getSubnetMask: () => '255.255.255.0' } };
      sim.host = task => (task === 'info' && passed() < 24000 ? [passed() < 20000 ? 3 : 600, 0, 'silent'] : null); sim.hide(false);
    });
    const plays = await t.until(() => document.body.classList.contains('streaming'), 12000);
    t.expect('back in the app, and the TV gets its network only after 20 s: the game goes on by itself, also if the first question then fails', plays, [await t.do(() => passed()), (await t.screen()).text]);
  },
  // … and if it gets none for a minute, the words say so and don't blame the PC. The clock runs twelve times as fast
  async awayOffline(t) {
    await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(1200); await t.do(() => { sim.hide(true); Play.now.stream.end('hidden'); }); await t.wait(500);
    await t.do(() => { const date = Date.now, from = date(); Date.now = () => from + 12 * (date() - from); window.webapis = { network: { getActiveConnectionType: () => 0 } }; sim.host = task => (task === 'info' ? [3, 0, 'silent'] : null); sim.asks.length = 0; sim.hide(false); });
    const asks = await t.until(() => document.querySelector('.box'), 20000), words = await t.do(() => (document.querySelector('.box') || document.body).innerText.replace(/\s+/g, ' ').trim());
    t.expect('back in the app, and the TV gets no network for a minute: that is what it says, and nothing about the PC', asks && words === 'Der PC antwortet nicht mehr Der Fernseher hat gerade keine Netzwerkverbindung. Nochmal versuchen Zurück' && !await t.do(() => sim.asks.some(one => one[1] === 'wake')), words);
  },
  // Back in the app and away again at once: what the PC doesn't answer meanwhile is old when somebody reads it
  async awayTwice(t) {
    await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(1200); await t.do(() => { sim.hide(true); Play.now.stream.end('hidden'); }); await t.wait(500);
    await t.do(() => { const date = Date.now, from = date(); Date.now = () => from + 12 * (date() - from); sim.host = task => (task === 'info' ? [3, 0, 'silent'] : null); sim.asks.length = 0; sim.hide(false); }); await t.until(() => sim.asks.length, 3000);
    await t.do(() => sim.hide(true)); await t.wait(3500); const asked = await t.do(() => sim.asks.length); await t.do(() => { sim.host = null; sim.hide(false); }); await t.until(() => document.body.classList.contains('streaming') || document.querySelector('.box'), 6000);
    const plays = await t.do(() => document.body.classList.contains('streaming')), words = await t.do(() => (document.querySelector('.box') || { innerText: '' }).innerText.replace(/\s+/g, ' ').trim());
    t.expect('back and away again while the PC is silent: whoever is back for good gets the game, and no question about a silence that is over', asked > 2 && plays && !words, [asked, plays, words]);
  },
  // The connection breaks when the picture is there, but the sound doesn't run yet: no figures, and the start seems to go on
  async brokenEarly(t) {
    await t.do(() => { sim.deaf = { 'audio.js': 1 }; }); await t.play(); const played = await t.until(() => document.body.classList.contains('streaming'), 4000);
    await t.do(() => { sim.launchMs = 6000; sim.say({ kind: 'end', reason: 'gone', code: 0 }); }); await t.until(() => !document.body.classList.contains('streaming'), 3000); await t.wait(300);
    const { text } = await t.screen(); await t.do(() => pad(1)); await t.wait(100); await t.do(() => pad()); await t.wait(1500); const after = await t.screen();
    t.expect('broken off before the sound ran: the screen says what happens', played && /Noch ein Versuch/.test(text), [played, text]);
    t.expect('… and "back" on the controller leads out', !after.now && !/begin|clear/.test(after.top), after);
  },
  // A PC that sleeps hears the wake signal before it is asked for the first time: that saves 2.5 s
  async wakeFirst(t) {
    await t.wait(900); await t.do(() => { sim.info.up = false; Object.assign(App.state, { asked: true, here: false }); sim.asks.length = 0; }); await t.key('Enter'); await t.wait(1000);
    const asks = await t.do(() => sim.asks.map(one => one[1]).slice(0, 2).join(' ')); t.expect('a PC that sleeps: the wake signal goes out before the first question', asks === 'wake info', asks);
    const slept = await t.until(() => /wird geweckt/.test(document.body.innerText), 9000); await t.do(() => { sim.info.up = true; }); const plays = await t.until(() => document.body.classList.contains('streaming'), 9000), wakes = await t.do(() => Pcs.active.wakes || 0); t.expect('… and one that answers within seconds was awake: that is not the time it needs to wake up', slept && plays && !wakes, [slept, plays, wakes]);
  },
  // The time that the PC needs is remembered for the next evening. If it woke up while the TV let the app sleep behind another one, nobody knows it
  async wokeUnseen(t) {
    await t.wait(900); await t.do(() => { const date = Date.now, timer = performance.now.bind(performance); window.skew = 0; Date.now = () => date() + skew; performance.now = () => timer() + skew; }); const seen = [];
    for (const away of [false, false, true]) {
      await t.do(() => { sim.info.up = false; sim.info.game = 0; Object.assign(App.state, { asked: true, here: false, game: 0 }); void home.begin(Pcs.active.apps[0]); }); await t.until(() => /wird geweckt/.test(document.body.innerText), 9000);
      await t.do(away => { if (away) sim.hide(true), skew += 300000, sim.hide(false); else skew += 12000; sim.info.up = true; }, away);
      await t.until(() => document.body.classList.contains('streaming'), 15000); await t.wait(300); seen.push(await t.do(() => Pcs.active.wakes)); await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(500);
    }
    t.expect('the time a PC needs to wake up is remembered, each time from its own first signal on, but not one in which the app slept', seen[0] >= 12 && seen[0] < 25 && seen[1] >= 12 && seen[1] < 25 && seen[2] === seen[1], seen);
  },
  // … nor does anybody know whether it was the app that woke it. Whoever always switches the PC on by hand reads what to look for. The clocks run
  // twelve times as fast
  async wokeByHand(t) {
    await t.wait(900); await t.do(() => { const d = Date.now.bind(Date), p = performance.now.bind(performance), d0 = d(), p0 = p(); Date.now = () => Math.round(d0 + (d() - d0) * 12); performance.now = () => p0 + (p() - p0) * 12;
      Pcs.active.wakes = 110; sim.info.up = false; sim.host = task => (task === 'info' && !sim.info.up ? [100, 0, 'silent'] : null); Object.assign(App.state, { asked: true, here: false, game: 0 }); App.signalAt = NaN; void home.begin(Pcs.active.apps[0]); });
    const words = () => t.do(() => (document.querySelector('.step') || document.body).innerText), until = seconds => t.until(seconds => performance.now() - App.calledAt > 1000 * seconds, 40000, seconds);
    await until(70); const early = await words(); await until(140); const later = await words(); await until(200); const last = await words(); await t.until(() => document.querySelector('.box'), 30000); const text = await t.do(() => document.querySelector('.box').innerText);
    t.expect('the PC doesn’t wake up in the time that is known: the app says how long it takes, and then what may be wrong', /geweckt … \(\d+ von etwa 110 s\)/.test(early) && /geweckt … \(1\d\d s\)/.test(later) && /Ist Wake-on-LAN an/.test(last), [early, later, last]);
    t.expect('… and the question at the end fits to both, the PC with updates and the one that nobody ever woke', /sechs Minuten lang/.test(text) && /Updates/.test(text) && /Musst du das jedes Mal\? Dann prüfe am PC: Ist Wake-on-LAN/.test(text), text);
  },
  // Somebody wakes the PC and watches something else until it is there. The TV lets the app sleep meanwhile: its clock jumps. After five minutes
  // the game starts, and after a quarter of an hour nobody expects it any more. The same after an interruption
  async sleptWaiting(t) {
    await t.wait(900); await t.do(() => { const real = Date.now; window.skew = 0; Date.now = () => real() + skew; }); const seen = [];
    const sleeps = minutes => t.do(minutes => { if (minutes < 600) sim.hide(true); skew += minutes * 60000; if (minutes < 600) sim.hide(false); }, minutes);  // or the TV sets its clock
    const evening = async minutes => {
      await t.do(() => { sim.info.up = false; sim.info.game = 0; sim.asks.length = 0; Object.assign(App.state, { asked: true, here: false }); void home.begin(Pcs.active.apps[0]); }); await t.until(() => /wird geweckt/.test(document.body.innerText), 9000);
      await sleeps(minutes); await t.wait(1500); await t.do(() => { sim.info.up = true; });
      await t.until(() => document.body.classList.contains('streaming') || !Play.now, 9000); await t.wait(300); seen.push(await t.do(() => [document.body.classList.contains('streaming') ? 'plays' : 'home', (document.querySelector('.box h2') || { innerText: '' }).innerText].join(' ').trim()));
    };
    for (const minutes of [9999, 5, 15]) { if (minutes !== 9999) await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(500); await evening(minutes); }
    t.expect('the PC was woken, and meanwhile the TV set its clock, or the app slept: after five minutes the game starts, after fifteen the start screen is there', seen.join() === 'plays,plays,home', seen);
    seen.length = 0; const broken = async minutes => {
      await t.do(() => { sim.info.up = true; sim.host = null; App.watching(); }); await t.wait(400); await t.do(() => { void home.begin(Pcs.active.apps[0]); }); await t.until(() => document.body.classList.contains('streaming')); await t.wait(1500);
      await t.do(() => { sim.info.up = false; Play.now.stream.end({ reason: 'silent' }); }); await t.until(() => /Ich verbinde neu/.test(document.body.innerText)); await t.wait(500);
      await sleeps(minutes); await t.wait(3500); await t.do(() => { sim.info.up = true; });
      await t.until(() => document.body.classList.contains('streaming') || !Play.now, 9000); await t.wait(300); seen.push(await t.do(() => [document.body.classList.contains('streaming') ? 'plays' : 'home', (document.querySelector('.box h2') || { innerText: '' }).innerText].join(' ').trim()));
    };
    await broken(5); await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(500); await broken(15);
    t.expect('… and the same after an interruption in the middle of a game', seen.join() === 'plays,home', seen);
  },
  // Sunshine answers before Windows has signed anybody in, and until then it starts no game. Right after waking the app goes on trying.
  // Later it names the reason, and the way to the sign-in screen is one press away
  async signIn(t) {
    await t.wait(900); const refuses = times => t.do(times => { sim.refused = 0; sim.host = (task, { app }) => (task === 'launch' && app === 7 && sim.refused < times ? (sim.refused++, [30, 0, 'pc--1', 'Failed to start the specified application']) : null); }, times);
    const plays = ms => t.until(() => document.body.classList.contains('streaming'), ms), stop = async () => { await t.wait(400); await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(400); };
    await refuses(2); await t.do(() => { sim.info.up = false; Object.assign(App.state, { asked: true, here: false }); void home.begin(Pcs.active.apps[0]); }); await t.until(() => /wird geweckt/.test(document.body.innerText), 8000); await t.do(() => { sim.info.up = true; });
    const waits = await t.until(() => /Der PC startet noch/.test(document.body.innerText), 9000), first = await plays(15000); t.expect('woken by the game: it starts as soon as Windows has signed somebody in', waits && first && await t.do(() => sim.refused) === 2, [waits, first]);
    await stop(); await refuses(1); await t.do(() => { sim.info.game = 0; App.awoke = performance.now() - 31000; Object.assign(App.state, { asked: true, here: false }); App.watching(); }); await t.until(() => App.state.here); await t.do(() => { void home.begin(Pcs.active.apps[0]); });
    const second = await plays(9000); t.expect('… the same if it was woken before', second, (await t.screen()).text); await stop();
    await refuses(99); await t.do(() => { sim.info.game = 0; App.awoke = performance.now() - 31000; void home.begin(Pcs.active.apps[0]); }); const told = await t.until(() => /niemand angemeldet/.test(document.body.innerText), 5000), text = await t.do(() => (document.querySelector('.box') || { innerText: '' }).innerText), all = await t.do(() => [...document.querySelectorAll('.box button')].map(one => one.innerText.trim()));
    t.expect('later the app tells the likely reason, and what helps', told && /ließ sich am PC nicht starten/.test(text) && /PIN/.test(text) && all.join() === 'Nochmal versuchen,Zum Desktop,Zurück', [text.slice(0, 400), all]);
    await press(t, 'Zum Desktop'); const third = await plays(6000), app = await t.do(() => Play.now && Play.now.app.name); await t.wait(500); await t.do(() => { Play.now.openMenu(); }); await t.wait(200); const menu = await t.do(() => document.querySelector('.menu').innerText.replace(/\s+/g, ' ')); await t.do(() => { Play.now.openMenu('text'); }); await t.wait(200); await t.do(() => { document.querySelector('.field').value = '1129'; sent.length = 0; }); await press(t, 'Senden und Enter');
    const keys = await t.do(() => sent.filter(b => b[5] === 3).map(b => b[10]).join(' ')); t.expect('… „Zum Desktop“ shows the sign-in screen, and a PIN is typed with keys', third && app === 'Desktop' && keys === '49 49 50 57 13' && !await t.do(() => sim.typed()), [third, app, keys]);
    t.expect('… where the menu doesn\'t speak of a game', /Stream verlassen Was am PC offen ist, läuft dort weiter/.test(menu) && !/Das Spiel läuft/.test(menu), menu);
    await stop(); await t.do(() => { sim.info.game = 0; Pcs.active.apps = Pcs.active.apps.slice(0, 1); void home.begin(Pcs.active.apps[0]); }); await t.until(() => /niemand angemeldet/.test(document.body.innerText), 5000); const none = await t.do(() => document.querySelector('.box').innerText); t.expect('… without that entry nobody is sent there', !/Desktop/.test(none), none);
  },
  // A number with more digits than the queue has room for
  async longNumber(t) {
    await t.play(); await t.wait(900);
    const types = async digits => { await t.do(n => { sent.length = 0; Play.now.openMenu('text'); document.querySelector('.field').value = '7'.repeat(n); [...UI.top.root.querySelectorAll('.choice')].filter(one => /Senden und Enter/.test(one.innerText)).pop().press(); }, digits); await t.wait(300);
      return t.do(() => [sim.typed().length, sent.filter(b => b[5] === 3).length, sim.full]); };
    const pin = await types(40), long = await types(200);
    t.expect('a PIN goes as keys, a longer number as text, and nothing of it gets lost', String(pin) === '0,41,0' && String(long) === '200,1,0', [pin, long]); await t.do(() => void Play.now.leave()); await t.until(() => !Play.now);
  },
  // Somebody leaves the start while the PC wakes up, and begins another one that finds it awake with its very first question
  async wokenBetween(t) {
    await t.wait(900); await t.do(() => { sim.info.up = false; Object.assign(App.state, { asked: true, here: false }); void home.begin(Pcs.active.apps[0]); }); await t.until(() => /wird geweckt/.test(document.body.innerText), 8000);
    await t.do(() => { sim.refused = 0; sim.host = (task, { app }) => (task === 'launch' && app === 7 && sim.refused < 2 ? (sim.refused++, [30, 0, 'pc--1', 'Failed to start the specified application']) : null); void Play.now.leave(); }); await t.until(() => !Play.now);
    await t.do(() => { sim.info.up = true; App.state.asked = false; void home.begin(Pcs.active.apps[0]); }); const plays = await t.until(() => document.body.classList.contains('streaming'), 15000);
    t.expect('the PC wakes up between two starts: the second one still has patience until somebody is signed in', plays && await t.do(() => sim.refused) === 2, (await t.screen()).text);
    await t.wait(400); await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await t.do(() => { sim.info.game = 0; sim.refused = 0; App.awoke = performance.now() - 31000; App.state.asked = false; void home.begin(Pcs.active.apps[0]); });
    t.expect('… and that is over once it was told', await t.until(() => /niemand angemeldet/.test(document.body.innerText), 5000) && await t.do(() => sim.refused) === 1, (await t.screen()).text);
  },
  // A command that belongs to „Desktop“ fails as well as long as nobody is signed in. Then this way isn't offered again and again
  async desktopRefused(t) {
    await t.wait(900); await games(t, ['Cyberpunk 2077', 'Desktop']); await t.do(() => { App.awoke = performance.now() - 31000; sim.host = task => (task === 'launch' ? [30, 0, 'pc--1', 'Failed to start the specified application'] : null); });
    await t.key('Enter'); await t.until(() => /niemand angemeldet/.test(document.body.innerText), 5000); await t.wait(400); await press(t, 'Zum Desktop'); await t.until(() => /Der Desktop ließ sich/.test(document.body.innerText), 5000); await t.wait(400);
    const [text, all, end] = await t.do(() => { const box = document.querySelector('.box'); return [box.innerText.replace(/\s+/g, ' '), [...box.querySelectorAll('button')].map(one => one.innerText.trim()).join(), box.getBoundingClientRect().bottom]; });
    t.expect('„Desktop“ is refused as well: other words, and no way in a circle', /noch niemand angemeldet: Melde dich dort einmal an\./.test(text) && !/Anleitung/.test(text) && all === 'Nochmal versuchen,Zurück' && end < 1040, [text, all, end]);
    await press(t, 'Zurück'); await t.wait(400); await press(t, 'PC ausschalten'); await t.wait(400); await press(t, 'Ausschalten'); await t.until(() => /ließ sich am PC nicht starten/.test(document.body.innerText), 5000);
    t.expect('… the same if the PC is to be switched off', /Der Desktop ließ sich am PC nicht starten/.test((await t.screen()).text), (await t.screen()).text);
  },
  // The clock of the TV stands years in the past until the network tells it the time. What was noted for the switching off means nothing then
  async wrongClock(t) {
    await t.wait(900); await t.do(() => { Object.assign(Pcs.active, { offUntil: Date.now() + 94608120000, offKind: '/s' }); return App.watching(); }); await t.wait(300);
    const line = await t.do(() => document.body.innerText); await t.key('Enter'); const plays = await t.until(() => document.body.classList.contains('streaming'), 5000);
    t.expect('a clock that was wrong: the PC does not go off for years, and OK starts the game', !/geht gerade aus/.test(line) && plays && !await t.do(() => Pcs.active.offUntil), [line.slice(0, 200), plays]);
  },
  // The database of the TV answers after the patience is over, or the TV closes it: what is written later still gets its second copy
  async lateBase(t) {
    const copy = () => t.do(() => new Promise(done => { const r = indexedDB.open('slipstream', 1); r.addEventListener('success', () => { const q = r.result.transaction('copies').objectStore('copies').get('settings'); q.onsuccess = () => { r.result.close(); done(q.result ? q.result.text : ''); }; }); }));
    await t.wait(900); await t.do(async () => { const base = await Shelf.open(); base.close(); base.onclose(); }); await t.do(() => Settings.set('mbits', 70)); await t.wait(400); const closed = await copy();
    await t.page.addInitScript(() => { const real = IDBFactory.prototype.open; let first = true; IDBFactory.prototype.open = function (...about) { const request = real.apply(this, about), late = first; first = false; if (late) Object.defineProperty(request, 'onsuccess', { set: how => request.addEventListener('success', e => setTimeout(how, 5600, e)) }); return request; }; });
    await t.page.reload(); await t.until(() => Log.lines.some(l => /Keine Zweitschrift/.test(l[1])), 7000); await t.wait(1800); await t.do(() => Settings.set('mbits', 80)); await t.wait(600); const late = await copy();
    t.expect('a database that was closed or answered late gets the copies again', /70/.test(closed) && /80/.test(late), [closed, late]);
    await t.do(() => { Shelf.database = null; const real = IDBFactory.prototype.open; IDBFactory.prototype.open = function () { IDBFactory.prototype.open = real; const request = {}; setTimeout(() => request.onerror(), 20); return request; }; Settings.set('mbits', 90); }); await t.wait(200); await t.do(() => Settings.set('mbits', 100)); await t.wait(400);
    t.expect('… also one that failed once', /100/.test(await copy()), await copy());
  },
  // The network is gone just when the PC gets the command to switch off: no step comes before the last one has arrived, and if the
  // connection breaks before the PC has confirmed Enter, the app connects again and sends the command once more
  async commandHeld(t) {
    const sends = async () => { await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.do(() => { sent.length = 0; Play.now.power = 'shutdown'; Play.now.switchOff(0).catch(() => {}); }); },
      said = () => t.do(() => Log.lines.filter(l => /Ausschalten/.test(l[1])).map(l => l[1].slice(13)).join()), typed = () => t.do(() => sent.filter(b => b[5] === 0x17).length);
    await sends(); await t.do(() => { sim.control.holds = true; }); await t.wait(3500); const first = await said(), early = await typed();
    await t.do(() => { sim.control.holds = false; }); await t.until(() => /Enter/.test(Log.lines.map(l => l[1]).join()), 5000); const later = await t.until(() => /1,5 Minuten sollte er ausgehen/.test(sim.toast()), 6000);
    t.expect('nothing is typed before the window for it has arrived', first === 'Win + R' && !early && later, [first, early, later, await said()]);
    await t.until(() => !Play.now && document.querySelector('.shelf')); await t.do(() => { delete Pcs.active.offUntil; delete Pcs.active.offKind; sim.info.game = 0; Log.lines.length = 0; App.watching(); }); await t.wait(500); const before = await t.do(() => sim.streams);
    await sends(); await t.until(() => /Win/.test(Log.lines.map(l => l[1]).join())); await t.wait(1500); await t.do(() => { const { say } = Log; Log.say = text => { say.call(Log, text); if (/und Enter/.test(text)) sim.control.holds = true, Log.say = say; }; });
    await t.until(() => /und Enter/.test(Log.lines.map(l => l[1]).join()), 5000); await t.wait(1500); const waits = await t.do(() => !!Play.now && !/hat den Befehl\. In/.test(sim.toast())); await t.do(() => { sim.control.holds = false; sim.say({ kind: 'end', reason: 'gone', code: 0 }); });
    const again = await t.until(() => /1,5 Minuten sollte er ausgehen/.test(sim.toast()), 25000), lines = await said();
    t.expect('a command that never arrived is sent again over a new connection', waits && again && /^Win \+ R,Befehl und Enter,Win \+ R,Befehl und Enter$/.test(lines) && await t.do(() => sim.streams) === before + 2, [waits, again, lines, before, await t.do(() => sim.streams)]);
  },
  // The PC confirms nothing, and the connection stands all the same: nobody goes on, and nobody ever says that it goes off
  async neverConfirmed(t) {
    const seen = [];
    for (const from of ['Win \\+ R', 'und Enter']) {
      await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(300);
      await t.do(from => { sent.length = 0; Log.lines.length = 0; sim.asks.length = 0; const { say } = Log; Log.say = text => { say.call(Log, text); if (new RegExp(from).test(text)) sim.control.holds = true, Log.say = say; }; Play.now.power = 'shutdown'; Play.now.switchOff(0).catch(() => {}); }, from);
      await t.until(from => Log.lines.some(l => new RegExp('Ausschalten: .*' + from).test(l[1])), 6000, from); await t.wait(200);
      await t.do(() => { const now = window.tick = performance.now.bind(performance), since = now(); performance.now = () => since + 6 * (now() - since); }); await t.wait(3000);
      seen.push(await t.do(() => [!!Play.now, Play.now && Play.now.power, /hat den Befehl\. In/.test(sim.toast()), sent.filter(b => b[5] === 0x17).length > 0, Log.lines.filter(l => /Ausschalten/.test(l[1])).length, sim.asks.filter(one => one[1] === 'quit').length].join()));
      await t.until(() => !Play.now && sim.toast(), 15000); seen.push(await t.do(() => [sim.toast(), sim.asks.filter(one => one[1] === 'quit').length, !!Pcs.active.typing].join())); await t.do(() => { const real = tick, late = performance.now() - real(); performance.now = () => real() + late; sim.control.holds = false; });
      if (/Enter/.test(from)) { await t.wait(400); seen.push(await t.do(() => document.querySelector('.state').textContent)); await t.key('Enter'); await t.until(() => document.querySelector('.box'), 4000); seen.push(await t.do(() => document.querySelector('.box').innerText)); await t.back(); await t.wait(300); }
      await t.do(() => { delete Pcs.active.offUntil; delete Pcs.active.offKind; sim.info.game = 0; document.querySelectorAll('.toast').forEach(one => one.remove()); App.watching(); }); await t.wait(500);
    }
    t.expect('no confirmation before the text of the command: nothing is typed', seen[0] === 'true,shutdown,false,false,1,0', seen[0]);
    t.expect('… after a while the app gives up and says so. The half command is closed next time', seen[1] === 'Der PC hat den Befehl nicht bestätigt. Er bleibt an.,0,true', seen[1]);
    t.expect('none after Enter: no word that the PC goes off, no second command, and the game stays', seen[2] === 'true,shutdown,false,true,2,0', seen[2]);
    t.expect('… and at the end that nobody knows', seen[3] === 'Vielleicht hat der PC den Befehl schon. Dann geht er gleich aus.,0,true', seen[3]);
    t.expect('… nor do the start screen and the question behind OK claim that it goes off', /^Der PC geht vielleicht gerade aus\./.test(seen[4]) && /^Der PC geht vielleicht gleich aus\s+Er hat den Befehl nicht bestätigt\./.test(seen[5]) && /Trotzdem starten/.test(seen[5]), seen.slice(4));
  },
  // The game that ran is over when somebody answers whether the PC shall go off. Nobody starts it anew only for the command
  async endedSinceQuestion(t) {
    await t.wait(900); await games(t, ['Anton', 'Desktop'], 'Anton'); await press(t, 'PC ausschalten'); await t.wait(400); const asks = await t.do(() => document.querySelector('.box').innerText); await t.do(() => { sim.info.game = 0; }); await press(t, 'Ausschalten');
    await t.until(() => document.body.classList.contains('streaming'), 6000); const seen = await t.do(() => [Play.now.app.name, sim.asks.filter(a => a[1] === 'launch').length]); await t.wait(300); await t.back(); await t.until(() => !Play.now, 5000); await t.wait(300);
    t.expect('the game has ended since the question: the command goes over the desktop', /Anton wird dabei beendet/.test(asks) && seen.join() === 'Desktop,1' && await t.do(() => sim.info.game) === 0, [asks, seen, await t.do(() => sim.info.game)]);
    await games(t, ['Anton', 'Desktop'], 'Anton'); await t.do(() => { sim.noVideo = true; document.querySelectorAll('.toast').forEach(one => one.remove()); }); await press(t, 'PC ausschalten'); await t.wait(400); const before = await t.do(() => sim.streams); await press(t, 'Ausschalten');
    await t.until(`sim.streams > ${before}`, 6000); await t.wait(500); await t.do(() => { sim.info.game = 0; sim.say({ kind: 'end', reason: 'pc', code: GAME_ENDED }); }); await t.until(() => !Play.now, 5000); await t.wait(400);
    t.expect('… and if it ends before the first picture, the app says that the PC stays on', /^Anton wurde am PC beendet\. Der PC ist noch an\.$/.test(await t.toast()) && !await t.do(() => !!document.querySelector('.box')), [await t.toast(), (await t.screen()).text]);
  },
  // The game ends by itself while the PC is told to go off, or the PC gets the command and the TV never hears of it
  async endedWhileSending(t) {
    await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(800); await t.do(() => { Play.now.power = 'shutdown'; Play.now.switchOff(0).catch(() => {}); }); await t.until(() => Log.lines.some(l => /Win \+ R/.test(l[1])), 3000);
    await t.do(() => { sim.info.game = 0; sim.say({ kind: 'end', reason: 'pc', code: GAME_ENDED }); }); await t.until(() => !Play.now && sim.toast(), 6000);
    t.expect('the game ends before the command is typed: the app says that the PC stays on', /wurde am PC beendet\. Der PC ist noch an\.$/.test(await t.toast()) && !await t.do(() => Pcs.active.offUntil), await t.toast());
    const lost = async then => {
      await t.wait(300); await t.do(() => { Log.lines.length = 0; sim.info.game = 0; delete Pcs.active.offUntil; delete Pcs.active.offKind; document.querySelectorAll('.toast').forEach(one => one.remove()); return App.watching(); }); await t.play(); await t.until(() => document.body.classList.contains('streaming'), 15000); await t.wait(800);
      await t.do(() => { const { say } = Log; Log.say = text => { if (/und Enter/.test(text)) sim.control.holds = true, Log.say = say; return say.call(Log, text); }; Play.now.power = 'shutdown'; Play.now.switchOff(0).catch(() => {}); });
      await t.until(() => Log.lines.some(l => /und Enter/.test(l[1])), 9000); await t.wait(300); await then(); await t.until(() => !Play.now && sim.toast(), 9000); await t.wait(200);
      return t.do(() => [sim.toast(), (document.querySelector('.state') || {}).textContent]);
    };
    const breaks = () => t.do(() => { sim.control.holds = false; sim.say({ kind: 'end', reason: 'gone', code: 0 }); });
    const back = await lost(async () => { await breaks(); await t.until(() => /bekommt der PC den Befehl/.test(sim.notice()), 9000); await t.wait(300); await t.back(); });
    t.expect('the PC may have the command, only its answer is missing, and the user goes back: nobody says that it stays on', /^Vielleicht hat der PC den Befehl schon\. Dann geht er gleich aus\.$/.test(back[0]) && /geht vielleicht gerade aus/.test(back[1]), back);
    const home = await lost(async () => { await t.do(() => sim.hide(true)); await breaks(); await t.wait(600); await t.do(() => sim.hide(false)); });
    t.expect('… the same if the app is left at that moment', /^Vielleicht hat der PC den Befehl schon/.test(home[0]), home);
  },
  // „… ist nicht ausgegangen“ is only for a PC that never went off
  async neverWentOff(t) {
    const alarm = ms => t.until(() => /ist nicht ausgegangen/.test(sim.toast()), ms), fresh = () => t.do(() => { document.querySelectorAll('.toast').forEach(one => one.remove()); sim.info.up = true; sim.info.game = 0; delete Pcs.active.offUntil; delete Pcs.active.offKind; return App.watching(); });
    await clock(t); await switchedOff(t); await t.do(() => { sim.info.up = false; }); await t.do(() => App.watching()); await t.wait(100); await t.do(() => { sim.info.up = true; }); await jump(t, 160000); await t.do(() => App.watching());
    t.expect('it is still on: the app says so, even if one answer right after the order came too late', await alarm(3000), await t.toast());
    await fresh(); await switchedOff(t); await t.do(() => settings('last')); await t.wait(300); await t.do(() => { sim.info.up = false; }); await jump(t, 170000); await t.back(); const quiet = !await alarm(6500);
    const noted = await t.do(() => Log.lines.map(l => l[1]).filter(l => /^Nach dem Ausschalten/.test(l)).pop());
    t.expect('it went off while the settings were open: no false alarm', quiet && await t.do(() => App.state.asked && !App.state.here) && /ist der PC aus$/.test(noted), [quiet, await t.toast(), await t.do(() => App.state), noted]);
    await fresh(); await switchedOff(t); await t.do(() => { sim.info.up = false; }); await jump(t, 100000); for (let i = 0; i < 3; i++) await t.do(() => App.watching()), await t.wait(200);
    await t.do(() => { sim.info.up = true; }); await jump(t, 60000); await t.do(() => App.watching()); t.expect('it went off, and somebody switched it on again: no false alarm', !await alarm(1500) && await t.do(() => App.state.here), [await t.toast(), await t.do(() => App.state)]);
    await fresh(); await switchedOff(t); await t.do(() => { sim.info.up = false; }); await jump(t, 100000); await t.do(() => { settings('pc'); void pcMenu(Pcs.active); }); await t.wait(400); await press(t, 'Wecken'); await t.wait(300); await t.do(() => { sim.info.up = true; }); await jump(t, 55000); await t.do(() => home());
    t.expect('it went off, and was woken in the settings: no false alarm', !await alarm(2500) && await t.do(() => App.state.here), [await t.toast(), await t.do(() => App.state)]);
  },
  // What the app says about ending a game is true for each kind of entry, and whoever leaves the app hears of a game that goes on
  async endWords(t) {
    await t.wait(900); await games(t, ['Anton', 'Desktop'], 'Anton'); const box = () => t.do(() => (document.querySelector('.box') || { innerText: '' }).innerText.replace(/\s+/g, ' ')), runs = n => t.do(n => { sim.info.game = n < 0 ? 0 : Pcs.active.apps[n].id; App.watching(); }, n);
    await t.back(); await t.wait(300); const leave = await box(); await t.back(); await t.wait(300); await press(t, 'Spiel beenden'); await t.wait(300); const game = await box(); await press(t, 'Beenden'); const toast = await t.until(() => /Sunshine hat Anton beendet/.test(sim.toast()), 5000);
    await t.wait(200); await runs(1); await t.until(() => App.state.game === Pcs.active.apps[1].id); await t.wait(100); await press(t, 'Desktop beenden'); await t.wait(300); const desktop = await box(); await t.back(); await t.wait(300); await t.back(); await t.wait(300); const quiet = await box(); await t.back();
    await t.wait(300); await runs(0); await t.until(() => App.state.game === 7 || App.state.game && !/desktop/i.test((Pcs.active.apps.find(a => a.id === App.state.game) || {}).name)); await t.do(() => { App.state.here = false; }); await t.back(); await t.wait(300); const away = await box(); await t.back(); await t.do(() => { App.state.here = true; });
    await t.wait(300); await runs(-1); await t.until(() => !App.state.game); await t.back(); await t.wait(300); const none = await box();
    await t.back(); await t.do(() => { sim.info.game = 777; return App.watching(); }); await t.wait(300); await press(t, 'Laufendes Programm beenden'); await t.wait(300); await press(t, 'Beenden'); const unknown = await t.until(() => /Sunshine hat das laufende Programm beendet\./.test(sim.toast()), 5000); t.expect('… also for a program that isn\'t in the list', unknown, await t.toast());
    t.expect('ending a game: what it means for each kind of entry', /Fortschritt verloren.*Steam/.test(game) && toast && /was am PC offen ist, läuft dort weiter/i.test(desktop) && !/verloren/.test(desktop), [game, toast, desktop]);
    t.expect('leaving the app: a game that goes on is named, the desktop is not', /Anton läuft am PC mit voller Last weiter/.test(leave) && quiet === none && /Der PC ist noch an\. Beenden PC ausschalten Bleiben$/.test(none) && !/läuft/.test(none) && away === 'Slipstream beenden? Beenden Bleiben', [leave, quiet, away, none]);
  },
  // The PC goes off while the app asks whether to switch it off: nobody wakes it for that
  async offMeanwhile(t) {
    const answer = name => t.do(name => { [...UI.top.root.querySelectorAll('.choice')].find(one => one.innerText.trim() === name).press(); }, name), seen = [];
    for (const [first, last] of [['', 'PC ausschalten'], ['PC ausschalten', 'Ausschalten']]) {
      await t.do(() => { sim.info.up = true; void App.watching(); }); await t.until(() => App.state.here); await t.back(); await t.wait(400); if (first) await answer(first), await t.wait(400);
      await t.do(() => { sim.info.up = false; void App.watching(); }); await t.until(() => !App.state.here, 25000); await t.do(() => { sim.asks.length = 0; }); await answer(last); await t.wait(600);
      seen.push(await t.do(() => [sim.toast().trim(), sim.asks.filter(one => one[1] !== 'info').length, !!document.querySelector('.box'), !!Play.now].join())); await t.wait(200);
    }
    t.expect('the PC goes off while the question stands there: the answer doesn’t wake it', seen.every(one => one === 'Der PC antwortet nicht mehr. Vielleicht ist er schon aus.,0,false,false'), seen);
  },
  // … also if that was only a moment ago, so that the app hasn't noticed it yet
  async offJustNow(t) {
    const answer = name => t.do(name => { [...UI.top.root.querySelectorAll('.choice')].find(one => one.innerText.trim() === name).press(); }, name), box = () => t.do(() => (document.querySelector('.box') || { innerText: '' }).innerText.replace(/\s+/g, ' ').trim()), wakes = () => t.do(() => sim.asks.filter(one => one[1] === 'wake').length);
    await t.until(() => App.state.here, 9000); await answer('PC ausschalten'); await t.wait(400); await t.do(() => { sim.info.up = false; sim.asks.length = 0; }); await answer('Ausschalten');
    const told = await t.until(() => /antwortet nicht/.test((document.querySelector('.box') || { innerText: '' }).innerText), 25000), words = await box(), first = await wakes(); await t.wait(400); await t.key('Enter'); await t.wait(3000);
    t.expect('it goes off a moment before the answer: nothing wakes it either, also when somebody tries once more', told && !first && !await wakes() && /^Der PC antwortet nicht mehr Vielleicht ist er aus .* Nochmal versuchen Zurück$/.test(words), [told, first, await wakes(), words]);
  },
  // „PC ausschalten“ says what ends with it, and if it can't be done, why
  async offWords(t) {
    await t.until(() => App.state.here, 9000); await t.do(() => { sim.host = task => (task === 'info' ? [60000, 0, 'silent'] : null); }); const seen = [];
    for (const game of [7, 8, 4711, 0]) seen.push(await t.do(async game => { App.state.game = game; void powerQuestion(Pcs.active, () => {}); await new Promise(done => setTimeout(done, 60)); const said = document.querySelector('.box').innerText.replace(/\s+/g, ' '); sim.back(); await new Promise(done => setTimeout(done, 60)); return said; }, game));
    for (const trouble of ['refused', 'unknown-here', 'other-pc']) seen.push(await t.do(async trouble => { hushToast(); App.state.trouble = trouble; void powerQuestion(Pcs.active, () => {}); await new Promise(done => setTimeout(done, 60)); return document.querySelector('.box') ? 'a question' : sim.toast(); }, trouble));
    t.expect('the question names what ends', [/ Spiel wird dabei beendet\. Nicht/, / Was am PC offen ist, wird dabei beendet\. Nicht/, / Das laufende Programm wird dabei beendet\. Nicht/, / 1,5 Minuten danach geht der PC aus\. Ausschalten/].every((words, i) => words.test(seen[i])), seen.slice(0, 4));
    t.expect('… and without a pairing, or if another PC answers, it says that and asks nothing', seen.slice(4).join('|') === 'Dafür muss Sunshine am PC laufen.|Der PC kennt diesen Fernseher nicht mehr.|Unter dieser Adresse antwortet ein anderer PC.', seen.slice(4));
  },
  // From the first line of the menu to its last one is one press, so the way to „PC ausschalten“ is short
  async ring(t) {
    await t.wait(900); await t.key('Enter'); await t.until(() => document.body.classList.contains('streaming')); await t.wait(700); const on = () => t.do(() => UI.top.focus.innerText.split('\n')[0]);
    await t.back(); await t.wait(400); const seen = [await on()]; for (const key of ['ArrowUp', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp']) await t.key(key), await t.wait(60), seen.push(await on());
    t.expect('up from the first line of the menu goes to the last one, down leads back', seen.join() === 'Weiter,PC ausschalten,Weiter,PC ausschalten,Desktop beenden,Stream verlassen', seen);
    for (let i = 0; i < 9; i++) await t.page.keyboard.down('ArrowDown'), await t.wait(120); const held = await on(); await t.page.keyboard.up('ArrowDown'); t.expect('a held key stops at the end', held === 'PC ausschalten', held);
  },
  // The desktop is no game. The same words for its end everywhere, and none about a game
  async desktopWords(t) {
    await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(300); const words = () => t.do(() => document.querySelector('.menu').innerText.replace(/\s+/g, ' ')), seen = [];
    for (const panel of [undefined, 'power']) { await t.do(panel => { Play.now.openMenu(panel); }, panel); await t.wait(200); seen.push(await words()); }
    await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(400); seen.push(await t.do(() => document.querySelector('.foot').innerText.replace(/\s+/g, ' ')));
    t.expect('the desktop: its end has one name in the menu and on the start screen, and nothing speaks of a game', /Desktop beenden/.test(seen[0]) && /Nach 1,5 Minuten geht der PC aus/.test(seen[1]) && /^Desktop beenden/.test(seen[2]) && !/Spiel/.test(seen.join().replace('Weiterspielen', '')), seen);
  },
  // Somebody removes the TV at the PC while a game runs. The PC then says nothing about its game any more: that doesn't mean that it is over
  async forgotten(t) {
    await t.wait(900); await t.key('Enter'); await t.until(() => document.body.classList.contains('streaming')); await t.wait(1500);
    await t.do(() => { sim.host = task => (task === 'info' ? [10, { id: 'x', name: 'PC', mac: '', https: 47984, game: 0, paired: false, trouble: 'unknown-here' }] : null); sim.noVideo = sim.control.silent = true; });
    const asks = await t.until(() => /kennt diesen Fernseher nicht mehr/.test(document.body.innerText), 20000), words = (await t.screen()).text;
    t.expect('the PC forgets the TV while a game runs: the app says that, and not that the game has ended', asks && !/beendet/.test(words), words.slice(0, 200));
  },
  // The TV lost what was written last, and its database is so slow that the copy comes when a game already runs. What happens to the PC from
  // then on belongs to the same one
  async repairLate(t) {
    await t.wait(900); await t.do(() => { Pcs.active.marks = { Desktop: 'first' }; Pcs.save(); return new Promise(done => setTimeout(done, 400)); });
    await t.page.addInitScript(() => {
      const pcs = JSON.parse(localStorage.getItem('pcs')); delete pcs[0].marks; localStorage.setItem('pcs', JSON.stringify(pcs)); localStorage.setItem('times', '{}'); const real = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (...about) { const request = real.apply(this, about); Object.defineProperty(request, 'onsuccess', { set: how => request.addEventListener('success', e => { const wait = setInterval(() => document.body.classList.contains('streaming') && performance.now() > (window.reads || (window.reads = performance.now() + 500)) && (clearInterval(wait), how(e)), 50); }) }); return request; };
    });
    await t.page.reload(); await t.wait(600); await t.key('Enter'); const plays = await t.until(() => document.body.classList.contains('streaming')), late = await t.do(() => !Log.lines.some(l => /Wiederhergestellt/.test(l[1])));
    const came = await t.until(() => Log.lines.some(l => /Wiederhergestellt: .*pcs/.test(l[1])), 6000), same = await t.do(() => [Play.now.pc === Pcs.active, (Pcs.active.marks || {}).Desktop]); await t.wait(1500); await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now);
    const kept = await t.do(() => (JSON.parse(localStorage.getItem('pcs'))[0].played || {}).Desktop); t.expect('lost values come back when a game already runs: what was played counts all the same', plays && late && came && same.join() === 'true,first' && kept && kept.seconds > 0, [plays, late, came, same, kept]);
  },
  // The start screen was open when the TV went to another app. After five minutes everything is as before. After a night the PC sleeps, and
  // the first OK must wake it without asking first
  async backLater(t) {
    await t.wait(900); await games(t, ['Anton', 'Berta'], 'Berta'); await t.do(() => { const real = Date.now; window.skew = 0; Date.now = () => real() + skew; });
    const back = minutes => t.do(minutes => { sim.hide(true); skew += minutes * 60000; if (minutes > 60) sim.info.up = false; sim.asks.length = 0; sim.hide(false); return [...document.querySelectorAll('.state, .go')].map(one => one.innerText).join(); }, minutes);
    const soon = await back(5), later = await back(600); await t.key('Enter'); await t.wait(3200); const asks = await t.do(() => sim.asks.map(one => one[1]).filter(one => one === 'info' || one === 'wake').slice(0, 2).join(' '));
    t.expect('back after five minutes: the game still runs. Back after a night: nobody says so, and OK wakes the PC at once', /Läuft gerade am PC\.,Weiterspielen/.test(soon) && later === ',Starten' && /^(info )?wake/.test(asks), [soon, later, asks]);
  },
  // Some TVs change their picture only 50 times per second after switching on, until somebody follows the advice. And a stream can have another rate than the menus
  async rateAgain(t) {
    await t.until(() => App.rate, 9000); const rate = () => t.do(() => App.rate), at = value => t.do(value => { pictureRate = async () => value; }, value);
    // The times that a TV tells waver, and a busy page misses some. The worst of ten tries each, in millionths
    const off = await t.do(async () => {
      const real = requestAnimationFrame, worst = []; let seed = 1; const chance = () => (seed = Math.imul(seed, 1664525) + 1013904223 | 0) / 2 ** 32 + 0.5;
      for (const [hz, wavers, missed, away] of [[60, 1, 0], [60 / 1.001, 1, 0.05], [50, 1, 0.02], [120, 0.5, 0], [60, 1000 / 60, 0], [60, 1, 0, 4000]]) {
        const tries = []; for (let i = 0; i < 10; i++) { let n = 0; requestAnimationFrame = f => { do n++; while (chance() < missed); const at = 1000 + (n + (n > 100 ? away || 0 : 0)) * 1000 / hz + chance() * wavers; void Promise.resolve().then(() => f(at)); }; tries.push(Math.round(Math.abs(await pictureRate() / hz - 1) * 1e6)); }
        worst.push(Math.max(...tries));
      }
      requestAnimationFrame = real; return worst;
    });
    t.expect('the rate is right to 50 millionths though every time is wrong by up to a millisecond, and nonsense tells nothing', off.slice(0, 4).every(one => one < 50) && off[4] === 1e6, off);
    t.expect('… nor do five seconds with a look into another app in the middle', off[5] === 1e6, off);
    await at(50); await t.do(() => App.measure()); const told = /mit nur 50 Bildern/.test((await t.screen()).text);
    await t.do(() => sim.hide(true)); await at(60.01); await t.wait(200); await t.do(() => sim.hide(false)); await t.wait(200);
    t.expect('50 pictures: the advice, and after somebody followed it the app knows the new rate', told && await rate() === 60.01, [told, await rate()]);
    await at(0); await t.do(() => App.measure()); t.expect('a measurement while the app is hidden counts for nothing', await rate() === 60.01, await rate());
    await t.do(() => { let n = 0; pictureRate = async () => (n++ ? 60.02 : 0); }); await t.do(() => App.measure()); t.expect('… and if the TV changes its mode in the middle of one, the next one counts', await rate() === 60.02, await rate()); await at(60.01); await t.do(() => App.measure());
    await t.play(); await t.wait(1000); const handed = () => t.do(() => sim.workers.filter(one => one.file === 'video.js' && one.jobs).pop().jobs.pop().settings.rate), first = await handed();
    await at(59.94); const during = await t.until(() => App.rate === 59.94, 14000); await at(50); await t.do(() => App.measure()); const quiet = !/mit nur 50 Bildern/.test((await t.screen()).text);
    await t.do(() => { App.rate = 59.94; Play.now.leave(); }); await t.until(() => !Play.now, 5000); await at(60); await t.do(() => App.measure()); const last = await t.do(() => (Store.write('last', (g => (Object.assign(g.picture, { beats: 3600, beatTicks: 3600 * 1500 }), g))(Store.read('last'))), settings('last'), document.querySelector('.facts').innerText.replace(/\s+/g, ' ')));
    t.expect('the figures of a game show the rate during the game, and no advice stands over it', during && quiet && /PC 60,00-.*Fernseher 59,94-/.test(last), [during, quiet, last]);
    await at(0); await t.do(() => { App.rate = 0; home(); }); await t.play(); await t.wait(1000); const kept = await handed();
    t.expect('the picture module hears the rate, and right after the start of the app the one of the last time', first === 60.01 && kept === 60, [first, kept]);
  },
  // Two presses in a row must not lose anything
  async safeFirst(t) {
    await t.wait(700); const first = [], ask = async (how, name, about) => {
      await t.do(how, about); await t.wait(400); if (name) await press(t, name), await t.wait(400);
      first.push(await t.do(() => (document.querySelector('.box h2').innerText + ': ' + UI.top.focus.innerText).replace(/\s+/g, ' ').trim())); await t.back(); await t.wait(200);
    };
    await ask(() => { quitGame(Pcs.active, Pcs.active.apps[0]); }); await ask(() => { App.state.game = Pcs.active.apps[0].id; powerQuestion(Pcs.active, () => {}); });
    await ask(() => { pcMenu(Pcs.active); }, 'Vergessen'); await ask(() => { settings('more'); }, 'Alles auf Anfang');
    t.expect('every question about something that can\'t be undone starts with the answer that keeps it', first.length === 4 && new Set(first).size === 4 && first.every(words => /: Abbrechen$/.test(words)), first);
    // Another game still runs, and somebody presses OK twice
    await games(t, ['Anton', 'Berta']); first.length = 0; const wish = game => ask(async game => { App.state.game = 0; App.chosen = 0; home(); await new Promise(done => setTimeout(done, 100)); sim.info.game = game; home.begin(Pcs.active.apps[0]); }, null, game);
    await wish(21); await wish(777); const asked = await t.do(() => sim.asks.map(one => one[1]).filter(one => one === 'quit' || one === 'launch'));
    t.expect('… also when another game or program still runs at the PC', / läuft noch: Mit .* weiterspielen$/.test(first[0]) && /^Ein anderes Programm läuft noch: Zurück$/.test(first[1]) && !asked.length, [first, asked]);
  },
  // The PC says only after a moment which game still runs, for example after the app was killed in the middle of it: then that one is chosen
  async runsFirst(t) {
    await t.wait(900); await games(t, ['Anton', 'Berta', 'Cäsar', 'Dora']); const seen = [];
    const evening = async (marks, keys) => {
      await t.do(marks => { Settings.set('sort', 'name'); Pcs.active.marks = marks; App.state.game = App.chosen = 0; sim.info.game = 0; home(); }, marks); await t.wait(400); for (const k of keys) await t.key('Arrow' + k), await t.wait(60);
      await t.do(() => { sim.info.game = 22; return App.watching(); }); await still(t); const { at, game, go, fits } = await shows(t); seen.push([at, game, go, fits].join());
    };
    await evening({}, []); await evening({ Dora: 'first' }, []); await evening({}, ['Right']); await evening({}, ['Right', 'Left']); await evening({}, ['Down']);
    t.expect('nobody has chosen a game yet: the running one is chosen as soon as the PC tells it', seen[0] === 'Cäsar,Cäsar,Weiterspielen,true' && seen[1] === seen[0], seen);
    t.expect('… but whoever has already moved keeps the place', seen[2] === 'Berta,Berta,Starten,true' && seen[3] === 'Anton,Anton,Starten,true' && /^PC ausschalten,Anton/.test(seen[4]), seen);
  },
  // OK on a game while the PC switches off: the app says what keeps it on
  async goesOff(t) {
    await t.wait(900); await t.do(() => { Object.assign(Pcs.active, { offUntil: Date.now() + 62000, offKind: '/s' }); }); await t.key('Enter'); await t.until(() => /Der PC geht gleich aus/.test(document.body.innerText));
    const words = await t.do(() => [document.querySelector('.box').innerText.replace(/\s+/g, ' '), UI.top.focus.innerText.trim(), document.querySelector('.box').getBoundingClientRect().bottom]); await press(t, 'Trotzdem starten'); const plays = await t.until(() => document.body.classList.contains('streaming'), 5000);
    t.expect('the PC is about to go off: the question says how it stays on, and the game can start', /In etwa 6\d Sekunden/.test(words[0]) && /Schließe am PC das schwarze Fenster/.test(words[0]) && words[1] === 'Warten' && words[2] < 1040 && plays, [words, plays]);
  },
  // Somebody turns the figures on because a notice says that something is wrong
  async figuresLate(t) {
    await t.play(); await t.wait(1200); await t.do(() => { Play.now.notice('Verbindung unterbrochen …'); }); await t.wait(100); await t.do(() => Play.now.setNumbers(true)); await t.until(() => document.querySelector('.numbers').offsetHeight > 100);
    const [figures, notice] = await t.do(() => ['.numbers', '.notice'].map(name => document.querySelector(name).getBoundingClientRect()).map(box => [box.top, box.bottom].map(Math.round)));
    t.expect('figures that are turned on while a notice is there: both can be read', figures[1] > 100 && notice[0] >= figures[1], [figures, notice]);
  },
  // Switched off in the evening, and the app comes to the front again the next day
  async nextEvening(t) {
    await t.play(); await t.wait(800); await t.do(() => { Play.now.power = 'shutdown'; Play.now.switchOff(0).catch(() => {}); });
    await t.until(() => Pcs.active.offUntil, 6000); await t.do(() => sim.hide(true)); await t.until(() => !Play.now, 6000); await t.wait(500);
    await t.do(() => { Pcs.active.offUntil = Date.now() - 1000; window.said = []; new MutationObserver(() => said.push(sim.toast())).observe(document.body, { childList: true, subtree: true }); sim.hide(false); }); await t.wait(1500);
    const said = await t.do(() => said.filter(Boolean)); t.expect('switched off, and back the next evening: nobody says that the PC goes off in a moment', !said.some(text => /hat den Befehl\. In/.test(text)), said);
    await t.do(() => { Object.assign(Pcs.active, { offUntil: 0 }); sim.info.game = 0; return App.watching(); }); await t.key('Enter'); await t.until(() => document.body.classList.contains('streaming')); await t.wait(800); await t.do(() => { Play.now.power = 'shutdown'; Play.now.switchOff(0).catch(() => {}); });
    const told = await t.until(() => /hat den Befehl\. In/.test(sim.toast()), 9000); await t.do(() => sim.hide(true)); await t.wait(200); await t.do(() => sim.hide(false)); await t.wait(200); const after = await t.toast();
    t.expect('… also if the words already stood there when the TV went off', told && !after, [told, after]);
  },
  // „Ausschalten“, and in the same moment the TV goes off: the PC never gets the order. Whoever is back soon sees it go on, and the next evening
  // the app tells that the PC stayed on
  async offAtOnce(t) {
    await t.wait(900); await t.do(() => { const real = Date.now; window.skew = 0; Date.now = () => real() + skew; }); const seen = [];
    const evening = async (power, minutes, up = true) => {
      await t.do(([power, up]) => { hushToast(); sim.info.game = 0; sim.info.up = up; void home.begin(Pcs.active.apps[0], power); if (up) sim.hide(true); }, [power, up]); await t.wait(700);
      await t.do(minutes => { sim.hide(true); skew += minutes * 60000; sim.hide(false); }, minutes); await t.wait(600); if (!up) await t.until(() => !Play.now, 6000); const goesOn = await t.do(() => !!Play.now);
      if (goesOn) await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(400); seen.push([goesOn ? 'goes on' : 'over', await t.toast()].join(': '));
    };
    await evening('shutdown', 15); await evening('restart', 15); await evening('shutdown', 5); await evening('shutdown', 15, false);
    t.expect('the PC is to go off, and the app is left before the PC knows: after a quarter of an hour the words say that it stayed on, after five minutes it goes on', seen[0] === 'over: Der PC wurde nicht ausgeschaltet, weil du die App verlassen hast.' && seen[1] === 'over: Der PC wurde nicht neu gestartet, weil du die App verlassen hast.' && /^goes on: Abgebrochen/.test(seen[2]), seen);
    t.expect('… the same if the PC didn\u2019t answer yet', seen[3] === 'over: Der PC wurde nicht ausgeschaltet, weil du die App verlassen hast.', seen);
    // From the menu of a game, and the connection breaks before the PC has the command: once the TV goes off, once „Zurück“ is pressed
    seen.length = 0; const inGame = async ends => {
      await t.do(() => { hushToast(); sim.info.up = true; sim.info.game = 0; sim.asks.length = 0; void home.begin(Pcs.active.apps[0]); }); await t.until(() => document.body.classList.contains('streaming')); await t.wait(1200);
      await t.do(() => { Play.now.power = 'shutdown'; Play.now.switchOff(0).catch(() => {}); }); await t.wait(100); await t.do(() => { sim.info.up = false; Play.now.stream.end({ reason: 'silent' }); }); await t.until(() => /Ich verbinde neu/.test(document.body.innerText)); await t.wait(300);
      await ends(); await t.until(() => !Play.now, 9000); await t.wait(400); seen.push([await t.toast(), await t.do(() => sim.asks.filter(one => one[1] === 'quit').length + ' ended')].join(' '));
    };
    await inGame(() => t.do(() => { sim.hide(true); skew += 900000; sim.hide(false); })); await inGame(() => t.back());
    t.expect('… and in a game whose connection breaks while the command goes out: both ways the words say that the PC stays on, and the game goes on there', /Der PC wurde nicht ausgeschaltet, weil du die App verlassen hast\..* 0 ended$/.test(seen[0]) && /Abgebrochen\. Der PC bleibt an\..* 0 ended$/.test(seen[1]), seen);
  },
  // The TV puts the app to sleep while the command is typed. It is back when the stream has long gone, and nothing more may count as sent
  async sleptTyping(t) {
    await t.play(); await t.wait(800); await t.do(() => { const real = Date.now; window.skew = 0; Date.now = () => real() + skew; Play.now.power = 'shutdown'; Play.now.switchOff(0).catch(() => {}); });
    await t.until(() => Log.lines.some(l => /Win \+ R/.test(l[1])), 3000); await t.do(() => { sim.hide(true); const begun = performance.now(); while (performance.now() - begun < 2300); skew += 700000; sim.hide(false); }); await t.until(() => !Play.now, 5000); await t.wait(500);
    const seen = await t.do(() => [sim.toast(), !!Pcs.active.offUntil, Log.lines.filter(l => /Ausschalten: Befehl/.test(l[1])).length]);
    t.expect('asleep between the first key and the command: nobody says that the PC goes off', /nicht ausgeschaltet/.test(seen[0]) && !seen[1] && seen[2] === 0, seen);
  },
  // OK on a game while another one still runs, and he goes on with that. Whatever happens then is about the one that was played
  async otherAgain(t) {
    await games(t, ['Anton', 'Berta'], 'Berta'); await t.do(() => { UI.select([...document.querySelectorAll('.tile')].find(one => /Anton/.test(one.innerText))); }); await t.wait(300); await t.key('Enter'); await t.until(() => /läuft noch/.test(document.body.innerText)); await t.wait(400); await t.key('Enter');
    const plays = await t.until(() => document.body.classList.contains('streaming')); await t.wait(1200); await t.do(() => { sim.noVideo = true; sim.host = task => (task === 'launch' ? [30, 0, 'pc-500', 'no'] : null); sim.say({ kind: 'end', reason: 'gone', code: 0 }); });
    const trouble = await t.until(() => /Nochmal versuchen/.test(document.body.innerText), 60000); await t.do(() => { sim.noVideo = false; sim.host = null; }); await t.wait(400); await press(t, 'Nochmal versuchen');
    const back = await t.until(() => document.body.classList.contains('streaming') || /läuft noch/.test(document.body.innerText), 9000), seen = await t.do(() => [Play.now && Play.now.app.name, (document.querySelector('.box h2') || { innerText: '' }).innerText]);
    t.expect('"Nochmal versuchen" goes back into the game that was played, and nobody offers to end it', plays && trouble && back && seen.join() === 'Berta,', [plays, trouble, back, seen]);
  },
  // The PC takes a while for its first answer after a game. What the app knows itself doesn't wait for that
  async leftKnown(t) {
    await t.wait(900); await games(t, ['Anton', 'Berta', 'Cäsar'], 'Berta'); const slow = on => t.do(on => { sim.host = on ? task => (task === 'info' ? [4000, Object.assign({}, sim.info, { id: 'x', name: 'PC', mac: '00:11:22:33:44:55', https: 47984, paired: true, codecs: {} })] : null) : null; }, on);
    const look = async () => { const { at, game, go, line, fits } = await shows(t); return [at, game, go, line, fits, await t.do(() => [...document.querySelectorAll('.tile .name')].filter(one => one.querySelector('.runs')).map(one => one.innerText.trim()) + ' ' + document.querySelector('.tile .name').innerText.trim())].join(); };
    await t.do(() => { void home.begin(Pcs.active.apps[2]); }); await t.until(() => /Berta läuft noch/.test(document.body.innerText)); await press(t, 'Beenden und Cäsar starten'); await t.until(() => document.body.classList.contains('streaming')); await t.wait(500);
    await slow(true); await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now && document.querySelector('.tile')); await still(t); const left = await look();
    t.expect('a game is left, and it goes on at the PC: the start screen knows it before the PC has answered', left === 'Cäsar,Cäsar,Weiterspielen,Ist am PC noch offen, aber minimiert.,true,Cäsar Cäsar', left);
    await press(t, 'PC ausschalten'); await t.wait(300); const ask = await t.do(() => [document.querySelector('.box').innerText.replace(/\s+/g, ' '), UI.top.focus.innerText.trim()]); await t.back(); await t.wait(300);
    t.expect('… and so does the question about switching off', /Cäsar wird dabei beendet/.test(ask[0]) && ask[1] === 'Abbrechen', ask);
    await slow(false); await t.wait(4300); await t.do(() => { void home.begin(Pcs.active.apps[2]); }); await t.until(() => document.body.classList.contains('streaming')); await t.wait(1500); await slow(true); await t.do(() => { sim.info.game = 0; sim.say({ kind: 'end', reason: 'pc', code: 2147680291 }); }); await t.until(() => !Play.now && document.querySelector('.tile')); await still(t); const ended = await look();
    t.expect('… and one that has ended at the PC doesn\'t run any more', /^PC ausschalten,Cäsar,Starten,Zuletzt heute.*,true, Cäsar$/.test(ended), ended);
  },
  // The entry „Desktop“ has no program of its own: a warning about lost progress would be wrong, and in the way after each look at the desktop
  async desktopGoes(t) {
    await t.wait(900); await games(t, ['Anton', 'Desktop'], 'Desktop'); await t.do(() => { UI.select([...document.querySelectorAll('.tile')].find(one => /Anton/.test(one.innerText))); }); await t.wait(200); await t.key('Enter');
    const plays = await t.until(() => document.body.classList.contains('streaming') || /läuft noch/.test(document.body.innerText)), done = await t.do(() => [document.body.classList.contains('streaming'), Play.now && Play.now.app.name, sim.asks.map(one => one[1]).filter(one => one === 'quit' || one === 'launch').join()]);
    t.expect('the desktop still runs: another game starts without a question', plays && done.join() === 'true,Anton,quit,launch', done);
  },
  async leftBusy(t) {
    await t.do(() => { sim.launchMs = 11000; window.heard = []; setInterval(() => { const text = document.body.innerText; if (/schläft|weckt/.test(text)) heard.push(Math.round(performance.now())); }, 50); });
    await t.play(); await t.wait(1500); await t.back(); await t.wait(8000); const early = await t.do(() => heard.length);
    t.expect('a slow start is left: nobody says that the PC sleeps', !early, [early, (await t.screen()).text]);
    t.expect('… and once the game runs the start screen knows it', await t.until(() => /Läuft gerade am PC/.test(document.body.innerText), 6000), (await t.screen()).text);
  },
  // A field that gets the focus opens the keyboard of the TV. Should it stay shut, the TV's own answer to OK opens it: so the first OK on a field
  // in which nothing has been typed belongs to the TV. And one that is still held must not close it again
  async keyboardShut(t) {
    await t.until(() => App.host); await t.do(() => { window.left = []; window.addEventListener('keydown', e => e.keyCode === 13 && left.push([e.target.tagName, e.repeat, e.defaultPrevented].join())); App.ownAddress = () => '192.168.1.5'; window.fetch = () => Promise.reject(new TypeError('Failed to fetch')); sim.host = task => (task === 'info' ? [200, 0, 'silent'] : null); });
    const now = () => t.do(() => { const field = document.querySelector('.field'); return [document.activeElement === field, field && field.value, /vier Zahlen mit Punkten/.test(document.body.innerText), left.splice(0).join(' ')].join(' | '); });
    const fresh = async () => { await t.do(() => { Pcs.all = []; welcome(); }); await t.wait(500); const idle = await t.do(() => document.activeElement.tagName !== 'INPUT'); await t.page.keyboard.down('Enter'); await t.wait(150); return idle; };
    const idle = await fresh(); await t.page.keyboard.up('Enter'); const open = [idle, await t.do(() => navigator.userActivation.hasBeenActive), await now()];
    t.expect('OK on "Adresse oder Name eingeben": now the field gets the focus, and after a key that opens the keyboard of the TV', open.join() === 'true,true,true | 192.168.1. | false | BUTTON,false,true', open);
    await t.wait(400); await t.key('Enter'); const first = await now();
    t.expect('… and if it stayed shut, the next OK is left to the TV', first === 'true | 192.168.1. | false | INPUT,false,false', first);
    await t.key('Enter'); const second = await now();
    t.expect('… but only one: whoever presses Enter on a real keyboard gets an answer', /^false \| 192\.168\.1\. \| true/.test(second), second);
    await fresh(); await t.page.keyboard.up('Enter'); await now(); await t.page.keyboard.type('20'); await t.key('Enter'); const typed = await now();
    t.expect('… and with something typed Enter means "Fertig", as before', /^false \| 192\.168\.1\.20 \| false \| INPUT,false,true/.test(typed), typed);
    await fresh(); await now(); for (let i = 0; i < 4; i++) await t.page.keyboard.down('Enter'), await t.wait(100); const held = await now(); await t.page.keyboard.up('Enter');
    t.expect('OK held a little longer: the field stays open', /^true \| 192\.168\.1\. \| false/.test(held), held);
    await t.page.reload(); await t.wait(900); await t.play(); await t.wait(800); await t.do(() => { Play.now.openMenu(); }); await t.wait(500); await t.do(() => { UI.select([...document.querySelectorAll('.menu .choice')].find(one => /Text eingeben/.test(one.innerText))); });
    await t.page.keyboard.down('Enter'); await t.wait(150); for (let i = 0; i < 3; i++) await t.page.keyboard.down('Enter'), await t.wait(100); await t.page.keyboard.up('Enter');
    const menu = await t.do(() => { const field = document.querySelector('.menu .field'), on = document.querySelector('.choice.on'); return [!!field && document.activeElement === field, on && on.innerText.trim()].join(); });
    t.expect('… and so does the one of the menu in a stream', menu === 'true,', menu);
  },
  async addressTwice(t) {
    await typed(t); await t.do(() => { void document.querySelector('.field').done(); }); await t.wait(400); await press(t, 'Verbinden'); await t.wait(3500);
    const shown = await t.do(() => (document.querySelector('.pin') || {}).innerText), pairs = await t.do(() => window.pairs);
    t.expect('typed address, "Fertig" and then "Verbinden": one pairing, and its PIN is on the screen', pairs.length === 1 && pairs[0] === shown, [pairs, shown]);
  },
  async addressKeys(t) {
    await typed(t); const way = [];
    for (const k of 'Down Right Left Up Down'.split(' ')) await t.key('Arrow' + k), await t.wait(60), way.push(await t.do(() => (document.querySelector('.choice.on').innerText || 'field').trim()));
    t.expect('from the address the key down goes to "Verbinden", and the way back is beside it', way.join() === 'Verbinden,Zurück,Verbinden,field,Verbinden', way);
  },
  async addressBack(t) {
    await typed(t); await press(t, 'Verbinden'); await t.wait(400); await press(t, 'Zurück'); await t.wait(3000);
    t.expect('typed address, and "Zurück" while it asks: no pairing appears', !(await t.do(() => window.pairs)).length && !await t.do(() => !!document.querySelector('.pin')), [await t.do(() => window.pairs), (await t.screen()).text]);
  },
  async addressWrong(t) {
    await typed(t, 'silent'); await t.do(() => { window.asked = 0; }); await press(t, 'Verbinden'); await t.until(() => /antwortet kein Sunshine/.test(document.body.innerText), 5000);
    t.expect('typed address that nobody answers at: the page asks once, the rest is up to the PC worker', await t.do(() => asked) === 1, await t.do(() => asked));
    await t.do(() => { sim.host = task => (task === 'info' ? [50, { id: 'new', name: 'Rechner', https: 47984 }] : task === 'pair' ? [60000, 0, 'silent'] : null); });
    await press(t, 'Verbinden'); t.expect('typed address, nobody there, and once more: now it pairs', await t.until(() => window.pairs.length === 1 && !!document.querySelector('.pin'), 3000), [await t.do(() => window.pairs), (await t.screen()).text]);
  },
  // The TV kills the app before the PC has answered the start
  async crashEarly(t) {
    await t.play(); await t.until(() => /Erstes Bild/.test(Log.lines.map(l => l[1]).join()), 6000); await t.wait(1200); await t.do(() => { void Play.now.leave(); }); await t.wait(1200);
    await t.page.reload(); await t.wait(900); await t.do(() => { Log.say('MARK second run'); sim.launchMs = 60000; }); await t.page.keyboard.press('Enter'); await t.until(() => sim.log.some(l => /ask launch/.test(l)), 5000); await t.wait(300);
    await t.page.reload(); await t.wait(900);
    t.expect('killed before the answer to the start: the log is the one of that run', await t.do(() => !!Log.before && Log.before.lines.some(l => /MARK second run/.test(l[1])) && Log.lines.some(l => /beim Starten eines Spiels beendet/.test(l[1]))), await t.do(() => (Log.before || { lines: [] }).lines.slice(-3)));
  },
  async hintErrand(t) {
    await t.wait(900); await t.do(() => { sim.info.game = 0; void home.begin(Pcs.active.apps[1], 'shutdown'); });
    await t.until(() => /bekommt der PC den Befehl/.test(sim.notice())); await t.wait(1300); await t.do(() => { sim.launchMs = 3000; sim.say({ kind: 'end', reason: 'gone', code: 0 }); }); await t.wait(1200);
    const { text } = await t.screen(); await t.back(); await t.wait(1000);
    t.expect('a break while the PC is to go off: no word of a game that goes on', /bricht ab/.test(text) && !/läuft das Spiel weiter/.test(text), [text, await t.do(() => sim.info.game)]);
  },
  async errandAsleep(t) {
    await t.wait(1200); await t.do(() => { sim.info.up = false; sim.asks.length = 0; void home.begin(Pcs.active.apps[1], 'shutdown'); });
    const waits = await t.until(() => /antwortet noch nicht/.test(document.body.innerText), 8000); await t.wait(500); await t.back();
    const told = await t.until(() => /Abgebrochen/.test((document.querySelector('.toast') || {}).innerText), 2000);
    t.expect('switching off called off while the PC sleeps: nobody has woken it, and nobody says that it stays on', waits && told && !/bleibt an/.test(await t.toast()) && !await t.do(() => sim.asks.some(one => one[1] === 'wake')), [waits, await t.toast(), await t.do(() => sim.asks.map(one => one[1]).join(' '))]);
  },
  // The order comes from the menu over the game, and the connection breaks before the PC has it. After a minute of silence somebody tries once more:
  // that still is the order, no wish to play and none to wake the PC
  async orderTorn(t) {
    await t.play(); await t.until(() => document.body.classList.contains('streaming')); await t.wait(800); await t.do(() => { Play.now.openMenu('power'); }); await t.wait(200);
    await t.do(() => { [...UI.top.root.querySelectorAll('.choice')].find(one => /^Ausschalten/.test(one.innerText)).press(); sim.host = task => (task === 'info' ? [300, 0, 'silent'] : null); Play.now.stream.end('gone', 'silent'); });
    await t.do(() => { const date = window.date = Date.now, from = date(); Date.now = () => from + 12 * (date() - from); }); const asks = await t.until(() => document.querySelector('.box'), 12000), words = await t.do(() => (document.querySelector('.box') || document.body).innerText.replace(/\s+/g, ' ').trim());
    await t.do(() => { Date.now = date; sim.asks.length = 0; }); await t.wait(400); await t.key('Enter'); await t.until(() => sim.asks.length > 1, 5000); const told = await t.do(() => sim.asks.map(one => one[1]).join(' ')); await t.do(() => { sim.host = null; });
    const typed = await t.until(() => Log.lines.some(l => /^Ausschalten: Befehl und Enter/.test(l[1])), 9000); await t.do(() => { if (Play.now) Play.now.leave(); }); await t.until(() => !Play.now, 5000);
    t.expect('an order from the menu that got lost: trying once more is that order again, and wakes nobody', asks && /^Der PC antwortet nicht mehr/.test(words) && !/wake/.test(told) && typed, [words, told, typed]);
  },
  // Somebody has left a start, and the PC still works on it: then its silence doesn't mean that it is off
  async offWhileBusy(t) {
    const answer = name => t.do(name => { [...UI.top.root.querySelectorAll('.choice')].find(one => one.innerText.trim() === name).press(); }, name); await t.until(() => App.state.here, 9000);
    await t.do(() => { sim.launchMs = 22000; void home.begin(Pcs.active.apps[0]); }); await t.wait(1500); await t.back(); await t.until(() => !Play.now, 5000); await t.do(() => { sim.asks.length = 0; });
    await answer('PC ausschalten'); await t.wait(400); await answer('Ausschalten'); const sent = await t.until(() => sim.asks.some(one => one[1] === 'launch') || !!document.querySelector('.box'), 40000);
    t.expect('„PC ausschalten“ while the PC still works on a start that somebody left: the order waits for it and wakes nobody', sent && await t.do(() => sim.asks.some(one => one[1] === 'launch') && !sim.asks.some(one => one[1] === 'wake')), [await t.do(() => sim.asks.map(one => one[1]).join(' ')), (await t.screen()).text.slice(0, 200)]);
  },
  // Only a PC that took its time was asleep, and every waking counts from its own first signal
  async wokeSoon(t) {
    await t.wait(900); await t.do(() => { delete Pcs.active.wakes; sim.info.up = false; sim.info.game = 0; App.signalAt = NaN; Object.assign(App.state, { asked: true, here: false, game: 0 }); void home.begin(Pcs.active.apps[0]); }); await t.until(() => /wird geweckt/.test(document.body.innerText), 9000);
    await t.do(() => { sim.info.up = true; }); const plays = await t.until(() => document.body.classList.contains('streaming'), 15000); await t.wait(300); const wakes = await t.do(() => Pcs.active.wakes || 0); await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now);
    t.expect('a PC that answers within some seconds was awake: that is not how long it needs to wake up', plays && wakes === 0, [plays, wakes]);
    await t.wait(700); const anew = await t.do(async () => {
      const pc = Pcs.active, soon = () => new Promise(done => setTimeout(done, 30)), info = { name: 'PC', https: pc.https, mac: pc.mac, game: 0, paired: true };
      App.signalAt = NaN; void App.wake(pc); const first = App.calledAt; await soon(); void App.wake(pc); const same = App.calledAt === first; App.learn(pc, info); await soon(); void App.wake(pc); return [same, App.calledAt > first];
    });
    t.expect('… and once it has answered, the next waking counts anew', anew.join() === 'true,true', anew);
  },
  // A PC that was set up anew tells its network card with every answer. Only the first one brings the favourites along, and only from the same Sunshine
  async anewLater(t) {
    await t.wait(900); const got = await t.do(() => {
      const old = Pcs.active, told = { name: 'PC', mac: old.mac, https: 47984, game: 0, paired: true }, game = old.apps[0], marks = pc => Object.keys(pc.marks || {}).length;
      old.http = 47989; Pcs.mark(old, game, 'first'); const [anew, other] = [47989, 48989].map((http, i) => Pcs.found({ id: 'neu' + i, name: 'PC', ip: '1.2.3.9', http, https: http - 5 }));
      App.learn(anew, told); const first = marks(anew); Pcs.mark(anew, game, ''); App.learn(anew, told); App.learn(other, told);
      return [marks(old), first, marks(anew), marks(other)];
    });
    t.expect('a PC that was set up anew: a favourite that is taken back stays away, and another Sunshine on the same PC gets none', got.join() === '1,1,0,0', got);
  },
  // The PC goes off in a moment, and somebody gives the order once more. Whoever then wants it to stay on after all gets no second order
  async stayOn(t) {
    await t.wait(1200); await t.do(() => { Object.assign(Pcs.active, { offUntil: Date.now() + 100000, offKind: '/s' }); void home.begin(Pcs.active.apps[1], 'shutdown'); });
    const words = () => t.do(() => (document.querySelector('.box') || { innerText: '' }).innerText.replace(/\s+/g, ' ').trim()); await t.until(() => document.querySelector('.box'), 4000); const says = await words(); await t.wait(400);
    await t.do(() => { [...document.querySelectorAll('.box .choice')].find(one => /Trotzdem starten/.test(one.innerText)).press(); }); const plays = await t.until(() => document.body.classList.contains('streaming'), 9000); await t.wait(500); const now = await t.do(() => Play.now && [Play.now.power || 'plays', (document.querySelector('.notice') || {}).innerText || '']);
    t.expect('„Trotzdem starten“ after a second order: the PC stays on', /^Der PC geht gleich aus /.test(says) && plays && now && now.join() === 'plays,', [says, plays, now]);
  },
  // Sunshine isn't there when the order comes: that is what the words say, and soon, whether the app knows the network card of the PC or not
  async orderRefused(t) {
    await t.wait(1200); const seen = [];
    for (const card of [true, false]) {
      await t.do(card => { if (!card) delete Pcs.active.mac; sim.host = task => (task === 'info' ? [20, 0, 'refused', 'refused 111'] : null); window.since = performance.now(); void home.begin(Pcs.active.apps[1], 'shutdown'); }, card);
      await t.until(() => document.querySelector('.box'), 12000); seen.push(await t.do(() => [(document.querySelector('.box .title, .box h1, .box h2, .box') || document.body).innerText.split('\n')[0], Math.round((performance.now() - since) / 1000)])); await t.do(() => { sim.host = null; }); await t.back(); await t.wait(400);
    }
    t.expect('an order while Sunshine isn’t there: the words say so within some seconds', seen.length === 2 && seen.every(([title, s]) => /^Sunshine läuft am PC nicht/.test(title) && s < 8), seen);
  },
  // A game that isn't in the list of the app
  async errandUnknown(t) {
    await t.do(() => { sim.host = (task, { resume }) => (task === 'launch' && !resume && sim.info.game ? [30, 0, 'pc-400', 'An app is already running on this host'] : null); }); await t.wait(1200);
    await t.do(() => { sim.info.game = 99; void home.begin(Pcs.active.apps[1], 'shutdown'); }); await t.wait(1200); await t.back(); await t.wait(1500);
    t.expect('switching off called off: a game that the app doesn\'t know goes on', await t.do(() => sim.info.game) === 99, [await t.do(() => sim.info.game), await t.toast()]);
  },
  // ---- the first evening at the TV: is a photo enough? ----
  // The TV kills the app and forgets what was written last. Only the copies in the database are new
  async crash(t) {
    const crash = async (how, until, want, starts = 'beim Starten eines Spiels') => {
      await t.wait(700); const old = await t.do(() => Object.assign({}, localStorage));
      await t.do(how); await t.page.keyboard.press('Enter'); const came = await t.until(until, 6000); await t.wait(150);
      await t.do(old => { localStorage.clear(); for (const name in old) localStorage.setItem(name, old[name]); }, old);
      await t.page.reload(); await t.wait(500);
      const seen = await t.do(() => ({ last: Log.before.lines.map(l => l[1]).slice(-1)[0], now: Log.lines.map(l => l[1]) }));
      t.expect(`killed ${want}: the next start shows that run`, came && seen.last.startsWith(want) && seen.now.includes(`Beim letzten Mal wurde die App ${starts} beendet`), [came, seen]);
    };
    await crash(() => { sim.tv.never = sim.control.hang = true; }, () => /Start nach/.test(Log.lines.map(l => l[1]).join()), 'Start nach');
    await crash(() => { sim.control.hang = true; }, () => /Player: picture open/.test(Log.lines.map(l => l[1]).join()), 'Player: ');
    await crash(() => { sim.tv.refuse = true; }, () => /Erstes vollständiges Bild/.test(Log.lines.map(l => l[1]).join()), 'Erstes vollständiges Bild');
    await crash(() => {}, () => /Erstes Bild/.test(Log.lines.map(l => l[1]).join()), 'Erstes Bild', 'mitten im Spiel');
    await t.do(() => logScreen()); await t.wait(100);
    t.expect('… with its times', await t.do(() => { const rows = [...document.querySelectorAll('.log b')].map(b => b.innerText); return /^v \d+,\d$/.test(rows[0]) && /^\d+,\d$/.test(rows[rows.length - 1]); }));
    t.expect('nothing is written over it before it is read', await t.do(() => { const kept = localStorage.getItem('log'), before = Log.before; Log.before = undefined; Log.keep(); Log.before = before; return localStorage.getItem('log') === kept; }));
  },
  async withoutPc(t) {
    const words = () => t.do(() => document.body.innerText.replace(/\s+/g, ' ')), press = name => t.do(name => { [...document.querySelectorAll('.choice')].find(one => one.innerText.trim() === name).press(); }, name);
    await t.wait(600); await t.do(() => { Pcs.all = []; App.ownAddress = () => '192.168.1.5'; window.fetch = () => Promise.reject(new TypeError('Failed to fetch')); welcome(); }); await t.wait(300);
    t.expect('the search tells how long it took', await t.do(() => Log.lines.some(line => /^Suche im Heimnetz: 0 PC nach 0,\d s$/.test(line[1]))), await t.do(() => Log.lines.slice(-2)));
    await press('Diagnose'); await t.wait(200); const there = await words();
    await press('Protokoll zeigen'); await t.wait(200); const log = await t.do(() => !!document.querySelector('.log')); await t.back(); await t.wait(200); const again = await words(); await t.back(); await t.wait(200);
    t.expect('without a PC a button leads to the check and to the log, and "back" to the start', /Fernseher prüfen/.test(there) && log && /Fernseher prüfen/.test(again) && /Willkommen/.test(await words()), [there, log, again, await words()]);
    const typed = async () => { await press('Adresse oder Name eingeben'); await t.wait(100); await t.do(() => { document.querySelector('.field').value = '192.168.1.20'; }); await press('Verbinden'); await t.wait(500); };
    await t.do(() => { sim.host = task => (task === 'info' ? [20, 0, 'refused', 'refused 111'] : null); }); await typed();
    t.expect('a typed address without an answer: the log has the reason', /antwortet kein Sunshine/.test(await words()) && await t.do(() => Log.lines.some(l => l[1] === 'PC, info: refused 111')), await t.do(() => Log.lines.slice(-3)));
    await press('Zurück'); await t.wait(200);
    await t.do(() => { sim.host = task => (task === 'info' ? [20, { id: 'new', name: 'Rechner', https: 47984 }] : task === 'pair' ? [60000, 0] : null); }); await typed();
    t.expect('the page may not read the answer: the PC worker asks, and the pairing goes on', /Mit Rechner koppeln/.test(await words()), await words());
    await press('Abbrechen'); await t.wait(200);
    t.expect('a pairing that is called off leaves a line', await t.do(() => Log.lines.some(l => /^Koppeln nach \d s abgebrochen$/.test(l[1]))), await t.do(() => Log.lines.slice(-3)));
    await t.do(() => { sim.host = task => (task === 'pair' ? [20, 0, 'pairing', 'pairing clientchallenge'] : null); App.host.drop('left'); void pairing({ id: 'new', name: 'Rechner', ip: '192.168.1.20' }); }); await t.wait(300);
    t.expect('a pairing that fails names the step', /geantwortet \(pairing clientchallenge\)/.test(await words()), await words());
  },
  // Sunshine was set up anew at the same PC: its favourites and what was played come along. It is known by its network card and port, not by its name:
  // two PCs may bear the same, and whoever only looks at the second one keeps the first as it was
  async setUpAnew(t) {
    await t.wait(900); const list = () => t.do(() => Pcs.all.map(pc => [pc.id, pc.ip, pc.certificate, pc.wakes || '-', Object.keys(pc.marks || {}), Object.keys(pc.played || {})].join(' ').trim()).join(' | '));
    await t.do(() => {
      const pc = Pcs.active; pc.http = 47989; pc.wakes = 40; Pcs.mark(pc, pc.apps[0], 'first'); Pcs.played(pc, pc.apps[0], 60); window.card = pc.mac; window.pairs = true;
      sim.host = (task, { pc }) => (task === 'pair' ? pairs ? [20, { certificate: 'c-' + pc.id }] : [60000, 0, 'silent'] : task === 'info' ? [10, { id: pc.id, name: 'PC', mac: card, https: 47984, game: 0, paired: true, codecs: { hevc: true } }] : task === 'apps' ? [10, [{ id: 7, name: 'Spiel', hdr: true }]] : null);
      window.pairWith = (id, ip) => { void pairing(Pcs.found({ id, name: 'PC', ip, http: 47989, https: 47984 })); };
    });
    await t.do(() => { pairs = false; pairWith('zwei', '1.2.3.8'); }); await t.wait(300); const during = await list(); await t.back(); await t.wait(300); const left = await list();
    t.expect('a second PC with the same name: whoever looks at it and goes back keeps the first one as it was', during === 'x 1.2.3.4 c 40 Spiel Spiel' && left === during, [during, left]);
    await t.do(() => { pairs = true; card = '00:11:22:33:44:99'; pairWith('zwei', '1.2.3.8'); }); await t.until(() => Pcs.active.id === 'zwei' && Pcs.active.mac, 4000); const second = await list();
    t.expect('… and paired it has no favourites of the other one', second === 'zwei 1.2.3.8 c-zwei - | x 1.2.3.4 c 40 Spiel Spiel', second);
    await t.do(() => { card = Pcs.all[1].mac; pairWith('neu', '1.2.3.9'); }); await t.until(() => Pcs.active.id === 'neu' && Pcs.active.mac && Pcs.active.apps, 4000); await t.do(() => { Pcs.played(Pcs.active, Pcs.active.apps[0], 60); }); const after = await list(), times = await t.do(() => Pcs.all.map(pc => (pc.played || { Spiel: { seconds: 0 } }).Spiel.seconds).join());
    t.expect('the same PC, set up anew: it has its favourites, its times and how long it needs to wake up', after === 'neu 1.2.3.9 c-neu 40 Spiel Spiel | zwei 1.2.3.8 c-zwei - | x 1.2.3.4 c 40 Spiel Spiel' && times === '120,0,60', [after, times]);
    const old = await t.do(() => { const pc = Pcs.all.find(one => one.id === 'x'); Pcs.all[0].marks.Neues = 'first'; App.learn(pc, { id: 'x', name: 'PC', mac: pc.mac, https: 47984, game: 0, paired: true }); return [pc.played.Spiel.seconds, ...Object.keys(pc.marks)].join(); }); t.expect('… and if the old Windows answers once more, it keeps its own', old === '60,Spiel', old);
    await t.do(() => { void pairing(Pcs.found({ id: 'drei', name: 'PC', ip: '1.2.3.9', http: 48989, https: 48984 })); }); await t.until(() => Pcs.active.id === 'drei' && Pcs.active.mac && Pcs.active.apps, 4000); const beside = await list();
    t.expect('… but a second Sunshine on the same PC, at another port, begins with nothing', /^drei 1\.2\.3\.9 c-drei - \| neu /.test(beside), beside);
  },
  async blackPicture(t) {
    await t.do(() => { sim.tv.black = true; }); await t.play(); await t.wait(3000); await t.do(() => { void Play.now.leave(); }); await t.wait(1200);
    const line = await t.do(() => (Log.lines.map(l => l[1]).find(l => /^Bilanz/.test(l)) || '')), n = (/Pakete für das Bild (\d+), für den Ton (\d+); Bilder übergeben (\d+), .* zeigte (\d+) /.exec(line) || []).slice(1).map(Number);
    t.expect('a black picture shows in the balance', n[0] > 5000 && n[1] > 100 && n[2] > 50 && n[3] === 0 && line.length < 300, line);
    await t.do(() => settings('last')); await t.wait(200); const table = await t.do(() => document.querySelector('.facts').innerText);
    t.expect('… and in the last game, next to the reserve of the sound', /angekommen, 0 gezeigt, 0 verloren/.test(table) && /Reserve 25 ms/.test(table) && await t.do(() => Log.lines.some(l => /Reserve 25 ms, flüssige Bewegung$/.test(l[1]))) && !/schnelle/.test(table), table);
    const words = await t.do(() => { const s = Store.read('last', null), one = (frames, shown, lost = 0, more) => verdict(Object.assign({}, s, { shown, hostMs: 4, seconds: frames / 60, picture: Object.assign({}, s.picture, { frames, lost }) }, more)).join(' '); return [one(36000, 0), one(300, 0), one(299, 0), one(36000, 36000), one(36000, 0, 400), one(36000, 40, 0, { dropped: 35960 }), one(72000, 40, 0, { dropped: 71960, fps: 120 }), one(72000, 36000, 0, { dropped: 36000, fps: 120 }), one(39600, 3630, 0, { dropped: 35970, early: 35970 }), one(3600, 0, 0, { shown: 40, dropped: 3600, early: 3600 })]; });
    t.expect('… and nobody hears that all went well if the TV has counted no picture', words[0] === 'Der Fernseher meldet keine gezeigten Bilder. Blieb er schwarz, wähle unter „Bild“ einen anderen Codec. ' && words[1] === words[0] && [2, 3].every(i => words[i] === 'Kein Bild ging verloren. good') && /^Unterwegs gingen viele/.test(words[4]), words);
    t.expect('… nor that it left many out, or shows only 60, if it calls all of them left out', words[5] === words[0] && words[6] === words[0] && /^Dein Fernseher zeigt hier wohl nur 60/.test(words[7]), words.slice(5));
    t.expect('… and if it left them out under the menu, in a game that stood there for long, the words stay the same as without that menu', words[8] === 'Kein Bild ging verloren. good' && words[9] === words[8], words.slice(8));
  },
  async blackPage(t) {
    await t.wait(500); await t.do(() => { window.dispatchEvent(new ErrorEvent('error', { message: 'x', error: new Error('while a screen is there') })); });
    t.expect('an error while a screen is there stays in the log', await t.do(() => !/while a screen/.test(document.body.innerText) && Log.lines.some(l => /while a screen/.test(l[1]))));
    t.page.removeAllListeners('pageerror');
    for (const [file, body] of [['app.js', 'const ('], ['ui.js', 'throw new Error("in the middle"); const UI = {};'], ['store.js', null]]) {
      if (!body) continue;
      await t.page.route('**/' + file, r => r.fulfill({ contentType: 'text/javascript', headers: { 'cross-origin-resource-policy': 'same-origin' }, body })); await t.page.reload(); await t.wait(300);
      const text = await t.do(() => document.body.innerText); await t.page.unroute('**/' + file);
      t.expect(`${file} doesn't start: the black page tells why`, /^Fehler: /.test(text.trim()), text);
    }
  },
  async check(t) {
    await t.wait(700); const run = async () => { await t.do(() => { settings('test'); [...document.querySelectorAll('.choice')].find(one => /Fernseher prüfen/.test(one.innerText)).press(); }); await t.until(() => /Fertig/.test(document.body.innerText), 20000); return t.do(() => document.querySelector('.facts').innerText.replace(/\t/g, ': ')); };
    await t.do(() => { pad(); sim.tv.most = 2; tizentvwasm.availableApis = [{ name: 'ElementaryMediaStreamSource', apiLevels: [0, 1, 2, 3], features: ['base-emss'] }]; }); const still = await run();
    t.expect('the check says when it is done, and names a controller that the TV lists but that never moved. That comes behind the five seconds for the picture rate', /Fertig: Jetzt fotografieren$/.test(still.trim()) && /\nBildwechsel: [^\n]*\nController: /.test(still) && /Controller: keiner, der sich bewegt hat \(der Fernseher nennt: Xbox Wireless Controller\)\. Drücke/.test(still), still);
    for (const ms of [1500, 0]) await t.do(() => { [...document.querySelectorAll('.choice')].find(one => /Fernseher prüfen/.test(one.innerText)).press(); }), await t.wait(ms);
    await t.until(() => /Fertig/.test(document.body.innerText), 20000); await t.wait(2500);
    const twice = (await t.do(() => document.querySelector('.facts').innerText.replace(/\t/g, ': '))).trim().split('\n').map(line => line.split(':')[0]);
    t.expect('a second press while it runs changes nothing: every line stands there once', twice.length === still.trim().split('\n').length && new Set(twice).size === twice.length && twice[twice.length - 1] === 'Fertig', twice);
    t.expect('… and what the player does with a film of its own: single pictures, and three and eight at once', /\nPlayer spielt: 60 einzeln: 60\/0\/0\/0, 8-\u2060mal 3 auf einmal: 24\/16\/0\/0, 8-\u2060mal 8: 64\/56\/0\/0 \(gezählt\/ausgelassen\/gemeldet\/Aufrufe\)\n/.test(still), still);
    t.expect('it names the way to the network and what the player takes', /Zugang zum Netz: direct: ok\n/.test(still) && /Nimmt bei 4K und 60: AV1 10 Bit, .*H\.264\n/.test(still) && /Nimmt als Ton: Stereo\n/.test(still), still);
    const why = await t.do(() => Log.lines.map(l => l[1]).filter(l => / refused: /.test(l)));
    t.expect('… and the log tells why it doesn\'t take the rest, each reason once', why.join('|') === [6, 8].map(n => `Player: sound with ${n} channels refused: NotSupportedError unsupported channel layout`).join('|'), why);
    // On a busy machine the page may stand still for a moment, and that ends the measurement: then the line says so
    const [took, beat] = await t.do(() => { const last = name => Log.lines.filter(l => l[1].startsWith(name + ': ')).pop(), [began] = last('Gibt den Ton weiter'), [ended, line] = last('Bildwechsel'); return [ended - began, line]; });
    t.expect('… the film and the measurement of the beat run side by side: five seconds, not ten', took < 6500 && (took > 4500 || /vorhin gemessen|nicht messen/.test(beat)), [took, beat]);
    // Whoever starts a game meanwhile needs the player
    await t.do(() => { [...document.querySelectorAll('.choice')].find(one => /Fernseher prüfen/.test(one.innerText)).press(); }); const films = () => t.do(() => sim.workers.filter(w => w.file === 'speakers.js' && !w.dead).length);
    for (let i = 0; i < 100 && !await films(); i++) await t.wait(50); const played = await films(), kept = await t.do(() => ((Store.read('log', {}).lines || []).map(l => l[1]).join('\n').split(/^Fernseher: /m).pop().match(/^Nimmt /gm) || []).length); await t.do(() => { home(); }); await t.wait(400);
    t.expect('… what it had found before the film is kept by then, should the TV end the app at the first picture', kept === 3, kept);
    t.expect('… and whoever leaves the page ends the film', played === 1 && !await films() && await t.do(() => !document.querySelector('video')), [played, await films(), await t.do(() => document.querySelectorAll('video').length)]);
    await t.wait(6000); const tried = () => t.do(() => Log.lines.filter(l => /^Controller: /.test(l[1])).length), before = await tried();
    await t.do(() => { sim.openMs = 4000; settings('test'); [...document.querySelectorAll('.choice')].find(one => /Fernseher prüfen/.test(one.innerText)).press(); }); const open = () => t.do(() => !!document.querySelector('video:not(.behind)'));
    for (let i = 0; i < 100 && !await open(); i++) await t.wait(50); await t.wait(500); const opens = await open(); await t.do(() => { home(); }); await t.wait(400);
    t.expect('… also if the TV hasn’t opened the player yet', opens && !await t.do(() => document.querySelector('video')), [opens, await open()]);
    await t.wait(6000); t.expect('… and no controller trembles later, in the game', await tried() === before, [before, await tried()]); await t.do(() => { delete sim.openMs; });
    await t.do(() => { pads[0] = null; sim.deaf = { 'host.js': 1 }; sim.tv.stuck = true; App.rate = 59.94; window.measures = pictureRate; pictureRate = async () => 0; }); const none = await run(); await t.do(() => { sim.tv.stuck = false; pictureRate = measures; }); t.expect('… and says so if there is none', /Controller: keiner\. Drücke/.test(none), none);
    t.expect('… nor does a hand-over that never ends hold it up', /\nPlayer spielt: Keine Antwort: Übergabe\nBildwechsel: /.test(none), none);
    t.expect('… and if the page stood still beside the film, the rate of before counts', /\nBildwechsel: 59,940-\u2060mal pro Sekunde, vorhin gemessen\n/.test(none), none);
    t.expect('if one way to the network hangs, it tries the other one like the app itself', /Zugang zum Netz: direct: ok\n/.test(none) && await t.do(() => sim.made.slice(-2).join(' ')) === 'host.js:undefined host.js:script', [none, await t.do(() => sim.made)]);
    const kinds = []; for (const kind of [3, 0]) await t.do(kind => { window.webapis = { ...window.webapis, network: { getActiveConnectionType: () => kind } }; }, kind), await run(), kinds.push(await t.do(() => { const [, value] = [...document.querySelectorAll('.facts tr')].find(one => /^Zugang zum Netz/.test(one.innerText)).children; return value.className + ': ' + value.innerText; }));
    t.expect('without a network the way to it isn’t good, though a packet reaches the TV itself', /^good: Kabel/.test(kinds[0]) && /^bad: keins/.test(kinds[1]), kinds);
    await t.do(() => { pad(); pads[0].axes = [0.12, 0, 0, 0]; }); await t.wait(300); await t.do(() => { pad(0); pads[0].axes = [0.12, 0, 0, 0]; }); await t.wait(300); await t.do(() => { pad(); });
    t.expect('the log has the values at rest', await t.do(() => Log.lines.some(l => /in Ruhe 0 0 \d{4} 0 0 0$/.test(l[1]))), await t.do(() => Log.lines.filter(l => /Controller/.test(l[1]))));
  },
  // What the TV reports of the film: a callback of the page can tell of several pictures at once, or say nothing sensible
  async film(t) {
    await t.wait(700); const seen = [];
    await t.do(() => { HTMLVideoElement.prototype.requestVideoFrameCallback = f => { sim.frame = f; }; tizentvwasm.availableApis = [{ name: 'ElementaryMediaStreamSource', apiLevels: [0], features: [] }]; });
    for (const how of ['number', 'none', 'stands', 'back', 'anew', 'dropped', 'one']) seen.push(await t.do(async how => {
      let all = 0; const calls = (n, each) => { for (let i = 0; i < n; i++) all += each, sim.frame(performance.now(), how === 'none' ? {} : { presentedFrames: how === 'stands' ? 7 : how === 'back' && i === 3 ? 2 : all }); };
      sim.film = (p, n) => { if (how === 'dropped' || how === 'one') { p.dropped = p.shown; if (how === 'one' && !all) all = 1, sim.frame(performance.now(), {}); } else { if (how === 'anew') all = 0; calls(n > 1 ? 8 : 60, n > 1 ? n : 1); } };
      const holder = document.body.appendChild(document.createElement('div')), out = await playFilm(holder); holder.remove(); return out.join('|');
    }, how));
    const words = (single, threes, eights) => `60 einzeln: ${single}, 8-mal 3 auf einmal: ${threes}, 8-mal 8: ${eights} (gezählt/ausgelassen/gemeldet/Aufrufe)`;
    t.expect('eight calls tell of 24 and of 64 pictures: both numbers are there', seen[0] === words('60/0/60/60', '24/16/24/8', '64/56/64/8') + '|good', seen[0]);
    const none = words('60/0/?/60', '24/16/?/8', '64/56/?/8') + '|good';
    t.expect('… if the number is missing, stands or begins anew, only the calls count. Once back in between does no harm', seen[1] === none && seen[2] === none && seen[4] === none && seen[3] === seen[0], seen.slice(1, 5));
    t.expect('… and all left out, and none reported: that isn’t good, nor is a single call', seen[5] === words('60/60/0/0', '24/24/0/0', '64/64/0/0') + '|warn' && seen[6] === words('60/60/?/1', '24/24/?/0', '64/64/?/0') + '|warn', seen.slice(5));
  },
  // The page gets no turn, or none any more: the measurement of the picture rate ends all the same
  async rateStands(t) {
    await t.until(() => App.rate, 12000);
    const got = await t.do(async () => {
      const real = requestAnimationFrame, tries = [];
      for (const most of [0, 20, 1e9]) { let n = 0; const begun = performance.now(); requestAnimationFrame = f => { if (n++ < most) setTimeout(() => f(1000 + n * 1000 / 60)); }; const rate = await Promise.race([pictureRate(), new Promise(done => setTimeout(done, 9000, 'hangs'))]); tries.push([rate && +(+rate).toFixed(2) || rate, Math.round((performance.now() - begun) / 1000)]); }
      requestAnimationFrame = real; return tries;
    });
    t.expect('no turn at all, or none after twenty: over after some seconds, without a rate. With all of them it is there', got[0][0] === 0 && got[0][1] < 8 && got[1][0] === 0 && got[1][1] < 8 && got[2][0] === 60, got);
  },
  // Alone, because it stops every page of this browser
  // The TV lets the page stand still in the first moments of a start: the limits count only the time in which it is awake
  async sleepyStart(t) {
    // The player opens 5.6 s after it was asked to, but in 5.2 s of these nobody was awake
    await t.do(() => { sim.openMs = 5600; const player = tizentvwasm.ElementaryMediaStreamSource.prototype, open = player.open; player.open = function () { player.open = open; setTimeout(() => { const end = performance.now() + 5200; while (performance.now() < end); }, 100); return this.open(); }; });
    await t.play(); await t.wait(7000);
    t.expect('a player that opens after the TV has let the page stand still isn’t given up', await t.do(() => sim.players.length === 1 && !!Play.now && !!Play.now.stream.playing), await t.do(() => sim.log.slice(-14)));
    // The clock jumps by 8 s right after the arrangement, and the picture worker answers a moment later
    await t.do(() => { Play.now.stream.end('app'); }); await t.wait(600);
    await t.do(() => { delete sim.openMs; sim.begins = { 'video.js': 1600 }; const now = performance.now.bind(performance); let jump = 0; performance.now = () => now() + jump; const say = Log.say; Log.say = text => { say.call(Log, text); if (/^Bereit/.test(text)) setTimeout(() => (jump = 8000), 20); }; });
    const made = await t.do(() => sim.players.length); await t.play(); await t.wait(3500);
    t.expect('… nor a worker that begins after it', await t.do(made => sim.players.length === made + 1 && !!Play.now && !!Play.now.stream.playing, made), await t.do(() => sim.log.slice(-14)));
    await t.do(() => { Play.now.stream.end('app'); sim.begins = 0; sim.readyMs = { 'audio.js': 700 }; }); await t.wait(600); await t.play(); await t.wait(1500);
    const ready = await t.do(() => [Log.lines.map(line => line[1]).filter(text => /^Bereit/.test(text)).pop(), !!Play.now.stream.playing]);
    t.expect('the log tells which worker wasn’t ready yet when the PC was', /^Bereit: control nach \d+ ms, video nach \d+ ms, audio noch nicht$/.test(ready[0]) && ready[1], ready);
  },
  // Every worker finds the same moment in the message of the page, also one that reads it seconds later (the first one hung), and also when
  // the clock of the TV was set after the page was loaded
  async sameZero(t) {
    await t.play(); await t.wait(300);
    const off = await t.do(async () => {
      const job = file => sim.workers.filter(w => w.file === file && w.jobs).pop().jobs[0].zero, text = await (await fetch('tv.js')).text(), out = [];
      // What the real tv.js of a worker makes of it: begun `begun` ms after the message, with a clock that was set by `step` ms before the stream
      const worker = (zero, delay, base) => new Function('self', 'performance', 'Date', text + '; return fromPage;')({}, { now: () => zero.sent - zero.moment + 1000 + delay, timeOrigin: base }, { now: () => zero.sent + delay })(zero);
      for (const file of ['video.js', 'audio.js']) for (const [delay, base] of [[0, 0], [3, 5e11], [900, 0], [4100, 700], [6000, -3000]]) out.push(Math.round(worker(job(file), delay, base)));
      return [out, Math.abs(job('video.js').moment - Date.now()) < 5000, job('video.js').moment === job('audio.js').moment];
    });
    t.expect('picture and sound count from the same moment, however late a worker begins', off[0].every(ms => ms === 1000) && off[1] && off[2], off);
  },
  async frozen(t) {
    const state = () => t.do(() => ({ last: JSON.parse(localStorage.getItem('last')).seconds, played: Pcs.active.played.Desktop.seconds }));
    await t.play(); await t.wait(4000); await t.do(() => sim.hide(true)); await t.wait(300); const before = await state(), pids = mine();
    pids.forEach(p => process.kill(p, 'SIGSTOP')); await new Promise(d => setTimeout(d, 13000)); pids.forEach(p => process.kill(p, 'SIGCONT'));
    await t.wait(400); await t.do(() => sim.hide(false)); await t.wait(2500); const back = await state();
    t.expect('the time that the TV put the app to sleep isn\'t played time', before.last >= 3 && before.last <= 7 && before.played === before.last && back.last <= before.last + 2 && back.played === back.last && (await t.screen()).streaming, [before, back, await t.screen()]);
  },
  // Whoever only leaves the stream gives the PC a rest as well: Win + D minimizes the game, and the return brings it back to the front
  async rests(t) {
    const line = async () => (await shows(t)).line, kept = () => t.do(() => JSON.parse(localStorage.getItem('pcs'))[0].rests || 0), leave = () => t.do(() => { window.left = performance.now(); void Play.now.leave(); }).then(() => t.until(() => !Play.now && document.querySelector('.tile'))).then(() => t.wait(300));
    await games(t, ['Anton', 'Desktop'], ''); await t.key('Enter'); await t.until(() => document.body.classList.contains('streaming')); await t.wait(700); const first = await keysSent(t); await t.do(() => Play.now.openMenu()); await t.wait(300); const note = await t.do(() => [...UI.top.root.querySelectorAll('.choice')].find(one => /Stream verlassen/.test(one.innerText)).innerText.replace(/\s+/g, ' ')); await press(t, 'Stream verlassen\nDas Spiel bleibt am PC offen und wird minimiert');
    await t.until(() => !Play.now && document.querySelector('.tile')); await still(t); const keys = await keysSent(t), words = [note, await line(), await kept()]; await t.back(); await t.wait(300); const question = await t.do(() => document.querySelector('.box').innerText.replace(/\s+/g, ' ')); await t.back(); await t.wait(300);
    t.expect('leaving the stream: the PC gets Win + D once, and the app says what that means, also to whoever leaves it', !first && keys === WIN_D && words.join() === 'Stream verlassen Das Spiel bleibt am PC offen und wird minimiert,Ist am PC noch offen, aber minimiert.,20' && /^Slipstream beenden\? Anton ist am PC noch offen, aber minimiert\. Beenden/.test(question), [first, keys, words, question]);
    await t.key('Enter'); await t.until(() => document.body.classList.contains('streaming')); await t.wait(700); const back = [await keysSent(t), await kept()]; await t.do(() => sim.say({ kind: 'end', reason: 'gone', code: 0 })); await t.until(() => sim.streams === 3 && document.body.classList.contains('streaming'), 20000); await t.wait(500); const mended = [await keysSent(t), await kept()];
    await leave(); const again = [await keysSent(t), await line()]; t.expect('… with its first picture at the return it comes back, and only once; the next time it rests again', back.join() === WIN_D + ',0' && mended.join() === ',0' && again.join() === WIN_D + ',Ist am PC noch offen, aber minimiert.', [back, mended, again]);
    await t.do(() => { sim.info.game = 0; return App.watching(); }); await t.wait(200); const gone = await kept(); await t.key('Enter'); await t.until(() => document.body.classList.contains('streaming')); await t.wait(700); const anew = await keysSent(t);
    t.expect('… but one that has ended at the PC meanwhile begins anew, without any key', !gone && !anew, [gone, anew]);
  },
  // … but not where nothing is won, or where something else is to come
  async restsNot(t) {
    const line = async () => (await shows(t)).line, begin = async n => { await t.do(n => { sent.length = 0; void home.begin(Pcs.active.apps[n]); }, n); await t.until(() => document.body.classList.contains('streaming')); await t.wait(700); }, over = () => t.until(() => !Play.now && document.querySelector('.tile'), 20000).then(() => t.wait(400)), leave = () => t.do(() => void Play.now.leave()).then(over), seen = {};
    await games(t, ['Anton', 'Berta', 'Desktop'], ''); await begin(0); await t.do(() => { Play.now.quits = true; void Play.now.leave(); }); await over(); seen.quit = [await keysSent(t), await t.do(() => sim.info.game)].join();
    await begin(2); await leave(); seen.desktop = [await keysSent(t), await line()].join(); await t.do(() => { sim.info.game = 0; }); await begin(0); await t.do(() => { Play.now.power = 'shutdown'; Play.now.switchOff(0).catch(() => {}); }); await over(); seen.power = await keysSent(t); await t.do(() => { delete Pcs.active.offUntil; delete Pcs.active.offKind; });
    await t.do(() => { sim.noVideo = true; sent.length = 0; void home.begin(Pcs.active.apps[0]); }); await t.until(() => Play.now && Play.now.stream && Play.now.stream.playing); await t.wait(300); await leave(); seen.dark = [await keysSent(t), await line()].join(); await t.do(() => { sim.noVideo = false; });
    await begin(0); await keysSent(t); await leave(); seen.rests = await keysSent(t); await t.do(() => { void powerQuestion(Pcs.active, home.begin); }); await t.wait(700); await press(t, 'Ausschalten'); await t.until(() => Play.now); await over(); seen.errand = [await keysSent(t), await t.do(() => [Pcs.active.rests || 0, sim.info.game].join())].join();
    await t.do(() => { delete Pcs.active.offUntil; delete Pcs.active.offKind; }); await begin(0); await leave(); await t.do(() => { sent.length = 0; void home.begin(Pcs.active.apps[1]); }); await t.until(() => /Anton ist noch offen|Anton läuft noch/.test(document.body.innerText)); await press(t, 'Beenden und Berta starten'); await t.until(() => document.body.classList.contains('streaming')); await t.wait(700); seen.other = [await keysSent(t), await t.do(() => Pcs.active.rests || 0)].join();
    await leave(); seen.berta = await keysSent(t); await t.do(() => Settings.set('rest', false)); await begin(1); seen.offBack = await keysSent(t); const menu = await t.do(() => { Play.now.openMenu(); return UI.top.root.innerText; }); await leave(); seen.off = [await keysSent(t), await line(), /läuft am PC mit voller Last weiter/.test(menu)].join();
    t.expect('ending a game, the desktop and a start without a picture: no key goes to the PC', seen.quit === ',0' && seen.desktop === ',Läuft gerade am PC.' && seen.dark === ',Läuft gerade am PC.', seen);
    t.expect('… switching the PC off needs only its own keys, from a game and from the start screen with a game that rests', seen.power === WIN_R && seen.errand === WIN_R + ',0,0', [seen.power, seen.rests, seen.errand]);
    t.expect('… another game instead of one that rests: nothing is brought back, and that one rests as well when it is left', seen.other === ',0' && seen.berta === WIN_D, [seen.other, seen.berta]);
    t.expect('… switched off in the settings: what rests already still comes back, and then a game goes on as before', seen.offBack === WIN_D && seen.off === ',Läuft gerade am PC.,true', [seen.offBack, seen.off]);
  },
  // A PC that doesn't confirm the keys holds nobody up, and the app claims nothing. With a stick that is moved all the time they are confirmed all the same
  async restsUnheard(t) {
    const leave = async how => { await t.until(() => document.body.classList.contains('streaming')); await t.wait(700); await keysSent(t); const ms = await t.do(async how => { const begun = performance.now(); how === 'combination' ? pad(4, 5, 8, 9) : void Play.now.leave(); while (Play.now) await new Promise(done => setTimeout(done, 10)); clearInterval(window.moves); return Math.round(performance.now() - begun); }, how); await t.do(() => pad()); await t.wait(400); return [ms, await keysSent(t), (await shows(t)).line]; };
    await games(t, ['Anton', 'Desktop'], ''); await t.key('Enter'); await t.until(() => document.body.classList.contains('streaming')); await t.do(() => { sim.control.holds = true; }); const deaf = await leave(); await t.do(() => { sim.control.holds = false; });
    await t.key('Enter'); await t.until(() => document.body.classList.contains('streaming')); await t.do(() => { pad(); let n = 0; window.moves = setInterval(() => { if (pads[0]) pads[0].axes = [0.5 + 0.4 * Math.sin(++n / 5), 0, 0, 0]; }, 4); }); const moving = await leave('combination');
    t.expect('the PC confirms nothing: after a second the start screen is there all the same, and doesn\'t say that the game is minimized', deaf[0] > 900 && deaf[0] < 2200 && deaf[1] === WIN_D && deaf[2] === 'Läuft gerade am PC.', deaf);
    t.expect('… and with SELECT + START + L1 + R1 and a stick that moves it goes quickly', moving[0] < 1500 && moving[1] === WIN_D && /minimiert/.test(moving[2]), moving);
  },
  // The network is gone, so the PC confirms nothing. Whoever presses once more in this second, or whose connection is given up in it, over the game or behind another
  // app, must not read that the game is minimized, and the return must not hide it. If the PC only answers late, a second press changes nothing
  async restsUnsure(t) {
    const begin = async () => { const n = await t.do(() => sim.streams); await t.key('Enter'); await t.until(n => sim.streams > n && document.body.classList.contains('streaming'), 20000, n); await t.wait(700); const back = await keysSent(t); await t.do(() => { sim.control.holds = true; }); await t.wait(60); return back; };
    const leave = () => t.do(() => { void Play.now.leave(); }).then(() => t.wait(200)), breaks = () => t.do(() => { sim.say({ kind: 'end', reason: 'gone', code: 0 }); }), answers = () => t.do(() => { sim.control.holds = false; }), rests = () => t.do(() => Pcs.active.rests || 0);
    const over = async () => { await t.until(() => !Play.now && document.querySelector('.tile'), 20000); await t.wait(400); await answers(); return [await keysSent(t), (await shows(t)).line, await rests()].join(); }, nothing = WIN_D + ',Läuft gerade am PC.,0', seen = {};
    await games(t, ['Anton', 'Desktop'], ''); await begin(); await leave(); await leave(); seen.twice = await over();
    seen.afterTwice = await begin(); await leave(); await breaks(); seen.broken = await over(); seen.afterBroken = await begin(); await leave(); await leave(); await answers(); seen.late = await over(); seen.afterLate = await begin(); await answers();
    t.expect('nobody has confirmed the keys: the app doesn\'t say that the game is minimized, and the return sends none', seen.twice === nothing && seen.broken === nothing && !seen.afterTwice && !seen.afterBroken, seen);
    t.expect('… but if the PC only answers late, it rests', seen.late === WIN_D + ',Ist am PC noch offen, aber minimiert.,20' && seen.afterLate === WIN_D, seen);
    const returns = async n => { await answers(); await t.do(() => { if (document.hidden) sim.hide(false); }); await t.until(n => sim.streams > n && document.body.classList.contains('streaming'), 20000, n); await t.wait(700); return [await keysSent(t), await rests()].join(); }, hides = () => t.do(() => { sim.control.holds = true; sim.hide(true); return sim.streams; });
    const n = await hides(); await t.until(() => Pcs.active.rests, 12000); await breaks(); await t.wait(300); const gone = [await keysSent(t), await rests()].join(), back = await returns(n), m = await hides(); await t.until(() => Pcs.active.rests, 12000); await t.do(() => { sim.hide(false); }); await t.wait(60); const soon = await keysSent(t), again = await returns(m);
    t.expect('… behind another app as well, whether the connection is given up in this second or somebody is back in it', gone === WIN_D + ',0' && back === ',0' && soon === WIN_D && again === ',0', [gone, back, soon, again]);
  },
  // What the PC confirms goes out once, also if somebody presses twice, and nothing follows it. Only then the stream ends, also behind another app
  async restsOnce(t) {
    const streams = n => t.until(n => sim.streams === n && document.body.classList.contains('streaming'), 20000, n).then(() => t.wait(700)), over = () => t.until(() => !Play.now && document.querySelector('.tile'), 9000).then(() => t.wait(400)), ended = () => t.do(() => Log.lines.filter(l => /^Stream zu Ende/.test(l[1])).length);
    await games(t, ['Anton', 'Desktop'], ''); await t.key('Enter'); await streams(1); await t.do(() => { pad(); let n = 0; window.moves = setInterval(() => { if (pads[0]) pads[0].axes = [0.5 + 0.4 * Math.sin(++n / 5), 0, 0, 0]; }, 4); }); await t.wait(300); await keysSent(t);
    await t.do(async () => { void Play.now.leave(); void Play.now.leave(); while (Play.now) await new Promise(done => setTimeout(done, 5)); clearInterval(window.moves); pads[0] = null; }); await over();
    const after = await t.do(() => sent.slice(sent.map(b => b[5] === 4 && b[10] === 0x5b).lastIndexOf(true) + 1).length), twice = [await keysSent(t), await t.do(() => Pcs.active.rests || 0), after].join(), pause = await t.do(() => { const at = words => (Log.lines.filter(l => words.test(l[1])).pop() || [0])[0]; return at(/^Stream zu Ende/) - at(/^Das Spiel ist minimiert/); });
    await t.key('Enter'); await streams(2); const back = await keysSent(t), before = await ended(); await t.do(() => { sim.control.holds = true; sim.hide(true); }); await t.until(() => Pcs.active.rests, 12000); await t.wait(300); const waits = await ended() - before; await t.do(() => { sim.control.holds = false; }); await t.wait(1600); const away = [await keysSent(t), waits, await ended() - before, await t.do(() => Pcs.active.rests || 0)].join();
    t.expect('left twice, with a stick that moves: Win + D once, and nothing after it', twice === WIN_D + ',20,0' && back === WIN_D, [twice, back]); t.expect('… the stream ends a moment after the PC has confirmed it, also behind another app', pause >= 45 && away === WIN_D + ',0,1,20', [pause, away]);
  },
  // The PC takes its time to confirm them, and meanwhile somebody closes the menu and moves a stick: nothing of that follows the keys
  async restsClosed(t) {
    const plays = () => t.until(() => document.body.classList.contains('streaming')).then(() => t.wait(700)); await games(t, ['Anton', 'Desktop'], ''); await t.key('Enter'); await plays();
    await t.do(() => { pad(); let n = 0; window.moves = setInterval(() => { if (pads[0]) pads[0].axes = [0.5 + 0.4 * Math.sin(++n / 5), 0, 0, 0]; }, 4); Play.now.openMenu(); sim.control.holds = true; }); await t.wait(400); await keysSent(t);
    await t.do(() => { void Play.now.leave(); }); await t.wait(30); await t.back(); await t.wait(300); const closed = await t.do(async () => { const closed = !!Play.now && !Play.now.menu; sim.control.holds = false; while (Play.now) await new Promise(done => setTimeout(done, 5)); clearInterval(window.moves); pads[0] = null; return closed; }); await t.until(() => document.querySelector('.tile')); await t.wait(400);
    const after = await t.do(() => sent.slice(sent.map(b => b[5] === 4 && b[10] === 0x5b).lastIndexOf(true) + 1).length), left = [await keysSent(t), (await shows(t)).line, after].join(); await t.key('Enter'); await plays(); const back = await keysSent(t);
    t.expect('the menu is closed and a stick moves while the PC confirms the keys: nothing follows them, the game rests and comes back', closed && left === WIN_D + ',Ist am PC noch offen, aber minimiert.,0' && back === WIN_D, [closed, left, back]);
  },
  // The TV ends the app soon after the return, and what was written last is gone. The copy brings it back: this game doesn't rest any more
  async restsKilled(t) {
    const plays = () => t.until(() => document.body.classList.contains('streaming')).then(() => t.wait(700)); await games(t, ['Anton', 'Desktop'], ''); await t.key('Enter'); await plays(); await t.do(() => void Play.now.leave()); await t.until(() => !Play.now && document.querySelector('.tile')); await t.wait(400);
    const old = await t.do(() => Object.entries(localStorage)), rests = await t.do(() => Pcs.active.rests); await keysSent(t); await t.key('Enter'); await plays(); const back = await keysSent(t); await t.wait(300);
    await t.page.addInitScript(old => { localStorage.clear(); for (const [name, value] of old) localStorage.setItem(name, value); sim.info.game = 20; }, old); await t.page.reload(); const came = await t.until(() => App.ready && Log.lines.some(l => /^Wiederhergestellt: .*pcs/.test(l[1])), 20000); await t.wait(600);
    const { line } = await shows(t); await t.key('Enter'); await plays(); const keys = await keysSent(t); t.expect('the app was ended soon after the return, and the TV has lost what was written last: the game that runs in front stays there', rests === 20 && back === WIN_D && came && line === 'Läuft gerade am PC.' && !keys, [rests, back, came, line, keys]);
  },
  // „Home“, and for ten seconds something else on the TV: the game rests until somebody is back. A short look at another app changes nothing
  async restsAway(t) {
    const keys = () => keysSent(t), ends = () => t.do(() => Log.lines.filter(l => /^Stream zu Ende/.test(l[1])).length);
    await games(t, ['Anton', 'Desktop'], ''); await t.key('Enter'); await t.until(() => document.body.classList.contains('streaming')); await t.wait(1500); await keys(); await t.do(() => sim.hide(true)); await t.wait(4000); await t.do(() => sim.hide(false)); await t.wait(1500); const short = [await keys(), await ends()];
    await t.do(() => sim.hide(true)); await t.wait(8500); const before = await keys(); await t.wait(3500); const after = [await keys(), await ends(), await t.do(() => Pcs.active.rests)]; await t.do(() => sim.hide(false)); await t.until(() => sim.streams === 2 && document.body.classList.contains('streaming'), 9000); await t.wait(600); const back = [await keys(), await t.do(() => Pcs.active.rests || 0)];
    t.expect('a short look at another app: no key. After ten seconds the game rests, and with the return it comes back', short.join() === ',0' && !before && after.join() === WIN_D + ',1,20' && back.join() === WIN_D + ',0', [short, before, after, back]);
    // The TV can let the app sleep. When it wakes up the PC has long given up this stream: then nothing is claimed
    await t.do(() => { const real = Date.now; window.skew = 0; Date.now = () => real() + skew; sim.hide(true); }); await t.wait(1000); await t.do(() => { skew += 400000; }); await t.wait(11000); const slept = [await keys(), await t.do(() => Pcs.active.rests || 0)];
    t.expect('… but a stream that the PC has given up meanwhile gets no keys', slept.join() === ',0', slept);
  },
  // The figures are there for ten seconds: long enough to read them, and nothing stands on an OLED for a whole evening
  async figuresGo(t) {
    const there = () => t.do(() => { const box = document.querySelector('.numbers'); return box ? box.innerText.length : 0; }), yellow = () => t.do(() => { document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 405, bubbles: true })); }), choose = () => t.do(() => { [...UI.top.root.querySelectorAll('.choice')].find(one => /Zahlen im Bild/.test(one.innerText)).press(); });
    const gone = async () => { const begun = Date.now(); await t.until(() => !document.querySelector('.numbers'), 20000); return (Date.now() - begun) / 1000; };
    await t.play(); await t.wait(900); await t.do(() => { Play.now.openMenu(); }); await t.wait(300); await choose(); await t.wait(6500); const open = await there(); await t.do(() => { Play.now.closeMenu(); }); const first = await gone();
    await t.wait(300); await yellow(); const atOnce = await there(), second = await gone(); await yellow(); await t.wait(200); const on = await there(); await yellow(); await t.wait(100); const off = await there();
    t.expect('the figures go by themselves after ten seconds, but not under the open menu. They are there at once, and the yellow key also takes them away', open > 50 && first > 9 && first < 13.5 && atOnce > 50 && second > 9 && second < 13.5 && on > 50 && !off, [open, first, atOnce, second, on, off]);
    await yellow(); await t.do(() => { window.same = Play.now.app; void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(400); await t.do(() => { home.begin(same); }); await t.until(() => document.body.classList.contains('streaming')); await t.wait(2600);
    t.expect('… and no game begins with them', !await there() && !await t.do(() => 'numbers' in Settings.all), await there());
  },
  // „Priorität beim Spielen“ in the middle of a game: it works at once, the next game keeps it, and the page about the last one says that both were there
  async evenNow(t) {
    const word = () => t.do(() => new Int32Array(Play.now.stream.picture.words.buffer)[16 / 4]), choose = () => t.do(() => { Play.now.openMenu('format'); const row = [...UI.top.root.querySelectorAll('.choice')].find(one => /^Priorität beim Spielen/.test(one.innerText)); row.press(); return row.innerText.replace(/\s+/g, ' '); }), page = () => t.do(() => make('div', null, ...lastGame()).textContent.replace(/\s+/g, ' '));
    await t.play(); await t.wait(1200); await t.do(() => { new Int32Array(Play.now.stream.picture.words.buffer)[16 / 4] = 1; }); const quick = await choose(), now = await word(), fits = await t.do(() => [...UI.top.root.querySelectorAll('.choice')].pop().getBoundingClientRect().bottom < 1080); await t.back(); await t.back(); await t.wait(300);
    const kept = await t.do(() => [Settings.all.even, Play.now.stream.summary().even, sim.streams, sim.toast()].join()); await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(400); const mixed = await page();
    await t.play(); await t.wait(1500); const next = await t.do(() => [sim.settings.even, Play.now.stream.summary().even].join()); await t.do(() => { Play.now.stream.seconds = 100; void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(400); const one = await page();
    t.expect('the other priority counts at once, without a new start', /Schnelle Reaktion$/.test(quick) && /Wirkt sofort/.test(quick) && now === 0 && fits && kept === 'false,,1,' && /\(Priorität gewechselt\)/.test(mixed), [quick, now, fits, kept, mixed.slice(0, 500)]);
    t.expect('… and the next game begins with it', next === '0,false' && /\(Schnelle Reaktion\)/.test(one), [next, one.slice(0, 500)]);
  },
  // After a game, switching the PC off is what most evenings go on with: it is chosen already. Nobody does that by hammering on a button
  async offNext(t) {
    const at = () => t.do(() => `${UI.layers.length} ${sim.focus()} ${Play.now ? 'busy' : ''}`.trim()), begin = async () => { await t.do(() => { void home.begin(Pcs.active.apps[0]); }); await t.until(() => document.body.classList.contains('streaming')); await t.wait(700); }, over = () => t.until(() => !Play.now && document.querySelector('.tile'), 9000).then(() => still(t));
    const ends = async (seconds, how) => { await begin(); await t.do(([seconds, how]) => { Play.now.stream.seconds = seconds; if (how === 'leave') return void Play.now.leave(); sim.info.game = 0; if (how === 'quit') return Play.now.quits = true, void Play.now.leave(); sim.say({ kind: 'end', reason: 'pc', code: 0x80030023 }); }, [seconds, how]); await over(); return at(); };
    await games(t, ['Anton', 'Berta', 'Desktop'], ''); const seen = [await ends(7200, 'pc'), await ends(7200, 'quit'), await ends(20, 'pc'), await ends(7200, 'leave')];
    t.expect('a game has ended: „PC ausschalten“ is chosen, and the game still stands there. Not after a short try, and not if it only rests', seen.join() === '1 PC ausschalten,1 PC ausschalten,1 Anton,1 Anton' && (await shows(t)).game === 'Anton', seen);
    const soon = [await ends(20, 'pc'), (await games(t, ['Anton', 'Berta', 'Desktop'], 'Anton'), await ends(20, 'quit'))]; t.expect('… but also if it ends soon after a break: it had been running before', soon.join() === '1 PC ausschalten,1 PC ausschalten', soon);
    await begin(); await t.do(() => { Play.now.stream.seconds = 7200; sim.noVideo = true; sim.host = task => (task === 'launch' ? [30, 0, 'pc-500', 'no'] : null); sim.say({ kind: 'end', reason: 'gone', code: 0 }); });
    await t.until(() => /Nochmal versuchen/.test(document.body.innerText), 60000); await t.do(() => { sim.noVideo = false; sim.host = null; }); await t.wait(400); await press(t, 'Zurück'); await t.wait(300); const broken = await at(); t.expect('… and not if only the connection broke: the game may still run', broken === '1 Anton', broken);
    await t.do(() => { const real = performance.now.bind(performance); window.ahead = 0; performance.now = () => real() + ahead; });
    // The hammering begins in the page, together with the choice: until the test gets there, the half second may be over on a busy computer
    const hammer = async (on, way) => { await t.do(on => { window.knocks = 0; const look = setInterval(() => { if (`${UI.layers.length} ${sim.focus()}` !== on) return; clearInterval(look); for (; knocks < 40; knocks++) UI.act('ok'), ahead += 120; }, 5); }, on); await way(); await t.until(() => knocks === 40, 3000); return at(); };
    const hammered = await hammer('1 PC ausschalten', () => ends(7200, 'pc')); await t.wait(700); const asked = await hammer('2 Ausschalten', () => t.key('Enter'));
    t.expect('… hammering on OK switches nothing off, neither there nor in the question', hammered === '1 PC ausschalten' && asked === '2 Ausschalten', [hammered, asked]);
    await t.wait(700); await t.key('Enter'); const goes = await t.until(() => Play.now && Play.now.power, 3000); await over(); const done = await t.do(() => !!Pcs.active.offUntil); t.expect('… and two calm presses do it', goes && done, [goes, done]);
    const news = () => t.do(() => { delete Pcs.active.offUntil; delete Pcs.active.offKind; }), goesOff = [await at()]; await news(); await begin(); await t.do(() => { Play.now.stream.seconds = 7200; Play.now.power = 'shutdown'; Play.now.switchOff(0).catch(() => {}); }); await over(); goesOff.push(await at(), await t.do(() => !!Pcs.active.offUntil));
    t.expect('… then the PC goes off, and the game is chosen, also if that was ordered in the middle of the game', goesOff.join() === '1 Anton,1 Anton,true', goesOff);
    await news(); await ends(7200, 'pc'); await t.key('ArrowUp'); await t.key('Enter'); const starts = await t.until(() => Play.now && !Play.now.power && document.body.classList.contains('streaming'), 5000); t.expect('… one step up is the game, at once', starts, await at());
  },
  // … also if somebody ends the game on the start screen: „PC ausschalten“ comes to the place of „Spiel beenden“, and OK needs its rest there
  // too. If the PC only doesn't answer any more, the game is chosen: OK wakes it
  async offAtHome(t) {
    await games(t, ['Anton', 'Desktop'], 'Anton'); const at = () => t.do(() => `${UI.layers.length} ${sim.focus()}`); await t.key('ArrowDown'); await t.wait(100); await t.key('Enter'); await t.wait(350);
    const early = await t.do(async () => { const question = UI.layers.length, wait = ms => new Promise(done => setTimeout(done, ms)); [...document.querySelectorAll('.choice')].find(one => one.innerText.trim() === 'Beenden').press(); for (let i = 0; i < 1000 && !/^PC aus/.test(sim.focus()); i++) await wait(5); for (let i = 0; i < 8; i++) UI.act('ok'), await wait(120); return `${question} ${UI.layers.length} ${sim.focus()}`; });
    await t.wait(700); await t.key('Enter'); await t.wait(300); const asked = await at();
    t.expect('a game is ended on the start screen: „PC ausschalten“ is chosen then, and hammering doesn\'t press it', early === '2 1 PC ausschalten' && asked === '2 Ausschalten', [early, asked]);
    await t.back(); await t.wait(300); await games(t, ['Anton', 'Desktop'], 'Anton'); await t.key('ArrowUp'); await t.wait(100); await t.key('ArrowDown'); await t.wait(100); const before = await at(); await t.do(() => { sim.info.up = false; }); await t.until(() => (App.watching(), !App.state.here), 9000); await still(t); const gone = await at();
    t.expect('… but not if the PC only doesn\'t answer any more', before === '1 Spiel beenden' && gone === '1 Anton', [before, gone]);
    const seen = []; await t.do(() => { sim.info.up = true; }); await t.until(() => (App.watching(), App.state.here), 9000);
    for (const what of ['other', 'lost', 'off']) {
      await t.do(() => { sim.host = null; delete Pcs.active.offUntil; }); await t.until(() => (App.watching(), !App.state.trouble), 9000); await t.wait(300);  // what has been asked before is answered, also the list of games
      await games(t, ['Anton', 'Berta', 'Desktop'], 'Anton'); await t.key('ArrowUp'); await t.wait(100); await t.key('ArrowDown'); await t.wait(100); seen.push(await at());
      await t.do(what => { if (what === 'lost') sim.host = task => (task === 'info' ? [10, { id: 'x', name: 'PC', mac: '', https: 47984, game: sim.info.game, paired: false, trouble: 'unknown-here' }] : null); else if (what === 'off') Pcs.active.offUntil = Date.now() + 90000, sim.info.game = 0; else sim.info.game = Pcs.active.apps[1].id; }, what);
      await t.until(what => (App.watching(), what === 'lost' ? App.state.trouble : App.state.game === sim.info.game), 9000, what); await still(t); seen.push(await at());
    }
    t.expect('… nor if another game runs there instead, the PC doesn\'t know this TV any more or goes off already', seen.join() === '1 Spiel beenden,1 Anton,1 Spiel beenden,1 Anton,1 Spiel beenden,1 Anton', seen);
  },
  // … and whoever hammers in a game mostly moves a stick as well, or holds a direction: held, in circles, to and fro, or tapped
  async offHeld(t) {
    await games(t, ['Anton', 'Berta', 'Desktop'], ''); const seen = [], ways = ['[-1, 0]', '[0, 1]', '[0, 0, 14]', '[0, 0, 13]', '[Math.sin(ms / 200), Math.cos(ms / 200)]', '[ms % 500 < 250 ? -1 : 0, 0]', '[0, 0, ms % 300 < 120 ? 14 : 99]'];
    for (const way of ways) {
      await t.do(() => { delete Pcs.active.offUntil; delete Pcs.active.offKind; void home.begin(Pcs.active.apps[0]); }); await t.until(() => document.body.classList.contains('streaming')); await t.wait(700);
      await t.do(way => { const begun = performance.now(), held = new Function('ms', 'return ' + way); window.hammer = setInterval(() => { const ms = performance.now() - begun, [x, y, ...more] = held(ms); pad(...(ms % 180 < 90 ? [0] : []), ...more); pads[0].axes = [x, y, 0, 0]; }, 10); }, way); await t.wait(600);
      await t.do(() => { Play.now.stream.seconds = 7200; sim.info.game = 0; sim.say({ kind: 'end', reason: 'pc', code: 0x80030023 }); }); await t.until(() => !Play.now, 9000); await t.wait(2500);
      seen.push(await t.do(() => { clearInterval(hammer); pad(); return Play.now ? Play.now.power || 'game' : `${UI.layers.length} ${sim.focus()}`; })); await t.do(() => { if (Play.now) void Play.now.leave(); }); await t.until(() => !Play.now && document.querySelector('.tile'), 20000); await t.wait(400);
    }
    t.expect('a game crashes while somebody moves a stick and hammers on A: nothing is switched off', seen.every((one, i) => one === '1 PC ausschalten' || i === 4 && one === 'game'), seen);  // a circle also leads up to the game
  },
  // Behind another app for longer than ten minutes: nobody knows yet what the PC does, and mostly the game is still there
  async longAway(t) {
    await games(t, ['Anton', 'Desktop'], ''); await t.key('Enter'); await t.until(() => document.body.classList.contains('streaming')); await t.wait(900); await clock(t);
    await t.do(() => { Play.now.stream.seconds = 7200; sim.hide(true); }); await t.wait(12500); await jump(t, 700000); await t.do(() => { sim.hide(false); }); await t.until(() => !Play.now && document.querySelector('.tile'), 9000); await t.wait(1200); const { at, line } = await shows(t);
    t.expect('longer than ten minutes behind another app: the game that rests is chosen, and not „PC ausschalten“', at === 'Anton' && line === 'Ist am PC noch offen, aber minimiert.', [at, line]);
  },
  // „PC ausschalten“ is for the end of an evening. The next one begins with the game again: OK starts it, and wakes the PC for that. But what
  // somebody has chosen stays
  async offNextDay(t) {
    await games(t, ['Anton', 'Berta', 'Desktop'], ''); await clock(t); const at = () => t.do(() => sim.focus()), sleeps = async () => { await t.do(() => { sim.info.up = false; }); await t.until(() => (App.watching(), !App.state.here), 9000); await still(t); return at(); };
    const ends = async () => { await t.do(() => { void home.begin(Pcs.active.apps[1]); }); await t.until(() => document.body.classList.contains('streaming')); await t.wait(700); await t.do(() => { Play.now.stream.seconds = 7200; sim.info.game = 0; sim.say({ kind: 'end', reason: 'pc', code: 0x80030023 }); }); await t.until(() => !Play.now && document.querySelector('.tile'), 9000); await still(t); };
    const away = async ms => { await t.do(() => { sim.hide(true); }); await jump(t, ms); await t.do(() => { sim.hide(false); }); await t.wait(300); return at(); };
    await ends(); const soon = await away(300000), evening = await away(20 * 3600000); t.expect('five minutes behind another app: „PC ausschalten“ is still chosen. The next evening it is the game', soon === 'PC ausschalten' && evening === 'Berta', [soon, evening]);
    await ends(); const gap = [await sleeps()]; await t.do(() => { sim.info.up = true; }); await t.until(() => (App.watching(), App.state.here), 9000); gap.push(await at()); t.expect('the PC only doesn\'t answer for a moment after the game: „PC ausschalten“ stays chosen', gap.join() === 'PC wecken,PC ausschalten', gap);
    await ends(); const before = await at(); await jump(t, 120000); const asleep = await sleeps(), { go } = await shows(t); await t.key('Enter'); const wakes = await t.until(() => sim.asks.some(one => one[1] === 'wake'), 9000); await t.do(() => { sim.info.up = true; }); const starts = await t.until(() => document.body.classList.contains('streaming'), 40000);
    t.expect('the PC falls asleep: the game is chosen, and OK wakes the PC and starts it', before === 'PC ausschalten' && asleep === 'Berta' && wakes && starts, [before, asleep, go, wakes, starts]);
    await t.do(() => { void Play.now.leave(); }); await t.until(() => !Play.now && document.querySelector('.tile'), 9000); await games(t, ['Anton', 'Berta', 'Desktop'], ''); await t.until(() => (App.watching(), App.state.here && !App.state.game), 5000); await t.key('ArrowDown'); const own = await at(), stays = await sleeps(); t.expect('… but what somebody has chosen stays', own === 'PC ausschalten' && stays === 'PC wecken', [own, stays]);
    const on = async () => { await t.do(() => { sim.info.up = true; }); await t.until(() => (App.watching(), App.state.here), 9000); await ends(); };
    await on(); await jump(t, 120000); const down = [await sleeps()]; await t.key('ArrowDown'); await t.do(() => App.changed()); await still(t); down.push(await at()); await on(); await t.key('ArrowRight'); await t.key('ArrowLeft'); down.push(await at()); await jump(t, 120000); down.push(await sleeps());
    t.expect('… also if the app had chosen the same before: whoever goes there by hand stays there', down.join() === 'Berta,PC wecken,PC ausschalten,PC wecken', down);
  },
  // The PC goes off. The start screen says that before it has asked anything, and also while the PC refuses or answers nothing any more: and
  // no word of a start stands there
  async goesOffSaid(t) {
    await games(t, ['Anton', 'Desktop'], ''); await t.do(() => { Object.assign(Pcs.active, { offUntil: Date.now() + 90000, offKind: '/s' }); sim.host = task => (task === 'info' ? [5, 0, 'refused', 'refused'] : null); });
    for (let i = 0; i < 3; i++) await t.do(() => App.watching()), await t.wait(1600); const { line } = await shows(t); t.expect('the PC goes off, and for a moment it refuses: the start screen says that it goes off', /^Der PC geht gerade aus/.test(line), line);
    await t.do(() => { delete Pcs.active.offUntil; delete Pcs.active.offKind; sim.host = null; return App.watching(); }); await t.do(() => { void powerQuestion(Pcs.active, home.begin); }); await t.wait(700);
    await t.do(() => { window.words = new Set(); window.hears = setInterval(() => { for (const one of document.querySelectorAll('.step, .notice, .toast')) words.add(one.textContent); }, 20); }); await press(t, 'Ausschalten'); await t.until(() => Play.now && Play.now.power === 'sent', 25000);
    await t.do(() => { sim.host = task => (task === 'info' ? [2400, 0, 'silent', 'silent'] : null); }); await t.until(() => !Play.now && document.querySelector('.tile'), 30000); await t.wait(50); const first = await shows(t); await t.wait(1000); const then = await shows(t), said = await t.do(() => (clearInterval(hears), [...words]));
    t.expect('… after the order nobody offers a start', [first, then].every(one => /^Der PC geht gerade aus/.test(one.line) && !one.go), [first, then]); t.expect('… and on the way there nothing speaks of a start or of a picture', said.length > 2 && !said.some(one => /Wird gestartet|das Bild kommt gleich/.test(one)), said);
  },
  // „Home“ in the middle of the loudspeaker test
  async speakersHome(t) {
    await t.do(() => { settings('sound'); void Speakers.check('5.1'); }); await t.wait(500); await t.key('Enter'); await t.wait(1300); await t.do(() => { sim.tv.dead = true; sim.hide(true); }); await t.wait(700); await t.do(() => { sim.hide(false); }); await t.wait(700);
    const words = await t.do(() => UI.top.root.innerText.replace(/\s+/g, ' ').slice(0, 400)); t.expect('the loudspeaker test was left with „Home“: nobody reads what the player said then', !/InvalidState|TrackState/.test(words), words);
  },
  // „Fertig“ before all lines of the sticks were lit, and then somebody goes on turning them
  async sticksAll(t) {
    const id = 'Xbox Wireless Controller', words = () => t.do(() => UI.top.root.querySelector('.about').innerText.replace(/\s+/g, ' ')), turn = rounds => t.do(async rounds => { for (let i = 0; i < 40 * rounds; i++) { const w = i / 40 * 2 * Math.PI; pads[0].axes = [0.9 * Math.sin(w), 0.9 * -Math.cos(w), 0.9 * Math.sin(w), 0.9 * -Math.cos(w)]; await new Promise(done => setTimeout(done, 25)); } pads[0].axes = [0, 0, 0, 0]; }, rounds);
    await t.wait(900); await t.do(() => { pad(10); }); await t.wait(100); await t.do(() => { pad(); }); await t.do(id => { settings('control'); padSticks(id); }, id); await t.wait(700); await t.key('Enter'); await turn(0.4); await t.key('Enter'); const early = await words(); await turn(1.3); await t.wait(300); const now = await words();
    t.expect('„Fertig“ came too early: once all lines are lit, the words say so', /noch nicht alle/.test(early) && !/noch nicht alle/.test(now), [early, now]);
  },
  // The sound goes for a moment, and then the TV takes none while no picture comes. Later both are there, and the sound stops once more
  async soundLate(t) {
    await t.do(() => { sim.noVideo = true; }); await t.play(); await t.wait(4200); await t.do(() => { sim.tv.mute = true; }); await t.wait(6500); await t.do(() => { sim.noVideo = false; }); await t.wait(1600); await t.do(() => { sim.tv.mute = false; }); await t.wait(2500);
    const seen = await t.do(() => [sim.streams, Log.lines.filter(one => /zu Ende|Ton mehr/.test(one[1])).map(one => one[1])]); t.expect('what the sound did before the first picture says nothing about the player: no new one', seen[0] === 1, seen);
  },
  // The log is there for a photo: everything of the last run, and the last game in one row at the end
  async logForPhoto(t) {
    await t.play(); await t.wait(1500); const jerks = await t.do(() => { const s = Play.now.stream; s.seconds = 3700; s.jerks = Array.from({ length: 36 }, (_, i) => 3600 + i + 'V120'); s.balance(); return Log.lines.map(one => one[1]).filter(one => /Letzte Ruckler/.test(one)).pop(); }); t.expect('a long evening: the newest jerk stands in the log', /: 3635V120 3634V120 /.test(jerks), jerks);
    const page = () => t.do(() => { logScreen(); const all = [...document.querySelectorAll('.log div')].map(one => one.innerText); return [all.filter(one => /^v/.test(one)).length, all[all.length - 1].replace(/\s+/g, ' ')]; }), lines = n => t.do(n => { Log.before = { when: Date.now(), lines: Array.from({ length: n }, (_, i) => [i * 1000, 'Zeile ' + i]) }; }, n);
    await t.do(() => { Play.now.stream.seconds = 3700; void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(400); await lines(250); const told = () => t.do(() => document.querySelectorAll('.toast').length), before = await told(), [rows, last] = await page(); t.expect('… the words about the game don\'t lie over its newest lines', before === 1 && !await told(), before); t.expect('… it shows every line of the last run, and at the end what the last game was like', rows === 250 && /^Spiel ?Desktop, heute, 1:02 Stunden: .* PC [\d,]+ ms je Bild, zu langsam \d+ von \d+ s, dort fehlten \d+, zu spät \d+; beim Start oder im Menü ausgelassen \d+; repariert Bild \d+, Ton \d+$/.test(last), [rows, last]);
    await t.do(() => Store.write('last', { app: 'Alt', when: 1 })); const [old] = await page(); t.expect('… and it opens whatever is stored there', old === 250, old);
  },
  // In the Wi-Fi at 2.4 GHz less data hardly helps. So the app names that, and doesn't offer it
  async slowBand(t) {
    const evening = async mhz => {
      await t.do(mhz => { Settings.set('mbits', 150); Store.write('enough', 0); Log.lines.length = 0; window.webapis = Object.assign(window.webapis || {}, { network: { getActiveConnectionType: () => 1, getWiFiFrequency: () => mhz, getWiFiSignalStrengthLevel: () => 4 } }); }, mhz); await t.do(() => { void home(); }); await t.play(); await t.wait(1200); const noted = await t.do(() => Log.lines.map(one => one[1]).filter(one => /^WLAN/.test(one)).join());
      await t.do(() => { Play.now.stream.seconds = 1800; Play.now.stream.picture.sum.lost = 1000; void Play.now.leave(); }); await t.until(() => !Play.now); await t.wait(700); const words = await t.do(() => (document.querySelector('.box') || { innerText: sim.toast() }).innerText.replace(/\s+/g, ' ')); if (/senken/.test(words)) await press(t, 'So lassen'); await t.wait(200); return [noted, words];
    };
    const slow = await evening(2437), fast = await evening(5500), none = await evening(0);
    t.expect('lost pictures at 2.4 GHz: the app names the other network, and offers no smaller rate', slow[0] === 'WLAN: 2437 MHz, Empfang 4 von 5' && /im langsamen WLAN mit 2,4 GHz\. Verbinde ihn mit dem 5-GHz-Netz\./.test(slow[1]) && !/senken/.test(slow[1]), slow);
    t.expect('… at 5 GHz, and if the TV doesn\'t tell it, everything is as before', fast[0] === 'WLAN: 5500 MHz, Empfang 4 von 5' && [fast, none].every(one => /Meist liegt das am WLAN\./.test(one[1]) && /Auf \d+ Mbit\/s senken/.test(one[1])) && !none[0], [fast, none]);
  },
};
const names = process.argv.slice(2);
require('./run.js').main(cases, names.length ? names : Object.keys(cases).filter(name => name !== 'frozen'));
