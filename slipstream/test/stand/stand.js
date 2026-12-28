// The fast test stand: the real modules and worker scripts of the app, on threads of Node with real sockets
'use strict';
const { Worker } = require('worker_threads');
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const web = path.join(__dirname, '../../web'), addon = path.join(process.env.STAND_TMP || '/tmp', 'slipstream-sockets.node');

if (!fs.existsSync(addon) || fs.statSync(addon).mtimeMs < fs.statSync(__dirname + '/sockets.c').mtimeMs)
  execFileSync('gcc', ['-O2', '-shared', '-fPIC', '-I' + path.join(process.execPath, '../../include/node'), '-o', addon, __dirname + '/sockets.c'], { stdio: 'inherit' });

exports.web = web;
exports.wasm = name => new WebAssembly.Module(fs.readFileSync(path.join(web, name + '.wasm')));
// Starts a worker of the app. `heard` gets every message; `until(kind)` waits for the next one of a kind. `used` is the memory of an earlier one
// TV_FAULT: one of the faults in tcp.js, for a whole stream
exports.start = (script, heard, tv, more, used) => {
  if (process.env.TV_FAULT && !tv && /host|control/.test(script)) tv = __dirname + '/tcp.js', more = process.env.TV_FAULT;
  const worker = new Worker(path.join(__dirname, 'worker.js'), { workerData: { web, addon, script, tv, more } });
  const waiting = [];
  worker.on('message', m => {
    if (heard) heard(m);
    for (let i = waiting.length - 1; i >= 0; i--) if (waiting[i].kinds.includes(m.kind)) waiting.splice(i, 1)[0].done(m);
  });
  worker.on('error', e => {
    console.error(script + ':', e);
    process.exit(1);
  });
  worker.until = (...kinds) => new Promise(done => waiting.push({ kinds, done }));
  // First the module, then the work, like the page does it
  worker.ready = worker.until('prepared', 'unprepared').then(m => {
    if (m.kind === 'prepared') return m;
    throw new Error(script + ': ' + m.text);
  });
  const pages = { host: 192, control: 32, video: 768, audio: 32 }[script.replace('.js', '')];
  worker.memory = used || new WebAssembly.Memory({ initial: pages, maximum: pages, shared: true });
  worker.postMessage({ module: exports.wasm(script.replace('.js', '')), way: process.env.WAY || undefined, memory: worker.memory, used: !!used });
  return worker;
};
