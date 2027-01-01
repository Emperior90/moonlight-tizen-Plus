// Runs in the page after the scripts of the app are there: the impatient user, and the checks. `await sim.play(steps)` does the steps,
// `await sim.finish()` goes home, compares the words with the world, starts a game once more and looks for what was left behind
(() => {
const { clock, note, fault } = sim, W = 1920, H = 1080;
const keyEvent = (type, code, { repeat = false, key = '', name = '' } = {}) => {
  const names = { 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 13: 'Enter', 27: 'Escape', 10009: 'XF86Back', 415: 'MediaPlay', 10252: 'MediaPlayPause', 405: 'ColorF2Yellow', 403: 'ColorF0Red', 65376: 'Done', 65385: 'Cancel', 32: ' ' };
  const e = new KeyboardEvent(type, { keyCode: code, which: code, key: key || names[code] || '?', code: name || (code < 256 ? names[code] || '' : ''), repeat, bubbles: true, cancelable: true });
  Object.defineProperty(e, 'timeStamp', { value: clock.t });
  (document.activeElement || document.body).dispatchEvent(e);
};
const guarded = async how => { how(); await settle(); };
const settle = () => sim.run(0);
const key = async (code, ms = 60, more) => { note('key', code); keyEvent('keydown', code, more); await sim.run(ms); keyEvent('keyup', code, more); await sim.run(0); };
const OK = 13, BACK = 10009, UP = 38, DOWN = 40, LEFT = 37, RIGHT = 39;
const pads = sim.padNow = {};
const TWIN = { 0: OK, 1: BACK, 12: UP, 13: DOWN, 14: LEFT, 15: RIGHT };
const press = async (list, ms = 80, i = 0) => {
  note('pad', i, list.join('+'), ms); const base = pads[i] || {}, twins = CONF.tv.twin ? list.map(b => TWIN[b]).filter(Boolean) : [], late = CONF.tv.twinMs || 0, before = sim.pressed.length;
  if (late < 0) twins.forEach(code => keyEvent('keydown', code)), await sim.run(-late);
  sim.pad(i, Object.assign({}, base, { buttons: list }));
  if (late >= 0) twins.forEach(code => setTimeout(() => keyEvent('keydown', code), late));
  await sim.run(ms);
  sim.pad(i, Object.assign({}, base, { buttons: [] }));
  twins.forEach(code => setTimeout(() => keyEvent('keyup', code), Math.max(0, late)));
  await sim.run(twins.length ? Math.max(0, late - ms) + 20 : 0);
  if (list.length === 1 && list[0] === 0 && sim.pressed.slice(before).filter(p => !/choice field/.test(p.text)).length > 1) fault('one press did two things', sim.pressed.slice(before).map(p => p.text + ' @ ' + p.layer));
};
const stick = async (axes, ms, i = 0) => { note('stick', axes.join(), ms); sim.pad(i, Object.assign({}, pads[i], { axes })); await sim.run(ms); sim.pad(i, Object.assign({}, pads[i], { axes: [0, 0, 0, 0] })); await sim.run(0); };
const mouse = (type, x, y, detail = 1, target) => { const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, detail, button: 0, movementX: 15, movementY: 9 }); Object.defineProperty(e, 'timeStamp', { value: clock.t }); (target || document.elementFromPoint(x, y) || document.body).dispatchEvent(e); };
const click = async (x, y) => { note('click', Math.round(x), Math.round(y)); mouse('mousemove', x - 15, y - 9); await sim.run(16); mouse('mousemove', x, y); await sim.run(20); mouse('mousedown', x, y); await sim.run(50); mouse('mouseup', x, y); mouse('click', x, y); await sim.run(0); };
Object.assign(sim, { key, press, stick, click, keyEvent });

const kind = () => { const top = UI.top; if (!top) return 'none'; const c = top.root.className; return /veil/.test(c) ? 'question' : /menu/.test(c) ? (Play.now && Play.now.menu === top ? 'gamemenu' : 'list') : /begin/.test(c) ? 'begin' : /clear/.test(c) ? 'stream' : top.root.querySelector('.shelf') ? 'home' : /screen (?!lead)(\w+)/.test(c) ? RegExp.$1 : top.root.querySelector('.log') ? 'log' : top.root.querySelector('.side') ? 'settings' : c; };
sim.kind = kind;
const dialog = () => { const box = UI.top && UI.top.root.querySelector('.box h2'); return box ? box.innerText : ''; };

// ---- what must always be true ----
const words = [];
sim.check = (where = '') => {
  if (!UI.layers.length) return clock.t > 0 && fault('no screen at all', where);
  const top = UI.top, choices = UI.choices(top), on = [...document.querySelectorAll('.choice.on')], k = kind();
  if (choices.length && on.length !== 1) fault(`${on.length} chosen things`, [k, on.map(o => o.innerText.slice(0, 30)), choices.length, where]);
  else if (choices.length && (!top.root.contains(on[0]) || top.focus !== on[0])) fault('the chosen thing is not the one that has the keys', [k, on[0].innerText.slice(0, 40), top.focus && top.focus.innerText.slice(0, 40)]);
  else if (choices.length) {
    const box = on[0].getBoundingClientRect(), seen = Math.max(0, Math.min(W, box.right) - Math.max(0, box.left)) * Math.max(0, Math.min(H, box.bottom) - Math.max(0, box.top));
    if (seen < 0.4 * Math.min(box.width * box.height, W * H)) fault('the chosen thing is not on the screen', [k, on[0].innerText.slice(0, 40), Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)]);
  } else if (on.length) fault('something is chosen that is not on top', [k, on.map(o => o.innerText.slice(0, 30))]);
  const text = k === 'log' ? '' : document.body.innerText, bad = /undefined|NaN|\[object|Infinity|\bnull\b/.exec(text);
  if (bad) fault('odd word on the screen: ' + bad[0], [k, text.slice(Math.max(0, bad.index - 60), bad.index + 60).replace(/\s+/g, ' ')]);
  // Two streams, or what is left of one
  const alive = file => sim.workers.filter(w => w.file === file && !w.dead);
  if (alive('video.js').length > 1 || alive('control.js').length > 1 || alive('audio.js').length > 1) fault('two streams at once', [alive('video.js').length, alive('control.js').length]);
  const players = sim.players.filter(p => !p.dead);
  if (players.length > 1) fault('two players at once', [k, players.length]);
  const streaming = document.body.classList.contains('streaming');
  if (streaming && !(Play.now && Play.now.stream && UI.layers[0].root.matches('.clear'))) fault('the page is clear without a stream', [k, !!Play.now]);
  if (!streaming && UI.layers[0].root.matches('.clear') && !(Play.now && Play.now.stream && !Play.now.stream.over) && (sim.clearSince = sim.clearSince || clock.t) < clock.t - 1500) fault('a clear screen without a stream', [k, clock.t - sim.clearSince]);
  if (!UI.layers[0].root.matches('.clear') || streaming) sim.clearSince = 0;
  if (Play.now || !/^(begin|stream)$/.test(k)) sim.staleSince = 0;
  if (!Play.now) {
    // The new screen follows without a pause, but this look can come in between
    if (/^(begin|stream)$/.test(k) && (sim.staleSince = sim.staleSince || clock.t) < clock.t) fault('nothing plays, and the screen of a start is still there', k);
    if (document.querySelector('.notice')) fault('a notice of the stream is left', document.querySelector('.notice').innerText);
    if (document.querySelector('.numbers')) fault('the figures of the stream are left', k);
    // „Fernseher prüfen“ plays a film of its own, and ends it a moment after somebody has left the page
    const film = document.querySelector('video:not(.behind)'), checks = document.querySelector('.told .facts') && !/Fertig/.test(document.querySelector('.told').innerText);
    if (!film || checks) sim.filmSince = clock.t; else if (clock.t - (sim.filmSince || 0) > 500) fault('the picture of a stream is left', k);
    if (!App.saver) fault('the screen saver stays off');
  } else if (streaming && App.saver) fault('the screen saver runs during a stream');
  const pads = Play.now && Play.now.stream && !Play.now.stream.over && Play.now.stream.input;
  if (!streaming && !MenuPads.timer) fault('nobody reads the controllers for the menus', k);
  if (streaming && !MenuPads.timer && (UI.layers.length > 1 || Play.now.sending)) fault('nobody reads the controllers for the menu over the game', k);
  if (streaming && UI.layers.length === 1 && !Play.now.sending && MenuPads.timer) fault('the menus read the controllers during a game', k);
  if (streaming && pads && !sim.hidden && UI.layers.length === 1 && !Play.now.sending && !Play.now.gone && pads.paused) fault('the game gets no buttons though no menu is open', k);
  if (streaming && pads && UI.layers.length > 1 && !pads.paused) fault('a menu is open, and the game gets the buttons', k);
  if (k === 'home' && !document.querySelector('.tile.wide') && document.querySelector('.tile')) fault('no game stands wide', where);
  if (k === 'home') {
    const wide = document.querySelectorAll('.tile.wide'), title = document.querySelector('.about h1').innerText.replace(/[\s\u00ad-]+/g, ' ').trim(), name = wide[0] && wide[0].querySelector('.name').innerText.replace(/[\s\u00ad-]+/g, ' ').trim();
    if (wide.length > 1) fault('several games stand wide', wide.length);
    if (wide.length && title !== name) fault('the words beside belong to another game', [title, name]);
    if (on[0] && on[0].matches('.tile') && on[0] !== wide[0]) fault('the chosen game is not the wide one', [on[0].innerText, name]);
  }
};

