const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { setImmediate: flush } = require("node:timers/promises");

const source = fs.readFileSync(path.join(__dirname, "..", "content.js"), "utf8");

for (const delivery of ["synchronous throw", "rejected promise"]) {
  test(`content cleanup handles an invalidated context delivered as a ${delivery}`, async () => {
    let invalidated = false;
    let mounts = 0;
    let removals = 0;
    const timers = new Set();
    const windowEvents = new Map();
    const documentEvents = new Map();
    const chromeListeners = new Set();
    const context = vm.createContext({
      performance, crypto,
      chrome: {
        runtime: {
          id: "fixture",
          sendMessage() {
            if (!invalidated) return Promise.resolve({ phase: "connected", overlay: true });
            const error = new Error("Extension context invalidated.");
            if (delivery === "synchronous throw") throw error;
            return Promise.reject(error);
          },
          onMessage: {
            addListener(listener) { chromeListeners.add(listener); },
            removeListener(listener) {
              chromeListeners.delete(listener);
              if (invalidated) throw new Error("Extension context invalidated.");
            }
          }
        }
      },
      window: {
        addEventListener(name, callback) { windowEvents.set(name, callback); },
        removeEventListener(name) { windowEvents.delete(name); }
      },
      document: {
        hidden: false,
        addEventListener(name, callback) { documentEvents.set(name, callback); },
        removeEventListener(name) { documentEvents.delete(name); }
      },
      setInterval(callback) { timers.add(callback); return callback; },
      clearInterval(callback) { timers.delete(callback); },
      mountMemRelayShortcut() {
        mounts++;
        return { isConnected: true, remove() { removals++; this.isConnected = false; } };
      }
    });

    vm.runInContext(source, context);
    vm.runInContext(source, context);
    await flush();
    assert.equal(mounts, 1);
    assert.equal(timers.size, 1);
    assert.equal(chromeListeners.size, 1);

    invalidated = true;
    await windowEvents.get("focus")();
    assert.equal(removals, 1);
    assert.equal(timers.size, 0);
    assert.equal(chromeListeners.size, 0);
    assert.equal(windowEvents.size, 0);
    assert.equal(documentEvents.size, 0);

    invalidated = false;
    vm.runInContext(source, context);
    await flush();
    assert.equal(mounts, 2);
    assert.equal(timers.size, 1);
  });
}
