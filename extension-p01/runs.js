import { activeTab, contentMessage, identifySource, sameSource } from "./source.js";

const session = chrome.storage.session;
const extractionTimeoutMs = 180_000;
const extractionCleanupMs = 15_000;
const allowedCoverage = ["complete", "best_effort", "partial"];
const stages = [
  "detecting", "waiting_for_conversation", "reading_visible", "scrolling_up",
  "checking_top", "scrolling_down", "checking_bottom", "restoring", "finalizing"
];
const destinations = ["chatgpt", "claude", "gemini", "copy"];
let queue = Promise.resolve();

function serialize(task) {
  const next = queue.then(task);
  queue = next.catch(() => {});
  return next;
}

async function save(run) {
  await session.set({ extractionRun: run });
}

async function read() {
  const { extractionRun: run } = await session.get("extractionRun");
  if (!run || Date.now() < run.expiresAt) return run;
  if (run.status === "running") {
    await contentMessage(run.source.tabId, { type: "content:cancel", runId: run.id }).catch(() => {});
    const failed = { ...run, status: "failed", code: "interrupted", expiresAt: Date.now() + 30 * 60_000 };
    await save(failed);
    return failed;
  }
  await session.remove("extractionRun");
}

function view(run) {
  if (!run) return null;
  const { id, status, source, destination, progress, stats, coverage, code, scrollRestored, cancelling } = run;
  return { id, status, source, destination, progress, stats, coverage, code, scrollRestored, cancelling };
}

export const runForSource = (source) => serialize(async () => {
  const run = await read();
  return sameSource(source, run?.source) ? view(run) : null;
});

export const startRun = (windowId, expected, destination) => serialize(async () => {
  const previous = await read();
  if (previous?.status === "running") return { ok: false, code: "already_running" };
  const source = await identifySource(windowId);
  if (source.state !== "ready" || !sameSource(source, expected)) return { ok: false, code: "source_changed" };
  if (!destinations.includes(destination) || source.platform === destination) return { ok: false, code: "destination_required" };
  const run = {
    id: crypto.randomUUID(), source, destination, status: "running",
    expiresAt: Date.now() + extractionTimeoutMs + extractionCleanupMs,
    progress: { stage: "detecting", unique_messages: 0, loading: false }
  };
  await save(run);
  try {
    const tab = await activeTab(windowId);
    if (tab?.id !== source.tabId || new URL(tab.url).pathname !== source.path) {
      await restorePrevious(previous);
      return { ok: false, code: "source_changed" };
    }
    const response = await contentMessage(source.tabId, {
      type: "content:start", runId: run.id, conversationId: source.id,
      documentKey: source.documentKey, path: source.path, revision: source.revision,
      timeoutMs: extractionTimeoutMs
    });
    if (response?.ok) return { ok: true, run: view(run) };
    await restorePrevious(previous);
    return { ok: false, code: response?.code ?? "start_failed" };
  } catch {
    await restorePrevious(previous);
    return { ok: false, code: "start_failed" };
  }
});

async function restorePrevious(previous) {
  if (previous) await save(previous);
  else await session.remove("extractionRun");
}

export const cancelRun = (runId) => serialize(async () => {
  const run = await read();
  if (run?.id !== runId || run.status !== "running") return { ok: false, code: "run_ended" };
  let acknowledged;
  try {
    acknowledged = await contentMessage(run.source.tabId, { type: "content:cancel", runId });
  } catch {
    await save({ ...run, status: "failed", code: "interrupted", expiresAt: Date.now() + 30 * 60_000 });
    return { ok: false, code: "interrupted" };
  }
  if (!acknowledged?.ok) return { ok: false, code: "run_ended" };
  await save({ ...run, cancelling: true });
  return { ok: true };
});

export const receiveRunEvent = (message, sender) => serialize(async () => {
  const run = await read();
  if (run?.id !== message.runId || run.status !== "running" || sender.tab.id !== run.source.tabId ||
      new URL(sender.url).pathname !== run.source.path || message.documentKey !== run.source.documentKey) return { ok: false };
  if (message.type === "extract:progress") {
    const { stage, unique_messages, loading } = message.progress ?? {};
    if (stages.includes(stage) && Number.isSafeInteger(unique_messages) && unique_messages >= 0) {
      await save({ ...run, progress: { stage, unique_messages, loading: Boolean(loading) } });
    }
    return { ok: true };
  }
  await finish(run, message.result);
  return { ok: true };
});

async function finish(run, result) {
  const expiresAt = Date.now() + 30 * 60_000;
  const updated = { ...run, expiresAt, scrollRestored: result?.scrollRestored ?? null };
  if (run.cancelling || result?.error === "cancelled") {
    await save({ ...updated, status: "cancelled" });
    return;
  }
  if (result?.error || !allowedCoverage.includes(result?.coverage?.status) || !Array.isArray(result?.messages) ||
      !result.messages.length || result.messages.some((message) =>
        !["user", "assistant"].includes(message.role) || typeof message.content !== "string")) {
    await save({ ...updated, status: "failed", code: result?.error ?? "extractor_failed", coverage: result?.coverage });
    return;
  }
  const users = result.messages.filter((message) => message.role === "user").length;
  const tokens = Math.ceil(result.messages.reduce((length, message) => length + message.content.length, 0) / 4);
  const complete = {
    ...updated, status: "ready", stats: { total: result.messages.length, users, assistants: result.messages.length - users, tokens },
    coverage: result.coverage, transcript: { title: result.title, messages: result.messages }
  };
  try {
    await save(complete);
  } catch {
    await save({ ...updated, status: "failed", code: "retention_failed" });
  }
}

export const cleanRuns = () => serialize(read);

export const clearRuns = () => serialize(async () => {
  const { extractionRun: run } = await session.get("extractionRun");
  await session.remove("extractionRun");
  if (run?.status === "running") {
    await contentMessage(run.source.tabId, { type: "content:cancel", runId: run.id }).catch(() => {});
  }
});

export const tabChanged = (tabId, url) => serialize(async () => {
  const run = await read();
  if (run?.source.tabId !== tabId || (url && new URL(url).pathname === run.source.path)) return;
  if (run.status === "running") {
    await contentMessage(tabId, { type: "content:cancel", runId: run.id }).catch(() => {});
  }
  await session.remove("extractionRun");
});
