const hoveredClassName = 'hovered';
// Bitrate change in Mbps for UP/DOWN in the bitrate menu (LEFT/RIGHT use the 0.5 Mbps step of the slider)
const BITRATE_COARSE_STEP = 5;

// Check if the provided object is an HTML element
function isHtmlElement(el) {
  return (typeof HTMLElement !== 'undefined') && el instanceof HTMLElement;
}

// Resolve various target types to an actual HTML element
function resolveElement(target) {
  // If no target is provided, return null
  if (!target) {
    console.error('%c[navigation.js, resolveElement]', 'color: gray;', 'No target element is provided!', target);
    return null;
  }
  // If the target is already an HTML element, return it directly
  if (isHtmlElement(target)) {
    return target;
  }
  // If the target is a string, treat it as an element ID
  if (typeof target === 'string') {
    return document.getElementById(target);
  }
  // If the target is an array-like object, return the first element
  if (target && target[0] && target[0].nodeType === 1) {
    return target[0];
  }
  // If the target is a DOM node, return it directly
  if (target && target.nodeType === 1) {
    return target;
  }
  // If the target is a wrapper object exposing an 'element' property, return that
  if (target && target.element && isHtmlElement(target.element)) {
    return target.element;
  }
  // If the target is a wrapper object exposing an 'el' property, return that
  if (target && target.el && isHtmlElement(target.el)) {
    return target.el;
  }
  // If the target is a string containing an element ID, retrieve the element by that ID
  if (target && typeof target.id === 'string') {
    return document.getElementById(target.id);
  }
  // If the target cannot be resolved to an element, return null
  console.warn('%c[navigation.js, resolveElement]', 'color: gray;', 'Target element cannot be resolved:', target);
  return null;
}

// Click the target element from the resolved element
function clickElement(target) {
  const element = resolveElement(target);
  // Check if the element exists before clicking
  if (!element) {
    console.error('%c[navigation.js, clickElement]', 'color: gray;', 'Cannot click the unresolved target:', target);
    return;
  }
  // Prevent clicking if the element is disabled based on common disabled states
  if (element.disabled || element.getAttribute('aria-disabled') === 'true' || element.classList.contains('is-disabled')) {
    console.warn('%c[navigation.js, clickElement]', 'color: gray;', 'Cannot click the disabled target element:', element);
    // Check if the disabled element is the switch of the Ultra low latency mode (gameMode), which the WASM player says it can't support (see
    // detectWasmPlayerFeatures() in tv_profile.js), or which stays disabled on Tizen 5.5
    if (element.id === 'gameModeBtn' && typeof isGameModeUnavailable === 'function' && isGameModeUnavailable(tvCapabilities)) {
      setTimeout(() => {
        warningDialog(t('Unsupported Feature'),
          t('The video player of this TV reports that it doesn\'t offer the Ultra Low Latency mode, so the stream uses the Low Latency mode.') + '<br><br>' +
          t('Since the Ultra low latency mode cannot be turned on, you may experience slightly higher latency while streaming. To further reduce latency, it is highly recommended to open your TV\'s Picture Settings menu and disable post-processing features such as <b>Picture Clarity</b>, <b>Contrast Enhancer</b>, and other video enhancements.')
        );
      }, 250);
    } else if (element.id === 'gameModeBtn' && parseFloat(platformVer) === 5.5) {
      // Show a warning message when attempting to enable the Ultra low latency mode on Tizen 5.5 platform
      setTimeout(() => {
        warningDialog(t('Unsupported Feature'),
          t('The Ultra low latency mode is not supported on Tizen %1$s due to platform limitations and lack of support from the WASM player.', platformVer) + 
          t('Attempting to enable this option will have no effect, as the decoder will force a fallback to standard Low Latency mode to maintain streaming stability.<br><br>') + 
          t('Since the Ultra low latency mode cannot be turned on, you may experience slightly higher latency while streaming. To further reduce latency, it is highly recommended to open your TV\'s Picture Settings menu and disable post-processing features such as <b>Picture Clarity</b>, <b>Contrast Enhancer</b>, and other video enhancements.')
        );
      }, 250);
    }
    return;
  }
  // If inside an MDL menu, use the menu item itself for proper behavior
  const menuItem = element.closest ? element.closest('.mdl-menu__item') : null;
  // If a clickable menu item is found, use it instead of the container
  if (menuItem && typeof menuItem.click === 'function') {
    menuItem.click();
    return;
  }
  // Search for common toggle switch child elements within the target element
  const toggleSwitch = element.querySelector('input[type="checkbox"], .mdl-switch__input, [role="switch"], [aria-pressed]');
  // If a clickable child element is found, use it to trigger animations
  if (toggleSwitch && typeof toggleSwitch.click === 'function') {
    // Dispatching events for MDL ripple animations
    const eventOptions = { view: window, bubbles: true, cancelable: true };
    toggleSwitch.dispatchEvent(new MouseEvent('mousedown', eventOptions));
    toggleSwitch.dispatchEvent(new MouseEvent('mouseup', eventOptions));
    setTimeout(() => focusElement(toggleSwitch), 250);
  }
  // Click the resolved element itself if it supports click event
  if (typeof element.click === 'function') {
    element.click();
  }
}

// Mark an element based on various target types
function mark(target) {
  const element = resolveElement(target);
  // Check if the element exists before marking
  if (element) {
    // Add the hovered class and dispatch the event
    element.classList.add(hoveredClassName);
    element.dispatchEvent(new Event('mouseenter'));
  } else {
    console.error('%c[navigation.js, mark]', 'color: gray;', 'Cannot mark the unresolved target:', target);
  }
}

// Unmark an element based on various target types
function unmark(target) {
  const element = resolveElement(target);
  // Check if the element exists before un-marking
  if (element) {
    // Remove the hovered class and dispatch the event
    element.classList.remove(hoveredClassName);
    element.dispatchEvent(new Event('mouseleave'));
  } else {
    console.error('%c[navigation.js, unmark]', 'color: gray;', 'Cannot unmark the unresolved target:', target);
  }
}

// Get the current ID of a target element
function elementId(target) {
  const element = resolveElement(target);
  // Check if the element exists and has an ID
  if (element && element.id) {
    return element.id;
  }
  // If the target is a string, return it directly
  return typeof target === 'string' ? target : '';
}

// Select a button of the Hosts header in the HostsNav view, so that the view marks it and OK presses it once the view
// is entered, instead of the button at the position it had before (the update and Rescan network buttons come before
// the Settings button)
function selectHostsNavButton(id) {
  const index = Views.HostsNav.view.func().indexOf(id);
  if (index >= 0) {
    Views.HostsNav.view.index = index;
  }
}

// Safely add focus to an element
function focusElement(target) {
  const element = resolveElement(target);
  const listener = document.getElementById('listener');
  // Remove focus from the currently focused element first
  blurElement(document.activeElement);
  // Check if the element exists before adding focus
  if (!element) {
    console.error('%c[navigation.js, focusElement]', 'color: gray;', 'Cannot focus the unresolved target:', target);
    return;
  }
  // Check if the element is a SELECT dropdown
  if (element.tagName === 'SELECT') {
    // Delegate focus to the hidden listener element
    if (listener && typeof listener.focus === 'function') {
      listener.focus();
    }
    return;
  }
  // If the element supports focus, add focus to it. A card of the host or app grid scrolls with its row
  // (ListView.scrollToCardRow()): focusing it with a scroll of its own made the browser lay out the page in the middle
  // of each step to jump to the card at once, before the smooth scroll of the row moved it again.
  if (typeof element.focus === 'function') {
    if (element.closest && element.closest('#game-grid, #host-grid')) {
      element.focus({ preventScroll: true });
    } else {
      element.focus();
    }
  }
}

// The focused entry of the button mapping stays in view above the fade at the bottom of its panel, which shows while more
// rows follow (#buttonMappingPanel::after in style.css, updateMore() in button_mapping.js): the browser only scrolls the
// focused entry to the bottom edge, under the fade. Close, the last entry, scrolls the panel to its end, so that the hint
// below it shows too; an older Chromium (e.g. the one of the tests in CI) doesn't follow a scroll margin for that.
function keepMappingFocusInView(target) {
  const element = resolveElement(target);
  const panel = document.getElementById('buttonMappingPanel');
  if (!element || !panel) {
    return;
  }
  if (element.id === 'buttonMappingClose') {
    panel.scrollTop = panel.scrollHeight;
  } else if (panel.scrollTop + panel.clientHeight < panel.scrollHeight - 1) {
    // The height of the fade from the stylesheet, and the scroll event that updates its class comes only later
    const fade = parseFloat(getComputedStyle(panel, '::after').height) || 0;
    const below = element.getBoundingClientRect().bottom - (panel.getBoundingClientRect().bottom - fade);
    if (below > 0) {
      panel.scrollTop += Math.ceil(below);
    }
  }
}