// ---- a game that rests ----
const actOf = UI.act;
UI.act = function (name, repeated) {
  if (name === 'ok' && !repeated) sim.okBefore = sim.okAt, sim.okAt = clock.t;
  sim.inAct = true; try { return actOf.call(this, name, repeated); } finally { sim.inAct = false; }
};
sim.rule = () => {
  const now = Play.now, t = clock.t, stream = now && now.stream, p = now && sim.pcs.find(one => one.id === now.pc.id);
  // Whoever plays sees the game. Left out: somebody pressed Win + D in the menu, and what was decided: a PC that confirmed too late
  const plays = p && !now.power && !now.gone && !sim.hidden && stream && stream.playing && !stream.over && t - stream.playing > 1500 && p.up && sim.net && p.session && p.game === now.app.id && !p.byHand;
  if (plays && p.away) { const said = Log.lines.filter(l => /Das Spiel (ist minimiert|kommt wieder)/.test(l[1])).slice(-1)[0], last = sim.winDs.filter(one => one.pc === p.id).slice(-2); fault(said && /kommt wieder/.test(said[1]) ? 'the return has hidden the game' : 'the game stays minimized after the return (the PC confirmed too late)', [p.name, last, said]); }
  if (!now) for (const one of sim.pcs) if (one.up && one.held && one.held.keys.size) fault('a key stays pressed at the PC', [one.name, [...one.held.keys]]);
  // What the start screen claims
  const pc = Pcs.active, world = pc && sim.pcs.find(one => one.id === pc.id), line = (document.querySelector('.about .state') || {}).innerText || '';
  const claims = !now && world && /noch offen, aber minimiert/.test(line) && world.game && !world.away && !world.byHand && world.up && sim.net; if (!claims) sim.claimedSince = 0; else if (!sim.claimedSince) sim.claimedSince = t; else if (t - sim.claimedSince > 13000) fault('the start screen says that the game is minimized, and it is not', [line, world.game, pc.rests]);
};
// How often a game was started (see 'press' in world.js)
const { start } = Play;
sim.starts = 0;
Play.start = function (...more) { sim.starts++; return start.apply(this, more); };

// ---- the input: nothing reaches the game that was meant for a menu ----
const send = Input.prototype.send;
Input.prototype.send = function (channel, bytes) {
  const view = new DataView(bytes.buffer), code = view.getUint32(4, true), open = UI.layers.length > 1 || Play.now && Play.now.sending && document.body.classList.contains('streaming') || sim.hidden;
  if (open && code === 0x0c && (view.getUint16(16, true) || view.getUint16(18, true) || view.getUint16(30, true) || [20, 22, 24, 26].some(at => Math.abs(view.getInt16(at, true)) > 1500))) fault('buttons reach the game while a menu is open or the app is hidden', [kind(), view.getUint16(16, true), sim.hidden]);
  const from = new Error().stack;
  if (open && (code === 7 || code === 8 || code === 10 || code === 0x55000001)) fault('the mouse reaches the PC while a menu is open', [kind(), code]);
  if (open && code === 3 && !/chord|press|type|switchOff|textPanel|keysPanel/.test(from)) fault('a key reaches the PC while a menu is open', [kind()]);
  return send.call(this, channel, bytes);
};

