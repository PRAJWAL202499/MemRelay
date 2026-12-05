import { $, icon, platformIcon, platforms, request, text } from "./ui.js";
import { renderTransfer } from "./transfer-ui.js";
import { sanitizeText } from "./raw.js";
import { extensionRequest } from "./api.js";

const descriptions = {
  extractor_missing: "The conversation extractor did not load. Refresh the AI tab and try again.",
  redaction_missing: "The local redaction helper did not load. Refresh the AI tab and try again.",
  stale_document: "The page still shows the previous conversation. Refresh the AI tab and try again.",
  content_missing: "Chrome could not load MemRelay in this tab. Refresh the AI tab and try again.",
  identify_channel: "Chrome could not reach the conversation tab. Refresh it and try again.",
  invalid_identification: "The conversation tab returned an invalid identification response. Refresh it and try again.",
  content_error: "The conversation tab could not read its current state. Refresh it and try again.",
  source_changed: "The source conversation changed. Open it again and retry.",
  destination_required: "Choose a destination before extracting.",
  already_running: "An extraction is running in another conversation. Return to its tab to cancel or wait for it to finish.",
  extractor_failed: "The extractor could not read this conversation. Let the page finish loading and retry.",
  start_failed: "Chrome could not start the extractor. Refresh the conversation and retry.",
  interrupted: "The conversation tab or the extraction connection was interrupted. Refresh the tab and retry.",
  retention_failed: "Chrome’s temporary storage could not hold this context. Try a shorter conversation or edit.",
  worker_request: "MemRelay could not complete the request. Try again.",
  workflow_active: "Finish or discard the prepared context in its original browser window.",
  workflow_ended: "This context expired. Extract the conversation again.",
  partial_required: "Confirm that the transcript is partial before preparing it.",
  empty_context: "Enter some context before finishing your edits.",
  transfer_active: "This transfer is already in progress.",
  session_required: "Reconnect to MemRelay to continue.",
  generation_interrupted: "Generation was interrupted. You can retry or choose Raw. The provider may already have processed the request.",
  generation_cancelled: "Generation cancelled. The provider may already have processed the request.",
  generation_network: "Couldn’t reach MemRelay. Check that Django is running, then retry or choose Raw.",
  generation_timeout: "Generation timed out. Retry with a shorter mode or choose Raw. The provider may already have processed the request.",
  invalid_provider_response: "No usable handover was returned. Retry or choose Raw."
};
const stages = {
  detecting: "Detecting conversation",
  waiting_for_conversation: "Waiting for conversation messages",
  reading_visible: "Reading visible messages",
  scrolling_up: "Scanning earlier messages",
  checking_top: "Checking the start of the conversation",
  scrolling_down: "Scanning toward the latest messages",
  checking_bottom: "Checking the end of the conversation",
  restoring: "Restoring the scroll position",
  finalizing: "Checking transcript coverage"
};
const coverageLabels = { complete: "Complete", best_effort: "Best effort", partial: "Partial" };
const compact = Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const numeric = Intl.NumberFormat("en-US");
const trigger = $("destination");
const list = $("destination-choices");
const main = document.querySelector(".sidebar-main");
let windowId;
let source;
let run;
let destination;
let screen = "gate";
let authPhase;
let sourceSignature;
let choiceSignature;
let readVersion = 0;
let pendingRead = 0;
let dismissedRun;
let resultsRun;
let cancelRequested;
let starting = false;
let lastHighlight;
let highlightTimer;
let focusOnNextScreen = false;
let workflow;
let reviewing = false;
let editTimer;
let editNotice = false;
let dirtyEdit = false;
let generation;
const modeName = (mode = "raw") => mode[0].toUpperCase() + mode.slice(1);
const selectedMode = () => document.querySelector('input[name="mode"]:checked').value;

function show(next) {
  if (screen === next) return;
  if (next !== "home") closeChoices();
  $(screen).hidden = true;
  $(next).hidden = false;
  screen = next;
  main.scrollTop = 0;
  if (focusOnNextScreen) $(next).querySelector("h1")?.focus({ preventScroll: true });
  focusOnNextScreen = false;
}

