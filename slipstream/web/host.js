// The worker for everything the app asks the PC outside a stream: pairing, its state, its games and their pictures,
// starting, resuming and ending a game, and waking it. One task after the other.
'use strict';
importScripts('tv.js');

const HTTP = 47989, HTTPS = 47984, WORK = 16384;  // WORK: the size of the field `work` in core/host.c
const REASONS = { '-1': 'socket', '-2': 'refused', '-3': 'silent', '-4': 'broken', '-5': 'tls', '-6': 'other-pc', '-7': 'unknown-here' };

let core, memory, bytes;
// See request() in core/host.c. A PC that takes the word for "forget it" and hangs up is asked without it. Starting a game counts
// for itself: its answer takes longer, and a broken connection may have had another reason
let goodbye = true, startGoodbye = true;

class Failure extends Error {
  constructor(reason, text) {
    super(text || reason);
    this.reason = reason;
  }
}

const hex = data => Array.from(data, b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
const unhex = text => Uint8Array.from(text.match(/../g) || [], pair => parseInt(pair, 16));
const ascii = text => new TextEncoder().encode(text);
const words = data => new TextDecoder().decode(data);
const random = n => crypto.getRandomValues(new Uint8Array(n));
const join = (...parts) => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
  return all;
};

// The functions of the module take their input from its field `work` and leave the result there. Some of it comes from the PC
const put = data => {
  if (data.length > WORK) throw new Failure('broken', 'too long: ' + data.length);
  bytes.set(data, core.work.value);
};
const take = (length, from = 0) => bytes.slice(core.work.value + from, core.work.value + from + length);
const calc = {
  hash: data => (put(data), core.hash(data.length), take(32)),
  cipher: (encrypt, key, data) => (put(join(key, data)), core.cipher(encrypt ? 1 : 0, data.length), take(data.length, 16)),
  sign: data => (put(data), take(core.sign(data.length))),
  verify: (data, signature) => (put(join(data, signature)), core.verify(data.length, signature.length) === 0),
  signatureOf: which => take(core.signature_of(which)),
};
const pem = text => ascii(text + '\0');

function http(ip, port, secure, path, timeout, connectTime = 3000) {
  const request = ascii(`GET ${path} HTTP/1.1\r\nHost: ${ip}:${port}\r\nConnection: close\r\n\r\n`);
  const send = word => (bytes.set(request, core.text.value), core.request(ipNumber(ip), port, secure ? 1 : 0, request.length, timeout, connectTime, word ? 1 : 0));
  const starts = /^\/(launch|resume)/.test(path), word = goodbye && (startGoodbye || !starts);
  let n = send(word);
  if (n === -4 && secure && word) {
    // A start can't simply be repeated: the PC may have done it. That is asked first, see judge() in play.js
    if (starts) startGoodbye = false;
    else if ((n = send(false)) >= 0) goodbye = false;
  }
  if (n < 0) throw new Failure(REASONS[n], REASONS[n] + ' ' + new DataView(memory.buffer).getInt32(core.lastError.value, true));
  const data = bytes.slice(core.text.value, core.text.value + n);
  let head = 0;
  while (head < n && !(data[head] === 13 && data[head + 1] === 10 && data[head + 2] === 13 && data[head + 3] === 10)) head++;
  const status = +(/^HTTP\/1\.\d (\d+)/.exec(words(data.subarray(0, Math.min(n, 64)))) || [])[1];
  if (status !== 200) throw new Failure('http', 'HTTP ' + status);
  return data.subarray(head + 4);
}

