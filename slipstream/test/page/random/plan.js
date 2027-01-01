// From a number a world and the steps of a user. The same number always gives the same
const rand = seed => { let n = seed >>> 0; return () => { n = n + 0x6d2b79f5 | 0; let t = Math.imul(n ^ n >>> 15, 1 | n); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
const NAMES = ['The Witcher 3: Wild Hunt', 'Cyberpunk 2077', 'Steam Big Picture', 'Desktop', 'Playnite', 'Baldur\'s Gate 3', 'Forza Horizon 5', 'DOOM', 'ANNO 1800', 'Red Dead Redemption 2', 'God of War', 'It Takes Two', 'Hades', 'Celeste', 'Hollow Knight', 'Stray',
  'Elden Ring', 'Portal 2', 'Half-Life: Alyx', 'Grand Theft Auto V', 'Star Wars Jedi: Survivor', 'Alan Wake 2', 'Control', 'Metro Exodus Enhanced Edition', 'Ori and the Will of the Wisps', 'Assassin\'s Creed Valhalla', 'Death Stranding', 'Dying Light 2', 'F1 24', 'EA SPORTS FC 25',
  'Factorio', 'Satisfactory', 'Subnautica', 'Terraria', 'Valheim', 'No Man\'s Sky', 'Horizon Zero Dawn Remastered', 'Spider-Man', 'Tomb Raider', 'Ü'];
exports.plan = (seed, count = 60, style = '') => {
  const next = rand(seed * 7919 + 17), one = list => list[Math.floor(next() * list.length)], often = share => next() < share, between = (a, b) => a + next() * (b - a), int = (a, b) => Math.floor(between(a, b + 1));
  const howMany = style === 'first' ? 1 : one([0, 1, 1, 1, 1, 1, 1, 2, 2, 3]), pcs = [];
  for (let i = 0; i < howMany; i++) {
    const games = one([0, 1, 2, 3, 4, 4, 4, 5, 6, 8, 12, 20, 40]), names = NAMES.slice().sort(() => next() - 0.5).slice(0, games);
    if (games && often(0.8) && !names.includes('Desktop')) names[0] = 'Desktop';
    const apps = names.map((name, k) => ({ id: 100 * (i + 1) + k, name, hdr: true }));
    if (games > 2 && often(0.05)) apps[1].name = apps[2].name;
    const pictures = Object.fromEntries(apps.filter(() => next() < 0.7).map(a => [a.id, one(['big', 'big', 'big', 'wide', 'grey', 'bad', 'fails'])]));
    pcs.push({ id: 'PC' + i, pictures, name: one(['SPIELE-PC', 'DESKTOP-ABC1234', 'Gaming', 'PC']) + (i && often(0.8) ? i : ''), ip: '192.168.1.' + (20 + i), mac: `00:11:22:33:44:5${i}`, apps, game: games && often(0.2) ? one(apps).id : 0, up: often(0.8), refuses: often(0.05), knows: !often(0.06),
      wakes: often(0.8) ? int(2000, 45000) : 0, settles: often(0.3) ? int(500, 12000) : 0, infoMs: one([3, 8, 8, 8, 30, 200, 800, 2600]), launchMs: one([40, 60, 60, 400, 1500, 4000, 12000, 25000, 70000]), quitMs: one([20, 50, 50, 500, 3000, 12000, 29000]), appsMs: one([5, 10, 300, 3000]), pictureMs: one([5, 10, 100, 1000]),
      typesPin: one([1500, 6000, 20000, 60000, -1]), wrongPin: often(0.2) ? 1 : 0, noApps: often(0.02), strict: (seed + i) % 2 > 0, hdr: !often(0.2), moves: often(0.1) ? '192.168.1.' + int(50, 90) : '',
      launchOdd: often(0.25) ? [one([{ lost: true, ms: 800 }, { fails: 'pc-503', text: 'Failed to initialize video capture/encoding. Is a display connected and turned on?' }, { fails: 'pc-500', text: 'Failed to start the specified application' }, { fails: 'broken', text: 'broken -80' }, { ms: 30000 }, { fails: 'silent', text: 'silent', ms: 100000 }])] : [] });
  }
  const now = 1.79e12, stored = [];
  for (const pc of pcs) {
    if (style === 'first' || often(0.12)) continue;  // not paired yet
    const { id, name, ip, mac, apps } = pc, old = often(0.2) ? apps.slice(0, -1) : often(0.05) ? undefined : apps;
    stored.push({ id, name, ip, mac: often(0.12) ? undefined : mac, http: 47989, https: 47984, certificate: 'c' + id, identity: { certificate: 'c', key: 'k' }, apps: old, played: often(0.5) && old ? Object.fromEntries(old.filter(() => next() < 0.5).map(a => [a.name, { when: now - between(0, 20) * 86400000, seconds: int(10, 90000) }])) : undefined,
      marks: often(0.3) && old ? Object.fromEntries(old.filter(() => next() < 0.4).map(a => [a.name, one(['first', 'hidden'])])) : undefined, host: often(0.1) ? name : undefined, offUntil: often(0.05) ? now + int(-60000, 90000) : undefined, offKind: often(0.05) ? one(['/s', '/r']) : undefined, typing: often(0.03) || undefined });
  }
  const extra = rand(seed * 104729 + 5), some = share => extra() < share;
  for (const pc of pcs) if (some(0.3)) { const mine = stored.find(one => one.id === pc.id), real = pc.game && (pc.apps.find(a => a.id === pc.game) || {}).name !== 'Desktop'; if (mine && real && some(0.7)) mine.rests = pc.game, pc.away = true; else if (mine && pc.apps.length) { const other = pc.apps.find(a => a.id !== pc.game && a.name !== 'Desktop'); if (other) mine.rests = other.id; } }
  const s = {}, oddSettings = {}, put = (name, list) => { if (often(0.35)) s[name] = one(list); };
  put('size', [480, 720, 1080, 1440, 1800, 2160]); put('fps', [30, 60, 90, 120]); put('mbits', [5, 40, 150, 200]); put('codec', ['auto', 'av1', 'hevc', 'h264']); put('hdr', [true, false]); put('tenBit', [true, false]); put('full', [true, false]);
  put('tone', ['stereo', 'rear', '5.1', '7.1']); put('rumble', [true, false]); put('family', [0, 1, 2]); put('rest', [true, true, true, false]); put('even', [true, false]); put('reserve', [15, 25, 100]); put('light', [0, 1000, 4000]); put('sort', ['last', 'name', 'pc']);
  if (often(0.12)) for (const [name, list] of [['size', ['1080', null, 0, 999]], ['fps', ['60', null, 144, 0]], ['mbits', [null, '150', 0, 75]], ['codec', [2, null, 'vvc']], ['tone', [null, 5]], ['pads', [null, [], 'x', { a: null }]], ['sort', ['when', 3]], ['unknown', [1]]]) if (often(0.4)) s[name] = one(list), oddSettings[name] = true;
  const id = one(['Xbox Wireless Controller', 'Wireless Controller', 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)']);
  if (often(0.2) && !oddSettings.pads) s.pads = { [id]: often(0.5) ? { map: [1, 0, ...Array.from({ length: 14 }, (_, i) => i + 2)] } : { sticks: Array(4).fill([500, -30000, 31000]) } };
  const storage = {};
  if (stored.length || often(0.5)) storage.pcs = JSON.stringify(stored);
  if (Object.keys(s).length) storage.settings = JSON.stringify(s);
  if (often(0.3)) storage.speakers = JSON.stringify({ proven: often(0.5) ? ['5.1'] : [], failed: often(0.5) ? ['7.1'] : [], firmware: one(['T-X-1', 'T-X-0', '']) });
  if (often(0.2)) storage.playing = JSON.stringify({ since: now - 1000, starts: often(0.5) });
  const copies = {};
  if (often(0.15) && stored.length) copies.pcs = { at: now - 5000, text: JSON.stringify(stored.map(pc => Object.assign({}, pc, { name: pc.name + '!' }))) };
  if (often(0.05)) copies.settings = { at: now - 5000, text: '{"mbits":80}' };
  const conf = {
    style, seed, pcs, storage, copies, oddSettings,
    tv: { own: often(0.93) ? '192.168.1.5' : '', knowsNet: often(0.5), dns: often(0.5), moduleMs: one([20, 60, 300, 1500, 4000]), idbMs: often(0.03) ? -1 : one([5, 20, 100, 900, 3000]), noIdb: often(0.02), fullIdb: often(0.02), prepMs: one([10, 20, 60, 400]), openMs: one([30, 30, 100, 600, 4300]),
      most: one([8, 8, 6, 2]), deaf: often(0.08) ? { [one(['host.js', 'control.js', 'video.js', 'audio.js'])]: int(1, 2) } : {}, refusesAtOnce: often(0.1) ? [one(['av01', 'hev1', '.10"'])] : [], refusesPictures: often(0.1) ? [one(['av01', 'hev1', 'avc1'])] : [], playerRejects: often(0.05) ? 1 : 0, playerNever: often(0.05) ? 1 : 0,
      twin: often(0.3), twinMs: one([-12, 0, 5, 30, 90, 130]), hz: one([60, 60, 60, 60, 60, 50, 120, 59.94]), speakerRefuses: often(0.15), unread: seed % 5 === 3, pad: id, noPad: often(0.1), firstKeyAfter: one([10, 150, 320, 700, 1500, 5000]) },
    stream: { arrangedMs: one([30, 100, 700, 3000]), connectMs: one([10, 60, 400]), slowEnd: often(0.1) ? 900 : 0, lateWorkers: often(0.03) ? 2000 : 0, weak: often(0.02), odd: often(0.2) ? Array.from({ length: int(1, 8) }, () => ({ dies: { after: one([20, 400, 2500, 9000, 31000, 45000]), ...one([{ reason: 'gone' }, { reason: 'gone' }, { reason: 'gone' }, { reason: 'pc', code: 0x80030024 }, { player: 'error' }, { player: 'closed' }, { player: 'detached' }, { player: 'black' }, { crash: 'audio.js' }, { crash: 'video.js' }]) } })) : often(0.25) ? [one([{ fails: 'silent' }, { fails: 'key' }, { fails: 'refused' }, { hang: true }, { neverConnects: true }, { fails: 'codec' }])] : [] },
  };
  if (style === 'game') for (const pc of pcs) Object.assign(pc, { up: !often(0.1), refuses: false, knows: true, launchMs: one([60, 60, 400, 1500]), infoMs: one([3, 8, 8, 30]) });
  if (style === 'flow' || style === 'rest' || style === 'hammer') {
    const name = one(['play', 'leave', 'quit', 'off', 'homeOff', 'homeQuit', 'change', 'pair', 'away', 'leave', 'off', 'homeOff', 'check', 'speakers']), first = name === 'homeOff' || name === 'homeQuit' ? 3000 : 6000;
    const pc = pcs[0] || (pcs.push({ id: 'PC0', name: 'PC', ip: '192.168.1.20', mac: '00:11:22:33:44:50', apps: [{ id: 100, name: 'Desktop', hdr: true }, { id: 101, name: 'Hades', hdr: true }, { id: 102, name: 'Stray', hdr: true }], game: 0, up: true, knows: true, typesPin: 1500 }), pcs[0]);
    if (pc.apps.length < 2) pc.apps = [{ id: 100, name: 'Desktop', hdr: true }, { id: 101, name: 'Hades', hdr: true }];
    pcs.forEach(p => Object.assign(p, { up: name === 'play' || name === 'leave' ? p.up || often(0.5) : true, refuses: false, knows: name !== 'pair', noApps: false, launchMs: one([60, 60, 60, 400, 1500, 4000]), infoMs: one([3, 8, 8, 30, 200]), quitMs: one([20, 50, 500, 3000, 9000]), typesPin: one([400, 1500, 6000]), launchOdd: [] }));
    if (name === 'homeQuit') pc.game = one(pc.apps).id, pc.away = false;
    if (style === 'rest' || style === 'hammer') pcs.forEach(p => { if (p.apps.filter(a => a.name !== 'Desktop').length < 2) p.apps = [{ id: 100, name: 'Desktop', hdr: true }, { id: 101, name: 'Hades', hdr: true }, { id: 102, name: 'Stray', hdr: true }]; p.apps = p.apps.filter((a, i, all) => all.findIndex(b => b.name === a.name) === i); Object.assign(p, { up: true, game: 0, away: false }); });
    conf.storage = Object.assign({}, storage, { pcs: JSON.stringify(name === 'pair' ? [] : [{ id: pc.id, name: pc.name, ip: pc.ip, mac: pc.mac, http: 47989, https: 47984, certificate: 'c' + pc.id, identity: { certificate: 'c', key: 'k' }, apps: pc.apps, rests: pc.away ? pc.game : undefined }]) });
    conf.copies = {}; Object.assign(conf.tv, { firstKeyAfter: one([150, 700, 1500]), deaf: {}, idbMs: 20, noIdb: false, moduleMs: one([20, 60, 300]) }); Object.assign(conf.stream, { odd: [], weak: false, lateWorkers: 0 });
    const what = () => one(['back', 'back', 'ok', 'oks', 'arrow', 'play', 'chord', 'padB', 'hide', 'hide', 'hide', 'net', 'net', 'gone', 'gone', 'ends', 'ends', 'off', 'sunshine', 'player', 'player', 'crash', 'hangs', 'slow', 'display', 'other', 'list', 'unplug', 'mute']);
    const ms = kind => (kind === 'hide' ? one([60, 300, 1500, 5000, 9000, 11000, 30000, 700000]) : kind === 'net' ? one([300, 1500, 4000, 9000, 14000, 40000]) : kind === 'off' ? one([0, 0, 8000, 40000]) : kind === 'mute' ? 33000 : kind === 'player' || kind === 'crash' ? int(0, 19) : int(300, 15000));
    if (style === 'rest') {
      // Evenings with a game that rests: leaving in every way, coming back in every way, and trouble at any moment
      const pick = list => list[Math.floor(extra() * list.length)], ways = ['menu', 'menu', 'chord', 'twice', 'home', 'home', 'short', 'quit', 'ends'], then = ['back', 'back', 'back', 'other', 'off', 'oks', 'calm', 'sleeps', 'wait'];
      const rounds = Array.from({ length: pick([1, 2, 3, 4]) }, () => ({ long: pick([300, 2000, 2000, 9000, 66000]), leave: pick(ways), then: pick(then), wait: pick([0, 200, 900, 4000, 30000]), away: pick([10300, 11000, 12000, 60000, 650000]) }));
      const kinds = ['net', 'net', 'net', 'gone', 'ends', 'hide', 'hide', 'other', 'list', 'slow', 'back', 'ok', 'oks', 'crash', 'player', 'sunshine', 'off'], msOf = kind => (kind === 'net' ? pick([150, 400, 700, 1200, 3000, 9000, 20000]) : kind === 'hide' ? pick([300, 3000, 11000, 40000]) : kind === 'off' ? pick([0, 20000]) : kind === 'player' || kind === 'crash' ? Math.floor(extra() * 20) : 300 + Math.floor(extra() * 9000));
      conf.flow = { name: 'rests', game: 0, long: 0, away: 0, rounds, events: [], near: some(0.6) ? Array.from({ length: pick([1, 1, 2]) }, () => { const kind = pick(kinds); return { round: Math.floor(extra() * rounds.length), at: pick(['leave', 'leave', 'leave', 'back', 'play']), late: Math.round(extra() * pick([60, 400, 1500]) - 30), kind, ms: msOf(kind) }; }) : [] };
      return { conf, steps: [] };
    }
    if (style === 'hammer') {
      // A long game is over, and somebody goes on hammering on OK
      const pick = list => list[Math.floor(extra() * list.length)];
      conf.flow = { name: 'hammers', game: 0, long: 61000 + Math.floor(extra() * 20000), away: 0, events: [], how: pick(['ends', 'ends', 'quit']), gap: pick([70, 100, 130, 180, 240, 300, 350, 400, 450]), lasts: pick([2000, 6000, 12000, 20000]), ahead: pick([0, 300, 1000, 2500]), stick: pick(['', 'held', 'beside', 'around']) };
      return { conf, steps: [] };
    }
    let t = 0; conf.flow = { name, game: int(0, 11), long: one([200, 1500, 5000, 9000, 33000]), away: one([500, 4000, 9500, 12000, 60000, 650000]), events: Array.from({ length: one([1, 1, 2, 2, 3]) }, () => { const kind = what(); t += Math.round(between(20, often(0.5) ? 700 : first)); return [t, kind, ms(kind)]; }) };
  }
  const steps = style === 'flow' ? [] : Array.from({ length: count }, () => ({ w: Math.round(next() < 0.45 ? next() * 60 : next() < 0.75 ? next() * 700 : next() * 3000), r: Array.from({ length: 6 }, () => Math.round(next() * 1e4) / 1e4) }));
  return { conf, steps };
};