// Safely remove focus from an element
function blurElement(target) {
  const element = resolveElement(target);
  // Check if the element exists before removing focus
  if (!element) {
    console.error('%c[navigation.js, blurElement]', 'color: gray;', 'Cannot blur the unresolved target:', target);
    return;
  }
  // If the element supports blur, remove focus from it
  if (typeof element.blur === 'function') {
    element.blur();
  }
}

// Determine if a popup menu container is active
function isPopupMenuActive(id) {
  const element = resolveElement(id);
  const parent = element ? element.parentNode : null;
  const container = parent && parent.querySelector ? parent.querySelector('.mdl-menu__container') : null;
  // Check if the container exists and is visible
  return !!(container && container.classList.contains('is-visible'));
}

// Close any active visible menu containers. (Before 2.3.5 it also dispatched an Escape keydown on the document, which no
// menu listened to and which the key handler now takes as RETURN.)
function closeActiveVisibleMenu() {
  const visibleMenuContainer = document.querySelectorAll('.mdl-menu__container.is-visible');
  // If no visible menus are found, return false
  if (!visibleMenuContainer || visibleMenuContainer.length === 0) {
    return false;
  }
  // Hide each visible menu using its MaterialMenu instance
  visibleMenuContainer.forEach((menu) => {
    const visibleMenu = menu.querySelector('.mdl-menu');
    // Ensure the menu and its MaterialMenu instance exist before hiding
    if (visibleMenu && visibleMenu.MaterialMenu && typeof visibleMenu.MaterialMenu.hide === 'function') {
      visibleMenu.MaterialMenu.hide();
    }
  });
  // Trigger a click on the body to ensure menus are closed
  if (document.body) {
    document.body.click();
  }
  Navigation.pop();
  return true;
}

// Close a specific popup menu container by its ID
function closePopupMenu(id) {
  // If the specified menu is active, click its opener to close it
  if (isPopupMenuActive(id)) {
    // Close the popup menu by clicking its opener element
    clickElement(id);
    return true;
  }
  return closeActiveVisibleMenu();
}

// Handle the state of the IP address text input field
function handleIpTextFieldState(enabled) {
  const listener = document.getElementById('listener');
  const textInput = document.getElementById('ipAddressTextInput');
  // Check if the element exists before modifying
  if (!textInput) {
    console.error('%c[navigation.js, handleIpTextFieldState]', 'color: gray;', 'Cannot find the IP address text input element!', textInput);
    return;
  }
  textInput.readOnly = !enabled;
  // Set or remove focus based on the enabled state
  if (enabled) {
    textInput.focus();
    // Trigger a click to open the virtual keyboard on Tizen devices
    if (typeof textInput.click === 'function') {
      textInput.click();
    }
  } else {
    textInput.blur();
    // In case of blur, set focus back to the hidden listener element
    if (typeof listener.focus === 'function') {
      listener.focus();
    }
  }
}

// Whether the address field of Add PC takes the text: OK opened the keyboard of the TV for it (handleIpTextFieldState()),
// and it still has the focus
function isIpTextFieldEditing() {
  const textInput = document.getElementById('ipAddressTextInput');
  return !!textInput && !textInput.readOnly && document.activeElement === textInput;
}