// The answers are a small XML text. A worker has no parser for that, and the PC only ever writes flat lists.
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const plain = text => text.replace(/&(#x?[\da-f]+|\w+);/gi, (all, name) => name[0] === '#'
  ? String.fromCodePoint(name[1] === 'x' ? parseInt(name.slice(2), 16) : +name.slice(1)) : ENTITIES[name] || all);
const field = (xml, name) => {
  const found = new RegExp('<' + name + '(?:\\s[^>]*)?>([^<]*)</' + name + '>').exec(xml);
  return found ? plain(found[1]) : '';
};
function ask(ip, port, secure, path, timeout, connectTime) {
  const xml = words(http(ip, port, secure, path, timeout, connectTime));
  const attribute = name => plain((new RegExp('<root[^>]*\\s' + name + '="([^"]*)"').exec(xml) || [])[1] || '');
  const status = +attribute('status_code');
  if (status !== 200) throw new Failure(status === 401 ? 'unknown-here' : 'pc-' + status, attribute('status_message'));
  return xml;
}

// Every PC knows its own key of ours, made when it was paired: Sunshine locks out a certificate that it has seen twice
let current = '';
const ready = pc => {
  put(pem(pc.certificate));
  if (core.partner_set(pc.certificate.length + 1) < 0) throw new Failure('certificate');
  if (current === pc.identity.key) return;
  const certificate = pem(pc.identity.certificate), key = pem(pc.identity.key);
  put(join(certificate, key));
  if (core.identity_set(certificate.length, key.length) < 0) throw new Failure('certificate');
  current = pc.identity.key;
};
const secure = (pc, path, timeout, connectTime) => (ready(pc), ask(pc.ip, pc.https || HTTPS, true, path, timeout, connectTime));

function state(xml) {
  const codecs = +field(xml, 'ServerCodecModeSupport');
  return {
    id: field(xml, 'uniqueid'), name: field(xml, 'hostname'), version: field(xml, 'appversion'),
    mac: field(xml, 'mac'), https: +field(xml, 'HttpsPort') || HTTPS, game: +field(xml, 'currentgame') || 0,
    paired: field(xml, 'PairStatus') === '1',
    codecs: { h264: !!(codecs & 1), hevc: !!(codecs & 0x100), hevc10: !!(codecs & 0x200), av1: !!(codecs & 0x10000), av110: !!(codecs & 0x20000) },
  };
}

const TASKS = {
  // Is the PC there, and what does it do? A paired PC is asked with TLS, which also shows that it still knows us.
  info({ pc, patience }) {
    if (pc.certificate) {
      try {
        return state(secure(pc, '/serverinfo?uniqueid=slipstream', patience || 4000, patience ? Math.min(patience, 2000) : 2000));
      } catch (e) {
        if (!['tls', 'other-pc', 'unknown-here', 'refused'].includes(e.reason)) throw e;
        const open = state(ask(pc.ip, pc.http || HTTP, false, '/serverinfo', 4000)), other = pc.id && open.id !== pc.id;
        if (e.reason === 'refused' && !other) throw e;  // Sunshine has only just begun, and in a moment the other port is there as well
        return Object.assign(open, { paired: false, trouble: other ? 'other-pc' : e.reason, text: e.message });
      }
    }
    return Object.assign(state(ask(pc.ip, pc.http || HTTP, false, '/serverinfo', patience || 4000, 2000)), { paired: false });
  },

  // The user types the PIN into the PC, whose first answer waits for that. `attempt` names this one: with it the page can
  // call it off while we wait here
  pair({ pc, pin, name, attempt }) {
    const about = `/pair?uniqueid=${attempt}&devicename=${encodeURIComponent(name)}&updateState=1&`;
    const step = (what, timeout) => {
      const xml = ask(pc.ip, pc.http || HTTP, false, about + what, timeout);
      if (field(xml, 'paired') !== '1') throw new Failure('pairing', 'pairing ' + what.split('=')[0]);
      return xml;
    };
    const salt = random(16), key = calc.hash(join(salt, ascii(pin))).slice(0, 16);
    current = '';
    const n = core.identity_new();
    if (n < 0) throw new Failure('certificate');
    const [own, secretKey] = words(take(n + 4096)).split('\0'), identity = { certificate: own, key: secretKey };
    current = secretKey;
    const first = step(`phrase=getservercert&salt=${hex(salt)}&clientcert=${hex(ascii(own))}`, 310000);
    const certificate = words(unhex(field(first, 'plaincert')));
    if (!certificate) throw new Failure('busy');
    ready({ certificate, identity });

    const challenge = random(16);
    const second = calc.cipher(false, key, unhex(field(step('clientchallenge=' + hex(calc.cipher(true, key, challenge)), 10000), 'challengeresponse')));
    const promised = second.slice(0, 32), question = second.slice(32, 48);
    const secret = random(16);
    const answer = calc.hash(join(question, calc.signatureOf(0), secret));
    const third = unhex(field(step('serverchallengeresp=' + hex(calc.cipher(true, key, answer)), 10000), 'pairingsecret'));
    const theirs = third.slice(0, 16);
    if (!calc.verify(theirs, third.slice(16))) throw new Failure('other-pc');
    if (hex(calc.hash(join(challenge, calc.signatureOf(1), theirs))) !== hex(promised)) throw new Failure('pin');
    step('clientpairingsecret=' + hex(join(secret, calc.sign(secret))), 10000);
    if (field(secure({ ip: pc.ip, https: pc.https, certificate, identity }, about + 'phrase=pairchallenge', 10000), 'paired') !== '1')
      throw new Failure('pairing');
    return { certificate, identity };
  },

  apps({ pc }) {
    const xml = secure(pc, '/applist', 8000);
    return (xml.match(/<App>[^]*?<\/App>/g) || []).map(app => ({ id: +field(app, 'ID'), name: field(app, 'AppTitle'), hdr: field(app, 'IsHdrSupported') === '1' }));
  },

  picture({ pc, app }) {
    ready(pc);
    const data = http(pc.ip, pc.https || HTTPS, true, `/appasset?appid=${app}&AssetType=2&AssetIdx=0`, 15000);
    // 680 bytes is the picture that stands for "no picture"
    return data.length > 100 && data.length !== 680 ? data : null;
  },

  // Starts a game or goes back to the running one. The PC answers when the game runs, which can take a while.
  launch({ pc, app, resume, order }) {
    const key = random(16), number = new DataView(random(4).buffer).getInt32(0) & 0x7fffffff;
    const sound = { 2: 0x3, 6: 0x3f, 8: 0x63f }[order.channels] << 16 | order.channels;
    const query = [
      'uniqueid=slipstream', resume ? '' : `appid=${app}`, `mode=${order.width}x${order.height}x${order.fps}`, `sops=${order.adapt ? 1 : 0}`,
      `rikey=${hex(key)}`, `rikeyid=${number}`, `hdrMode=${order.hdr ? 1 : 0}`, 'localAudioPlayMode=0', 'continuousAudio=1',
      `surroundAudioInfo=${sound}`, 'gcmap=1', 'corever=1',
    ].filter(Boolean).join('&');
    const xml = secure(pc, (resume ? '/resume?' : '/launch?') + query, 120000);
    if (field(xml, resume ? 'resume' : 'gamesession') === '0') throw new Failure('launch');
    return { key, url: field(xml, 'sessionUrl0') };
  },

  quit({ pc }) {
    if (field(secure(pc, '/cancel', 30000), 'cancel') === '0') throw new Failure('quit');
    return TASKS.info({ pc }).game === 0;
  },

  // Six times FF and sixteen times the address of the network card, to everybody and to the last address of the PC. Three
  // rounds, because a sleeping card or the WLAN easily misses one
  wake({ mac, targets }) {
    const address = unhex(mac.replace(/[^\da-f]/gi, ''));
    if (address.length !== 6 || !address.some(Boolean)) throw new Failure('mac');
    put(join(new Uint8Array(6).fill(255), ...Array(16).fill(address)));
    let sent = 0;
    for (let round = 0; round < 3; round++) {
      if (round) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 75);
      for (const ip of targets) for (const port of [9, 7]) if (core.packet(ipNumber(ip), port, 102) === 0) sent++;
    }
    if (!sent) throw new Failure('socket');
    return sent;
  },
};

onmessage = async ({ data }) => {
  if (data.module) {
    try {
      const m = await startModule(data, () => ({ random: (at, length) => { bytes.set(random(length), at); } }));
      core = m.exports;
      memory = m.memory;
      bytes = new Uint8Array(memory.buffer);
      postMessage({ kind: 'prepared', way: m.way, report: m.report });
    } catch (e) {
      postMessage({ kind: 'unprepared', text: e.message });
    }
    return;
  }
  try {
    postMessage({ id: data.id, result: TASKS[data.task](data), waits: numberAt(memory, core.netWaits) });
  } catch (e) {
    postMessage({ id: data.id, reason: e.reason || 'error', text: e.message });
  }
};
