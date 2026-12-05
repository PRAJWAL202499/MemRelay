function createMemRelayExtractor() {
  const searchUnits = ["data-content-search-unit-key", "data-chatgpt-search-unit-key"];
  const searchSelectors = searchUnits.flatMap((attr) => ["user", "assistant"].map((role) => "[" + attr + '$=":' + role + '"]'));
  const searchRole = (node) => searchUnits.map((attr) => node.getAttribute(attr)?.split(":").at(-1))
    .find((role) => role === "user" || role === "assistant");
  const chatgptRole = (node) => [searchRole(node), node.dataset.messageAuthorRole, node.dataset.messageRole, node.dataset.turn]
    .find((role) => role === "user" || role === "assistant");
  const timeline = '[data-app-action-timeline-scroll]';
  const responseBlocks = '[data-response-body], [data-markdown-text-style="assistant-message"]';
  const chatgptTurns = ['[data-testid^="conversation-turn-"]', '[data-turn-id]', 'article[data-turn]', 'section[data-turn]',
    '[data-conversation-transcript] > li', '[data-conversation-transcript] > [role="listitem"]'];
  const chatgptTurn = chatgptTurns.join(", ");
  const chatgptRoot = '[data-conversation-transcript], #thread, main, [role="main"]';
  const chatgptAssistantMarkers = ['[data-response-body]', '[data-markdown-text-style="assistant-message"]',
    '[data-assistant-markdown-root]', '[data-assistant-markdown]', '[data-message-model-slug]'];
  const chatgptAssistantMarker = chatgptAssistantMarkers.join(", ");
  const chatgptAttribution = '[data-message-attribution], h4.sr-only';
  const chatgptUserBodies = ['[data-user-message-bubble]', '[data-testid="collapsible-user-message-content"]',
    '.rich-text-user-turn', '.whitespace-pre-wrap', '[data-user-message-copy]', '[data-message-text]'];
  const chatgptProseSelectors = [':is(' + chatgptRoot + ') .markdown.prose',
    ':is([data-testid^="conversation-turn-"], [data-turn-id]) :is(.markdown, .prose)'];
  const chatgptProse = chatgptProseSelectors.join(", ");
  const sites = {
    "https://chatgpt.com": {
      name: "chatgpt",
      route: /^\/(?:(?:g\/[\w-]+\/)?c|uc)\/([\w-]+)\/?$/,
      messages: [...searchSelectors, '[data-chatgpt-search-message-ids]', '[data-chatgpt-selection-message-id]',
        '[data-message-author-role="user"]', '[data-message-author-role="assistant"]',
        '[data-message-role="user"]', '[data-message-role="assistant"]', '[data-turn="user"]', '[data-turn="assistant"]',
        '[data-user-message-bubble]', ...chatgptAssistantMarkers, ...chatgptTurns,
        'main article', ':is(main, [role="main"]) [role="article"]', ...chatgptProseSelectors],
      stop: '[data-testid="stop-button"], #composer-submit-button[aria-label^="Stop" i]',
      loading: '[data-testid="conversation-loading"], [data-testid="conversation-history-loading"], ' +
        '[data-testid="loading-older-messages"]',
      moreHistory: '[data-testid="load-older-messages"]',
      root: chatgptRoot,
      boundaryWaitMs: 1000,
      scroller: timeline,
      discover: chatgptRows,
      state: chatgptState
    },
    "https://claude.ai": {
      name: "claude",
      route: /^\/chat\/([\w-]+)\/?$/,
      messages: '[data-testid="user-message"], [data-testid="assistant-message"], [data-index] .font-claude-response',
      scroller: '[data-virtuoso-scroller="true"]',
      stop: 'button[aria-label="Stop response" i], button[data-testid="stop-button"]',
      row(node) {
        const role = node.dataset.testid === "user-message" ? "user" : "assistant";
        const turn = node.closest('[data-index], [role="row"], [data-testid="transcript-row"]');
        const index = turn?.dataset.index;
        const ariaIndex = turn?.getAttribute("aria-rowindex");
        return {
          role, id: node.dataset.messageId || node.closest("[data-turn-key]")?.dataset.turnKey ||
            turn?.dataset.turnKey,
          position: /^\d+$/.test(index ?? "") ? Number(index) + 1 :
            /^[1-9]\d*$/.test(ariaIndex ?? "") ? Number(ariaIndex) : null,
          body: role === "user" ? node : visibleChild(node, ".standard-markdown, .progressive-markdown, .prose") ?? node,
          streaming: Boolean(node.closest('[data-perf-row-streaming="true"], [data-is-streaming="true"]'))
        };
      }
    },
    "https://gemini.google.com": {
      name: "gemini",
      route: /^\/(?:u\/\d+\/)?app\/([\w-]+)\/?$/,
      messages: "user-query, model-response",
      scroller: ".chat-history-scroll-container, #chat-history",
      stop: 'button.stop-button, button[aria-label="Stop response" i]',
      row(node) {
        const role = node.localName === "user-query" ? "user" : "assistant";
        const turnId = node.closest(".conversation-container[id]")?.id;
        const body = role === "user" ? visibleChild(node, ".query-text") ?? visibleChild(node, "user-query-content") :
          visibleChild(node, ".presented-response-container message-content .markdown") ??
          visibleChild(node, "message-content .markdown, .model-response-text, message-content");
        return {
          role, id: node.dataset.messageId || (turnId && turnId + ":" + role), position: null,
          body, streaming: Boolean(node.closest('[aria-busy="true"]') ||
            node.querySelector('.response-streaming, [data-test-id="response-loading"]'))
        };
      }
    }
  };

  const excluded = 'aside, nav, [role="navigation"], [role="dialog"], [contenteditable="true"], [hidden], [inert], [aria-hidden="true"]';
  const decoration = 'button, svg, script, style, textarea, [role="toolbar"], [data-message-content-controls], ' +
    '[data-message-actions], [data-message-attribution], h4[data-conversation-role], [popover], ' +
    '[data-testid="collapsible-user-message-toggle"], ' +
    '[data-testid="copy-turn-action-button"], [data-testid="good-response-turn-action-button"], ' +
    '[data-testid="bad-response-turn-action-button"], [data-testid="regenerate-turn-action-button"], ' +
    '.sr-only, .cdk-visually-hidden, thinking-overlay, sources-list';

  function visible(node) {
    if (!node || node.closest(excluded)) return false;
    while (node && getComputedStyle(node).display === "contents") node = node.parentElement;
    if (!node) return false;
    if (typeof node.checkVisibility === "function") return node.checkVisibility({ checkVisibilityCSS: true });
    const style = getComputedStyle(node);
    return style.display !== "none" && style.visibility !== "hidden" && style.visibility !== "collapse";
  }

  function visibleChild(node, selector) {
    return [...node.querySelectorAll(selector)].find(visible);
  }

  function chatgptRows(candidates, diagnostics) {
    const owners = new Map();
    const rows = [];
    const candidateSet = new Set(candidates);
    const userMarker = chatgptUserBodies.slice(0, 3).join(", ");
    const streaming = '.result-streaming, [aria-busy="true"], [data-message-complete="false"]';
    let aliases = 0;
    const idValue = (value) => /^[\w-]{1,255}$/.test(value ?? "") ? value : null;
    function searchId(node) {
      const raw = node.dataset.chatgptSearchMessageIds;
      if (!raw) return null;
      const ids = new Set(raw.match(/[\w-]+/g) ?? []);
      return ids.size === 1 ? idValue([...ids][0]) : null;
    }

    function labelledRole(node) {
      const labelId = node.getAttribute("aria-labelledby");
      const label = node.getAttribute("aria-label") || (labelId && document.getElementById(labelId)?.textContent);
      const names = [label];
      for (const heading of node.querySelectorAll(chatgptAttribution)) {
        let parent = heading.parentElement;
        while (parent && parent !== node && !candidateSet.has(parent)) parent = parent.parentElement;
        if (parent === node) names.push(heading.textContent);
      }
      for (const name of names) {
        const text = name?.trim();
        if (/^(?:ChatGPT(?: said)?|Assistant)\s*:?$/i.test(text ?? "")) return "assistant";
        if (/^You(?: said)?\s*:?$/i.test(text ?? "")) return "user";
      }
    }

    for (const node of candidates) {
      const turn = node.closest(chatgptTurn);
      const declared = chatgptRole(node);
      if (!declared && !turn && !node.closest(chatgptRoot)) continue;
      let parent = node.parentElement;
      while (parent && !owners.has(parent)) parent = parent.parentElement;
      const enclosing = owners.get(parent);
      let role = declared;
      if (!role && node.matches("[data-user-message-bubble]")) role = "user";
      if (!role && node.matches(chatgptAssistantMarker)) role = "assistant";
      if (!role && enclosing?.unit && node.hasAttribute("data-chatgpt-selection-message-id")) role = enclosing.role;
      if (!role && !node.matches(chatgptProse)) role = labelledRole(node);
      if (!role && node === turn && !node.querySelector('[data-message-author-role="user"], ' +
          '[data-message-role="user"], [data-turn="user"], ' + userMarker) &&
          [...node.querySelectorAll(chatgptProse)].some((body) => body.closest(chatgptTurn) === node &&
            !body.closest("[data-writing-block]") && visible(body))) {
        role = "assistant";
      }
      if (!role && node.matches(chatgptProse) && !node.closest(userMarker + ", [data-writing-block]")) {
        // Prose inside a user message can be a rendered user prompt. An independent
        // transcript turn can use the same markup without an explicit role.
        role = enclosing && enclosing.turn === turn ? enclosing.role : "assistant";
      }
      if (!role) continue;

      const unit = searchRole(node);
      const messageId = searchId(node) || idValue(node.dataset.chatgptSelectionMessageId) || node.dataset.messageId;
      const elementId = node.hasAttribute("data-message-role") ? node.id : "";
      const sameTurnId = turn?.dataset.turnId && turn.dataset.turnId === enclosing?.turn?.dataset.turnId;
      const separateTurn = turn === node && turn !== enclosing?.turn && !sameTurnId;
      const distinctId = messageId && enclosing?.messageId && messageId !== enclosing.messageId;
      if (enclosing?.role === role && !separateTurn && (!distinctId || (enclosing.unit && !unit))) {
        enclosing.messageId ||= messageId;
        enclosing.elementId ||= elementId;
        enclosing.streaming ||= node.matches(streaming);
        enclosing.unit ||= unit;
        owners.set(node, enclosing);
        aliases++;
        continue;
      }
      const index = turn?.dataset.testid?.match(/^conversation-turn-(\d+)$/)?.[1];
      const ariaIndex = node.getAttribute("aria-rowindex") ?? turn?.getAttribute("aria-rowindex");
      const row = {
        node, role, turn, messageId, elementId, body: node, unit,
        position: /^[1-9]\d*$/.test(ariaIndex ?? "") ? Number(ariaIndex) : index == null ? null : Number(index) + 1,
        streaming: Boolean(node.closest(streaming))
      };
      rows.push(row);
      owners.set(node, row);
    }
    diagnostics.deduplication.peak_nested_aliases = Math.max(diagnostics.deduplication.peak_nested_aliases, aliases);

    const messageNodes = new Set(rows.map((row) => row.node));
    const messagesPerTurn = new Map();
    for (const row of rows) {
      if (row.turn) messagesPerTurn.set(row.turn, (messagesPerTurn.get(row.turn) ?? 0) + 1);
    }
    for (const row of rows) {
      const turnId = messagesPerTurn.get(row.turn) === 1 ? row.turn.dataset.turnId : null;
      const pairedTurnKey = row.unit === "user" ? row.node.closest("[data-turn-key]")?.dataset.turnKey : null;
      const promptId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(pairedTurnKey ?? "") ? pairedTurnKey : null;
      row.id = row.messageId || row.elementId || turnId || promptId;
      row.messageNodes = messageNodes;
      if (row.role !== "user") {
        if (row.unit) {
          const blocks = [...row.node.querySelectorAll(responseBlocks)].filter((block) => {
            let parent = block.parentElement;
            while (parent && !messageNodes.has(parent) && !parent.matches(responseBlocks)) parent = parent.parentElement;
            return parent === row.node && visible(block);
          });
          row.contentBlocks = blocks.length || (row.node.matches(responseBlocks) ? 1 : 0);
          if (blocks.length) row.bodies = blocks;
        }
        continue;
      }
      for (const selector of chatgptUserBodies) {
        const body = row.node.matches(selector) ? row.node : [...row.node.querySelectorAll(selector)].find((node) => {
          let parent = node;
          while (parent && !messageNodes.has(parent)) parent = parent.parentElement;
          return parent === row.node && visible(node);
        });
        if (body) {
          row.body = body;
          break;
        }
      }
    }
    return rows;
  }

  function delimited(text, minimum = 1) {
    let size = minimum;
    for (const match of text.matchAll(/\x60+/g)) size = Math.max(size, match[0].length + 1);
    return "\x60".repeat(size);
  }

  function markdown(body, messageNodes) {
    function read(node) {
      if (node.nodeType === Node.TEXT_NODE) return node.nodeValue;
      if (node.nodeType !== Node.ELEMENT_NODE || !visible(node)) return "";
      if (node !== body && messageNodes?.has(node)) return "";
      // ChatGPT sometimes renders the actual prompt bubble as a button.
      if (node.matches(decoration) && !(node === body && node.matches("button[data-user-message-bubble]"))) return "";
      const tag = node.localName;
      if (tag === "br") return "\n";
      if (node.matches(".katex, math")) {
        const latex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent.trim() ||
          node.getAttribute("alttext")?.trim();
        if (latex) {
          return node.closest('.katex-display, math[display="block"]')
            ? "\n\n$$\n" + latex + "\n$$\n\n" : "$" + latex + "$";
        }
        if (tag === "math") return node.textContent;
      }
      if (tag === "code-block") {
        const pre = visibleChild(node, "pre");
        if (pre) return read(pre);
      }
      if (tag === "pre") {
        const code = node.querySelector(".cm-content") ?? visibleChild(node, "pre code, pre, code") ?? node;
        const header = node.querySelector(".sticky");
        const language = code.dataset.codeLanguage || code.dataset.language || node.dataset.language ||
          ([...code.classList, ...node.classList].find((name) => /^language-[\w+#.-]+$/.test(name))?.slice(9) ??
          node.closest("code-block")?.querySelector(".code-block-decoration span")?.textContent.trim().toLowerCase() ??
          (header ? read(header).trim().toLowerCase() : ""));
        const value = (code.innerText || code.textContent).replace(/\n$/, "");
        if (!value.trim()) return "";
        const fence = delimited(value, 3);
        return "\n\n" + fence + (/^[\w+#.-]+$/.test(language) ? language : "") + "\n" + value + "\n" + fence + "\n\n";
      }
      if (tag === "table") {
        const rows = [...node.rows].filter(visible).map((row) => {
          const cells = [...row.cells].filter(visible);
          return { header: row.parentElement.matches("thead") || cells.some((cell) => cell.matches("th")),
            cells: cells.map((cell) => read(cell).trim().replace(/\s*\n+\s*/g, "<br>").replaceAll("|", "\\|")) };
        }).filter((row) => row.cells.length);
        if (rows.length) {
          const width = Math.max(...rows.map((row) => row.cells.length));
          const header = rows[0].header ? rows.shift().cells : [];
          const line = (cells) => "| " + Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ") + " |";
          const result = [line(header), line(Array(width).fill("---")), ...rows.map((row) => line(row.cells))];
          const caption = node.caption ? read(node.caption).trim() : "";
          return "\n\n" + (caption ? caption + "\n\n" : "") + result.join("\n") + "\n\n";
        }
      }
      const text = [...node.childNodes].map(read).join("");
      if (!text.trim()) return text;
      const trimmed = text.trim();
      if (/^h[1-6]$/.test(tag)) return "\n\n" + "#".repeat(Number(tag[1])) + " " + trimmed + "\n\n";
      if (tag === "strong" || tag === "b") return text.replace(trimmed, "**" + trimmed + "**");
      if (tag === "em" || tag === "i") return text.replace(trimmed, "*" + trimmed + "*");
      if (tag === "code") {
        const fence = delimited(trimmed);
        const padding = /^\x60|\x60$/.test(trimmed) ? " " : "";
        return text.replace(trimmed, fence + padding + trimmed + padding + fence);
      }
      if (tag === "a" && /^https?:/.test(node.href)) return "[" + trimmed + "](<" + node.href + ">)";
      if (tag === "blockquote") return "\n\n" + trimmed.split("\n").map((line) => "> " + line).join("\n") + "\n\n";
      if (tag === "li" && node !== body) {
        const list = node.parentElement;
        const marker = list?.matches("ol")
          ? ((Number(list.getAttribute("start") ?? 1) || 1) + [...list.children].indexOf(node)) + "." : "-";
        return "\n" + marker + " " + trimmed.replace(/\n/g, "\n" + " ".repeat(marker.length + 1));
      }
      return /^(p|div|ul|ol|section|article|figure|figcaption|details|summary)$/.test(tag)
        ? "\n\n" + trimmed + "\n\n" : text;
    }
    if (!body) return "";
    if (body.matches(".query-text") && body.querySelector(".query-text-line")) {
      return [...body.querySelectorAll(".query-text-line")].map((line) => line.textContent.trimEnd()).join("\n").trim();
    }
    return read(body).trim();
  }

  function getConversationId(site) {
    const id = location.pathname.match(site.route)?.[1];
    return id?.length <= 255 ? id : null;
  }

  function identify() {
    const site = sites[location.origin];
    if (!site) return null;
    const id = getConversationId(site);
    const title = document.title.replace(/\s*[-–—|]\s*(ChatGPT|Claude|(?:Google )?Gemini)\s*$/i, "").trim();
    return { platform: site.name, conversation_id: id, title };
  }

  function readWindow(site, diagnostics, stopAtTail = false) {
    const selectors = Array.isArray(site.messages) ? site.messages : site.messages.split(", ");
    const activeTimeline = site.discover && (visibleChild(document, timeline + '[role="region"]') ||
      [...document.querySelectorAll(timeline)].find((node) => visible(node) && node.clientHeight > 0));
    const candidates = [...(activeTimeline || document).querySelectorAll(selectors.join(", "))];
    for (const selector of selectors) {
      const matches = candidates.filter((node) => node.matches(selector)).length;
      if (matches && !diagnostics.matched_selectors.includes(selector)) diagnostics.matched_selectors.push(selector);
      diagnostics.selector_peak_matches[selector] = Math.max(diagnostics.selector_peak_matches[selector] ?? 0, matches);
    }
    diagnostics.peak_selector_matches = Math.max(diagnostics.peak_selector_matches, candidates.length);
    const visibleNodes = new Set();
    const hidden = { user: 0, assistant: 0 };
    for (const node of candidates) {
      if (visible(node)) {
        visibleNodes.add(node);
      } else if (site.discover && node.closest(chatgptRoot)) {
        const role = chatgptRole(node) ?? (node.matches(chatgptAssistantMarker) ? "assistant" : null);
        if (role) hidden[role]++;
      }
    }
    for (const role of ["user", "assistant"]) {
      diagnostics.peak_hidden_candidates_by_role[role] = Math.max(diagnostics.peak_hidden_candidates_by_role[role], hidden[role]);
    }
    const rows = site.discover ? site.discover([...visibleNodes], diagnostics) : [...visibleNodes].filter((node) => {
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        if (visibleNodes.has(parent)) return false;
      }
      return true;
    }).map((node) => ({ node, ...site.row(node) }));
    if (activeTimeline && getComputedStyle(activeTimeline).flexDirection === "column-reverse") {
      rows.sort((left, right) => left.node.getBoundingClientRect().top - right.node.getBoundingClientRect().top);
    }
    return rows.map((row, index) => {
      const content = row.bodies
        ? row.bodies.map((body) => markdown(body, row.messageNodes)).filter(Boolean).join("\n\n")
        : markdown(row.body, row.messageNodes);
      const streaming = row.streaming || (stopAtTail && row.role === "assistant" && index === rows.length - 1);
      const rejection = row.body ? (content ? null : "No readable text") : "Message body missing";
      return {
        node: row.node, id: row.id, role: row.role, position: row.position, content,
        complete: Boolean(content && !streaming), rejection, contentBlocks: row.contentBlocks
      };
    });
  }

  function chatgptState(id, rendered) {
    const script = document.querySelector('script#__NEXT_DATA__[type="application/json"]');
    if (!script || script.textContent.length > 10_000_000) return null;
    let conversation;
    try {
      const props = JSON.parse(script.textContent)?.props?.pageProps;
      conversation = props?.conversation ?? props?.serverResponse?.data;
    } catch {
      return null;
    }
    if ((conversation?.conversation_id ?? conversation?.id) !== id || !conversation.current_node ||
        !conversation.mapping || typeof conversation.mapping !== "object") return null;

    const selected = [];
    const visited = new Set();
    const messageIds = new Set();
    let key = conversation.current_node;
    let omitted = false;
    while (key != null) {
      if (typeof key !== "string" || visited.has(key) || !Object.hasOwn(conversation.mapping, key)) return null;
      visited.add(key);
      const entry = conversation.mapping[key];
      if (!entry || typeof entry !== "object" || !Object.hasOwn(entry, "parent")) return null;
      const message = entry.message;
      const role = message?.author?.role;
      if (["user", "assistant"].includes(role) && !message.metadata?.is_visually_hidden_from_conversation &&
          (message.recipient == null || message.recipient === "all")) {
        const parts = message.content?.parts;
        const text = Array.isArray(parts) ? parts.filter((part) => typeof part === "string").join("\n\n").trim() : "";
        if (!text || !message.id || messageIds.has(message.id)) {
          omitted = true;
        } else {
          messageIds.add(message.id);
          omitted ||= parts.some((part) => typeof part !== "string");
          selected.push({
            id: message.id, id_kind: "site", role, content: text,
            complete: message.status === "finished_successfully" || message.end_turn === true || role === "user"
          });
        }
      }
      key = entry.parent;
    }
    const compare = (value) => value.replace(/\s+/g, " ").trim();
    if (omitted || selected.some((row) => !row.complete) || rendered.some((row) => !row.complete)) return null;
    selected.reverse();
    let matched = -1;
    for (const row of rendered) {
      matched = selected.findIndex((message, index) => index > matched && (!row.id || row.id === message.id) &&
        row.role === message.role && compare(row.content) === compare(message.content));
      if (matched === -1) return null;
    }
    return selected.length ? { title: conversation.title, messages: selected } : null;
  }

  function transcriptScroller(site, rows) {
    const message = rows.find((row) => row.content)?.node ?? rows[0]?.node;
    const containsTranscript = (node) => rows.every((row) => node.contains(row.node));
    const preferred = site.scroller && (message?.closest(site.scroller) ?? visibleChild(document, site.scroller));
    if (preferred && visible(preferred) && containsTranscript(preferred)) {
      return { node: preferred, strategy: site.scroller };
    }
    for (let parent = message?.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      if (/^(auto|scroll|overlay)$/.test(getComputedStyle(parent).overflowY) && parent.clientHeight &&
          parent.scrollHeight > parent.clientHeight + 2 && containsTranscript(parent)) {
        return { node: parent, strategy: "nearest scrollable transcript ancestor" };
      }
    }
    return message && document.scrollingElement ? { node: document.scrollingElement, strategy: "document" } : null;
  }

  function waitForTranscript(root, waitMs, remainingMs, landmarks) {
    return new Promise((resolve) => {
      let quietTimer;
      const quiet = () => {
        clearTimeout(quietTimer);
        quietTimer = setTimeout(finish, waitMs);
      };
      const matches = (node) => node.nodeType === Node.ELEMENT_NODE &&
        (node.matches(landmarks) || Boolean(node.querySelector(landmarks)));
      const observer = new MutationObserver((changes) => {
        if (changes.some(({ target, type, attributeName, addedNodes, removedNodes }) => {
          const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
          if (type === "attributes") {
            return element === root || attributeName === "aria-busy" || attributeName === "aria-rowcount" ||
              Boolean(element?.closest(landmarks));
          }
          return Boolean(element?.closest(landmarks)) || [...addedNodes, ...removedNodes].some(matches);
        })) quiet();
      });
      const deadline = setTimeout(finish, Math.min(waitMs * 4, remainingMs));
      function finish() {
        observer.disconnect();
        clearTimeout(quietTimer);
        clearTimeout(deadline);
        resolve();
      }
      observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true,
        attributeFilter: ["aria-busy", "aria-rowcount", "data-message-complete", "data-is-streaming",
          "data-perf-row-streaming", "data-testid", "data-message-id", "hidden"] });
      quiet();
    });
  }

  function accumulate() {
    const rows = new Map();
    const order = [];
    const nodeIds = new (typeof WeakMap === "function" ? WeakMap : Map)();
    let nextId = 0;
    let orderConflict = false;
    const successors = new Map();
    const indegree = new Map();
    let readableCount = 0;
    let contentChanged = false;
    let sameWindowDuplicates = 0;
    let overlappingObservations = 0;
    return {
      add(window, direction) {
        const known = [];
        const seen = new Set();
        const previousCount = readableCount;
        for (const row of window) {
          let id = row.id ? "site:" + row.id : null;
          const idKind = id ? "site" : Number.isSafeInteger(row.position) ? "position" : "capture";
          if (idKind === "position") id = "position:" + row.position + ":" + row.role;
          if (!id) {
            if (!nodeIds.has(row.node)) nodeIds.set(row.node, "capture:" + (++nextId));
            id = nodeIds.get(row.node);
          }
          const existing = rows.get(id);
          const repeated = seen.has(id);
          if (repeated) sameWindowDuplicates++;
          else if (existing) overlappingObservations++;
          if (existing && existing.role !== row.role) {
            orderConflict = true;
            continue;
          }
          if (repeated) {
            if (existing?.content && row.content && existing.content !== row.content) orderConflict = true;
            if (existing?.content || !row.content) continue;
          } else {
            seen.add(id);
            known.push(id);
          }
          if (existing?.complete && row.complete && existing.content !== row.content) contentChanged = true;
          if (row.content && !existing?.content) readableCount++;
          if (!existing || row.content || !existing.content) rows.set(id, {
            id: idKind === "site" ? row.id : id, id_kind: idKind, role: row.role, position: row.position,
            content: row.content, complete: row.complete, rejection: row.rejection, contentBlocks: row.contentBlocks
          });
        }
        const newIds = [];
        for (let index = 0; index < known.length; index++) {
          const id = known[index];
          if (!successors.has(id)) {
            successors.set(id, new Set());
            indegree.set(id, 0);
            newIds.push(id);
          }
          // Record only ordering witnessed in the DOM. A later window can bridge an
          // earlier gap without turning the initial guess into a permanent conflict.
          const previous = known[index - 1];
          if (previous && !successors.get(previous).has(id)) {
            successors.get(previous).add(id);
            indegree.set(id, indegree.get(id) + 1);
          }
        }
        if (direction < 0) order.unshift(...newIds);
        else order.push(...newIds);
        return readableCount - previousCount;
      },
      get readableCount() { return readableCount; },
      result() {
        const messages = order.map((id) => rows.get(id));
        const positions = new Set(messages.map((row) => row.position));
        const indexed = positions.size === messages.length &&
          messages.every((row) => Number.isSafeInteger(row.position) && row.position > 0);
        if (indexed) messages.sort((a, b) => a.position - b.position);
        const aligned = [];
        let ambiguous = false;
        if (!indexed) {
          const counts = new Map(indegree);
          const ready = order.filter((id) => !counts.get(id)).reverse();
          while (ready.length) {
            if (ready.length > 1) ambiguous = true;
            const id = ready.pop();
            aligned.push(rows.get(id));
            for (const next of successors.get(id)) {
              const count = counts.get(next) - 1;
              counts.set(next, count);
              if (!count) ready.push(next);
            }
          }
        }
        const cycle = !indexed && aligned.length !== messages.length;
        return {
          messages: indexed || cycle ? messages : aligned, indexed,
          alignmentIssue: orderConflict || ambiguous || cycle,
          contentChanged, sameWindowDuplicates, overlappingObservations
        };
      }
    };
  }

  const messagesWithSequence = (messages) => messages.map(({ position, rejection, contentBlocks, ...message }, index) => ({
    ...message, sequence: index + 1
  }));

  async function extract({
    scroll = true, stepLimit = Infinity, waitMs = 120, timeoutMs = 180_000, initialWaitMs = 5000,
    historyIdleMs = 12_000,
    onProgress = () => {}, isCancelled = () => false
  } = {}) {
    const site = sites[location.origin];
    const id = site && getConversationId(site);
    const diagnostics = {
      platform: site?.name ?? null, conversation_id: id ?? null, matched_selectors: [],
      selector_peak_matches: {}, peak_hidden_candidates_by_role: { user: 0, assistant: 0 },
      peak_selector_matches: 0, message_containers_detected: 0, parsed_messages: 0,
      rejected_messages: 0, rejection_reasons: {}, incomplete_messages: 0,
      containers_by_role: { user: 0, assistant: 0 }, parsed_by_role: { user: 0, assistant: 0 },
      rejected_by_role: { user: { total: 0, reasons: {} }, assistant: { total: 0, reasons: {} } },
      deduplication: { peak_nested_aliases: 0, same_window_rows_removed: 0, overlap_observations_merged: 0 },
      multipart_messages: [],
      native_ids: 0, fallback_ids: { position: 0, capture: 0 },
      initial_messages: 0, scroll_container: null, scroll_iterations: [], scroll_restored: null,
      source: null,
      coverage: null, errors: []
    };
    const stillSelected = () => getConversationId(site) === id && sites[location.origin] === site;
    const deadline = performance.now() + timeoutMs;
    const captured = accumulate();
    let topReached = false;
    let bottomReached = false;
    let expectedCount = null;
    let generating = false;
    let unresolvedLoading = false;
    let limit = null;
    let stage = "detecting";
    let provisionalRows = [];
    const remaining = () => Math.max(0, deadline - performance.now());
    const isGenerating = () => Boolean(visibleChild(document, site.stop));
    const report = (nextStage, loading = false, count = captured.readableCount) => {
      stage = nextStage;
      onProgress({ stage, unique_messages: count, loading });
    };

    function readExpectedCount(rows, scroller) {
      const node = rows[0]?.node.closest("[aria-rowcount]") ?? scroller;
      const count = Number(node?.getAttribute("aria-rowcount"));
      if (Number.isSafeInteger(count) && count > 0) {
        // A changing count means there is no stable independent count to verify against.
        if (expectedCount !== null && expectedCount !== count) expectedCount = -1;
        else expectedCount = count;
      }
    }

    function finish({ title, state, error }) {
      const snapshot = captured.result();
      const rejected = snapshot.messages.filter((row) => !row.content);
      const readable = state?.messages ?? snapshot.messages.filter((row) => row.content);
      const incomplete = readable.filter((row) => !row.complete).length;
      const containers = state ? provisionalRows : snapshot.messages;
      diagnostics.message_containers_detected = containers.length;
      diagnostics.parsed_messages = readable.length;
      diagnostics.rejected_messages = rejected.length;
      diagnostics.deduplication.same_window_rows_removed = snapshot.sameWindowDuplicates;
      diagnostics.deduplication.overlap_observations_merged = snapshot.overlappingObservations;
      for (const row of containers) diagnostics.containers_by_role[row.role]++;
      for (const [index, row] of readable.entries()) {
        diagnostics.parsed_by_role[row.role]++;
        if (row.contentBlocks > 1) {
          diagnostics.multipart_messages.push({ sequence: index + 1, role: row.role, blocks: row.contentBlocks });
        }
        if (row.id_kind === "site") diagnostics.native_ids++;
        else diagnostics.fallback_ids[row.id_kind]++;
      }
      for (const row of rejected) {
        diagnostics.rejection_reasons[row.rejection] = (diagnostics.rejection_reasons[row.rejection] ?? 0) + 1;
        const stats = diagnostics.rejected_by_role[row.role];
        stats.total++;
        stats.reasons[row.rejection] = (stats.reasons[row.rejection] ?? 0) + 1;
      }
      diagnostics.incomplete_messages = incomplete;
      diagnostics.source = state ? "page_state" : "dom_scroll";
      error ??= readable.length ? null : "No readable messages were found in this conversation.";
      if (error) diagnostics.errors.push(error);
      const coverage = classifyCoverage({
        error, stateVerified: Boolean(state), topReached, bottomReached, expectedCount,
        positions: snapshot.indexed ? snapshot.messages.map((row) => row.position) : null,
        count: readable.length, unreadable: rejected.length, generating: generating || incomplete > 0,
        alignmentIssue: snapshot.alignmentIssue,
        contentChanged: snapshot.contentChanged, unresolvedLoading, limit,
        chatgptRoles: site?.name === "chatgpt" ? {
          users: diagnostics.parsed_by_role.user, assistants: diagnostics.parsed_by_role.assistant,
          rejectedAssistants: diagnostics.rejected_by_role.assistant.total,
          hiddenAssistantCandidates: diagnostics.peak_hidden_candidates_by_role.assistant
        } : null
      });
      diagnostics.coverage = coverage;
      if (error) return { error, coverage, diagnostics };
      return {
        platform: site.name, conversation_id: id, title, source: diagnostics.source,
        coverage, messages: messagesWithSequence(readable), diagnostics
      };
    }

    if (!id) return finish({ error: "Open an existing conversation with a stable conversation URL." });

    const landmarks = [site.messages, site.loading, site.moreHistory]
      .flat().filter(Boolean).join(", ");
    const wait = (root, duration = waitMs, budget = remaining()) => waitForTranscript(root, duration, budget, landmarks);

    function loadingHistory(scroller, rows, atTop = false) {
      const root = site.root ? rows[0]?.node.closest(site.root) ?? visibleChild(document, site.root) :
        rows[0]?.node.closest('main, [role="main"]');
      const search = scroller && scroller !== document.scrollingElement ? scroller : document;
      return Boolean(root?.matches('[aria-busy="true"]') || scroller?.matches('[aria-busy="true"]') ||
        (site.loading && (search.matches?.(site.loading) || visibleChild(search, site.loading))) ||
        (atTop && site.moreHistory && visibleChild(search, site.moreHistory)));
    }

    try {
      report("detecting");
      const { title } = identify();
      const firstDeadline = performance.now() + initialWaitMs;
      provisionalRows = readWindow(site, diagnostics);
      let state = !isGenerating() && !loadingHistory(null, provisionalRows) && site.state?.(id, provisionalRows);
      let retried = false;
      while (!state && !provisionalRows.some((row) => row.content) && scroll && stillSelected() && !isCancelled() &&
             performance.now() < firstDeadline && remaining() > 0) {
        report("waiting_for_conversation", true);
        await wait(document.body ?? document.documentElement, waitMs,
          Math.min(firstDeadline - performance.now(), remaining()));
        if (!stillSelected()) break;
        provisionalRows = readWindow(site, diagnostics);
        retried = true;
      }
      if (!stillSelected()) return finish({ error: "Conversation changed during extraction. Open it again and retry." });
      if (isCancelled()) return finish({ error: "Extraction cancelled." });
      generating = isGenerating();
      if (retried && !generating && !loadingHistory(null, provisionalRows)) state = site.state?.(id, provisionalRows);
      if (state) {
        report("finalizing", false, state.messages.length);
        return finish({ title: typeof state.title === "string" ? state.title : title, state });
      }

      const selectedScroller = transcriptScroller(site, provisionalRows);
      const scroller = selectedScroller?.node;
      const signedInTimeline = site.discover && scroller?.matches(timeline);
      if (scroller) {
        diagnostics.scroll_container = {
          tag: /^(div|main|section|body|html|ol|ul|article)$/.test(scroller.localName) ? scroller.localName : "other",
          strategy: selectedScroller.strategy,
          landmark: ["thread", "chat-history"].includes(scroller.id) ? "#" + scroller.id : null,
          overflow_y: getComputedStyle(scroller).overflowY,
          reversed: getComputedStyle(scroller).flexDirection === "column-reverse"
        };
      }
      const reversed = diagnostics.scroll_container?.reversed;
      const maximum = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const coordinate = () => reversed ? maximum() + scroller.scrollTop : scroller.scrollTop;
      const move = (top) => scroller.scrollTo({ top: reversed ? top - maximum() : top, behavior: "instant" });
      const atBottom = () => !scroller || coordinate() >= maximum() - 2;
      const atStart = readWindow(site, diagnostics, generating && atBottom());
      captured.add(atStart, 1);
      diagnostics.initial_messages = captured.readableCount;
      readExpectedCount(atStart, scroller);
      unresolvedLoading = loadingHistory(scroller, atStart);
      report("reading_visible", unresolvedLoading);
      if (scroll && scroller && atStart.length && remaining() > 0) {
        const savedTop = coordinate();
        const savedAtBottom = atBottom();
        const viewportTop = () => scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
        const firstVisible = atStart.find(({ node }) => {
          const rect = node.getBoundingClientRect();
          return rect.bottom > viewportTop() && rect.top < viewportTop() + scroller.clientHeight;
        });
        const savedOffset = firstVisible && firstVisible.node.getBoundingClientRect().top - viewportTop();
        const findAnchor = (rows) => firstVisible && rows.find((row) => row.role === firstVisible.role &&
          (firstVisible.id ? row.id === firstVisible.id : Number.isSafeInteger(firstVisible.position)
            ? row.position === firstVisible.position : row.node === firstVisible.node));
        let restoreTop = savedTop;
        let previousMax = maximum();
        const stableKeys = (rows) => new Set(rows.filter((row) => row.content && (row.id || row.position))
          .map((row) => row.role + ":" + (row.id ? "id:" + row.id : "position:" + row.position)));
        const windowSignature = (rows, max) => JSON.stringify([max, rows.map(({ id, position, role, content, complete }) =>
          [id, position, role, content, complete])]);
        const inViewport = ({ node }) => {
          const rect = node.getBoundingClientRect();
          const top = viewportTop();
          return rect.bottom > top && rect.top < top + scroller.clientHeight;
        };

        async function sweep(direction) {
          let boundarySignature;
          let stableSince;
          let loadingSince;
          let loadingSignature;
          let stableChecks = 0;
          let previousKeys = new Set();
          let lastMove;
          let step = Math.max(1, Math.floor(scroller.clientHeight * .65));
          let stoppedSince;
          let stoppedSignature;
          const edge = direction < 0 ? "top" : "bottom";
          const phase = direction < 0 ? "scrolling_up" : "scrolling_down";
          const boundaryQuietMs = signedInTimeline && direction < 0 ? 7500 : site.boundaryWaitMs ?? 1000;
          while (stillSelected() && scroller.isConnected && !isCancelled()) {
            if (remaining() <= 0 || diagnostics.scroll_iterations.length >= stepLimit) {
              limit = remaining() <= 0 ? "The extraction time limit was reached." : "The scroll iteration limit was reached.";
              return false;
            }
            const top = coordinate();
            const max = maximum();
            const now = performance.now();
            generating = isGenerating();
            const rows = readWindow(site, diagnostics, generating && atBottom());
            const atBoundary = direction < 0 ? top <= 2 : atBottom();
            unresolvedLoading = loadingHistory(scroller, rows, edge === "top" && atBoundary);
            const keys = stableKeys(rows);
            if (lastMove?.max === max && !unresolvedLoading) {
              const distance = Math.abs(top - lastMove.from);
              const hasViewportRows = rows.some(inViewport);
              // A virtualized site can briefly keep the old window (or no rows)
              // mounted after the scrollbar moves. Read the same offset again.
              if (distance > 2 && !hasViewportRows && now - lastMove.started < 600) {
                report(phase, true);
                await wait(scroller);
                continue;
              }
              const missingOverlap = previousKeys.size && keys.size && ![...keys].some((key) => previousKeys.has(key));
              if ((!hasViewportRows || missingOverlap) && distance > 2 && lastMove.retries < 5) {
                step = Math.max(1, Math.floor(distance / 2));
                lastMove.retries++;
                lastMove.started = now;
                diagnostics.overlap_retries = (diagnostics.overlap_retries ?? 0) + 1;
                report(phase);
                move(lastMove.from + direction * step);
                await wait(scroller, Math.min(waitMs, 60));
                continue;
              }
              if (distance <= 2 && !atBoundary && max > 2) {
                const signature = windowSignature(rows, max);
                if (signature !== stoppedSignature) stoppedSince = now;
                stoppedSignature = signature;
                if (now - stoppedSince >= historyIdleMs) {
                  limit = "The conversation viewport stopped advancing.";
                  return false;
                }
              } else {
                stoppedSince = undefined;
                stoppedSignature = undefined;
              }
            } else {
              stoppedSince = undefined;
              stoppedSignature = undefined;
            }
            if (keys.size) previousKeys = keys;
            lastMove = undefined;
            const newlyCollected = captured.add(rows, direction);
            readExpectedCount(rows, scroller);
            const anchor = findAnchor(rows);
            if (anchor) restoreTop = top + anchor.node.getBoundingClientRect().top - viewportTop() - savedOffset;
            else if (direction < 0 && max > previousMax) restoreTop += max - previousMax;
            const grew = max > previousMax;
            previousMax = max;
            diagnostics.scroll_iterations.push({
              direction: edge, at_boundary: atBoundary, loading: unresolvedLoading,
              new_messages: newlyCollected, unique_messages: captured.readableCount
            });
            report(atBoundary ? "checking_" + edge : phase, unresolvedLoading);
            if (unresolvedLoading) {
              const signature = windowSignature(rows, max);
              if (loadingSince === undefined || grew || newlyCollected || signature !== loadingSignature) loadingSince = now;
              loadingSignature = signature;
              if (now - loadingSince >= historyIdleMs) {
                limit = "No transcript changes were observed while waiting for history.";
                return false;
              }
            } else {
              loadingSince = undefined;
            }
            if (atBoundary && !unresolvedLoading && rows.length) {
              const signature = windowSignature(rows, max);
              if (signature !== boundarySignature) {
                boundarySignature = signature;
                stableSince = now;
                stableChecks = 0;
              } else if (++stableChecks >= 2 && now - stableSince >= boundaryQuietMs) {
                return true;
              }
            } else {
              boundarySignature = undefined;
              if (!atBoundary && !unresolvedLoading) {
                lastMove = { from: top, max, retries: 0, started: now };
                move(Math.max(0, Math.min(max, top + direction * step)));
              }
            }
            const pause = lastMove && keys.size ? Math.min(waitMs, 60) : waitMs;
            await wait(scroller, pause);
          }
          return false;
        }

        try {
          topReached = await sweep(-1);
          bottomReached = !unresolvedLoading && remaining() > 0 && !limit && await sweep(1);
        } finally {
          if (stillSelected() && scroller.isConnected) {
            report("restoring");
            if (savedAtBottom) restoreTop = maximum();
            move(restoreTop);
            if (!savedAtBottom && firstVisible && coordinate() !== savedTop) {
              // Leave time for a virtualized window to remount even if the capture budget expired.
              await wait(scroller, Math.max(waitMs, 250), 1000);
              if (stillSelected() && scroller.isConnected) {
                const anchor = findAnchor(readWindow(site, diagnostics));
                if (anchor) {
                  restoreTop = coordinate() + anchor.node.getBoundingClientRect().top - viewportTop() - savedOffset;
                  move(restoreTop);
                }
              }
            }
            diagnostics.scroll_restored = stillSelected() && scroller.isConnected && Math.abs(coordinate() - restoreTop) <= 2;
          }
        }
      }
      if (scroll && remaining() === 0 && (!topReached || !bottomReached)) {
        limit = "The extraction time limit was reached.";
      }
      if (!stillSelected()) return finish({ error: "Conversation changed during extraction. Open it again and retry." });
      if (isCancelled()) return finish({ error: "Extraction cancelled." });
      report("finalizing", unresolvedLoading);
      return finish({ title });
    } catch (error) {
      // The page and browser can supply arbitrary error text. Preserve the stage and
      // standard exception type without exposing page text, URLs or stack traces.
      const type = ["TypeError", "RangeError", "SyntaxError", "InvalidStateError", "SecurityError"].includes(error?.name)
        ? error.name : "Error";
      return finish({ error: `Extraction stopped during ${stage.replaceAll("_", " ")} (${type}).` });
    }
  }

  return { extract, identify };
}

function classifyCoverage({
  error, stateVerified, topReached, bottomReached, expectedCount = null, positions, count,
  unreadable, generating, alignmentIssue, contentChanged, unresolvedLoading, limit, chatgptRoles
}) {
  if (!count) error ??= "No readable messages were found in this conversation.";
  const reasons = [];
  const coverage = (status) => ({
    status, scope: "active_text_branch", top_reached: topReached, bottom_reached: bottomReached,
    expected_count: stateVerified ? count : expectedCount > 0 ? expectedCount : null, reasons
  });
  if (stateVerified && !error) return coverage("complete");

  if (error) reasons.push(error);
  if (!topReached || !bottomReached) reasons.push("The scroll sweep could not confirm both ends of the transcript.");
  if (limit) reasons.push(limit);
  if (unresolvedLoading) reasons.push("Conversation history was still loading when extraction ended.");
  if (expectedCount === -1) reasons.push("The page reported conflicting message counts.");
  if (expectedCount > 0 && count !== expectedCount) reasons.push(`Read ${count} messages, but the page reported ${expectedCount}.`);
  if (positions?.some((position, index) => index > 0 && position !== positions[index - 1] + 1)) {
    reasons.push("The rendered message indexes contain gaps.");
  }
  if (expectedCount > 0 && positions?.at(-1) > expectedCount) {
    reasons.push("The rendered message indexes exceed the range reported by the page.");
  }
  if (alignmentIssue) reasons.push("Some transcript windows could not be aligned reliably.");
  if (contentChanged) reasons.push("Some completed messages changed while extracting.");
  if (chatgptRoles?.rejectedAssistants) {
    reasons.push("Some detected ChatGPT assistant replies were unreadable.");
  }
  if (unreadable > (chatgptRoles?.rejectedAssistants ?? 0)) reasons.push("Some visible turns were unreadable.");
  if (chatgptRoles?.users && !chatgptRoles.assistants) {
    if (chatgptRoles.hiddenAssistantCandidates) {
      reasons.push("ChatGPT assistant candidates were matched but filtered by visibility.");
    }
    if (chatgptRoles.users > 1 && !chatgptRoles.rejectedAssistants) {
      reasons.push("ChatGPT returned multiple prompts and no readable assistant replies.");
    }
  }
  if (generating) reasons.push("Some visible turns were still generating.");
  if (error) return coverage("failed");
  if (reasons.length) return coverage("partial");
  if (expectedCount === count && positions?.every((position, index) => position === index + 1)) {
    return coverage("complete");
  }
  reasons.push("Both ends were reached. The page provided no independent confirmation of the full message range.");
  return coverage("best_effort");
}

if (typeof module === "object") module.exports = { classifyCoverage };
else globalThis.MemRelayPrototype ??= createMemRelayExtractor();
