// The Stream Menu and the menu of an app tile.
//
// The Stream Menu opens during a stream with the Play/Pause key of the remote (remoteControllerHandler() in
// remote_controller.js) or by holding Select + Start on a gamepad for 1 second (UpdateStreamMenuCombo() in
// wasm/gamepad.cpp, which posts 'streamMenuRequested'). While it is open, the WebAssembly module sends the PC every
// controller released (setStreamMenuOpen()), the keys of the remote and the keyboard stay in the UI (initSpecialKeys()
// in index.js), and the gamepad polling of the menus runs, so the remote and the gamepads move through the menu as in
// the other menus (Views.StreamMenu in navigation.js). The video keeps playing behind it.
//
// The menu of an app tile opens in the app grid with CH+ or Play/Pause on the remote and Select on a gamepad
// (Views.Apps in navigation.js): Start or Resume, Quit, Hide or show the app, and Show hidden apps. Hidden apps are
// stored per host in localStorage and matched by their ID or their title, since Sunshine can give an app a new ID when
// its entry changes.
//
// A Stream Menu on Play/Pause comes from the fork of fidoboy (moonlight-tizen-ac3, GPL-3.0), which took it from
// Diogo8500 (brightcraft/moonlight-tizen pull request 177). The key combinations are ported from there (see
// buildKeyComboEvents()); the menus, the gamepad combo and the handling of the input here are new.
//
// Its bitrate entry changes the bitrate in steps of 5 Mbps with LEFT and RIGHT, and OK reconnects the stream with it
// (restartStreamWithSettings() in index.js), as StreamLight does for its stream settings. The surround quality entry,
// which only shows while the stream has more than 2 audio channels, works the same way with its two values: LEFT sets
// Efficient and RIGHT High. OK on either entry reconnects once with every change that waits on both. 'Refresh picture'
// asks the host for a keyframe (requestStreamKeyframe()), like 'Reset Decoder' of the stream page of moonlight-xbox.
// 'Type text…' opens a text field for the keyboard of the TV, whose text goes to the PC as Unicode (sendText() of
// wasm/input.cpp), like the keyboard of the game menu of Artemis and of StreamLight 8.0.0.
//
// Since 2.3.2 the keys for the PC have panels of their own, which take the place of the entries like the text panel:
// 'Shortcuts…' (the key combinations in two named groups) and 'Function keys…' (F1 to F12 as a block of keys, 4 in a
// row). 'Shut down or restart the PC…' asks first, with the focus on Cancel, and then types the shutdown command of
// Windows into its Run dialog (the power sequence below), which the menu of a PC in the PC list does as well
// (pcPowerDialog() in index.js): Windows key + R, the command as text (independent of the keyboard layout of the PC),
// and Enter. GameStream has no command for it. Since 2.3.10 the command waits PC_POWER_DELAY_S seconds on the PC, and
// the TV ends the stream right after Enter and quits the app on the PC meanwhile, so that the host undoes what it
// changed for the stream before the PC goes off. Since 2.3.5 'Quit app on the PC' asks first as well, with the focus on
// Cancel, in the words of the same question of the app list (streamQuitPanel).

// Whether the Stream Menu is open
var isStreamMenuOpen = false;
// Whether the mouse emulation of the stream is on, from the 'mouseEmulationOn' and 'mouseEmulationOff' messages
var streamMouseEmulationActive = false;
// Whether the user chose 'Quit app on the PC', so the app is quit once the stream ended (messages.js)
var quitAppAfterStream = false;
// Whether the stream had the pointer locked when the Stream Menu opened, so that Resume locks it again
var streamMenuPointerWasLocked = false;
// Host whose hidden apps the app grid shows, dimmed, after 'Show hidden apps', or null
var showHiddenAppsHost = null;
// Number of apps of the shown host that are hidden, counted when the app grid is built
var appGridHiddenCount = 0;
// The apps of the host that the app grid was built for last, all of them in its order: { serverUid, apps }, or null
var appGridApps = null;
// Host and app that the app menu is open for, or null
var appMenuTarget = null;
// The bitrate in Mbps that the bitrate entry of the Stream Menu shows, which starts at the bitrate of the stream
var streamMenuBitrateMbps = 0;
// The surround audio quality that the surround quality entry of the Stream Menu shows ('High' or 'Efficient'), which
// starts at the quality of the stream
var streamMenuSurroundQuality = 'High';
// Whether the text panel of 'Type text…' shows in place of the entries of the Stream Menu
var isStreamTextOpen = false;
// The entry of the Stream Menu whose panel shows in place of its entries ('Shortcuts…', 'Function keys…' or 'Shut down or
// restart the PC…'), or null; the text panel of 'Type text…' has isStreamTextOpen
var streamMenuPanel = null;
// Whether the key that opened the panel may still be held: the auto-repeat of a held RIGHT, which opens 'Shortcuts…' and
// 'Function keys…', doesn't move on in the panel (remoteControllerHandler() in remote_controller.js)
var streamMenuPanelKeyHeld = false;

// Keys that the Stream Menu sends to the PC: Windows virtual-key codes, pressed in this order and released in reverse
const STREAM_MENU_KEYS = {
  streamMenuKeyWin: [0x5B], // Left Windows
  streamMenuKeyAltTab: [0xA4, 0x09], // Left Alt + Tab
  streamMenuKeyAltF4: [0xA4, 0x73], // Left Alt + F4
  streamMenuKeyEsc: [0x1B], // Esc
  // The usual key of Windows games and emulators to switch between fullscreen and a window. The stream menu of
  // Diogo8500 (brightcraft/moonlight-tizen pull request 177, 973a61b) offers F11 for this.
  streamMenuKeyAltEnter: [0xA4, 0x0D], // Left Alt + Enter
};
// The function keys F1 to F12 that the Stream Menu sends to the PC, each a key of its own (Windows virtual-key codes 0x70
// to 0x7B): every host types them with the same scan code on every keyboard layout of the PC
const STREAM_FUNCTION_KEYS = {};
for (let n = 1; n <= 12; n++) {
  STREAM_FUNCTION_KEYS['streamMenuKeyF' + n] = [0x6F + n];
}
// The function keys in a row of their panel (.stream-key-grid in style.css), which UP and DOWN step by (Views.StreamFKeys)
const STREAM_FUNCTION_KEY_COLUMNS = 4;
// The entries of the Stream Menu that open a panel in place of its entries, and the panel of each
const STREAM_MENU_PANELS = { streamMenuShortcuts: 'streamShortcutsPanel', streamMenuFKeys: 'streamFKeysPanel', streamMenuPower: 'streamPowerPanel',
  streamMenuQuit: 'streamQuitPanel' };
// The power commands of the PC that 'Shut down or restart the PC…' types into the Run dialog of Windows: a full
// shutdown or a restart, without /f, so that Windows asks before it closes an app with unsaved work. Each waits
// PC_POWER_DELAY_S seconds first, in a window of the command prompt that shows on the PC meanwhile (closing it cancels
// the shutdown or restart): the TV ends the stream right after Enter and quits the app on the PC (quitAppForPcPower()),
// and Sunshine runs the undo commands of the app, e.g. those that give the PC its display settings back, only when the
// app is quit. A PC that went off during the stream never ran them, and showed a black screen at the next start.
// shutdown /t 90 would wait as well, but a time above 0 implies /f; /nobreak keeps a key pressed in the window from
// ending the wait early, and >nul keeps the countdown of timeout out of it. They go to the PC as text (sendText() of
// the module), the only input that doesn't depend on its keyboard layout: typed as keys, '/' would arrive as '-' on a
// German layout, since every host types keys with the scan codes of a US keyboard. A command is 53 bytes of ASCII,
// whose '&' and '>' pass the checks of a text (checkStreamText() below and CheckTextInput() of wasm/text_input.hpp),
// which refuse only control characters, text that isn't well-formed and more than 1024 bytes; neither escapes anything.
const PC_POWER_DELAY_S = 90;
const PC_POWER_COMMANDS = {
  shutdown: 'cmd /c timeout /t ' + PC_POWER_DELAY_S + ' /nobreak >nul & shutdown /s /t 0',
  restart: 'cmd /c timeout /t ' + PC_POWER_DELAY_S + ' /nobreak >nul & shutdown /r /t 0',
};
const PC_POWER_RUN_KEYS = [0x5B, 0x52]; // Left Windows + R: the Run dialog of Windows
const PC_POWER_ENTER_KEYS = [0x0D]; // Enter runs the command
const PC_POWER_ESC_KEYS = [0x1B]; // Esc closes Run when the command stops before Enter
// The waits of the power sequence in ms (variables, so that the browser tests can shorten them):
// - from the Stream Menu, the picture shows again before Windows key + R;
var PC_POWER_MENU_DELAY_MS = 300;
// - from the PC list, the countdown after the picture of the PC showed, to see its screen (the lock screen, say) and to
//   cancel with RETURN or RED;
var PC_POWER_LIST_DELAY_MS = 5000;
// - from the PC list, the longest wait for the video to play after 'Connection Established', which comes before the
//   first frame: a stream that gets no video ends within this time (ML_ERROR_NO_VIDEO_TRAFFIC after 10 s without a
//   packet), so the countdown starts then at the latest, also on a TV whose video element tells nothing;
var PC_POWER_PICTURE_WAIT_MS = 10000;
// - for Run to open and take the focus (longer when a game leaves exclusive fullscreen), and to keep the text behind the
//   keys on hosts that type text and keys on different paths (the virtual keyboard of Sunshine and SendInput);
var PC_POWER_TYPE_DELAY_MS = 2000;
// - after the text, before Enter, for the same reasons; neither wait may be shortened;
var PC_POWER_ENTER_DELAY_MS = 500;
// - after a text the module couldn't queue, before the Esc that closes Run;
var PC_POWER_ESC_DELAY_MS = 500;
// - after Enter, before the TV ends the stream as RED does (endPcPowerStreamAfterEnter()), so that Enter reaches the PC
//   and Run starts the command first; the keys, the controllers and the mouse stay away from the PC until the end;
var PC_POWER_QUIT_DELAY_MS = 1000;
// - after the PC should have gone off (PC_POWER_DELAY_S after Enter), how much longer the quit of the app may wait for
//   its answer and no stream starts to the PC (a PC takes a moment to go off), and when a PC that should have shut down
//   is asked once whether it is still on (checkPcStillOn()).
var PC_POWER_OFF_GRACE_MS = 30000;
var PC_POWER_STILL_ON_CHECK_MS = 60000;
// The power command that is being typed or was sent to the PC, or null: { kind ('shutdown' or 'restart'), origin
// ('menu', the Stream Menu, or 'list', the menu of a PC), launchedApp (a PC-list session that launched its app), launchId
// and host (of the stream), timer, runSentAt and sentAt (performance.now() of Windows key + R and of Enter, or 0),
// stoppedByTv (the TV ended the stream), stopped (no step follows), escPending (the Esc after a refused text waits),
// countdownShown (its countdown message shows), inputPaused and pointerWasLocked }. A command that was sent stays until
// the end of its stream, which comes PC_POWER_QUIT_DELAY_MS after Enter at the latest.
var pcPowerCommand = null;
// The power request of the stream of a session that the menu of a PC started ({ kind, launchedApp }), which the stream
// carries until Enter, also into a start once more (retryStreamStart() in index.js), or null
var streamPcPower = null;
// The power request for the start that is about to begin (startPcPowerSession() in index.js), which startGame() takes
var pcPowerOfNextStart = null;
// The PCs that a power command turns off in a moment, by pcPowerOffKey(): { kind, serverUid, until, checkTimer }, from
// the end of the stream after Enter (notePcPowerOff()) until `until`, PC_POWER_OFF_GRACE_MS after the PC should have
// gone off, and after a shutdown until the check whether it is still on. Only in memory, like the polling of the PCs.
var pcPowerOffHosts = Object.create(null);
// The modifier flag of each modifier key (MODIFIER_SHIFT, MODIFIER_CTRL, MODIFIER_ALT and MODIFIER_META of
// moonlight-common-c), for the keys that are held while the next ones go down
const KEYBOARD_MODIFIER_FLAGS = { 0xA0: 0x01, 0xA1: 0x01, 0xA2: 0x02, 0xA3: 0x02, 0xA4: 0x04, 0xA5: 0x04, 0x5B: 0x08, 0x5C: 0x08 };
// KEY_ACTION_DOWN and KEY_ACTION_UP of moonlight-common-c
const KEYBOARD_ACTION_DOWN = 0x03;
const KEYBOARD_ACTION_UP = 0x04;
// Keys of localStorage that hold the hidden apps, the favorites and the recently played apps of a host, followed by its
// server UID
const HIDDEN_APPS_KEY_PREFIX = 'hiddenApps_';
const FAVORITE_APPS_KEY_PREFIX = 'favoriteApps_';
const RECENT_APPS_KEY_PREFIX = 'recentApps_';
// How many recently played apps a host keeps, as in the library of the fork of samirmartins (moonlight-tizen, 97bfe5c)
const RECENT_APPS_MAX = 20;
// The orders of the setting 'Sort the list of apps' (index.js), the first one being the default: by title from A to Z
// or Z to A, the recently played apps first, or as the host lists them (e.g. the order that Apollo can set)
const APP_SORT_ORDERS = ['az', 'za', 'recent', 'host'];
// The step of the bitrate entry of the Stream Menu in Mbps, which is also its lowest bitrate
const STREAM_MENU_BITRATE_STEP = 5;
// The answers of sendText() of the WebAssembly module (kTextInput* of wasm/text_input.hpp), which checkStreamText()
// gives as well
const TEXT_INPUT_OK = 0;
const TEXT_INPUT_NO_STREAM = -1;
const TEXT_INPUT_EMPTY = -2;
const TEXT_INPUT_TOO_LONG = -3;
const TEXT_INPUT_INVALID = -4;
const TEXT_INPUT_NOT_SENT = -5;
// The longest text in UTF-8 bytes that goes to the PC at once (kTextInputMaxBytes of wasm/text_input.hpp)
const TEXT_INPUT_MAX_BYTES = 1024;
// The keys that the text panel handles itself while its field takes the text: Enter (of a keyboard) and the Done key of
// the keyboard of the TV send the text, RETURN, its Cancel key and Esc go back to the Stream Menu, DOWN and Tab move to
// the buttons. The keyboard of the TV sends 65376 for Done and 65385 for Cancel (Samsung's guide to the IME).
const STREAM_TEXT_SEND_KEYS = [13, 65376];
const STREAM_TEXT_CANCEL_KEYS = [10009, 65385, 27];
const STREAM_TEXT_LEAVE_KEYS = [40, 9];
// The keys of the remote that keep their action in the Stream Menu while the field takes the text: the coloured keys,
// Play/Pause, Play, Pause and CH+/CH-. Every other key goes to the field (the keys of the keyboard of the TV, a USB
// keyboard and the number keys of the remote).
const STREAM_TEXT_REMOTE_KEYS = [403, 404, 405, 406, 10252, 415, 19, 427, 428];

