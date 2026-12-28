// node tcp.js : does the app reach a PC on a TV whose connections behave in another way than on Linux? And does it judge the TV rightly
// if the PC only wakes up while the app asks? The PC is a small one of this file. "waits" = the app took the TV for one that has to wait
'use strict';
const { parentPort } = require('worker_threads');
let memory;
const view = () => new DataView(memory.buffer), sleep = new Int32Array(new SharedArrayBuffer(4));
// Sockets that don't wait (2049) get the fault, the others work
const marked = (S, more) => { const mine = new Set(); return { create: (a, b, c) => { const fd = S.create(a, b, c); if (b === 2049) mine.add(fd); return fd; }, close: fd => (mine.delete(fd), S.close(fd)), ...more(mine) }; };
const FAULTS = {
  'no fault': () => ({}),
  'without waiting: refused at once': S => marked(S, mine => ({ connect: (fd, a, b) => (mine.has(fd) ? -22 : S.connect(fd, a, b)) })),
  'without waiting: never gets ready': S => marked(S, mine => ({ poll: (at, count, ms) => (count === 1 && mine.has(view().getInt32(at, true)) ? (Atomics.wait(sleep, 0, 0, ms), 0) : S.poll(at, count, ms)) })),
  'the result of a connection can not be read': S => ({ getSockOpt: (fd, level, name, ...more) => (level === 1 && name === 4 ? -92 : S.getSockOpt(fd, level, name, ...more)) }),
};
module.exports = ({ SocketsHostBindings: S }, name) => {
  parentPort.once('message', data => (memory = data.memory));
  Object.assign(S, FAULTS[name](Object.assign({}, S)));
};

// A PC in a thread of Python: its queue is full, so nobody gets an answer, until it wakes up
const PC = `
import socket, sys, time, threading
where = (sys.argv[1], 47989); s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(where); s.listen(0); full = []
xml = b'<?xml version="1.0"?><root status_code="200"><hostname>PC</hostname><uniqueid>1</uniqueid><appversion>7.1.431.-1</appversion><PairStatus>0</PairStatus><currentgame>0</currentgame><ServerCodecModeSupport>197377</ServerCodecModeSupport></root>'
def answer(c):
  try:
    c.settimeout(3)
    if c.recv(4096): c.sendall(b'HTTP/1.1 200 OK\\r\\nContent-Length: %d\\r\\nConnection: close\\r\\n\\r\\n' % len(xml) + xml)
    c.close()
  except OSError: pass
for i in range(3 if float(sys.argv[2]) else 0): c = socket.socket(); c.setblocking(False); c.connect_ex(where); full.append(c)
print('there', flush=True); time.sleep(float(sys.argv[2])); s.listen(50)
while True: threading.Thread(target=answer, args=(s.accept()[0],), daemon=True).start()
`;
async function evening(name, ip, asleep, fault) {
  const { start } = require('./stand'), pc = require('child_process').spawn('python3', ['-I', '-c', PC, ip, asleep]);
  await new Promise(done => pc.stdout.once('data', done));
  let id = 0, found = 0;
  const open = new Map(), worker = start('host.js', m => open.has(m.id) && open.get(m.id)(m), fault && __filename, fault), out = [];
  await worker.ready;
  for (const end = performance.now() + asleep * 1000 + 9000; found < 4 && performance.now() < end;) {
    const begun = performance.now(), m = await new Promise(done => (open.set(++id, done), worker.postMessage({ id, task: 'info', pc: { ip } })));
    out.push(`${m.reason || 'found'} ${Math.round(performance.now() - begun)} ms${m.waits ? ' (waits)' : ''}`);
    if (!m.reason) found++;
  }
  pc.kill();
  await worker.terminate();
  console.log(`${name}: ${out.join(' | ')}`);
}
(async () => {
  if (parentPort) return;
  let n = 0;
  for (const fault of Object.keys(FAULTS)) await evening(fault, '127.0.9.' + ++n, 0, fault);
  await Promise.all([0.4, 0.8, 1.2, 1.6, 2, 2.5, 2.9, 3.3, 3.8, 4.4, 5.1, 5.6].map(seconds => evening(`no fault, the PC wakes up after ${seconds} s`, '127.0.9.' + ++n, seconds)));
  process.exit(0);
})();
