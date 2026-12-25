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
const like400 = t => t.do(() => { sim.host = (task, { resume }) => task === 'launch' && !resume && sim.info.game ? [30, 0, 'pc-400', 'An app is already running on this host'] : null; });
const press = (t, name) => t.do(name => { [...document.querySelectorAll('.choice')].find(one => one.innerText.trim() === name).press(); }, name);
// Until nothing moves any more
const still = async t => { while (await t.do(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(document.getAnimations().some(a => a.playState === 'running'))))))); };
// The start screen with these games, and which one it shows: its slice, the words beside it and the line between them belong together
const games = (t, names, running) => t.do(({ names, running }) => { Pcs.active.apps = names.map((name, i) => ({ id: 20 + i, name, hdr: true })); sim.info.game = running ? 20 + names.indexOf(running) : 0; return App.watching(); }, { names, running }).then(() => still(t));
const shows = t => t.do(() => {
  const words = e => e.textContent.trim().replace(/\s+/g, ' '), on = document.querySelector('.choice.on'), wide = document.querySelector('.tile.wide'), edge = document.querySelector('.edge').getBoundingClientRect(), name = words(wide.querySelector('.name'));
  return { at: words(on.matches('.tile') ? on.querySelector('.name') : on), game: name, go: words(document.querySelector('.about .go')), line: words(document.querySelector('.state')),
    fits: words(document.querySelector('.about h1')) === name && Math.abs(edge.left + 14 - wide.getBoundingClientRect().left) < 2 && /255, 98, 0/.test(getComputedStyle(document.querySelector('.edge')).backgroundColor) === on.matches('.tile') };
});
// The share of light dots at the place of an element: something else may lie over it
const light = async (t, selector) => {
  const clip = await t.do(selector => { const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect(); return { x, y, width, height }; }, selector), shot = (await t.page.screenshot({ clip })).toString('base64');
  return t.do(async shot => { const image = new Image(); image.src = 'data:image/png;base64,' + shot; await image.decode(); const c = document.createElement('canvas'); c.width = image.width; c.height = image.height; const b = c.getContext('2d'); b.drawImage(image, 0, 0); const dots = b.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < dots.length; i += 4) n += dots[i] > 150; return n * 4 / dots.length; }, shot);
};
// The page for a typed address, whose PC the page itself can't read
const typed = async (t, how) => {
  await t.wait(700);
  await t.do(how => {
    Pcs.all = []; App.ownAddress = () => '192.168.1.5'; window.fetch = () => Promise.reject(new TypeError('Failed to fetch')); window.pairs = [];
    const real = App.host.ask.bind(App.host); App.host.ask = (task, more) => (task === 'pair' && pairs.push(more.pin), real(task, more));
    sim.host = task => (task === 'info' ? (how ? [600, 0, how] : [1500, { id: 'new', name: 'Rechner', https: 47984 }]) : task === 'pair' ? [60000, 0, 'silent'] : null);
    welcome();
  }, how);
  await t.wait(200); await press(t, 'Adresse selbst eingeben'); await t.wait(100); await t.do(() => { document.querySelector('.field').value = '192.168.1.20'; });
};
const cases = {
  async formatFirst(t) {
    await like400(t); await t.do(() => { sim.tv.refuse = 'av01'; }); await t.play();
    const there = await t.until(() => document.body.classList.contains('streaming'), 9000);
    t.expect('refused from the first picture on: HEVC within nine seconds', there && await tracks(t) === 'av01.0.13M.10 hev1.2', [there, await tracks(t)]);
    t.expect('… and the second start goes back into the running game', await starts(t) === 'launch resume', await starts(t));
  },
  async formatAll(t) {
    await like400(t); await t.do(() => { sim.tv.refuse = true; }); await t.play();
    const said = await t.until(() => /nimmt dieses Bildformat nicht an/.test(document.body.innerText), 42000);
    t.expect('refuses everything: all five formats, then the right words', said && (await tracks(t)).split(' ').length === 5, [said, await tracks(t)]);
  },
  async fullPlayer(t) {
    await t.do(() => { sim.tv.refuse = 'full'; }); await t.play();
    const said = await t.until(() => /Videoplayer des Fernsehers hat abgebrochen/.test(document.body.innerText), 16000);
    t.expect('a player whose buffer stays full: the same format again, then the words about the player', said && !/hev1|avc1/.test(await tracks(t)), [said, await tracks(t)]);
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
  async cancelAfterBreak(t) {
    await t.play(); await t.wait(800); await t.do(() => { Play.now.openMenu('power'); }); await t.wait(200);
    await t.key('ArrowDown'); await t.wait(100); await t.key('Enter'); await t.wait(1200);
    await t.do(() => sim.say({ kind: 'end', reason: 'gone', code: 0 }));
    const counts = await t.until(() => /wird in/.test(sim.notice())); await t.wait(300); await t.back(); await t.wait(1500);
    t.expect('switching off called off after a break: the game stays', counts && await t.do(() => sim.info.game) === 8 && /Der PC bleibt an/.test(await t.toast()), [counts, await t.do(() => sim.info.game), await t.toast()]);
  },
  async cancelErrand(t) {
    await t.wait(900); await t.do(() => { sim.info.game = 0; void home.begin(Pcs.active.apps[1], 'shutdown'); });
    const counts = await t.until(() => /wird in/.test(sim.notice())); await t.wait(300); await t.back(); await t.wait(1500);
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
    const done = await t.until(() => /ist beendet/.test(sim.toast()) || /antwortet nicht/.test(sim.toast()), 30000);
    t.expect('ending a game that takes 23 s from the start screen', done && /ist beendet/.test(await t.toast()), await t.toast());
  },
  async hangingWorker(t) {
    await t.wait(900); await t.do(() => { LIMITS.quit = 1500; sim.host = task => task === 'quit' && [60000, 0, 'silent']; window.said = []; for (const name of ['quit', 'info']) App.host.ask(name, { pc: Pcs.active }).then(() => said.push(name + ' done'), e => said.push(name + ' ' + e.reason)); });
    await t.wait(2300); await t.do(() => { sim.host = null; App.host.ask('info', { pc: Pcs.active }).then(() => said.push('next done'), e => said.push('next ' + e.reason)); }); await t.wait(500);
    t.expect('a worker that hangs is replaced after its limit', (await t.do(() => said)).join() === 'quit silent,info silent,next done', await t.do(() => said));
  },
  async restartHeading(t) {
    await t.play(); await t.wait(800); await t.do(() => { sim.host = task => task === 'quit' && [2500, true]; Play.now.openMenu('power'); }); await t.wait(300);
    await t.key('ArrowDown'); await t.wait(100); await t.key('ArrowDown'); await t.wait(100); await t.key('Enter');
    const ends = await t.until(() => /wird beendet/.test(document.body.innerText), 9000), { text } = await t.screen();
    t.expect('"Neu starten": the heading says so to the end', ends && /PC neu starten/.test(text), text);
  },
  async sky(t) {
    await t.wait(1200);
    await t.do(() => { const c = document.createElement('canvas'); c.width = 60; c.height = 80; const b = c.getContext('2d'); b.fillStyle = '#e0a040'; b.fillRect(0, 0, 60, 80); const url = c.toDataURL(), c2 = c.getContext('2d'); c2.fillStyle = '#2060c0'; c2.fillRect(0, 0, 60, 80); const other = c.toDataURL(); window.urls = [url, other]; Pcs.active.apps.forEach((a, i) => { Pictures.urls.set(Pcs.active.id + '/' + a.id, urls[i]); App.pictureCame(a, urls[i]); }); });
    await t.wait(2500); await t.do(() => { window.op = []; (function step() { op.push(+(+getComputedStyle(document.querySelector('.sky')).opacity).toFixed(2)); requestAnimationFrame(step); })(); });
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
    const first = await shows(t), across = await way('Right Right Right Right Right Left Left'), down = await way('Down Down Right Right Right Right Left Up'), back = await way('Left Left Left Down Up');
    t.expect('the running game is the first one, and OK goes back into it', first.at === 'Zwei' && first.fits && first.go === 'Weiterspielen' && /Läuft gerade/.test(first.line), first);
    t.expect('left and right go through the games, sorted by their numbers', across[0] === 'Drei > Eins > Spiel 2 > Spiel 10 > Spiel 10 > Spiel 2 > Eins' && across[1], across);
    t.expect('… down to the ways at the bottom, and up again to the same game', /^Spiel beenden > Spiel beenden > (\S.*) > PC ausschalten > Einstellungen > Einstellungen > PC ausschalten > Eins$/.test(down[0]) && down[1], down);
    t.expect('… and from the first game', back[0] === 'Drei > Zwei > Zwei > Spiel beenden > Zwei' && back[1], back);
    // The game ends at the PC while its button is chosen: the button goes, and the keys still have a place
    await t.key('ArrowRight'); await t.key('ArrowDown'); await t.do(() => { sim.info.game = 0; return App.watching(); }); await still(t); const after = await shows(t);
    t.expect('the running game ends while the button for that is chosen: the chosen game stays', after.at === 'Drei' && after.game === 'Drei' && after.fits && after.go === 'Starten', after);
    // The PC has a new game that comes first in the list, while the keys are at the bottom
    await t.key('ArrowDown'); await t.key('ArrowRight'); await t.do(() => { Pcs.active.apps = [{ id: 40, name: 'Aal', hdr: true }, ...Pcs.active.apps]; return App.watching(); }); await still(t); const later = await shows(t);
    t.expect('the list changes while something else has the keys: the same game is still shown', later.at === 'PC ausschalten' && later.game === 'Drei' && later.fits, later);
    await t.do(() => { sim.info.up = false; }); await t.until(() => /PC wecken/.test(document.querySelector('.bar').innerText), 20000); const asleep = await shows(t);
    t.expect('the PC falls asleep: the same button wakes it, and OK on the game wakes and starts', asleep.at === 'PC wecken' && asleep.go === 'Wecken und starten' && /schläft/.test(asleep.line), asleep);
    await t.do(() => { Pcs.active.apps = Pcs.active.apps.filter(app => app.name !== 'Drei'); return App.watching(); }); await still(t); await t.key('ArrowUp'); await still(t); const gone = await shows(t);
    t.expect('the chosen game is gone from the list: another one takes its place', gone.game && gone.game !== 'Drei' && gone.fits && gone.at === gone.game, gone);
  },
  // Many quick presses, and a held key: what is shown at the end is what is chosen
  async startQuick(t) {
    await t.wait(900); await games(t, Array.from({ length: 14 }, (_, i) => 'Spiel ' + (i + 1)));
    for (const k of 'Right Right Right Right Left Right Right Left Left Right Right Right Right Left'.split(' ')) await t.key('Arrow' + k), await t.wait(25);
    await still(t); const quick = await shows(t); t.expect('fourteen presses within half a second', quick.at === 'Spiel 7' && quick.game === 'Spiel 7' && quick.fits, quick);
    for (let i = 0; i < 12; i++) await t.page.keyboard.down('ArrowRight'), await t.wait(100); await t.page.keyboard.up('ArrowRight');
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
  // The PC no longer knows this TV, or another one answers at its address: OK mends that instead of failing to start a game
  async lost(t) {
    await t.wait(900); const as = (id, trouble) => t.do(({ id, trouble }) => { sim.host = task => (task === 'info' ? [10, { id, name: 'PC', mac: '', https: 47984, game: 0, paired: false, trouble }] : task === 'pair' ? [60000, 0, 'silent'] : null); return App.watching(); }, { id, trouble });
    await as('x', 'unknown-here'); await still(t); const one = await shows(t);
    t.expect('the PC doesn’t know this TV any more: OK pairs', one.go === 'Neu koppeln' && /kennt diesen Fernseher nicht/.test(one.line) && one.fits, one);
    await t.key('Enter'); await t.wait(400); t.expect('… and the number for it comes', await t.until(() => document.querySelector('.pin') && /^\s*\d\s*\d\s*\d\s*\d\s*$/.test(document.querySelector('.pin').innerText), 3000), await t.screen());
    await t.back(); await t.wait(400); await as('y', 'other-pc'); await still(t); const two = await shows(t); await t.key('Enter'); await t.wait(400); const { text } = await t.screen();
    t.expect('another PC answers at its address: OK searches', two.go === 'PC suchen' && /antwortet ein anderer PC/.test(two.line) && /PC hinzufügen/.test(text), [two, text]);
  },
  // Sunshine sends a tiny grey picture if it has none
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
  async welcomeWords(t) {
    await t.wait(900); const seen = [];
    for (const n of [0, 1, 2]) {
      await t.do(n => { Pcs.all = []; App.ownAddress = () => '192.168.1.5'; searchNetwork = async (own, found) => { for (let i = 0; i < n; i++) found({ id: 'pc' + i, name: 'RECHNER ' + i, ip: '192.168.1.2' + i }); }; welcome(); }, n); await t.wait(100); await still(t);
      seen.push([n, +(await light(t, '.about h1')).toFixed(3), +(await light(t, '.about p')).toFixed(3), n ? +(await light(t, '.found .name')).toFixed(3) : 1, await t.do(() => document.querySelector('.about p').innerText)]);
    }
    t.expect('the words of the welcome screen are to be seen', seen.every(one => one[1] > 0.1 && one[2] > 0.02 && one[3] > 0.02) && /keinen PC gefunden/.test(seen[0][4]) && /Diesen PC/.test(seen[1][4]) && /Diese PCs/.test(seen[2][4]), seen);
    const at = () => t.do(() => document.querySelector('.choice.on').innerText.trim().replace(/\s+/g, ' ')), way = [await at()];
    for (const k of 'Right Down Up'.split(' ')) await t.key('Arrow' + k), await t.wait(80), way.push(await at());
    t.expect('… and the keys reach every PC and the ways at the bottom', /^RECHNER 0/.test(way[0]) && /^RECHNER 1/.test(way[1]) && !/RECHNER/.test(way[2]) && /RECHNER/.test(way[3]), way);
  },
  async averages(t) {
    const g = await t.do(() => {
      const one = (seconds, host, most, mbits) => { const frames = 60 * seconds; return withMeans({ seconds, shown: frames, dropped: 1, fps: 60, bitrate: 150000, picture: { frames, lost: 0, refused: 0, kilobytes: mbits * seconds * 1000 / 8.192, arriveBytes: 270e6 / 8, arriveUs: 1e6, hostTenths: host * 10 * frames, hostFrames: frames, hostMax: most * 10, holdUs: 2000 * frames, appendUs: 100 * frames, appendMaxUs: most * 100, waitUs: seconds, beats: 5 }, sound: { dry: 1, workUs: 7, appendUs: 1, leadUs: seconds, appendMaxUs: seconds } }); };
      const a = one(7200, 4, 9, 140), b = one(70, 14, 30, 6), kept = JSON.stringify(a), sum = addUp(a, b); return { sum, whole: JSON.stringify(a) === kept, words: verdict(sum)[0] };
    });
    const s = g.sum, near = (x, y) => Math.abs(x - y) < 0.02;
    t.expect('two streams of one game: the averages are those of the whole game', s.seconds === 7270 && s.shown === 436200 && s.dropped === 2 && near(s.hostMs, (7200 * 4 + 70 * 14) / 7270) && s.hostMaxMs === 30 && near(s.mbits, (7200 * 140 + 70 * 6) / 7270) && near(s.holdMs, 2) && near(s.speed, 270) && s.picture.waitUs === 70 && s.sound.leadUs === 70 && s.sound.appendMaxUs === 7200 && s.picture.beats === 10 && s.sound.dry === 2 && g.whole && /Kein Bild/.test(g.words), g);
  },
  async messageKept(t) {
    await t.play(); await t.wait(1200);
    await t.do(() => { const real = Stream.prototype.summary; Stream.prototype.summary = function () { const s = real.call(this); s.seconds = 900; s.picture = Object.assign({}, s.picture, { frames: 54000, lost: 400 }); return s; }; sim.info.game = 0; sim.say({ kind: 'end', reason: 'pc', code: 0x80030023 }); });
    const asked = await t.until(() => /weniger Datenmenge passiert/.test(document.body.innerText), 4000), { text } = await t.screen();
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
    t.expect('left, and the PC has fallen asleep: a wake signal goes out', await t.until(() => /wird geweckt/.test(document.body.innerText) && sim.log.some(l => /ask wake/.test(l)), 5000), (await t.screen()).text);
  },
  // A healthy PC that takes its time: the start that was left is still heard, so the next one waits as long as the PC holds it
  async slowStartLeft(t) {
    await t.do(() => { sim.host = (task, { app }) => { if (task !== 'launch' || sim.later) return null; sim.later = true; return [3000, { key: [1], url: 'rtsp://1.2.3.4:48010' }]; }; });
    await t.play(); await t.wait(1000); const before = await t.do(() => sim.made.filter(l => /^host/.test(l)).length); await t.back(); await t.wait(3500);
    const held = await t.do(() => Pcs.active.heldUntil - Date.now()), workers = await t.do(() => sim.made.filter(l => /^host/.test(l)).length);
    t.expect('a start that was left and answered later: the PC\'s ten seconds count', held > 8000 && held <= 11000 && workers === before + 1, [held, before, workers]);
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
  async leftBusy(t) {
    await t.do(() => { sim.launchMs = 11000; window.heard = []; setInterval(() => { const text = document.body.innerText; if (/schläft|weckt/.test(text)) heard.push(Math.round(performance.now())); }, 50); });
    await t.play(); await t.wait(1500); await t.back(); await t.wait(8000); const early = await t.do(() => heard.length);
    t.expect('a slow start is left: nobody says that the PC sleeps', !early, [early, (await t.screen()).text]);
    t.expect('… and once the game runs the start screen knows it', await t.until(() => /Läuft gerade am PC/.test(document.body.innerText), 6000), (await t.screen()).text);
  },
  async addressTwice(t) {
    await typed(t); await t.do(() => { void document.querySelector('.field').done(); }); await t.wait(400); await press(t, 'Verbinden'); await t.wait(3500);
    const shown = await t.do(() => (document.querySelector('.pin') || {}).innerText), pairs = await t.do(() => window.pairs);
    t.expect('typed address, "Fertig" and then "Verbinden": one pairing, and its PIN is on the screen', pairs.length === 1 && pairs[0] === shown, [pairs, shown]);
  },
  async addressBack(t) {
    await typed(t); await press(t, 'Verbinden'); await t.wait(400); await press(t, 'Zurück'); await t.wait(3000);
    t.expect('typed address, and "Zurück" while it asks: no pairing appears', !(await t.do(() => window.pairs)).length && !await t.do(() => !!document.querySelector('.pin')), [await t.do(() => window.pairs), (await t.screen()).text]);
  },
  async addressWrong(t) {
    await typed(t, 'silent'); await press(t, 'Verbinden'); await t.until(() => /antwortet kein Sunshine/.test(document.body.innerText), 5000); await t.do(() => { sim.host = task => (task === 'info' ? [50, { id: 'new', name: 'Rechner', https: 47984 }] : task === 'pair' ? [60000, 0, 'silent'] : null); });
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
    await t.until(() => /wird in/.test(sim.notice())); await t.wait(1300); await t.do(() => { sim.launchMs = 3000; sim.say({ kind: 'end', reason: 'gone', code: 0 }); }); await t.wait(1200);
    const { text } = await t.screen(); await t.back(); await t.wait(1000);
    t.expect('a break while the PC is to go off: no word of a game that goes on', /bricht ab/.test(text) && !/läuft das Spiel weiter/.test(text), [text, await t.do(() => sim.info.game)]);
  },
  async errandAsleep(t) {
    await t.wait(1200); await t.do(() => { sim.info.up = false; void home.begin(Pcs.active.apps[1], 'shutdown'); });
    await t.until(() => /wird geweckt/.test(document.body.innerText), 8000); await t.wait(500); await t.back();
    const told = await t.until(() => /Abgebrochen/.test((document.querySelector('.toast') || {}).innerText), 2000);
    t.expect('switching off called off while the PC sleeps: nobody says that it stays on', told && !/bleibt an/.test(await t.toast()), await t.toast());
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
    await crash(() => { sim.tv.refuse = true; }, () => /Erstes Paket/.test(Log.lines.map(l => l[1]).join()), 'Erstes Paket');
    await crash(() => {}, () => /Erstes Bild/.test(Log.lines.map(l => l[1]).join()), 'Erstes Bild', 'mitten im Spiel');
    await t.do(() => logScreen()); await t.wait(100);
    t.expect('… with its times', await t.do(() => { const rows = [...document.querySelectorAll('.log b')].map(b => b.innerText); return /^v \d+,\d$/.test(rows[0]) && /^\d+,\d$/.test(rows[rows.length - 1]); }));
    t.expect('nothing is written over it before it is read', await t.do(() => { const kept = localStorage.getItem('log'), before = Log.before; Log.before = undefined; Log.keep(); Log.before = before; return localStorage.getItem('log') === kept; }));
  },
  async withoutPc(t) {
    const words = () => t.do(() => document.body.innerText.replace(/\s+/g, ' ')), press = name => t.do(name => { [...document.querySelectorAll('.choice')].find(one => one.innerText.trim() === name).press(); }, name);
    await t.wait(600); await t.do(() => { Pcs.all = []; App.ownAddress = () => '192.168.1.5'; window.fetch = () => Promise.reject(new TypeError('Failed to fetch')); welcome(); }); await t.wait(300);
    t.expect('the search tells how long it took', await t.do(() => /^Suche im Heimnetz: 0 PC nach 0,\d s$/.test(Log.lines[Log.lines.length - 1][1])), await t.do(() => Log.lines.slice(-2)));
    await press('Diagnose'); await t.wait(200); const there = await words();
    await press('Protokoll zeigen'); await t.wait(200); const log = await t.do(() => !!document.querySelector('.log')); await t.back(); await t.wait(200); const again = await words(); await t.back(); await t.wait(200);
    t.expect('without a PC a button leads to the check and to the log, and "back" to the start', /Fernseher prüfen/.test(there) && log && /Fernseher prüfen/.test(again) && /Willkommen/.test(await words()), [there, log, again, await words()]);
    const typed = async () => { await press('Adresse selbst eingeben'); await t.wait(100); await t.do(() => { document.querySelector('.field').value = '192.168.1.20'; }); await press('Verbinden'); await t.wait(500); };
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
  async blackPicture(t) {
    await t.do(() => { sim.tv.black = true; }); await t.play(); await t.wait(3000); await t.do(() => { void Play.now.leave(); }); await t.wait(1200);
    const line = await t.do(() => (Log.lines.map(l => l[1]).find(l => /^Bilanz/.test(l)) || '')), n = (/Pakete für das Bild (\d+), für den Ton (\d+); Bilder übergeben (\d+), .* zeigte (\d+) /.exec(line) || []).slice(1).map(Number);
    t.expect('a black picture shows in the balance', n[0] > 5000 && n[1] > 100 && n[2] > 50 && n[3] === 0 && line.length < 300, line);
    await t.do(() => settings('last')); await t.wait(200); const table = await t.do(() => document.querySelector('.facts').innerText);
    t.expect('… and in the last game, next to the reserve of the sound', /angekommen, 0 gezeigt, 0 verloren/.test(table) && /Reserve 25 ms/.test(table) && await t.do(() => Log.lines.some(l => /Reserve 25 ms$/.test(l[1]))), table);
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
    await t.do(() => { pad(); }); const still = await run();
    t.expect('the check says when it is done, and names a controller that the TV lists but that never moved', /Fertig: Jetzt fotografieren$/.test(still.trim()) && /Controller: keiner, der sich bewegt hat \(der Fernseher nennt: Xbox Wireless Controller\)\. Drücke/.test(still), still);
    await t.do(() => { pads[0] = null; }); const none = await run(); t.expect('… and says so if there is none', /Controller: keiner\. Drücke/.test(none), none);
    await t.do(() => { pad(); pads[0].axes = [0.12, 0, 0, 0]; }); await t.wait(300); await t.do(() => { pad(0); pads[0].axes = [0.12, 0, 0, 0]; }); await t.wait(300); await t.do(() => { pad(); });
    t.expect('the log has the values at rest', await t.do(() => Log.lines.some(l => /in Ruhe 0 0 \d{4} 0 0 0$/.test(l[1]))), await t.do(() => Log.lines.filter(l => /Controller/.test(l[1]))));
  },
  // Alone, because it stops every page of this browser
  async frozen(t) {
    const state = () => t.do(() => ({ last: JSON.parse(localStorage.getItem('last')).seconds, played: Pcs.active.played.Desktop.seconds }));
    await t.play(); await t.wait(4000); await t.do(() => sim.hide(true)); await t.wait(300); const before = await state(), pids = mine();
    pids.forEach(p => process.kill(p, 'SIGSTOP')); await new Promise(d => setTimeout(d, 13000)); pids.forEach(p => process.kill(p, 'SIGCONT'));
    await t.wait(400); await t.do(() => sim.hide(false)); await t.wait(2500); const back = await state();
    t.expect('the time that the TV put the app to sleep isn\'t played time', before.last >= 3 && before.last <= 7 && before.played === before.last && back.last <= before.last + 2 && back.played === back.last && (await t.screen()).streaming, [before, back, await t.screen()]);
  },
};
const names = process.argv.slice(2);
require('./run.js').main(cases, names.length ? names : Object.keys(cases).filter(name => name !== 'frozen'));