// ---- what the app says is true at the moment when it says it ----
let saidToast = null, saidTitle = null, saidNotice = '';
const nowPc = () => Play.now ? sim.pcs.find(p => p.id === Play.now.pc.id) : Pcs.active && sim.pcs.find(p => p.id === Pcs.active.id);
const gameName = p => { const app = p && p.game && p.apps.find(a => a.id === p.game); return app ? app.name : p && p.game ? '?' + p.game : ''; };
const lately = {}; sim.lately = lately;  // when something was so for the last time
sim.glance = () => {
  const t = clock.t, p = nowPc();
  sim.rule();
  if (p) { const reachable = sim.net && p.up && !p.refuses && p.ip === (Play.now ? Play.now.pc : Pcs.active).ip; lately[p.id + (reachable ? ' there' : ' away')] = t; if (!p.up) lately[p.id + ' off'] = t; if (p.refuses) lately[p.id + ' refuses'] = t; if (p.game) lately[p.id + ' plays ' + gameName(p)] = lately[p.id + ' plays'] = t; else lately[p.id + ' idle'] = t; if (!p.knows) lately[p.id + ' unknown'] = t; }
  if (Play.now && Play.now.gone && !Play.now.goneAt) Play.now.goneAt = t;
  // Whoever comes back into a game had the PC awake: nothing switches it on again unless somebody says so. Nor does anything wake it to switch it off
  const woken = sim.commands.filter(c => c.kind === 'wake').length; if (woken > (sim.wokenThen || 0) && Play.now && (Play.now.total || Play.now.power)) fault('woken without a question', [Math.round(t)]);
  sim.wokenThen = woken;
  // For the sound a stream breaks off once in a game, and not again and again
  if (Play.now && Play.now.stream && Play.now.stream.over && /keinen Ton mehr/.test(Play.now.stream.over.text) && Play.now.stream !== sim.mutest) { sim.mutest = Play.now.stream; if (Play.now.wasMute) fault('a second new player for the sound', [Math.round(t)]); Play.now.wasMute = true; }
  if (CONF.keepsOld && t - (sim.keptAt || -1e9) > 900) { sim.keptAt = t; (sim.kept = sim.kept || []).push([t, Object.fromEntries(Object.keys(localStorage).map(name => [name, localStorage.getItem(name)]))]); if (sim.kept.length > 60) sim.kept.shift(); }
  // ---- nobody waits long while everything is well ----
  const S = CONF.stream || {}, well = p && sim.net && !sim.hidden && p.up && !p.refuses && p.knows && p.display && p.infoMs < 1500 && p.launchMs <= 4000 && p.quitMs <= 4000 && !(p.launchOdd || []).length && !(clock.t < p.oddUntil) && !(t - sim.hungAt < 40000) && !sim.commands.some(c => c.kind === 'launch' && !c.answered && clock.t - c.t < 145000) && !(S.odd || []).length && !sim.weak && !S.weak && !sim.full && !sim.standsStill && !sim.hangs && !sim.log.some(([, x]) => /worker hangs/.test(x))
    && p.ip === (Play.now ? Play.now.pc : Pcs.active).ip && !Object.values(CONF.tv.deaf || {}).some(Boolean) && !(CONF.tv.playerNever || 0) && (CONF.tv.openMs || 0) < 3000 && !(CONF.tv.refusesPictures || []).length;
  if (!well) sim.wellSince = 0; else if (!sim.wellSince) sim.wellSince = t;
  const waits = kind() === 'begin' ? 'begin' : kind() === 'stream' && !(sim.workers.some(w => w.file === 'video.js' && !w.dead && w.flows)) ? 'a stream without pictures' : '';
  if (waits !== sim.waits) sim.waits = waits, sim.waitsSince = t;
  if (waits && sim.wellSince && t - Math.max(sim.waitsSince, sim.wellSince) > (+CONF.patience || 27000)) fault('waits though all is well: ' + waits, [(document.querySelector('.step') || {}).innerText, Math.round(t - Math.max(sim.waitsSince, sim.wellSince))]);
  // The picture moves as long as the PC sends and the player shows what it takes
  const last = sim.players[sim.players.length - 1], moves = !last || last.dead || last.black || last.shown !== sim.shownThen, can = document.body.classList.contains('streaming') && sim.workers.some(w => w.file === 'video.js' && !w.dead && w.flows) && !sim.weak && !sim.full && !sim.standsStill;
  if (moves || !can || !sim.wellSince) sim.shownThen = last ? last.shown : 0, sim.shownAt = t;
  else if (t - Math.max(sim.shownAt, sim.frozenAt || 0) > 5000) fault('the picture stands though all is well', [Math.round(t - sim.shownAt), last.readyState]);
  const toastBox = document.querySelector('.toast'), box = UI.top && UI.top.root.matches('.veil') ? UI.top.root : null;
  if (toastBox && toastBox !== saidToast) { saidToast = toastBox; note('TOAST', toastBox.innerText); judge(toastBox.innerText, p, 'toast'); }
  if (box && box !== saidTitle) { saidTitle = box; const words = box.innerText.replace(/\s+/g, ' '); note('DIALOG', words); judge(words, p, 'dialog'); }
  const notice = (document.querySelector('.notice') || {}).innerText || ''; if (notice !== saidNotice) { saidNotice = notice; if (notice) note('NOTICE', notice); }
};
const ago = (what, p) => clock.t - (lately[p.id + ' ' + what] === undefined ? -1e9 : lately[p.id + ' ' + what]);
function judge(text, p, where) {
  if (!p) return;
  const wrong = why => fault('not true: ' + text.slice(0, 60), [why, text.slice(0, 160), { up: p.up, net: sim.net, game: gameName(p), knows: p.knows, refuses: p.refuses }]);
  const orders = sim.commands.filter(c => c.kind === 'shutdown' && c.pc === p.id && clock.t - c.t < 200000);
  let m;
  if ((m = /^Sunshine hat (.*) beendet\.$/.exec(text)) && gameName(p) === m[1]) wrong('it still runs');
  // What ended behind another app is told on the return, and by then somebody can have started it again
  const last = words => Math.max(-1, ...sim.log.filter(([, x]) => x === words).map(([t]) => t)), away = clock.t - last('SHOWN') < 1000 ? clock.t - last('HIDDEN') : 0;
  if (/wurde am PC beendet|läuft am PC nicht mehr/.test(text) && (m = /^(.*?) (?:wurde am PC beendet|läuft am PC nicht mehr)/.exec(text)) && gameName(p) === m[1] && ago('idle', p) > 200 + p.infoMs + away
    && clock.t - last(`${p.name} game ends ${p.game}`) > 1000 + away) wrong('it still runs');  // it can also have ended for another one, and be back
  const stopped = Math.max(0, ...sim.pressed.filter(one => one.text === 'Trotzdem starten').map(one => one.t));  // so somebody said
  const goes = orders.some(c => c.t > stopped && clock.t - c.t < 120000);  // so long the app counts. An older order is over, and words about a new one mean that
  if (/Der PC bleibt an/.test(text) && goes) wrong('it got the command');
  if (/1,5 Minuten sollte er/.test(text) && !orders.length && p.up && sim.net) wrong(sim.commands.some(c => c.kind === 'shutdown') ? 'the command is long ago' : 'it never got the command');
  if (/Der PC wurde nicht (aus|neu)/.test(text) && goes) wrong('it got the command');
  if (/Am PC läuft das Spiel weiter/.test(text) && ago('idle', p) < clock.t && !p.game && ago('plays ' + (Play.now ? Play.now.app.name : ''), p) > 20000) wrong('no game runs');
  if (/^Der PC antwortet nicht/.test(text) && clock.t - last('SHOWN') > 1000  /* after a long time behind another app it hasn't asked yet */ && !/ Nochmal Zurück$/.test(text)  /* while pairing, and that can be another PC than the chosen one */ && !Log.lines.some(l => /launch: broken/.test(l[1])) && clock.t - (sim.frozenAt || -1e9) > 60000 && !sim.log.some(([, x]) => /worker hangs/.test(x)) && ago('away', p) > 200000 && ago('slow', p) > 15000 && p.infoMs < 2000 && !(p.launchOdd || []).length && !sim.commands.some(c => c.kind === 'launch' && clock.t - c.t < 200000 && (!c.answered || c.answered > c.t + 2000)) && !sim.commands.some(c => c.kind === 'quit' && clock.t - c.t < 60000)) wrong('it was always there');
  if (/^Das Spiel ließ sich am PC nicht starten.*Zum Desktop/s.test(text) && where === 'dialog') { const last = sim.commands.filter(c => c.kind === 'launch').pop(); if (last && last.pc === p.id && sim.nameOf(p, last.app) === 'Desktop' && Pcs.desktop(Pcs.active) && Pcs.desktop(Pcs.active).id === last.app) wrong('it was the desktop, and the way there would lead in a circle'); }
  if (/niemand angemeldet/.test(text) && p.signedAt && clock.t - p.signedAt > -9000 && clock.t - p.signedAt < 9000 && !(p.launchOdd || []).length && performance.now() - (App.awoke || -1e9) < 30000) wrong('a moment later somebody is');  // only if the app could see that it has just woken up
  if (/^Sunshine läuft am PC nicht/.test(text) && ago('refuses', p) > 30000 && !p.device && !(clock.t - sim.pairsAt < 1000)) wrong('it runs');  // somebody can also pair another PC than this one
  if (/^Der PC ist nicht aufgewacht/.test(text) && ago('off', p) > 60000 && ago('away', p) > 60000 && ago('slow', p) > 15000 && p.infoMs < 1900) wrong('it is awake');
  if (/kennt diesen Fernseher nicht/.test(text) && ago('unknown', p) > 200000) wrong('it knows it');
  if (/^Das Spiel wurde gleich wieder beendet/.test(text) && p.game && Play.now && gameName(p) === Play.now.app.name) wrong('it runs');
  if (/^Es kommt kein Bild an/.test(text) && !p.game) wrong('no game runs');
  if (/^Die Verbindung reißt immer wieder ab/.test(text) && p.up && sim.net && p.game) { const last = sim.commands.filter(c => c.kind === 'launch').pop(); if (last && last.pc === p.id && last.app !== p.game && ago('plays ' + sim.nameOf(p, last.app), p) > 3000) wrong('another game runs there'); }
  if (/läuft noch /.test(text) && where === 'dialog' && ago('idle', p) < clock.t && !p.game && ago(/^Ein anderes Programm/.test(text) ? 'plays' : 'plays ' + text.split(' läuft noch')[0], p) > 5000) wrong('nothing runs');
  if (/PC ausschalten\?/.test(text) && p.knows && p.game && !/wird dabei beendet/.test(text) && ago('idle', p) > 13000 && ago('away', p) > 13000 && ago('unknown', p) > 13000 && clock.t - (p.starting || -1e9) > 13000 && p.infoMs < 2000) wrong('a game runs, and the question does not say that it will end');
  if (/ist nicht ausgegangen/.test(text) && !p.up) wrong('it is off');
}

