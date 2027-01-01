// The worker of the connection: it arranges the stream with the PC (handshake), and during the stream it carries the input
// to the PC, asks for new pictures after a loss and receives what the PC has to say (rumble, HDR data, the end).
'use strict';
importScripts('tv.js', 'link.js');

const MESSAGE = { END: 0x0109, RUMBLE: 0x010b, HDR: 0x010e, PING: 0x0200, INPUT: 0x0206, SKIP: 0x0301, KEY: 0x0302 };
const URGENT = 1;
const RTSP_ERRORS = { '-1': 'socket', '-2': 'refused', '-3': 'silent', '-4': 'broken', '-5': 'key' };

// A failure with a name that the page turns into a sentence
class Failure extends Error {
  constructor(step, reason, number) {
    super(`${step}: ${reason}${number ? ` (${number})` : ''}`);
    this.step = step;
    this.reason = String(reason);
  }
}

function handshake(module, memory, order, link) {
  const bytes = new Uint8Array(memory.buffer), text = module.text.value, begun = performance.now();
  const where = /^rtsp(enc)?:\/\/([\d.]+):(\d+)/.exec(order.url);
  // The PC writes the address into the answer at which we reached it. The one we know is as good and never wrong.
  const encrypted = !!where && !!where[1], port = where ? +where[3] : 48010, ip = ipNumber(order.ip);
  let count = 0, session = '';

  const ask = (method, target, more, body = '') => {
    const lines = [`${method} ${target} RTSP/1.0`, `CSeq: ${++count}`, 'X-GS-ClientVersion: 14', `Host: ${order.ip}`, ...more];
    if (session) lines.push('Session: ' + session);
    if (body) lines.push('Content-type: application/sdp', 'Content-length: ' + body.length);
    const request = new TextEncoder().encode(lines.join('\r\n') + '\r\n\r\n' + body);
    bytes.set(request, text);
    const n = module.ask(ip, port, request.length, encrypted ? 1 : 0, body ? 5000 : 3000);
    if (n < 0) throw new Failure(method, RTSP_ERRORS[n], numberAt(memory, module.netError));
    const answer = new TextDecoder().decode(bytes.slice(text, text + n));
    const status = +(/^RTSP\/1\.0 (\d+)/.exec(answer) || [])[1];
    if (status !== 200) throw new Failure(method, status || 'unclear');
    const head = name => (new RegExp('^' + name + ': *([^\r\n]*)', 'im').exec(answer) || [])[1] || '';
    return { answer, head };
  };
  const interrupted = e => ['socket', 'refused', 'silent', 'broken'].includes(e.reason);

  const root = `rtsp://${order.ip}:${port}`, old = 'If-Modified-Since: Thu, 01 Jan 1970 00:00:00 GMT';
  const setup = target => {
    const { head } = ask('SETUP', target, ['Transport: unicast;X-GS-ClientPort=50000-50001', old]);
    session = session || head('Session').split(';')[0].slice(0, 99);  // it goes into every request from now on
    return { port: +(/server_port=(\d+)/.exec(head('Transport')) || [])[1], ping: head('X-SS-Ping-Payload'), data: head('X-SS-Connect-Data') };
  };
  let offer, audio, video, control;
  while (!control) {
    try {
      ask('OPTIONS', root, []);
      offer = ask('DESCRIBE', root, ['Accept: application/sdp', old]).answer;
      audio = setup('streamid=audio/0/0');
      video = setup('streamid=video/0/0');
      control = setup('streamid=control/13/0');
    } catch (e) {
      // So far nothing has begun at the PC, so an interruption only costs a new try. It waits ten seconds for us
      if (!interrupted(e) || performance.now() - begun > 6500 || Atomics.wait(link, LINK.STOP, 0, 500) !== 'timed-out') throw e;
      session = '';
    }
  }
  const number = name => +(new RegExp('^a=' + name.replace(/[.[\]]/g, '\\$&') + ': *(\\d+)', 'm').exec(offer) || [])[1] || 0;

  // What the PC demands and we don't offer
  const secrecy = number('x-ss-general.encryptionRequested');
  if (secrecy & 2) throw new Failure('SETUP', 'encryption');
  const has = { hevc: /sprop-parameter-sets=AAAAAU/.test(offer), av1: /AV1\/90000/.test(offer) };
  if (order.codec === 2 && !has.av1 || order.codec === 1 && !has.hevc) throw new Failure('SETUP', has.av1 || has.hevc ? 'codec' : 'codecs');

  const rate = String(Math.min(100000, Math.floor(order.bitrate * 0.8)));
  const settings = {
    'x-ml-general.featureFlags': 2,                       // we tell the connections apart by their number, not by the address
    'x-ss-general.encryptionEnabled': 1 | secrecy & 4,    // control messages; sound only if the PC demands it
    'x-ss-video[0].chromaSamplingType': 0,
    'x-nv-video[0].clientViewportWd': order.width,
    'x-nv-video[0].clientViewportHt': order.height,
    'x-nv-video[0].maxFPS': order.fps,
    'x-nv-video[0].clientRefreshRateX100': order.fps100 || order.fps * 100,
    'x-nv-video[0].packetSize': order.packetSize,
    'x-nv-video[0].rateControlMode': 4,
    'x-nv-video[0].timeoutLengthMs': 7000,
    'x-nv-video[0].framesWithInvalidRefThreshold': 0,
    'x-nv-video[0].initialBitrateKbps': rate,
    'x-nv-video[0].initialPeakBitrateKbps': rate,
    'x-nv-vqos[0].bw.minimumBitrateKbps': rate,
    'x-nv-vqos[0].bw.maximumBitrateKbps': rate,
    'x-ml-video.configuredBitrateKbps': order.bitrate,
    'x-nv-vqos[0].fec.enable': 1,
    'x-nv-vqos[0].fec.minRequiredFecPackets': 2,
    'x-nv-vqos[0].videoQualityScoreUpdateTime': 5000,
    'x-nv-vqos[0].qosTrafficType': 5,
    'x-nv-aqos.qosTrafficType': 4,
    'x-nv-general.useReliableUdp': 13,
    'x-nv-general.featureFlags': 135,
    'x-nv-video[0].videoEncoderSlicesPerFrame': 1,
    'x-nv-clientSupportHevc': order.codec === 1 ? 1 : 0,
    'x-nv-vqos[0].bitStreamFormat': order.codec,
    'x-nv-video[0].dynamicRangeMode': order.tenBit ? 1 : 0,
    'x-nv-video[0].maxNumReferenceFrames': 1,             // with more of them the PC would repair a loss a picture later, and need more memory
    'x-nv-video[0].encoderCscMode': order.colors << 1 | order.fullRange,
    'x-nv-audio.surround.numChannels': order.channels,
    'x-nv-audio.surround.channelMask': { 2: 0x3, 6: 0x3f, 8: 0x63f }[order.channels],
    'x-nv-audio.surround.enable': order.channels > 2 ? 1 : 0,
    'x-nv-audio.surround.AudioQuality': order.channels > 2 ? 1 : 0,
    'x-nv-aqos.packetDuration': order.soundMs,
  };
  const body = `v=0\r\no=android 0 14 IN IPv4 ${order.ip}\r\ns=NVIDIA Streaming Client\r\n`
    + Object.keys(settings).map(name => `a=${name}:${settings[name]} \r\n`).join('') + `t=0 0\r\nm=video ${video.port}  \r\n`;
  try {
    ask('ANNOUNCE', 'streamid=control/13/0', [], body);
  } catch (e) {
    // Only the answer got lost, perhaps. A second message of this kind would start everything twice at the PC
    if (!['silent', 'broken'].includes(e.reason)) throw e;
  }
  // The PC has started its side and waits for our first packets
  postMessage({ kind: 'arranged', video, audio, soundSecret: !!(secrecy & 4),
    sound: (offer.match(/surround-params=(\d+)/g) || []).map(line => line.slice(16)) });
  try {
    ask('PLAY', '/', []);
  } catch (e) { /* the PC doesn't need it */ }
  return control;
}