function renderAuth(auth, keepWorkflow = false) {
  const labels = {
    connected: ["Connected"],
    "signed-out": ["Signed out", "Sign in to continue.", "Connect your MemRelay account on the website.", "Sign in"],
    pending: ["Waiting for sign-in", "Connecting your account.", "Finish signing in on the MemRelay website.", "Return to website"],
    offline: ["Offline", "Connection unavailable.", "Check that the MemRelay website is running. We’ll check again automatically."]
  };
  const phase = auth.phase ?? "offline";
  const [label, heading, detail, action] = labels[phase];
  $("connection").dataset.phase = phase;
  text("connection", label);
  $("settings").hidden = phase !== "connected" && phase !== "offline";
  if (phase !== "connected" && !keepWorkflow) {
    if (authPhase !== phase) {
      if (phase === "pending") {
        const spinner = document.createElement("span");
        spinner.className = "spinner";
        spinner.setAttribute("aria-hidden", "true");
        $("gate-icon").replaceChildren(spinner);
      } else {
        $("gate-icon").replaceChildren(icon(phase === "offline" ? "alert" : "lock"));
      }
    }
    text("gate-title", heading);
    text("gate-description", auth.notice ?? detail);
    $("gate-action").hidden = !action;
    if (action) text("gate-action", action);
    show("gate");
  }
  authPhase = phase;
}

function sourceStatus(current) {
  if (current.state === "ready") return ["Detected", "Current conversation", current.title || "Untitled conversation"];
  if (current.state === "loading") return ["Detecting", "Current conversation", "Looking for your conversation…"];
  if (current.state === "unsupported") return ["Unavailable", "Supported sites", "Open ChatGPT, Claude or Gemini."];
  if (current.state === "error") return ["Check source", "Conversation detection", descriptions[current.code] ?? descriptions.worker_request];
  if (current.id) return ["Empty", "Current conversation", current.title || "Untitled conversation"];
  return ["No chat open", "Current conversation", "Open a conversation with messages."];
}

function renderHome() {
  const key = JSON.stringify(source);
  if (sourceSignature !== key) {
    const [label, caption, title] = sourceStatus(source);
    if (source.state === "error") text("home-notice", title);
    else if (source.state === "empty" && source.id) text("home-notice", "No messages were found in this conversation.");
    else text("home-notice", "");
    const name = platforms[source.platform] ?? (source.state === "loading" ? "Active tab" : "Unsupported site");
    $("source-icon").replaceChildren(platformIcon(source.platform, source.state === "error" ? "alert" : "globe"));
    text("platform-name", name);
    text("source-label", source.platform ? "Current source" : "Current tab");
    $("source-status").dataset.state = source.state;
    text("source-status", label);
    text("source-caption", caption);
    text("conversation-title", source.state === "error" ? (source.title || "Couldn’t identify this conversation.") : title);
    $("conversation-title").title = source.title || "";
    sourceSignature = key;
  }
  const choices = Object.keys(platforms).filter((platform) => platform !== source.platform);
  if (!choices.includes(destination)) destination = choices[0];
  renderChoices(choices);
  trigger.disabled = source.state !== "ready";
  $("extract").disabled = trigger.disabled || starting;
  if (trigger.disabled) closeChoices();
}

function renderChoices(choices) {
  const key = choices.join() + destination;
  if (key === choiceSignature) return;
  choiceSignature = key;
  $("destination-value").replaceChildren(platformIcon(destination), platforms[destination]);
  list.replaceChildren(...choices.map((choice) => {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "option";
    option.dataset.destination = choice;
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", String(choice === destination));
    option.tabIndex = -1;
    const label = document.createElement("span");
    label.className = "option-label";
    label.append(platformIcon(choice), platforms[choice]);
    option.append(label, icon("check", "icon check-icon"));
    return option;
  }));
}