// ---- the user ----
const pick = (list, r) => list[Math.min(list.length - 1, Math.floor(r * list.length))];
const weigh = (list, r) => { const all = list.reduce((n, [w]) => n + w, 0); let at = r * all; for (const [w, what] of list) if ((at -= w) < 0) return what; return list[list.length - 1][1]; };
// What a step means depends on what is on the screen and on its own numbers r[0..5] alone
async function act(r) {
  const k = kind(), way = pick([LEFT, RIGHT, UP, DOWN], r[2]), hold = 20 + r[3] * 140;
  const some = async (ways = [LEFT, RIGHT, UP, DOWN]) => { const n = 1 + Math.floor(r[4] * 5), code = pick(ways, r[2]); for (let i = 0; i < n; i++) await key(code, 20 + r[3] * 60), await sim.run(r[5] * 60); };
  const ok = async () => { if (/beenden\?$/.test(dialog()) && /Slipstream/.test(dialog()) && UI.top.focus && UI.top.focus.innerText === 'Beenden') return key(BACK, hold); return r[3] < 0.6 ? key(OK, hold) : press([0], hold); };
  // Any choice of this screen, as if somebody had gone there with the arrows
  const jump = async () => { const all = UI.choices(UI.top); if (!all.length) return key(way, hold); UI.select(pick(all, r[2])); await sim.run(r[5] * 100); if (r[1] < 0.75) return ok(); };
  const back = () => (r[3] < 0.6 ? key(BACK, hold) : press([1], hold));
  const point = async () => { const all = UI.top ? UI.choices(UI.top) : []; if (!all.length || r[4] < 0.1) return click(r[2] * W, r[5] * H); const b = pick(all, r[2]).getBoundingClientRect(); await click(Math.max(2, Math.min(W - 2, b.left + b.width * (0.2 + 0.6 * r[5]))), Math.max(2, Math.min(H - 2, b.top + b.height * (0.2 + 0.6 * r[4])))); };
  const world = async () => {
    const pc = pick(sim.pcs, r[4]); if (!pc) return;
    const what = weigh([[2, 'off'], [2, 'on'], [3, 'ends'], [2, 'netout'], [1, 'forget'], [1, 'refuse'], [1, 'back'], [2, 'starts'], [2, 'display'], [1, 'slow'], [1, 'list'], [1, 'moves'], [1, 'odd']], r[2]);
    note('WORLD', what, pc.name);
    if (what === 'off') sim.goesDown(pc);
    if (what === 'on') pc.up = true;
    if (what === 'ends') sim.endGame(pc);
    if (what === 'netout') { sim.net = false; note('network gone'); setTimeout(() => { sim.net = true; note('network back'); }, 500 + r[5] * 25000); }
    if (what === 'forget') pc.knows = false;
    if (what === 'refuse') pc.refuses = true, pc.session && pc.session.bye('gone', 0), pc.game = 0;
    if (what === 'back') pc.refuses = false, pc.knows = true;
    if (what === 'starts' && pc.up && pc.apps.length && !pc.game) pc.game = pick(pc.apps, r[5]).id, pc.away = pc.byHand = false;
    if (what === 'display') { pc.display = false; setTimeout(() => (pc.display = true), 500 + r[5] * 30000); }
    if (what === 'slow') lately[pc.id + ' slow'] = clock.t, pc.infoMs = pick([5, 300, 1500, 3000], r[5]), pc.launchMs = pick([50, 2000, 9000, 30000], r[3]);
    sim.nameOf(pc);
    if (what === 'list' && pc.apps.length) pc.apps = r[5] < 0.4 ? pc.apps.slice(1) : r[5] < 0.7 ? pc.apps.map(a => Object.assign({}, a, { id: a.id + 5000 })) : pc.apps.concat({ id: 77777, name: 'Neues Spiel', hdr: false });
    if (what === 'moves') pc.ip = pc.ip.replace(/\d+$/, String(100 + Math.floor(r[5] * 100)));
    if (what === 'odd') pc.launchOdd = [pick([{ lost: true, ms: 1500 }, { fails: 'pc-503', text: 'Failed to initialize video capture/encoding. Is a display connected and turned on?' }, { fails: 'broken', text: 'broken -80' }, { ms: 20000 }], r[5])];
  };
  const trouble = async () => { const what = weigh([[3, 'gone'], [2, 'pc'], [1, 'code'], [2, 'error'], [2, 'closed'], [1, 'detached'], [1, 'black'], [2, 'reopen'], [1, 'quiet'], [1, 'number'], [1, 'still'], [1, 'full'], [1, 'weak'], [2, 'mute'], [1, 'crash']], r[2]); note('TROUBLE', what);
    if (what === 'mute') return sim.mute = true, void setTimeout(() => (sim.mute = false), 1000 + r[5] * 29000);
    if (what === 'crash') return sim.crash(pick(['control.js', 'video.js', 'audio.js', 'host.js'], r[5]));
    if (what === 'weak') return sim.weak = true, void setTimeout(() => (sim.weak = false), 1000 + r[5] * 19000);
    const pc = sim.pcs.find(p => p.session);
    if (what === 'gone') return pc && pc.session.bye('gone', 0); if (what === 'pc') return pc && sim.endGame(pc); if (what === 'code') return pc && pc.session.bye('pc', 0x80030024);
    if (what === 'still') return sim.standsStill = true, void setTimeout(() => (sim.standsStill = false), 1000 + r[5] * 9000); if (what === 'full') return sim.full = true, void setTimeout(() => (sim.full = false), 1000 + r[5] * 9000);
    sim.breakPlayer(what); };
  const hide = async () => { const ms = pick([80, 600, 3000, 9000, 12000, 40000, 700000], r[2]), frozen = r[3] < 0.4, pc = k === 'stream' && r[5] < 0.4 && sim.pcs.find(p => p.session); sim.hide(true); if (pc) sim[r[5] < 0.2 ? 'sleeps' : 'goesDown'](pc); if (frozen) await sim.run(20 + r[4] * 200), sim.freeze(ms); else await sim.run(ms); sim.hide(false); await sim.run(0); };
  const what = {
    home: [[30, 'ok'], [30, 'move'], [10, 'jump'], [4, 'back'], [8, 'point'], [6, 'world'], [4, 'hide'], [2, 'other'], [3, 'power']],
    question: [[45, 'ok'], [22, 'move'], [12, 'jump'], [16, 'back'], [8, 'point'], [2, 'world'], [2, 'hide']],
    list: [[35, 'ok'], [30, 'move'], [20, 'jump'], [10, 'back'], [8, 'point'], [1, 'hide']],
    gamemenu: [[30, 'ok'], [30, 'move'], [22, 'jump'], [7, 'back'], [7, 'point'], [3, 'trouble'], [3, 'world'], [3, 'hide'], [2, 'play'], [2, 'pads']],
    begin: [[40, 'wait'], [10, 'back'], [6, 'ok'], [4, 'move'], [8, 'world'], [7, 'hide'], [3, 'trouble'], [2, 'pads']],
    stream: [[26, 'menu'], [16, 'pads'], [10, 'trouble'], [6, 'world'], [8, 'hide'], [6, 'keys'], [4, 'leave'], [5, 'wait'], [3, 'yellow'], [5, 'mouse'], [3, 'rumble']],
    settings: [[26, 'ok'], [32, 'move'], [36, 'jump'], [8, 'back'], [8, 'point'], [2, 'world'], [2, 'hide'], [1, 'other']],
    address: [[30, 'type'], [20, 'ok'], [20, 'move'], [8, 'back']],
    pairing: [[50, 'wait'], [6, 'back'], [4, 'ok'], [4, 'world'], [4, 'hide']],
    sticks: [[20, 'ok'], [20, 'stick'], [10, 'back'], [10, 'move']],
  }[k] || [[40, 'ok'], [30, 'move'], [12, 'back'], [8, 'point'], [4, 'wait'], [2, 'hide']];
  if (CONF.style === 'game' && r[1] * 7 % 1 < 0.75) { if (k === 'home') return sim.did = 'start@home', document.querySelector('.tile') ? (UI.top.focus && UI.top.focus.matches('.tile') ? ok() : key(UP, hold)) : key(DOWN); if (k === 'begin') return sim.did = 'wait@begin', sim.run(r[2] * 5000); if (k === 'question' && /läuft noch|gerade neu|gleich aus|abgebrochen|nicht/.test(dialog())) return sim.did = 'ok@question', ok(); }
  const does = weigh(what, r[0]);
  sim.did = does + '@' + k;
  if (does === 'ok') return ok();
  if (does === 'move') return r[1] < 0.15 ? hold_(way, r) : r[1] < 0.4 ? press([pick([12, 13, 14, 15], r[2])], hold) : r[1] < 0.5 ? stick([pick([-1, 0, 1], r[4]), pick([-1, 0, 1], r[5]), 0, 0], 60 + r[3] * 900) : some(k === 'home' && r[1] > 0.7 ? [RIGHT, DOWN, RIGHT, UP] : k === 'settings' || k === 'gamemenu' ? [DOWN, DOWN, UP, RIGHT, LEFT] : undefined);
  if (does === 'back') return back();
  if (does === 'jump') return jump();
  if (does === 'point') return point();
  if (does === 'world') return world();
  if (does === 'trouble') return trouble();
  if (does === 'hide') return hide();
  if (does === 'wait') return sim.run(r[2] * 8000);
  if (does === 'play') return key(415, hold);
  if (does === 'other') return key(pick([403, 405, 415, 32, 8, 427, 19, 65], r[2]), hold);
  if (does === 'yellow') return key(405, hold);
  if (does === 'menu') return r[1] < 0.4 ? press([8, 9], 1100 + r[2] * 300) : key(pick([BACK, 415, 10252], r[2]), hold);
  if (does === 'leave') return r[1] < 0.7 ? press([8, 9, 4, 5], 60 + r[2] * 1500) : press([8, 4, 5, 2], 60 + r[2] * 400);
  if (does === 'pads') return r[1] < 0.2 ? (sim.unplug(0), sim.run(r[2] * 6000)) : r[1] < 0.3 ? (pads[1] = { id: 'Wireless Controller', n: 18 }, press([0], 80, 1)) : r[1] < 0.6 ? stick([r[2] * 2 - 1, r[3] * 2 - 1, r[4] * 2 - 1, 0], 100 + r[5] * 900) : press([Math.floor(r[2] * 17)], 20 + r[3] * 400);
  if (does === 'keys') return key(pick([65, 13, 27, 32, 37, 87, 9], r[2]), hold, { key: 'a', name: pick(['KeyA', 'Enter', 'Escape', 'Space', 'ArrowLeft', 'KeyW', 'Tab'], r[2]) });
  if (does === 'mouse') return r[1] < 0.5 ? click(r[2] * W, r[3] * H) : mouse('mousemove', r[2] * W, r[3] * H);
  if (does === 'rumble') { const pc = sim.pcs.find(p => p.session); return pc && pc.session.say({ kind: 'rumble', pad: 0, low: Math.floor(r[2] * 65535), high: Math.floor(r[3] * 65535) }); }
  if (does === 'stick') { note('sticks around'); for (let i = 0; i < 48; i++) { const a = i / 16 * 2 * Math.PI, far = 0.8 + r[2] * 0.2; sim.pad(0, Object.assign({}, pads[0], { axes: [Math.sin(a) * far, Math.cos(a) * far, Math.sin(a) * far, Math.cos(a) * far] })); await sim.run(40); } sim.pad(0, Object.assign({}, pads[0])); return sim.run(300); }
  if (does === 'power') { await key(DOWN); const button = [...document.querySelectorAll('.foot .choice')].find(b => /PC (aus|weck)/.test(b.innerText)); if (button) UI.select(button), await key(OK, hold); return; }
  if (does === 'type') { const field = UI.top.root.querySelector('.field'); if (!field) return; const pc = pick(sim.pcs, r[4]); const text = r[2] < 0.6 && pc ? pc.ip : r[2] < 0.75 && pc ? pc.name : pick(['192.168.1', '999.1.1.1', 'abc', '192.168.1.250', 'http://a', ''], r[3]); field.focus(); field.value = text; field.dispatchEvent(new Event('input')); note('typed', text); return key(pick([65376, 65376, 65385, 13], r[5])); }
}
async function hold_(code, r) { note('holds', code); keyEvent('keydown', code); await sim.run(400); const n = 3 + Math.floor(r[4] * 30); for (let i = 0; i < n; i++) keyEvent('keydown', code, { repeat: true }), await sim.run(40); keyEvent('keyup', code); }

