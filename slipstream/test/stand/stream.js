// A whole stream on the test stand: starts the game on the test PC, runs the workers of the app and shows their figures.
// node stream.js [seconds] [codec: 0 H.264, 1 HEVC, 2 AV1] [width height fps] [bitrate in kbit/s] [channels]
// RECORD=file keeps the data (.1 picture, .2 sound), NOTES=file the times of every hand-over, TEN=1 asks for 10 bit and HDR, FULL=1 for the full range,
// OUTPUTS=2 hides the rear of 6 channels in stereo, RATE=60 is how often the TV changes its picture, EVEN=0 is the quick reaction, QUIT=1 ends
// the game afterwards, TIMES=n plays n streams after each other in the same memory
'use strict';
const fs = require('fs');
const stand = require('./stand'), { host, paired } = require('./pair');
const FIGURES = ['frames', 'keys', 'skips', 'lost', 'left', 'refused', 'packets', 'missing', 'repaired', 'kilobytes', 'arriveUs',
  'arriveBytes', 'hostTenths', 'hostFrames', 'hostMax', 'holdUs', 'appendUs', 'repairUs', 'appendMaxUs', 'repairMaxUs', 'late', 'calls',
  'sleeps', 'polls', 'guardMoves', 'waitUs', 'spreadUs', 'lastFrame', 'asked', 'strange', 'skipped', 'again', 'overtaken', 'beats',
  'beatTicks', 'answerUs', 'workUs', 'sleptMaxUs', 'where', 'gaveAt', 'gaveBytes', 'crowdedUs', 'place', 'hops', 'gap11', 'gap21', 'gap37', 'gapMore', 'rows', 'slowRows', 'drift'];
const SOUND = ['packets', 'repaired', 'replaced', 'late', 'left', 'silent', 'dry', 'appends', 'refused', 'workUs', 'appendUs', 'appendMaxUs', 'wakes', 'bent', 'leadUs', 'spareUs', 'strange', 'size', 'sleptMaxUs'];
const [seconds = 5, codec = 0, width = 1280, height = 720, fps = 60, bitrate = 20000, channels = 2] = process.argv.slice(2).map(Number);
const since = performance.now(), at = () => ((performance.now() - since) / 1000).toFixed(3);
const say = (...what) => console.log(at(), ...what);

