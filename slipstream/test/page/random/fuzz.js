// Somebody uses the app at random: remote, controller, mouse, hiding it, a PC and a network with every kind of trouble. The clock is a
// made-up one, so an hour takes a few seconds. What must never happen is written in user.js. Needs what cases.js needs; [APP=web folder]
// node fuzz.js FROM COUNT [STEPS] [STYLE]     many random runs; prints every kind of fault once with the numbers of its runs
// node fuzz.js show SEED [STEPS] [STYLE]      one run, with everything that happened
// node fuzz.js cut SEED [STEPS] [STYLE] WORDS the shortest list of steps that still gives a fault with these words
// STYLE: first = not paired yet, again = the TV kills the app in the middle and somebody starts it again, game = mostly during a game,
// flow = one way through the app with trouble at any moment, rest = evenings with a game that rests, hammer = somebody goes on hammering on
// OK when a game is over. TIME=ms ends early, WIDE=n runs side by side, LAST=n lines of `show`,
// COVER=file writes down which parts of the app none of the runs reached
const { chromium } = require('playwright-core'), http = require('http'), fs = require('fs'), path = require('path'), { plan } = require('./plan.js');
const web = process.env.APP || path.join(__dirname, '../../../web');
const world = fs.readFileSync(__dirname + '/world.js', 'utf8'), user = fs.readFileSync(__dirname + '/user.js', 'utf8');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
exports.open = async () => {
  const server = http.createServer((q, r) => { const f = path.join(web, q.url.slice(1).split('?')[0] || 'index.html'); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404), r.end();
    r.writeHead(200, { 'content-type': types[path.extname(f)] || 'x/y', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cache-control': 'max-age=1000' }); r.end(fs.readFileSync(f)); }).listen(0, '127.0.0.1');
  await new Promise(d => server.on('listening', d));
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
  return { browser, url: `http://127.0.0.1:${server.address().port}/index.html`, close: async () => { await browser.close(); server.close(); } };
};
exports.run = async (at, { conf, steps }, { finish = true, trace = false, after } = {}) => {
  const context = await at.browser.newContext({ viewport: { width: 1920, height: 1080 } }), page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message + ' ' + (e.stack || '').split('\n').slice(1, 4).join(' ')));
  try {
    if (process.env.COVER) await page.coverage.startJSCoverage({ resetOnNavigation: false });
    await page.addInitScript({ content: `window.CONF = ${JSON.stringify(conf)}; window.TRACE = ${trace};\n${world}` });
    await page.goto(at.url);
    await page.addScriptTag({ content: user });
    let limit; const result = await Promise.race([page.evaluate(async ([steps, finish]) => {
      if (CONF.wanted) { await sim.run(CONF.tv.idbMs < 0 || CONF.tv.noIdb ? 0 : 1500 + (CONF.tv.idbMs || 0)); if (!(CONF.tv.idbMs < 0 || CONF.tv.noIdb || CONF.tv.fullIdb)) sim.compare(CONF.wanted); }
      CONF.flow ? await sim.flow() : await sim.play(steps); const killed = CONF.keepsOld ? await sim.killed(CONF.lost) : null; if (finish && !sim.faults.length && !killed) await sim.finish(); sim.audit();
      return { killed, faults: sim.faults, log: sim.log, done: sim.done, commands: sim.commands, lines: Log.lines, streams: sim.streams, t: Math.round(sim.clock.t), exits: sim.exits, last: sim.last, pressed: sim.pressed.length };
    }, [steps, finish]), new Promise((_, no) => { limit = setTimeout(() => no(new Error('the run hangs (real time)')), +process.env.LIMIT || 50000); })]).finally(() => clearTimeout(limit));
    for (const e of errors) if (!result.faults.some(f => /error|rejection/.test(f.what))) result.faults.push({ what: 'page error: ' + e, text: e });
    if (after) await after(page);
    if (process.env.COVER) for (const f of await page.coverage.stopJSCoverage()) { const name = path.basename(f.url.split('?')[0]); if (!/\.js$/.test(name)) continue; const one = exports.cover[name] = exports.cover[name] || { text: f.source, used: new Uint8Array(f.source.length) }; const here = new Uint8Array(f.source.length).fill(1);
      for (const fn of f.functions) for (const r of fn.ranges) here.fill(r.count ? 1 : 0, r.startOffset, r.endOffset); for (let i = 0; i < here.length; i++) one.used[i] |= here[i]; }
    return result;
  } catch (e) {
    return { faults: [{ what: 'the run failed: ' + e.message.split('\n')[0], text: e.message.slice(0, 600) }], log: [], done: [], commands: [], lines: [], streams: 0, t: 0 };
  } finally { await context.close(); }
};
exports.cover = {};
// The TV kills the app somewhere in the middle, and somebody starts it again
exports.again = async (at, p, more) => {
  const half = Math.ceil(p.steps.length / 2), lost = [0, 1500, 4000, 12000, 30000][p.conf.seed % 5], first = await exports.run(at, { conf: Object.assign({}, p.conf, { keepsOld: true, lost }), steps: p.steps.slice(0, half) }, more);
  if (first.faults.length || !first.killed) return first;
  const { storage, copies, pcs, wall, wanted } = first.killed, conf = Object.assign({}, p.conf, { storage, copies, pcs, wanted, origin: wall + 5000 + p.conf.seed % 7 * 60000 });
  const second = await exports.run(at, { conf, steps: p.steps.slice(half).map((s, i) => s) }, more);
  second.log = first.log.concat([[first.t, '======== THE APP IS KILLED (lost ' + lost + ' ms) AND STARTED AGAIN']], second.log.map(([t, x]) => [t + first.t, x])); second.lines = first.lines.concat(second.lines.map(([t, x]) => [t + first.t, x])); second.t += first.t; second.streams += first.streams;
  return second;
};
const general = what => what.replace(/\d+/g, '#').slice(0, 140);
const main = async () => {
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === 'show' || mode === 'cut') {
    const seed = +rest[0], count = +rest[1] || 60, style = rest[2] === '-' ? '' : rest[2] || '', words = rest.slice(3).join(' '), p = plan(seed, count, style), at = await exports.open();
    if (mode === 'show') {
      const r = await (style === 'again' ? exports.again : exports.run)(at, p, { trace: true });
      console.log(JSON.stringify(Object.assign({}, p.conf, { storage: Object.keys(p.conf.storage), pcs: p.conf.pcs.map(x => Object.assign({}, x, { apps: x.apps.length })) })));
      const all = r.log.map(([t, x]) => [t, '  ' + x]).concat(r.lines.map(([t, x]) => [t, '        LOG ' + x]), r.done.map(([i, t, d, k]) => [t, `#${i} ${d} -> ${k}`])).sort((a, b) => a[0] - b[0]);
      console.log(all.slice(-(+process.env.LAST || 400)).map(([t, x]) => (t / 1000).toFixed(2).padStart(8) + ' ' + x).join('\n'));
      console.log('FAULTS', r.faults.map(f => f.text).join('\n       '));
    } else {
      let steps = p.steps, tries = 0; const has = async (steps, conf = p.conf) => { tries++; const r = await (style === 'again' ? exports.again : exports.run)(at, { conf, steps }); return r.faults.some(f => (f.what + f.text).includes(words)) ? r : null; };
      let r = await has(steps); if (!r) { console.log('not there'); return at.close(); }
      if (p.conf.flow) { for (let i = 0; i < p.conf.flow.events.length;) { const less = structuredClone(p.conf); less.flow.events.splice(i, 1); const x = await has(steps, less); if (x) p.conf = less, r = x; else i++; } console.log('FLOW', JSON.stringify(p.conf.flow)); }
      const end = Date.now() + (+process.env.LIMIT_CUT || 50000);
      const last = r.faults.find(f => (f.what + f.text).includes(words)).step; if (typeof last === 'number' && last + 1 < steps.length) { const less = steps.slice(0, last + 1), x = await has(less); if (x) steps = less, r = x; }
      for (let size = Math.ceil(steps.length / 2); size >= 1 && Date.now() < end; size = size === 1 ? 0 : Math.ceil(size / 2)) for (let i = 0; i < steps.length && Date.now() < end;) { const less = steps.slice(0, i).concat(steps.slice(i + size)), x = await has(less); if (x) steps = less, r = x; else i += size; }
      console.log(`${tries} tries, ${steps.length} steps left`);
      const all = r.log.map(([t, x]) => [t, '  ' + x]).concat(r.lines.map(([t, x]) => [t, '        LOG ' + x]), r.done.map(([i, t, d, k]) => [t, `#${i} ${d} -> ${k}`])).sort((a, b) => a[0] - b[0]);
      console.log(JSON.stringify(Object.assign({}, p.conf, { storage: p.conf.storage.settings, copies: Object.keys(p.conf.copies), pcs: p.conf.pcs.map(x => Object.assign({}, x, { apps: x.apps.length })) })));
      console.log(all.slice(-(+process.env.LAST || 120)).map(([t, x]) => (t / 1000).toFixed(2).padStart(8) + ' ' + x).join('\n')); console.log('FAULTS', r.faults.map(f => f.text).join('\n       '));
    }
    return at.close();
  }
  const from = +mode, count = +rest[0], steps = +rest[1] || 60, style = rest[2] || '', at = await exports.open(), kinds = new Map(), begun = Date.now(), wide = +process.env.WIDE || 3; let next = from, n = 0, virtual = 0, streams = 0, slow = 0, pressed = 0; const kindsOfSteps = {};
  await Promise.all(Array.from({ length: wide }, async () => { while (next < from + count && Date.now() - begun < (+process.env.TIME || 50000)) { const seed = next++, t = Date.now(), r = await (style === 'again' ? exports.again : exports.run)(at, plan(seed, steps, style)); n++; virtual += r.t; streams += r.streams; pressed += r.pressed || 0; slow = Math.max(slow, Date.now() - t); r.done.forEach(d => (kindsOfSteps[d[3]] = (kindsOfSteps[d[3]] || 0) + 1));
    for (const f of r.faults) { const k = general(f.what), one = kinds.get(k) || kinds.set(k, { seeds: [], text: f.text }).get(k); one.seeds.push(seed); } } }));
  console.log(`${n} runs (${from} to ${next - 1}), ${(virtual / 3600000).toFixed(1)} h of the app in ${((Date.now() - begun) / 1000).toFixed(0)} s, ${streams} streams, ${pressed} presses, slowest ${slow} ms; screens ${Object.entries(kindsOfSteps).sort((a, b) => b[1] - a[1]).map(e => e.join(' ')).join(', ')}`);
  for (const [what, { seeds, text }] of [...kinds].sort((a, b) => b[1].seeds.length - a[1].seeds.length)) console.log(`${String(seeds.length).padStart(4)}x ${what}\n        ${seeds.slice(0, 14).join(' ')}\n        ${text.slice(0, 420)}`);
  if (process.env.COVER) { let out = ''; for (const [name, { text, used }] of Object.entries(exports.cover)) { let line = 1, from = -1; const miss = []; for (let i = 0; i <= text.length; i++) { if (i < text.length && !used[i]) { if (from < 0) from = i; } else if (from >= 0) { const piece = text.slice(from, i); if (piece.trim().length > 2) miss.push(`${name}:${text.slice(0, from).split('\n').length}  ${piece.replace(/\s+/g, ' ').slice(0, 170)}`); from = -1; } } out += miss.join('\n') + '\n'; } fs.writeFileSync(process.env.COVER, out); }
  await at.close();
};
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