// List the keyboard events that press a key combination on the PC: the keys go down in order, each with the modifiers
// held at that point, and come up in reverse order with the modifiers that are still held, so that no key and no
// modifier stays held on the PC. Ported from sendKeyCombinationToHost() of the fork of fidoboy (moonlight-tizen-ac3,
// GPL-3.0).
function buildKeyComboEvents(keyCodes) {
  const events = [];
  let modifiers = 0;
  keyCodes.forEach((keyCode) => {
    modifiers |= KEYBOARD_MODIFIER_FLAGS[keyCode] || 0;
    events.push({ keyCode: keyCode, action: KEYBOARD_ACTION_DOWN, modifiers: modifiers });
  });
  keyCodes.slice().reverse().forEach((keyCode) => {
    modifiers &= ~(KEYBOARD_MODIFIER_FLAGS[keyCode] || 0);
    events.push({ keyCode: keyCode, action: KEYBOARD_ACTION_UP, modifiers: modifiers });
  });
  return events;
}

// Press a key combination on the PC, like sendEscapeKeyToHost() in index.js
function sendKeyComboToHost(keyCodes) {
  buildKeyComboEvents(keyCodes).forEach((event) => {
    Module.sendKeyboardEvent(0x80 << 8 | event.keyCode, event.action, event.modifiers);
  });
}

// Check if one of the dialogs of the page shows, which the menus don't open over
function isDialogShown() {
  return $('.dialog-overlay:visible, .overlay-menu-backdrop:visible').length > 0;
}

// The entries of an overlay menu that show, in their order on the screen
function getOverlayMenuItems(menuId) {
  const menu = document.getElementById(menuId);
  if (!menu) {
    return [];
  }
  return Array.prototype.filter.call(menu.querySelectorAll('.overlay-menu-item'), (item) => !item.hidden);
}

// Tell the WebAssembly module that the Stream Menu opened or closed, so that it stops or resumes the controller input
// of the PC (setStreamMenuOpen() in wasm/gamepad.cpp)
function setStreamMenuInputPaused(paused) {
  if (typeof Module !== 'undefined' && typeof Module.setStreamMenuOpen === 'function') {
    Module.setStreamMenuOpen(paused);
  }
}

// Show the state of an entry of a menu: a text, marked as on or not
function setOverlayMenuText(valueId, text, isOn) {
  const value = document.getElementById(valueId);
  if (value) {
    value.textContent = text;
    value.classList.toggle('is-on', isOn);
  }
}

// Show the state of a switch entry of a menu
function setOverlayMenuValue(valueId, isOn) {
  setOverlayMenuText(valueId, isOn ? t('On') : t('Off'), isOn);
}

// The name of a level of the performance statistics (PERFORMANCE_STATS_* in index.js)
function getPerformanceStatsLevelName(level) {
  return level === 2 ? t('Full') : level === 1 ? t('Compact') : t('Off');
}

// Select an entry of an overlay menu (its id and the ListView of its view) again after the entries that show changed
// while it is open, or the last entry before it that shows when it doesn't show any more. Otherwise the index of the
// selection would point at another entry, which OK presses without it being marked.
function reselectOverlayMenuItem(menuId, view, entry) {
  const entries = getOverlayMenuItems(menuId);
  let index = entries.indexOf(entry);
  if (index < 0) {
    const before = entries.filter((item) => entry.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_PRECEDING);
    index = Math.max(0, before.length - 1);
  }
  if (view.index === index && entries[index] === entry) {
    return;
  }
  unmark(entry);
  view.index = index;
  mark(entries[index]);
  focusElement(entries[index]);
}

// Select an entry of the Stream Menu again after the entries that show changed while it is open
function reselectStreamMenuEntry(entry) {
  reselectOverlayMenuItem('streamMenu', Views.StreamMenu.view, entry);
}

// The lowest and the highest bitrate of the bitrate entry of the Stream Menu in Mbps: 5 Mbps up to the end of the bitrate
// slider (MAX_BITRATE_MBPS in tv_profile.js), so that the limit is the same in the settings and in a game. Above the
// warning threshold of the TV (getBitrateWarningMbps() in tv_profile.js), OK gives the same warning as the slider
// (warnBitrate() in index.js, through saveBitrate()).
function getStreamMenuBitrateRange() {
  return { min: STREAM_MENU_BITRATE_STEP, max: MAX_BITRATE_MBPS };
}

// The bitrate after a press of LEFT (direction -1) or RIGHT (1) on the bitrate entry: the next multiple of 5 Mbps within
// the range. A bitrate below the range (chosen with the slider of the settings, which starts at 0.5 Mbps) only goes up,
// and one above it only goes down, to the highest bitrate of the range.
function stepStreamBitrate(mbps, direction, range) {
  const current = Number(mbps);
  if (direction > 0 ? current >= range.max : current <= range.min) {
    return current;
  }
  const next = direction > 0 ? Math.floor(current / STREAM_MENU_BITRATE_STEP) * STREAM_MENU_BITRATE_STEP + STREAM_MENU_BITRATE_STEP :
    Math.ceil(current / STREAM_MENU_BITRATE_STEP) * STREAM_MENU_BITRATE_STEP - STREAM_MENU_BITRATE_STEP;
  return Math.min(range.max, Math.max(range.min, next));
}

// Show the bitrate of the bitrate entry: the arrows of LEFT and RIGHT, dimmed at a limit, and, while it differs from the
// bitrate of the stream, the note that OK reconnects. A note given replaces it, e.g. the hint after OK on an unchanged
// bitrate.
function showStreamMenuBitrate(note) {
  const range = getStreamMenuBitrateRange();
  const changed = streamMenuBitrateMbps !== streamBitrateMbps;
  $('#streamMenuBitrateValue').text(streamMenuBitrateMbps + ' Mbps').toggleClass('is-pending', changed);
  $('#streamMenuBitrateLower').toggleClass('is-limit', stepStreamBitrate(streamMenuBitrateMbps, -1, range) === streamMenuBitrateMbps);
  $('#streamMenuBitrateHigher').toggleClass('is-limit', stepStreamBitrate(streamMenuBitrateMbps, 1, range) === streamMenuBitrateMbps);
  $('#streamMenuBitrateNote').text(note || (changed ? t('OK: reconnect (now %1$s Mbps)', streamBitrateMbps) : ''));
}

// Change the bitrate of the bitrate entry with LEFT (-1) or RIGHT (1); OK applies it (applyStreamMenuBitrate())
function changeStreamMenuBitrate(direction) {
  streamMenuBitrateMbps = stepStreamBitrate(streamMenuBitrateMbps, direction, getStreamMenuBitrateRange());
  showStreamMenuBitrate();
}

// The channels of the audio stream that the module decodes (getAudioChannelCount() of wasm/main.cpp): 0 before its setup
// and while the audio output is disabled, and also for a module without the call
function getStreamAudioChannels() {
  return typeof Module !== 'undefined' && typeof Module.getAudioChannelCount === 'function' ? Number(Module.getAudioChannelCount()) || 0 : 0;
}

// Show the quality of the surround quality entry, like the bitrate of the bitrate entry: the arrows of LEFT and RIGHT,
// dimmed at a limit (Efficient is the lower end and High the higher one), and, while it differs from the quality of the
// stream, the note that OK reconnects. A note given replaces it, e.g. the hint after OK on an unchanged quality.
function showStreamMenuSurround(note) {
  const changed = streamMenuSurroundQuality !== streamSurroundQuality;
  const efficient = streamMenuSurroundQuality === 'Efficient';
  $('#streamMenuSurroundValue').text(efficient ? t('Efficient') : t('High')).toggleClass('is-pending', changed);
  $('#streamMenuSurroundLower').toggleClass('is-limit', efficient);
  $('#streamMenuSurroundHigher').toggleClass('is-limit', !efficient);
  $('#streamMenuSurroundNote').text(note || (changed ? t('OK: reconnect') : ''));
}

// Change the quality of the surround quality entry with LEFT (-1) to Efficient or RIGHT (1) to High, as RIGHT raises
// the bitrate of the bitrate entry; OK applies it (applyStreamMenuSurround()). Each key sets its end instead of
// switching the value, since a held key repeats (the auto-repeat of the remote, and startRepeatAction() in index.js for
// the D-pad and the sticks), and a switch would leave whichever value the release happened to come on.
function changeStreamMenuSurround(direction) {
  streamMenuSurroundQuality = direction > 0 ? 'High' : 'Efficient';
  showStreamMenuSurround();
}

// The changes of the bitrate and surround quality entries that wait for OK, for restartStreamWithSettings() in index.js:
// the new bitrate in Mbps (bitrateMbps) and the new quality (surroundQuality), each only when it differs from the
// stream, and the quality only while its entry shows
function getStreamMenuChanges() {
  const change = {};
  if (streamMenuBitrateMbps !== streamBitrateMbps) {
    change.bitrateMbps = streamMenuBitrateMbps;
  }
  const surroundEntry = document.getElementById('streamMenuSurround');
  if (surroundEntry && !surroundEntry.hidden && streamMenuSurroundQuality !== streamSurroundQuality) {
    change.surroundQuality = streamMenuSurroundQuality;
  }
  return change;
}

