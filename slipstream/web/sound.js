// The kinds of sound, and the test that shows which of them comes out of the loudspeakers. The TV takes 5.1 and 7.1 from an app
// without a word, but many Samsung TVs pass on only two channels of it, badly mixed. Nothing tells the app: somebody has to listen.
'use strict';

// `channels`: what the PC sends, `outputs`: what the TV gets. In `rear` the channels behind are hidden in stereo (core/audio.c)
const TONES = {
  stereo: { name: 'Stereo', channels: 2, outputs: 2, note: 'Der PC mischt den Ton. Passt immer, auch für Kopfhörer' },
  rear: { name: 'Raumklang in Stereo', channels: 6, outputs: 2, note: 'Versteckt die hinteren Kanäle im Stereoton. Eine Soundbar findet sie im Modus „Surround“' },
  '5.1': { name: '5.1', channels: 6, outputs: 6, note: 'Sechs einzelne Kanäle für Soundbar oder Verstärker' },
  '7.1': { name: '7.1', channels: 8, outputs: 8, note: 'Acht einzelne Kanäle. Über eARC gibt der Fernseher höchstens 5.1 weiter' },
};
const toneOf = (channels, outputs) => Object.values(TONES).find(one => one.channels === channels && one.outputs === outputs).name;

const PLACES = { FL: 'Vorne links', FC: 'Mitte', FR: 'Vorne rechts', SL: 'Links', ME: 'Du', SR: 'Rechts', BL: 'Hinten links', LFE: 'Subwoofer', BR: 'Hinten rechts' };

