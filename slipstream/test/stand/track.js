// The video and sound track of the TV for the test stand: takes every packet and notes it, or writes the data to a file
'use strict';
const fs = require('fs');
module.exports = (tv, more) => {
  const files = {}, counts = new BigInt64Array(more.counts);  // per track: packets, bytes, time of the last one (us)
  const notes = more.notes && fs.openSync(more.notes, 'a');
  tv.SideThreadElementaryMediaTrack = {
    appendPacketSync(id, packet, data) {
      if (packet.sessionId !== 1) throw new Error('wrong session_id');
      Atomics.add(counts, id * 4, 1n);
      Atomics.add(counts, id * 4 + 1, BigInt(data.length));
      Atomics.store(counts, id * 4 + 2, BigInt(Math.round(performance.timeOrigin * 1000 + performance.now() * 1000)));
      if (more.record) fs.writeSync(files[id] = files[id] || fs.openSync(more.record + '.' + id, 'w'), Buffer.from(data));
      if (notes) fs.writeSync(notes, `${id} ${(performance.timeOrigin + performance.now()).toFixed(3)} ${packet.pts.toFixed(6)} ${packet.duration.toFixed(6)} ${data.length} ${packet.isKeyFrame ? 1 : 0}\n`);
    },
  };
};