async function carry(module, memory, link) {
  const bytes = new Uint8Array(memory.buffer), out = module.outbox.value, view = new DataView(memory.buffer), inbox = module.inbox.value;
  const send = (kind, channel, write) => {
    const length = write(view, out);
    return module.control_send(kind, length, channel, 1);
  };
  const others = new Set();
  let lost = Atomics.load(link, LINK.LOST), key = 0, nextPing = 0, reason = null, code = 0;
  let hurry = performance.now() + 5000, rounds = 0;

  const receive = length => {
    const kind = view.getUint16(inbox, true), at = inbox + 2, n = length - 2;
    const u16 = i => view.getUint16(at + i, true);
    if (kind === MESSAGE.END) {
      reason = 'pc';
      code = n >= 4 ? view.getUint32(at) : n >= 2 ? u16(0) : 0;
    } else if (kind === MESSAGE.RUMBLE && n >= 10) {
      postMessage({ kind: 'rumble', pad: u16(4), low: u16(6), high: u16(8) });
    } else if (kind === MESSAGE.HDR && n >= 1) {
      const light = [];
      for (let i = 0; i < 13 && 1 + 2 * i + 2 <= n; i++) light.push(u16(1 + 2 * i));
      hurry = 0;
      postMessage({ kind: 'hdr', on: !!bytes[at], light });
    } else if (!others.has(kind)) {
      // Lights, sensors and triggers of a controller: a TV can't set them. Which ones come tells what the PC takes it for
      others.add(kind);
      postMessage({ kind: 'other', number: kind, data: Array.from(bytes.slice(at, at + Math.min(n, 12)), b => b.toString(16).padStart(2, '0')).join(' ') });
    }
  };

  for (;;) {
    const seen = Atomics.load(link, LINK.WAKE), now = performance.now(), stop = Atomics.load(link, LINK.STOP);

    // Input first: everything the page has written since the last round
    for (let n = Atomics.load(link, LINK.READ), end = Atomics.load(link, LINK.WRITTEN); n < end; n++) {
      const at = LINK.INPUT + n % LINK.SLOTS * LINK.WORDS, head = link[at], length = head & 255;
      bytes.set(new Uint8Array(link.buffer, 4 * at + 4, length), out);
      // What never went out must not count as arrived: a command to switch the PC off waits for that
      if (module.control_send(MESSAGE.INPUT, length, head >> 8 & 255, head >> 16) < 0) return { reason: 'gone', code };
      Atomics.store(link, LINK.READ, n + 1);
    }
    if (stop) return { reason: 'app', code: 0 };  // what was pressed before the end still goes out

    const lostNow = Atomics.load(link, LINK.LOST);
    if (lostNow !== lost && !(lostNow & 1)) {
      const first = Atomics.load(link, LINK.FIRST), last = Atomics.load(link, LINK.LAST);
      if (Atomics.load(link, LINK.LOST) === lostNow) {
        lost = lostNow;
        send(MESSAGE.SKIP, URGENT, (v, at) => {
          [first, 0, last, 0, 0, 0].forEach((n, i) => v.setUint32(at + 4 * i, n, true));
          return 24;
        });
      }
    }
    const keyNow = Atomics.load(link, LINK.KEY);
    if (keyNow !== key) {
      key = keyNow;
      send(MESSAGE.KEY, URGENT, (v, at) => (v.setUint16(at, 0), 2));
    }

    // The PC only sends what it has for us when it hears something, and it gives up after ten silent seconds. At first it
    // has the HDR data, which should be here before the first picture
    if (now >= nextPing) {
      nextPing = now + (now < hurry ? 10 : 100);
      Atomics.store(link, LINK.HEARD, module.control_time(3));
      Atomics.store(link, LINK.TRIP, module.control_time(0));
      send(MESSAGE.PING, 0, (v, at) => (v.setUint32(at, 4, true), v.setUint32(at + 4, 0, true), 8));
    }

    let n;
    while ((n = module.control_next()) > 0) receive(n);
    if (reason || n < 0) return { reason: reason || 'gone', code };
    if (!module.control_time(4)) Atomics.store(link, LINK.THERE, Atomics.load(link, LINK.READ));
    if (++rounds % 8 === 0) await breathe();  // before the wait: after it the next key may already be there
    Atomics.wait(link, LINK.WAKE, seen, 10);
  }
}

serve(() => ({}), async ({ exports, memory }, { order, link }) => {
  new Uint8Array(memory.buffer).set(order.key, exports.key.value);
  new DataView(memory.buffer).setUint32(exports.seed.value, crypto.getRandomValues(new Uint32Array(1))[0], true);
  exports.set_key();
  const control = handshake(exports, memory, order, link);
  if (Atomics.load(link, LINK.STOP)) return postMessage({ kind: 'end', reason: 'app', code: 0 });
  const n = exports.control_open(ipNumber(order.ip), control.port, +control.data >>> 0, 5000);
  if (n < 0) {
    exports.control_close(0);  // the TV may keep the socket after this worker is gone
    throw new Failure('CONTROL', { '-1': 'socket', '-2': 'refused', '-3': 'silent' }[n], numberAt(memory, exports.netError));
  }
  postMessage({ kind: 'connected' });
  const end = await carry(exports, memory, link);
  exports.control_close(end.reason === 'app' ? 300 : 0);
  postMessage(Object.assign({ kind: 'end' }, end));
});
