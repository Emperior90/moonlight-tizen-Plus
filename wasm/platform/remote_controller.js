// Check if a key event comes from a key that opens the menus: Play/Pause, Play or Pause of the remote. The Pause/Break
// key of a keyboard has the key code of Pause as well, but is named 'Pause', and goes to the PC during a stream.
function isMenuKeyEvent(e) {
  const keyCode = e.keyCode;
  return keyCode === tvKey.KEY_PLAY_PAUSE || keyCode === tvKey.KEY_PLAY || (keyCode === tvKey.KEY_PAUSE && e.key !== 'Pause');
}

// A held arrow key repeats faster than a slow TV shows the steps of the focus (each one moves the mark and fills the
// hero, launcher.js), so the repeats queued up behind the steps and the selection ran on after the key was let go. A
// repeat that the remote sent before the last arrow step reached the screen is dropped instead: the selection moves as
// fast as the TV can show it and stops with the key. A press that is no repeat always moves. Repeats are dropped for
// ARROW_REPEAT_DROP_MAX_MS after the last arrow step at most, so that a held key still moves if the time of the key
// events (Event.timeStamp) runs on another clock than performance.now() on a TV, or a frame never comes.
const ARROW_REPEAT_DROP_MAX_MS = 500;
let arrowStepShownAt = 0; // When the frame of the last arrow step was done (performance.now()), Infinity until then
let arrowStepsPending = 0; // The arrow steps whose frame is not done yet
let arrowStepAt = -Infinity; // When the last arrow step was handled (performance.now()), initial value is -Infinity

function isStaleArrowRepeat(e) {
  return e.repeat === true && typeof e.timeStamp === 'number' && e.timeStamp > 0 && e.timeStamp < arrowStepShownAt &&
    typeof performance !== 'undefined' && performance.now() - arrowStepAt < ARROW_REPEAT_DROP_MAX_MS;
}

// Note an arrow step: it is on the screen once its animation frame ran (the task after the frame)
function noteArrowStep() {
  if (typeof requestAnimationFrame !== 'function' || typeof performance === 'undefined') {
    return;
  }
  arrowStepAt = performance.now();
  arrowStepShownAt = Infinity;
  arrowStepsPending++;
  requestAnimationFrame(function() {
    setTimeout(function() {
      arrowStepsPending--;
      if (arrowStepsPending === 0) {
        arrowStepShownAt = performance.now();
      }
    }, 0);
  });
}

// Whether the RETURN that is held cancelled the start of a stream: the app list shows within a moment, where its
// auto-repeat would go back on to the PC list, so the repeats are ignored until RETURN is pressed again
let returnCancelledStart = false;

// End the stream that starts or runs (RED, and RETURN on the launch screen and while the menu of a PC shuts it down): a
// start whose start request the module hasn't got yet is cancelled (cancelStreamLaunch() in index.js), and the module
// stops a connection that it sets up or runs, which it reports with 'streamTerminated: 0' (handleMessage() in
// messages.js). A power command that is being typed stops first, and closes the Run dialog on the PC; one that was sent
// goes on, and the end of its stream quits the app on the PC all the same (menus.js).
function endStartingOrRunningStream() {
  if (isInGame === true && !wasmSessionStarted) {
    // The stream is still starting, so cancel its start instead of stopping a session that doesn't exist yet
    cancelStreamLaunch();
  } else if (isInGame === true) {
    if (typeof stopPcPowerCommandForTvStop === 'function') {
      stopPcPowerCommandForTvStop();
    }
    // Terminate the connection
    Module.stopStream();
  }
}

// Esc of a keyboard, which the menus take as RETURN (the Navigation guide names both), and the Done and Cancel keys of
// the keyboard of the TV (the IME of Tizen) in a text field of the menus, the address field of Add PC (the field of
// 'Type text…' in the Stream Menu takes these keys itself, handleStreamTextKey() in menus.js)
const KEY_ESCAPE = 27;
const KEY_IME_DONE = 65376;
const KEY_IME_CANCEL = 65385;

