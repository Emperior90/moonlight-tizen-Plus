// The memory that the page, the picture worker and the control worker share during a stream (Int32). The control worker
// sleeps on WAKE; whoever has something for it writes it here and wakes it.
'use strict';

const LINK = {
  WAKE: 0,     // counts up with everything new
  STOP: 1,     // 1 = end the stream
  KEY: 2,      // counts requests for a complete picture
  LOST: 3,     // counts up before and after FIRST and LAST change (odd = they are changing now)
  FIRST: 4,    // the lost pictures
  LAST: 5,
  WRITTEN: 6,  // input: messages written by the page ...
  READ: 7,     // ... and sent by the control worker
  HEARD: 8,    // changes with every sign of life from the PC
  TRIP: 9,     // time to the PC and back (ms), with the up to 10 until the worker looks
  THERE: 10,   // input: so many messages have surely arrived at the PC
  INPUT: 16,   // where they are: SLOTS times WORDS numbers, the first one holds length, channel << 8 and important << 16
  SLOTS: 128,
  WORDS: 16,
};
const makeLink = () => new Int32Array(new SharedArrayBuffer(4 * (LINK.INPUT + LINK.SLOTS * LINK.WORDS)));

function wakeLink(link) {
  Atomics.add(link, LINK.WAKE, 1);
  Atomics.notify(link, LINK.WAKE);
}

function askForKey(link) {
  Atomics.add(link, LINK.KEY, 1);
  wakeLink(link);
}

function tellLost(link, first, last) {
  Atomics.add(link, LINK.LOST, 1);
  Atomics.store(link, LINK.FIRST, first);
  Atomics.store(link, LINK.LAST, last);
  Atomics.add(link, LINK.LOST, 1);
  wakeLink(link);
}

// Puts a message for the PC into the queue (up to 60 bytes). Returns false if the queue is full.
function sendInput(link, channel, important, bytes) {
  const n = Atomics.load(link, LINK.WRITTEN);
  if (n - Atomics.load(link, LINK.READ) >= LINK.SLOTS) return false;
  const at = LINK.INPUT + n % LINK.SLOTS * LINK.WORDS;
  link[at] = bytes.length | channel << 8 | (important ? 1 << 16 : 0);
  new Uint8Array(link.buffer, 4 * at + 4, 60).set(bytes);
  Atomics.store(link, LINK.WRITTEN, n + 1);
  wakeLink(link);
  return true;
}