// Reconnect the stream once with the changes of both entries, which become the settings, as if they were chosen in the
// settings: OK on one entry also takes the change that waits on the other, which shows its note as well, since each
// reconnect interrupts the game for a few seconds. A new bitrate gets the warnings of the slider (warnBitrate() through
// saveBitrate()), once per crossing of the warning threshold of the TV or the limit of the Ethernet port, which show
// over the launch screen of the reconnect. Without a change, the entry that OK was pressed on (showHint) explains how to
// change it. Returns whether the stream reconnects.
function applyStreamMenuChanges(showHint) {
  const change = getStreamMenuChanges();
  if (change.bitrateMbps === undefined && change.surroundQuality === undefined) {
    showHint(t('Change it with LEFT and RIGHT'));
    return false;
  }
  if (change.bitrateMbps !== undefined) {
    $('#bitrateSlider')[0].MaterialSlider.change(String(change.bitrateMbps));
    setAutoAdjustBitrate(false);
    saveBitrate();
  }
  if (change.surroundQuality !== undefined) {
    setSurroundQuality(change.surroundQuality);
  }
  return restartStreamWithSettings(change);
}

// OK on the bitrate entry: reconnect with the changes that wait (applyStreamMenuChanges())
function applyStreamMenuBitrate() {
  return applyStreamMenuChanges(showStreamMenuBitrate);
}

// OK on the surround quality entry: reconnect with the changes that wait (applyStreamMenuChanges())
function applyStreamMenuSurround() {
  return applyStreamMenuChanges(showStreamMenuSurround);
}

// Fill the Stream Menu with the current state of the stream: the app and host, the level of the performance statistics
// (Off, Compact or Full), whether the mouse emulation is on, the mouse emulation entry only while a controller is
// connected or the mouse emulation is on, and the surround quality entry only while the stream has more than 2 audio
// channels, so that the menu doesn't grow for a stereo stream, which every stream of the Web Audio backend is
// (getStreamAudioConfig() in index.js). When an entry goes while the menu shows, e.g. after the
// mouse emulation was turned off on it and no controller is connected any more, the selection moves to the entry
// before it.
function updateStreamMenu() {
  const host = streamLaunchHost || api;
  const subtitle = [streamLaunchAppTitle, host && host.hostname ? host.hostname : ''].filter((text) => !!text).join(' · ');
  // The panels name the app and the PC as well, the question 'Shut down or restart the PC?' above all
  $('#streamMenuSubtitle, #streamShortcutsSubtitle, #streamFKeysSubtitle, #streamPowerSubtitle, #streamQuitSubtitle').text(subtitle);
  // The question of 'Quit app on the PC' in the words of the same question of the app list (quitAppDialog() in index.js)
  $('#streamQuitText').text(streamLaunchAppTitle ?
    t('Are you sure you want to quit %1$s? All unsaved data will be lost.', streamLaunchAppTitle) :
    t('Are you sure you want to quit the app that is running on %1$s? All unsaved data will be lost.', host && host.hostname ? host.hostname : ''));
  const statsLevel = getPerformanceStatsLevel();
  setOverlayMenuText('streamMenuStatsValue', getPerformanceStatsLevelName(statsLevel), statsLevel !== 0);
  setOverlayMenuValue('streamMenuMouseValue', streamMouseEmulationActive);
  const mouseEntry = document.getElementById('streamMenuMouse');
  if (mouseEntry) {
    // The selected entry while the menu shows; openStreamMenu() selects the first entry after this, and the text panel
    // of 'Type text…' and the other panels keep the focus (cancelStreamText() and closeStreamMenuPanel() select the
    // entry that opened them again)
    const selected = $('#streamMenuOverlay').is(':visible') && !isStreamTextOpen && streamMenuPanel === null ?
      Views.StreamMenu.view.current() : null;
    mouseEntry.hidden = !(streamMouseEmulationActive || Controller.getConnectedGamepads().length > 0);
    const surroundEntry = document.getElementById('streamMenuSurround');
    if (surroundEntry) {
      surroundEntry.hidden = getStreamAudioChannels() <= 2;
    }
    if (selected) {
      reselectStreamMenuEntry(selected);
    }
  }
}

// Keep the mouse from taking the focus off the Stream Menu (Navigation leaves the menus on a mouse move), as the fork
// of fidoboy does for its stream menu
function stopStreamMenuMouseMove(e) {
  e.stopPropagation();
}

// Keep the buttons and the wheel of a mouse away from the stream while the Stream Menu is open. The menu covers the
// video, but a locked pointer sends its events to the video until the lock ends, and a click on the video would lock
// the pointer for the stream again (HandleMouseDown() in wasm/input.cpp).
const STREAM_MENU_POINTER_EVENTS = ['mousedown', 'mouseup', 'wheel'];
function stopStreamMenuPointerInput(e) {
  if (e.target && e.target.id === 'wasm_module') {
    e.preventDefault();
    e.stopPropagation();
  }
}

// Open the Stream Menu over the running stream. It only opens once the video of the stream shows, and not over a
// dialog.
function openStreamMenu() {
  if (isStreamMenuOpen) {
    return;
  }
  if (isInGame !== true || !wasmSessionStarted || !isStreamConnected || isDialogShown()) {
    console.log('%c[menus.js, openStreamMenu]', 'color: teal;', 'Not opening the Stream Menu without a running stream.');
    return;
  }
  // The keys of the menu would go between the keys of the power command, which RETURN cancels, and after Enter the
  // stream ends in a moment
  if (isPcPowerSequenceRunning() || isPcPowerCommandSent()) {
    console.log('%c[menus.js, openStreamMenu]', 'color: teal;', 'Not opening the Stream Menu while the power command is sent.');
    return;
  }
  console.log('%c[menus.js, openStreamMenu]', 'color: teal;', 'Opening the Stream Menu.');
  isStreamMenuOpen = true;
  streamMenuBitrateMbps = streamBitrateMbps;
  showStreamMenuBitrate();
  streamMenuSurroundQuality = streamSurroundQuality;
  showStreamMenuSurround();
  // Stop the controller input of the PC first, and release the pointer, which would move the mouse of the PC. The end
  // of the pointer lock also releases the keys and mouse buttons that the PC still holds (MouseLockLost() in
  // wasm/input.cpp), since their releases stay in the UI from now on.
  setStreamMenuInputPaused(true);
  streamMenuPointerWasLocked = !!document.pointerLockElement;
  if (streamMenuPointerWasLocked && typeof document.exitPointerLock === 'function') {
    document.exitPointerLock();
  }
  window.addEventListener('mousemove', stopStreamMenuMouseMove, true);
  STREAM_MENU_POINTER_EVENTS.forEach((type) => window.addEventListener(type, stopStreamMenuPointerInput, true));

  updateStreamMenu();
  $('#streamMenuOverlay').css('display', 'flex');
  Views.StreamMenu.view.index = 0;
  Navigation.start();
  Navigation.push(Views.StreamMenu);
  // Give the menu the focus at once, so that the first key already moves in it
  Navigation.switch();
  // Read the gamepads in the menu. The polling takes a fresh snapshot, so the held Select + Start don't press anything.
  resetGamepadMenuInput();
  Controller.startWatching();
}

// Give the stream the focus again after the Stream Menu or the power command, and lock the pointer again if it was
// locked before
function resumeStreamFocus(pointerWasLocked) {
  if (isInGame !== true) {
    return;
  }
  const videoElement = document.getElementById('wasm_module');
  if (!videoElement) {
    return;
  }
  videoElement.focus();
  // Lock the pointer again like the Back key does (initSpecialKeys() in index.js): a mouse button press on an unlocked
  // pointer only locks it
  if (pointerWasLocked && !document.pointerLockElement) {
    videoElement.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true, cancelable: true, view: window, clientX: 0, clientY: 0
    }));
  }
}

// Close the Stream Menu. With resume, the stream gets the focus back (and the pointer, if it had it); without, the
// stream ends or ended anyway. keepInputPaused keeps the controllers and the mouse away from the PC, for the power
// command that follows (confirmStreamMenuPower()).
function closeStreamMenu(resume, keepInputPaused) {
  if (!isStreamMenuOpen) {
    return;
  }
  console.log('%c[menus.js, closeStreamMenu]', 'color: teal;', resume ? 'Closing the Stream Menu and resuming the stream.' : 'Closing the Stream Menu.');
  isStreamMenuOpen = false;
  streamMenuPanelKeyHeld = false;
  // The text panel of 'Type text…' belongs to the menu, and its text is dropped
  if (isStreamTextOpen) {
    hideStreamText();
    Navigation.pop();
  }
  // So do the other panels, whose views go first, before the one of the menu below
  if (streamMenuPanel !== null) {
    hideStreamMenuPanel();
    Navigation.pop();
  }
  // The WebAssembly module reads the gamepads again
  Controller.stopWatching();
  resetGamepadMenuInput();
  clearTimeout(navigationTimeout);
  Navigation.pop();
  Navigation.stop();
  window.removeEventListener('mousemove', stopStreamMenuMouseMove, true);
  STREAM_MENU_POINTER_EVENTS.forEach((type) => window.removeEventListener(type, stopStreamMenuPointerInput, true));
  $('#streamMenuOverlay').css('display', 'none');
  // The buttons that are still held reach the PC only once they were released (wasm/gamepad.cpp)
  if (!keepInputPaused) {
    setStreamMenuInputPaused(false);
  }

  if (resume) {
    resumeStreamFocus(streamMenuPointerWasLocked);
  }
  streamMenuPointerWasLocked = false;
}

// Open the Stream Menu, or close it and resume the stream: the Play/Pause key of the remote
function toggleStreamMenu() {
  if (isStreamMenuOpen) {
    closeStreamMenu(true);
  } else {
    openStreamMenu();
  }
}

// Ask the host for a keyframe ('Refresh picture'): Sunshine sends one only when frames were lost, so a corruption that
// no loss caused (e.g. of the encoder, or of the decoder after a recovery frame of the reference frame invalidation)
// stays on the picture until then. The keyframe replaces the whole picture without ending the stream. The module asks
// for it like the other keyframes that the app requests, so the performance statistics don't count it as a recovery
// (RefreshPicture() in wasm/wasmplayer.cpp), and it answers false when no stream runs.
function requestStreamKeyframe() {
  const requested = typeof Module.requestIdrFrame === 'function' && Module.requestIdrFrame() === true;
  console.log('%c[menus.js, requestStreamKeyframe]', 'color: teal;', requested ? 'Refresh picture: asked the host for a keyframe.' :
    'Refresh picture: no keyframe requested, because the module has no running stream.');
}