function remoteControllerHandler(e) {
  const keyCode = e.keyCode;
  const target = e.target || {};
  const isArrowKey = keyCode >= tvKey.KEY_LEFT && keyCode <= tvKey.KEY_DOWN;

  // The arrow keys move the focus of the menus, which scroll it into view (launcher.js): the browser mustn't scroll as
  // well, except in a text field or a list, which need the keys, and during a stream
  if (isArrowKey && isInGame !== true && !target.isContentEditable &&
    (!/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || /^(checkbox|radio|range)$/.test(target.type))) {
    e.preventDefault();
  }
  if (isArrowKey && isInGame !== true) {
    if (isStaleArrowRepeat(e)) {
      return;
    }
    noteArrowStep();
  }
  // The auto-repeat of the arrow key that opened a panel of the Stream Menu (RIGHT on 'Shortcuts…' or 'Function
  // keys…') doesn't move its selection, which stays on its first key until a key is pressed anew (menus.js)
  if (typeof streamMenuPanelKeyHeld !== 'undefined' && streamMenuPanelKeyHeld) {
    if (!e.repeat) {
      streamMenuPanelKeyHeld = false;
    } else if (isArrowKey) {
      return;
    }
  }

  switch (keyCode) {
    case tvKey.KEY_UP:
      // Navigate in the up direction
      Navigation.up();
      break;
    case tvKey.KEY_DOWN:
      // Navigate in the down direction
      Navigation.down();
      break;
    case tvKey.KEY_LEFT:
      // Navigate in the left direction
      Navigation.left();
      break;
    case tvKey.KEY_RIGHT:
      // Navigate in the right direction
      Navigation.right();
      break;
    case tvKey.KEY_ENTER:
    case tvKey.KEY_REMOTE_ENTER:
      e.preventDefault(); // Prevent native asynchronous click
      // Ignore the auto-repeat of a held key: the views change at once, so an OK held a little too long would otherwise
      // also press the item of the next view, e.g. start the app that is selected after opening a host
      if (e.repeat) {
        break;
      }
      // Select the current item
      Navigation.accept();
      break;
    case KEY_ESCAPE:
      // Its default action closes an open <dialog> by itself (a close request of the browser), which left the dimmed
      // overlay, isDialogOpen and the view of the dialog behind, so that the keys acted on the hidden dialog: OK then
      // exited from Exit Moonlight. This handler runs before that default action (bubble phase on document), so
      // preventing it here leaves the dialog to the back() of its view, like RETURN. In a running stream Esc goes to
      // the PC (initSpecialKeys() in index.js) and nothing below acts on it: the menus are stopped there.
      e.preventDefault();
      // falls through
    case tvKey.KEY_RETURN:
      // On the launch screen of a stream, RETURN cancels the start like RED (the hint at its bottom names both): the menus
      // are stopped there, so before 2.3.2 it did nothing. Not once the stream connected, when RETURN goes to the PC as
      // Esc (initSpecialKeys() in index.js), nor for the auto-repeat of a held key, e.g. of the RETURN that closed the
      // Stream Menu. The auto-repeat of the RETURN that cancelled the start is ignored after it as well, in the app list.
      if (!e.repeat) {
        returnCancelledStart = false;
      } else if (returnCancelledStart) {
        break;
      }
      if (isInGame === true && !isStreamConnected) {
        if (!e.repeat) {
          endStartingOrRunningStream();
          returnCancelledStart = true;
        }
        break;
      }
      // While 'Shut down or restart the PC' types its command (menus.js), whose keys stay away from the PC until its
      // stream ends: from the menu of a PC RETURN ends the stream of the session as on its launch screen (and its
      // auto-repeat goes no further in the app list), and from the Stream Menu it cancels only the command
      if (isInGame === true && typeof isPcPowerSequenceRunning === 'function' && isPcPowerSequenceRunning()) {
        if (!e.repeat) {
          returnCancelledStart = isPcPowerListSequenceRunning();
          cancelPcPowerSequenceWithReturn();
        }
        break;
      }
      // After Enter RETURN has nothing left to cancel: the TV ends the stream a moment later by itself, and the PC goes
      // off once the command waited, unless the window of the command prompt on the PC is closed (menus.js)
      if (isInGame === true && typeof isPcPowerCommandSent === 'function' && isPcPowerCommandSent()) {
        break;
      }
      // RETURN goes back one level per press, in the Stream Menu and in every other menu: the views change at once, so
      // the auto-repeat of a RETURN held a little too long went back several levels, from a section of the settings to
      // the PC list and on to Exit Moonlight, which could stay open with Exit selected (before 2.3.5)
      if (e.repeat) {
        break;
      }
      // Go back or cancel the operation
      Navigation.back();
      break;
    case KEY_IME_DONE:
      // Done of the keyboard of the TV: the text is entered (Views.AddHostDialog leaves the field and selects Continue)
      if (!e.repeat) {
        Navigation.accept();
      }
      break;
    case KEY_IME_CANCEL:
      // Cancel of the keyboard of the TV: like RETURN, which leaves the field
      if (!e.repeat) {
        Navigation.back();
      }
      break;
    case tvKey.KEY_VOLUME_UP:
      // Increase the volume
      tizen.tvaudiocontrol.setVolumeUp();
      break;
    case tvKey.KEY_VOLUME_DOWN:
      // Decrease the volume
      tizen.tvaudiocontrol.setVolumeDown();
      break;
    case tvKey.KEY_VOLUME_MUTE:
      // Mute the volume
      tizen.tvaudiocontrol.setMute();
      break;
    case tvKey.KEY_CHANNEL_UP:
      // Triggers the press action, once per press: CH+ opens the menu of a PC or an app and closes it again, so its
      // auto-repeat would open and close it in turn while the key is held
      if (e.repeat) {
        break;
      }
      Navigation.press();
      break;
    case tvKey.KEY_CHANNEL_DOWN:
      // Triggers the switch action
      Navigation.switch();
      break;
    case tvKey.KEY_RED:
      // Ignore the auto-repeat of a held key
      if (e.repeat) {
        break;
      }
      endStartingOrRunningStream();
      break;
    case tvKey.KEY_YELLOW:
      // Step the statistics to the next level (Off, Compact, Full), once per press: a held key repeats
      if (e.repeat) {
        break;
      }
      if (isInGame === true && wasmSessionStarted) {
        Module.toggleStats();
      } else if (isInGame === true) {
        // The stream is still starting ('Starting...'): step the setting, which the start request then hands to the
        // module. The module may still hold the level of an earlier stream, which its start request replaces.
        savePerformanceStatsLevel((getPerformanceStatsLevel() + 1) % 3);
      }
      break;
    case tvKey.KEY_PLAY_PAUSE:
    case tvKey.KEY_PLAY:
    case tvKey.KEY_PAUSE:
      // Ignore the auto-repeat of a held key and the Pause/Break key of a keyboard
      if (e.repeat || !isMenuKeyEvent(e)) {
        break;
      }
      e.preventDefault();
      if (isInGame === true) {
        // Open or close the Stream Menu (menus.js)
        toggleStreamMenu();
      } else {
        // Open the menu of the current host or app, like CH+
        Navigation.press();
      }
      break;
    default:
      break;
  }
}