(async () => {
  const pcWorker = await host();
  const { pc, state } = await paired(pcWorker);
  const apps = await pcWorker.ask('apps', { pc });
  const order = {
    ip: pc.ip, width, height, fps, bitrate, codec, tenBit: !!+process.env.TEN, hdr: !!+process.env.TEN, colors: 1, fullRange: +process.env.FULL || 0, channels, soundMs: 5,
    packetSize: 1392, pads: 1, adapt: false,
  };
  const play = async used => {
    const { key, url } = await pcWorker.ask('launch', { pc, app: apps[0].id, resume: state.game === apps[0].id, order });
    say('started', url);
    const link = new Int32Array(new SharedArrayBuffer(4 * (16 + 128 * 16))), session = new Int32Array(new SharedArrayBuffer(16)).fill(1), counts = new SharedArrayBuffer(256);
    const more = { counts, record: process.env.RECORD, notes: process.env.NOTES };
    const moment = performance.timeOrigin + performance.now();
    const zero = () => ({ moment, sent: performance.timeOrigin + performance.now() });
    let words, ready, soundWords, soundReady, first = false;
    // The sound may speak to the PC as soon as the picture is there
    const speak = () => {
      if (!first || !soundReady) return;
      Atomics.or(soundWords, soundReady.command / 4, 4);
      Atomics.notify(soundWords, soundReady.command / 4);
    };
    const video = stand.start('video.js', m => {
      if (m.kind === 'first') first = true, speak();
      if (m.kind === 'running') {
        ready = m;
        words = new Uint32Array(m.buffer);
      }
      say('picture:', m.kind, m.text || '');
    }, __dirname + '/track.js', more, used.video);
    const audio = stand.start('audio.js', m => {
      if (m.kind === 'running') {
        soundReady = m;
        soundWords = new Int32Array(m.buffer);
        speak();
      }
      say('sound:', m.kind, m.text || '');
    }, __dirname + '/track.js', more, used.audio);
    const control = stand.start('control.js', m => {
      say('connection:', m.kind, m.kind === 'arranged' ? `video ${m.video.port} audio ${m.audio.port} sound ${m.sound}` : JSON.stringify(m).slice(0, 200));
      if (m.kind === 'arranged') {
        video.postMessage({
          session, link, zero: zero(), trackId: 1,
          settings: { ip: pc.ip, port: m.video.port, payload: order.packetSize - 16, codec, fps, canSkip: 0, even: +(process.env.EVEN || 1), rate: +process.env.RATE || 0, ping: Buffer.from(m.video.ping, 'latin1') },
        });
        audio.postMessage({
          session, zero: zero(), trackId: 2,
          settings: { ip: pc.ip, port: m.audio.port, channels, outputs: +process.env.OUTPUTS || channels, ms: order.soundMs, lead: 25, hold: 7, ping: Buffer.from(m.audio.ping, 'latin1') },
        });
      }
    }, null, null, used.control);
    await Promise.all([video.ready, audio.ready, control.ready]).then(all => say('ways:', ...all.map(m => m.way)));
    control.postMessage({ link, order: Object.assign({ key, url }, order) });
    if ((await control.until('connected', 'error', 'end')).kind !== 'connected') process.exit(1);
    const soundFigures = () => SOUND.reduce((all, name, i) => (all[name] = soundWords[soundReady.figures / 4 + i], all), {});
    let lastSound = null;
    const showSound = () => {
      if (!soundReady) return;
      const now = soundFigures(), d = name => now[name] - (lastSound ? lastSound[name] : 0);
      say(`   sound: packets ${d('packets')} repaired ${d('repaired')} replaced ${d('replaced')} late ${d('late')} left ${d('left')} silent ${d('silent')} dry ${d('dry')} | hand-overs ${d('appends')} refused ${d('refused')}, wakes ${d('wakes')}, work ${(d('workUs') / 1000).toFixed(1)} ms, bent ${(d('bent') / 480).toFixed(1)} % | lead ${(now.leadUs / 1000).toFixed(1)} ms, spare ${(now.spareUs / 1000).toFixed(1)}`);
      lastSound = now;
    };
    const figures = () => FIGURES.reduce((all, name, i) => (all[name] = words[ready.figures / 4 + i], all), {});
    let last = null;
    const show = () => {
      if (!ready) return;
      const now = figures(), d = name => now[name] - (last ? last[name] : 0), n = d('frames') || 1;
      say(`frames ${d('frames')} (keys ${d('keys')}) lost ${d('lost')} left ${d('left')} refused ${d('refused')} | ${(d('kilobytes') * 8 / 1000).toFixed(1)} Mbit/s, packets ${d('packets')} missing ${d('missing')} repaired ${d('repaired')}`
        + ` | per frame: arrive ${(d('arriveUs') / n / 1000).toFixed(2)} ms, hold ${(d('holdUs') / n / 1000).toFixed(2)}, append ${(d('appendUs') / n).toFixed(0)} us, calls ${(d('calls') / n).toFixed(1)}, sleeps ${(d('sleeps') / n).toFixed(1)}, polls ${(d('polls') / n).toFixed(1)}`
        + ` | wait ${now.waitUs} us spread ${now.spreadUs}`);
      last = now;
      showSound();
    };
    const timer = setInterval(show, 1000);
    await new Promise(r => setTimeout(r, seconds * 1000));
    clearInterval(timer);
    Atomics.store(link, 1, 1);
    Atomics.add(link, 0, 1);
    Atomics.notify(link, 0);
    Atomics.store(words, ready.command / 4, 1);
    Atomics.store(soundWords, soundReady.command / 4, 1);
    await Promise.all([control.until('end'), video.until('end'), audio.until('end')]);
    say('all:', JSON.stringify(figures()), JSON.stringify(soundFigures()));
    // The TV of this stand never tells its refreshes. After twelve seconds the app counts them itself, at the rate that the menu has measured
    if (+process.env.RATE && seconds >= 14 && figures().where < 4) say('FAILED: the picture module does not know the rate of the TV');
    [video, audio, control].forEach(worker => worker.terminate());
    state.game = apps[0].id;
    return { video: video.memory, audio: audio.memory, control: control.memory };
  };
  let used = {};
  for (let i = 0; i < (+process.env.TIMES || 1); i++) used = await play(used);
  if (process.env.QUIT) say('quit:', await pcWorker.ask('quit', { pc }));
  process.exit(0);
})().catch(e => (console.error(e), process.exit(1)));
