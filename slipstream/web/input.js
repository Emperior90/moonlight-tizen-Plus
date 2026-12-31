// Everything you press: controllers, mouse and keyboard at the TV, on their way to the PC, and the rumble on its way back.
// The menus use the same reading of the controllers (Pads).
'use strict';

const BUTTON = {
  UP: 1, DOWN: 2, LEFT: 4, RIGHT: 8, START: 0x10, SELECT: 0x20, L3: 0x40, R3: 0x80, L1: 0x100, R1: 0x200, HOME: 0x400,
  A: 0x1000, B: 0x2000, X: 0x4000, Y: 0x8000, TOUCHPAD: 0x100000, SHARE: 0x200000,
};
// The order of the browser. Between R1 and SELECT are the two triggers
const ORDER = [
  BUTTON.A, BUTTON.B, BUTTON.X, BUTTON.Y, BUTTON.L1, BUTTON.R1, 0, 0, BUTTON.SELECT, BUTTON.START, BUTTON.L3, BUTTON.R3,
  BUTTON.UP, BUTTON.DOWN, BUTTON.LEFT, BUTTON.RIGHT, BUTTON.HOME,
];
const XBOX = 1, PLAYSTATION = 2, NINTENDO = 3, FAMILIES = ['unbekannte Bauart', 'Xbox', 'PlayStation', 'Nintendo'];

