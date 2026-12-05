import { $, icon, platformIcon, platforms, text } from "./ui.js";

const issues = {
  destination_open_failed: ["Couldn’t open the destination.", "Chrome could not open a new conversation tab."],
  destination_closed: ["The destination tab closed.", "Retry to open a new conversation."],
  destination_navigated: ["The destination page changed.", "Sign in on the destination site if prompted, then retry in a new conversation."],
  composer_missing: ["Couldn’t find the composer.", "Wait for the new conversation to load and check that you’re signed in."],
  composer_changed: ["The composer changed.", "Wait for the editor to settle before retrying."],
  composer_occupied: ["The composer already has a draft.", "Move or clear the draft in the destination before retrying."],
  composer_limit: ["The context exceeds the editor’s limit.", "Copy the full context to transfer it manually."],
  insertion_failed: ["Couldn’t insert your context.", "The destination editor rejected the edit. Copy the full context or retry."],
  insertion_unverified: ["Couldn’t verify insertion.", "The composer may already contain some or all of the text. Check it before retrying. The destination may have a text limit."],
  transfer_interrupted: ["Insertion was interrupted.", "Check the destination or retry to continue."],
  clipboard_failed: ["Couldn’t copy your context.", "Chrome didn’t confirm the clipboard write. You can select and copy the text below."],
  clipboard_interrupted: ["Clipboard status unavailable.", "The copy was interrupted. Retry or select and copy the text below."],
  save_session: ["Couldn’t save your history.", "The website session needs to be reconnected."],
  save_rejected: ["Couldn’t save your history.", "The website rejected this transcript because of its size or format."],
  save_conflict: ["Couldn’t update history.", "The website has different approved context for this operation."],
  save_unavailable: ["Couldn’t save your history.", "The website didn’t acknowledge the request. Check the connection and retry."]
};

function status(label, state) {
  return [label, state, state === "success" ? "check" : state === "error" ? "alert" : "relay"];
}

function progress(draft, destination) {
  const copy = destination === "copy";
  text("transfer-intro", copy ? "Saving your approved context and copying it." :
    draft.copyRequest ? "Copying your approved context." : `Transferring your approved context to ${platforms[destination]}.`);
  text("transfer-note", copy ? "You can paste the context when you’re ready." : "Send the message yourself when you’re ready.");
  const rows = [draft.history === "failed" ? status(draft.savedId ? "History update failed" : "History save failed", "error") :
    draft.history === "saving" ? status(draft.savedId ? "Updating transfer history" : "Saving history") : status("History saved", "success")];
  if (!copy) {
    if (draft.tabId || draft.channel === "inserted") rows.push(status("Destination opened", "success"));
    if (draft.channel === "opening") rows.push(status("Opening destination"));
    if (draft.channel === "locating") rows.push(status("Waiting for composer"));
    if (draft.channel === "inserting") rows.push(status("Inserting into composer"));
    if (draft.channel === "inserted") rows.push(status("Context inserted", "success"));
    if (draft.channel === "insertion-error") rows.push(status("Insertion needs attention", "error"));
  }
  if (draft.copyRequest) rows.push(status("Copying context"));
  if (draft.channel === "copied" || draft.clipboardCopied) rows.push(status("Context copied", "success"));
  if (draft.copyCode && draft.copyCode !== "copied") rows.push(status("Clipboard needs attention", "error"));
  const list = $("transfer-steps");
  const key = JSON.stringify(rows);
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  list.replaceChildren(...rows.map(([label, state, glyph]) => {
    const row = document.createElement("li");
    row.dataset.status = state ?? "";
    row.append(icon(glyph), label);
    return row;
  }));
}

function summary(node, rows) {
  const key = JSON.stringify(rows);
  if (node.dataset.key === key) return;
  node.dataset.key = key;
  node.replaceChildren(...rows.map(([label, value, state, platform]) => {
    const row = document.createElement("div");
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = label;
    description.dataset.status = state ?? "";
    if (platform) description.append(platformIcon(platform));
    if (state === "success") description.append(icon("check"));
    description.append(value);
    row.append(term, description);
    return row;
  }));
}

export function renderTransfer(draft, run, busy) {
  const { destination } = run;
  if (draft.phase === "transfer") {
    progress(draft, destination);
    return;
  }
  const copy = destination === "copy";
  const history = draft.history === "saved" ? ["History", "Saved", "success"] :
    ["History", draft.savedId ? "Saved · update needs retry" : "Save needs retry", "error"];
  const channel = copy ? ["Clipboard", ...(draft.channel === "copied" ? ["Copied", "success"] : ["Copy failed", "error"])] :
    ["Composer", ...(draft.channel === "inserted" ? ["Inserted", "success"] :
      [draft.insertionCode === "insertion_unverified" ? "Unverified" : "Needs attention", "error"])];
  const mode = draft.mode ?? "raw";
  const rows = [["Destination", platforms[destination], "", destination], ["Mode", mode[0].toUpperCase() + mode.slice(1)], history, channel];
  if (run.coverage.status === "partial") rows.push(["Coverage", "Partial"]);
  if (!copy && draft.clipboardCopied) rows.push(["Clipboard", "Copied", "success"]);
  if (draft.phase === "complete") {
    text("complete-name", `Saved "${draft.title}".`);
    summary($("complete-summary"), rows);
    $("complete-restart").disabled = busy;
    return;
  }
  const failure = draft.insertionCode === "inserted" ? null : issues[draft.insertionCode];
  const saveIssue = issues[draft.saveCode];
  const copyIssue = issues[draft.copyCode];
  const title = (copyIssue ?? failure ?? saveIssue)?.[0] ?? "Transfer needs attention.";
  text("transfer-error-title", title);
  text("transfer-error-detail", [failure?.[1], saveIssue?.[1], copyIssue?.[1]].filter(Boolean).join(" "));
  if (!copy && copyIssue) rows.push(["Clipboard", "Copy failed", "error"]);
  summary($("error-summary"), rows);
  $("copy-fallback").hidden = draft.channel === "inserted" || draft.channel === "copied" || draft.clipboardCopied;
  $("retry-insert").hidden = draft.channel !== "insertion-error";
  $("retry-save").hidden = draft.history !== "failed";
  $("retry-insert-note").hidden = $("retry-insert").hidden;
  $("retry-save").classList.toggle("primary", $("copy-fallback").hidden && $("retry-insert").hidden);
  $("retry-save").classList.toggle("secondary", !$("retry-save").classList.contains("primary"));
  $("manual-copy").hidden = !copyIssue;
  if (copyIssue && $("manual-text").value !== draft.text) $("manual-text").value = draft.text;
  for (const id of ["copy-fallback", "retry-insert", "retry-save", "error-restart"]) $(id).disabled = busy;
}
