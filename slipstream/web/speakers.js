// The worker of the loudspeaker test: noise from one after the other, with a black picture beside it, as in a stream. „Fernseher prüfen“
// uses the same pictures without a sound.
'use strict';
importScripts('tv.js');

// Two complete pictures, H.264, 1280x720. The first one has 253 bytes, and they take turns
const BLACK = Uint8Array.from(atob('AAAAAWdkACqsuAoAt2AtQEBAUAAAAwAQAAAHgEAAAAABaO4PLIsAAAFliIQEv/73rd+BTcMrNWu6Vzi0y6uUND1R9pSmeLZIAAADAAADAAADAAADAMYmtDm1EcOH+g8AAAMAAAMB8gABjAACKgAELAANQAAyQADiAAP4ABMgAIaAA+wAGKAA6wAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwAAAwADZwAAAAFnZAAqrLgKALdgLUBAQFAAAAMAEAAAB4BAAAAAAWjuDyyLAAABZYiCA7/+906/AptUwioDklcK9sqkJlm5UmsB8qYAAAMAAAMAAAMAAAMACltqKIVp9Mm9NAAAAwAAAwF1AAFVAAImAATUAA1AADJAAOIAA/gAEyAAhoAD7AAYoADrAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAAADAANm'), c => c.charCodeAt(0));
const ORDER = { 2: ['FL', 'FR'], 6: ['FL', 'FR', 'FC', 'LFE', 'BL', 'BR'], 8: ['FL', 'FR', 'FC', 'LFE', 'SL', 'SR', 'BL', 'BR'] };  // of the channels
const ROUND = ['FL', 'FC', 'FR', 'SR', 'BR', 'BL', 'SL', 'LFE'];
const LONG = 72000, REST = 24000, PIECE = 480;  // samples of noise, of silence after it, and of a hand-over
const AHEAD = 30;                               // ms: so long before its moment the sound goes to the player

function pass(x, high, hz) {  // a filter of second order
  const w = 2 * Math.PI * hz / 48000, c = Math.cos(w), a = Math.sin(w) * Math.SQRT1_2, n = 1 + a, b0 = (high ? 1 + c : 1 - c) / 2 / n, b1 = (high ? -2 : 2) * b0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = b0 * (x[i] + x2) + b1 * x1 + (2 * c * y1 - (1 - a) * y2) / n;
    x2 = x1, x1 = x[i], y2 = y1, y1 = x[i] = y;
  }
}

// Where noise from 300 Hz to 3 kHz comes from is easy to hear. A subwoofer gets 40 to 80 Hz. Both are soft at their ends
function noise(low) {
  const x = new Float64Array(LONG);
  for (let i = 0, seed = 1; i < LONG; i++) x[i] = (seed = Math.imul(seed, 1664525) + 1013904223 | 0) / 2 ** 31;
  for (const high of [true, true, false, false]) pass(x, high, high ? (low ? 40 : 300) : low ? 80 : 3000);
  const loud = 3276.8 / Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / LONG);  // a tenth of the most there is
  return x.map((v, i) => v * loud * Math.min(1, i / 2400, (LONG - 1 - i) / 2400));
}

// With `rear` it is stereo: first the same on both sides, then the two against each other, which belongs behind. With `groups` it is silent:
// for each number a second and a half, 60 pictures one after the other for a 1, or eight times so many at once
self.onmessage = ({ data: { session, picture, sound, channels, rear, groups } }) => {
  const names = ORDER[channels], steps = groups || (rear ? ['front', 'behind'] : ROUND.filter(name => names.includes(name))), rest = groups ? 0 : REST;
  // The groups fall on other moments between two refreshes each time
  const film = groups && groups.flatMap((n, step) => Array.from({ length: n > 1 ? 8 * n : 60 }, (_, i) => [1500 * step + 150 + (n > 1 ? 154 * Math.floor(i / n) : i * 1000 / 60), i % n]));
  const high = film ? 0 : noise(false), low = film ? 0 : noise(true), track = TV.SideThreadElementaryMediaTrack;
  const zero = performance.now(), all = steps.length * (LONG + rest);
  const room = new Uint8Array(new SharedArrayBuffer(2 * PIECE * 8)), refused = [false, false];  // the player gets shared memory, as in a stream
  let at = 0, frame = 0;
  const give = (id, place, pts, duration, bytes) => {
    room.set(bytes);
    try {
      track.appendPacketSync(id, { pts, dts: pts, duration, isKeyFrame: true, isEncrypted: false, sessionId: Atomics.load(session, place) }, room.subarray(0, bytes.length));
    } catch (e) {
      if (!refused[place]) postMessage({ kind: 'refused', what: place ? 'sound' : 'picture', text: `${place ? 'Ton' : 'Bild'} ${e.name}: ${e.message}` });
      refused[place] = true;
    }
  };
  const go = () => {
    const now = performance.now() - zero;
    for (; film ? frame < film.length && film[frame][0] <= now : frame * 1000 / 60 <= now; frame++) give(picture, 0, film ? (film[frame][0] + film[frame][1]) / 1000 : frame / 60, 1 / 60, frame & 1 ? BLACK.slice(253) : BLACK.slice(0, 253));
    for (; at / 48 < now + AHEAD && at < all; at += PIECE) {
      const step = steps[Math.floor(at / (LONG + rest))], from = at % (LONG + rest), place = names.indexOf(step), pcm = new Int16Array(PIECE * channels);
      if (!from) postMessage({ kind: 'speaker', name: step });
      for (let i = 0; i < PIECE && from + i < LONG && !film; i++) {
        const v = Math.round((step === 'LFE' ? low : high)[from + i]);
        if (rear) pcm[2 * i] = v, pcm[2 * i + 1] = step === 'behind' ? -v : v;
        else pcm[i * channels + place] = v;
      }
      give(sound, 1, at / 48000, PIECE / 48000, new Uint8Array(pcm.buffer));
    }
    if (at < all || now < all / 48 + 200) setTimeout(go, 5);
    else postMessage({ kind: 'end' });
  };
  go();
};
