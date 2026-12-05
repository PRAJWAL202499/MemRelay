import { authState, cachedAuth, checkWebsiteTab, startAuth } from "./auth.js";
import { cancelRun, cleanRuns, finishGeneration, prepareRun, receiveRunEvent, reviewRun, runForSource, startRun,
  tabChanged, windowClosed, workflowForWindow } from "./runs.js";
import { identifySource, platformFor } from "./source.js";
import { confirmTransfer, recordClipboard, recoverTransfer, retryTransfer } from "./transfer.js";

const session = chrome.storage.session;
const alarm = "memrelay-session";
const pageRoot = chrome.runtime.getURL("");

function track(promise, component) {
  void promise.catch(() => console.warn(`MemRelay: ${component} did not complete.`));
}

async function maintain() {
  if (!(await chrome.alarms.get(alarm))) await chrome.alarms.create(alarm, { periodInMinutes: 0.5 });
  const [auth, run] = await Promise.all([authState(), cleanRuns()]);
  if (["connected", "offline"].includes(auth.phase) && run?.workflow) {
    recoverTransfer(run.windowId, run.id, run.workflow);
  }
}

async function pageRequest(message) {
  if (message.type === "auth:state") return authState();
  if (message.type === "auth:start") return startAuth(message.register === true);
  const auth = await authState(message.type === "extract:start");
  if (message.type === "sidebar:state") {
    if (["connected", "offline"].includes(auth.phase)) {
      const active = await workflowForWindow(message.windowId, message.textVersion);
      if (active) {
        recoverTransfer(message.windowId, active.run.id, active.workflow);
        return { auth, ...active };
      }
    }
    if (auth.phase !== "connected") return { auth };
    const source = await identifySource(message.windowId);
    const run = await runForSource(source);
    const { highlight } = await session.get("highlight");
    return { auth, source, run, highlight: highlight?.windowId === message.windowId ? highlight.at : null };
  }
  if (["connected", "offline"].includes(auth.phase)) {
    if (message.type === "generation:finish") {
      return finishGeneration(message.windowId, message.runId, message.ticket, message.result);
    }
    if (message.type === "raw:review") return reviewRun(message.windowId, message.runId, message.action, message.text, message.modified);
    if (message.type === "raw:confirm") return confirmTransfer(message.windowId, message.runId, message.action);
    if (message.type === "raw:retry") return retryTransfer(message.windowId, message.runId, message.action);
    if (message.type === "raw:clipboard") {
      return recordClipboard(message.windowId, message.runId, message.ticket, message.success === true);
    }
  }
  if (auth.phase !== "connected") return { ok: false, code: "session_required" };
  if (message.type === "extract:start") return startRun(message.windowId, message.source, message.destination);
  if (message.type === "extract:cancel") return cancelRun(message.runId);
  if (message.type === "raw:prepare") return prepareRun(message.windowId, message.runId, message.acceptPartial, message.mode);
  return { ok: false, code: "unknown_request" };
}

function openFromShortcut(sender) {
  // Invoke Chrome while handling the trusted content-script click. Awaiting auth here loses the gesture.
  return chrome.sidePanel.open({ windowId: sender.tab.windowId }).then(async () => {
    await session.set({ highlight: { windowId: sender.tab.windowId, at: Date.now() } });
    return { ok: true };
  }, () => ({ ok: false, code: "open_from_toolbar" }));
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || typeof message?.type !== "string") return;
  let request;
  try {
    if ([pageRoot + "popup.html", pageRoot + "sidebar.html"].includes(sender.url)) {
      request = pageRequest(message);
    } else if (sender.tab && sender.frameId === 0 && platformFor(sender.url)) {
      if (message.type === "overlay:state") request = authState();
      if (message.type === "overlay:click") {
        const cached = cachedAuth();
        const connected = cached ? cached.phase === "connected" : message.authenticated === true;
        request = connected ? openFromShortcut(sender) : startAuth();
      }
      if (message.type === "extract:progress" || message.type === "extract:finish") request = receiveRunEvent(message, sender);
    }
  } catch {
    respond({ ok: false, code: "worker_request" });
    return;
  }
  if (!request) return;
  request.then(respond, () => respond({ ok: false, code: "worker_request" }));
  return true;
});

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === "complete") track(checkWebsiteTab(tabId), "website approval check");
  if (change.url) track(tabChanged(tabId, change.url), "source navigation cleanup");
});
chrome.tabs.onRemoved.addListener((tabId) => track(tabChanged(tabId), "source tab cleanup"));
chrome.windows.onRemoved.addListener((windowId) => track(windowClosed(windowId), "window cleanup"));
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === alarm) track(maintain(), "session maintenance");
});
chrome.runtime.onInstalled.addListener(() => track(maintain(), "installation setup"));
chrome.runtime.onStartup.addListener(() => track(maintain(), "startup setup"));
track(maintain(), "worker setup");
