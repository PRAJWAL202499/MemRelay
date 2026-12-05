import { extensionRequest, website } from "./api.js";
import { clearRuns } from "./runs.js";
import { updateSiteShortcuts } from "./source.js";

const local = chrome.storage.local;
const session = chrome.storage.session;
const ready = local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
let queue = Promise.resolve();
let lastSessionCheck = 0;
let lastRedeemCheck = 0;
let lastState = { phase: "signed-out", overlay: true };
let toolbarPhase;

function serialize(task) {
  const next = queue.then(async () => {
    await ready;
    return task();
  });
  queue = next.catch(() => {});
  return next;
}

async function publish(state) {
  if (toolbarPhase !== state.phase) {
    const connected = state.phase === "connected" || state.phase === "offline";
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: connected });
    await chrome.action.setPopup({ popup: connected ? "" : "popup.html" });
    toolbarPhase = state.phase;
  }
  const changed = lastState.phase !== state.phase || lastState.overlay !== state.overlay;
  lastState = state;
  if (changed) void updateSiteShortcuts({ phase: state.phase, overlay: state.overlay }).catch(() => {});
  return state;
}

async function refresh(force = false) {
  const { credential } = await local.get("credential");
  if (credential) {
    if (!force && Date.now() - lastSessionCheck < 2500) return lastState;
    lastSessionCheck = Date.now();
    let response;
    try {
      response = await extensionRequest("session", { token: credential });
    } catch {
      return publish({ phase: "offline", overlay: false });
    }
    if (response.status === 200 && Number.isInteger(response.data?.user_id)) {
      return publish({ phase: "connected", overlay: response.data.overlay_enabled === true });
    }
    if (response.status !== 401 && response.status !== 403) {
      return publish({ phase: "offline", overlay: false });
    }
    await clearRuns();
    await session.remove("highlight");
    await local.remove("credential");
    return publish({ phase: "signed-out", overlay: true, notice: "Your session ended. Sign in again." });
  }

  const { handoff } = await session.get("handoff");
  if (!handoff) return publish(lastState.phase === "signed-out" ? lastState : { phase: "signed-out", overlay: true });
  if (Date.now() < handoff.expiresAt) {
    if (!force && Date.now() - lastRedeemCheck < 2200 && lastState.phase === "pending") return lastState;
    lastRedeemCheck = Date.now();
    let response;
    try {
      response = await extensionRequest("redeem", { method: "POST", body: { verifier: handoff.verifier } });
    } catch {
      return publish({ phase: "pending", overlay: true, notice: "Waiting for the MemRelay website to reconnect." });
    }
    if (response.status === 200 && /^[\w-]{43}$/.test(response.data?.token ?? "")) {
      await local.set({ credential: response.data.token });
      await session.remove("handoff");
      return refresh(true);
    }
    if (response.status !== 403 && response.status !== 404) return publish({ phase: "pending", overlay: true });
  }
  await session.remove("handoff");
  return publish({ phase: "signed-out", overlay: true, notice: "This sign-in request ended. Start a new one." });
}

export const authState = (force) => serialize(() => refresh(force));
export const cachedAuth = () => toolbarPhase ? lastState : null;

function hex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const startAuth = (register = false) => serialize(async () => {
  const state = await refresh();
  if (state.phase === "connected" || state.phase === "offline") return state;
  const { handoff } = await session.get("handoff");
  if (handoff) return returnToWebsite(handoff);

  const verifier = hex(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const next = `/extension/authorize/${challenge}/`;
  let response;
  try {
    response = await extensionRequest("start", { method: "POST", body: { challenge } });
  } catch {
    return publish({ phase: "signed-out", overlay: true, notice: "MemRelay could not reach the website. Check that Django is running and try again." });
  }
  const expiresAt = Date.parse(response.data?.expires_at);
  if (response.status !== 201 || !Number.isFinite(expiresAt)) {
    return publish({ phase: "signed-out", overlay: true, notice: "The website could not start sign-in. Try again." });
  }
  const url = `${website}/${register ? "register" : "login"}/?next=${encodeURIComponent(next)}`;
  await session.set({ handoff: { verifier, url, expiresAt } });
  return openAuthTab({ verifier, url, expiresAt });
});

async function openAuthTab(handoff) {
  try {
    const tab = await chrome.tabs.create({ url: handoff.url });
    await session.set({ handoff: { ...handoff, tabId: tab.id } });
    return publish({ phase: "pending", overlay: true });
  } catch {
    return publish({ phase: "pending", overlay: true, notice: "Chrome could not open the website. Try Return to website." });
  }
}

async function returnToWebsite(handoff) {
  if (handoff.tabId !== undefined) {
    try {
      const tab = await chrome.tabs.get(handoff.tabId);
      const current = new URL(tab.pendingUrl || tab.url);
      if (current.origin === website &&
          (["/login/", "/register/"].includes(current.pathname) || current.pathname.startsWith("/extension/authorize/"))) {
        await chrome.tabs.update(tab.id, { active: true });
        await chrome.windows.update(tab.windowId, { focused: true });
        return publish({ phase: "pending", overlay: true });
      }
    } catch {
      // A closed approval tab can be reopened with the original sign-in request.
    }
  }
  return openAuthTab(handoff);
}

export function checkWebsiteTab(tabId) {
  return serialize(async () => {
    const { handoff } = await session.get("handoff");
    if (handoff?.tabId === tabId) await refresh(true);
  });
}