// Which family a controller belongs to: the PC shows the matching buttons in its games. On a TV the name can be all there is, and
// over Bluetooth Sony's controllers simply call themselves "Wireless Controller"
function familyOf(id) {
  const vendor = (id.match(/vendor: *([0-9a-f]{4})/i) || id.match(/^([0-9a-f]{4})-[0-9a-f]{4}-/i) || [])[1];
  const family = { '054c': PLAYSTATION, '045e': XBOX, '2dc8': XBOX, '057e': NINTENDO }[(vendor || '').toLowerCase()];
  if (family) return family;
  if (/dualsense|dualshock|playstation|sony|^wireless controller *(\(|$)/i.test(id)) return PLAYSTATION;
  if (/x-?box|8bitdo/i.test(id)) return XBOX;
  return /nintendo|joy-con|pro controller/i.test(id) ? NINTENDO : 0;
}

// A trigger that rests a little above zero would be held for ever in some games
const pull = button => {
  const value = button ? Math.round(button.value * 255) : 0;
  return value > 4 ? Math.min(value, 255) : 0;
};

class Pads {
  constructor() {
    this.places = [];
  }

  // The controllers as they are now. An entry stays the same object as long as the controller stays, `fresh` says whether
  // anything about it changed since the last call
  read() {
    const all = navigator.getGamepads ? navigator.getGamepads() : [];
    const found = [];
    for (let i = 0; i < Math.min(all.length, 16); i++) {
      const pad = all[i];
      if (!pad || !pad.connected) {
        this.places[i] = null;
        continue;
      }
      let place = this.places[i];
      const parts = 100 * pad.buttons.length + pad.axes.length;
      if (!place || place.id !== pad.id || place.parts !== parts) {
        const family = familyOf(pad.id);
        place = this.places[i] = {
          number: i, id: pad.id, parts, family, real: Pads.proven[i] === pad.id, first: null, buttons: 0, left: 0, right: 0, sticks: [0, 0, 0, 0],
          extra: family === PLAYSTATION ? BUTTON.TOUCHPAD : BUTTON.SHARE,
        };
      }
      place.pad = pad;
      place.fresh = !place.first;
      this.take(place, pad);
      if (!place.first) place.first = [place.left, place.right, ...place.sticks];
      if (!place.real && moved(place)) {
        place.real = true;
        Pads.proven[i] = pad.id;
        if (!Pads.seen.has(pad.id)) {
          Pads.seen.add(pad.id);
          Log.say(`Controller ${i}: ${pad.id}, ${pad.mapping || 'ohne Zuordnung'}, ${pad.buttons.length} Tasten, ${pad.axes.length} Achsen, ${pad.vibrationActuator ? 'vibriert' : 'ohne Vibration'}, ${FAMILIES[place.family]}, in Ruhe ${place.first.join(' ')}`);
        }
      }
      if (place.real) found.push(place);
    }
    return found;
  }

  // Values that are no numbers leave everything as it was
  take(place, { buttons, axes }) {
    let held = 0;
    for (let i = 0; i < buttons.length && i < 18; i++) {
      if (buttons[i].pressed) held |= i < 17 ? ORDER[i] : place.extra;
    }
    const left = pull(buttons[6]), right = pull(buttons[7]), news = held & ~place.buttons;
    if (news) Pads.pressed = { buttons: news, at: performance.now() };
    if (held !== place.buttons || left !== place.left || right !== place.right) {
      Object.assign(place, { buttons: held, left, right, fresh: true });
    }
    for (let i = 0; i < 4; i++) {
      // Up is positive for the PC. A stick never lies quite still: steps that nobody can feel don't count
      const value = Math.max(-32767, Math.min(32767, Math.round(axes[i] * (i & 1 ? -32767 : 32767)))), step = Math.abs(value - place.sticks[i]);
      if (step >= 64 || (step && !value)) place.sticks[i] = value, place.fresh = true;
    }
  }
}

// The TV can list controllers that don't exist. Neither their time nor events tell them apart, but only a real one ever moves.
// What is known once counts for the whole app, until another one takes the place
const moved = ({ buttons, left, right, sticks, first }) => buttons || Math.abs(left - first[0]) > 2 || Math.abs(right - first[1]) > 2
  || sticks.some((value, i) => Math.abs(value) > 16384 || Math.abs(value - first[2 + i]) > 327);
Pads.proven = [];
Pads.seen = new Set();  // for the log: each kind of controller once
Pads.pressed = { buttons: 0, at: 0 };
// The browser lets go of the motors of a controller only if somebody listens
addEventListener('gamepaddisconnected', () => {});

// A TV can turn a controller into a remote as well: then every press arrives a second time, as a key, and the left stick as an arrow.
// The menus don't need to know that: UI.hear takes a direction only once. `places`: the controllers of a game
const TWINS = { 13: BUTTON.A, 27: BUTTON.B, 10009: BUTTON.B, 37: BUTTON.LEFT, 38: BUTTON.UP, 39: BUTTON.RIGHT, 40: BUTTON.DOWN };
const STICK = { 37: [0, -1], 38: [1, 1], 39: [0, 1], 40: [1, -1] };
function isTwin({ keyCode }, places = []) {
  const [axis, way] = STICK[keyCode] || [];
  const twin = !!(Pads.pressed.buttons & TWINS[keyCode]) && performance.now() - Pads.pressed.at < 150
    || places.some(place => place && place.real && way * place.sticks[axis] > 4000);
  if (twin) Log.once('Der Fernseher macht aus dem Controller auch eine Fernbedienung. Die doppelten Tasten zählen nicht.');
  return twin;
}

// A controller as somebody wants to have it in games. `map` says for each of its 16 buttons, in the order of the browser, which one it
// is there, or -1 for none. `sticks` says for each axis where it rests and where its two ends are. Both can be missing.
// Returns [buttons, left, right, sticks]
function adjusted({ map, sticks: axes }, buttons, left, right, sticks) {
  if (map) {
    const pulls = [left, right], given = [0, 0];
    let held = buttons & ~ORDER.slice(0, 16).reduce((all, one) => all | one);
    map.forEach((to, i) => {
      const trigger = i === 6 || i === 7, value = trigger ? pulls[i - 6] : buttons & ORDER[i] ? 255 : 0;
      if (to === 6 || to === 7) given[to - 6] = Math.max(given[to - 6], value);
      else if (to >= 0 && value > (trigger ? 76 : 0)) held |= ORDER[to];  // a trigger counts as pressed after a third of its way
    });
    [buttons, [left, right]] = [held, given];
  }
  if (axes) {
    sticks = sticks.map((value, i) => {
      const [rest, low, high] = axes[i], share = (value - rest) / (value > rest ? high - rest : rest - low);
      return Math.round(32767 * Math.max(-1, Math.min(1, share)));
    });
  }
  return [buttons, left, right, sticks];
}

// The messages of the protocol. Each one starts with its length and its kind
function message(kind, size, write) {
  const bytes = new Uint8Array(8 + size), view = new DataView(bytes.buffer);
  view.setUint32(0, 4 + size);
  view.setUint32(4, kind, true);
  write(view, bytes);
  return bytes;
}
const KEYBOARD = 2, MOUSE = 3, CONTROLLER = 0x10;
const LEFT_BUTTON = 1, MIDDLE_BUTTON = 2, RIGHT_BUTTON = 3, BACK_BUTTON = 4, FORWARD_BUTTON = 5;

// The PC takes the number of a key as its place on a US keyboard and applies its own layout. So the place counts and not the
// letter, or Y and Z would change places on a German keyboard
const KEY_CODES = {
  Backspace: 0x08, Tab: 0x09, Enter: 0x0d, NumpadEnter: 0x0d, Pause: 0x13, CapsLock: 0x14, Escape: 0x1b, Space: 0x20, PageUp: 0x21, PageDown: 0x22,
  End: 0x23, Home: 0x24, ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28, PrintScreen: 0x2c, Insert: 0x2d, Delete: 0x2e,
  MetaLeft: 0x5b, MetaRight: 0x5c, ContextMenu: 0x5d, NumpadMultiply: 0x6a, NumpadAdd: 0x6b, NumpadSubtract: 0x6d, NumpadDecimal: 0x6e,
  NumpadDivide: 0x6f, NumLock: 0x90, ScrollLock: 0x91, ShiftLeft: 0xa0, ShiftRight: 0xa1, ControlLeft: 0xa2, ControlRight: 0xa3, AltLeft: 0xa4,
  AltRight: 0xa5, Semicolon: 0xba, Equal: 0xbb, Comma: 0xbc, Minus: 0xbd, Period: 0xbe, Slash: 0xbf, Backquote: 0xc0, BracketLeft: 0xdb,
  Backslash: 0xdc, BracketRight: 0xdd, Quote: 0xde, IntlBackslash: 0xe2,
};
// Numbers above 255 only exist on the remote. They have a place all the same: the green button that of F2, the back button that of
// Escape. Its pause button shares its number with the key of a keyboard, but not the name
const ofRemote = ({ keyCode, key }) => keyCode > 255 || (keyCode === 19 && key !== 'Pause');
function keyOf(e) {
  const { code, keyCode } = e;
  if (ofRemote(e)) return 0;
  const [, letter, digit, pad, f] = /^(?:Key([A-Z])|Digit(\d)|Numpad(\d)|F(\d+))$/.exec(code || '') || [];
  if (letter) return letter.charCodeAt(0);
  if (digit) return 0x30 + +digit;
  if (pad) return 0x60 + +pad;
  if (f) return 0x6f + +f;
  // Without a place the number of the letter has to do
  return KEY_CODES[code] || (keyCode === 229 ? 0 : keyCode);
}

const padArrives = (number, family, abilities, buttons) => message(0x55000004, 8, view => {
  view.setUint8(8, number);
  view.setUint8(9, family);
  view.setUint16(10, abilities, true);
  view.setUint32(12, buttons, true);
});
const padState = (number, present, buttons, left, right, sticks) => message(0x0c, 26, view => {
  [0x1a, number, present, 0x14, buttons & 0xffff, left | right << 8, ...sticks, 0x9c, buttons >>> 16, 0x55]
    .forEach((value, i) => view.setUint16(8 + 2 * i, value & 0xffff, true));
});
const mouseMoves = (x, y) => message(7, 4, view => (view.setInt16(8, x), view.setInt16(10, y)));
const mouseButton = (button, down) => message(down ? 8 : 9, 1, view => view.setUint8(8, button));
const mouseWheel = amount => message(10, 6, view => (view.setInt16(8, amount), view.setInt16(10, amount)));
const mouseWheelSideways = amount => message(0x55000001, 2, view => view.setInt16(8, amount));
const keyboardKey = (code, modifiers, down) => message(down ? 3 : 4, 6, view => {
  view.setUint16(9, 0x8000 | code, true);
  view.setUint8(11, modifiers);
});
const typedText = part => message(0x17, part.length, (view, bytes) => bytes.set(part, 8));

const MENU_HOLD = 1000, TOGETHER = 100, CALM_AFTER = 10000, REPEAT = 100, GONE_AFTER = 4000;
// Milliseconds between two looks at the controllers. Waking up is what costs the TV, not the look, and while a button is held the browser wakes
// three more of its threads at every look. A usual controller speaks every 8 ms
const LOOK = { PLAY: 8, CALM: 20, NOTHING: 50, MENU: 100 };
const BOTH = BUTTON.SELECT | BUTTON.START;
const busy = ({ buttons, left, right, sticks }) => buttons || left || right || sticks.some(value => Math.abs(value) > 4000);

class Input {
  // `tell` hears 'menu', 'numbers', 'leave' and 'mouse' (with true or false). `family`: what the PC shall take every controller
  // for, 0 = what it is. `pads`: what somebody changed at controllers, by their ids
  constructor({ link, rumble, family = 0, pads = {}, tell }) {
    this.link = link;
    this.own = pads;
    this.rumble = rumble;
    this.family = family;
    this.tell = (...what) => queueMicrotask(() => tell(...what));
    this.pads = new Pads();
    this.known = [];             // what the PC knows of each controller
    this.paused = false;         // a menu is open or the app isn't visible
    this.mouse = false;          // the controller moves the mouse
    this.mouseButtons = 0;
    this.keys = new Map();
    this.move = [0, 0];
    this.wheel = [0, 0];
    this.changed = this.last = performance.now();
    this.longest = this.lapses = 0;  // for the log: ms between two looks at the controllers, and how often one was away
    this.listeners = [];
    this.pace(LOOK.PLAY);
  }

  pace(every) {
    if (this.stopped) return;
    if (every === this.every) return;
    this.every = every;
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      const t = performance.now();
      this.read(t);
      this.pace(this.paused ? LOOK.MENU : !this.known.some(Boolean) ? LOOK.NOTHING : t - this.changed > CALM_AFTER ? LOOK.CALM : LOOK.PLAY);
    }, every);
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    this.listeners.forEach(([target, name, how]) => target.removeEventListener(name, how, true));
    this.rumble.hush(true);
  }

  pause(on) {
    if (on === this.paused || this.stopped) return;
    this.paused = on;
    this.rumble.hush(on);
    if (on) this.release();
    // What is held now (the button that closed the menu) belongs to the menu until it is released
    this.known.forEach(known => known && (known.away = ~0, known.mode = FREE));
    this.changed = performance.now();
    this.read(this.changed);
    if (!on) this.pace(LOOK.PLAY);
  }

  send(channel, bytes) {
    return sendInput(this.link, channel, true, bytes);
  }

  // Whoever stands still in a game takes it for the picture. The log knows better, but one that comes and goes all the time shall not fill it
  lapse(text) {
    if (this.lapses++ < 30) Log.say(text);
  }

  read(t) {
    if (this.paused && this.known.every(known => !known || known.sent && known.sent.sticks === NOTHING)) return;
    const found = this.pads.read(), gone = [];
    let present = 0;
    for (const place of found) present |= 1 << place.number;
    for (const known of this.known) {
      if (!known) continue;
      const now = found.find(place => place.number === known.place.number);
      if (now && now.id === known.place.id) {
        if (known.gone && t - known.gone > 100) this.lapse(`Controller ${now.number} war ${Math.round(t - known.gone)} ms weg`);
        known.place = now;
        known.gone = 0;
      } else {
        // Perhaps only a gap in the connection. Nothing is held any more, but for the PC it is still there: games stop otherwise
        known.gone = known.gone || t;
        if (!now && t - known.gone < GONE_AFTER) present |= 1 << known.place.number;
        gone.push(known);
      }
    }
    for (const known of gone) {
      const i = known.place.number, over = found.some(place => place.number === i) || t - known.gone >= GONE_AFTER;
      if (!over) {
        this.tellPad(known, known.place, present, 0, 0, 0, NOTHING);
        continue;
      }
      // Its own bit has to be missing, also if another one already stands in its place: that is what unplugs it at the PC
      if (!this.send(CONTROLLER + i, padState(i, present & ~(1 << i), 0, 0, 0, [0, 0, 0, 0]))) return;
      this.known[i] = null;
      this.changed = t;
      this.lapse(`Controller ${i} ist weg`);
    }
    for (const place of found) {
      if (!this.known[place.number] && !this.welcome(place)) return;
    }

    const elapsed = Math.min(t - this.last, 50);
    if (this.every === LOOK.PLAY) this.longest = Math.max(this.longest, t - this.last);
    this.last = t;
    let pointer = [0, 0], scroll = [0, 0], pressed = 0;
    for (const place of found) {
      const known = this.known[place.number];
      // A stick that is held still at its end is no rest: the next press shall be seen as fast as ever
      if (place.fresh || (!this.paused && busy(place))) this.changed = t;
      if (this.paused) {
        this.tellPad(known, place, present, 0, 0, 0, NOTHING);
        continue;
      }
      const buttons = this.sort(known, place.buttons & ~(known.away &= place.buttons), t);
      if (this.mouse) {
        const [x, y, across, along] = place.sticks.map(value => value / 32767);
        const add = (sum, x, y, most) => {
          const far = Math.hypot(x, y), speed = far < 0.15 ? 0 : most * ((Math.min(far, 1) - 0.15) / 0.85) ** 2 / far;
          return [sum[0] + x * speed, sum[1] + y * speed];
        };
        pointer = add(pointer, x, -y, 2000);
        scroll = add(scroll, across, along, 1800);
        if (buttons & (BUTTON.A | BUTTON.L1)) pressed |= 1 << LEFT_BUTTON;
        if (buttons & (BUTTON.B | BUTTON.R1)) pressed |= 1 << RIGHT_BUTTON;
        if (buttons & (BUTTON.X | BUTTON.Y)) pressed |= 1 << MIDDLE_BUTTON;
        this.tellPad(known, place, present, 0, 0, 0, NOTHING);
      } else {
        const own = this.own[place.id];
        this.tellPad(known, place, present, ...(own ? adjusted(own, buttons, place.left, place.right, place.sticks) : [buttons, place.left, place.right, place.sticks]));
      }
    }
    if (this.mouse && !this.paused) {
      this.push(pointer, scroll, elapsed / 1000);
      this.hold(pressed);
      if (pointer[0] || pointer[1] || scroll[0] || scroll[1]) this.changed = t;
    }
  }

  // A controller the PC doesn't know yet
  welcome(place) {
    const abilities = (place.pad.buttons.length > 7 ? 1 : 0) | (this.rumble.can(place.pad) ? 2 : 0);
    const buttons = ORDER.slice(0, place.pad.buttons.length).reduce((all, one) => all | one, place.pad.buttons.length > 17 ? place.extra : 0);
    if (!this.send(CONTROLLER + place.number, padArrives(place.number, this.family || place.family, abilities, buttons))) return false;
    if (this.own[place.id]) Log.once(`Controller ${place.number} ist in den Einstellungen angepasst`);
    // What is held now chose the game and isn't meant for it
    this.known[place.number] = { place, sent: null, told: 0, away: ~0, gone: 0, ours: 0, mode: FREE, since: 0, together: 0, again: 0, until: 0 };
    return true;
  }

  tellPad(known, place, present, buttons, left, right, sticks) {
    const sent = known.sent;
    if (sent && sent.present === present && sent.buttons === buttons && sent.left === left && sent.right === right
      && sent.sticks.every((value, i) => value === sticks[i])) {
      // What is held is said again now and then: after a new connection the PC lets go of everything once more when it
      // notices the end of the old one
      if (this.last - known.told < REPEAT || !busy({ buttons, left, right, sticks })) return;
    }
    if (this.send(CONTROLLER + place.number, padState(place.number, present, buttons, left, right, sticks))) {
      known.sent = { present, buttons, left, right, sticks: sticks === NOTHING ? sticks : sticks.slice() };
      known.told = this.last;
    }
  }

  // The combinations that mean something to the app. Returns the buttons for the game: SELECT and START are held back for a
  // moment, because both of them together for a second open the menu and the game shouldn't notice it
  sort(known, held, t) {
    const wish = held === (BOTH | BUTTON.L1 | BUTTON.R1) ? 'leave'
      : held === (BUTTON.SELECT | BUTTON.L1 | BUTTON.R1 | BUTTON.X) ? 'numbers' : '';
    if (wish && wish !== known.wish) this.tell(wish);
    known.wish = wish;
    // Its buttons belong to the app until they are let go
    if (wish) known.ours = held, known.mode = FREE, known.two = known.until = 0;
    held &= ~(known.ours &= held);

    const two = held & BOTH;
    if (known.mode === FREE) {
      if (two & ~known.two && !(held & ~BOTH)) known.mode = WAITING, known.since = t, known.together = 0;
    } else if (known.mode === TAKEN) {
      if (!two) known.mode = FREE;
    }
    if (known.mode === WAITING) {
      const before = known.two;
      if (two === BOTH && !known.together) known.together = t;
      if (held & ~BOTH) {
        known.mode = FREE;
      } else if (two === BOTH && t - known.together >= MENU_HOLD) {
        known.mode = TAKEN;
        this.tell('menu');
      } else if (before & ~two) {
        // Let go before it became the menu: the game gets the press now
        known.mode = FREE;
        known.again = before;
        known.until = t + Math.max(50, Math.min(t - known.since, 200));
      } else if (two !== BOTH && t - known.since >= (this.mouse ? MENU_HOLD : TOGETHER)) {
        if (this.mouse && two === BUTTON.START) {
          this.setMouse(false);
          known.mode = TAKEN;
        } else {
          known.mode = FREE;
        }
      }
    }
    known.two = two;
    return (known.mode === FREE ? held : held & ~BOTH) | (t < known.until ? known.again : 0);
  }

  setMouse(on) {
    if (this.mouse === on) return;
    this.mouse = on;
    this.move = [0, 0];
    this.wheel = [0, 0];
    if (!on) this.hold(0);
    this.tell('mouse', on);
  }

  // Moves the pointer and the wheel for this moment. What is less than a whole step stays for the next one
  push(pointer, scroll, seconds) {
    this.move = this.move.map((rest, i) => (pointer[i] ? rest + pointer[i] * seconds : 0));
    const [x, y] = this.move.map(Math.trunc);
    if ((x || y) && this.send(MOUSE, mouseMoves(x, y))) this.move = [this.move[0] - x, this.move[1] - y];
    this.wheel = this.wheel.map((rest, i) => (scroll[i] ? rest + scroll[i] * seconds : 0));
    [mouseWheelSideways, mouseWheel].forEach((form, i) => {
      if (Math.abs(this.wheel[i]) < 30) return;
      const amount = Math.trunc(this.wheel[i]);
      if (this.send(MOUSE, form(amount))) this.wheel[i] -= amount;
    });
  }

  hold(buttons) {
    for (const button of [LEFT_BUTTON, MIDDLE_BUTTON, RIGHT_BUTTON, BACK_BUTTON, FORWARD_BUTTON]) {
      const bit = 1 << button;
      if ((buttons ^ this.mouseButtons) & bit && this.send(MOUSE, mouseButton(button, !!(buttons & bit)))) this.mouseButtons ^= bit;
    }
  }

  // Lets go of everything the PC still holds because of the mouse or the keyboard
  release() {
    this.hold(0);
    for (const [code, modifiers] of this.keys) this.send(KEYBOARD, keyboardKey(code, modifiers, false));
    this.keys.clear();
  }

  // Has the PC confirmed everything? While the network is gone it can't, and later all of it goes out again
  arrived() {
    return Atomics.load(this.link, LINK.THERE) === Atomics.load(this.link, LINK.WRITTEN);
  }

  type(text) {
    // Whole characters only: a piece never ends in the middle of one
    let part = [];
    for (const character of text) {
      const bytes = new TextEncoder().encode(character);
      if (part.length + bytes.length > 32) this.send(KEYBOARD, typedText(part)), part = [];
      part.push(...bytes);
    }
    if (part.length) this.send(KEYBOARD, typedText(part));
  }

  press(code, modifiers = 0) {
    this.send(KEYBOARD, keyboardKey(code, modifiers, true));
    this.send(KEYBOARD, keyboardKey(code, modifiers, false));
  }

  // A real mouse and a real keyboard at the TV. The mouse belongs to the PC after the first click into the picture
  listen(surface) {
    const on = (target, name, how) => {
      target.addEventListener(name, how, true);
      this.listeners.push([target, name, how]);
    };
    const modifiersOf = e => (e.shiftKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0);
    const mine = () => !this.paused && document.pointerLockElement === surface;
    const hasTouchpad = () => this.known.some(known => known && known.place.family === PLAYSTATION);
    on(document, 'keydown', e => {
      const key = keyOf(e);
      if (this.paused || !key) return;
      e.preventDefault();
      if (isTwin(e, this.pads.places)) return;
      if (!e.code) Log.once('Die Tastatur nennt nur Nummern. Y und Z können vertauscht sein.');
      // The PC repeats a held key by itself, and the key that closed the menu may still be held
      if (e.repeat || this.keys.has(key)) return;
      this.keys.set(key, 0);
      this.send(KEYBOARD, keyboardKey(key, modifiersOf(e), true));
    });
    on(document, 'keyup', e => {
      const key = keyOf(e);
      if (this.keys.delete(key)) this.send(KEYBOARD, keyboardKey(key, modifiersOf(e), false));
    });
    on(surface, 'mousedown', e => {
      if (this.paused) return;
      // The touchpad of a PlayStation controller is a mouse for the TV: a touch by accident shall not reach the game
      if (!mine()) return hasTouchpad() || (surface.requestPointerLock && surface.requestPointerLock());
      this.hold(this.mouseButtons | 1 << e.button + 1);
    });
    on(document, 'mouseup', e => this.hold(this.mouseButtons & ~(1 << e.button + 1)));
    on(document, 'mousemove', e => {
      if (!e.movementX && !e.movementY) return;
      if (mine()) this.send(MOUSE, mouseMoves(e.movementX, e.movementY));
      else if (hasTouchpad()) Log.once('Eine Maus bewegt sich. Ist keine da, ist es das Touchpad des Controllers.');
    });
    on(document, 'wheel', e => {
      if (!mine()) return;
      // These count 120 for each step of the wheel, like Windows. `deltaY` has another unit on every device
      const [across, along] = [-e.wheelDeltaX, e.wheelDeltaY].map(d => Math.max(-960, Math.min(960, Math.round(d))));
      if (along) this.send(MOUSE, mouseWheel(along));
      if (across) this.send(MOUSE, mouseWheelSideways(across));
    });
    on(document, 'pointerlockchange', () => mine() || this.release());
    // A bar of the TV has the keys now
    on(window, 'blur', () => {
      this.release();
      if (Pads.pressed.buttons & BUTTON.HOME && performance.now() - Pads.pressed.at < 1000) Log.once('Die Taste in der Mitte des Controllers öffnet die Leiste des Fernsehers.');
    });
  }
}
const FREE = 0, WAITING = 1, TAKEN = 2, NOTHING = [0, 0, 0, 0];

