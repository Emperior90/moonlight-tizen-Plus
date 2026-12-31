// The video player of the TV. A stream opens one, its workers fill it, and nobody uses it a second time.
'use strict';

const PLAYER_STEP = 5000;  // ms in which the page is awake: the TV needs far less than a second for each step

// What the player calls a format, best name first. Above some size and rate the TV wants to hear a higher level.
function formatNames({ codec, tenBit, width, height, fps }) {
  const pixels = width * height * fps, blocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const names = codec === 2 ? [pixels > 534773760 && 'av01.0.14M', 'av01.0.13M'].map(name => name && name + (tenBit ? '.10' : '.08'))
    : codec === 1 ? [pixels > 534773760 && 'L156', 'L153'].map(level => level && (tenBit ? 'hev1.2.4.' : 'hev1.1.6.') + level + '.B0')
      : [blocks * fps > 983040 && 'avc1.640034', (blocks > 8704 || blocks * fps > 522240) && 'avc1.640033', 'avc1.64002A'];
  return names.filter(Boolean).map(name => `video/mp4; codecs="${name}"`);
}
const soundFormat = channels => ({
  mimeType: 'audio/webm; codecs="pcm"', extradata: new Uint8Array(0), sampleFormat: 'SampleFormatS16',
  channelLayout: 'ChannelLayout' + { 2: 'Stereo', 6: '5_1', 8: '7_1' }[channels], samplesPerSecond: 48000,
});

// What the TV says about its player: [{ name, levels, can }]
const playerParts = () => tv('Videoplayer', () => Array.from(tizentvwasm.availableApis).map(part => ({ name: part.name, levels: Array.from(part.apiLevels), can: Array.from(part.features || []) })), []);

class Player {
  // `session` is shared with the workers: [0] = number of the session of the picture track, [1] = of the sound track.
  // `tell` hears 'open' (the picture track takes data from now on, a keyframe first), 'shut' and 'broken' (both with a text)
  constructor(parent, session, tell) {
    Object.assign(this, { session, tell, undo: [], checks: new Set(), failure: '', closed: false, quiet: false, numbers: [] });
    Log.once('Player: ' + playerParts().map(({ name, levels }) => `${name} ${levels.join('/')}`).join(', '));
    const Source = tizentvwasm.ElementaryMediaStreamSource;
    try {
      this.source = new Source('latency-mode-low', 'rendering-mode-media-element');
    } catch (e) {
      this.source = new Source('low-latency');
    }
    const video = this.video = document.createElement('video');
    video.tabIndex = -1;
    this.url = URL.createObjectURL(this.source);
    ['sourceclosed', 'sourceopenpending', 'sourceopen', 'sourceended', 'sourcedetached'].forEach(name => this.on(this.source, name, () => this.note(name)));
    this.on(this.source, 'error', e => this.fail('source ' + e.error + ' ' + e.message));
    this.on(video, 'error', () => this.fail('element ' + (video.error ? video.error.code + ' ' + video.error.message : '')));
    parent.appendChild(video);
  }

  note(text) {
    Log[this.quiet ? 'once' : 'say']('Player: ' + text);  // a trial says everything only once
  }

  on(target, name, how) {
    const heard = e => {
      how(e);
      [...this.checks].forEach(check => check());
    };
    target.addEventListener(name, heard);
    this.undo.push(() => target.removeEventListener(name, heard));
  }

  fail(text) {
    this.note(text);
    if (this.failure) return;
    this.failure = text;
    this.tell('broken', text);
  }

  // Waits until `test` is true. Every event of the player asks again, and so does every quarter of a second
  until(test, step) {
    return new Promise((done, broken) => {
      const end = (how, what) => {
        clearInterval(timer);
        this.checks.delete(check);
        how(what);
      };
      const check = () => {
        if (this.closed) end(broken, new Error('closed'));
        else if (this.failure) end(broken, new Error(this.failure));
        else if (test()) end(done);
      };
      let looks = PLAYER_STEP / 250;  // an interval doesn't catch up after the TV has let the page stand still
      const timer = setInterval(() => (--looks ? check() : end(broken, new Error('Keine Antwort: ' + step))), 250);
      this.checks.add(check);
      check();
    });
  }

  add(kind, config, place) {
    if (kind === 'picture' && playerParts().some(({ name, levels }) => name === 'ElementaryMediaStreamSource' && levels.includes(3))) config.decodingMode = 'hardware';
    const track = kind === 'picture' ? this.source.addVideoTrack(config) : this.source.addAudioTrack(config);
    this.on(track, 'sessionidchanged', e => Atomics.store(this.session, place, this.numbers[place] = e.sessionId));
    this.on(track, 'trackopen', () => {
      this.note(kind + ' open' + (document.hidden ? ', hidden' : ''));
      if (kind === 'picture') this.tell('open');
    });
    this.on(track, 'trackclosed', e => {
      this.note(`${kind} closed: ${e.reason}${document.hidden ? ', hidden' : ''}`);
      if (e.reason === 'sourceerror') this.fail(kind + ' track: ' + e.reason);
      else if (kind === 'picture') this.tell('shut', e.reason);
    });
    Atomics.store(this.session, place, this.numbers[place] = track.sessionId);
    return track;
  }