function openChoices(last = false) {
  if (trigger.disabled) return;
  list.hidden = false;
  trigger.setAttribute("aria-expanded", "true");
  const below = main.getBoundingClientRect().bottom - trigger.getBoundingClientRect().bottom;
  list.classList.toggle("opens-up", below < list.offsetHeight + 6 &&
    trigger.getBoundingClientRect().top - main.getBoundingClientRect().top >= list.offsetHeight + 6);
  const option = last ? list.lastElementChild : list.querySelector('[aria-selected="true"]');
  option?.focus({ preventScroll: true });
  option?.scrollIntoView({ block: "nearest" });
}

function closeChoices(focus = false) {
  if (list.hidden) return;
  list.hidden = true;
  trigger.setAttribute("aria-expanded", "false");
  if (focus) trigger.focus();
}

function renderProgress() {
  const { stage, unique_messages: count, loading } = run.progress;
  text("message-count", numeric.format(count));
  text("progress-stage", stages[stage] ?? stages.detecting);
  text("history-stage", loading && stage !== "waiting_for_conversation" ? "Waiting for older messages to load." :
    stage === "restoring" ? "Returning to your original scroll position." : "Loading earlier messages when needed.");
  const cancelling = run.cancelling || cancelRequested === run.id;
  $("cancel").disabled = cancelling;
  $("progress-back").disabled = cancelling;
  text("cancel", cancelling ? "Cancelling extraction…" : "Cancel extraction");
}

function renderResults() {
  const { stats, coverage, id, scrollRestored } = run;
  if (resultsRun !== id) {
    resultsRun = id;
    $("partial-confirm").checked = Boolean(workflow);
    text("prepare-error", "");
    selectMode(workflow?.mode ?? "balanced");
  }
  $("coverage").dataset.coverage = coverage.status;
  text("coverage", coverageLabels[coverage.status]);
  const reasons = coverage.reasons?.join(" ") ?? "";
  $("coverage").title = reasons;
  $("coverage").setAttribute("aria-description", reasons);
  text("total", numeric.format(stats.total));
  text("tokens", compact.format(stats.tokens).toLowerCase());
  text("roles", `${compact.format(stats.users)}+${compact.format(stats.assistants)}`);
  $("roles").setAttribute("aria-label", `${stats.users} user messages and ${stats.assistants} assistant messages`);
  $("tokens").title = numeric.format(stats.tokens) + " estimated tokens";
  const partial = coverage.status === "partial";
  const coverageNote = partial ? reasons : "";
  const scrollNote = scrollRestored === false ? "Chrome could not verify scroll restoration." : "";
  $("coverage-note").hidden = !coverageNote && !scrollNote && !partial;
  $("coverage-note").dataset.coverage = coverage.status;
  $("coverage-note").dataset.scroll = String(scrollRestored);
  $("accept-partial").hidden = !partial;
  $("discard-context").hidden = !workflow;
  $("discard-context").disabled = reviewing;
  text("coverage-reason", [coverageNote, scrollNote].filter(Boolean).join(" "));
  renderMode();
}

function renderMode() {
  const blocked = run?.coverage?.status === "partial" && !$("partial-confirm").checked;
  $("modes").disabled = blocked;
  $("prepare").disabled = blocked || reviewing;
  const raw = selectedMode() === "raw";
  text("prepare-label", raw ? "Prepare raw context" : "Generate context");
  $("prepare-icon").setAttribute("href", `assets/ui.svg#${raw ? "arrow" : "sparkle"}`);
  text("prepare-note", raw ? "Full extracted transcript. No AI request." : "Uses your configured AI provider.");
}

function selectMode(mode) {
  document.querySelector(`input[name="mode"][value="${mode}"]`).checked = true;
}

function setWorkflow(next, nextRun) {
  if (next?.textVersion && workflow?.textVersion === next.textVersion && !("text" in next)) next.text = workflow.text;
  workflow = next;
  if (generation && generation.ticket !== next?.ticket) {
    generation.controller.abort();
    generation = undefined;
  }
  if (nextRun) run = nextRun;
  if (!workflow?.text) {
    clearTimeout(editTimer);
    dirtyEdit = false;
    $("edit-text").value = "";
    $("manual-text").value = "";
    text("preview-text", "");
  }
}

