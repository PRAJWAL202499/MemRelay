import { extensionRequest } from "./api.js";
import { destinations, insertContext } from "./destination.js";
import { updateWorkflow } from "./runs.js";

const jobs = new Map();
const pendingInsertion = ["opening", "locating", "inserting"];
const historyKey = (draft) => `${draft.outcome}/${draft.clipboardCopied}`;

function finishIfSettled(run) {
  const draft = run.workflow;
  if (draft.history === "saving" || pendingInsertion.includes(draft.channel) || draft.copyRequest) {
    draft.phase = "transfer";
  } else if (draft.history === "saved" && ["inserted", "copied"].includes(draft.channel)) {
    draft.phase = "complete";
    delete draft.text;
    delete draft.textVersion;
    delete run.transcript;
    delete run.contexts;
  } else {
    draft.phase = "transfer-error";
  }
}

function launch(windowId, id, kind, task) {
  const key = id + kind;
  if (jobs.has(key)) return;
  const job = task(windowId, id).catch(async () => {
    if (kind === "history") await failHistory(windowId, id, "save_unavailable");
    else await settleInsertion(windowId, id, "insertion_unverified");
  }).finally(async () => {
    jobs.delete(key);
    const { run } = await updateWorkflow(windowId, id, (current) => ({ run: current }));
    if (kind === "history" && run?.workflow.history === "saving") scheduleSave(windowId, id);
  });
  jobs.set(key, job);
  void job.catch(() => {});
}

function scheduleSave(windowId, id) {
  launch(windowId, id, "history", saveHistory);
}

export async function confirmTransfer(windowId, id, action) {
  const result = await updateWorkflow(windowId, id, (run, commit) => {
    if (run.workflow.phase !== "preview") return { ok: false, code: "transfer_active" };
    if (action === "copy") run.destination = "copy";
    const copy = run.destination === "copy";
    Object.assign(run.workflow, {
      phase: "transfer", history: "saving", channel: copy ? "clipboard" : "opening",
      outcome: "pending", clipboardCopied: false,
      copyRequest: copy ? crypto.randomUUID() : null,
      copyStartedAt: copy ? Date.now() : null
    });
    return commit();
  });
  if (result.ok) {
    scheduleSave(windowId, id);
    if (result.run.destination !== "copy") launch(windowId, id, "insertion", moveToDestination);
  }
  return result;
}

async function moveToDestination(windowId, id) {
  const { run } = await updateWorkflow(windowId, id, (current) => ({ run: current }));
  if (!run?.transcript) return;
  const { destination, workflow } = run;
  let tabId = workflow.tabId;
  if (!tabId) {
    try {
      const tab = await chrome.tabs.create({ windowId, url: destinations[destination].url, active: true });
      tabId = tab.id;
    } catch {
      return settleInsertion(windowId, id, "destination_open_failed");
    }
  }
  const located = await updateWorkflow(windowId, id, (run, commit) => {
    Object.assign(run.workflow, { channel: "locating", tabId });
    return commit();
  });
  if (!located.ok) return;
  const result = await insertContext(tabId, destination, workflow.text, async () => {
    const writing = await updateWorkflow(windowId, id, (run, commit) => {
      run.workflow.channel = "inserting";
      return commit();
    });
    return writing.ok;
  });
  await settleInsertion(windowId, id, result);
}

async function settleInsertion(windowId, id, code) {
  const result = await updateWorkflow(windowId, id, (run, commit) => {
    const draft = run.workflow;
    draft.channel = code === "inserted" ? "inserted" : "insertion-error";
    draft.insertionCode = code;
    if (["destination_closed", "destination_navigated"].includes(code)) delete draft.tabId;
    const previouslyUnverified = draft.outcome === "unverified";
    draft.outcome = code === "inserted" ? "inserted" :
      code === "insertion_unverified" || previouslyUnverified ? "unverified" : "failed";
    queueOutcome(draft);
    finishIfSettled(run);
    return commit();
  });
  if (result.workflow?.history === "saving") scheduleSave(windowId, id);
}

function queueOutcome(draft) {
  if (draft.history === "saved" && draft.reported !== historyKey(draft)) draft.history = "saving";
}

