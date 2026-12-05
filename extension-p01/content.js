(() => {
  if (globalThis.memRelayContent) return;
  globalThis.memRelayContent = true;
  let disposed = false;
  let host;
  let authenticated = false;
  let checkingOverlay = false;
  let active;
  let route;
  let routeSince = performance.now();
  let previousRow;
  let row;
  let sourceRevision = 0;
  const documentKey = crypto.randomUUID();

  // Presence checks look only at DOM containers. The prototype reads their contents on demand.
  const messageLandmarks = {
    chatgpt: '[data-message-author-role], [data-message-role], [data-content-search-unit-key], ' +
      '[data-chatgpt-search-unit-key], [data-testid^="conversation-turn-"], [data-turn-id], ' +
      '[data-turn], [data-conversation-transcript] > li, [data-assistant-markdown-root], ' +
      '[data-response-body], [data-user-message-bubble], main .markdown.prose',
    claude: '[data-testid="user-message"], [data-testid="assistant-message"], [data-index] .font-claude-response',
    gemini: "user-query, model-response"
  };
  const loadingLandmarks = '[data-testid="conversation-loading"], [data-testid="conversation-history-loading"], ' +
    '[data-testid="loading-older-messages"], main[aria-busy="true"], #chat-history[aria-busy="true"], ' +
    'main [role="progressbar"], #chat-history [role="progressbar"]';
  const visible = (node) => !node.closest('nav, aside, [role="dialog"], [hidden], [inert], [aria-hidden="true"]') &&
    node.checkVisibility({ checkVisibilityCSS: true });

  function identify() {
    if (typeof globalThis.MemRelayPrototype?.identify !== "function" ||
        typeof globalThis.MemRelayPrototype?.extract !== "function") return { state: "error", code: "extractor_missing" };
    if (typeof globalThis.MemRelay?.redact !== "function") return { state: "error", code: "redaction_missing" };
    const conversation = MemRelayPrototype.identify();
    if (!conversation) return { state: "unsupported" };
    const { platform, conversation_id: id } = conversation;
    if (route !== id) {
      if (route !== undefined) {
        previousRow = row;
        routeSince = performance.now();
      }
      route = id;
      sourceRevision += 1;
    }
    const source = {
      platform, id, documentKey, revision: sourceRevision, path: location.pathname,
      title: MemRelay.redact(conversation.title || "").slice(0, 255)
    };
    if (!id) return { ...source, state: "empty" };
    const loading = [...document.querySelectorAll(loadingLandmarks)].some(visible);
    row = [...document.querySelectorAll(messageLandmarks[platform])].find(visible);
    const elapsed = performance.now() - routeSince;
    if (previousRow && row === previousRow && elapsed >= 4500) {
      return { ...source, state: "error", code: "stale_document" };
    }
    if (document.readyState === "loading" || loading || elapsed < 650 || (row && row === previousRow)) {
      return { ...source, state: "loading" };
    }
    if (row) {
      previousRow = null;
      return { ...source, state: "ready" };
    }
    return { ...source, state: elapsed < 4500 ? "loading" : "empty" };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (active) active.cancelled = true;
    clearInterval(poll);
    window.removeEventListener("focus", refreshOverlay);
    document.removeEventListener("visibilitychange", refreshOverlay);
    host?.remove();
    try { chrome.runtime.onMessage.removeListener(receive); } catch { /* The old context is gone. */ }
    globalThis.memRelayContent = false;
  }

  function invalidated(error) {
    if (/extension context invalidated/i.test(error?.message ?? "") || !chrome.runtime?.id) dispose();
  }

  async function send(message) {
    if (disposed) return;
    try {
      return await chrome.runtime.sendMessage(message);
    } catch (error) {
      invalidated(error);
    }
  }

  async function refreshOverlay() {
    if (disposed || document.hidden || checkingOverlay) return;
    checkingOverlay = true;
    try {
      applyOverlay(await send({ type: "overlay:state" }));
    } catch (error) {
      invalidated(error);
    } finally {
      checkingOverlay = false;
    }
  }

  function applyOverlay(state) {
    if (disposed || !state?.phase) return;
    authenticated = state.phase === "connected";
    if (state.overlay && !host?.isConnected) {
      host = mountMemRelayShortcut(() => {
        void send({ type: "overlay:click", authenticated }).then((result) => {
          const button = host?.shadowRoot.querySelector("button");
          if (button && result?.notice) button.title = result.notice;
          if (button && result?.ok === false) button.title = "Open MemRelay from the Chrome toolbar.";
        });
      }, dispose);
    } else if (!state.overlay) {
      host?.remove();
    }
  }

  async function extract(run) {
    let lastProgress = 0;
    let result;
    try {
      const transcript = await MemRelayPrototype.extract({
        timeoutMs: run.timeoutMs,
        isCancelled: () => run.cancelled || disposed || location.pathname !== run.path,
        onProgress(progress) {
          const now = performance.now();
          if (progress.stage === run.stage && now - lastProgress < 250) return;
          lastProgress = now;
          run.stage = progress.stage;
          void send({ type: "extract:progress", documentKey, runId: run.id, progress });
        }
      });
      const source = identify();
      if (run.cancelled) {
        result = { error: "cancelled", scrollRestored: transcript?.diagnostics?.scroll_restored };
      } else if (source.id !== run.conversationId || source.revision !== run.revision || source.path !== run.path) {
        result = { error: "source_changed" };
      } else if (!Array.isArray(transcript?.messages) || !transcript.messages.length || transcript.coverage?.status === "failed") {
        result = { error: "extractor_failed", coverage: transcript?.coverage, scrollRestored: transcript?.diagnostics?.scroll_restored };
      } else {
        result = {
          title: MemRelay.redact(transcript.title || source.title).slice(0, 255),
          coverage: transcript.coverage,
          scrollRestored: transcript.diagnostics?.scroll_restored,
          messages: transcript.messages.map(({ id, id_kind, role, sequence, content, complete }) => ({
            id: id ? MemRelay.redact(id) : null, id_kind, role, sequence, content: MemRelay.redact(content), complete
          }))
        };
      }
    } catch {
      result = { error: "extractor_failed" };
    } finally {
      active = null;
      await send({ type: "extract:finish", documentKey, runId: run.id, result });
    }
  }

  function receive(message, sender, respond) {
    if (disposed || sender.id !== chrome.runtime.id || sender.tab) return;
    try {
      if (message.type === "content:auth") {
        applyOverlay(message.state);
        respond({ ok: true });
      }
      if (message.type === "content:identify") respond(identify());
      if (message.type === "content:start") {
        const source = identify();
        if (active) respond({ ok: false, code: "already_running" });
        else if (source.state !== "ready" || source.id !== message.conversationId ||
                 source.path !== message.path || source.revision !== message.revision || documentKey !== message.documentKey) {
          respond({ ok: false, code: "source_changed" });
        } else {
          active = {
            id: message.runId, conversationId: source.id, path: source.path,
            revision: source.revision, timeoutMs: message.timeoutMs, cancelled: false
          };
          const run = active;
          respond({ ok: true });
          setTimeout(() => void extract(run), 0);
        }
      }
      if (message.type === "content:cancel") {
        if (active?.id === message.runId) active.cancelled = true;
        respond({ ok: Boolean(active?.cancelled) });
      }
    } catch {
      respond({ state: "error", ok: false, code: "content_error" });
    }
  }

  chrome.runtime.onMessage.addListener(receive);
  window.addEventListener("focus", refreshOverlay);
  document.addEventListener("visibilitychange", refreshOverlay);
  const poll = setInterval(refreshOverlay, 15000);
  void refreshOverlay();
})();
