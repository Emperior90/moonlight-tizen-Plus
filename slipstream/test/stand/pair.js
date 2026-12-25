// Pairs with a test PC, reads its games and shows how long everything takes. The test PC, its web login and its certificate
// come from the environment: HOST=<address> LOGIN=<name:password> CERT=<path of its cacert.pem> node pair.js [new]
'use strict';
const https = require('https'), fs = require('fs');
const stand = require('./stand');
const { HOST: ip, LOGIN: login } = process.env;
if (!ip) throw new Error('Which PC? HOST=<address>');
const ca = process.env.CERT && fs.readFileSync(process.env.CERT);
const keep = process.env.KEEP || '/tmp/slipstream-pair.json';

const web = (method, path, body) => new Promise((done, fail) => {
  const request = https.request({ host: ip, port: 47990, path, method, auth: login, ca, checkServerIdentity: () => undefined, headers: { 'Content-Type': 'application/json' } }, answer => {
    let text = '';
    answer.on('data', d => text += d).on('end', () => done(text ? JSON.parse(text) : null));
  });
  request.on('error', fail).end(body && JSON.stringify(body));
});
exports.givePin = async pin => {
  for (let i = 0; i < 100; i++) {
    const { pairings } = await web('GET', '/api/pin');
    if (pairings && pairings.length) return web('POST', '/api/pin', { pairing_id: pairings[pairings.length - 1].id || pairings[pairings.length - 1].pairing_id, pin, name: 'Slipstream' });
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('no pairing waits');
};

// The PC worker as the page uses it: one call per task
exports.host = async heard => {
  const worker = stand.start('host.js', heard), waiting = new Map();
  let id = 0;
  const times = [];
  worker.on('message', m => {
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    times.push(w.task + ' ' + (performance.now() - w.since).toFixed(1) + ' ms');
    if (m.reason) w.fail(Object.assign(new Error(w.task + ': ' + m.reason + ' (' + m.text + ')'), { reason: m.reason }));
    else w.done(m.result);
  });
  const m = await worker.ready;
  const ask = (task, more) => new Promise((done, fail) => {
    waiting.set(++id, { done, fail, task, since: performance.now() });
    worker.postMessage(Object.assign({ id, task }, more));
  });
  return { ask, worker, times, way: m };
};

// A paired PC; pairs only the first time
exports.paired = async host => {
  if (fs.existsSync(keep)) {
    const { pc } = JSON.parse(fs.readFileSync(keep)), state = pc.identity ? await host.ask('info', { pc }) : {};
    if (state.paired) return { pc, state };
  }
  const pc = { ip }, attempt = Math.random().toString(16).slice(2, 14);
  const [mine] = await Promise.all([host.ask('pair', { pc, pin: '4711', name: 'Slipstream', attempt }), exports.givePin('4711')]);
  Object.assign(pc, mine);
  fs.writeFileSync(keep, JSON.stringify({ pc }));
  return { pc, state: await host.ask('info', { pc }) };
};

if (require.main === module) (async () => {
  if (process.argv[2] === 'new' && fs.existsSync(keep)) fs.unlinkSync(keep);
  const host = await exports.host();
  console.log('way:', host.way.way, host.way.report);
  const { pc, state } = await exports.paired(host);
  console.log(state);
  if (process.argv[2] === 'new') {
    const results = await Promise.allSettled([host.ask('pair', { pc: { ip }, pin: '1111', name: 'Falsch', attempt: 'abcdef0123' }), exports.givePin('2222')]);
    console.log('wrong PIN:', results[0].reason && results[0].reason.reason);
  }
  const apps = await host.ask('apps', { pc });
  console.log(apps);
  for (const app of apps) {
    const picture = await host.ask('picture', { pc, app: app.id });
    console.log(app.name, picture && picture.length, picture && Buffer.from(picture.slice(1, 4)).toString());
  }
  console.log(host.times.join(' | '));
  process.exit(0);
})().catch(e => (console.error(e), process.exit(1)));
