// node ways.js : does the app find its way to the network on a TV that refuses some of its functions? This needs no PC.
// In the worker this file puts the fault into the sockets. S are the good ones; `own`: is this the TV's own address?
'use strict';
const { parentPort } = require('worker_threads');
let memory;
const own = at => new DataView(memory.buffer).getUint32(at + 4, true) === 0x0100007f;
const FAULTS = {
  'nothing refused': [S => ({}), /^direct: ok/],
  'a port that somebody else has': [S => { let taken = 1; return { bind: (...all) => (taken-- > 0 ? -98 : S.bind(...all)) }; }, /^direct: ok/],
  'its own address refused': [S => ({ bind: (fd, at, length) => (own(at) ? -99 : S.bind(fd, at, length)), sendTo: () => -101 }), /^direct: step 4/],
  'packets to itself get lost': [S => ({ sendTo: (fd, at, length) => length }), /^direct: step 5/],
  'every address refused': [S => ({ bind: () => -13 }), null],
  'functions that use other memory': [S => ({ recvFrom: () => 40, getSockOpt: () => 4 }), null],
  'no socket at all': [S => ({ create: () => -13 }), null],
  'a function missing': [S => ({ poll: undefined }), null],
};
module.exports = ({ SocketsHostBindings: S }, name) => {
  parentPort.once('message', data => (memory = data.memory));
  Object.assign(S, FAULTS[name][0](Object.assign({}, S)));
};

(async () => {
  if (parentPort) return;
  const { start } = require('./stand');
  let bad = 0;
  for (const [name, [, wanted]] of Object.entries(FAULTS)) {
    const worker = start('host.js', null, __filename, name);
    const end = await worker.ready.then(m => m.report.join(', '), e => e.message), ok = (wanted || /Kein Zugang/).test(end);
    bad += !ok;
    console.log(`${ok ? 'ok  ' : 'BAD '} ${name}: ${end}`);
    await worker.terminate();
  }
  console.log(bad ? bad + ' BAD' : 'all ok');
  process.exit(bad ? 1 : 0);
})();