// The rumble that the PC wishes. Over Bluetooth every change takes air time away from the picture, and while one is on its way no
// button is read. So there are at most ten per second, the newest one wins, and only two may be under way. A stop never waits
class Rumble {
  constructor(on = true) {
    this.on = on;
    this.quiet = false;
    this.running = new Map();
  }

  can(pad) {
    return !!(this.on && pad && pad.vibrationActuator && pad.vibrationActuator.playEffect);
  }

  set(number, low, high) {
    if (!this.on) return;
    let state = this.running.get(number);
    if (!state) this.running.set(number, state = { low: 0, high: 0, timer: 0, played: -1000, runs: false, open: new Set() });
    if (state.low === low && state.high === high) return;
    state.low = low;
    state.high = high;
    clearTimeout(state.timer);
    const early = state.played + 100 - performance.now();
    if (early > 0 && (low || high)) state.timer = setTimeout(() => this.play(number, state), early);
    else this.play(number, state);
  }

  play(number, state) {
    const pad = navigator.getGamepads()[number], on = !this.quiet && (state.low || state.high);
    if (!this.can(pad) || !(on || state.runs)) return;
    if (on && state.open.size > 1) return (state.timer = setTimeout(() => this.play(number, state), 50));
    const motors = pad.vibrationActuator, turn = {}, over = () => state.open.delete(turn);
    const strength = { startDelay: 0, duration: on ? 1000 : 1, strongMagnitude: on ? state.low / 65535 : 0, weakMagnitude: on ? state.high / 65535 : 0 };
    // Asked again before it ends. It ends by itself if the app should stop suddenly
    if (on) state.played = performance.now(), state.timer = setTimeout(() => this.play(number, state), 750);
    state.runs = !!on;
    state.open.add(turn);
    setTimeout(over, 750);  // some never answer
    const answer = what => {
      over();
      const bad = /invalid|support|error/i.test(what);
      if (Rumble.told[bad]) return;
      Rumble.told[bad] = true;
      Log.say(`Vibration${bad ? ' geht nicht' : ''}: ${what}`);
    };
    try {
      Promise.resolve(!on && motors.reset ? motors.reset() : motors.playEffect('dual-rumble', strength)).then(answer, e => answer('Error ' + (e ? e.message : '')));
    } catch (e) {
      answer('Error ' + e.message);
    }
  }

  // Quiet while a menu is open. What the PC wishes meanwhile counts again afterwards
  hush(on) {
    this.quiet = on;
    this.running.forEach((state, number) => {
      clearTimeout(state.timer);
      if (state.low || state.high) this.play(number, state);
    });
  }
}
Rumble.told = {};  // for the log: the first answer of the TV, and the first refusal
