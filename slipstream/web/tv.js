// What all workers share: the sockets of the TV for the modules, and starting a module.
'use strict';

const TV = self.tizentvwasm;

// The TV offers its sockets twice: as functions that a module calls directly, and as objects for scripts.
// Both appear here as functions of the same form, so a module doesn't notice the difference.
const SOCKET_NAMES = ['create', 'bind', 'connect', 'close', 'recv', 'recvFrom', 'send', 'sendTo', 'poll', 'setSockOpt', 'getSockOpt'];

// For the log: what a TV has that doesn't offer them in this way
const lacks = found => (!TV ? 'no tizentvwasm' : !found ? 'missing, there is ' + Object.getOwnPropertyNames(TV).filter(name => /sock|track|source/i.test(name)).join(' ')
  : 'without ' + SOCKET_NAMES.filter(name => typeof found[name] !== 'function').join(' '));

function directSockets() {
  const found = TV && TV.SocketsHostBindings, out = {};
  if (!found) return null;
  for (const name of SOCKET_NAMES) {
    if (typeof found[name] !== 'function') return null;
    out[name] = found[name];
  }
  return out;
}

// The objects use names instead of numbers, and end in an exception whenever something doesn't work, also when an empty
// socket is asked for a packet.
function scriptSockets(memory) {
  const S = TV && TV.SocketsManager;
  if (!S) return null;
  const bytes = new Uint8Array(memory.buffer), view = new DataView(memory.buffer);
  const attempt = run => {
    try {
      const n = run();
      return typeof n === 'number' ? n : 0;
    } catch (e) {
      return -1;
    }
  };
  const number = (table, name, usual) => (TV[table] && typeof TV[table][name] === 'number' ? TV[table][name] : usual);
  const events = [[1, 'POLLIN'], [4, 'POLLOUT'], [8, 'POLLERR'], [16, 'POLLHUP'], [32, 'POLLNVAL']].map(([own, name]) => [own, number('PollFlags', name, own)]);
  const change = (value, from, to) => events.reduce((all, pair) => (value & pair[from] ? all | pair[to] : all), 0);
  const quiet = number('MsgFlags', 'MSG_NOSIGNAL', 0), free = number('SockFlags', 'SOCK_NONBLOCK', 2048);
  const address = at => new TV.NetAddress('af_inet', bytes.slice(at + 4, at + 8), bytes[at + 2] << 8 | bytes[at + 3]);
  const part = (at, length) => bytes.subarray(at, at + length);
  const receive = (fd, at, length) => attempt(() => S.recv(fd, part(at, length), 0));
  const options = { 1: ['sol_socket', { 4: 'so_error', 6: 'so_broadcast', 8: 'so_rcvbuf', 9: 'so_keepalive' }],
    6: ['ipproto_tcp', { 1: 'tcp_nodelay', 4: 'tcp_keepidle', 5: 'tcp_keepintvl', 6: 'tcp_keepcnt' }] };
  const option = (level, name) => options[level] && options[level][1][name];
  return {
    create: (family, kind) => attempt(() => S.create('af_inet', (kind & 15) === 1 ? 'sock_stream' : 'sock_dgram', kind & 2048 ? free : 0)),
    bind: (fd, at) => attempt(() => S.bind(fd, address(at))),
    connect: (fd, at) => attempt(() => S.connect(fd, address(at))),
    close: fd => attempt(() => S.close(fd)),
    recv: receive,
    recvFrom: receive,
    send: (fd, at, length) => attempt(() => S.send(fd, part(at, length), quiet)),
    sendTo: (fd, at, length, flags, to) => attempt(() => S.sendTo(fd, part(at, length), 0, address(to))),
    poll: (at, count, timeout) => attempt(() => {
      const list = [];
      for (let i = 0; i < count; i++) list.push(new TV.PollFd(view.getInt32(at + 8 * i, true), change(view.getInt16(at + 8 * i + 4, true), 0, 1)));
      S.poll(list, timeout);
      return list.reduce((n, p, i) => {
        const happened = change(p.revents, 1, 0);
        view.setInt16(at + 8 * i + 6, happened, true);
        return n + (happened ? 1 : 0);
      }, 0);
    }),
    setSockOpt: (fd, level, name, at) => attempt(() => {
      const known = option(level, name), value = view.getInt32(at, true);
      if (!known) return -1;
      return S.setSockOpt(fd, options[level][0], known, value);
    }),
    getSockOpt: (fd, level, name, at) => attempt(() => {
      const known = option(level, name);
      if (!known) return -1;
      view.setInt32(at, Number(S.getSockOpt(fd, options[level][0], known)), true);
      return 4;
    }),
  };
}

