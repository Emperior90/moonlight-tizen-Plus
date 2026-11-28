// Stand-in for the WebAssembly module (moonlight-wasm.js), so that the UI loads in a desktop browser without the
// native build. common.js creates the `Module` object and loads this script; the functions below answer like the
// real module does for a successful call, and every call is recorded in `window.__wasmCalls` for the tests.
(function() {
  'use strict';
  var ok = function(ret) {
    return { type: 'resolve', ret: ret === undefined ? null : ret };
  };
  var record = function(name, args) {
    window.__wasmCalls.push({ name: name, args: Array.prototype.slice.call(args) });
  };
  window.__wasmCalls = [];
  window.__startStreamArgs = null;
  window.__nextStreamOptions = null;
  // The level of the performance statistics: startStream() takes it (its 29th argument), and toggleStats() steps it Off,
  // Compact, Full, Off and reports the new level at once, like TogglePerformanceStats() of the module
  // (wasm/compact_stats.hpp). The figures that the module sends for a level are up to the tests.
  var statsLevel = 0;
  // The channels of the audio stream (getAudioChannelCount() of wasm/main.cpp): those of the audio configuration of the
  // start request, as a host that offers them sends them, and 0 with the audio output disabled. A test sets
  // window.__audioChannels for a host that offers fewer.
  var audioChannels = 0;

  Module.makeCert = function() {
    record('makeCert', arguments);
    return ok({ cert: 'TEST-CERT', privateKey: 'TEST-KEY' });
  };
  Module.httpInit = function() {
    record('httpInit', arguments);
    return ok();
  };
  Module.startStream = function() {
    record('startStream', arguments);
    window.__startStreamArgs = Array.prototype.slice.call(arguments);
    statsLevel = [0, 1, 2].indexOf(arguments[28]) >= 0 ? arguments[28] : 0;
    audioChannels = arguments[17] === 'Disabled' ? 0 : ({ '51Surround': 6, '71Surround': 8 })[arguments[18]] || 2;
    return ok();
  };
  // The two settings of the next start that its 34 arguments leave out (setNextStreamOptions() of wasm/main.cpp):
  // 'Prioritize picture on Wi-Fi' and 'Align thread clocks', which startGame() sends right before each start request
  Module.setNextStreamOptions = function() {
    record('setNextStreamOptions', arguments);
    window.__nextStreamOptions = Array.prototype.slice.call(arguments);
  };
  // A query like the overlay reads it, so it isn't recorded with the calls
  Module.getAudioChannelCount = function() {
    return typeof window.__audioChannels === 'number' ? window.__audioChannels : audioChannels;
  };
  Module.stopStream = function() {
    record('stopStream', arguments);
    return ok();
  };
  Module.cancelRequest = function() {
    record('cancelRequest', arguments);
    return ok();
  };
  // HTTP requests to hosts never answer, which the UI treats like an unreachable host after its timeout
  Module.openUrl = function() {
    record('openUrl', arguments);
  };
  Module.toggleStats = function() {
    record('toggleStats', arguments);
    statsLevel = (statsLevel + 1) % 3;
    handleMessage('StatLevelMsg: ' + statsLevel);
  };
  Module.setStreamMenuOpen = function() {
    record('setStreamMenuOpen', arguments);
  };
  Module.setStreamPageHidden = function() {
    record('setStreamPageHidden', arguments);
  };
  Module.toggleMouseEmulation = function() {
    record('toggleMouseEmulation', arguments);
  };
  // 'Refresh picture' of the Stream Menu: the module asks the host for a keyframe and answers true during a stream
  // (requestIdrFrame() of wasm/main.cpp)
  Module.requestIdrFrame = function() {
    record('requestIdrFrame', arguments);
    return true;
  };
  Module.sendKeyboardEvent = function() {
    record('sendKeyboardEvent', arguments);
  };
  // A text typed on the TV is queued for the host, like the module answers during a stream (kTextInputOk of
  // wasm/text_input.hpp)
  Module.sendText = function() {
    record('sendText', arguments);
    return 0;
  };
  // The lines of the native diagnostic log since the last call (takeDiagnosticLog() of wasm/main.cpp), one per line as
  // '<time>\t<text>': those that a test puts into window.__nativeLog
  window.__nativeLog = '';
  Module.takeDiagnosticLog = function() {
    var lines = window.__nativeLog;
    window.__nativeLog = '';
    return lines;
  };
  Module.stun = function() {
    record('stun', arguments);
  };
  Module.pair = function() {
    record('pair', arguments);
  };
  Module.wakeOnLan = function() {
    record('wakeOnLan', arguments);
  };

  // Embind on the TV throws when a function of the module gets another number of arguments than its C++ function
  // takes. The harness reads those numbers from the bindings in wasm/*.cpp (tests/lib/embind-arity.js) into
  // window.__embindArity; each function then checks the count of a call, also one that a test or a mock of a host put
  // in later (Module.openUrl = ...), logs the error with console.error, which fails the test (browser/harness.js), and
  // throws it like Embind. A function that a test reads first and calls from its own keeps its own check.
  var arity = window.__embindArity;
  var checkedCall = function(name, implementation) {
    if (typeof implementation !== 'function') {
      return implementation;
    }
    return function() {
      if (arguments.length !== arity[name]) {
        var message = 'function ' + name + ' called with ' + arguments.length + ' arguments, expected ' + arity[name] + ' args!';
        console.error('BindingError: ' + message);
        var error = new Error(message);
        error.name = 'BindingError';
        throw error;
      }
      return implementation.apply(this, arguments);
    };
  };
  if (arity) {
    Object.keys(arity).forEach(function(name) {
      if (typeof Module[name] !== 'function') {
        throw new Error('The stub of the module has no function ' + name + ', which the module binds');
      }
      var current = checkedCall(name, Module[name]);
      Object.defineProperty(Module, name, {
        configurable: true,
        enumerable: true,
        get: function() {
          return current;
        },
        set: function(value) {
          current = checkedCall(name, value);
        },
      });
    });
  }

  // The real runtime calls this once the module is compiled and its threads are ready, which the simulated TV can delay
  // (wasmStartMs, see tv-mock.js)
  var startMs = window.__tvMock && isFinite(window.__tvMock.config.wasmStartMs) ? window.__tvMock.config.wasmStartMs : 50;
  setTimeout(function() {
    Module.onRuntimeInitialized();
  }, startMs);
})();
