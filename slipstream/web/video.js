// The worker of the picture. It gives the module what it needs and is then busy with it until the stream ends, with a short breath in between.
// `session` is an Int32Array that the page keeps up to date: [0] = number of the session of the picture track, [1] = of the sound.
'use strict';
importScripts('tv.js', 'link.js');

const LOST = 1, KEY = 2, FIRST = 3, SHOWN = 4;  // events of the module
const GAVE = 0, CLOSED = 1, WANTS_KEY = 2, FULL = 3;

// The TV names its errors since a certain firmware; an older one only writes a sentence
function appendAnswer(e) {
  const text = e.name + ' ' + e.message;
  if (/BufferFull|buffer (full|overflow)/i.test(text)) return FULL;
  if (/InvalidTrackState|track state/i.test(text)) return CLOSED;
  return WANTS_KEY;  // also after the number of the session changed, and whenever a single frame didn't please it
}

let job;

const imports = memory => {
  const packet = { pts: 0, dts: 0, duration: 0, isKeyFrame: false, isEncrypted: false, sessionId: 0 };
  const track = TV.SideThreadElementaryMediaTrack;
  return {
    append: (at, length, key, pts, duration) => {
      packet.pts = packet.dts = pts / 1000;
      packet.duration = duration / 1000;
      packet.isKeyFrame = !!key;
      packet.sessionId = Atomics.load(job.session, 0);
      try {
        track.appendPacketSync(job.trackId, packet, new Uint8Array(memory.buffer, at, length));
        return GAVE;
      } catch (e) {
        const answer = appendAnswer(e);
        tellRefusal(e, { full: answer === FULL });
        return answer;
      }
    },
    event: (kind, a, b) => {
      if (kind === LOST) tellLost(job.link, a, b);
      else if (kind === KEY) askForKey(job.link);
      else if (kind === FIRST) postMessage({ kind: 'first' });
      else if (kind === SHOWN) postMessage({ kind: 'shown' });
    },
  };
};

serve(imports, async ({ exports, memory }, data) => {
  job = data;
  const at = exports.settings.value, s = data.settings, words = new DataView(memory.buffer);
  [ipNumber(s.ip), s.port, s.payload, s.codec, s.fps, s.canSkip, s.even, s.ping.length + 4, s.light ? 1 : 0]
    .forEach((v, i) => words.setUint32(at + 4 * i, v, true));
  new Uint8Array(memory.buffer).set(s.ping, at + 36);
  if (s.light) s.light.forEach((v, i) => words.setUint16(at + 56 + 2 * i, v, true));
  words.setFloat64(at + 80, fromPage(data.zero), true);
  words.setUint32(exports.tvRate.value, s.rate * 1e6, true);
  const result = exports.start();
  if (result < 0) throw new Error(`Kein Netzwerkanschluss für das Bild (${result}, ${numberAt(memory, exports.netError)})`);
  postMessage({ kind: 'running', buffer: memory.buffer, room: numberAt(memory, exports.room),
    figures: exports.figures.value, command: exports.command.value, leftOutByTv: exports.leftOutByTv.value, tvTick: exports.tvTick.value, tvRate: exports.tvRate.value, even: at + 24, light: at + 32 });
  while (exports.run(8)) await breathe();
  postMessage({ kind: 'end' });
});