// Back to the event loop for a moment. Only there the browser clears away what every hand-over to the player leaves behind (and with the
// objects every packet and every look into an empty socket). Without that a long evening costs hundreds of MB, and clearing them away stops
// the picture. It has to happen about as often as pictures come: the browser does that work in many small steps
const loop = new MessageChannel();
const breathe = () => new Promise(done => {
  loop.port1.onmessage = done;
  loop.port2.postMessage(0);
});

const numberAt = (memory, field) => new DataView(memory.buffer).getInt32(field.value, true);

// Starts a module with the way to the sockets that works: `wish` is 'direct' or 'script' if the page knows it already, otherwise both
// are tried. The page also gives the memory; `used`: an earlier worker had it. `more(memory)` returns the other imports.
async function startModule({ module, way: wish, memory, used }, more) {
  if (!memory) throw new Error('Der Fernseher hat keinen Speicher mehr frei');
  const report = [], pages = memory.buffer.byteLength / 65536;
  let best = null;
  if (used) new Uint8Array(memory.buffer).fill(0);  // a module counts on that
  for (const way of wish ? [wish, wish === 'direct' ? 'script' : 'direct'] : ['direct', 'script']) {
    const sockets = way === 'direct' ? directSockets() : scriptSockets(memory);
    if (!sockets) {
      report.push(`${way}: ${lacks(TV && (way === 'direct' ? TV.SocketsHostBindings : TV.SocketsManager))}`);
      continue;
    }
    try {
      const env = Object.assign({ memory, now: () => performance.now() }, sockets, more(memory));
      const { exports } = await WebAssembly.instantiate(module, { env }).then(i => i.exports ? i : i.instance);
      let step = 2;
      for (let i = 0; i < 3 && step === 2; i++) step = exports.net_check(20000 + Math.floor(Math.random() * 12000));  // another program may have the port
      report.push(`${way}: ${step ? 'step ' + step : 'ok'} (${numberAt(memory, exports.netError)})`);
      const started = { exports, memory, way, report };
      if (!step) return started;
      // The functions work, only the packet to itself didn't arrive: better than nothing
      if (step > 3 && !best) best = started;
    } catch (e) {
      report.push(way + ': ' + e.message);
    }
    memory = new WebAssembly.Memory({ initial: pages, maximum: pages, shared: true });  // the first one may still be the better one
  }
  if (best) return best;
  throw new Error('Kein Zugang zu den Netzwerkfunktionen des Fernsehers (' + report.join(', ') + ')');
}

// A worker for a stream gets two messages: first its module, so that it is ready by the time the PC is, then its work
function serve(more, work) {
  let ready;
  self.onmessage = ({ data }) => {
    if (data.module) {
      ready = startModule(data, more).then(m => breathe().then(() => m));  // the first breath can take longer (40 ms on the test stand): not in the middle of the first sound
      ready.then(m => postMessage({ kind: 'prepared', way: m.way, report: m.report }), e => postMessage({ kind: 'unprepared', text: e.message }));
    } else {
      ready.then(m => work(m, data)).catch(e => postMessage({ kind: 'error', step: e.step || '', reason: e.reason || '', text: e.message }));
    }
  };
}

// A moment on the clock of the page, in the numbers of performance.now() in this worker. The page sends { moment, sent } in the numbers
// of Date.now(), which are the same everywhere: performance.timeOrigin isn't once the clock of the TV was set. A worker may read this
// seconds later (see Helper in pc.js). Should the clock have been set in between, the message counts as instant.
function fromPage({ moment, sent }) {
  const delay = Date.now() - sent;
  return performance.now() - (delay >= 0 && delay < 10000 ? delay : 0) - (sent - moment);
}

// Tells the page why the TV refused a packet, but not the same for each one. Another number in it doesn't make it new
let refusedFor = null;
function tellRefusal(e, more) {
  const text = `${e.name || ''}: ${e.message}`, kind = text.replace(/\d+/g, '');
  if (kind !== refusedFor) postMessage(Object.assign({ kind: 'refused', text }, more));
  refusedFor = kind;
}

const ipNumber = text => text.split('.').reduce((n, part, i) => n + part * 2 ** (8 * i), 0) >>> 0;