function renderWorkflow() {
  const entering = screen !== workflow.phase;
  show(workflow.phase);
  if (workflow.phase === "results") {
    if (entering && workflow.mode) selectMode(workflow.mode);
    renderResults();
    if (entering) text("prepare-error", workflow.generationDetail ?? descriptions[workflow.generationError] ?? "");
  }
  if (workflow.phase === "generating") {
    text("generation-mode", modeName(workflow.mode));
    text("generation-step", generation?.submitted ? `Generating ${workflow.mode} context` : "Preparing AI request");
    text("generation-status", generation?.submitted ? "Waiting for AI response" : "Waiting to submit");
  }
  if (workflow.phase === "preview") {
    const ai = Boolean(workflow.generation);
    text("preview-mode", modeName(workflow.mode));
    text("preview-original-label", ai ? "Original, est." : "Messages");
    text("preview-prepared-label", ai ? "Prepared, est." : "Est. tokens");
    text("preview-reduction-label", ai ? "Reduction" : "Mode");
    text("preview-count", ai ? compact.format(workflow.original).toLowerCase() : numeric.format(run.stats.total));
    text("preview-tokens", compact.format(workflow.tokens).toLowerCase());
    $("preview-count").title = ai ? `${numeric.format(workflow.original)} estimated tokens` : "";
    $("preview-tokens").title = `${numeric.format(workflow.tokens)} estimated tokens`;
    const reduction = workflow.original ? (1 - workflow.tokens / workflow.original) * 100 : null;
    text("preview-reduction", ai ? (reduction === null ? "—" : `${numeric.format(Math.round(reduction * 10) / 10)}%`) : "Raw");
    text("preview-text", workflow.text);
    const notices = [];
    if (run.coverage.status === "partial") notices.push("Partial transcript.");
    if (workflow.redacted) notices.push("Recognized secrets were redacted. Review the updated context.");
    text("preview-notice", notices.join(" "));
    text("confirm-label", run.destination === "copy" ? "Copy context" : `Continue with ${platforms[run.destination]}`);
    text("confirm-note", run.destination === "copy" ? "Copies the approved text to your clipboard." :
      "Send the message yourself when you’re ready.");
    $("edit-context").disabled = reviewing;
    $("change-mode").disabled = reviewing;
    $("preview-back").disabled = reviewing;
    $("confirm-transfer").disabled = reviewing;
    $("confirm-copy").hidden = run.destination === "copy";
    $("confirm-copy").disabled = reviewing;
  }
  if (workflow.phase === "editor") {
    if (entering) {
      $("edit-text").value = workflow.editText ?? workflow.text;
      editNotice = Boolean(workflow.editRedacted);
      dirtyEdit = false;
      text("editor-error", editNotice ? "Recognized secrets were redacted from your retained draft." : "");
    }
    $("done-edit").disabled = reviewing;
    $("cancel-edit").disabled = reviewing;
    $("editor-back").disabled = reviewing;
  }
  if (["transfer", "complete", "transfer-error"].includes(workflow.phase)) renderTransfer(workflow, run, reviewing);
}

function renderIssue() {
  const cancelled = run.status === "cancelled";
  $("issue-badge").dataset.coverage = cancelled ? "" : "failed";
  text("issue-badge", cancelled ? "Cancelled" : "Failed");
  text("issue-title", cancelled ? "Extraction cancelled." : "Couldn’t extract the conversation.");
  const detail = cancelled ? (run.scrollRestored ? "Your original scroll position was restored." :
    "You can retry when you’re ready.") : (run.coverage?.status === "failed" ?
    run.coverage.reasons?.[0] : descriptions[run.code]) ?? descriptions.extractor_failed;
  text("issue-description", [detail, run.scrollRestored === false ? "Chrome could not verify scroll restoration." : ""].filter(Boolean).join(" "));
  $("retry").disabled = source.state !== "ready" || starting;
}