// Run the action of an entry of the Stream Menu
function runStreamMenuAction(id) {
  if (!isStreamMenuOpen) {
    return;
  }
  console.log('%c[menus.js, runStreamMenuAction]', 'color: teal;', 'Stream Menu entry: ' + id);
  if (id === 'streamMenuResume') {
    closeStreamMenu(true);
  } else if (id === 'streamMenuStats') {
    // The next level (Off, Compact, Full) shows behind the menu; the setting follows the module synchronously
    // ('StatLevelMsg: ' in messages.js)
    Module.toggleStats();
    updateStreamMenu();
  } else if (id === 'streamMenuMouse') {
    // The input thread of the module switches it on its next poll and reports it ('mouseEmulationOn' or 'Off')
    if (typeof Module.toggleMouseEmulation === 'function') {
      Module.toggleMouseEmulation();
    }
  } else if (id === 'streamMenuBitrate') {
    applyStreamMenuBitrate();
  } else if (id === 'streamMenuSurround') {
    applyStreamMenuSurround();
  } else if (id === 'streamMenuRefresh') {
    // Back to the stream, where the new keyframe shows
    closeStreamMenu(true);
    requestStreamKeyframe();
  } else if (id === 'streamMenuText') {
    openStreamText();
  } else if (STREAM_MENU_PANELS[id]) {
    openStreamMenuPanel(id);
  } else if (STREAM_MENU_KEYS[id] || STREAM_FUNCTION_KEYS[id]) {
    // Back to the stream, where the result of the keys shows (closeStreamMenu() closes the panel of the key first)
    closeStreamMenu(true);
    sendKeyComboToHost(STREAM_MENU_KEYS[id] || STREAM_FUNCTION_KEYS[id]);
  } else if (id === 'streamPowerCancel' || id === 'streamQuitCancel') {
    closeStreamMenuPanel();
  } else if (id === 'streamPowerRestart' || id === 'streamPowerShutdown') {
    confirmStreamMenuPower(id === 'streamPowerRestart' ? 'restart' : 'shutdown');
  } else if (id === 'streamMenuDisconnect' || id === 'streamQuitConfirm') {
    // 'Quit app on the PC' asks first (its panel, since 2.3.5), and its confirmation ends the stream and quits the app
    quitAppAfterStream = id === 'streamQuitConfirm';
    closeStreamMenu(false);
    // A power command whose Enter went out a moment ago belongs to this end (endPcPowerCommand())
    stopPcPowerCommandForTvStop();
    Module.stopStream();
  }
}

// The view of the panel that an entry of the Stream Menu opens (navigation.js)
function getStreamMenuPanelView(entryId) {
  if (entryId === 'streamMenuShortcuts') {
    return Views.StreamShortcuts;
  }
  if (entryId === 'streamMenuQuit') {
    return Views.StreamQuit;
  }
  return entryId === 'streamMenuFKeys' ? Views.StreamFKeys : Views.StreamPower;
}

// Open the panel of an entry of the Stream Menu in place of its entries, on its first item: Alt + Enter, F1 or Cancel.
// OK is ignored for a moment, so that the second press of a double OK doesn't press the key under the selection (or the
// power question, which opens on Cancel anyway); a key that moves the selection ends that at once
// (Navigation.guardAccept()).
function openStreamMenuPanel(entryId) {
  const panelId = STREAM_MENU_PANELS[entryId];
  if (!panelId || !isStreamMenuOpen || isStreamTextOpen || streamMenuPanel !== null) {
    return;
  }
  console.log('%c[menus.js, openStreamMenuPanel]', 'color: teal;', 'Stream Menu panel: ' + entryId);
  const view = getStreamMenuPanelView(entryId);
  streamMenuPanel = entryId;
  document.getElementById('streamMenu').hidden = true;
  document.getElementById(panelId).hidden = false;
  view.view.index = 0;
  Navigation.guardAccept(view);
  Navigation.push(view);
  // A held key doesn't move on in the panel: the auto-repeat of the remote (streamMenuPanelKeyHeld), and the repeat of a
  // held D-pad or stick, which starts after the step that opened the panel (startRepeatAction() in index.js)
  streamMenuPanelKeyHeld = true;
  setTimeout(() => {
    if (streamMenuPanel === entryId && typeof stopRepeatAction === 'function') {
      stopRepeatAction();
    }
  }, 0);
}

// Hide the panel that shows in place of the entries of the Stream Menu, and show its entries again
function hideStreamMenuPanel() {
  if (streamMenuPanel === null) {
    return;
  }
  document.getElementById(STREAM_MENU_PANELS[streamMenuPanel]).hidden = true;
  document.getElementById('streamMenu').hidden = false;
  streamMenuPanel = null;
}

// Leave a panel without sending anything (RETURN, B, Cancel of the power question): back to the entries of the Stream
// Menu, on the entry that opened it, also when the entries before it changed meanwhile, like cancelStreamText()
function closeStreamMenuPanel() {
  const entryId = streamMenuPanel;
  if (entryId === null) {
    return;
  }
  hideStreamMenuPanel();
  Views.StreamMenu.view.index = Math.max(0, getOverlayMenuItems('streamMenu').indexOf(document.getElementById(entryId)));
  Navigation.pop();
  Navigation.switch();
}

// 'Restart the PC' or 'Shut down the PC' of the power question of the Stream Menu: the menu closes, the controllers and
// the mouse stay away from the PC, and the power sequence starts (startPcPowerCommand())
function confirmStreamMenuPower(kind) {
  const pointerWasLocked = streamMenuPointerWasLocked;
  closeStreamMenu(false, true);
  const cmd = startPcPowerCommand(kind, 'menu', false, pointerWasLocked);
  if (!cmd) {
    // Not while a command is typed or was sent, which keeps the input away from the PC until its stream ends (the Stream
    // Menu doesn't open meanwhile, so this is a guard only)
    if (!isPcPowerSequenceRunning() && !isPcPowerCommandSent()) {
      setStreamMenuInputPaused(false);
      resumeStreamFocus(pointerWasLocked);
    }
    return;
  }
  announcePcPowerCountdown(cmd, PC_POWER_MENU_DELAY_MS + PC_POWER_TYPE_DELAY_MS + PC_POWER_ENTER_DELAY_MS);
  schedulePcPowerStep(cmd, 'run', PC_POWER_MENU_DELAY_MS);
}

// The power sequence: 'Shut down or restart the PC…' of the Stream Menu and of the menu of a PC (startPcPowerSession()
// in index.js) open the Run dialog of Windows with Windows key + R, type the command into it as text and run it with
// Enter, with the waits above in between. Each step first checks that its stream still runs
// (isPcPowerCommandCurrent()), so that no key of it goes into another stream. Until the end of the stream the keys of
// the remote stay in the UI (initSpecialKeys() in index.js), where RETURN cancels until Enter, and the controllers and
// the mouse stay away from the PC (setStreamMenuOpen() of the module), so that nothing takes the focus from Run. A
// sequence that stops after Windows key + R closes Run with Esc while the stream still runs, since Run preselects the
// last command it ran: the next OK of a stream would run it. PC_POWER_QUIT_DELAY_MS after Enter the TV ends the stream,
// and its end quits the app on the PC while the command waits (endPcPowerCommand(), quitAppForPcPower()). Only step
// names go to the log, never the text.

// Whether a power command is being typed: from its start until Enter or a stop
function isPcPowerSequenceRunning() {
  return pcPowerCommand !== null && pcPowerCommand.sentAt === 0 && !pcPowerCommand.stopped;
}

// Whether the power command was sent (Enter) in the stream that still runs, which ends in a moment: meanwhile the keys
// stay in the UI and the Stream Menu doesn't open
function isPcPowerCommandSent() {
  return pcPowerCommand !== null && pcPowerCommand.sentAt !== 0;
}

// Whether the power command that is being typed comes from the menu of a PC, whose RETURN ends its stream
function isPcPowerListSequenceRunning() {
  return isPcPowerSequenceRunning() && pcPowerCommand.origin === 'list';
}

// Whether the stream of a power command still runs
function isPcPowerStreamRunning(cmd) {
  return isInGame === true && !!wasmSessionStarted && !!isStreamConnected && streamLaunchId === cmd.launchId;
}

// Whether a step of a power command may send: it is the current command, its stream still runs, and Moonlight shows
function isPcPowerCommandCurrent(cmd) {
  return pcPowerCommand === cmd && !cmd.stopped && isPcPowerStreamRunning(cmd) && document.visibilityState !== 'hidden';
}

// Log a step of a power command: its kind and where it comes from, never the text
function logPcPower(cmd, text) {
  console.log('%c[menus.js, PC power]', 'color: teal;', 'PC power (' + cmd.kind + ', from the ' +
    (cmd.origin === 'list' ? 'PC list' : 'Stream Menu') + '): ' + text);
}

// Stop the timers of a power command, and its wait for the picture
function clearPcPowerTimers(cmd) {
  clearTimeout(cmd.timer);
  cmd.timer = null;
  stopWaitingForPcPowerPicture(cmd);
}

// Keep the controllers, the mouse emulation and the mouse away from the PC while a power command is typed
// (setStreamMenuOpen() of the module), so that none of them takes the focus from Run. A locked pointer is released, and
// locked again afterwards; the buttons of a mouse stay away from the video meanwhile, as in the Stream Menu.
function pausePcPowerInput(cmd, pointerWasLocked) {
  cmd.inputPaused = true;
  cmd.pointerWasLocked = !!pointerWasLocked;
  setStreamMenuInputPaused(true);
  if (document.pointerLockElement && typeof document.exitPointerLock === 'function') {
    cmd.pointerWasLocked = true;
    document.exitPointerLock();
  }
  STREAM_MENU_POINTER_EVENTS.forEach((type) => window.addEventListener(type, stopStreamMenuPointerInput, true));
}

// Give the controllers and the mouse back to the PC after a power command, and with focus the stream the focus
function releasePcPowerInput(cmd, focus) {
  if (!cmd.inputPaused) {
    return;
  }
  cmd.inputPaused = false;
  // The Stream Menu, which opens again once a command stopped before Enter, adds the listeners of its own
  if (!isStreamMenuOpen) {
    STREAM_MENU_POINTER_EVENTS.forEach((type) => window.removeEventListener(type, stopStreamMenuPointerInput, true));
  }
  setStreamMenuInputPaused(false);
  if (focus) {
    resumeStreamFocus(cmd.pointerWasLocked);
  }
}

// Start a power command in the running stream: kind 'shutdown' or 'restart', origin 'menu' (the Stream Menu, which
// closed with the input kept paused) or 'list' (the menu of a PC, armPcPowerCommand()). Returns the command, or null
// without a running stream, while another command is being typed, or after one was sent, whose end must quit the app.
// A command that stopped before Enter (e.g. its text was refused) is replaced.
function startPcPowerCommand(kind, origin, launchedApp, pointerWasLocked) {
  if (!PC_POWER_COMMANDS[kind] || isInGame !== true || !wasmSessionStarted || !isStreamConnected || isPcPowerSequenceRunning() ||
      isPcPowerCommandSent()) {
    console.log('%c[menus.js, startPcPowerCommand]', 'color: teal;', 'Not starting the ' + kind + ' command without a running stream or while one is sent.');
    return null;
  }
  if (pcPowerCommand) {
    clearPcPowerTimers(pcPowerCommand);
  }
  const cmd = {
    kind: kind, origin: origin, launchedApp: !!launchedApp, launchId: streamLaunchId, host: streamLaunchHost || api,
    timer: null, runSentAt: 0, sentAt: 0, stoppedByTv: false, stopped: false, escPending: false,
    countdownShown: false, inputPaused: false, pointerWasLocked: false, waitingForPicture: false, video: null, onPicture: null,
  };
  pcPowerCommand = cmd;
  pausePcPowerInput(cmd, pointerWasLocked);
  return cmd;
}

// Say that the PC quits the app and shuts down or restarts PC_POWER_DELAY_S seconds after Enter, and how to stop it,
// until Enter, which is untilEnterMs from now: at once, in place of the message that shows (dismissSnackbar() in
// index.js). The message ends early when the command stops or is sent (endPcPowerCountdownMessage()), so that it never
// says what is no longer true.
function announcePcPowerCountdown(cmd, untilEnterMs) {
  const name = cmd.host && cmd.host.hostname ? cmd.host.hostname : '';
  if (typeof dismissSnackbar === 'function') {
    dismissSnackbar();
  }
  cmd.countdownShown = true;
  if (cmd.kind === 'restart') {
    if (name) {
      snackbarLogFor(untilEnterMs, '%1$s quits the app and restarts in %2$s seconds. To cancel (e.g. on the lock screen): RETURN or RED', name,
        PC_POWER_DELAY_S);
    } else {
      snackbarLogFor(untilEnterMs, 'The PC quits the app and restarts in %1$s seconds. To cancel (e.g. on the lock screen): RETURN or RED',
        PC_POWER_DELAY_S);
    }
  } else if (name) {
    snackbarLogFor(untilEnterMs, '%1$s quits the app and shuts down in %2$s seconds. To cancel (e.g. on the lock screen): RETURN or RED', name,
      PC_POWER_DELAY_S);
  } else {
    snackbarLogFor(untilEnterMs, 'The PC quits the app and shuts down in %1$s seconds. To cancel (e.g. on the lock screen): RETURN or RED',
      PC_POWER_DELAY_S);
  }
}