sim.play = async (steps, from = 0) => {
  pads[0] = pads[0] || { id: CONF.tv.pad || 'Xbox Wireless Controller' };
  if (!CONF.tv.noPad) sim.pad(0, pads[0]);
  await sim.run(CONF.tv.firstKeyAfter || 700);
  sim.check('start');
  for (let i = from; i < steps.length; i++) {
    sim.step = i;
    const { w, r } = steps[i];
    sim.did = '';
    await act(r);
    sim.check(sim.did);
    sim.done.push([i, Math.round(clock.t), sim.did, kind()]);
    await sim.run(w);
    sim.check('after ' + sim.did);
    if (sim.exits && !sim.exitSeen) { sim.exitSeen = true; if (!sim.pressed.some(p => p.text === 'Beenden' && /Slipstream/.test(p.title) || /App beenden/.test(p.text))) fault('the app ends though nobody wanted it'); }
    if (sim.faults.length > 12) break;
  }
  sim.step = 'end';
};

// ---- one evening in a few presses, and at any moment something else happens ----
const flowKey = async (...a) => { await seen(); return key(...a); };
const until = async (test, ms = 20000) => { for (const end = clock.t + ms; clock.t < end;) { if (test()) return true; await sim.run(Math.min(40, end - clock.t)); } return false; };
const choice = words => UI.top && UI.choices(UI.top).find(b => words.test(b.innerText.replace(/\s+/g, ' ')));
const seen = () => until(() => !sim.hidden, 1e7);  // nobody presses anything in an app that isn't to be seen
const hit = async (words, ms = 6000) => { await seen(); await sim.run(60); if (!await until(() => choice(words), ms)) return false; UI.select(choice(words)); await sim.run(30); await until(() => clock.t - UI.top.since > 310 || !UI.top.since, 400); if (!choice(words)) return false; UI.select(choice(words)); await key(OK, 50); return true; };
const calmHome = async () => { await seen(); for (let i = 0; i < 8 && kind() !== 'home' && !Play.now; i++) await flowKey(BACK), await sim.run(400); };
const startOne = async () => { await calmHome(); const all = document.querySelectorAll('.tile'); if (kind() !== 'home' || !all.length) return; UI.select(all[CONF.flow.game % all.length]); await sim.run(350); if (kind() === 'home') await flowKey(OK, 50); };
const FLOWS = {
  play: async () => { await sim.run(CONF.tv.firstKeyAfter); await until(() => kind() === 'home' && document.querySelector('.tile'), 3000); await startOne(); await until(() => kind() === 'stream' || kind() === 'question', 40000); if (kind() === 'question') await hit(/Beenden und|weiterspielen|Trotzdem|Nochmal/); await until(() => kind() === 'stream', 40000); await sim.run(CONF.flow.long); },
  leave: async () => { await FLOWS.play(); await flowKey(BACK); await hit(/^Stream verlassen/); await until(() => kind() === 'home'); },
  quit: async () => { await FLOWS.play(); await flowKey(BACK); await hit(/^(Spiel|Desktop) beenden/); await hit(/^Beenden$/); await until(() => kind() === 'home'); },
  off: async () => { await FLOWS.play(); await flowKey(BACK); await hit(/^PC ausschalten/); await hit(CONF.flow.game % 2 ? /^Ausschalten/ : /^Neu starten/); await until(() => kind() === 'home'); },
  homeOff: async () => { await sim.run(CONF.tv.firstKeyAfter + 600); await hit(/^PC ausschalten/); await hit(CONF.flow.game % 2 ? /^Ausschalten/ : /^Neu starten/); await until(() => kind() === 'home', 40000); await sim.run(3000); },
  homeQuit: async () => { await sim.run(CONF.tv.firstKeyAfter + 600); await hit(/^(Spiel|Desktop|Laufendes Programm) beenden/); await hit(/^Beenden$/); await sim.run(300); await startOne(); await sim.run(5000); },
  change: async () => { await FLOWS.play(); await flowKey(BACK); await hit(/^Bild und Ton/); await hit(/^(Datenmenge|Auflösung|Codec|HDR|Bilder pro)/); if (kind() === 'list') await flowKey(CONF.flow.game % 2 ? UP : DOWN), await sim.run(60), await flowKey(OK, 50); await hit(/^Übernehmen/); await sim.run(CONF.flow.long); await flowKey(BACK); await hit(/^Stream verlassen/); },
  pair: async () => { await until(() => kind() === 'welcome' || kind() === 'home', 3000); if (kind() === 'home') await hit(/^Einstellungen/), await hit(/^PC$/), await hit(/^PC hinzufügen/); await hit(/Koppeln|Neu koppeln/, 9000); await until(() => kind() === 'home', 70000); await sim.run(1500); await startOne(); await sim.run(CONF.flow.long); },
  speakers: async () => { await sim.run(1500); await hit(/^Einstellungen/); await hit(/^Ton$/); await hit(/^Ton /); if (kind() === 'list') await hit(CONF.flow.game % 3 === 0 ? /^Raumklang/ : CONF.flow.game % 3 === 1 ? /^5\.1/ : /^7\.1/); await hit(/^Starten/); await until(() => kind() === 'question', 12000); await hit(CONF.flow.game % 2 ? /^Ja/ : /^Nein/); await sim.run(500); await hit(/^Prüfen/, 1000); await sim.run(2000); },
  check: async () => { await sim.run(1500); await hit(/^Einstellungen/); await hit(/^Diagnose$/); await hit(/^Fernseher prüfen/); await sim.run(CONF.flow.long); await flowKey(BACK); await sim.run(100); await flowKey(BACK); await sim.run(400); await startOne(); await sim.run(8000); },
  // Sometimes the stream is over by then, and somebody starts another game at the PC
  away: async () => { const other = CONF.flow.game % 3 === 0; await FLOWS.play(); sim.hide(true); if (other) await sim.run(11000), EVENTS.other(); await sim.run(CONF.flow.away); sim.hide(false); await sim.run(other ? 20000 : 9000); await flowKey(BACK); await hit(/^Stream verlassen/); },
};
// Several rounds: into a game, out of it in some way, and back in some way. Near each of these moments something else can happen
FLOWS.rests = async () => {
  const { rounds, near } = CONF.flow, happens = (round, at) => { for (const one of near) if (one.round === round && one.at === at) setTimeout(() => { note('~', one.kind, one.ms); EVENTS[one.kind](one.ms); }, Math.max(0, one.late)); };
  await sim.run(CONF.tv.firstKeyAfter); await until(() => kind() === 'home' && document.querySelector('.tile'), 3000);
  const plays = () => until(() => kind() === 'stream' || kind() === 'question', 40000), menu = async words => { if (kind() !== 'stream') return; await flowKey(BACK); await hit(words); };
  for (let n = 0; n < rounds.length; n++) {
    const { long, leave, then, wait, away } = rounds[n]; happens(n, 'back');
    if (!Play.now) { await calmHome(); const all = [...document.querySelectorAll('.tile')], games = all.filter(one => !/Desktop/.test(one.innerText)), running = all.find(one => one.querySelector('.runs')); if (!all.length) return; UI.select(then === 'other' && n ? games[1] || games[0] : running || games[0] || all[0]); await sim.run(350); if (kind() === 'home') await flowKey(OK, 50); }
    await plays(); for (let i = 0; i < 2 && kind() === 'question'; i++) await hit(/Beenden und|weiterspielen|Trotzdem|Nochmal/), await plays();
    happens(n, 'play'); await sim.run(long); happens(n, 'leave');
    if (leave === 'menu') await menu(/^Stream verlassen/);
    if (leave === 'twice') { await menu(/^Stream verlassen/); await sim.run(120 + 90 * (n % 4)); if (Play.now) await key(OK, 50); }
    if (leave === 'chord') EVENTS.chord();
    if (leave === 'home') sim.hide(true), await sim.run(away), sim.hide(false);
    if (leave === 'short') sim.hide(true), await sim.run(away % 9000), sim.hide(false);
    if (leave === 'quit') { await menu(/^(Spiel|Desktop) beenden/); await hit(/^Beenden$/); }
    if (leave === 'ends') EVENTS.ends();
    if (then === 'oks') { await sim.run(wait % 700); for (let i = 0; i < 25; i++) await key(OK, 30), await sim.run(60 + 20 * (n % 4)); }
    if (leave !== 'home' && leave !== 'short') await until(() => !Play.now && kind() !== 'stream', 30000);
    await sim.run(wait);
    if (then === 'sleeps') sim.pcs.forEach(p => sim.sleeps(p)), await sim.run(3000), sim.pcs.forEach(p => { if (!p.wakes) p.up = true; });
    if (then === 'calm' || then === 'off') { await calmHome(); await hit(/^PC ausschalten/); await sim.run(700); await hit(/^Ausschalten/); await until(() => kind() === 'home' && !Play.now, 40000); await sim.run(3000); return; }
  }
  await until(() => kind() === 'stream', 3000); await sim.run(2500);
};
FLOWS.hammers = async () => {
  const { long, how, gap, lasts, ahead, stick } = CONF.flow; await sim.run(CONF.tv.firstKeyAfter); await until(() => kind() === 'home' && document.querySelector('.tile'), 3000); await calmHome();
  await flowKey(OK, 50); await until(() => kind() === 'stream', 40000); if (kind() !== 'stream') return; await sim.run(long);
  if (how === 'quit') { await flowKey(BACK); await hit(/^(Spiel|Desktop) beenden/); await hit(/^Beenden$/); } else setTimeout(() => EVENTS.ends(), ahead);
  // Mostly with a stick that moves, as in a game: it chooses something else all the time
  const moving = stick && setInterval(() => { const a = clock.t / 130; sim.pad(0, Object.assign({}, pads[0], { axes: stick === 'held' ? [-1, 0, 0, 0] : [Math.sin(a), stick === 'around' ? Math.cos(a) : 0, 0, 0] })); }, 16);
  for (const end = clock.t + lasts; clock.t < end;) await key(OK, 30), await sim.run(gap - 30);
  clearInterval(moving); if (stick) sim.pad(0, pads[0]);
  await sim.run(30000);
};
const EVENTS = {
  back: () => (note('* back'), keyEvent('keydown', BACK), setTimeout(() => keyEvent('keyup', BACK), 50)),
  ok: () => (note('* ok'), keyEvent('keydown', OK), setTimeout(() => keyEvent('keyup', OK), 50)),
  oks: () => { note('* ok ok ok'); for (let i = 0; i < 6; i++) setTimeout(() => (keyEvent('keydown', OK), setTimeout(() => keyEvent('keyup', OK), 40)), i * 110); },
  arrow: () => (note('* arrow'), keyEvent('keydown', [LEFT, UP, RIGHT, DOWN][CONF.flow.game % 4]), setTimeout(() => keyEvent('keyup', LEFT), 50)),
  play: () => (note('* play'), keyEvent('keydown', 415), setTimeout(() => keyEvent('keyup', 415), 50)),
  chord: () => { note('* leave chord'); sim.pad(0, Object.assign({}, pads[0], { buttons: [8, 9, 4, 5] })); setTimeout(() => sim.pad(0, Object.assign({}, pads[0], { buttons: [] })), 120); },
  padB: () => { note('* pad B'); sim.pad(0, Object.assign({}, pads[0], { buttons: [1] })); setTimeout(() => sim.pad(0, Object.assign({}, pads[0], { buttons: [] })), 90); },
  hide: ms => { sim.hide(true); setTimeout(() => sim.hide(false), ms); },
  net: ms => { sim.net = false; note('* network gone'); setTimeout(() => { sim.net = true; note('* network back'); }, ms); },
  gone: () => { note('* connection gone'); const p = sim.pcs.find(one => one.session); if (p) p.session.bye('gone', 0); },
  ends: () => { note('* game ends'); sim.pcs.forEach(p => sim.endGame(p)); },
  off: ms => { sim.pcs.forEach(p => { sim.goesDown(p); if (ms) setTimeout(() => (p.up = true), ms); }); },
  sunshine: ms => { note('* Sunshine starts anew'); sim.pcs.forEach(p => { p.refuses = true; if (p.game) p.ghost = true; if (p.session) p.session.bye('gone', 0); p.game = 0; p.pending = null; setTimeout(() => (p.refuses = false), ms); }); },
  player: ms => sim.breakPlayer(['error', 'closed', 'detached', 'black', 'reopen', 'quiet', 'number'][ms % 7]),
  crash: ms => sim.crash(['control.js', 'video.js', 'audio.js', 'host.js'][ms % 4]),
  hangs: () => { note('* the PC worker hangs'); sim.hangs = 1; },
  slow: ms => { note('* the PC gets slow'); sim.pcs.forEach(p => { p.infoMs = 2600; setTimeout(() => (p.infoMs = 8), ms); }); },
  display: ms => { note('* no display'); sim.pcs.forEach(p => { p.display = false; setTimeout(() => (p.display = true), ms); }); },
  other: () => { const p = sim.pcs[0]; if (!p || !p.up) return; const next = p.apps.filter(one => one.id !== p.game).pop(); sim.endGame(p); if (next) p.game = next.id, p.away = p.byHand = false, note('* another game starts at the PC'); },
  // Somebody saves the list in Sunshine. The games get new numbers, and it knows nothing more of the one that runs
  list: () => { note('* the list changes'); sim.pcs.forEach(p => { sim.nameOf(p); p.apps = p.apps.map(a => Object.assign({}, a, { id: a.id + 5000 })); if (p.game) p.ghost = true; p.game = 0; }); },
  mute: () => { for (const at of [0, 11000, 22000]) setTimeout(() => { note('* the TV takes no sound'); sim.mute = true; }, at), setTimeout(() => (sim.mute = false), at + 7000); },
  unplug: ms => { note('* controller away'); sim.unplug(0); setTimeout(() => sim.pad(0, pads[0]), ms); },
};
sim.flow = async () => {
  const { name, events } = CONF.flow;
  pads[0] = pads[0] || { id: CONF.tv.pad || 'Xbox Wireless Controller' };
  if (!CONF.tv.noPad) sim.pad(0, pads[0]);
  for (const [t, what, ms] of events) setTimeout(() => EVENTS[what](ms), t);
  sim.watching = setInterval(() => sim.check('in the flow ' + name), 100);
  await FLOWS[name]();
  await sim.run(Math.max(0, ...events.map(([t, , ms = 0]) => t + ms)) + 200 - clock.t);
  clearInterval(sim.watching);
  // An order to switch the PC off that never reached it: something has to say that the PC stays on
  const order = sim.pressed.find(p => /^(Ausschalten|Neu starten)/.test(p.text));
  await sim.run(3000);
  if (order && !sim.commands.some(c => c.kind === 'shutdown') && kind() === 'home' && !Play.now) {
    const told = sim.log.filter(([t, x]) => t >= order.t && /^(TOAST|DIALOG)/.test(x)).map(([, x]) => x.slice(0, 150));
    if (!told.some(x => /^TOAST Abgebrochen|nicht (aus|neu) ?ge|bleibt an|noch an|antwortet|Sunshine läuft|nicht aufgewacht|reißt|kommt kein Bild|Videoplayer|kennt diesen|nicht starten|findet keinen/.test(x))) fault('not switched off, and nobody says so: ' + (told[told.length - 1] || 'nothing at all'), [told]);
  }
  sim.done.push([0, Math.round(clock.t), name, kind()]);
};

