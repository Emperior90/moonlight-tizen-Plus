// What the app says in the seven minutes after the order to switch off, with somebody who goes somewhere else and comes back. Made-up clock
const { open } = require('./fuzz.js'), { plan } = require('./plan.js'), fs = require('fs');
const world = fs.readFileSync(__dirname + '/world.js', 'utf8'), user = fs.readFileSync(__dirname + '/user.js', 'utf8');
const one = async (at, seed, show) => {
  const { conf } = plan(seed, 0, 'flow'); delete conf.flow; conf.style = '';
  Object.assign(conf.pcs[0], { up: true, refuses: false, knows: true, launchMs: 60, infoMs: 8, quitMs: 50, launchOdd: [], game: 0, wakes: conf.pcs[0].wakes || 15000, moves: '', settles: 0, mac: '00:11:22:33:44:50' }); conf.pcs.length = 1; if (!conf.pcs[0].apps.some(a => a.name === 'Desktop')) conf.pcs[0].apps[0].name = 'Desktop'; if (conf.pcs[0].apps.length < 2) conf.pcs[0].apps.push({ id: 199, name: 'Hades', hdr: true }); conf.stream = { arrangedMs: 40 };
  Object.assign(conf.tv, { own: '192.168.1.5', refusesAtOnce: [], refusesPictures: [], playerRejects: 0, playerNever: 0, openMs: 30, most: 8, noIdb: false, fullIdb: false });
  conf.storage = { pcs: JSON.stringify([{ id: conf.pcs[0].id, name: conf.pcs[0].name, ip: conf.pcs[0].ip, mac: conf.pcs[0].mac, http: 47989, https: 47984, certificate: 'c' + conf.pcs[0].id, identity: { certificate: 'c', key: 'k' }, apps: conf.pcs[0].apps }]) };
  const context = await at.browser.newContext({ viewport: { width: 1920, height: 1080 } }), page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message + ' ' + (e.stack || '').split('\n').slice(0, 8).join(' < ')));
  await page.addInitScript({ content: `window.CONF = ${JSON.stringify(conf)}; window.TRACE = false;\n${world}` }); await page.goto(at.url); await page.addScriptTag({ content: user });
  const r = await page.evaluate(async seed => {
    let n = seed * 31 + 7; const rnd = () => { n = n + 0x6d2b79f5 | 0; let t = Math.imul(n ^ n >>> 15, 1 | n); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, pick = l => l[Math.floor(rnd() * l.length)];
    const { clock, note } = sim, p = sim.pcs[0], faults = [], bad = (what, more) => { if (!faults.some(f => f[0] === what)) faults.push([what, more, Math.round(clock.t)]); note('!!! ' + what); };
    const press = re => { const b = UI.top && [...UI.top.root.querySelectorAll('.choice')].find(b => re.test(b.innerText.trim())); if (b) UI.select(b), b.press(); return !!b; };
    const until = async (f, ms) => { for (const end = clock.t + ms; clock.t < end; await sim.run(50)) if (f()) return true; return false; };
    await sim.run(4000);
    if (!document.querySelector('.tile')) return { faults: [['no tile']], log: sim.log };
    const kindOf = rnd() < 0.8 ? 'Ausschalten' : 'Neu starten', stays = rnd() < 0.12, fromHome = rnd() < 0.5;
    if (fromHome) { press(/^PC ausschalten/); await sim.run(500); press(new RegExp('^' + kindOf)); }
    else { document.querySelector('.tile').press(); await until(() => sim.kind() === 'stream', 20000); await sim.run(2000); Play.now.openMenu('power'); await sim.run(400); press(new RegExp('^' + kindOf)); }
    if (!await until(() => sim.commands.some(c => c.kind === 'shutdown'), 40000)) return { faults: [['no command', sim.kind()]], log: sim.log };
    const T0 = clock.t; let wentOff = 0, upSince = 0, stoppedAt = 0;
    const down = 90000 + 2000 + rnd() * 14000;
    setTimeout(() => { if (stays) return; sim.goesDown(p); wentOff = clock.t; if (kindOf === 'Neu starten') setTimeout(() => { if (!p.up) p.up = true, note('* up again'), p.signedAt = clock.t + 9000; }, 15000 + rnd() * 40000); }, down);
    let toastSeen = null;
    const look = () => {
      sim.check('later');
      const toast = document.querySelector('.toast'), since = clock.t - T0;
      if (toast && toast !== toastSeen) { toastSeen = toast; if (/ist nicht ausgegangen/.test(toast.innerText) && (wentOff && !look.byHand || !p.up)) bad('toast "ist nicht ausgegangen", and it went off', [Math.round(since / 1000), 'off at', Math.round((wentOff - T0) / 1000), 'up', p.up]); }
      if (sim.kind() !== 'home' || sim.hidden || Play.now) return void (look.home = clock.t);
      if (clock.t - (look.home || 0) < 15000 || clock.t - (look.changed || 0) < 15000) return;
      const { line } = sim.words(), says = /schläft/.test(line) ? 'asleep' : /geht (vielleicht )?gerade aus/.test(line) ? 'goes off' : /startet (vielleicht )?gerade neu/.test(line) ? 'restarts' : /Sunshine läuft dort nicht/.test(line) ? 'refused' : 'on';
      if (says === 'asleep' && p.up) bad('line: asleep, and it is on', [line, Math.round(since / 1000)]);
      if (says === 'on' && !p.up) bad('line: on, and it is off', [line, Math.round(since / 1000)]);
      if (says === 'goes off' && (since > 135000 || wentOff && p.up && clock.t - look.upAt > 15000)) bad('line: goes off, and that is over', [line, Math.round(since / 1000), 'up', p.up, 'went off', Math.round((wentOff - T0) / 1000)]);
      if (says === 'restarts' && since > 135000) bad('line: restarts, and that is over', [line, Math.round(since / 1000)]);
    };
    let wasUp = p.up; const watch = setInterval(() => { if (p.up !== wasUp) wasUp = p.up, look.changed = clock.t, p.up && (look.upAt = clock.t); look(); }, 250);
    const go = async () => { sim.hide(false); for (let i = 0; i < 12 && (sim.kind() !== 'home' || Play.now); i++) { if (sim.kind() === 'stream') { await sim.run(1000); Play.now && !Play.now.sending && Play.now.leave(); await sim.run(1500); } else { await sim.key(10009); await sim.run(500); } } };
    while (clock.t - T0 < 420000) {
      const what = pick(['settings', 'settings', 'hide', 'hide', 'home', 'wakeSettings', 'wakeHome', 'ok', 'byHand', 'log', 'wait', 'power']); note('~ ' + what, Math.round((clock.t - T0) / 1000));
      if (what === 'settings') { await go(); settings(pick(['pc', 'test', 'picture'])); }
      if (what === 'log') { await go(); logScreen(); }
      if (what === 'hide') sim.hide(!sim.hidden);
      if (what === 'home') await go();
      if (what === 'wakeSettings') { await go(); settings('pc'); await sim.run(300); void pcMenu(Pcs.active); await sim.run(500); press(/^Wecken/); await sim.run(300); }
      if (what === 'wakeHome') { await go(); await sim.run(pick([300, 3000, 12000])); press(/^PC wecken/); }
      if (what === 'power') { await go(); await sim.run(pick([300, 3000, 12000])); press(/^PC ausschalten/); await sim.run(500); await sim.key(10009); await sim.run(300); }
      if (what === 'ok') { await go(); await sim.run(pick([300, 3000, 12000])); const tile = document.querySelector('.tile'); if (tile) tile.press(); await sim.run(pick([600, 3000, 30000])); }
      if (what === 'byHand' && wentOff && !p.up) p.up = look.byHand = true, note('* switched on by hand');  // nobody can tell the app
      await sim.run(pick([500, 2000, 9000, 16000, 25000, 40000, 70000]));
    }
    await go(); await sim.run(20000); clearInterval(watch);
    return { faults: faults.concat(sim.faults.map(f => [f.what, f.text])), log: sim.log, lines: Log.lines, T0 };
  }, seed).catch(e => ({ faults: [['run failed ' + e.message.slice(0, 300)]], log: [] }));
  for (const e of errors) r.faults.push(['page error ' + e]);
  await context.close(); return r;
};
(async () => {
  const [from, count, show] = [+process.argv[2], +process.argv[3], process.argv[4]], at = await open(), kinds = new Map(), begun = Date.now(); let n = 0;
  for (let seed = from; seed < from + count && Date.now() - begun < (+process.env.TIME || 80000); seed++) {
    const r = await one(at, seed); n++;
    for (const [what, more] of r.faults) { const k = String(what).replace(/\d+/g, '#').slice(0, 120); (kinds.get(k) || kinds.set(k, []).get(k)).push([seed, JSON.stringify(more)]); }
    if (show) { console.log(r.log.map(([t, x]) => [t, x]).concat((r.lines || []).map(([t, x]) => [t, '      LOG ' + x])).sort((a, b) => a[0] - b[0]).filter(([t]) => t > r.T0 - 9000).map(([t, x]) => ((t - r.T0) / 1000).toFixed(1).padStart(7) + ' ' + String(x).slice(0, 170)).filter(l => !/picture asked/.test(l)).join('\n')); console.log(JSON.stringify(r.faults).slice(0, 900)); }
  }
  console.log(n + ' runs'); for (const [k, list] of kinds) console.log(`${list.length}x ${k}\n     ${list.slice(0, 8).map(l => l[0]).join(' ')}\n     ${(list[0][1] || '').slice(0, 400)}`);
  await at.close();
})();