  // The numbers of the tracks once more, in case the TV changed one without a word: a track refuses everything that has the old one.
  // They go up, and a track may still show an old one after the event has told the new one. `lost`: whether nothing goes with the one in
  // use, for the picture and for the sound. That may have another reason, so the one that was told gets its turn again
  renumber(...lost) {
    [this.picture, this.sound].forEach((track, place) => {
      const number = track.sessionId, used = Atomics.load(this.session, place);
      if (lost[place] || number > used) Atomics.store(this.session, place, number === used ? this.numbers[place] : number);
    });
  }

  // Finds out what the player takes: the first of `formats` ({ codec, tenBit, width, height, fps }) that it accepts, and sound
  // with as many channels as wished or, if it refuses those, the next lower number. Nothing plays yet
  async prepare(formats, channels) {
    this.video.src = this.url;
    await this.until(() => this.source.readyState === 'closed', 'attach');
    for (const count of [8, 6, 2].filter(one => one <= channels)) {
      try {
        this.sound = this.add('sound', soundFormat(count), 1);
        this.channels = count;
        break;
      } catch (e) {
        this.note(this.why = `sound with ${count} channels refused: ${e.name} ${e.message}`);
      }
    }
    if (!this.sound) throw new Error('Der Fernseher nimmt keinen Ton an: ' + this.why);
    for (const format of formats) {
      const { width, height, fps } = format;
      for (const mimeType of formatNames(format)) {
        try {
          this.picture = this.add('picture', { mimeType, extradata: new Uint8Array(0), width, height, framerateNum: fps, framerateDen: 1 }, 0);
          this.name = mimeType;
          return format;
        } catch (e) {
          this.note(this.why = `${mimeType} ${width}x${height}@${fps} refused: ${e.name} ${e.message}`);
        }
      }
    }
    throw new Error('format');
  }

  async open() {
    const later = step => e => this.closed || (step === 'open' ? this.fail('open: ' + e.message) : this.note(step + ': ' + e.message));
    Promise.resolve(this.source.open()).catch(later('open'));
    await this.until(() => this.source.readyState === 'open-pending' || this.source.readyState === 'open', 'open');
    Promise.resolve(this.video.play()).catch(later('play'));
    await this.until(() => this.picture.isOpen && this.sound.isOpen, 'tracks');
  }

  // The stream asks every second. Should the TV refuse to count, the old figures have to do, or nobody would watch over it any more. They
  // are `blind` then: they stand, and what the picture does nobody knows. Should it begin anew, what it has counted before stays. A
  // total that is only a little lower than the last one is no new beginning. Nor is a zero: whether one follows, the next picture shows
  counters() {
    try {
      const quality = this.video.getVideoPlaybackQuality ? this.video.getVideoPlaybackQuality() : {};
      let taken = quality.totalVideoFrames || 0, dropped = quality.droppedVideoFrames || 0;  // the first contains the second
      if (!taken && this.told) taken = this.told, dropped = this.missed;
      else if (taken < this.told / 2) this.earlier = this.counted;
      else taken = Math.max(taken, this.told || 0);
      this.told = taken, this.missed = dropped;
      if (this.earlier) taken += this.earlier.taken, dropped += this.earlier.dropped;
      this.counted = { taken, dropped, shown: Math.max(0, taken - dropped), time: this.video.currentTime };
    } catch (e) {
      Log.once(`Der Fernseher zählt nicht: ${e.name} ${e.message}`);
      this.counted = Object.assign({ taken: 0, dropped: 0, shown: 0, time: 0 }, this.counted, { blind: true });
    }
    return this.counted;
  }

  // The workers must have stopped before
  close() {
    if (this.closed) return;
    this.closed = true;
    [...this.checks].forEach(check => check());
    const { video, source } = this, state = source.readyState;
    // The TV may refuse one of these after an error, and the others have to happen all the same
    for (const step of [() => this.undo.forEach(undo => undo()), () => video.pause(), () => video.removeAttribute('src'), () => video.load(), () => video.remove(),
      () => URL.revokeObjectURL(this.url), () => typeof source.destroy === 'function' && source.destroy()]) {
      try {
        step();
      } catch (e) {
        this.note(`closing (${state}): ${e.name} ${e.message}`);
      }
    }
  }
}