// End the countdown message of a power command, and the messages that wait behind it, once it is no longer true: the
// command was sent, cancelled or stopped
function endPcPowerCountdownMessage(cmd) {
  if (!cmd.countdownShown) {
    return;
  }
  cmd.countdownShown = false;
  if (typeof dismissSnackbar === 'function') {
    dismissSnackbar();
  }
}

// Run a step of a power command after a wait
function schedulePcPowerStep(cmd, step, delayMs) {
  clearTimeout(cmd.timer);
  cmd.timer = setTimeout(() => {
    cmd.timer = null;
    runPcPowerStep(cmd, step);
  }, delayMs);
}

// A step of a power command: 'run' (Windows key + R), 'type' (the command as text) and 'enter'
function runPcPowerStep(cmd, step) {
  if (!isPcPowerCommandCurrent(cmd)) {
    failPcPowerStep(cmd, step);
    return;
  }
  if (step === 'run') {
    // Windows key and R go down and up in one call, so that no stop of the stream can split them
    sendKeyComboToHost(PC_POWER_RUN_KEYS);
    cmd.runSentAt = performance.now();
    logPcPower(cmd, 'Windows key + R sent');
    schedulePcPowerStep(cmd, 'type', PC_POWER_TYPE_DELAY_MS);
  } else if (step === 'type') {
    const result = typeof Module.sendText === 'function' ? Module.sendText(PC_POWER_COMMANDS[cmd.kind]) : TEXT_INPUT_NOT_SENT;
    logPcPower(cmd, 'answer to the command: ' + result);
    if (result !== TEXT_INPUT_OK) {
      // No Enter: Run would run the command it holds. It is closed a moment later (the queue of the module was full).
      // The command stays until the end of its stream, like a stopped one (failPcPowerStep()).
      clearPcPowerTimers(cmd);
      cmd.stopped = true;
      streamPcPower = null;
      // The timer of the command, which an end of the stream or a new command clears; a stop by the TV sends the Esc at
      // once (stopPcPowerCommandForTvStop())
      cmd.escPending = true;
      cmd.timer = setTimeout(() => {
        cmd.timer = null;
        cmd.escPending = false;
        if (isPcPowerStreamRunning(cmd)) {
          sendKeyComboToHost(PC_POWER_ESC_KEYS);
          logPcPower(cmd, 'Run closed with Esc');
        }
        releasePcPowerInput(cmd, true);
      }, PC_POWER_ESC_DELAY_MS);
      endPcPowerCountdownMessage(cmd);
      if (result !== TEXT_INPUT_NO_STREAM) {
        snackbarLogLong('The command couldn\'t be sent to the PC. Try again.');
      }
      return;
    }
    schedulePcPowerStep(cmd, 'enter', PC_POWER_ENTER_DELAY_MS);
  } else if (step === 'enter') {
    sendKeyComboToHost(PC_POWER_ENTER_KEYS);
    cmd.sentAt = performance.now();
    streamPcPower = null;
    logPcPower(cmd, 'Enter sent');
    // The PC waits PC_POWER_DELAY_S seconds before it goes off, and the stream ends in a moment, which quits the app on
    // the PC: until then the keys, the controllers and the mouse stay away from the PC, and the Stream Menu stays
    // closed
    endPcPowerCountdownMessage(cmd);
    if (cmd.kind === 'restart') {
      snackbarLog('Restart command sent to the PC');
    } else {
      snackbarLog('Shutdown command sent to the PC');
    }
    cmd.timer = setTimeout(() => endPcPowerStreamAfterEnter(cmd), PC_POWER_QUIT_DELAY_MS);
  }
}

// PC_POWER_QUIT_DELAY_MS after Enter: the TV ends the stream as RED does, whatever app it shows (one that the session
// launched or resumed, or the game of the Stream Menu), so that its end quits that app on the PC while the command
// waits (endPcPowerCommand(), quitAppForPcPower()). Not once the TV ends it already (RED, the background), or it ended.
function endPcPowerStreamAfterEnter(cmd) {
  cmd.timer = null;
  if (pcPowerCommand !== cmd || cmd.stoppedByTv || !isPcPowerStreamRunning(cmd)) {
    return;
  }
  logPcPower(cmd, 'ending the stream, so that the app on the PC is quit before the PC goes off');
  stopPcPowerCommandForTvStop();
  Module.stopStream();
}

// A step of a power command found its stream gone, another stream running or Moonlight in the background: nothing more is
// sent, and Run is closed if the stream still runs. The command stays until the end of its stream, which it may still
// explain (endPcPowerCommand()).
function failPcPowerStep(cmd, step) {
  if (pcPowerCommand !== cmd || cmd.stopped) {
    return;
  }
  clearPcPowerTimers(cmd);
  cmd.stopped = true;
  endPcPowerCountdownMessage(cmd);
  const running = isPcPowerStreamRunning(cmd);
  logPcPower(cmd, 'stopped before ' + step + (running ? ', since Moonlight is in the background' : ', since the stream ended'));
  if (running && cmd.runSentAt) {
    sendKeyComboToHost(PC_POWER_ESC_KEYS);
    logPcPower(cmd, 'Run closed with Esc');
  }
  // A stream that goes on (Moonlight came back from the background within BACKGROUND_STREAM_STOP_DELAY_MS) gets the focus
  // back, which the Stream Menu took when it closed for the command: the remote would reach neither the PC nor RETURN
  releasePcPowerInput(cmd, running);
}

// The TV ends the stream (RED, RETURN of a PC-list session, Disconnect, Quit, the background, and the end after Enter),
// right before Module.stopStream(): a command that is still being typed stops, and Run is closed with Esc, which the
// module still sends before the connection closes (LiStopConnection() drains the queue of the input). A command that
// was sent stays as it is, and its end quits the app all the same; the log of the end says that the TV ended the stream
// (endPcPowerCommand()).
function stopPcPowerCommandForTvStop() {
  streamPcPower = null;
  const cmd = pcPowerCommand;
  if (!cmd) {
    return;
  }
  cmd.stoppedByTv = true;
  if (cmd.sentAt !== 0) {
    return;
  }
  if (cmd.stopped) {
    // A text that the module refused, whose Esc still waits (runPcPowerStep()): Run is closed now
    if (cmd.escPending) {
      clearPcPowerTimers(cmd);
      cmd.escPending = false;
      if (isPcPowerStreamRunning(cmd)) {
        sendKeyComboToHost(PC_POWER_ESC_KEYS);
        logPcPower(cmd, 'stopped, since the TV ends the stream: Run closed with Esc');
      }
      releasePcPowerInput(cmd, false);
    }
    return;
  }
  clearPcPowerTimers(cmd);
  cmd.stopped = true;
  endPcPowerCountdownMessage(cmd);
  if (cmd.runSentAt && isPcPowerStreamRunning(cmd)) {
    sendKeyComboToHost(PC_POWER_ESC_KEYS);
    logPcPower(cmd, 'stopped, since the TV ends the stream: Run closed with Esc');
  } else {
    logPcPower(cmd, 'stopped, since the TV ends the stream');
  }
  releasePcPowerInput(cmd, false);
}

// Drop the power command without ending the stream: RETURN while it is typed from the Stream Menu (Run is closed with
// Esc), or a reconnect for new settings (restartStreamWithSettings() in index.js) after a command that stopped before
// Enter, e.g. whose text the module refused. A command that was sent stays, so that the end of its stream still quits
// the app and goes to the PC list instead of reconnecting: the PC goes off all the same (the Stream Menu doesn't open
// after Enter, so this is a guard only). Returns whether there was one that is dropped.
function cancelPcPowerCommand(reason) {
  const cmd = pcPowerCommand;
  streamPcPower = null;
  if (!cmd) {
    return false;
  }
  if (cmd.sentAt !== 0) {
    logPcPower(cmd, 'kept, since it was sent (' + reason + ')');
    return false;
  }
  clearPcPowerTimers(cmd);
  pcPowerCommand = null;
  endPcPowerCountdownMessage(cmd);
  // Also for a refused text whose Esc still waits
  if (cmd.sentAt === 0 && (!cmd.stopped || cmd.escPending) && cmd.runSentAt && isPcPowerStreamRunning(cmd)) {
    sendKeyComboToHost(PC_POWER_ESC_KEYS);
    logPcPower(cmd, reason + ': Run closed with Esc');
  } else {
    logPcPower(cmd, reason);
  }
  cmd.stopped = true;
  cmd.escPending = false;
  releasePcPowerInput(cmd, true);
  return true;
}

// RETURN while a power command is typed (remoteControllerHandler() in remote_controller.js): from the menu of a PC it ends
// the stream of the session as on its launch screen, from the Stream Menu it cancels the command and the stream goes on
function cancelPcPowerSequenceWithReturn() {
  if (!isPcPowerSequenceRunning()) {
    return;
  }
  if (pcPowerCommand.origin === 'list') {
    endStartingOrRunningStream();
  } else if (cancelPcPowerCommand('cancelled with RETURN')) {
    snackbarLog('Cancelled');
  }
}

// From the menu of a PC: the stream of the session connected ('Connection Established' in messages.js), which comes
// before its first frame. The countdown starts once the video plays (its first 'playing' or 'timeupdate'), so that the
// screen of the PC shows for the whole countdown, or after PC_POWER_PICTURE_WAIT_MS at the latest. The controllers and
// the keys stay away from the PC from now on.
function armPcPowerCommand(request) {
  const cmd = startPcPowerCommand(request.kind, 'list', request.launchedApp, false);
  if (!cmd) {
    return;
  }
  logPcPower(cmd, 'waiting for the picture of the PC');
  cmd.waitingForPicture = true;
  cmd.onPicture = function(e) {
    onPcPowerPicture(cmd, e && e.type ? 'the video plays (' + e.type + ')' : 'no answer of the video within ' + PC_POWER_PICTURE_WAIT_MS + ' ms');
  };
  const video = document.getElementById('wasm_module');
  if (video && typeof video.addEventListener === 'function') {
    cmd.video = video;
    video.addEventListener('playing', cmd.onPicture);
    video.addEventListener('timeupdate', cmd.onPicture);
  }
  cmd.timer = setTimeout(() => cmd.onPicture(null), PC_POWER_PICTURE_WAIT_MS);
}

// Stop waiting for the picture of a PC-list session
function stopWaitingForPcPowerPicture(cmd) {
  if (!cmd.waitingForPicture) {
    return;
  }
  cmd.waitingForPicture = false;
  if (cmd.video) {
    cmd.video.removeEventListener('playing', cmd.onPicture);
    cmd.video.removeEventListener('timeupdate', cmd.onPicture);
    cmd.video = null;
  }
}

// The picture of the PC of a PC-list session shows: the countdown starts
function onPcPowerPicture(cmd, why) {
  if (!cmd.waitingForPicture) {
    return;
  }
  stopWaitingForPcPowerPicture(cmd);
  clearTimeout(cmd.timer);
  cmd.timer = null;
  if (!isPcPowerCommandCurrent(cmd)) {
    failPcPowerStep(cmd, 'the countdown');
    return;
  }
  logPcPower(cmd, 'the picture shows (' + why + '), ' + PC_POWER_LIST_DELAY_MS + ' ms until Windows key + R');
  announcePcPowerCountdown(cmd, PC_POWER_LIST_DELAY_MS + PC_POWER_TYPE_DELAY_MS + PC_POWER_ENTER_DELAY_MS);
  schedulePcPowerStep(cmd, 'run', PC_POWER_LIST_DELAY_MS);
}