function updateScreen() {
  if (workflow) {
    renderWorkflow();
  } else if (run && run.id !== dismissedRun && run.status === "running") {
    show("progress");
    renderProgress();
  } else if (run && run.id !== dismissedRun && run.status === "ready") {
    show("results");
    renderResults();
  } else if (run && run.id !== dismissedRun) {
    show("issue");
    renderIssue();
  } else {
    show("home");
    renderHome();
  }
}

function highlightDestination(at) {
  if (!at || at === lastHighlight || Date.now() - at > 8000 || source.state !== "ready" || run?.status === "running") return;
  lastHighlight = at;
  dismissedRun = run?.id;
  show("home");
  renderHome();
  trigger.scrollIntoView({ block: "nearest" });
  trigger.classList.add("highlight");
  clearTimeout(highlightTimer);
  highlightTimer = setTimeout(() => trigger.classList.remove("highlight"), 1500);
}

async function refresh(force = false) {
  if (!Number.isInteger(windowId) || (pendingRead && !force)) return;
  const version = ++readVersion;
  pendingRead = version;
  try {
    const response = await request("sidebar:state", { windowId, textVersion: workflow?.textVersion });
    if (version !== readVersion) return;
    if (!response.source?.stale) renderAuth(response.auth ?? { phase: "offline" }, Boolean(response.workflow));
    if (response.workflow) {
      if (workflow && workflow.phase !== response.workflow.phase) focusOnNextScreen = true;
      setWorkflow(response.workflow, response.run);
      updateScreen();
      return;
    }
    if (response.auth?.phase !== "connected" || response.source?.stale) {
      if (["signed-out", "pending"].includes(response.auth?.phase)) setWorkflow(null);
      return;
    }
    if (reviewing) return;
    if (workflow) setWorkflow(null);
    const previousRun = run;
    const previousPlatform = source?.platform;
    source = response.source;
    run = response.run;
    if (run && previousRun?.id !== run.id) destination = run.destination;
    else if (previousPlatform !== source.platform) destination = undefined;
    if (previousRun?.status === "running" && run && run.status !== "running") focusOnNextScreen = true;
    updateScreen();
    highlightDestination(response.highlight);
  } finally {
    if (pendingRead === version) pendingRead = 0;
  }
}

async function transferCommand(type, action) {
  if (reviewing || !workflow || !run) return;
  const previous = screen;
  const runId = run.id;
  reviewing = true;
  readVersion += 1;
  text("transfer-command-error", "");
  text("complete-notice", "");
  updateScreen();
  const response = await request(type, { windowId, runId, action });
  reviewing = false;
  readVersion += 1;
  if (response.ok) {
    focusOnNextScreen = true;
    setWorkflow(response.workflow, response.run);
    if (action === "discard") {
      source = { state: "loading" };
      run = null;
    }
    updateScreen();
    if (response.workflow?.copyRequest) {
      let success = false;
      try {
        await navigator.clipboard.writeText(response.workflow.text);
        success = true;
      } catch {
        // The result screen offers selectable text when Chrome rejects clipboard access.
      }
      await request("raw:clipboard", { windowId, runId, ticket: response.workflow.copyRequest, success });
    }
    void refresh(true);
  } else {
    updateScreen();
    const notice = previous === "preview" ? "preview-notice" :
      previous === "complete" ? "complete-notice" : "transfer-command-error";
    text(notice, descriptions[response.code] ?? descriptions.worker_request);
  }
}

async function startExtraction() {
  if (starting || source?.state !== "ready" || authPhase !== "connected") return;
  const expected = source;
  const target = screen === "issue" ? run?.destination ?? destination : destination;
  starting = true;
  $("retry").disabled = true;
  $("extract").disabled = true;
  const response = await request("extract:start", { windowId, source: expected, destination: target });
  starting = false;
  if (expected.tabId !== source?.tabId || expected.documentKey !== source.documentKey ||
      expected.revision !== source.revision || authPhase !== "connected") return;
  if (response.ok) {
    readVersion += 1;
    run = response.run;
    focusOnNextScreen = true;
    updateScreen();
  } else {
    dismissedRun = run?.id;
    show("home");
    renderHome();
    text("home-notice", descriptions[response.code] ?? descriptions.worker_request);
  }
  void refresh(true);
}

