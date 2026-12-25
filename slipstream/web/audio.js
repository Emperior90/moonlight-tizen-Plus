// The worker of the sound. Like the one of the picture it is busy with its module until the stream ends.
'use strict';
importScripts('tv.js');

let job, lastError = '';

const imports = memory => {
  const packet = { pts: 0, dts: 0, duration: 0, isKeyFrame: true, isEncrypted: false, sessionId: 0 };
  const track = TV.SideThreadElementaryMediaTrack;
  let piece = null;  // the same one again if possible: what a new one leaves behind is cleared away late, and there are 200 a second
  return {
    append: (at, length, key, pts, duration) => {
      packet.pts = packet.dts = pts / 1000;
      packet.duration = duration / 1000;
      packet.sessionId = Atomics.load(job.session, 1);
      try {
        if (!piece || piece.byteOffset !== at || piece.length !== length) piece = new Uint8Array(memory.buffer, at, length);
        track.appendPacketSync(job.trackId, packet, piece);
        return 0;
      } catch (e) {
        if (e.message !== lastError) postMessage({ kind: 'refused', text: (e.name || '') + ': ' + (lastError = e.message) });
        return 1;
      }
    },
  };
};

serve(imports, async ({ exports, memory }, data) => {
  job = data;
  const at = exports.settings.value, s = data.settings, words = new DataView(memory.buffer);
  const { channels, outputs } = s, alone = channels > 2;  // more than two channels come one by one, two of them together
  [ipNumber(s.ip), s.port, s.ping.length + 4, channels, alone ? channels : 1, alone ? 0 : 1, s.ms * 48, outputs].forEach((v, i) => words.setUint32(at + 4 * i, v, true));
  words.setFloat32(at + 32, s.lead, true);
  words.setFloat32(at + 36, s.hold, true);
  // The PC sends the pair behind before the pair at the sides, the TV wants it the other way round
  new Uint8Array(memory.buffer).set(outputs === 8 ? [0, 1, 2, 3, 6, 7, 4, 5] : [0, 1, 2, 3, 4, 5, 6, 7], at + 40);
  new Uint8Array(memory.buffer).set(s.ping, at + 48);
  words.setFloat64(at + 72, fromPage(data.zero), true);
  const result = exports.start();
  if (result < 0) throw new Error(result === -10 ? 'Diese Tonart kann die App nicht wiedergeben' : 'Kein Netzwerkanschluss für den Ton (' + result + ')');
  postMessage({ kind: 'running', buffer: memory.buffer, figures: exports.figures.value, command: exports.command.value });
  while (exports.run(8)) await breathe();
  postMessage({ kind: 'end' });
});