// The stream ended (handleMessage() in messages.js, before the reconnect and the retry): what its power command makes of
// the end, and the command is over. Returns null for an ordinary end, or { ending, kind, host, mayRetry or sentAt }:
// - 'off': any end after Enter, whoever ended it and with whatever code (the TV ends it PC_POWER_QUIT_DELAY_MS after
//   Enter, RED or the background may come first, the PC may end it itself): the PC goes off PC_POWER_DELAY_S seconds
//   after Enter, at sentAt + PC_POWER_DELAY_S * 1000 (performance.now()). The app goes to the PC list without an error,
//   a retry or a reconnect, quits the app on the PC once (quitAppForPcPower()), also after 'Quit app on the PC', and
//   starts no stream to the PC meanwhile (notePcPowerOff()).
// - 'quit': a PC-list session that launched its app (the Desktop app) ended before Enter: the app is quit again, so that
//   the PC is as before. Not for an end without video at the start (-100) or with a held start (-300), whose start once
//   more keeps the request (retry), and which quits it only if it doesn't start again.
function endPcPowerCommand(errorCode) {
  const cmd = pcPowerCommand;
  pcPowerCommand = null;
  const mayRetry = errorCode === -100 || errorCode === -300;
  if (!mayRetry) {
    streamPcPower = null;
  }
  if (!cmd) {
    return null;
  }
  clearPcPowerTimers(cmd);
  cmd.stopped = true;
  endPcPowerCountdownMessage(cmd);
  releasePcPowerInput(cmd, false);
  if (cmd.sentAt === 0) {
    if (cmd.origin === 'list' && cmd.launchedApp) {
      logPcPower(cmd, 'the stream ended (code ' + errorCode + ') before Enter: quitting the app that the session launched' +
        (mayRetry ? ', unless the stream starts once more' : ''));
      return { ending: 'quit', mayRetry: mayRetry, kind: cmd.kind, host: cmd.host };
    }
    return null;
  }
  const since = performance.now() - cmd.sentAt;
  logPcPower(cmd, 'the stream ended ' + Math.round(since / 1000) + ' s after the command (code ' + errorCode + ', ended by the ' +
    (cmd.stoppedByTv ? 'TV' : 'PC') + '): back to the PC list, the app on the PC is quit');
  notePcPowerOff(cmd);
  return { ending: 'off', kind: cmd.kind, host: cmd.host, sentAt: cmd.sentAt };
}

// The key of a PC in pcPowerOffHosts: its unique ID, which stays when the PC gets another address or name, or else its
// address or its name; '' for none
function pcPowerOffKey(host) {
  if (!host) {
    return '';
  }
  if (host.serverUid) {
    return 'uid:' + host.serverUid;
  }
  if (host.address) {
    return 'address:' + host.address;
  }
  return host.hostname ? 'name:' + host.hostname : '';
}

// The PC of a command that was sent goes off PC_POWER_DELAY_S seconds after Enter (endPcPowerCommand()): no stream
// starts to it until PC_POWER_OFF_GRACE_MS after that (refuseStreamBeforePcPowerOff()), since the stream would end when
// the PC goes off, and the app that it started would stay as the PC left it. After a shutdown the PC is asked once,
// PC_POWER_STILL_ON_CHECK_MS after it should have gone off, whether it is still on (checkPcStillOn()). A newer command
// for the same PC replaces the earlier one.
function notePcPowerOff(cmd) {
  const key = pcPowerOffKey(cmd.host);
  if (!key) {
    return;
  }
  const earlier = pcPowerOffHosts[key];
  if (earlier) {
    clearTimeout(earlier.checkTimer);
  }
  const offAt = cmd.sentAt + PC_POWER_DELAY_S * 1000;
  const entry = { kind: cmd.kind, serverUid: cmd.host.serverUid, until: offAt + PC_POWER_OFF_GRACE_MS, checkTimer: null };
  pcPowerOffHosts[key] = entry;
  if (cmd.kind === 'shutdown') {
    entry.checkTimer = setTimeout(() => checkPcStillOn(key, entry),
      Math.max(0, offAt + PC_POWER_STILL_ON_CHECK_MS - performance.now()));
  }
}

// Whether a stream to the PC starts or runs, which a check whether the PC is still on leaves alone
function isStreamToPcPowerOffHost(key) {
  return isInGame === true && pcPowerOffKey(streamLaunchHost) === key;
}

// A stream to a PC that a power command turns off in a moment doesn't start (startGame() and startPcPowerSession() in
// index.js, from every entry point, e.g. a tile of the Smart Hub): it says so instead and returns true, until
// PC_POWER_OFF_GRACE_MS after the PC should have gone off. The app list of the PC, Wake PC, its details, 'Quit app on
// the PC' and the other PCs stay as they are.
function refuseStreamBeforePcPowerOff(host) {
  const key = pcPowerOffKey(host);
  const entry = key ? pcPowerOffHosts[key] : undefined;
  if (!entry || performance.now() >= entry.until) {
    return false;
  }
  console.log('%c[menus.js, refuseStreamBeforePcPowerOff]', 'color: teal;', 'Not starting a stream to ' + host.hostname + ', which ' +
    (entry.kind === 'restart' ? 'restarts' : 'shuts down') + ' in a moment.');
  if (entry.kind === 'restart') {
    snackbarLogLong('%1$s is about to restart. Start a stream once it is back on.', host.hostname);
  } else {
    snackbarLogLong('%1$s is about to shut down. Start a stream once it is back on.', host.hostname);
  }
  return true;
}

// PC_POWER_STILL_ON_CHECK_MS after a PC should have shut down (notePcPowerOff()): the PC is asked once for its server
// info, and only if it answers the message says that it hasn't shut down, e.g. since Windows waits on the PC for an
// answer about an app with unsaved work. Not after a restart, after which the PC answers again, not after Wake PC for
// the PC (forgetPcStillOnCheck()), not while a stream to the PC starts or runs, and not for a PC that was deleted
// meanwhile. A PC that doesn't answer is off, as it should be: that changes nothing.
function checkPcStillOn(key, entry) {
  entry.checkTimer = null;
  if (pcPowerOffHosts[key] === entry) {
    delete pcPowerOffHosts[key];
  }
  const host = typeof getHostByUid === 'function' ? getHostByUid(entry.serverUid) : undefined;
  if (!host) {
    console.log('%c[menus.js, checkPcStillOn]', 'color: teal;', 'Not asking whether the PC is still on, since it was deleted.');
    return;
  }
  if (isStreamToPcPowerOffHost(key)) {
    console.log('%c[menus.js, checkPcStillOn]', 'color: teal;', 'Not asking whether ' + host.hostname + ' is still on, since a stream to it runs.');
    return;
  }
  host.refreshServerInfo().then(function() {
    if (isStreamToPcPowerOffHost(key)) {
      return;
    }
    console.log('%c[menus.js, checkPcStillOn]', 'color: teal;', host.hostname + ' is still on after its shutdown command.');
    snackbarLogLong('%1$s hasn\'t shut down. If Windows asks about open apps, answer on the PC.', host.hostname);
  }, function(error) {
    console.log('%c[menus.js, checkPcStillOn]', 'color: teal;', host.hostname + ' no longer answers after its shutdown command (' + error + ').');
  });
}

// Wake PC for a PC (sendWakeRequest() of the Wake PC dialog in index.js, before its request): a PC that should have
// shut down isn't asked whether it is still on (checkPcStillOn()), since it answers once it woke, which the check would
// take for a PC that hasn't shut down. The start guard stays as it is (refuseStreamBeforePcPowerOff()). Nothing for a
// PC whose check doesn't wait: without a command, after a restart, or once the check ran.
function forgetPcStillOnCheck(host) {
  const key = pcPowerOffKey(host);
  const entry = key ? pcPowerOffHosts[key] : undefined;
  if (!entry || !entry.checkTimer) {
    return;
  }
  clearTimeout(entry.checkTimer);
  entry.checkTimer = null;
  console.log('%c[menus.js, forgetPcStillOnCheck]', 'color: teal;', 'Not asking whether ' + host.hostname + ' is still on, since it was woken.');
}

// The end of the stream after Enter ('off' of endPcPowerCommand(), leaveStreamViewToHosts() in messages.js): the app on
// the PC is quit once, as 'Quit app on the PC' does (/cancel, quitApp() in utils.js), whatever app the stream showed,
// so that Sunshine runs the undo commands of the app before the PC goes off. Sunshine answers once they ran, which can
// take until the PC goes off, so the quit waits for its answer until PC_POWER_OFF_GRACE_MS after that, and
// QUIT_APP_TIMEOUT_MS at least. Then the message says in about how many seconds the PC goes off, rounded to 5 seconds,
// and how to cancel it, or that the app couldn't be quit and the PC goes off anyway; when that rounds to 0 (less than
// 2.5 seconds are left), or without an answer in time, it says that the PC is shutting down or restarting.
function quitAppForPcPower(end, host) {
  const target = end.host || host;
  if (!target || typeof target.quitApp !== 'function') {
    return;
  }
  const offAt = end.sentAt + PC_POWER_DELAY_S * 1000;
  const limitMs = Math.max(QUIT_APP_TIMEOUT_MS, offAt + PC_POWER_OFF_GRACE_MS - performance.now());
  console.log('%c[menus.js, quitAppForPcPower]', 'color: teal;', 'PC power (' + end.kind + '): quitting the app on ' + target.hostname +
    ', with up to ' + Math.round(limitMs / 1000) + ' s for the answer.');
  // Until the answer, after the message of the command that may still show. A message that comes meanwhile takes its
  // place at once instead of waiting up to 2 minutes behind it, e.g. the refusal of a start to the PC
  // (refuseStreamBeforePcPowerOff()), which the user asked for (snackbarLogUntilAnswer() in index.js).
  const quitMessage = snackbarLogUntilAnswer(limitMs, 'Quitting the app on %1$s...', target.hostname);
  const answered = (quit) => {
    // The message of the quit ends at once, but not those that came meanwhile, which dismissSnackbar() would drop
    if (typeof endSnackbarMessage === 'function') {
      endSnackbarMessage(quitMessage);
    }
    const seconds = Math.round((offAt - performance.now()) / 5000) * 5;
    console.log('%c[menus.js, quitAppForPcPower]', 'color: teal;', 'PC power (' + end.kind + '): the app on ' + target.hostname + ' is ' +
      (quit ? '' : 'not ') + 'quit, the PC goes off in about ' + seconds + ' s.');
    const restart = end.kind === 'restart';
    if (seconds < 5) {
      if (restart) {
        snackbarLogLong('%1$s is restarting.', target.hostname);
      } else {
        snackbarLogLong('%1$s is shutting down.', target.hostname);
      }
    } else if (quit) {
      if (restart) {
        snackbarLogLong('%1$s restarts in about %2$s seconds. To cancel, close the command prompt window on the PC.', target.hostname, seconds);
      } else {
        snackbarLogLong('%1$s shuts down in about %2$s seconds. To cancel, close the command prompt window on the PC.', target.hostname, seconds);
      }
    } else if (restart) {
      snackbarLogLong('The app on %1$s couldn\'t be quit. The PC restarts in about %2$s seconds anyway.', target.hostname, seconds);
    } else {
      snackbarLogLong('The app on %1$s couldn\'t be quit. The PC shuts down in about %2$s seconds anyway.', target.hostname, seconds);
    }
  };
  target.quitApp(limitMs).then(() => answered(true), (error) => {
    console.warn('%c[menus.js, quitAppForPcPower]', 'color: teal;', 'Warning: PC power (' + end.kind + '): the app on ' + target.hostname +
      ' could not be quit: ' + error);
    answered(false);
  });
}