async function cancelExtraction() {
  if (run?.status !== "running" || cancelRequested === run.id) return;
  const id = run.id;
  cancelRequested = id;
  renderProgress();
  const response = await request("extract:cancel", { runId: id });
  if (!response.ok && cancelRequested === id) cancelRequested = null;
  void refresh(true);
}

async function returnHome() {
  if (workflow) {
    if (window.confirm("Discard this extraction and any prepared contexts?")) await review("discard");
    return;
  }
  dismissedRun = run?.id;
  focusOnNextScreen = true;
  updateScreen();
}

async function review(action) {
  if (reviewing || !run) return;
  const previous = screen;
  const payload = { windowId, runId: run.id, action };
  if (action === "prepare") {
    payload.acceptPartial = $("partial-confirm").checked;
    payload.mode = selectedMode();
    text("prepare-error", "");
  }
  if (["done", "cancel"].includes(action)) clearTimeout(editTimer);
  if (action === "done") {
    payload.text = sanitizeText($("edit-text").value);
    payload.modified = editNotice || payload.text !== $("edit-text").value;
  }
  reviewing = true;
  readVersion += 1;
  updateScreen();
  const response = await request(action === "prepare" ? "raw:prepare" : "raw:review", payload);
  reviewing = false;
  readVersion += 1;
  if (response.ok) {
    focusOnNextScreen = true;
    setWorkflow(response.workflow, response.run);
    if (response.generationInput) void generate(response.generationInput, payload.runId, workflow.ticket);
    if (action === "discard") {
      run = null;
      source = { state: "loading" };
      void refresh(true);
    }
    if (action === "done" || action === "cancel") {
      $("edit-text").value = "";
      dirtyEdit = false;
    }
  }
  updateScreen();
  if (!response.ok) {
    const notice = previous === "editor" ? "editor-error" : previous === "preview" ? "preview-notice" : "prepare-error";
    text(notice, descriptions[response.code] ?? descriptions.worker_request);
  }
}

async function finishGeneration(job, result) {
  if (generation !== job) return;
  generation = undefined;
  const response = await request("generation:finish", { windowId, runId: job.runId, ticket: job.ticket, result });
  if (response.ok && workflow?.ticket === job.ticket) {
    readVersion += 1;
    focusOnNextScreen = true;
    setWorkflow(response.workflow, response.run);
    updateScreen();
  }
  void refresh(true);
}

async function generate(input, runId, ticket) {
  const job = { runId, ticket, controller: new AbortController() };
  generation = job;
  let result;
  try {
    const { credential } = await chrome.storage.local.get("credential");
    if (!credential) return await finishGeneration(job, { error: "session_required" });
    const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(125_000)]);
    job.submitted = true;
    if (workflow?.ticket === ticket) renderWorkflow();
    const response = await extensionRequest("generate", { method: "POST", token: credential, body: input, signal });
    result = response.status === 200 ? response.data : [401, 403].includes(response.status) ?
      { error: "session_required" } : {
        error: "invalid_provider_response",
        detail: typeof response.data?.detail === "string" ? response.data.detail : undefined
      };
  } catch (error) {
    result = { error: error.name === "TimeoutError" ? "generation_timeout" : "generation_network" };
  }
  await finishGeneration(job, result);
}

function cancelGeneration() {
  if (generation) {
    const job = generation;
    job.controller.abort();
    return finishGeneration(job, { error: "generation_cancelled" });
  }
  if (workflow?.phase === "generating") {
    generation = { ticket: workflow.ticket, runId: run.id };
    return finishGeneration(generation, { error: "generation_cancelled" });
  }
}

function retainEdit() {
  clearTimeout(editTimer);
  if (!dirtyEdit || workflow?.phase !== "editor" || reviewing) return;
  const input = $("edit-text").value;
  const sanitized = sanitizeText(input);
  void request("raw:review", { windowId, runId: run.id, action: "draft", text: sanitized,
    modified: editNotice || sanitized !== input });
}

