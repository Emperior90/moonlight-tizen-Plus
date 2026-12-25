// Runs a worker script of the app in a thread of Node, with real sockets in place of those of the TV
'use strict';
const { parentPort, workerData } = require('worker_threads');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { web, addon, script, tv } = workerData;

const sockets = require(addon), Memory = WebAssembly.Memory;
const attach = memory => (sockets.attach(new Uint8Array(memory.buffer)), memory);
WebAssembly.Memory = function (options) {
  return attach(new Memory(options));
};
global.self = global;
global.onmessage = null;
global.tizentvwasm = { SocketsHostBindings: Object.assign({}, sockets) };
if (tv) require(tv)(global.tizentvwasm, workerData.more);
global.postMessage = (message, transfer) => parentPort.postMessage(message, transfer);
global.importScripts = (...names) => names.forEach(name => vm.runInThisContext(fs.readFileSync(path.join(web, name), 'utf8'), { filename: name }));
global.close = () => process.exit(0);
importScripts(script);
parentPort.on('message', data => {
  if (data.memory) attach(data.memory);
  global.onmessage({ data });
});