// Check a text for the PC as sendText() of the WebAssembly module does (CheckTextInput() of wasm/text_input.hpp), so that
// the text panel can say what is wrong before anything is sent: TEXT_INPUT_OK, or TEXT_INPUT_EMPTY, TEXT_INPUT_TOO_LONG
// (more than 1024 bytes of UTF-8) or TEXT_INPUT_INVALID (a lone surrogate, which the module couldn't tell from a valid
// character since the string conversion of Emscripten 1.39 joins it with the next one, or a control character: line
// breaks and Tab go to the PC as keys, not as text)
function checkStreamText(text) {
  if (typeof text !== 'string' || text.length === 0) {
    return TEXT_INPUT_EMPTY;
  }
  try {
    encodeURIComponent(text);
  } catch (e) {
    return TEXT_INPUT_INVALID;
  }
  if (/[\u0000-\u001f\u007f-\u009f]/.test(text)) {
    return TEXT_INPUT_INVALID;
  }
  return new TextEncoder().encode(text).length > TEXT_INPUT_MAX_BYTES ? TEXT_INPUT_TOO_LONG : TEXT_INPUT_OK;
}

// The message of the text panel for an answer of checkStreamText() or sendText() that isn't TEXT_INPUT_OK
function getStreamTextError(result) {
  switch (result) {
    case TEXT_INPUT_NO_STREAM:
      return t('The text can\'t be sent, since the stream has ended.');
    case TEXT_INPUT_EMPTY:
      return t('Type a text first.');
    case TEXT_INPUT_TOO_LONG:
      return t('The text is too long to send at once. Send it in shorter parts.');
    case TEXT_INPUT_INVALID:
      return t('The text has a character that can\'t be sent.');
    default:
      return t('The text couldn\'t be sent. Try again.');
  }
}

// Whether the field of the text panel takes the text, i.e. the keyboard of the TV is meant to show for it
function isStreamTextEditing() {
  const input = document.getElementById('streamTextInput');
  return isStreamTextOpen && !!input && !input.readOnly;
}

// Select an item of the text panel (Views.StreamText in navigation.js): 0 the field, 1 Send, 2 Cancel. Leaving the field
// ends its input.
function selectStreamTextItem(index) {
  const view = Views.StreamText.view;
  if (index !== 0) {
    stopStreamTextEditing();
  }
  unmark(view.current());
  view.index = index;
  mark(view.current());
  focusElement(view.current());
}

// Let the field of the text panel take the text and open the keyboard of the TV for it, like the field of the Add PC
// dialog (handleIpTextFieldState() in navigation.js): the keyboard of the TV opens for a focused field that is clicked
function startStreamTextEditing() {
  const input = document.getElementById('streamTextInput');
  selectStreamTextItem(0);
  input.readOnly = false;
  input.focus();
  input.click();
}

// End the input of the field of the text panel, which closes the keyboard of the TV
function stopStreamTextEditing() {
  const input = document.getElementById('streamTextInput');
  input.readOnly = true;
  input.blur();
}

// Open the text panel of 'Type text…' in place of the entries of the Stream Menu, with an empty field that takes the
// text right away. The Stream Menu stays open meanwhile, so the controllers and the keys stay away from the PC, and the
// keys of the keyboard go to the field (initSpecialKeys() in index.js).
function openStreamText() {
  if (!isStreamMenuOpen || isStreamTextOpen) {
    return;
  }
  isStreamTextOpen = true;
  $('#streamTextInput').val('');
  $('#streamTextStatus').text('');
  document.getElementById('streamMenu').hidden = true;
  document.getElementById('streamTextPanel').hidden = false;
  Views.StreamText.view.index = 0;
  Navigation.push(Views.StreamText);
  startStreamTextEditing();
}

// Hide the text panel and drop its text, which is never kept or logged
function hideStreamText() {
  isStreamTextOpen = false;
  stopStreamTextEditing();
  $('#streamTextInput').val('');
  $('#streamTextStatus').text('');
  document.getElementById('streamTextPanel').hidden = true;
  document.getElementById('streamMenu').hidden = false;
}

// Leave the text panel without sending anything: back to the entries of the Stream Menu, on 'Type text…', also when the
// entries before it changed meanwhile
function cancelStreamText() {
  if (!isStreamTextOpen) {
    return;
  }
  hideStreamText();
  Views.StreamMenu.view.index = Math.max(0, getOverlayMenuItems('streamMenu').indexOf(document.getElementById('streamMenuText')));
  Navigation.pop();
  Navigation.switch();
}

// Send the text of the text panel to the PC and resume the stream, where it shows. A text that can't be sent keeps the
// panel open with the reason. Only the answer is logged, never the text or its length.
function sendStreamText() {
  if (!isStreamTextOpen) {
    return;
  }
  const text = $('#streamTextInput').val();
  let result = checkStreamText(text);
  if (result === TEXT_INPUT_OK) {
    result = typeof Module.sendText === 'function' ? Module.sendText(text) : TEXT_INPUT_NOT_SENT;
  }
  console.log('%c[menus.js, sendStreamText]', 'color: teal;', 'Answer to the text for the PC: ' + result);
  if (result !== TEXT_INPUT_OK) {
    $('#streamTextStatus').text(getStreamTextError(result));
    if (result === TEXT_INPUT_EMPTY) {
      startStreamTextEditing();
    }
    return;
  }
  closeStreamMenu(true);
  snackbarLog('Text sent to the PC');
}

// Whether a key event is for the field of the text panel while it takes the text (initSpecialKeys() in index.js)
function isStreamTextFieldEvent(e) {
  return isStreamTextEditing() && e.target === document.getElementById('streamTextInput');
}

// Run the action of a key pressed in the field of the text panel while it takes the text (initSpecialKeys() in index.js):
// the keys that send, cancel or leave the field, and the keys of the remote that keep their action in the Stream Menu,
// which go on to its handler. Returns false for every other key, which the field takes.
function handleStreamTextKey(e) {
  if (e.repeat && STREAM_TEXT_SEND_KEYS.concat(STREAM_TEXT_CANCEL_KEYS).indexOf(e.keyCode) >= 0) {
    // A held key sends or cancels once, and the auto-repeat of OK that opened the panel sends nothing
  } else if (STREAM_TEXT_SEND_KEYS.indexOf(e.keyCode) >= 0) {
    sendStreamText();
  } else if (STREAM_TEXT_CANCEL_KEYS.indexOf(e.keyCode) >= 0) {
    cancelStreamText();
  } else if (STREAM_TEXT_LEAVE_KEYS.indexOf(e.keyCode) >= 0) {
    selectStreamTextItem(1);
  } else if (STREAM_TEXT_REMOTE_KEYS.indexOf(e.keyCode) >= 0) {
    remoteControllerHandler(e);
  } else {
    return false;
  }
  return true;
}

// Read a list of apps of a host that localStorage keeps under a key prefix: a list of { id, title }
function loadAppEntries(prefix, serverUid) {
  try {
    const stored = JSON.parse(localStorage.getItem(prefix + serverUid) || '[]');
    return Array.isArray(stored) ? stored.filter((entry) => entry && (entry.id !== undefined || entry.title)) : [];
  } catch (error) {
    console.warn('%c[menus.js, loadAppEntries]', 'color: teal;', 'Warning: Failed to read ' + prefix + serverUid + ': ' + error);
    return [];
  }
}

// Store a list of apps of a host under a key prefix, or forget it for an empty list
function saveAppEntries(prefix, serverUid, entries) {
  try {
    if (entries.length === 0) {
      localStorage.removeItem(prefix + serverUid);
    } else {
      localStorage.setItem(prefix + serverUid, JSON.stringify(entries));
    }
  } catch (error) {
    console.warn('%c[menus.js, saveAppEntries]', 'color: teal;', 'Warning: Failed to store ' + prefix + serverUid + ': ' + error);
  }
}

// Read the hidden apps of a host: a list of { id, title }
function loadHiddenApps(serverUid) {
  return loadAppEntries(HIDDEN_APPS_KEY_PREFIX, serverUid);
}

// Store the hidden apps of a host, or forget them for an empty list
function saveHiddenApps(serverUid, hiddenApps) {
  saveAppEntries(HIDDEN_APPS_KEY_PREFIX, serverUid, hiddenApps);
}

// The apps of a host that its app grid was built with last, to tell its apps apart (findAppEntry()), or an empty list
function getAppGridApps(serverUid) {
  return appGridApps && appGridApps.serverUid === serverUid ? appGridApps.apps : [];
}

// Find the entry of an app among the favorites or the recently played apps of its host, as its index or -1. An entry
// with the ID and the title of the app is it. Otherwise the title decides, since Sunshine numbered its apps by their
// place in its list before its IDs became hashes, so after a change of the list an ID can belong to another app: an
// entry is the app with its title, unless the entry has the ID and the title of another app of the list (appList, the
// apps of the host when known), since two apps of a host may share a title. Only an entry without a title (the app
// remembered as the last one opened before the list existed) is the app with its ID.
function findAppEntry(entries, app, appList) {
  const id = String(app.id);
  const others = appList || [];
  let index = entries.findIndex((entry) => String(entry.id) === id && (entry.title || '') === (app.title || ''));
  if (index < 0) {
    index = entries.findIndex((entry) => !!entry.title && entry.title === app.title &&
      !others.some((other) => String(other.id) === String(entry.id) && other.title === entry.title));
  }
  if (index < 0) {
    index = entries.findIndex((entry) => !entry.title && String(entry.id) === id);
  }
  return index;
}

// Check if the favorites or the recently played apps of a host have an app (findAppEntry())
function isAppListed(entries, app, appList) {
  return findAppEntry(entries, app, appList) >= 0;
}

// Return a list of entries with the entry of an app removed (findAppEntry()), and put at the front or the end of it
// when added
function setAppEntry(entries, app, appList, place) {
  const index = findAppEntry(entries, app, appList);
  const others = entries.filter((entry, i) => i !== index);
  const entry = { id: String(app.id), title: app.title };
  if (place === 'first') {
    return [entry].concat(others);
  }
  return place === 'last' ? others.concat([entry]) : others;
}

// Check if an app is hidden: an entry has its ID or its title, since the ID of an app can change on the host (Sunshine
// numbers its apps anew when the list changes)
function isAppHidden(hiddenApps, app) {
  return hiddenApps.some((entry) => String(entry.id) === String(app.id) || (!!entry.title && entry.title === app.title));
}

// Return the hidden apps with an app hidden, or shown again (every entry with its ID or title is removed)
function setAppHidden(hiddenApps, app, hidden) {
  const others = hiddenApps.filter((entry) => !isAppHidden([entry], app));
  return hidden ? others.concat([{ id: String(app.id), title: app.title }]) : others;
}

// Read the favorites of a host, which lead its app grid and its Smart Hub tiles: a list of { id, title }
function loadFavoriteApps(serverUid) {
  return loadAppEntries(FAVORITE_APPS_KEY_PREFIX, serverUid);
}

// Store the favorites of a host, or forget them for an empty list
function saveFavoriteApps(serverUid, favoriteApps) {
  saveAppEntries(FAVORITE_APPS_KEY_PREFIX, serverUid, favoriteApps);
}

// Return the favorites with an app added at the end, or removed (only the entry of the app, findAppEntry())
function setAppFavorite(favoriteApps, app, favorite, appList) {
  return setAppEntry(favoriteApps, app, appList, favorite ? 'last' : '');
}

// Read the recently played apps of a host, the latest first: a list of { id, title }. An install that played before
// the list existed starts it with the app it remembers as the last one opened (startGame() in index.js).
function loadRecentApps(serverUid) {
  const recentApps = loadAppEntries(RECENT_APPS_KEY_PREFIX, serverUid);
  if (recentApps.length === 0) {
    const lastOpenedApp = localStorage.getItem('lastOpenedApp_' + serverUid);
    if (lastOpenedApp) {
      return [{ id: String(lastOpenedApp), title: '' }];
    }
  }
  return recentApps;
}

// Put an app at the front of the recently played apps of a host, which keeps the latest RECENT_APPS_MAX (from
// startGame() in index.js, when the host accepted the start of a stream of the app)
function rememberRecentApp(serverUid, app, appList) {
  saveAppEntries(RECENT_APPS_KEY_PREFIX, serverUid, setAppEntry(loadRecentApps(serverUid), app, appList, 'first').slice(0, RECENT_APPS_MAX));
}