// ---- the end: home, true words, a new start, nothing left ----
sim.home = async (limit = 40) => {
  let n = 0, since = clock.t;
  while (!(kind() === 'home' || kind() === 'welcome' && !Pcs.active) || UI.layers.length > 1 || Play.now) {
    if (n++ > limit && clock.t - since > 140000) return fault('"back" does not lead home', [kind(), dialog(), document.body.innerText.replace(/\s+/g, ' ').slice(0, 200)]), false;
    if (kind() === 'gamemenu' || kind() === 'stream') {
      // The menu, and there "leave"
      if (kind() === 'stream') { if (Play.now && Play.now.sending) await sim.run(1500); else await key(BACK), await sim.run(450); }
      const leave = [...UI.top.root.querySelectorAll('.choice')].find(b => /Stream verlassen/.test(b.innerText));
      if (leave) UI.select(leave), await key(OK), await sim.run(1200); else if (kind() === 'gamemenu') await key(BACK), await sim.run(450);
    } else await key(BACK), await sim.run(700);
    sim.check('on the way home');
  }
  return true;
};
sim.heal = () => { sim.hide(false); sim.net = true; sim.weak = sim.full = sim.standsStill = sim.mute = false; sim.hangs = 0; if (CONF.stream) CONF.stream = {}; Object.assign(CONF.tv, { deaf: {}, refusesAtOnce: [], refusesPictures: [], playerRejects: 0, playerNever: 0, openMs: 30 }); for (const p of sim.pcs) Object.assign(p, { up: true, refuses: false, knows: true, infoMs: 8, launchMs: 60, quitMs: 50, display: true, launchOdd: [], noApps: false, waking: false, wrongPin: 0, typesPin: 3000 }); };
sim.words = () => ({ line: (document.querySelector('.about .state') || {}).innerText || '', go: (document.querySelector('.about .go') || {}).innerText || '', dot: (document.querySelector('.foot .dot') || {}).className || '', title: (document.querySelector('.about h1') || {}).innerText || '', actions: (document.querySelector('.actions') || {}).innerText || '' });
sim.finish = async () => {
  sim.hide(false);
  await sim.run(300);
  if (!await sim.home()) return;
  // A toast is gone after a while, and what the start screen says about the PC is true
  await sim.run(26000);
  if (kind() !== 'home' && !(kind() === 'welcome' && !Pcs.active)) return fault('another screen came by itself', [kind(), dialog()]);
  const seen = document.querySelector('.toast'); if (seen) await sim.run(12000);  // meanwhile another one may have come
  if (seen && seen.isConnected) fault('a message that stays', seen.innerText);
  const pc = Pcs.active, world = pc && sim.pcs.find(p => p.id === pc.id);
  if (pc && kind() === 'home' && world) {
    let wrong = '', since = clock.t, running;
    do {
      const said = sim.words(), there = sim.net && sim.pcs.find(p => p.ip === pc.ip);
      running = pc.apps && pc.apps.find(a => a.id === world.game);
      const should = !there || !there.up ? 'asleep' : there.refuses || there.device ? 'refused' : there !== world ? 'other' : !world.knows ? 'unknown' : world.game ? 'running' : 'ready';
      const says = /schläft|antwortet nicht|aus oder nicht|keine Netzwerk/.test(said.line) ? 'asleep' : /Sunshine läuft dort nicht/.test(said.line) ? 'refused' : /anderer PC/.test(said.line) ? 'other' : /kennt diesen Fernseher nicht|noch nicht gekoppelt/.test(said.line) ? 'unknown' : /(geht|startet) (vielleicht )?gerade (aus|neu)/.test(said.line) ? 'off soon' : /beenden/.test(said.actions) ? 'running' : 'ready';
      wrong = should !== says && says !== 'off soon' ? [`the start screen says "${says}" and the PC is "${should}"`, [said, there && there.name, world.up, world.game]] : should === 'running' && running && says === 'running' && !document.querySelector('.tile .runs') ? ['nothing says which game runs', said] : '';
      if (wrong) await sim.run(2000);
    } while (wrong && clock.t - since < 150000);
    if (wrong && world.infoMs < 2400) fault(...wrong);
  }
  // Now everything is well again: a game must start
  sim.heal();
  sim.gamepads[1] = null;
  await sim.run(1500);
  if (!Pcs.active) return;
  delete Pcs.active.offUntil;
  const target = sim.pcs.find(p => p.id === Pcs.active.id);
  if (!target) return;
  if (sim.pcs.some(p => p !== target && p.ip === target.ip)) target.ip = '192.168.1.99';
  if (!Pcs.active.mac || !CONF.tv.own) target.ip = Pcs.active.ip;  // without its MAC nobody wakes or looks for it
  App.searched = null;  // as if somebody opened the app anew: it looks through the whole network once
  await sim.run(33000);
  sim.check('healed');
  if (kind() !== 'home') return fault('another screen came by itself', [kind(), dialog()]);
  if (!document.querySelector('.tile')) return target.apps.length ? fault('no games though the PC has some', sim.words()) : undefined;
  if (target.apps.length === 0) return;
  let tile = document.querySelector('.tile.wide');
  UI.select(tile);
  const before = sim.commands.length, name = tile.querySelector('.name').innerText.trim();
  await sim.run(400);
  await key(OK);
  let there = await sim.run(9000, () => document.body.classList.contains('streaming') || kind() === 'question');
  for (let n = 0; n < 4 && !document.body.classList.contains('streaming'); n++) {
    if (kind() === 'question') { note('question: ' + dialog()); if (/läuft noch/.test(dialog())) await sim.run(400), await hit(/^Beenden und/); else if (/gibt es am PC nicht mehr/.test(dialog())) { await key(BACK); await sim.run(1500); if (!document.querySelector('.tile')) return; UI.select(document.querySelector('.tile')); await sim.run(400); await key(OK); } else break; }
    await sim.run(45000, () => document.body.classList.contains('streaming') || kind() === 'question');
  }
  if (!document.body.classList.contains('streaming')) return fault('a new start does not work after everything is well', [kind(), dialog(), document.body.innerText.replace(/\s+/g, ' ').slice(0, 250)]);
  sim.check('the last stream');
  await sim.run(1500);
  // The buttons reach the game, and are let go
  const heard = () => target.held && target.held.pads[0];
  sim.pad(0, Object.assign({}, pads[0], { buttons: [3] })); await sim.run(120); sim.pad(0, Object.assign({}, pads[0], { buttons: [] })); await sim.run(200);  // the first press of a new one only says that it is there
  const map = (Settings.all.pads[pads[0].id] || {}).map, tried = map && map[2] < 0 ? map.findIndex(to => to >= 0) : 2;  // a button that means nothing says nothing
  sim.pad(0, Object.assign({}, pads[0], { buttons: [tried] })); await sim.run(120);
  if (tried >= 0 && !(heard() && (heard().buttons & 0x4000 || Settings.all.pads[pads[0].id] && (heard().buttons || heard().triggers)))) fault('the buttons do not reach the game', [heard(), Settings.all.pads]);
  sim.pad(0, Object.assign({}, pads[0], { buttons: [] })); await sim.run(200);
  if (heard() && (heard().buttons || heard().sticks.some(v => Math.abs(v) > 1000))) fault('a button stays pressed at the PC', heard());
  await key(BACK); await sim.run(400);
  if (kind() !== 'gamemenu') fault('"back" does not open the menu', kind());
  if (!await sim.home()) return;
  await sim.run(12000);
  // What is left
  if (sim.workers.filter(w => !w.dead).length > 1) await sim.run(140000);  // a start that somebody left is heard to its end
  const alive = sim.workers.filter(w => !w.dead).map(w => w.file);
  if (alive.filter(f => f !== 'host.js').length || alive.length > 1) fault('workers are left', alive);
  const intervals = [...clock.timers.values()].filter(t => t.kind === 'interval').map(t => `${t.every} ${t.from}`);
  if (intervals.length !== 3) fault('timers are left', intervals);
  const waits = [...clock.timers.values()].filter(t => t.kind === 'timeout' && t.due > clock.t + 5000 && !/PcWorker.watch|<anonymous>:\d+:\d+$|^at later/.test(t.from)).map(t => `${Math.round(t.due - clock.t)} ${t.from}`);
  if (waits.length > 1) fault('long waits are left', waits);
  if (sim.players.some(p => !p.dead)) fault('a player is left');
  if (document.querySelector('video')) fault('a video element is left');
  const now = JSON.stringify(sim.listeners); sim.last = { intervals: intervals.length, listeners: sim.listeners };
  for (const [name, n] of Object.entries(sim.listeners)) if (n > (/visibilitychange|keydown|click|mousemove/.test(name) ? 2 : 1)) fault('listeners are left', [name, n]);
  const lines = Log.lines.map(l => l[1]);
  for (const line of lines) if (/^Fehler: |^Aufräumen: /.test(line)) fault('the log has an error', line);
  const s = Settings.all, okay = { size: [480, 720, 1080, 1440, 1800, 2160], fps: [30, 60, 90, 120], codec: ['auto', 'av1', 'hevc', 'h264'], tone: ['stereo', 'rear', '5.1', '7.1'], reserve: [15, 25, 40, 60, 100], sort: ['last', 'name', 'pc'], family: [0, 1, 2] };
  for (const name in okay) if (!okay[name].includes(s[name]) && !(CONF.oddSettings || {})[name]) fault('an odd value among the settings', [name, s[name]]);
};

