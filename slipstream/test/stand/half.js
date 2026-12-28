// A PC whose Sunshine has only just begun: the open port answers already, the one with TLS doesn't yet. That says nothing about the
// pairing. Needs no PC, only the file that pair.js has kept: HOST=127.0.0.9 KEEP=<path> node half.js
'use strict';
const http = require('http'), fs = require('fs');
const { host: start } = require('./pair');

(async () => {
  const web = http.createServer((q, a) => a.end('<?xml version="1.0"?><root status_code="200"><hostname>test</hostname><uniqueid>ours</uniqueid><HttpsPort>47984</HttpsPort><PairStatus>0</PairStatus><currentgame>0</currentgame></root>'));
  await new Promise(done => web.listen(0, '127.0.0.9', done));
  const host = await start(), { certificate, identity } = JSON.parse(fs.readFileSync(process.env.KEEP || '/tmp/slipstream-pair.json')).pc;
  const look = id => host.ask('info', { pc: { ip: '127.0.0.9', http: web.address().port, https: 9, id, certificate, identity } }).then(info => info.trouble, e => 'failed: ' + e.reason);
  const ours = await look('ours'), another = await look('another');
  console.log(ours === 'failed: refused' && another === 'other-pc' ? 'ok' : 'FAILED', '| ours:', ours, '| another PC:', another);
  process.exit(0);
})();
