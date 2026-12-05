const extract = document.querySelector("#extract");
const download = document.querySelector("#download");
const status = document.querySelector("#status");
const coverageNote = document.querySelector("#coverage");
const diagnosticsText = document.querySelector("#diagnostics");
const copyStatus = document.querySelector("#copy-status");
const version = chrome.runtime.getManifest().version;
const platforms = {
  "https://chatgpt.com": "chatgpt", "https://claude.ai": "claude", "https://gemini.google.com": "gemini"
};
const stages = {
  detecting: "Detecting conversation and message layout",
  waiting_for_conversation: "Waiting for conversation messages",
  reading_visible: "Reading visible messages",
  scrolling_up: "Scrolling toward the oldest messages",
  checking_top: "Checking the start of the conversation",
  scrolling_down: "Scrolling toward the latest messages",
  checking_bottom: "Checking the end of the conversation",
  restoring: "Restoring the scroll position",
  finalizing: "Checking transcript coverage"
};
let resultUrl;
let activeRun;

function showDiagnostics(report) {
  diagnosticsText.textContent = JSON.stringify({ prototype_version: version, ...report }, null, 2);
}

function showCoverage(coverage) {
  document.body.dataset.coverage = coverage.status;
  const labels = { complete: "Complete within the active text branch", best_effort: "Best effort", partial: "Partial", failed: "Failed" };
  coverageNote.textContent = coverage.status === "failed"
    ? labels.failed : [labels[coverage.status], ...coverage.reasons].join(" · ");
  coverageNote.hidden = false;
}

function fail(message, platform) {
  const coverage = { status: "failed", reasons: [message] };
  status.textContent = message;
  showCoverage(coverage);
  showDiagnostics({ platform, conversation_id: null, coverage, errors: [message] });
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!activeRun || activeRun.id !== message?.memrelayRun || activeRun.tabId !== sender.tab?.id ||
      activeRun.documentId !== sender.documentId) return;
  const { stage, unique_messages: count, loading } = message.progress;
  const label = stages[stage];
  if (label) {
    status.textContent = `${label}… ${count} unique ${count === 1 ? "message" : "messages"} collected.` +
      (loading ? " Waiting for the page to load." : "");
  }
});

document.querySelector("#copy-diagnostics").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(diagnosticsText.textContent);
    copyStatus.textContent = "Copied.";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(diagnosticsText);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    copyStatus.textContent = document.execCommand("copy") ? "Copied." : "Report selected. Press Ctrl+C to copy.";
  }
});

extract.addEventListener("click", async () => {
  extract.disabled = true;
  download.hidden = true;
  coverageNote.hidden = true;
  delete document.body.dataset.coverage;
  copyStatus.textContent = "";
  showDiagnostics({});
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  status.textContent = "Opening the active conversation…";
  let platform = null;
  let stage = "finding the active tab";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    platform = tab?.url ? platforms[new URL(tab.url).origin] ?? null : null;
    if (!platform) {
      fail("Open a ChatGPT, Claude or Gemini conversation first.", platform);
      return;
    }
    stage = "injecting the extractor";
    const [{ documentId }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["extractor.js"] });
    activeRun = { id: crypto.randomUUID(), tabId: tab.id, documentId };
    stage = "reading the conversation";
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, documentIds: [documentId] },
      args: [activeRun.id],
      func: (runId) => globalThis.MemRelayPrototype.extract({
        onProgress: (progress) => chrome.runtime.sendMessage({ memrelayRun: runId, progress }).catch(() => {})
      })
    });
    activeRun = null;
    if (!result) {
      fail("The extraction script returned no result. Reload the conversation and try again.", platform);
      return;
    }
    const { diagnostics, ...transcript } = result;
    showDiagnostics(diagnostics);
    showCoverage(transcript.coverage);
    if (transcript.error) {
      status.textContent = transcript.error;
      return;
    }
    const total = transcript.messages.length;
    const users = transcript.messages.filter((message) => message.role === "user").length;
    status.textContent = `${total} ${total === 1 ? "message" : "messages"} extracted · ${users} user · ${total - users} assistant`;
    resultUrl = URL.createObjectURL(new Blob([JSON.stringify(transcript, null, 2)], { type: "application/json" }));
    download.href = resultUrl;
    download.download = `memrelay-${transcript.platform}-${transcript.conversation_id}.json`;
    download.hidden = false;
  } catch (error) {
    // Chrome errors can include complete tab URLs. Report recognized causes without interpolating them.
    const details = error?.message ?? "";
    const cause = /Cannot access contents|host permission/i.test(details) ? "Chrome denied access to the conversation tab." :
      /No (?:tab|document|frame)|frame.*removed/i.test(details) ? "The conversation tab or document was closed or replaced." :
      "Chrome did not complete the extraction request.";
    fail(`Extraction stopped while ${stage}. ${cause}`, platform);
  } finally {
    activeRun = null;
    extract.disabled = false;
  }
});

showDiagnostics({});