// The TV kills the app now. What it wrote to localStorage last can be lost: `lost` ms of it. The copies are there
sim.killed = async lost => {
  await sim.run(40);  // what was put into the database a moment ago
  const at = clock.t, old = (sim.kept || []).filter(([t]) => t <= at - lost).pop(), all = Object.fromEntries(Object.keys(localStorage).map(name => [name, localStorage.getItem(name)]));
  const pcs = sim.pcs.map(({ queue, session, held, received, pending, pairing, waking, ...p }) => p);
  return { storage: lost && old ? old[1] : all, copies: Object.fromEntries(sim.shelves.copies), pcs, wall: Date.now(),
    wanted: { settings: Object.assign({}, Settings.all), pcs: Pcs.all.map(p => [p.id, p.ip, JSON.stringify(p.marks || {}), JSON.stringify(p.played || {}), !!p.certificate]) } };
};
// The same values as before the end
sim.compare = wanted => {
  const now = { settings: Object.assign({}, Settings.all), pcs: Pcs.all.map(p => [p.id, p.ip, JSON.stringify(p.marks || {}), JSON.stringify(p.played || {}), !!p.certificate]) };
  if (JSON.stringify(now.settings) !== JSON.stringify(wanted.settings)) fault('a setting got lost', Object.keys(wanted.settings).filter(k => JSON.stringify(now.settings[k]) !== JSON.stringify(wanted.settings[k])).map(k => [k, wanted.settings[k], now.settings[k]]));
  if (JSON.stringify(now.pcs) !== JSON.stringify(wanted.pcs)) fault('something about the PCs got lost', [wanted.pcs, now.pcs]);
};