// The order of the setting 'Sort the list of apps' for a stored or chosen value: true is Z-A and false A-Z, as the
// switch of earlier versions stored them, and anything unknown A-Z
function parseAppSortOrder(value) {
  if (value === true) {
    return 'za';
  }
  return APP_SORT_ORDERS.indexOf(value) >= 0 ? value : APP_SORT_ORDERS[0];
}

// The comparison of app titles for orderAppList(): numbers by their value, case and accents ignored. One collator serves
// every comparison: localeCompare() with options builds a new collator for each call, which made the sort of the app list
// a long task on the TV each time the list opened (twice with Smart Hub). Without Intl, localeCompare() stays.
let titleCollator = null;
function getTitleCollator() {
  if (!titleCollator) {
    titleCollator = typeof Intl !== 'undefined' && typeof Intl.Collator === 'function'
      ? new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare
      : (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  }
  return titleCollator;
}
// The first collator loads the collation data of the language, a long task of its own on the TV: it is made while the
// app idles after its start rather than in the task that builds the first app list
if (typeof requestIdleCallback === 'function') {
  requestIdleCallback(getTitleCollator, { timeout: 10000 });
}

// Order the apps of a host for the app grid and the Smart Hub tiles, as a new list: the favorites first, then the
// other apps, each part in the order of the setting 'Sort the list of apps': 'az' or 'za' by title, 'recent' with the
// recently played apps first (the latest first) and the others from A to Z, or 'host' as the list comes from the host.
// Apps that are equal for an order keep the order of the host. (Array.prototype.sort() of the browser of Tizen 5.5,
// Chromium 69, doesn't keep the order of equal elements, so the position in the list decides between them.) The idea
// of the favorites and the recently played apps comes from the library of the fork of samirmartins (moonlight-tizen,
// GPL-3.0, console-library.js of 97bfe5c).
function orderAppList(appList, sortOrder, favoriteApps, recentApps) {
  const order = parseAppSortOrder(sortOrder);
  const favorites = favoriteApps || [];
  const recent = recentApps || [];
  const compareTitles = getTitleCollator();
  const byTitle = (a, b) => compareTitles(String(a.title), String(b.title));
  // The place of an app among the recently played apps, or the end for the others
  const recentRank = (app) => {
    const place = findAppEntry(recent, app, appList);
    return place >= 0 ? place : recent.length;
  };
  const entries = appList.map((app, index) => ({
    app: app, index: index, favorite: isAppListed(favorites, app, appList), rank: order === 'recent' ? recentRank(app) : 0,
  }));
  entries.sort((a, b) => {
    let result = (a.favorite ? 0 : 1) - (b.favorite ? 0 : 1);
    if (result === 0 && order === 'recent') {
      result = a.rank - b.rank || byTitle(a.app, b.app);
    } else if (result === 0 && order === 'za') {
      result = byTitle(b.app, a.app);
    } else if (result === 0 && order === 'az') {
      result = byTitle(a.app, b.app);
    }
    return result || a.index - b.index;
  });
  return entries.map((entry) => entry.app);
}

// Decide which apps the app grid shows, as a list of { app, hidden } in the order of the list: the apps that aren't
// hidden, the hidden ones as well after 'Show hidden apps', and the running app in any case, so that it can be resumed
// and quit. When every app is hidden, all of them show, so that the grid is never empty and an app menu can show them
// again.
function selectGridApps(appList, hiddenApps, showHidden, currentGame) {
  const entries = appList.map((app) => ({ app: app, hidden: isAppHidden(hiddenApps, app) }));
  const everyAppHidden = entries.length > 0 && entries.every((entry) => entry.hidden);
  return entries.filter((entry) => !entry.hidden || showHidden || everyAppHidden ||
    (!!currentGame && String(entry.app.id) === String(currentGame)));
}

// Name the entries of the app menu, in their order, for an app that is running or not, a favorite or not, hidden or
// not, on a host with hiddenCount hidden apps, whose hidden apps show or not
function getAppMenuEntries(state) {
  const entries = [state.running ? 'appMenuResume' : 'appMenuStart'];
  if (state.running) {
    entries.push('appMenuQuit');
  }
  entries.push(state.favorite ? 'appMenuUnfavorite' : 'appMenuFavorite');
  entries.push(state.hidden ? 'appMenuUnhide' : 'appMenuHide');
  if (state.hiddenCount > 0 || state.showHidden) {
    entries.push('appMenuShowHidden');
  }
  entries.push('appMenuClose');
  return entries;
}

// The class that marks a tile of the app grid with each badge
const APP_TILE_CLASSES = { running: 'current-game-active', hidden: 'app-hidden', favorite: 'app-favorite' };

// Mark a tile of the app grid as the running app, a hidden app or a favorite, with a badge that a theme can restyle (the
// star of a favorite has no label)
function setAppTileBadge(appBox, kind, shown) {
  const className = 'app-badge-' + kind;
  let badge = appBox.querySelector('.' + className);
  if (shown && !badge) {
    badge = document.createElement('span');
    badge.className = 'app-badge ' + className;
    if (kind === 'favorite') {
      badge.setAttribute('aria-hidden', 'true');
    } else {
      // A translation pass translates it again (i18n.js)
      badge.setAttribute('data-i18n', kind === 'running' ? 'Running' : 'Hidden');
      badge.textContent = kind === 'running' ? t('Running') : t('Hidden');
    }
    appBox.appendChild(badge);
  } else if (!shown && badge) {
    badge.parentNode.removeChild(badge);
  }
  appBox.classList.toggle(APP_TILE_CLASSES[kind], shown);
}

// Open the menu of an app tile of the app grid
function openAppMenu(appBox) {
  if (!appBox || !appBox.classList || !appBox.classList.contains('game-container') || !api || isDialogShown()) {
    return;
  }
  const host = api;
  const app = { id: appBox.getAttribute('data-app-id'), title: appBox.getAttribute('aria-label') || '' };
  const running = host.currentGame != 0 && String(host.currentGame) === String(app.id);
  const hidden = isAppHidden(loadHiddenApps(host.serverUid), app);
  const favorite = isAppListed(loadFavoriteApps(host.serverUid), app, getAppGridApps(host.serverUid));
  const showHidden = showHiddenAppsHost === host.serverUid;
  const entries = getAppMenuEntries({ running: running, favorite: favorite, hidden: hidden, hiddenCount: appGridHiddenCount, showHidden: showHidden });
  console.log('%c[menus.js, openAppMenu]', 'color: teal;', 'Opening the menu of app ' + app.id + ' (' + app.title + ') with: ' + entries.join(', '));
  appMenuTarget = { host: host, app: app, appBox: appBox };

  $('#appMenuTitle').text(app.title);
  $('#appMenuSubtitle').text(running ? t('Running on %1$s', host.hostname) : (hidden ? t('Hidden') : host.hostname));
  // The stylesheet marks the menu of the running app
  $('#appMenu').toggleClass('is-running', running);
  $('#appMenuShowHiddenLabel').text(showHidden ? t('Hide hidden apps') : t('Show hidden apps (%1$s)', appGridHiddenCount));
  Array.prototype.forEach.call(document.querySelectorAll('#appMenu .overlay-menu-item'), (item) => {
    item.hidden = entries.indexOf(item.id) < 0;
  });

  $('#appMenuOverlay').css('display', 'flex');
  isDialogOpen = true;
  Views.AppMenu.view.index = 0;
  Navigation.push(Views.AppMenu);
  Navigation.switch();
}

// Close the app menu and return to the app grid
function closeAppMenu() {
  if (!appMenuTarget) {
    return;
  }
  appMenuTarget = null;
  $('#appMenuOverlay').css('display', 'none');
  isDialogOpen = false;
  Navigation.pop();
  // Keep the row of the tile in view
  Navigation.switch();
}

// Build the app grid of a host again, e.g. after an app was hidden, and select the tile of an app, or the one at the
// same place if it doesn't show anymore
function refreshAppGrid(host, appId) {
  const previousIndex = Views.Apps.view.index;
  showApps(host).then(() => {
    const tiles = Views.Apps.view.func();
    let index = -1;
    for (let i = 0; i < tiles.length; i++) {
      if (tiles[i].id === 'game-container-' + appId) {
        index = i;
        break;
      }
    }
    Views.Apps.view.index = index >= 0 ? index : Math.max(0, Math.min(previousIndex, tiles.length - 1));
    Navigation.switch();
    if (!isDialogOpen) {
      Navigation.change(Views.Apps);
    }
  }, (error) => {
    console.error('%c[menus.js, refreshAppGrid]', 'color: teal;', 'Error: Failed to show the apps of ' + host.hostname + ': ' + error);
  });
}

// Run the action of an entry of the app menu
function runAppMenuAction(id) {
  const target = appMenuTarget;
  if (!target) {
    return;
  }
  console.log('%c[menus.js, runAppMenuAction]', 'color: teal;', 'App menu entry ' + id + ' for app ' + target.app.id);
  closeAppMenu();
  const host = target.host;
  const app = target.app;
  if (id === 'appMenuStart' || id === 'appMenuResume') {
    // The same as OK on the tile: start the app, resume it when it runs, or offer to quit the app that runs
    clickElement(target.appBox);
  } else if (id === 'appMenuQuit') {
    quitAppDialog();
  } else if (id === 'appMenuHide' || id === 'appMenuUnhide') {
    const hide = id === 'appMenuHide';
    saveHiddenApps(host.serverUid, setAppHidden(loadHiddenApps(host.serverUid), app, hide));
    if (hide) {
      snackbarLogLong('%1$s is hidden. Choose "Show hidden apps" in the menu of an app to see it again.', app.title);
    } else {
      snackbarLog('%1$s shows again.', app.title);
    }
    // The tiles of Smart Hub leave out the hidden apps as well
    if (typeof updatePreviewData === 'function') {
      updatePreviewData();
    }
    refreshAppGrid(host, app.id);
  } else if (id === 'appMenuFavorite' || id === 'appMenuUnfavorite') {
    const favorite = id === 'appMenuFavorite';
    saveFavoriteApps(host.serverUid, setAppFavorite(loadFavoriteApps(host.serverUid), app, favorite, getAppGridApps(host.serverUid)));
    if (favorite) {
      snackbarLog('%1$s is a favorite now.', app.title);
    } else {
      snackbarLog('%1$s is no longer a favorite.', app.title);
    }
    // The favorites lead the Smart Hub tiles as well
    if (typeof updatePreviewData === 'function') {
      updatePreviewData();
    }
    refreshAppGrid(host, app.id);
  } else if (id === 'appMenuShowHidden') {
    showHiddenAppsHost = showHiddenAppsHost === host.serverUid ? null : host.serverUid;
    refreshAppGrid(host, app.id);
  }
}

// Forget the hidden apps, the favorites and the recently played apps of a host that was deleted
function forgetHiddenApps(serverUid) {
  saveHiddenApps(serverUid, []);
  saveFavoriteApps(serverUid, []);
  saveAppEntries(RECENT_APPS_KEY_PREFIX, serverUid, []);
  if (showHiddenAppsHost === serverUid) {
    showHiddenAppsHost = null;
  }
}

// Connect the entries of both menus to their actions
function attachOverlayMenuListeners() {
  $('#streamMenu .overlay-menu-item, #streamShortcutsPanel .overlay-menu-item, #streamFKeysPanel .overlay-menu-item, ' +
    '#streamPowerPanel .overlay-menu-item, #streamQuitPanel .overlay-menu-item').on('click', function() {
    runStreamMenuAction(this.id);
  });
  $('#streamTextSend').on('click', sendStreamText);
  $('#streamTextCancel').on('click', cancelStreamText);
  $('#appMenu .overlay-menu-item').on('click', function() {
    runAppMenuAction(this.id);
  });
}
