// What the screens are made of, and the way through them with the remote control, a controller or a keyboard.
'use strict';

// The browser of the TVs of 2022 doesn't have this one yet
if (!Element.prototype.replaceChildren) Element.prototype.replaceChildren = function (...pieces) {
  this.textContent = '';
  this.append(...pieces);
};

function make(tag, about, ...inside) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(about || {})) {
    if (name === 'press' || name === 'look' || name === 'stands') element[name] = value;
    else if (name in element && name !== 'style') element[name === 'class' ? 'className' : name] = value;
    else element.setAttribute(name, value);
  }
  element.append(...inside.flat().filter(piece => piece !== null && piece !== undefined && piece !== false));
  return element;
}

const ICONS = {
  gear: '<path d="M2 7.5h20M2 16.5h20"/><path d="M13.5 3.5h5v8h-5zM5.5 12.5h5v8h-5z" fill="currentColor" stroke="none"/>',
  power: '<path d="M12 2.5v9M6.3 6.4a8 8 0 1 0 11.4 0"/>',
  play: '<path d="M7 4v16l13-8z" fill="currentColor" stroke="none"/>',
  stop: '<path d="M5.5 5.5h13v13h-13z" fill="currentColor" stroke="none"/>',
  leave: '<path d="M13 4H5v16h8M9.5 12H20M15.5 7l5 5-5 5"/>',
  mouse: '<path d="M5.5 9.5a6.5 6.5 0 0 1 13 0v5a6.5 6.5 0 0 1-13 0zM12 3v7.5"/>',
  keyboard: '<path d="M2.5 5.5h19v13h-19zM7 14.5h10M6.5 10h2M11 10h2M15.5 10h2"/>',
  keys: '<path d="M3.5 3.5h17v17h-17zM8.5 16.5 12 7.5l3.5 9M10 13.2h4"/>',
  chart: '<path d="M4.5 20v-6M9.5 20V9M14.5 20v-8M19.5 20V4"/>',
  check: '<path d="M4 12.5 9.5 18 20 6.5"/>',
  again: '<path d="M19.5 12a7.5 7.5 0 1 1-2.6-5.7"/><path d="M20.5 2.5v7h-7z" fill="currentColor" stroke="none"/>',
  back: '<path d="M15 4.5 7.5 12l7.5 7.5"/>',
  star: '<path d="m12 3 2.7 5.9 6.3.8-4.6 4.4 1.2 6.3-5.6-3.1-5.6 3.1 1.2-6.3L3 9.7l6.3-.8z"/>',
  starred: '<path d="m12 3 2.7 5.9 6.3.8-4.6 4.4 1.2 6.3-5.6-3.1-5.6 3.1 1.2-6.3L3 9.7l6.3-.8z" fill="currentColor"/>',
};
const icon = name => {
  const holder = document.createElement('span');
  holder.className = 'icon';
  holder.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6">${ICONS[name]}</svg>`;
  return holder;
};

// ---- the cut: everything leans by 12 degrees, like the letters of the headlines ----

const LEAN = Math.tan(12 * Math.PI / 180);
const along = way => `translate3d(${way * LEAN}px,${-way}px,0)`;
// Rows begin at the cut, so what stands lower begins further left. They all end at the same edge. A list longer than the screen moves
// to the right on its way up: so that its values stay on the screen, they follow the cut as well, or keep a little space if it is short
function slant(list) {
  const rows = [...list.children].filter(one => one.matches('.choice, .row'));
  // A row that begins further left is wider: its words may need a line less, and then all below it move up. So there is a second look
  for (let look = 0, before = ''; look < 2; look++) {
    const ways = rows.map(one => one.offsetTop + one.offsetHeight / 2), now = ways.join();
    if (now === before) break;
    before = now;
    const over = Math.max(0, list.scrollHeight - list.parentElement.clientHeight);
    rows.forEach((one, i) => {
      one.style.marginLeft = -ways[i] * LEAN + 'px';
      one.style.setProperty('--off', (over > 400 ? ways[i] : over) * LEAN + 'px');
    });
  }
}