const Speakers = {
  // What the owner heard: { proven: [names of TONES], failed: [...], firmware }
  get heard() {
    return Object.assign({ proven: [], failed: [], firmware: '' }, Store.read('speakers', {}));
  },
  usable(name) {
    return name === 'stereo' || this.heard.proven.includes(name);
  },
  learn(name, fine) {
    const { proven, failed } = this.heard, others = list => list.filter(one => one !== name);
    Store.write('speakers', { proven: fine ? [...others(proven), name] : others(proven), failed: fine ? others(failed) : [...others(failed), name], firmware: App.firmware });
    Log.say(`Lautsprecher, ${TONES[name].name}: ${fine ? 'kommt an' : 'kommt nicht an'}`);
  },
  // The values for a setting, with what is known about each
  values() {
    const { proven, failed } = this.heard;
    return Object.entries(TONES).map(([name, { name: title, note }]) => [name, title,
      note + (name === 'stereo' ? '' : proven.includes(name) ? '. Geprüft: kommt an' : failed.includes(name) ? '. Geprüft: kam nicht richtig an' : '. Wird erst geprüft')]);
  },
  // An update of the TV can change what it passes on
  watchFirmware() {
    const heard = this.heard;
    if (!heard.proven.length && !heard.failed.length || heard.firmware === App.firmware) return;
    Store.write('speakers', Object.assign(heard, { firmware: App.firmware }));
    toast('Der Fernseher hat ein Update bekommen. Vielleicht gibt er den Ton jetzt anders weiter: Prüfe einmal die Lautsprecher (Einstellungen, Ton).');
  },

  // The whole test of one kind of sound. Resolves with true, false or, if it was left early, undefined
  async test(name) {
    const { outputs, name: title } = TONES[name], rear = name === 'rear';
    const go = await question(`${title} prüfen`, [
      rear ? 'Stelle die Soundbar auf „Surround“ (Taste SOUND MODE an ihrer Fernbedienung). Es rauscht gleich zweimal.'
        : 'Stelle die Soundbar auf „Standard“ (Taste SOUND MODE an ihrer Fernbedienung), denn nur dort verteilt sie nichts von selbst. Dann rauscht ein Lautsprecher nach dem anderen.',
      'Falls Q-Symphony an ist: für die Prüfung ausschalten, sonst spielen die Lautsprecher des Fernsehers mit.',
    ], [['Starten', true], ['Zurück', false]]);
    if (!go) return undefined;
    for (;;) {
      const end = await this.play(outputs, rear);
      if (end === 'left') return undefined;
      if (end !== 'end') {
        const refused = end === 'refused';
        await question(refused ? `Der Fernseher nimmt ${title} von dieser App nicht an` : 'Die Prüfung ging nicht', refused ? '' : end, [['Gut']]);
        return refused ? false : undefined;
      }
      const answer = await question(rear ? 'Kam das zweite Rauschen mehr von hinten oder von überall?' : 'Kam jedes Rauschen aus dem Lautsprecher, der im Bild leuchtete?',
        rear ? 'Das erste sollte von vorn aus der Mitte kommen.' : 'Auch die beiden hinteren?', [['Ja', true], ['Nein', false], ['Noch einmal', 'again']]);
      if (answer !== 'again') return answer;
    }
  },

  // Plays it in the same way as a stream, with a black picture beside the sound. Resolves with 'end', 'refused', 'left' or an error
  play(outputs, rear) {
    return new Promise(done => {
      const session = new Int32Array(new SharedArrayBuffer(8)), boxes = {}, begun = Date.now();
      const room = make('div', { class: 'room' }, Object.entries(PLACES).map(([place, text]) => boxes[place] = make('div', { class: 'place ' + place }, text)));
      if (outputs < 8) boxes.SL.className = boxes.SR.className = 'nothing';
      if (rear) boxes.FL.className = boxes.FR.className = boxes.LFE.className = 'nothing';
      const light = names => Object.entries(boxes).forEach(([place, box]) => box.classList.toggle('lit', names.includes(place)));
      let player = null, worker = null, over = false;
      const end = result => {
        if (over) return;
        over = true;
        if (worker) worker.terminate();
        if (player) player.close();
        settings('sound');
        done(App.hiddenAt > begun ? 'left' : result);  // behind another app the player breaks, and nobody hears the test
      };
      UI.show(sheet('speakers', (rear ? TONES.rear.name : toneOf(outputs, outputs)) + ' prüfen', [make('p', null, rear ? 'Es rauscht zweimal: erst vorn in der Mitte, dann hinten.' : 'Ein Lautsprecher nach dem anderen rauscht. Hier leuchtet, von wo es kommen soll.')],
        room, button('Abbrechen', () => end('left'))), { back: () => end('left') });
      const start = async () => {
        player = new Player(document.body, session, (what, text) => what === 'broken' && end(text));
        player.video.className = 'behind';
        await player.prepare([{ codec: 0, tenBit: false, width: 1280, height: 720, fps: 60 }], outputs);
        if (player.channels !== outputs) return end('refused');
        await player.open();
        if (over) return;
        worker = new Worker('speakers.js');
        worker.onerror = e => end(e.message);
        worker.onmessage = ({ data }) => {
          if (data.kind === 'speaker') light(data.name === 'front' ? ['FC'] : data.name === 'behind' ? ['BL', 'BR'] : [data.name]);
          else if (data.kind === 'refused') {
            Log.say('Lautsprecher: ' + data.text);
            if (data.what === 'sound') end('Der Fernseher hat den Ton nicht angenommen: ' + data.text);
          } else end('end');
        };
        worker.postMessage({ session, picture: player.picture.trackId, sound: player.sound.trackId, channels: outputs, rear });
      };
      start().catch(e => end(player && player.failure || e.message));
    });
  },

  // Somebody wants this kind of sound: it counts at once if it is known to arrive, otherwise after the test
  choose(name) {
    return this.usable(name) ? (Settings.set('tone', name), settings.draw()) : this.check(name);
  },
  async check(name) {
    const fine = await this.test(name);
    if (fine === undefined) return settings.draw();
    this.learn(name, fine);
    // What was chosen before stays if it is another kind that arrives
    const before = Settings.all.tone, stays = before !== name && this.usable(before) ? before : 'stereo';
    Settings.set('tone', fine ? name : stays);
    settings('sound');
    if (fine) return toast(name === 'rear' ? 'Das klappt. Lass die Soundbar auf „Surround“.' : `${TONES[name].name} kommt an. Im Modus „Standard“ spielt die Soundbar genau diese Kanäle, „Surround“ nutzt dazu alle Lautsprecher.`);
    if (stays !== 'stereo') return toast(`${TONES[name].name} kommt nicht an. Es bleibt bei ${TONES[stays].name}.`);
    // The other way to the speakers behind
    if (name !== 'rear' && !this.heard.failed.includes('rear')) {
      const next = await question(`${TONES[name].name} kommt nicht an`, ['Dann ist Stereo besser: Das mischt der PC selbst, und der Fernseher muss nichts umrechnen.',
        'Es gibt noch einen Weg zu den hinteren Lautsprechern: Raumklang, der im Stereoton versteckt ist. Soll ich den prüfen?'], [['Prüfen', true], ['Bei Stereo bleiben', false]]);
      if (next) return this.check('rear');
    }
    toast('Es bleibt bei Stereo. Stelle die Soundbar auf „Surround“, dann klingen auch die hinteren Lautsprecher mit.');
  },
};