// Change the value of the IP address numeric field
function changeIpNumericFieldValue(adjust) {
  const currentItem = elementId(this.view.current());
  if (currentItem.startsWith('ipAddressField')) {
    const digitElement = document.getElementById(currentItem);
    let currentValue = parseInt(digitElement.value, 10);
    currentValue = (currentValue + adjust + 256) % 256;
    digitElement.value = currentValue;
    digitElement.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

// How far UP and DOWN scroll System information, about four of its lines
const SYSTEM_INFO_SCROLL_PX = 128;

// Scroll System information while it is focused and has lines beyond its edge in the given direction (-1 up, 1 down):
// with the report of the last session it can be taller than the screen (style.css). Returns whether it scrolled, so
// that UP and DOWN move to the next row once its first or last line shows.
function scrollSystemInfo(current, direction) {
  const box = current === 'systemInfoBtn' ? document.getElementById('systemInfoBtn') : null;
  if (!box || box.scrollHeight <= box.clientHeight + 1) {
    return false;
  }
  const before = box.scrollTop;
  box.scrollTop = before + direction * SYSTEM_INFO_SCROLL_PX;
  return box.scrollTop !== before;
}

// Whether an item of a list is an option of a drop-down that can't be chosen, e.g. a resolution above the panel of the TV
// ([Unsupported], filterUnsupportedResolutions() in index.js), which UP and DOWN step over
function isDisabledMenuOption(item) {
  return isHtmlElement(item) && item.classList.contains('mdl-menu__item') && item.hasAttribute('disabled');
}

class ListView {
  constructor(func) {
    this.index = 0;
    this.func = func;
  }

  // The items of the list. A list that got shorter since the selection was on its last item (a row of the settings that
  // another setting hides, a button of a header that went away) selects its last item, instead of nothing.
  items() {
    const array = this.func();
    if (array.length > 0 && this.index > array.length - 1) {
      this.index = array.length - 1;
    }
    return array;
  }

  current() {
    return this.items()[this.index];
  }

  // Select the item at an index: the mark moves with the selection, as in prev() and next()
  select(index) {
    const array = this.items();
    if (index === this.index || index < 0 || index > array.length - 1) {
      return array[this.index];
    }
    unmark(array[this.index]);
    this.index = index;
    mark(array[this.index]);
    return array[this.index];
  }

  prev() {
    const array = this.func();
    if (this.index > 0) {
      unmark(array[this.index]);
      --this.index;
      mark(array[this.index]);
    }
    return array[this.index];
  }

  next() {
    const array = this.func();
    if (this.index < array.length - 1) {
      unmark(array[this.index]);
      ++this.index;
      mark(array[this.index]);
    }
    return array[this.index];
  }

  prevCategory() {
    const array = this.func();
    if (this.index > 0) {
      unmark(array[this.index]);
      --this.index;
      mark(array[this.index]);
      // Indicate that there are more categories
      return true;
    }
    // Indicate that there are no more categories
    return false;
  }

  nextCategory() {
    const array = this.func();
    if (this.index < array.length - 1) {
      unmark(array[this.index]);
      ++this.index;
      mark(array[this.index]);
      // Indicate that there are more categories
      return true;
    }
    // Indicate that there are no more categories
    return false;
  }

  prevOption() {
    return this.stepOption(-1);
  }

  nextOption() {
    return this.stepOption(1);
  }

  // Move to the previous (-1) or next (1) item, around the ends of the list, over the options of a drop-down that
  // can't be chosen
  stepOption(direction) {
    const array = this.items();
    if (array.length === 0) {
      return undefined;
    }
    let index = this.index;
    for (let steps = 0; steps < array.length; steps++) {
      index = (index + direction + array.length) % array.length;
      if (!isDisabledMenuOption(array[index])) {
        break;
      }
    }
    unmark(array[this.index]);
    this.index = index;
    mark(array[this.index]);
    return array[this.index];
  }

  prevCard(cardsPerRow) {
    const array = this.func();
    const currentRow = Math.floor(this.index / cardsPerRow);
    // Check if a previous card exists
    if (this.index > 0) {
      unmark(array[this.index]);
      --this.index;
      const newRow = Math.floor(this.index / cardsPerRow);
      mark(array[this.index]);
      if (newRow !== currentRow) {
        this.scrollToCardRow(newRow, cardsPerRow);
      }
    }
    return array[this.index];
  }

  nextCard(cardsPerRow) {
    const array = this.func();
    const currentRow = Math.floor(this.index / cardsPerRow);
    // Check if a next card exists
    if (this.index < array.length - 1) {
      unmark(array[this.index]);
      ++this.index;
      const newRow = Math.floor(this.index / cardsPerRow);
      mark(array[this.index]);
      if (newRow !== currentRow) {
        this.scrollToCardRow(newRow, cardsPerRow);
      }
    }
    return array[this.index];
  }

  currentCardRow(cardsPerRow) {
    const array = this.func();
    // Check if there are any card in the current row
    if (!array || array.length === 0) {
      return;
    }
    // Determine the current row based on the index
    const currentRow = Math.floor(this.index / cardsPerRow);
    // Scroll to the row containing the current card
    this.scrollToCardRow(currentRow, cardsPerRow);
  }

  prevCardRow(cardsPerRow) {
    const array = this.func();
    const currentRow = Math.floor(this.index / cardsPerRow);
    // Check if a previous card row exists
    if (currentRow > 0) {
      unmark(array[this.index]);
      this.index = Math.max(0, this.index - cardsPerRow);
      mark(array[this.index]);
      this.scrollToCardRow(currentRow - 1, cardsPerRow);
      // Indicate that there are more card rows
      return true;
    }
    // Indicate that there are no more card rows
    return false;
  }

  nextCardRow(cardsPerRow) {
    const array = this.func();
    const rows = Math.ceil(array.length / cardsPerRow);
    const currentRow = Math.floor(this.index / cardsPerRow);
    // Check if a next card row exists
    if (currentRow < rows - 1) {
      unmark(array[this.index]);
      this.index = Math.min(array.length - 1, this.index + cardsPerRow);
      mark(array[this.index]);
      this.scrollToCardRow(currentRow + 1, cardsPerRow);
      // Indicate that there are more card rows
      return true;
    }
    // Indicate that there are no more card rows
    return false;
  }

  scrollToCardRow(row, cardsPerRow) {
    const array = this.func();
    const targetCard = array[row * cardsPerRow];
    if (targetCard) {
      requestAnimationFrame(() => {
        targetCard.scrollIntoView({
          behavior: 'smooth',
          block: 'center'
        });
      });
    }
  }

  reset() {
    this.index = 0;
  }
};

const Views = {
  Hosts: {
    view: new ListView(() => document.getElementById('host-grid').children),
    up: function() {
      // If there are more rows behind, then go to the previous row
      if (this.view.prevCardRow(5)) {
        focusElement(this.view.current());
      } else {
        // If there are no more rows, check if the current item is a host
        const currentItem = resolveElement(this.view.current());
        if (currentItem && currentItem.id !== 'addHostContainer') {
          // Navigate to the HostsMenuHighlight view to highlight the host's menu icon
          Navigation.change(Views.HostsMenuHighlight);
          focusElement(Views.HostsMenuHighlight.view.current());
        } else {
          // Set focus on the first navigation item in HostsNav view when transitioning from Add PC container
          Navigation.change(Views.HostsNav);
          focusElement(Views.HostsNav.view.current());
        }
      }
    },
    down: function() {
      // If there are more rows after, then go to the next row
      if (this.view.nextCardRow(5)) {
        focusElement(this.view.current());
      }
    },
    left: function() {
      this.view.prevCard(5);
      focusElement(this.view.current());
    },
    right: function() {
      this.view.nextCard(5);
      focusElement(this.view.current());
    },
    accept: function() {
      const currentItem = resolveElement(this.view.current());
      // Check if the current item is the Add PC container
      if (currentItem && currentItem.id === 'addHostContainer') {
        // Click the Add PC container itself to open the Add PC dialog
        clickElement(currentItem);
      } else {
        // If the current item has children, click the first child element (the host card)
        const hostCard = currentItem.children ? currentItem.children[0] : null;
        clickElement(hostCard);
      }
    },
    back: function() {
      // Show the Exit Moonlight dialog and push the view
      exitAppDialog();
    },
    press: function() {
      const currentItem = resolveElement(this.view.current());
      // Check if the current item is not the Add PC container
      if (currentItem && currentItem.id !== 'addHostContainer') {
        // If the current item has children, set focus on the second child element (the menu button)
        const menuButton = currentItem.children ? currentItem.children[1] : null;
        focusElement(menuButton);
        // Click the Host Menu button, show the Host Menu dialog and push the view
        setTimeout(() => clickElement(menuButton), 250);
      }
    },
    switch: function() {
      const currentItem = resolveElement(this.view.current());
      // Check if the current item is the Add PC container
      if (currentItem && currentItem.id === 'addHostContainer') {
        // Set focus on the Add PC container itself
        focusElement(currentItem);
      } else {
        // Scroll to the current Host card row to ensure is visible when switching back from another view
        this.view.currentCardRow(5);
        // If the current item has children, set focus on the first child element (the host card)
        const hostCard = currentItem.children ? currentItem.children[0] : null;
        focusElement(hostCard);
      }
    },
    enter: function() {
      mark(this.view.current());
      // Disable the IP address text input field when entering the Hosts view
      handleIpTextFieldState(false);
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  HostsNav: {
    view: new ListView(() => {
      if (document.getElementById('updateAppBtn')) {
        return ['updateAppBtn', 'rescanNetworkBtn', 'settingsBtn', 'supportBtn'];
      } else {
        return ['rescanNetworkBtn', 'settingsBtn', 'supportBtn'];
      }
    }),
    up: function() {},
    down: function() {
      // Navigate to the Hosts view
      Navigation.change(Views.Hosts);
      // Set focus on the first navigation item in Hosts view when transitioning from HostsNav view
      focusElement(Views.Hosts.view.current());
    },
    left: function() {
      this.view.prev();
      focusElement(this.view.current());
    },
    right: function() {
      this.view.next();
      focusElement(this.view.current());
    },
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      // Navigate to the Hosts view
      Navigation.change(Views.Hosts);
      // Set focus on the first navigation item in Hosts view when transitioning from HostsNav view
      focusElement(Views.Hosts.view.current());
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  HostsMenuHighlight: {
    view: new ListView(() => {
      // Return the menu button of the currently selected host
      const currentHost = resolveElement(Views.Hosts.view.current());
      if (currentHost && currentHost.id !== 'addHostContainer') {
        const menuButton = currentHost.children ? currentHost.children[1] : null;
        return menuButton ? [menuButton] : [];
      }
      return [];
    }),
    up: function() {
      // Navigate to the HostsNav view (Settings button)
      Navigation.change(Views.HostsNav);
      focusElement(Views.HostsNav.view.current());
    },
    down: function() {
      // Return to the Hosts view
      Navigation.change(Views.Hosts);
      focusElement(Views.Hosts.view.current());
    },
    left: function() {},
    right: function() {},
    accept: function() {
      // Open the host menu dialog (same behavior as CH+)
      const currentHost = resolveElement(Views.Hosts.view.current());
      if (currentHost && currentHost.id !== 'addHostContainer') {
        const menuButton = currentHost.children ? currentHost.children[1] : null;
        if (menuButton) {
          clickElement(menuButton);
        }
      }
    },
    back: function() {
      // Return to the Hosts view
      Navigation.change(Views.Hosts);
      focusElement(Views.Hosts.view.current());
    },
    press: function() {
      // CH+ and Play/Pause on the remote and Select on a gamepad open the host menu from its icon too, like OK
      this.accept();
    },
    switch: function() {
      focusElement(this.view.current());
    },
    // The list is empty once the card of the host is gone (e.g. the host was deleted from its menu), so there may be
    // nothing to mark
    enter: function() {
      const current = this.view.current();
      if (current) {
        mark(current);
      }
    },
    leave: function() {
      const current = this.view.current();
      if (current) {
        unmark(current);
      }
    },
  },
  AddHostDialog: {
    view: new ListView(() => {
      if (document.getElementById('ipAddressFieldModeSwitch').checked) {
        return ['ipAddressField1', 'ipAddressField2', 'ipAddressField3', 'ipAddressField4', 'continueAddHost', 'cancelAddHost'];
      } else {
        return ['ipAddressTextInput', 'continueAddHost', 'cancelAddHost'];
      }
    }),
    up: function() {
      const currentItem = elementId(this.view.current());
      const ipAddressFieldModeSwitch = document.getElementById('ipAddressFieldModeSwitch');
      // If the IP address field mode is enabled and the current item is an IP address numeric field
      if (ipAddressFieldModeSwitch.checked && currentItem.startsWith('ipAddressField')) {
        // Increase the value of the current IP address numeric field
        changeIpNumericFieldValue.call(this, 1);
      } else if (!ipAddressFieldModeSwitch.checked) {
        // Go to the text field above the buttons, with the mark. With the number fields, UP and DOWN do nothing on a
        // button: they change the number of a field, so LEFT and RIGHT are the way between the fields and the buttons.
        focusElement(this.view.select(0));
      }
    },
    down: function() {
      const currentItem = elementId(this.view.current());
      const ipAddressFieldModeSwitch = document.getElementById('ipAddressFieldModeSwitch');
      // If the IP address field mode switch is enabled and the current item is an IP address numeric field
      if (ipAddressFieldModeSwitch.checked && currentItem.startsWith('ipAddressField')) {
        // Decrease the value of the current IP address numeric field
        changeIpNumericFieldValue.call(this, -1);
      } else if (currentItem === 'ipAddressTextInput') {
        // Go from the text field to the Continue button below it, with the mark
        focusElement(this.view.select(this.view.func().indexOf('continueAddHost')));
      }
    },
    // While the address field takes the text, LEFT and RIGHT move the caret in it (a USB keyboard; the keyboard of the
    // TV keeps its arrows while it shows) instead of leaving the field
    left: function() {
      if (isIpTextFieldEditing()) {
        return;
      }
      this.view.prev();
      focusElement(this.view.current());
    },
    right: function() {
      if (isIpTextFieldEditing()) {
        return;
      }
      this.view.next();
      focusElement(this.view.current());
    },
    accept: function() {
      const currentItem = elementId(this.view.current());
      // Check if the current item is the IP address text input field
      if (currentItem === 'ipAddressTextInput' && isIpTextFieldEditing()) {
        // Enter of a keyboard or Done of the keyboard of the TV: the address is entered, so the field closes and Continue
        // is selected, which the next OK presses. OK is ignored for a moment, in case the keyboard of the TV sends Enter
        // with Done. Before 2.3.5 the field opened the keyboard again.
        handleIpTextFieldState(false);
        focusElement(this.view.select(this.view.func().indexOf('continueAddHost')));
        Navigation.guardAccept(this);
        return;
      } else if (currentItem === 'ipAddressTextInput') {
        // Enable the text input field and set focus to it to open the virtual keyboard
        handleIpTextFieldState(true);
        return;
      } else {
        // Disable the text input field and set focus back to the hidden listener element
        handleIpTextFieldState(false);
        clickElement(this.view.current());
      }
    },
    back: function() {
      // While the address field takes the text, RETURN (or Cancel of the keyboard of the TV) only closes the field
      if (isIpTextFieldEditing()) {
        // Disable the text input field and set focus back to the hidden listener element
        handleIpTextFieldState(false);
        return;
      } else {
        // Otherwise, click the Cancel button to close the dialog
        resolveElement('cancelAddHost').click();
      }
    },
    press: function() {},
    switch: function() {
      const currentItem = resolveElement(this.view.current());
      // Check if the current item is either the Continue or Cancel button
      if (currentItem && (currentItem.id === 'continueAddHost' || currentItem.id === 'cancelAddHost')) {
        // Set focus only on the Continue or Cancel button element
        focusElement(currentItem);
      } else {
        // Remove focus from any other focused item element
        blurElement(currentItem);
      }
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  PairingDialog: {
    view: new ListView(() => [
      'cancelPairing'
    ]),
    // UP keeps the focus on the only button: without it nothing looked selected, while OK still pressed the button
    up: function() {},
    down: function() {
      focusElement('cancelPairing');
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('cancelPairing').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  AutoWolDialog: {
    // The switch 'Always wake this PC automatically' (its label, which shows the mark like the switches of the settings)
    // and the Cancel button, which the dialog opens on (autoWolDialog() in index.js)
    view: new ListView(() => [
      'autoWolCheckboxBtn',
      'cancelAutoWol'
    ]),
    up: function() {
      const currentItem = elementId(this.view.current());
      if (currentItem === 'cancelAutoWol') {
        this.view.prev();
        focusElement(this.view.current());
      }
    },
    down: function() {
      const currentItem = elementId(this.view.current());
      if (currentItem === 'autoWolCheckboxBtn') {
        this.view.next();
        focusElement(this.view.current());
      }
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('cancelAutoWol').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  HostMenuDialog: {
    // The ids of the entries that the open host menu shows, which hostMenuDialog() in index.js sets as it opens it
    entries: [],
    view: new ListView(() => Views.HostMenuDialog.entries),
    up: function() {
      this.view.prevOption();
      focusElement(this.view.current());
    },
    down: function() {
      this.view.nextOption();
      focusElement(this.view.current());
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('closeHostMenu').click();
    },
    press: function() {
      // The key that opened the menu closes it again (CH+ or Play/Pause on the remote, Select on a gamepad), as in the
      // app menu (Views.AppMenu)
      resolveElement('closeHostMenu').click();
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  PcPowerDialog: {
    // The question 'Shut down or restart the PC?' of the menu of a PC (pcPowerDialog() in index.js): Cancel, Restart the
    // PC, Shut down the PC, like the same question of the Stream Menu. It opens on Cancel, ignores OK for a moment after
    // it opened, and UP and DOWN stop at the ends. Back is Cancel.
    view: new ListView(() => ['cancelPcPower', 'restartPcPower', 'shutdownPcPower']),
    up: function() {
      this.view.prev();
      focusElement(this.view.current());
    },
    down: function() {
      this.view.next();
      focusElement(this.view.current());
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('cancelPcPower').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  DeleteHostDialog: {
    view: new ListView(() => [
      'continueDeleteHost',
      'cancelDeleteHost'
    ]),
    up: function() {},
    down: function() {},
    left: function() {
      this.view.prev();
      focusElement('continueDeleteHost');
    },
    right: function() {
      this.view.next();
      focusElement('cancelDeleteHost');
    },
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('cancelDeleteHost').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  HostDetailsDialog: {
    view: new ListView(() => [
      'closeHostDetails'
    ]),
    // UP keeps the focus on the only button: without it nothing looked selected, while OK still pressed the button
    up: function() {},
    down: function() {
      focusElement('closeHostDetails');
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('closeHostDetails').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  MoonlightSupportDialog: {
    view: new ListView(() => [
      'closeAppSupport'
    ]),
    // UP keeps the focus on the only button: without it nothing looked selected, while OK still pressed the button
    up: function() {},
    down: function() {
      focusElement('closeAppSupport');
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('closeAppSupport').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  Settings: {
    view: new ListView(() => document.querySelector('.settings-categories').children),
    up: function() {
      // If there are more categories behind, then go to the previous category
      if (this.view.prevCategory()) {
        focusElement(this.view.current());
      } else {
        // If there are no more categories, navigate to the SettingsNav view
        Navigation.change(Views.SettingsNav);
        // Set focus on the first navigation item in SettingsNav view when transitioning from Settings view
        focusElement(Views.SettingsNav.view.current());
      }
    },
    down: function() {
      // If there are more categories after, then go to the next category
      if (this.view.nextCategory()) {
        focusElement(this.view.current());
      }
    },
    left: function() {},
    // The sections show to the right of their list: RIGHT opens the selected one like OK, and LEFT in a section goes
    // back to the list like RETURN (the left() of each section view)
    right: function() {
      this.accept();
    },
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('goBackBtn').click();
      // Navigate to the HostsNav view with the Settings button selected
      selectHostsNavButton('settingsBtn');
      Navigation.change(Views.HostsNav);
      focusElement('settingsBtn');
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
    },
    // The tiles take the focus (tabindex="-1" in index.html), which goes with the mark: a focused tile looks selected
    // as well (style.css)
    leave: function() {
      unmark(this.view.current());
      blurElement(this.view.current());
    },
  },
  SettingsNav: {
    view: new ListView(() => [
      'goBackBtn',
      'restoreDefaultsBtn'
    ]),
    up: function() {},
    down: function() {
      // Navigate to the Settings view
      Navigation.change(Views.Settings);
      // Set focus on the first navigation item in Settings view when transitioning from SettingsNav view
      focusElement(Views.Settings.view.current());
    },
    left: function() {
      this.view.prev();
      focusElement(this.view.current());
    },
    right: function() {
      this.view.next();
      focusElement(this.view.current());
    },
    accept: function() {
      const currentItem = resolveElement(this.view.current());
      if (currentItem && currentItem.id === 'goBackBtn') {
        clickElement(currentItem);
        // Navigate to the HostsNav view with the Settings button selected
        selectHostsNavButton('settingsBtn');
        Navigation.change(Views.HostsNav);
        // Set focus to the "Settings" button after navigating to the HostsNav view
        focusElement('settingsBtn');
      } else {
        clickElement(this.view.current());
      }
    },
    back: function() {
      resolveElement('goBackBtn').click();
      // Navigate to the HostsNav view with the Settings button selected
      selectHostsNavButton('settingsBtn');
      Navigation.change(Views.HostsNav);
      // Set focus to the "Settings" button after navigating to the HostsNav view
      focusElement('settingsBtn');
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  BasicSettings: {
    view: new ListView(() => [
      'optimalSettingsBtn',
      'selectResolution',
      'selectFramerate',
      'unlockAllFpsBtn',
      'selectBitrate'
    ]),
    up: function() {
      this.view.prevOption();
      focusElement(this.view.current());
    },
    down: function() {
      this.view.nextOption();
      focusElement(this.view.current());
    },
    // Back to the list of the sections, which shows to the left (Views.Settings)
    left: function() {
      this.back();
    },
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      // Remove focus from the current element before changing the view
      blurElement(this.view.current());
      // Reset the current settings view before navigating to the next settings view
      resetSettingsView();
      // Navigate to the Settings view
      Navigation.change(Views.Settings);
      // Set focus on the category item in Settings view when transitioning from BasicSettings view
      focusElement(Views.Settings.view.current());
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  SelectResolutionMenu: {
    isActive: () => isPopupMenuActive('videoResolutionMenu'),
    view: new ListView(() => 
      document.getElementById('videoResolutionMenu')
      .parentNode.children[3].children[1].children),
    up: function() {
      this.view.prevOption();
    },
    down: function() {
      this.view.nextOption();
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
      closeActiveVisibleMenu();
      setTimeout(() => focusElement('selectResolution'), 250);
    },
    back: function() {
      closePopupMenu('selectResolution');
      closeActiveVisibleMenu();
      focusElement('selectResolution');
    },
    press: function() {},
    switch: function() {},
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  SelectFramerateMenu: {
    isActive: () => isPopupMenuActive('videoFramerateMenu'),
    view: new ListView(() => 
      document.getElementById('videoFramerateMenu')
      .parentNode.children[3].children[1].children),
    up: function() {
      this.view.prevOption();
    },
    down: function() {
      this.view.nextOption();
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
      closeActiveVisibleMenu();
      setTimeout(() => focusElement('selectFramerate'), 250);
    },
    back: function() {
      closePopupMenu('selectFramerate');
      closeActiveVisibleMenu();
      focusElement('selectFramerate');
    },
    press: function() {},
    switch: function() {},
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  SelectBitrateMenu: {
    isActive: () => isPopupMenuActive('videoBitrateMenu'),
    view: new ListView(() => 
      document.getElementById('videoBitrateMenu')
      .parentNode.children[3].children[1].children),
    // UP/DOWN change the bitrate in coarse steps, so that e.g. 100 -> 250 Mbps takes 30 presses instead of 300.
    // The value is assigned directly, because the range input always clamps and snaps an assigned value.
    up: function() {
      const bitrateSlider = document.getElementById('bitrateSlider');
      bitrateSlider.value = Math.min(parseFloat(bitrateSlider.max), parseFloat(bitrateSlider.value) + BITRATE_COARSE_STEP);
      bitrateSlider.dispatchEvent(new Event('input'));
    },
    down: function() {
      const bitrateSlider = document.getElementById('bitrateSlider');
      bitrateSlider.value = Math.max(parseFloat(bitrateSlider.min), parseFloat(bitrateSlider.value) - BITRATE_COARSE_STEP);
      bitrateSlider.dispatchEvent(new Event('input'));
    },
    left: function() {
      const bitrateSlider = document.getElementById('bitrateSlider');
      bitrateSlider.stepDown();
      bitrateSlider.dispatchEvent(new Event('input'));
    },
    right: function() {
      const bitrateSlider = document.getElementById('bitrateSlider');
      bitrateSlider.stepUp();
      bitrateSlider.dispatchEvent(new Event('input'));
    },
    accept: function() {
      clickElement(this.view.current());
      closeActiveVisibleMenu();
      setTimeout(() => focusElement('selectBitrate'), 250);
    },
    back: function() {
      closePopupMenu('selectBitrate');
      closeActiveVisibleMenu();
      focusElement('selectBitrate');
    },
    press: function() {},
    switch: function() {},
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  // General (the section kept the id interfaceSettings of the UI Settings of earlier versions)
  InterfaceSettings: {
    view: new ListView(() => [
      'selectLanguage',
      'selectSortAppsList',
      'ipAddressFieldModeBtn',
      'removeAllHostsBtn'
    ]),
    up: function() {
      this.view.prevOption();
      focusElement(this.view.current());
    },
    down: function() {
      this.view.nextOption();
      focusElement(this.view.current());
    },
    // Back to the list of the sections, which shows to the left (Views.Settings)
    left: function() {
      this.back();
    },
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      // Remove focus from the current element before changing the view
      blurElement(this.view.current());
      // Reset the current settings view before navigating to the next settings view
      resetSettingsView();
      // Navigate to the Settings view
      Navigation.change(Views.Settings);
      // Set focus on the category item in Settings view when transitioning from InterfaceSettings view
      focusElement(Views.Settings.view.current());
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  SelectLanguageMenu: {
    isActive: () => isPopupMenuActive('languageMenu'),
    view: new ListView(() =>
      document.getElementById('languageMenu')
      .parentNode.children[3].children[1].children),
    up: function() {
      this.view.prevOption();
    },
    down: function() {
      this.view.nextOption();
    },
    left: function() {},
    right: function() {},
    accept: function() {
	  clickElement(this.view.current());
	  closeActiveVisibleMenu();
	  setTimeout(() => focusElement('selectLanguage'), 250);
    },
    back: function() {
      closePopupMenu('selectLanguage');
      closeActiveVisibleMenu();
      focusElement('selectLanguage');
    },
    press: function() {},
    switch: function() {},
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  InputSettings: {
    view: new ListView(() => [
      'rumbleFeedbackBtn',
      'mouseEmulationBtn',
      'buttonMappingBtn',
      'inputTestBtn',
      'selectControllerType'
    ]),
    up: function() {
      this.view.prevOption();
      focusElement(this.view.current());
    },
    down: function() {
      this.view.nextOption();
      focusElement(this.view.current());
    },
    // Back to the list of the sections, which shows to the left (Views.Settings)
    left: function() {
      this.back();
    },
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      // Remove focus from the current element before changing the view
      blurElement(this.view.current());
      // Reset the current settings view before navigating to the next settings view
      resetSettingsView();
      // Navigate to the Settings view
      Navigation.change(Views.Settings);
      // Set focus on the category item in Settings view when transitioning from InputSettings view
      focusElement(Views.Settings.view.current());
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  AudioSettings: {
    view: new ListView(() => [
      'selectAudioBackend',
      // The audio configuration only with the media player of the TV, since the Web Audio backend plays stereo
      // (isAudioConfigurationAvailable() in index.js)
      isAudioConfigurationAvailable() ? 'selectAudio' : null,
      // The surround audio quality only with 5.1 and 7.1 there (updateSurroundQualityOption() in index.js)
      isAudioConfigurationAvailable() && isSurroundAudioSelected() ? 'selectSurroundQuality' : null,
      // At most one of these settings is shown at a time, as each one belongs to a single backend,
      // and neither is shown when the audio output is disabled
      isAudioOutputDisabled() ? null : isWebAudioBackendSelected() ? 'selectAudioJitter' : 'audioSyncBtn',
      isAudioOutputDisabled() || !isWebAudioBackendSelected() ? null : 'audioClockSyncBtn',
      'playHostAudioBtn',
      'audioQosBtn'
    ].filter(Boolean)),
    up: function() {
      this.view.prevOption();
      focusElement(this.view.current());
    },
    down: function() {
      this.view.nextOption();
      focusElement(this.view.current());
    },
    // Back to the list of the sections, which shows to the left (Views.Settings)
    left: function() {
      this.back();
    },
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      // Remove focus from the current element before changing the view
      blurElement(this.view.current());
      // Reset the current settings view before navigating to the next settings view
      resetSettingsView();
      // Navigate to the Settings view
      Navigation.change(Views.Settings);
      // Set focus on the category item in Settings view when transitioning from AudioSettings view
      focusElement(Views.Settings.view.current());
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  SelectControllerTypeMenu: {
    isActive: () => isPopupMenuActive('controllerTypeMenu'),
    view: new ListView(() =>
      document.getElementById('controllerTypeMenu')
      .parentNode.children[3].children[1].children),
    up: function() {
      this.view.prevOption();
    },
    down: function() {
      this.view.nextOption();
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
      closeActiveVisibleMenu();
      setTimeout(() => focusElement('selectControllerType'), 250);
    },
    back: function() {
      closePopupMenu('selectControllerType');
      closeActiveVisibleMenu();
      focusElement('selectControllerType');
    },
    press: function() {},
    switch: function() {},
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  SelectAudioBackendMenu: {
    isActive: () => isPopupMenuActive('audioBackendMenu'),
    view: new ListView(() =>
      document.getElementById('audioBackendMenu')
      .parentNode.children[3].children[1].children),
    up: function() {
      this.view.prevOption();
    },
    down: function() {
      this.view.nextOption();
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
      closeActiveVisibleMenu();
      setTimeout(() => focusElement('selectAudioBackend'), 250);
    },
    back: function() {
      closePopupMenu('selectAudioBackend');
      closeActiveVisibleMenu();
      focusElement('selectAudioBackend');
    },
    press: function() {},
    switch: function() {},
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  SelectAudioMenu: {
    isActive: () => isPopupMenuActive('audioConfigMenu'),
    view: new ListView(() => 
      document.getElementById('audioConfigMenu')
      .parentNode.children[3].children[1].children),
    up: function() {
      this.view.prevOption();
    },
    down: function() {
      this.view.nextOption();
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
      closeActiveVisibleMenu();
      setTimeout(() => focusElement('selectAudio'), 250);
    },
    back: function() {
      closePopupMenu('selectAudio');
      closeActiveVisibleMenu();
      focusElement('selectAudio');
    },
    press: function() {},
    switch: function() {},
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  SelectSurroundQualityMenu: {
    isActive: () => isPopupMenuActive('surroundQualityMenu'),
    view: new ListView(() =>
      document.getElementById('surroundQualityMenu')
      .parentNode.children[3].children[1].children),
    up: function() {
      this.view.prevOption();
    },
    down: function() {
      this.view.nextOption();
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
      closeActiveVisibleMenu();
      setTimeout(() => focusElement('selectSurroundQuality'), 250);
    },
    back: function() {
      closePopupMenu('selectSurroundQuality');
      closeActiveVisibleMenu();
      focusElement('selectSurroundQuality');
    },
    press: function() {},
    switch: function() {},
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  SelectAudioJitterMenu: {
    isActive: () => isPopupMenuActive('audioJitterMenu'),
    view: new ListView(() =>
      document.getElementById('audioJitterMenu')
      .parentNode.children[3].children[1].children),
    up: function() {},
    down: function() {},
    left: function() {
      const jitterSlider = document.getElementById('jitterSlider');
      jitterSlider.stepDown();
      jitterSlider.dispatchEvent(new Event('input'));
    },
    right: function() {
      const jitterSlider = document.getElementById('jitterSlider');
      jitterSlider.stepUp();
      jitterSlider.dispatchEvent(new Event('input'));
    },
    accept: function() {
      clickElement(this.view.current());
      closeActiveVisibleMenu();
      setTimeout(() => focusElement('selectAudioJitter'), 250);
    },
    back: function() {
      closePopupMenu('selectAudioJitter');
      closeActiveVisibleMenu();
      focusElement('selectAudioJitter');
    },
    press: function() {},
    switch: function() {},
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  VideoSettings: {
    view: new ListView(() => [
      'selectCodec',
      'hdrModeBtn',
      'framePacingBtn',
      'gameModeBtn',
      'videoQosBtn'
    ]),
    up: function() {
      this.view.prevOption();
      focusElement(this.view.current());
    },
    down: function() {
      this.view.nextOption();
      focusElement(this.view.current());
    },
    // Back to the list of the sections, which shows to the left (Views.Settings)
    left: function() {
      this.back();
    },
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      // Remove focus from the current element before changing the view
      blurElement(this.view.current());
      // Reset the current settings view before navigating to the next settings view
      resetSettingsView();
      // Navigate to the Settings view
      Navigation.change(Views.Settings);
      // Set focus on the category item in Settings view when transitioning from VideoSettings view
      focusElement(Views.Settings.view.current());
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  SelectCodecMenu: {
    isActive: () => isPopupMenuActive('videoCodecMenu'),
    view: new ListView(() => 
      document.getElementById('videoCodecMenu')
      .parentNode.children[3].children[1].children),
    up: function() {
      this.view.prevOption();
    },
    down: function() {
      this.view.nextOption();
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
      closeActiveVisibleMenu();
      setTimeout(() => focusElement('selectCodec'), 250);
    },
    back: function() {
      closePopupMenu('selectCodec');
      closeActiveVisibleMenu();
      focusElement('selectCodec');
    },
    press: function() {},
    switch: function() {},
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  SelectPerformanceStatsMenu: {
    isActive: () => isPopupMenuActive('performanceStatsMenu'),
    view: new ListView(() =>
      document.getElementById('performanceStatsMenu')
      .parentNode.children[3].children[1].children),
    up: function() {
      this.view.prevOption();
    },
    down: function() {
      this.view.nextOption();
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
      closeActiveVisibleMenu();
      setTimeout(() => focusElement('selectPerformanceStats'), 250);
    },
    back: function() {
      closePopupMenu('selectPerformanceStats');
      closeActiveVisibleMenu();
      focusElement('selectPerformanceStats');
    },
    press: function() {},
    switch: function() {},
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  SelectStatsPositionMenu: {
    isActive: () => isPopupMenuActive('statsPositionMenu'),
    view: new ListView(() =>
      document.getElementById('statsPositionMenu')
      .parentNode.children[3].children[1].children),
    up: function() {
      this.view.prevOption();
    },
    down: function() {
      this.view.nextOption();
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
      closeActiveVisibleMenu();
      setTimeout(() => focusElement('selectStatsPosition'), 250);
    },
    back: function() {
      closePopupMenu('selectStatsPosition');
      closeActiveVisibleMenu();
      focusElement('selectStatsPosition');
    },
    press: function() {},
    switch: function() {},
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  SelectSortAppsListMenu: {
    isActive: () => isPopupMenuActive('sortAppsListMenu'),
    view: new ListView(() =>
      document.getElementById('sortAppsListMenu')
      .parentNode.children[3].children[1].children),
    up: function() {
      this.view.prevOption();
    },
    down: function() {
      this.view.nextOption();
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
      closeActiveVisibleMenu();
      setTimeout(() => focusElement('selectSortAppsList'), 250);
    },
    back: function() {
      closePopupMenu('selectSortAppsList');
      closeActiveVisibleMenu();
      focusElement('selectSortAppsList');
    },
    press: function() {},
    switch: function() {},
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  AdvancedSettings: {
    view: new ListView(() => [
      'optimizeGamesBtn',
      'fullRangeBtn',
      'disableWarningsBtn',
      'selectPerformanceStats',
      'selectStatsPosition',
      // The Experimental block, whose decryption of the audio doesn't apply when the audio output is disabled
      'refFrameInvalidationBtn',
      'hdrMetadataBtn',
      'alignThreadClocksBtn',
      isAudioOutputDisabled() ? null : 'decryptHostAudioBtn'
    ].filter(Boolean)),
    up: function() {
      this.view.prevOption();
      focusElement(this.view.current());
    },
    down: function() {
      this.view.nextOption();
      focusElement(this.view.current());
    },
    // Back to the list of the sections, which shows to the left (Views.Settings)
    left: function() {
      this.back();
    },
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      // Remove focus from the current element before changing the view
      blurElement(this.view.current());
      // Reset the current settings view before navigating to the next settings view
      resetSettingsView();
      // Navigate to the Settings view
      Navigation.change(Views.Settings);
      // Set focus on the category item in Settings view when transitioning from AdvancedSettings view
      focusElement(Views.Settings.view.current());
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  AboutSettings: {
    view: new ListView(() => [
      'systemInfoBtn',
      'diagnosticLogBtn',
      'navigationGuideBtn',
      'checkUpdatesBtn',
      'restartAppBtn'
    ]),
    up: function() {
      // System information first scrolls its own lines when they don't fit
      if (scrollSystemInfo(this.view.current(), -1)) {
        return;
      }
      this.view.prevOption();
      focusElement(this.view.current());
    },
    down: function() {
      if (scrollSystemInfo(this.view.current(), 1)) {
        return;
      }
      this.view.nextOption();
      focusElement(this.view.current());
    },
    // Back to the list of the sections, which shows to the left (Views.Settings)
    left: function() {
      this.back();
    },
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      // Remove focus from the current element before changing the view
      blurElement(this.view.current());
      // Reset the current settings view before navigating to the next settings view
      resetSettingsView();
      // Navigate to the Settings view
      Navigation.change(Views.Settings);
      // Set focus on the category item in Settings view when transitioning from AboutSettings view
      focusElement(Views.Settings.view.current());
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  DiagnosticLogDialog: {
    // The diagnostic log (diagnostics.js): UP and DOWN scroll it, OK and RETURN close it
    view: new ListView(() => ['closeDiagnosticLog']),
    up: function() {
      scrollDiagnosticLog(-1);
    },
    down: function() {
      scrollDiagnosticLog(1);
    },
    left: function() {},
    right: function() {},
    accept: function() {
      closeDiagnosticLog();
    },
    back: function() {
      closeDiagnosticLog();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  InputTestDialog: {
    // The input test (input_test.js) takes every key itself, so that each one shows, and leaves with RETURN or a hold of B;
    // the gamepad input of the menus does nothing here, so that every button can be tested
    view: new ListView(() => []),
    up: function() {},
    down: function() {},
    left: function() {},
    right: function() {},
    accept: function() {},
    back: function() {},
    press: function() {},
    switch: function() {},
    enter: function() {},
    leave: function() {},
  },
  NavigationGuideDialog: {
    view: new ListView(() => [
      'closeNavGuide'
    ]),
    // UP keeps the focus on the only button: without it nothing looked selected, while OK still pressed the button
    up: function() {},
    down: function() {
      focusElement('closeNavGuide');
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('closeNavGuide').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  UpdateMoonlightDialog: {
    view: new ListView(() => [
      'closeUpdateApp'
    ]),
    // UP keeps the focus on the only button: without it nothing looked selected, while OK still pressed the button
    up: function() {},
    down: function() {
      focusElement('closeUpdateApp');
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('closeUpdateApp').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  RestoreDefaultsDialog: {
    view: new ListView(() => [
      'continueRestoreDefaults',
      'cancelRestoreDefaults'
    ]),
    up: function() {},
    down: function() {},
    left: function() {
      this.view.prev();
      focusElement('continueRestoreDefaults');
    },
    right: function() {
      this.view.next();
      focusElement('cancelRestoreDefaults');
    },
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('cancelRestoreDefaults').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  Apps: {
    view: new ListView(() => document.getElementById('game-grid').children),
    up: function() {
      // If there are more rows behind, then go to the previous row
      if (this.view.prevCardRow(6)) {
        focusElement(this.view.current());
      } else {
        // If there are no more rows, navigate to the AppsNav view
        Navigation.change(Views.AppsNav);
        // Set focus on the first navigation item in AppsNav view when transitioning from Apps view
        focusElement(Views.AppsNav.view.current());
      }
    },
    down: function() {
      // If there are more rows after, then go to the next row
      if (this.view.nextCardRow(6)) {
        focusElement(this.view.current());
      }
    },
    left: function() {
      this.view.prevCard(6);
      focusElement(this.view.current());
    },
    right: function() {
      this.view.nextCard(6);
      focusElement(this.view.current());
    },
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('goBackBtn').click();
    },
    press: function() {
      // Not while a session of the menu of a PC prepares its stream to shut it down or restart it, whose start the app
      // menu could replace (startPcPowerSession() in index.js); OK starts nothing meanwhile either (startGame())
      if (typeof isPcPowerSessionStarting === 'function' && isPcPowerSessionStarting()) {
        return;
      }
      // Open the menu of the current app (CH+ or Play/Pause on the remote, Select on a gamepad)
      openAppMenu(resolveElement(this.view.current()));
    },
    switch: function() {
      this.view.currentCardRow(6);
    },
    // The view is entered before showApps() built the tiles of the host (hostChosen() in index.js), so there may be
    // nothing to mark yet: the view is entered again once the grid shows
    enter: function() {
      const current = this.view.current();
      if (current) {
        mark(current);
      }
    },
    leave: function() {
      const current = this.view.current();
      if (current) {
        unmark(current);
      }
    },
  },
  AppsNav: {
    // The quit button shows only while an app runs on the host (updateQuitRunningAppButton() in index.js)
    view: new ListView(() => [
      'goBackBtn',
      $('#quitRunningAppBtn').css('display') !== 'none' ? 'quitRunningAppBtn' : null
    ].filter(Boolean)),
    up: function() {},
    down: function() {
      // Navigate to the Apps view
      Navigation.change(Views.Apps);
      // Set focus on the first navigation item in Apps view when transitioning from AppsNav view
      focusElement(Views.Apps.view.current());
    },
    left: function() {
      this.view.prev();
      focusElement(this.view.current());
    },
    right: function() {
      this.view.next();
      focusElement(this.view.current());
    },
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('goBackBtn').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
    },
  },
  AppMenu: {
    // The entries of the app menu that show for the app (menus.js)
    view: new ListView(() => getOverlayMenuItems('appMenu')),
    up: function() {
      this.view.prevOption();
      focusElement(this.view.current());
    },
    down: function() {
      this.view.nextOption();
      focusElement(this.view.current());
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      closeAppMenu();
    },
    press: function() {
      // The key that opened the menu closes it again
      closeAppMenu();
    },
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      focusElement(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
      blurElement(this.view.current());
    },
  },
  ButtonMappingMenu: {
    // The rows of the button mapping (button_mapping.js): LEFT and RIGHT choose the controller in its row and the button
    // that a button presses in the others
    view: new ListView(() => getOverlayMenuItems('buttonMappingPanel')),
    up: function() {
      this.view.prevOption();
      focusElement(this.view.current());
      keepMappingFocusInView(this.view.current());
    },
    down: function() {
      this.view.nextOption();
      focusElement(this.view.current());
      keepMappingFocusInView(this.view.current());
    },
    left: function() {
      ButtonMappingMenu.step(resolveElement(this.view.current()), -1);
    },
    right: function() {
      ButtonMappingMenu.step(resolveElement(this.view.current()), 1);
    },
    accept: function() {
      const id = elementId(this.view.current());
      if (id === 'buttonMappingSelect' || /^buttonMappingRow/.test(id)) {
        // OK on a row steps it forward too, for a remote or gamepad that the menus reach with OK only
        ButtonMappingMenu.step(resolveElement(this.view.current()), 1);
      } else {
        clickElement(this.view.current());
      }
    },
    back: function() {
      ButtonMappingMenu.close();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      focusElement(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
      blurElement(this.view.current());
    },
  },
  ButtonCalibration: {
    // The calibration of the sticks (button_mapping.js): the sticks are moved during it, so they don't move the focus
    view: new ListView(() => ['buttonCalibrationContinue', 'buttonCalibrationCancel']),
    up: function() {},
    down: function() {},
    left: function() {},
    right: function() {},
    accept: function() {
      ButtonMappingMenu.continueCalibration();
    },
    back: function() {
      ButtonMappingMenu.cancelCalibration();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      focusElement(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
      blurElement(this.view.current());
    },
  },
  StreamMenu: {
    // The entries of the Stream Menu that show (menus.js). Back closes it and resumes the stream, LEFT and RIGHT change
    // the bitrate of the bitrate entry and set the quality of the surround quality entry (LEFT Efficient, RIGHT High,
    // so that a held key stays at its end), and RIGHT opens the panel of 'Shortcuts…' and 'Function keys…' as OK does,
    // like the arrow they show (not the power question, which has none). UP and DOWN stop at the first and the last
    // entry instead of wrapping around like the other menus: the menu opens on Resume, and the last entries ask to quit
    // the app on the PC and to shut it down, so one UP too many must not select them.
    view: new ListView(() => getOverlayMenuItems('streamMenu')),
    up: function() {
      this.view.prev();
      focusElement(this.view.current());
    },
    down: function() {
      this.view.next();
      focusElement(this.view.current());
    },
    left: function() {
      if (elementId(this.view.current()) === 'streamMenuBitrate') {
        changeStreamMenuBitrate(-1);
      } else if (elementId(this.view.current()) === 'streamMenuSurround') {
        changeStreamMenuSurround(-1);
      }
    },
    right: function() {
      const id = elementId(this.view.current());
      if (id === 'streamMenuBitrate') {
        changeStreamMenuBitrate(1);
      } else if (id === 'streamMenuSurround') {
        changeStreamMenuSurround(1);
      } else if (id === 'streamMenuShortcuts' || id === 'streamMenuFKeys') {
        clickElement(this.view.current());
      }
    },
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      closeStreamMenu(true);
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      focusElement(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
      blurElement(this.view.current());
    },
  },
  StreamShortcuts: {
    // The panel of 'Shortcuts…' in the Stream Menu (menus.js): the key combinations for the PC. UP and DOWN stop at the
    // ends, OK sends the keys and resumes the stream, and back returns to the entries of the Stream Menu, on
    // 'Shortcuts…'.
    view: new ListView(() => getOverlayMenuItems('streamShortcutsPanel')),
    up: function() {
      this.view.prev();
      focusElement(this.view.current());
    },
    down: function() {
      this.view.next();
      focusElement(this.view.current());
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      closeStreamMenuPanel();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      focusElement(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
      blurElement(this.view.current());
    },
  },
  StreamFKeys: {
    // The panel of 'Function keys…' in the Stream Menu (menus.js): F1 to F12 in rows of 4 (STREAM_FUNCTION_KEY_COLUMNS).
    // LEFT and RIGHT step by one key and go on into the row before or after it, UP and DOWN step by a row, and nothing
    // wraps: F1, F12 and the top and bottom rows are the ends (ListView.select() ignores a key beyond them). It always
    // opens on F1. OK sends the key and resumes the stream, and back returns to the entries of the Stream Menu, on
    // 'Function keys…'.
    view: new ListView(() => getOverlayMenuItems('streamFKeysPanel')),
    up: function() {
      this.view.select(this.view.index - STREAM_FUNCTION_KEY_COLUMNS);
      focusElement(this.view.current());
    },
    down: function() {
      this.view.select(this.view.index + STREAM_FUNCTION_KEY_COLUMNS);
      focusElement(this.view.current());
    },
    left: function() {
      this.view.select(this.view.index - 1);
      focusElement(this.view.current());
    },
    right: function() {
      this.view.select(this.view.index + 1);
      focusElement(this.view.current());
    },
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      closeStreamMenuPanel();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      focusElement(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
      blurElement(this.view.current());
    },
  },
  StreamPower: {
    // The question 'Shut down or restart the PC?' of the Stream Menu (menus.js): Cancel, Restart the PC, Shut down the
    // PC. It opens on Cancel, OK is ignored for a moment after it opened (Navigation.guardAccept()), and UP and DOWN stop
    // at the ends, so that neither a double OK nor a held key confirms it. Back and Cancel return to the entries of the
    // Stream Menu, on 'Shut down or restart the PC…'.
    view: new ListView(() => getOverlayMenuItems('streamPowerPanel')),
    up: function() {
      this.view.prev();
      focusElement(this.view.current());
    },
    down: function() {
      this.view.next();
      focusElement(this.view.current());
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      closeStreamMenuPanel();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      focusElement(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
      blurElement(this.view.current());
    },
  },
  StreamQuit: {
    // The question 'Quit app on the PC' of the Stream Menu (menus.js): Cancel and Quit app on the PC, like the question
    // of the app list. It opens on Cancel, OK is ignored for a moment after it opened (Navigation.guardAccept()), and UP
    // and DOWN stop at the ends. Back and Cancel return to the entries of the Stream Menu, on 'Quit app on the PC'.
    view: new ListView(() => getOverlayMenuItems('streamQuitPanel')),
    up: function() {
      this.view.prev();
      focusElement(this.view.current());
    },
    down: function() {
      this.view.next();
      focusElement(this.view.current());
    },
    left: function() {},
    right: function() {},
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      closeStreamMenuPanel();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      focusElement(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
      blurElement(this.view.current());
    },
  },
  StreamText: {
    // The text panel of 'Type text…' in the Stream Menu (menus.js): the field, Send and Cancel. OK on the field opens the
    // keyboard of the TV for it; while it takes the text, the field gets the keys (handleStreamTextKey()). Back returns
    // to the entries of the Stream Menu.
    view: new ListView(() => ['streamTextInput', 'streamTextSend', 'streamTextCancel']),
    up: function() {
      selectStreamTextItem(Math.max(0, this.view.index - 1));
    },
    down: function() {
      selectStreamTextItem(Math.min(2, this.view.index + 1));
    },
    left: function() {},
    right: function() {},
    accept: function() {
      if (this.view.index === 0) {
        startStreamTextEditing();
      } else {
        clickElement(this.view.current());
      }
    },
    back: function() {
      cancelStreamText();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      focusElement(this.view.current());
    },
    leave: function() {
      unmark(this.view.current());
      blurElement(this.view.current());
    },
  },
  QuitAppDialog: {
    view: new ListView(() => [
      'continueQuitApp',
      'cancelQuitApp'
    ]),
    up: function() {},
    down: function() {},
    left: function() {
      this.view.prev();
      focusElement('continueQuitApp');
    },
    right: function() {
      this.view.next();
      focusElement('cancelQuitApp');
    },
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('cancelQuitApp').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  WarningDialog: {
    view: new ListView(() => {
      // Dynamically return the visible buttons
      var buttons = [];
      if ($('#continueWarning').is(':visible')) {
        buttons.push('continueWarning');
      }
      if ($('#closeWarning').is(':visible')) {
        buttons.push('closeWarning');
      }
      return buttons;
    }),
    up: function() {},
    down: function() {},
    left: function() {
      if ($('#continueWarning').is(':visible') && $('#closeWarning').is(':visible')) {
        this.view.prev();
        focusElement(this.view.current());
      }
    },
    right: function() {
      if ($('#continueWarning').is(':visible') && $('#closeWarning').is(':visible')) {
        this.view.next();
        focusElement(this.view.current());
      }
    },
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('closeWarning').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      // Open on the button that the dialog selected before it pushed this view with its buttons shown (index.js): Close,
      // the only button of a warning, Continue of the Wake-on-LAN warning, or Cancel of the optimal settings dialog
      // (pushConfirmationView()), so that the mark and the focus are on the button that OK presses
      if (!this.view.current()) {
        this.view.index = 0;
      }
      mark(this.view.current());
      // Focus it once the dialog shows, unless a quick second OK closed the dialog meanwhile: its buttons are hidden
      // then, and focusing nothing would take the focus from the view below
      setTimeout(() => {
        const current = this.view.current();
        if (current) {
          focusElement(current);
        }
      }, 100);
    },
    leave: function() {
      // The dialog closes before its view leaves, so its hidden buttons are no longer in the list of the view: unmark
      // both, so that no mark stays for the next dialog
      unmark('continueWarning');
      unmark('closeWarning');
      setTimeout(() => {
        blurElement('continueWarning');
        blurElement('closeWarning');
      }, 100);
    },
  },
  RestartMoonlightDialog: {
    view: new ListView(() => [
      'continueRestartApp',
      'cancelRestartApp'
    ]),
    up: function() {},
    down: function() {},
    left: function() {
      this.view.prev();
      focusElement('continueRestartApp');
    },
    right: function() {
      this.view.next();
      focusElement('cancelRestartApp');
    },
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('cancelRestartApp').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
  ExitMoonlightDialog: {
    view: new ListView(() => [
      'continueExitApp',
      'cancelExitApp'
    ]),
    up: function() {},
    down: function() {},
    left: function() {
      this.view.prev();
      focusElement('continueExitApp');
    },
    right: function() {
      this.view.next();
      focusElement('cancelExitApp');
    },
    accept: function() {
      clickElement(this.view.current());
    },
    back: function() {
      resolveElement('cancelExitApp').click();
    },
    press: function() {},
    switch: function() {
      focusElement(this.view.current());
    },
    enter: function() {
      mark(this.view.current());
      setTimeout(() => focusElement(this.view.current()), 100);
    },
    leave: function() {
      unmark(this.view.current());
      setTimeout(() => blurElement(this.view.current()), 100);
    },
  },
};

// How long OK is ignored after a view opened that asked for it (guardAccept()): a drop-down of the settings, which the
// second press of a double OK or A would otherwise answer at once with the option under the selection, and the restart
// question that follows Restore Defaults and the Wake PC dialog. Until then the options of a drop-down may not show yet,
// either. A key that moves the selection ends it early.
const ACCEPT_GUARD_MS = 300;

const Navigation = (function() {
  let hasFocus = false;

  function loseFocus() {
    if (hasFocus) {
      hasFocus = false;
      Stack.get().leave();
    }
  }

  function focus() {
    if (!hasFocus) {
      hasFocus = true;
      Stack.get().enter();
    }
  }

  function runOp(name) {
    return () => {
      if (!State.isRunning()) {
        return;
      }

      let view = Stack.get();
      const isGuarded = view.acceptGuardUntil !== undefined && performance.now() < view.acceptGuardUntil;
      if (!isGuarded && view.isActive && !view.isActive()) {
        // The view of a drop-down of the settings whose options no longer show, since something else than its keys
        // closed it (a click beside it): the view goes as well, and the key acts on the row below. Otherwise every key
        // stayed in the hidden drop-down, where OK chose an option unseen. Right after it opened, its options don't
        // show yet (the menu shows them with the next frame), so the view stays.
        Stack.pop();
        view = Stack.get();
      }

      if (!hasFocus) {
        focus();
        return;
      }

      // The view only just opened: OK is the second press of the one that opened it, not an answer. A key that moves the
      // selection in between shows a choice, so OK counts again from then on (a double press has no key in between); the
      // view still counts as just opened for the check of its options above.
      if (isGuarded && name === 'accept' && !view.acceptGuardEnded) {
        return;
      }
      if (isGuarded && (name === 'up' || name === 'down' || name === 'left' || name === 'right')) {
        view.acceptGuardEnded = true;
      }
      if (view[name]) {
        view[name]();
      }
    };
  }

  // Ignore OK in a view for ACCEPT_GUARD_MS from now on, for a view that is about to open
  function guardAccept(view) {
    view.acceptGuardUntil = performance.now() + ACCEPT_GUARD_MS;
    view.acceptGuardEnded = false;
  }

  const Stack = (function() {
    const viewStack = [];

    function get() {
      return viewStack[viewStack.length - 1];
    }

    function push(view, hostname) {
      // A view that is already on top stays there once: a second press that opens the same menu or dialog again (two
      // CH+ on a host, two OK on Check for updates) otherwise left a second copy of it, which swallowed the keys after
      // the first Close
      if (get() === view) {
        return;
      }
      // A dialog that opens while a drop-down of the settings is open (e.g. the answer of a check for updates) closes
      // the drop-down first, with its view, or takes the view of one that something else closed already
      if (get() && get().isActive && !closeActiveVisibleMenu()) {
        pop();
      }
      if (get()) {
        get().leave();
      }
      if (hostname !== undefined) {
        view.hostname = hostname;
      }
      viewStack.push(view);
      get().enter();
    }

    function change(view) {
      get().leave();
      viewStack[viewStack.length - 1] = view;
      get().enter();
    }

    function pop() {
      if (viewStack.length > 1) {
        get().leave();
        viewStack.pop();
        get().enter();
      }
    }

    return {
      get,
      push,
      change,
      pop
    };
  })();

  const State = (function() {
    let running = false;

    function start() {
      if (!running) {
        running = true;
        window.addEventListener('mousemove', loseFocus);
      }
    }

    function stop() {
      if (running) {
        running = false;
        window.removeEventListener('mousemove', loseFocus);
      }
    }

    function isRunning() {
      return running;
    }

    return {
      start,
      stop,
      isRunning
    };
  })();

  return {
    up: runOp('up'),
    down: runOp('down'),
    left: runOp('left'),
    right: runOp('right'),
    accept: runOp('accept'),
    back: runOp('back'),
    press: runOp('press'),
    switch: runOp('switch'),
    push: Stack.push,
    change: Stack.change,
    pop: Stack.pop,
    // Whether the view has the keys (the top of the stack), e.g. for showApps() in index.js; it changes nothing
    isCurrent: (view) => Stack.get() === view,
    start: State.start,
    stop: State.stop,
    guardAccept,
  };
})();