// Roughly how long a text is in the letters of the headlines, as a multiple of their size. Other scripts come from the fonts of the TV and are wider
const extent = text => [...text].reduce((sum, one) => sum + (/[ijlI.:'’ ]/.test(one) ? 0.2 : /[frtJ1!-]/.test(one) ? 0.25 : /[mwMW\u0370-\u1fff]/.test(one) ? 0.6 : /[A-ZÄÖÜ]/.test(one) ? 0.4 : one > '\u2e7f' ? 1 : 0.35), 0);
// A headline. Its lines follow the cut: the whole leans, and every word in it leans back. Long words and long names get smaller letters
const headline = (text, title = make('h1')) => {
  const size = Math.min(120, 490 / Math.max(...text.split(/[\s-]/).map(extent)), Math.sqrt(230000 / extent(text)));
  title.style.fontSize = size + 'px';
  // A word with a hyphen that is too long for one line becomes two
  title.replaceChildren(...text.split(' ').flatMap((word, i) => [i ? ' ' : '', ...word.split(extent(word) * size > 560 ? /(?<=-)/ : /$/).map(part => make('span', null, part))]));
  return title;
};

// The two faces of a game. The chosen one shows its whole cover, or its first letter if there is none. All others show their name on the
// colours of the cover, drawn out by the wind
const cover = (name, url) => make('div', { class: 'cover', 'data-first': [...name][0] }, url && make('img', { class: 'picture', src: url }));
const strip = name => make('div', { class: 'strip' }, make('div', { class: 'name', style: `--long:${860 / extent(name)}px` }, name));

// The colours of a cover, only eight dots wide: the TV draws them out. None is brighter than what light letters can stand on
const winds = new Map();
function wind(url) {
  if (!winds.has(url)) winds.set(url, blow(Pictures.files.get(url) || url).catch(e => Log.once('Farben eines Bildes: ' + e.message)));
  return winds.get(url);
}
async function blow(picture) {
  if (typeof picture === 'string') {
    const url = picture;
    picture = new Image();
    picture.src = url;
    await picture.decode();
  }
  const canvas = make('canvas', { class: 'wind', width: 8, height: 162 }), brush = canvas.getContext('2d', { willReadFrequently: true });
  brush.drawImage(await createImageBitmap(picture, { resizeWidth: 8, resizeHeight: 162, resizeQuality: 'medium' }), 0, 0);
  const dots = brush.getImageData(0, 0, 8, 162), { data } = dots, MOST = 0.1, real = value => (value / 255) ** 2.2;
  for (let i = 0; i < data.length; i += 4) {
    const light = 0.2126 * real(data[i]) + 0.7152 * real(data[i + 1]) + 0.0722 * real(data[i + 2]), less = (MOST / (MOST + light)) ** (1 / 2.2);
    for (const k of [0, 1, 2]) data[i + k] *= less;
  }
  brush.putImageData(dots, 0, 0);
  return canvas;
}

// The wake of the chosen game: the colours at the left side of its cover, drawn out until they are gone
function wake(sky, colours) {
  const brush = sky.getContext('2d'), { width: w, height: h } = sky, fade = brush.createLinearGradient(0, 0, w, 0);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(1, '#000');
  brush.globalCompositeOperation = 'copy';
  brush.fillStyle = '#2b2622';
  if (colours) brush.drawImage(colours, 0, 0, 1, h, 0, 0, w, h);
  else brush.fillRect(0, 0, w, h);
  brush.globalCompositeOperation = 'destination-in';
  brush.fillStyle = fade;
  brush.fillRect(0, 0, w, h);
}

// ---- layers: the screen, and above it what lies over it. The top one has the keys ----

const UI = {
  layers: [],

  get top() {
    return this.layers[this.layers.length - 1];
  },

  // `back` answers the back key, `key` hears every key first and returns true if it took it. With `remote` only the keys count
  // that no keyboard has: the others belong to the PC
  open(root, { back, key, first, closed, remote, ring } = {}) {
    const layer = { root, back, key, closed, remote, ring, focus: null, since: performance.now() };
    this.layers.push(layer);
    document.body.append(root, ...document.querySelectorAll('.toast'));  // a message stays behind it in the page: it steps aside for a menu
    root.querySelectorAll('.slant').forEach(slant);
    this.select(first || this.choices(layer)[0]);
    return layer;
  },

  close(layer) {
    const i = this.layers.indexOf(layer);
    if (i < 0) return;
    for (const one of this.layers.splice(i)) {
      one.root.remove();
      if (one.closed) one.closed();
    }
    if (this.top) this.select(this.top.focus);
  },

  // Replaces everything by one screen
  show(root, about) {
    const old = this.layers.splice(0);
    const layer = this.open(root, about);
    old.forEach(one => {
      one.root.remove();
      if (one.closed) one.closed();
    });
    return layer;
  },

  choices: layer => [...layer.root.querySelectorAll('.choice')].filter(one => !one.disabled && one.offsetWidth),

  // `pointed`: by a pointer. Then the row stays below it, and only one that isn't wholly to be seen moves the list
  select(element, pointed) {
    const layer = this.top;
    if (!layer) return;
    if (!element || !element.isConnected || element.disabled || !element.offsetWidth) element = this.choices(layer)[0];
    document.querySelectorAll('.on').forEach(one => one !== element && one.classList.remove('on'));
    layer.focus = element || null;
    if (!element) return;
    element.classList.add('on');
    if (element.tagName === 'INPUT') element.parentNode.classList.add('on');  // what the field stands on
    layer.root.classList.toggle('lead', element.matches('.tile'));
    // A field that gets the focus of the browser opens the keyboard of the TV: that waits until somebody presses it
    if (element.tagName !== 'INPUT') element.focus({ preventScroll: true });
    else if (document.activeElement !== element) document.activeElement.blur();
    this.reveal(element, pointed);
    if (element.look) element.look();
  },

  // Lists longer than the screen move by themselves, up along the cut, only as far as needed. In a list of values the chosen one
  // stays about in the middle
  reveal(element, pointed) {
    const list = element.closest('.scroll');
    if (!list) return;
    const inner = list.firstElementChild, height = list.clientHeight, margin = pointed ? 0 : list.closest('.menu') ? 420 : 120;
    let top = 0, at = list.at || 0;
    for (let one = element; one && one !== inner; one = one.offsetParent) top += one.offsetTop;
    if (element === inner.querySelector('.choice')) at = 0;  // with the words above it
    else if (top - margin < at) at = top - margin;
    else if (top + element.offsetHeight + margin > at + height) at = top + element.offsetHeight + margin - height;
    list.at = Math.max(0, Math.min(inner.scrollHeight - height, at));
    inner.style.transform = along(list.at);
  },

  // To the nearest choice in the direction of the key. What lies straight ahead comes before what lies aside. `among` can leave
  // some of them out
  move(across, down, among = () => true, round = false) {
    const layer = this.top, from = layer && layer.focus;
    if (!from) return this.select(null);
    const a = from.getBoundingClientRect();
    let best = null, least = Infinity;
    for (const one of this.choices(layer)) {
      if (one === from || !among(one)) continue;
      const b = one.getBoundingClientRect();
      const ahead = across > 0 ? b.left - a.right : across < 0 ? a.left - b.right : down > 0 ? b.top - a.bottom : a.top - b.bottom;
      if (ahead < -8) continue;
      const [a1, a2, b1, b2] = across ? [a.top, a.bottom, b.top, b.bottom] : [a.left, a.right, b.left, b.right];
      const aside = Math.max(0, b1 - a2, a1 - b2), off = Math.abs(a1 + a2 - b1 - b2) / 2;
      if (across && aside > 0) continue;
      const cost = Math.max(0, ahead) + 3 * aside + 0.3 * off;
      if (cost < least) least = cost, best = one;
    }
    // Down to the line below: always to its first way, not to the one that happens to lie nearest
    if (best && best.closest('.foot') && !from.closest('.foot')) best = this.choices(layer).find(one => one.closest('.foot'));
    if (!best && round && down && from.matches('.line')) best = this.choices(layer).filter(one => one.matches('.line')).slice(down > 0 ? 0 : -1)[0];
    if (best) this.select(best);
  },

  // The same press can come twice, if the TV takes a controller for a remote as well: from each of them once
  hear(source, name, repeated) {
    const t = performance.now(), last = this.heard;
    if (last && last.name === name && last.source !== source && t - last.at < 150) return;
    this.heard = { source, name, at: t };
    this.act(name, repeated);
  },

  // One key: up, down, left, right, ok, back, or the name of another one
  act(name, repeated) {
    const layer = this.top, across = name === 'right' ? 1 : name === 'left' ? -1 : 0, down = name === 'down' ? 1 : name === 'up' ? -1 : 0;
    if (!layer) return;
    if ((across || down) && !layer.calm) layer.since = 0;  // in a calm layer not: whoever hammers in a game mostly moves a stick as well
    if (layer.key && layer.key(name, repeated)) return;
    const element = layer.focus;
    if (across || down) this.move(across, down, undefined, layer.ring && !repeated);  // a key that is held stops at the end
    else if (repeated) return;
    else if (name === 'ok') {
      // The second half of a double press belongs to the screen before. In a `calm` layer OK even needs a short rest before it: somebody
      // whose game has just crashed may still hammer on that button
      const t = performance.now(), early = t - layer.since <= (layer.calm ? 500 : 300);
      if (!early) element && element.press && element.press();
      else if (layer.calm) layer.since = t;
    } else if (name === 'back' && layer.back) layer.back();
  },
};

// ---- keys ----

const KEY_NAMES = {
  37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 32: 'ok', 27: 'back', 8: 'back', 10009: 'back',
  403: 'red', 404: 'green', 405: 'yellow', 406: 'blue', 10252: 'play', 415: 'play', 19: 'play', 427: 'more', 10148: 'more',
};
const KEYBOARD_DONE = 65376, KEYBOARD_CANCEL = 65385;  // of the TV's own keyboard

const Keys = {
  last: 0,
  drawn: 0,
  seen: new Set(),
  listen() {
    window.addEventListener('focusin', e => (e.target.was = e.target.value));
    window.addEventListener('keydown', e => {
      // For the log: which keys this remote sends. Nothing of what somebody types
      if (ofRemote(e) && !this.seen.has(e.keyCode)) this.seen.add(e.keyCode), Log.say(`Taste ${e.keyCode}: ${e.key} an der Stelle ${e.code || '?'}`);
      const field = e.target.tagName === 'INPUT' && e.target;
      if (field) {
        // While somebody types, only these keys mean something else
        const name = { [KEYBOARD_DONE]: 'ok', [KEYBOARD_CANCEL]: 'back', 13: 'ok', 10009: 'back', 27: 'back', 38: 'up', 40: 'down' }[e.keyCode];
        if (!name) return;
        if (e.keyCode === 13 && e.repeat) return e.preventDefault();  // still the press that has opened the field
        // Nothing has been typed: the keyboard of the TV may have stayed shut, and then its own answer to OK opens it. A real keyboard says it twice
        if (e.keyCode === 13 && field.value === field.was) return void (field.was = null);
        e.preventDefault();
        if (name === 'ok' && field.done) return field.done();
        field.blur();
        return name === 'ok' || name === 'back' ? undefined : UI.act(name, e.repeat);
      }
      const name = KEY_NAMES[e.keyCode];
      if (!name || !UI.top || (UI.top.remote && !ofRemote(e))) return;
      e.preventDefault();
      if (isTwin(e)) return;
      // A held arrow key repeats faster than the picture moves on. What waited while the last step was drawn doesn't count, or
      // the choice would run on after the key is let go
      const t = performance.now();
      if (e.repeat && (t - this.last < 90 || (e.timeStamp < this.drawn && t - this.last < 500))) return;
      this.last = t;
      this.drawn = Infinity;
      requestAnimationFrame(() => setTimeout(() => (this.drawn = performance.now())));
      UI.hear('key', name, e.repeat);
    });
    // A pointer (the remote as a mouse, or a real one) chooses and presses as well. The touchpad of a controller moves it too: a
    // touch by accident is too short to count. The games would run away below it: they wait for a click, which chooses one, and a
    // click on the chosen one starts it
    const under = e => { const one = e.target.closest && (e.target.closest('.choice') || e.target.closest('.go')); return one && UI.top && UI.top.root.contains(one) && (one.stands || one); };
    let far = 0, before = 0;
    document.addEventListener('mousemove', e => {
      far = e.timeStamp - before < 300 ? far + Math.abs(e.movementX) + Math.abs(e.movementY) : 0;
      before = e.timeStamp;
      const one = far > 20 && under(e);
      if (one && one !== UI.top.focus && !one.matches('.tile')) UI.select(one, true);
    });
    document.addEventListener('click', e => {
      const one = under(e), waits = one && one.matches('.tile:not(.wide)');
      if (one && one.press && e.detail) UI.select(one, true), waits || one.press();
    });
  },
};

// Controllers move through the menus like the remote. They are only read while a menu is there
const MenuPads = {
  timer: 0,
  start() {
    if (this.timer) return;
    this.pads = new Pads();
    this.new = true;
    this.at = {};  // when each button was pressed last: the same one twice within a moment is one press
    this.timer = setInterval(() => this.read(performance.now()), 16);
  },
  stop() {
    clearInterval(this.timer);
    this.timer = 0;
  },
  read(t) {
    if (document.hidden) return (this.new = true);
    let buttons = 0, x = 0, y = 0;
    for (const pad of this.pads.read()) {
      buttons |= pad.buttons;
      if (Math.abs(pad.sticks[0]) > Math.abs(x)) x = pad.sticks[0];
      if (Math.abs(pad.sticks[1]) > Math.abs(y)) y = pad.sticks[1];
    }
    // A direction of the stick stays until the stick has left it: held aslant it would change all the time
    const far = { right: x, left: -x, up: y, down: -y };
    let stick = far[this.stick] > 10000 ? this.stick : '';
    if (!stick) stick = Object.keys(far).find(name => far[name] > 16384 && far[name] >= Math.max(Math.abs(x), Math.abs(y))) || '';
    if (this.stick && stick !== this.stick) this.letGo = t, this.back = { left: 'right', right: 'left', up: 'down', down: 'up' }[this.stick];
    // A stick that is let go springs a little past its middle
    if (stick && stick === this.back && t - this.letGo < 200) stick = '';
    this.stick = stick;
    const way = buttons & BUTTON.UP ? 'up' : buttons & BUTTON.DOWN ? 'down' : buttons & BUTTON.LEFT ? 'left' : buttons & BUTTON.RIGHT ? 'right' : this.stick;
    // A contact that bounces is still the same press
    if (way) this.held = t;
    const bounces = !way && t - this.held < 40;
    // What is held when a menu opens was not meant for it
    const fresh = this.new ? 0 : buttons & ~this.buttons;
    if (this.new || (way !== this.way && !bounces)) {
      this.way = way;
      this.next = t + 380;
      if (way && !this.new) UI.hear('pad', way, false);
    } else if (way && t >= this.next) {
      this.next = t + 110;
      UI.hear('pad', way, true);
    }
    this.buttons = buttons;
    this.new = false;
    for (const [button, name] of [[BUTTON.A, 'ok'], [BUTTON.B, 'back'], [BUTTON.Y, 'more'], [BUTTON.START, 'play']]) {
      if (!(fresh & button) || !this.timer || t - (this.at[name] || 0) < 150) continue;
      this.at[name] = t;
      UI.hear('pad', name, false);
    }
  },
};

// ---- pieces ----

const button = (text, press, { image, kind = '', note } = {}) =>
  make('button', { class: 'choice button ' + kind, press }, image && icon(image), make('span', { class: 'words' }, text, note && make('small', null, note)));

// A line of the settings. OK turns it on and off, or opens the list of its values. Without a `note` it shows the one of its value.
// `values`: [[value, text, note, quiet], …], quiet = nothing to notice
function pick(title, note, values, now, changed, image, around) {
  let at = values.find(([value]) => value === now) || values[0];
  const shown = make('span'), show = () => Object.assign(shown, { textContent: at[1], className: at[3] ? 'value quiet' : 'value' });
  const go = to => {
    if (!to || to === at) return;
    at = to;
    show();
    changed(at[0]);
  };
  show();
  const words = make('span', { class: 'words' }, title, (note === undefined ? at[2] : note) && make('small', null, note || at[2]));
  return make('button', { class: 'choice line', press: () => (values.length > 2 && !around ? selection(title, values, at).then(go) : go(values[(values.indexOf(at) + 1) % values.length])) },
    image && icon(image), words, shown);
}
const YES_NO = [[false, 'Aus'], [true, 'An']];

// The list of values, at the right edge. Resolves with the one that was chosen, or with undefined
function selection(title, values, now) {
  return new Promise(done => {
    const end = one => {
      UI.close(layer);
      done(one);
    };
    const lines = values.map(one => make('button', { class: 'choice line', press: () => end(one) }, make('span', { class: 'words' }, one[1], one[2] && make('small', null, one[2])), one === now && icon('check')));
    const layer = UI.open(make('div', { class: 'menu' }, make('div', { class: 'scroll' }, make('div', { class: 'rows slant' }, make('h2', null, title), lines))), {
      back: () => end(), first: lines[values.indexOf(now)], key: name => name === 'left' && (end(), true),
    });
  });
}

// What belongs together stays in one line: "3-mal", "40 %"
const tied = text => String(text).replace(/-mal/g, '-\u2060mal').replace(/ %/g, '\u00a0%');

// A short message at the bottom. It leaves by itself
const hushToast = () => document.querySelectorAll('.toast').forEach(one => one.remove());
function toast(text, kind = '') {
  hushToast();
  const one = make('div', { class: 'toast ' + kind }, tied(text));
  document.body.appendChild(one);
  setTimeout(() => one.remove(), Math.max(3500, 1500 + text.length * 60));
}

// A question over the screen. Resolves with the value of the answer, or undefined for the back key.
// `answers`: [[text, value, kind], …]
function question(title, text, answers) {
  Log.say('Frage: ' + title);
  return new Promise(done => {
    const answer = value => {
      UI.close(layer);
      done(value);
    };
    const buttons = answers.map(([words, value, kind]) => button(words, () => answer(value), { kind }));
    const paragraphs = [].concat(text || []).map(one => make('p', null, one));
    const layer = UI.open(make('div', { class: 'veil' }, make('div', { class: 'box' }, make('h2', null, title), ...paragraphs, make('div', { class: 'answers' }, ...buttons))), {
      back: () => answer(undefined),
    });
  });
}
