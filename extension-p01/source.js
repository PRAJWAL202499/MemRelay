const platforms = new Map([
  ["https://chatgpt.com", "chatgpt"],
  ["https://claude.ai", "claude"],
  ["https://gemini.google.com", "gemini"]
]);
const scripts = ["extractor.js", "redaction.js", "shortcut.js", "content.js"];

export function platformFor(url) {
  return url ? platforms.get(new URL(url).origin) : undefined;
}

export const activeTab = async (windowId) => (await chrome.tabs.query({ active: true, windowId }))[0];
export const contentMessage = (id, message) => chrome.tabs.sendMessage(id, message, { frameId: 0 });

export async function updateSiteShortcuts(state) {
  const tabs = await chrome.tabs.query({ url: [...platforms.keys()].map((origin) => origin + "/*") });
  await Promise.allSettled(tabs.map(({ id }) => contentMessage(id, { type: "content:auth", state })));
}

export function sameSource(left, right) {
  return Boolean(left?.id && right?.id && left.tabId === right.tabId && left.platform === right.platform &&
    left.id === right.id && left.path === right.path && left.documentKey === right.documentKey && left.revision === right.revision);
}

export async function identifySource(windowId) {
  const tab = await activeTab(windowId);
  const platform = platformFor(tab?.pendingUrl || tab?.url);
  if (!platform) return { state: "unsupported", tabId: tab?.id };
  const base = { platform, tabId: tab.id };
  if (tab.status === "loading" && (!tab.url || tab.pendingUrl)) return { ...base, state: "loading" };
  const query = { type: "content:identify" };
  let response;
  try {
    response = await contentMessage(tab.id, query);
  } catch (error) {
    if (!/Receiving end does not exist|Could not establish connection/i.test(error?.message ?? "")) {
      return { ...base, state: "error", code: "identify_channel" };
    }
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: scripts });
      response = await contentMessage(tab.id, query);
    } catch {
      const current = await activeTab(windowId);
      if (current?.id !== tab.id || current?.status === "loading") return { ...base, state: "loading" };
      return { ...base, state: "error", code: "content_missing" };
    }
  }
  const current = await activeTab(windowId);
  if (current?.id !== tab.id || (current.url && tab.url && new URL(current.url).pathname !== new URL(tab.url).pathname)) {
    return { ...base, state: "loading", stale: true };
  }
  if (response?.platform && response.platform !== platform) return { ...base, state: "error", code: "source_changed" };
  if (response?.path && new URL(current.url).pathname !== response.path) return { ...base, state: "loading", stale: true };
  if (!response?.state) return { ...base, state: "error", code: "invalid_identification" };
  return { ...base, ...response };
}
