// The controllers in the settings: what is pressed on them, other meanings for their buttons, and how far their sticks go.
'use strict';

// The 16 buttons in the order of the browser, see ORDER in input.js. The four letters of Nintendo stand at other places
const buttonNames = family => [...({ [PLAYSTATION]: ['Kreuz', 'Kreis', 'Quadrat', 'Dreieck'], [NINTENDO]: ['B', 'A', 'Y', 'X'] }[family] || ['A', 'B', 'X', 'Y']),
  'L1', 'R1', 'L2', 'R2', 'SELECT', 'START', 'L3', 'R3', 'Pfeil oben', 'Pfeil unten', 'Pfeil links', 'Pfeil rechts'];
const padName = id => id.replace(/\s*\(.*$/, '') || 'Controller';
// This controller now. Two of the same kind have the same name, and one that was away for a moment can be back with another number
const onePad = (pads, id, number) => (all => all.find(one => one.number === number) || all[0])(pads.read().filter(one => one.id === id));
const isHeld = ({ buttons, left, right }, i) => !!(i === 6 ? left : i === 7 ? right : buttons & ORDER[i]);

// A line for each controller. OK on one of them changes it
function padRows() {
  const pads = new Pads(), found = pads.read(), which = list => list.map(one => one.number + one.id).join(), first = which(found);
  const rows = found.map(place => {
    const row = make('button', { class: 'choice line', press: () => padMenu(place) }, make('span', { class: 'words' }, padName(place.id), make('small')),
      make('span', { class: 'value' }, Settings.all.pads[place.id] ? 'angepasst' : ''));
    return row;
  });
  const show = list => list.forEach((place, i) => {
    const { pad, family, buttons, sticks } = place, small = rows[i].querySelector('small');
    const held = buttonNames(family).filter((_, k) => isHeld(place, k)).concat(buttons & BUTTON.HOME ? ['Home'] : [], buttons & place.extra ? ['Zusatztaste'] : [], sticks.some(value => Math.abs(value) > 6000) ? ['Stick'] : []);
    const text = held.length ? 'Gedrückt: ' + held.join(', ') : [FAMILIES[family], pad.vibrationActuator ? 'kann vibrieren' : 'vibriert am Fernseher nicht', pad.mapping !== 'standard' && 'unbekannte Belegung'].filter(Boolean).join(' · ');
    if (small.textContent !== text) small.textContent = text;
  });
  show(found);
  if (!rows.length) rows.push(make('div', { class: 'hint' }, 'Keiner. Verbinde ihn am Fernseher unter Einstellungen → Alle Einstellungen → Verbindung → Externe Geräte, und drücke dann eine Taste.'));
  const timer = setInterval(() => {
    if (!rows[0].isConnected) return clearInterval(timer);
    const now = pads.read();
    if (which(now) === first) show(now);
    else if (UI.top.root.contains(rows[0])) settings.draw();  // one came or went
  }, 200);
  return rows;
}

// What is as it always was needs no place in the memory
function keepPad(id, news) {
  const { [id]: before, ...others } = Settings.all.pads, own = news && Object.assign({}, before, news);
  const same = !own || !own.sticks && (own.map || []).every((to, i) => to === i);
  Settings.set('pads', same ? others : Object.assign(others, { [id]: own }));
}

async function padMenu({ id, number, family }) {
  const own = Settings.all.pads[id] || {}, moved = (own.map || []).filter((to, i) => to !== i).length;
  const told = [moved && (moved === 1 ? 'Eine Taste ist umbelegt.' : `${moved} Tasten sind umbelegt.`), own.sticks && 'Die Sticks sind eingestellt.'].filter(Boolean).join(' ');
  const answer = await question(padName(id), [told, 'Was du hier änderst, gilt für jeden Controller mit diesem Namen, und nur in Spielen.'].filter(Boolean),
    [['Tasten umbelegen', 'buttons'], ['Sticks einstellen', 'sticks'], ...(told ? [['Auf Anfang', 'reset']] : []), ['Zurück']]);
  if (answer === 'buttons') padButtons(id, family, number);
  if (answer === 'sticks') padSticks(id, number);
  if (answer === 'reset') keepPad(id, null), settings.draw(), toast('Der Controller ist wieder wie am Anfang.');
}

// On the left the button of the controller, beside it what it is in the game: there it can have the name of another family
function padButtons(id, family, number) {
  const names = buttonNames(family), there = buttonNames(Settings.all.family || (family === PLAYSTATION ? PLAYSTATION : XBOX));
  const all = [...there.map((name, to) => [to, name]), [-1, 'Nichts']], map = () => (Settings.all.pads[id] || {}).map || names.map((_, i) => i);
  const rows = names.map((name, i) => make('button', { class: 'choice line', press: () => change(name, i) }, make('span', { class: 'words' }, name), make('span', { class: 'value' })));
  const draw = () => map().forEach((to, i) => {
    rows[i].lastChild.textContent = to === i ? 'wie immer' : '→ ' + all.find(([one]) => one === to)[1];
    rows[i].lastChild.classList.toggle('quiet', to === i);
  });
  const change = async (name, i) => {
    const next = map().slice(), before = next[i], chosen = await selection(name + ' ist im Spiel', all, all.find(([to]) => to === before));
    if (!chosen || chosen[0] === before) return;
    const to = next[i] = chosen[0], other = next.findIndex((one, k) => k !== i && one === to);
    if (to === i && next[before] === i) next[before] = before;  // two that had changed places go back together
    // Most people want two buttons to change places. Then nothing is missing in the game
    else if (to >= 0 && other >= 0 && before >= 0 && !next.includes(before) && await question('Die beiden tauschen?', `Dann ist ${names[other]} im Spiel ${there[before]}. Sonst gibt es dort kein ${there[before]} mehr.`, [['Tauschen', true], ['Nein', false]])) next[other] = before;
    keepPad(id, { map: next });
    draw();
  };
  draw();
  const end = () => (UI.close(layer), settings.draw());
  const layer = UI.open(make('div', { class: 'menu' }, make('div', { class: 'scroll' }, make('div', { class: 'rows slant buttons' }, make('h2', null, 'Tasten umbelegen'),
    make('p', { class: 'hint' }, `Drücke eine Taste, und die Liste springt zu ihr. ${names[0]}, ${names[1]} und die Pfeile bedienen die Liste selbst.`), rows))), { back: end, key: name => name === 'left' && (end(), true), closed: () => clearInterval(timer) });
  // A, B and the arrows are needed for the way through the list
  const pads = new Pads(), jumps = names.map((_, i) => i).filter(i => i > 1 && i < 12);
  let held = null;
  const timer = setInterval(() => {
    const place = onePad(pads, id, number), now = place && UI.top === layer ? jumps.filter(i => isHeld(place, i)) : null, fresh = held && now && now.find(i => !held.includes(i));
    held = now;
    if (fresh) UI.select(rows[fresh]);
  }, 50);
}

const FULL = 32767, SIDES = 16;

// Where the sticks rest, and how far they go. The first answer needs both of them at rest, the second one a few rounds along the edge
function padSticks(id, number) {
  const text = make('p'), rings = ['Linker Stick', 'Rechter Stick'].map(name => make('div', { class: 'ring' },
    Array.from({ length: SIDES }, (_, i) => make('i', { style: `transform: rotate(${i * 360 / SIDES}deg) translateY(-214px)` })), make('b'), make('span', null, name)));
  const pads = new Pads(), REST = 'Lass beide Sticks los. Drücke dann OK, ohne sie zu berühren.', ROUND = 'Drück jetzt beide Sticks fest an den Rand und dreh sie ein paarmal langsam herum, bis alle Striche leuchten.', DONE = 'Alle Striche leuchten. Drücke OK.';
  let last = [], rest = null, ends = null, place = null;
  text.textContent = REST;
  const whole = k => [...rings[k].querySelectorAll('i')].every(one => one.matches('.lit'));
  const look = () => {
    place = onePad(pads, id, number);
    if (!place) return;
    last = [...last.slice(-24), place.sticks.slice()];
    rings.forEach((ring, k) => {
      const x = place.sticks[2 * k], y = place.sticks[2 * k + 1];
      ring.querySelector('b').style.transform = `translate(${x / FULL * 160}px, ${-y / FULL * 160}px)`;
      if (!ends) return;
      [x, y].forEach((value, axis) => {
        const end = ends[2 * k + axis];
        end[0] = Math.min(end[0], value);
        end[1] = Math.max(end[1], value);
      });
      const across = x - rest[2 * k], up = y - rest[2 * k + 1], side = Math.round(Math.atan2(across, up) / (2 * Math.PI) * SIDES + SIDES) % SIDES;
      if (Math.hypot(across, up) > 0.6 * FULL) ring.children[side].className = 'lit';
    });
    if (ends && whole(0) && whole(1) && text.textContent !== DONE) text.textContent = DONE;
  };
  const next = () => {
    if (!place) return void (text.textContent = 'Der Controller ist gerade nicht verbunden. Drücke eine Taste an ihm.');
    if (!ends) {
      const middle = [0, 1, 2, 3].map(axis => Math.round(last.reduce((sum, one) => sum + one[axis], 0) / last.length));
      const quiet = last.every(one => one.every((value, axis) => Math.abs(value - middle[axis]) < 0.06 * FULL)) && middle.every(value => Math.abs(value) < 0.4 * FULL);
      if (!quiet) return void (text.textContent = 'Da bewegt sich noch etwas. Lass beide Sticks los, warte kurz und drücke dann OK.');
      rest = middle;
      ends = middle.map(value => [value, value]);
      text.textContent = ROUND;
      go.lastChild.textContent = 'Fertig';
      return;
    }
    const done = [0, 1].filter(whole);
    if (!done.length) return void (text.textContent = 'Es leuchten noch nicht alle Striche. Dreh jeden Stick mehrmals langsam herum, immer fest am Rand.');
    // The last bit before the end counts as the end: it isn't reached every time
    const now = rest.map((middle, axis) => [middle, ...ends[axis].map(end => Math.round(middle + 0.98 * (end - middle)))]), before = (Settings.all.pads[id] || {}).sticks || [];
    keepPad(id, { sticks: [0, 1, 2, 3].map(axis => (done.includes(axis >> 1) ? now[axis] : before[axis] || [0, -FULL, FULL])) });
    end();
    toast(done.length === 2 ? 'Beide Sticks sind eingestellt.' : `Der ${done[0] ? 'rechte' : 'linke'} Stick ist eingestellt, der andere bleibt, wie er war.`);
  };
  const go = button('Weiter', next), end = () => (UI.close(layer), settings.draw());
  const layer = UI.open(sheet('sticks', 'Sticks einstellen', [text], make('div', { class: 'rings' }, rings), go, button('Abbrechen', end)), {
    back: end, first: go, closed: () => clearInterval(timer),
    key: name => name === MenuPads.stick,  // here a stick is no key, but the arrows still are
  });
  const timer = setInterval(look, 20);
}
