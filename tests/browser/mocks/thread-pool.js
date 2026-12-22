// The threads of the real WebAssembly module as far as the page sees them (fillThreadPool() in wasm/platform/index.js),
// appended to the stub of the module with the option `moduleScripts: ['thread-pool.js']`: the global `PThread` of the
// runtime of Samsung's Emscripten SDK with the two workers that the module starts with, one of which runs the requests
// to the hosts. allocateUnusedWorkers() lists a new worker as free at once and calls back when it is loaded, as the
// runtime does. window.__threads.finish(count) lets the oldest loading workers finish loading; without a count, all of
// them and those that load after them. `most` is the largest number that loaded at the same time, `early` the number
// that began to load before the hosts showed.
var PThread = (function() {
  'use strict';
  var threads = window.__threads = {
    created: 0,
    loading: [],
    most: 0,
    early: 0,
    finish: function(count) {
      for (var left = count === undefined ? Infinity : count; left > 0 && threads.loading.length > 0; left--) {
        threads.loading.shift()();
      }
    },
  };
  var runtime = {
    unusedWorkers: [{ loaded: true }],
    runningWorkers: [{ loaded: true }],
    allocateUnusedWorkers: function(count, onLoaded) {
      for (var i = 0; i < count; i++) {
        (function(worker) {
          threads.created++;
          threads.early += isStartupUiShown ? 0 : 1;
          threads.loading.push(function() {
            worker.loaded = true;
            onLoaded();
          });
          threads.most = Math.max(threads.most, threads.loading.length);
          runtime.unusedWorkers.push(worker);
        })({ loaded: false });
      }
    },
  };
  return runtime;
})();
