// Runs cases against the page of the app, with stand-ins for the TV, the PC and the workers (fake.js). Every case has its own browser
// context, up to 24 at the same time: more of them keep the machine so busy that the waits in a case are too short. Needs playwright-core,
// as the tests of this repository do; CHROME = another browser, best one of the age of the TV's (Chrome 120)
const { chromium } = require('playwright-core'), http = require('http'), fs = require('fs'), path = require('path');
const web = process.env.APP || path.join(__dirname, '../../web');
exports.main = async (scenarios, only) => {
  const unknown = only.filter(name => !scenarios[name]);
  if (unknown.length) return console.log(`BAD no such case: ${unknown.join(' ')}`), process.exit(1);
  const names = fs.readFileSync(require.main.filename, 'utf8').match(/^  async \w+(?=\()/gm) || [], twice = names.filter((name, i) => names.indexOf(name) !== i);
  if (twice.length) return console.log(`BAD two cases with the same name, and only the last one would run: ${twice.join(' ')}`), process.exit(1);
  const server = http.createServer((q, r) => {
    const [name] = q.url.slice(1).split('?'), f = path.join(web, name || 'index.html');
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404), r.end();
    r.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' }[path.extname(f)] || 'x/y', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }); r.end(fs.readFileSync(f));
  }).listen(0, '127.0.0.1');
  await new Promise(d => server.on('listening', d));
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
  let bad = 0;
  const left = Object.entries(scenarios).filter(([n]) => !only.length || only.includes(n)), run = async ([name, how]) => {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } }), page = await context.newPage(), out = [];
    const expect = (what, fine, seen = '') => { if (!fine) bad++; out.push(`  ${fine ? 'ok  ' : 'BAD '}${what}${fine && !process.env.LOUD ? '' : '   ' + (typeof seen === 'string' ? seen : JSON.stringify(seen))}`); };
    page.on('pageerror', e => expect('no error in the page', false, e.message));
    page.on('response', r => r.status() === 404 && !/webapis/.test(r.url()) && expect('every file is there', false, r.url()));
    await page.addInitScript({ path: __dirname + '/fake.js' });
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
    const t = { page, out, expect, wait: ms => page.waitForTimeout(ms), do: (f, a) => page.evaluate(f, a), key: k => page.keyboard.press(k),
      back: () => page.evaluate(() => sim.back()),
      screen: () => page.evaluate(() => sim.screen()), toast: () => page.evaluate(() => sim.toast()),
      until: async (f, ms = 8000, a) => { for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(50)) if (await page.evaluate(f, a)) return true; return false; },
      log: async (n = 14) => out.push('   ' + await page.evaluate(n => Log.lines.slice(-n).map(([a, b]) => a + ' ' + b).join('\n   '), n)),
      play: async () => { await page.waitForTimeout(900); await page.keyboard.press('Enter'); await page.waitForTimeout(700); } };
    await t.until(() => typeof App === 'object' && App.ready, 20000);  // on a busy machine the modules take longer than the first wait of a case
    await t.until(() => !Pcs.active || App.gamesAt, 2000); await t.wait(200);  // the PC has given its list of games: later it would undo the one of a case
    try { await how(t); } catch (e) { bad++; out.push('  BAD FAILED ' + e.stack.slice(0, 500)); }
    if (/BAD/.test(out.join())) await t.log().catch(() => {});
    console.log(`## ${name}\n` + out.join('\n'));
    await context.close();
  };
  await Promise.all(Array.from({ length: 24 }, async () => {
    while (left.length) await run(left.shift());
  }));
  await browser.close(); server.close();
  console.log(bad ? `${bad} bad` : 'all ok');
  process.exit(bad ? 1 : 0);
};