// ---- what the PC was told, and whether somebody wanted it ----
sim.audit = () => {
  const { commands, pressed } = sim, before = (t, test, from = -1) => [...pressed].reverse().find(p => p.t <= t && p.t > from && test(p));
  let lastPower = -1;
  for (const c of commands) {
    if (c.kind === 'launch') {
      const seenAt = Math.max(-1, ...sim.log.filter(([t, x]) => t <= c.t && x === 'HIDDEN').map(([t]) => t));
      if (c.hidden && c.t - seenAt > 16000) fault('a game starts behind another app', [c, seenAt]);
      if (!/^begin/.test(c.screen)) fault('a game starts though the start screen is shown', c);
      const wish = before(c.t, p => p.tile || /^(Nochmal versuchen|Trotzdem starten|Ausschalten|Neu starten)/.test(p.text) || /weiterspielen$/.test(p.text));
      if (!wish) fault('a game starts though nobody pressed anything', c);
    }
    if (c.kind === 'quit') {
      // Every press counts once. A network that was away can bring the first quit behind the press for the second one
      const wish = before(c.t, p => !p.quit && (/^Beenden( und|$)/.test(p.text) && !/Slipstream/.test(p.title) || /^(Ausschalten|Neu starten)/.test(p.text)))
        || c.name === 'Desktop' && before(c.t, p => p.tile);  // nothing gets lost there
      if (wish) wish.quit = true; else fault('a game is ended though nobody wanted it', c);
    }
    if (c.kind === 'shutdown') {
      // One command for each press. Only when the connection breaks before the PC has confirmed it, the app gives it once more
      const again = sim.log.some(([t, x]) => t >= lastPower - 100 && t < lastPower + 2500 && /^(TROUBLE|player breaks)/.test(x));
      if (!before(c.t, p => /^(Ausschalten|Neu starten)/.test(p.text), again ? -1 : lastPower)) fault('the PC goes off though nobody wanted it', c);
      const wish = before(c.t, p => /^(Ausschalten|Neu starten)/.test(p.text)); if (wish && /PC ausschalten\?/.test(wish.title) && wish.byKey && wish.okBefore !== undefined && wish.t - wish.okBefore <= 500) fault('the PC goes off because somebody hammers on OK', [wish]);
      lastPower = c.t;
    }
  }
};
})();