async function historyMessages(messages) {
  const reserved = new Set(messages.filter(({ id, id_kind }) => id && id.length <= 255 && id_kind === "site")
    .map(({ id }) => id));
  const used = new Set();
  const occurrences = new Map();
  const rows = [];
  for (const message of messages) {
    const { id, id_kind: kind, role, sequence, content, complete } = message;
    let key = id;
    if (!key || key.length > 255 || kind === "capture" || used.has(key) || (kind !== "site" && reserved.has(key))) {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${role}\n${content}`));
      const prefix = "text:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      let occurrence = occurrences.get(prefix) ?? 0;
      do { key = `${prefix}:${++occurrence}`; } while (used.has(key) || reserved.has(key));
      occurrences.set(prefix, occurrence);
    }
    used.add(key);
    rows.push({ id: key, role, sequence, content, is_complete: complete !== false });
  }
  return rows;
}

async function saveHistory(windowId, id) {
  const { credential } = await chrome.storage.local.get("credential");
  if (!credential) return failHistory(windowId, id, "save_session");
  let messages;
  // A channel result may arrive during the first request. Report it using the same operation ID.
  while (true) {
    const { run } = await updateWorkflow(windowId, id, (current) => ({ run: current }));
    if (run?.workflow.history !== "saving" || !run.transcript) return;
    const draft = run.workflow;
    const mode = draft.mode ?? "raw";
    if (mode === "raw") messages ??= await historyMessages(run.transcript.messages);
    const reported = historyKey(draft);
    const response = await extensionRequest("history", {
      method: "POST", token: credential,
      body: {
        source: run.source.platform, source_id: run.source.id, title: draft.title,
        mode, destination: run.destination, coverage: run.coverage.status,
        outcome: draft.outcome, clipboard_copied: draft.clipboardCopied, operation_id: id,
        message_count: run.stats.total, original_token_estimate: draft.original ?? run.stats.tokens,
        text: draft.text, ...(mode === "raw" ? { messages } : { generation: draft.generation })
      }
    });
    if (response.status !== 200 || !Number.isInteger(response.data?.id)) {
      const code = [401, 403].includes(response.status) ? "save_session" :
        [400, 413].includes(response.status) ? "save_rejected" :
          response.status === 409 ? "save_conflict" : "save_unavailable";
      return failHistory(windowId, id, code);
    }
    const result = await updateWorkflow(windowId, id, (latest, commit) => {
      const current = latest.workflow;
      current.savedId = response.data.id;
      current.reported = reported;
      if (historyKey(current) === reported) {
        current.history = "saved";
        delete current.saveCode;
      }
      finishIfSettled(latest);
      return commit();
    });
    if (result.workflow?.history !== "saving") return;
  }
}

const failHistory = (windowId, id, code) => updateWorkflow(windowId, id, (run, commit) => {
  Object.assign(run.workflow, { history: "failed", saveCode: code });
  finishIfSettled(run);
  return commit();
});

export async function retryTransfer(windowId, id, action) {
  const result = await updateWorkflow(windowId, id, async (run, commit) => {
    const draft = run.workflow;
    if (action === "discard" && ["complete", "transfer-error"].includes(draft.phase)) {
      await chrome.storage.session.remove("extractionRun");
      return { ok: true };
    }
    if (draft.phase !== "transfer-error") return { ok: false, code: "transfer_active" };
    if (action === "save" && draft.history === "failed") draft.history = "saving";
    else if (action === "insert" && draft.channel === "insertion-error") {
      draft.channel = draft.tabId ? "locating" : "opening";
      delete draft.insertionCode;
    } else if (action === "copy" && draft.channel !== "inserted" && !draft.clipboardCopied) {
      draft.copyRequest = crypto.randomUUID();
      draft.copyStartedAt = Date.now();
      delete draft.copyCode;
    } else {
      return { ok: false, code: "transfer_active" };
    }
    draft.phase = "transfer";
    return commit();
  });
  if (result.ok && action === "save") scheduleSave(windowId, id);
  if (result.ok && action === "insert") launch(windowId, id, "insertion", moveToDestination);
  return result;
}

export async function recordClipboard(windowId, id, ticket, success, interrupted = false) {
  const result = await updateWorkflow(windowId, id, (run, commit) => {
    const draft = run.workflow;
    if (!ticket || draft.copyRequest !== ticket) return { ok: false, code: "transfer_active" };
    delete draft.copyRequest;
    delete draft.copyStartedAt;
    draft.copyCode = success ? "copied" : interrupted ? "clipboard_interrupted" : "clipboard_failed";
    if (run.destination === "copy") {
      draft.channel = success ? "copied" : "clipboard-error";
      draft.outcome = success ? "copied" : "failed";
    } else {
      draft.clipboardCopied = success;
    }
    queueOutcome(draft);
    finishIfSettled(run);
    return commit();
  });
  if (result.workflow?.history === "saving") scheduleSave(windowId, id);
  return result;
}

export function recoverTransfer(windowId, id, draft) {
  if (draft.phase !== "transfer") return;
  if (draft.history === "saving") scheduleSave(windowId, id);
  if (pendingInsertion.includes(draft.channel) && !jobs.has(id + "insertion")) {
    if (draft.tabId) launch(windowId, id, "insertion", moveToDestination);
    else launch(windowId, id, "insertion", () => settleInsertion(windowId, id, "transfer_interrupted"));
  }
  if (draft.copyRequest && Date.now() - draft.copyStartedAt > 15_000) {
    void recordClipboard(windowId, id, draft.copyRequest, false, true).catch(() => {});
  }
}