trigger.addEventListener("click", () => list.hidden ? openChoices() : closeChoices(true));
trigger.addEventListener("keydown", (event) => {
  if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
  event.preventDefault();
  openChoices(event.key === "ArrowUp");
});
list.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeChoices(true);
    return;
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const option = event.target;
  const next = {
    ArrowDown: option.nextElementSibling ?? list.firstElementChild,
    ArrowUp: option.previousElementSibling ?? list.lastElementChild,
    Home: list.firstElementChild, End: list.lastElementChild
  }[event.key];
  next.focus();
});
list.addEventListener("click", (event) => {
  const option = event.target.closest("[data-destination]");
  if (!option) return;
  destination = option.dataset.destination;
  closeChoices(true);
  renderHome();
});
document.addEventListener("pointerdown", (event) => {
  if (!event.target.closest(".select-wrap")) closeChoices();
});
document.addEventListener("focusin", (event) => {
  if (!event.target.closest(".select-wrap")) closeChoices();
});

$("gate-action").addEventListener("click", async () => renderAuth(await request("auth:start")));
$("extract").addEventListener("click", startExtraction);
$("retry").addEventListener("click", startExtraction);
$("cancel").addEventListener("click", cancelExtraction);
$("progress-back").addEventListener("click", cancelExtraction);
$("results-back").addEventListener("click", returnHome);
$("issue-back").addEventListener("click", returnHome);
$("modes").addEventListener("change", renderMode);
$("partial-confirm").addEventListener("change", renderMode);
$("prepare").addEventListener("click", () => review("prepare"));
$("discard-context").addEventListener("click", () => review("discard"));
$("cancel-generation").addEventListener("click", cancelGeneration);
$("generation-back").addEventListener("click", cancelGeneration);
$("edit-context").addEventListener("click", () => review("editor"));
$("change-mode").addEventListener("click", () => review("results"));
$("preview-back").addEventListener("click", () => review("results"));
$("done-edit").addEventListener("click", () => review("done"));
$("cancel-edit").addEventListener("click", () => review("cancel"));
$("editor-back").addEventListener("click", () => review("cancel"));
$("edit-text").addEventListener("input", () => {
  dirtyEdit = true;
  clearTimeout(editTimer);
  editTimer = setTimeout(retainEdit, 250);
});
$("confirm-transfer").addEventListener("click", () => transferCommand("raw:confirm"));
$("confirm-copy").addEventListener("click", () => transferCommand("raw:confirm", "copy"));
$("copy-fallback").addEventListener("click", () => transferCommand("raw:retry", "copy"));
$("retry-insert").addEventListener("click", () => transferCommand("raw:retry", "insert"));
$("retry-save").addEventListener("click", () => transferCommand("raw:retry", "save"));
$("complete-restart").addEventListener("click", () => transferCommand("raw:retry", "discard"));
$("error-restart").addEventListener("click", () => transferCommand("raw:retry", "discard"));
$("manual-text").addEventListener("focus", (event) => event.target.select());

function onTabActivated(info) {
  if (info.windowId !== windowId) return;
  resetSource();
}
function onTabUpdated(tabId, change) {
  if (tabId !== source?.tabId || (!change.url && change.status !== "loading")) return;
  if (change.url && source.path && new URL(change.url).pathname === source.path) return;
  resetSource();
}
function resetSource() {
  if (authPhase === "connected" && !workflow && !reviewing) {
    source = { state: "loading" };
    run = null;
    updateScreen();
  }
  void refresh(true);
}
chrome.tabs.onActivated.addListener(onTabActivated);
chrome.tabs.onUpdated.addListener(onTabUpdated);
void chrome.windows.getCurrent().then((window) => {
  windowId = window.id;
  void refresh();
}, () => renderAuth({ phase: "offline" }));
const poll = setInterval(() => void refresh(), 850);
window.addEventListener("pagehide", () => {
  retainEdit();
  if (generation) void cancelGeneration();
  clearInterval(poll);
  clearTimeout(highlightTimer);
  chrome.tabs.onActivated.removeListener(onTabActivated);
  chrome.tabs.onUpdated.removeListener(onTabUpdated);
}, { once: true });
