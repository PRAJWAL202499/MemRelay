// These selectors target only the new-chat composer and its public Send control.
export const destinations = {
  chatgpt: {
    url: "https://chatgpt.com/",
    routes: ["/"],
    editors: [
      '#prompt-textarea:is([contenteditable], textarea)',
      '#prompt-textarea [contenteditable="true"]',
      '[data-testid="prompt-textarea"]:is([contenteditable], textarea)',
      '[data-testid="prompt-textarea"] [contenteditable="true"]',
      'form .ProseMirror[contenteditable="true"][role="textbox"]'
    ],
    send: '[data-testid="send-button"], #composer-submit-button[aria-label^="Send" i]'
  },
  claude: {
    url: "https://claude.ai/new",
    routes: ["/", "/new", "/new/"],
    editors: ['[data-testid="chat-input"][contenteditable="true"]', '.ProseMirror[contenteditable="true"]'],
    send: 'button[aria-label="Send message" i], button[data-testid="send-button"]'
  },
  gemini: {
    url: "https://gemini.google.com/app",
    routes: ["/app", "/app/"],
    accountRoute: true,
    editors: ['rich-textarea [contenteditable="true"]', '.ql-editor[contenteditable="true"]'],
    send: 'button.send-button:not(.stop-button), button[aria-label="Send message" i], button[aria-label="Send prompt" i]'
  }
};

export async function composerAction(rules, approved, inspectOnly, inspectedUrl) {
  // Chrome serializes this function into an isolated world. It has no module dependencies.
  const url = new URL(location.href);
  const path = rules.accountRoute ? url.pathname.replace(/^\/u\/\d+(?=\/)/, "") : url.pathname;
  if (url.origin !== new URL(rules.url).origin || !rules.routes.includes(path) ||
      (inspectedUrl && url.href !== inspectedUrl)) return { code: "destination_navigated" };

  const visible = (node) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    !node.closest('[inert], [hidden], [aria-hidden="true"]');
  const enabled = (node) => !node.closest(':disabled, [aria-disabled="true"], [aria-readonly="true"]');
  function editor() {
    for (const selector of rules.editors) {
      for (const node of document.querySelectorAll(selector)) {
        if (visible(node) && enabled(node) &&
            (node instanceof HTMLTextAreaElement ? !node.readOnly : node.isContentEditable)) return node;
      }
    }
  }

  const node = editor();
  if (!node) return { code: "composer_missing" };
  if (inspectOnly) return { url: url.href };

  function editableText(element) {
    if (element.childNodes.length === 1 && element.firstChild.nodeName === "BR") return "";
    let text = "";
    let afterBlock = false;
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (afterBlock) text += "\n";
        text += child.nodeValue;
        afterBlock = false;
      } else if (child instanceof Element) {
        if (child.matches(".ProseMirror-trailingBreak, .ProseMirror-separator")) continue;
        const block = child.matches("div, p, li, pre, blockquote, h1, h2, h3, h4, h5, h6");
        if (afterBlock || (block && child.previousSibling)) text += "\n";
        text += child.tagName === "BR" ? "\n" : editableText(child);
        afterBlock = block;
      }
    }
    return text;
  }

  const normalize = (text) => text.replace(/\r\n?/g, "\n").replaceAll("\u00a0", " ");
  const value = (element) => element.value ?? editableText(element);
  const hasDraft = (element) => value(element).replaceAll("\n", "") !== "" ||
    Boolean(element.querySelector('img, [contenteditable="false"]'));
  const expected = normalize(approved);
  function matches(element) {
    const current = normalize(value(element));
    if (current === expected) return true;
    if (!element.isContentEditable) return false;
    const last = element.lastElementChild;
    const trailingPlaceholder = last?.childNodes.length === 1 &&
      last.firstElementChild?.matches("br.ProseMirror-trailingBreak");
    return (trailingPlaceholder && current === expected + "\n") || normalize(element.innerText) === expected;
  }
  function sendReady(element) {
    const scope = element.closest("form");
    const controls = scope?.querySelectorAll(rules.send);
    return Array.from(controls?.length ? controls : document.querySelectorAll(rules.send))
      .some((button) => visible(button) && enabled(button));
  }

  const alreadyPresent = matches(node);
  if (!alreadyPresent) {
    if (hasDraft(node)) return { code: "composer_occupied" };
    if (node.maxLength >= 0 && approved.length > node.maxLength) return { code: "composer_limit" };
    const snapshot = node.value ?? node.innerHTML;
    node.focus({ preventScroll: true });
    if (location.href !== url.href) return { code: "destination_navigated" };
    if (editor() !== node || (node.value ?? node.innerHTML) !== snapshot) return { code: "composer_changed" };
    if (document.activeElement !== node) return { code: "insertion_failed" };
    if (node instanceof HTMLTextAreaElement) {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(node, approved);
      node.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "insertText", data: approved }));
    } else {
      const selection = getSelection();
      const range = document.createRange();
      range.selectNodeContents(node);
      selection.removeAllRanges();
      selection.addRange(range);
      // Native editing notifies the page editor and preserves undo history.
      if (!document.execCommand("insertText", false, approved) && node.isConnected && !hasDraft(node)) {
        return { code: "insertion_failed" };
      }
    }
  }

  const deadline = performance.now() + 2600;
  let verifiedSince;
  do {
    if (location.href !== url.href) return { code: "destination_navigated" };
    const current = editor();
    if (current && matches(current) && sendReady(current)) {
      verifiedSince ??= performance.now();
      if (performance.now() - verifiedSince >= 350) return { code: "inserted" };
    } else {
      verifiedSince = undefined;
    }
    await new Promise((resolve) => setTimeout(resolve, 60));
  } while (performance.now() < deadline);
  return { code: "insertion_unverified" };
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function destinationTab(tabId, rules) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return { code: "destination_closed" };
  const address = tab.pendingUrl || tab.url;
  if (!address || address === "about:blank") return { code: "loading" };
  const url = new URL(address);
  const path = rules.accountRoute ? url.pathname.replace(/^\/u\/\d+(?=\/)/, "") : url.pathname;
  if (url.origin !== new URL(rules.url).origin || !rules.routes.includes(path)) {
    return { code: "destination_navigated" };
  }
  return { code: "ready" };
}

export async function insertContext(tabId, destination, text, onLocated) {
  const rules = destinations[destination];
  const deadline = Date.now() + 16_000;
  do {
    const tab = await destinationTab(tabId, rules);
    if (tab.code !== "ready" && tab.code !== "loading") return tab.code;
    if (tab.code === "ready") {
      const [inspection] = await chrome.scripting.executeScript({
        target: { tabId }, func: composerAction, args: [rules, null, true]
      }).catch(() => []);
      if (inspection?.result?.url) {
        if (!(await onLocated())) return "transfer_interrupted";
        try {
          const [insertion] = await chrome.scripting.executeScript({
            target: { tabId, documentIds: [inspection.documentId] },
            func: composerAction, args: [rules, text, false, inspection.result.url]
          });
          return insertion?.result?.code === "composer_missing" ? "composer_changed" :
            insertion?.result?.code ?? "insertion_unverified";
        } catch {
          const current = await destinationTab(tabId, rules);
          return current.code === "ready" ? "insertion_unverified" : current.code;
        }
      }
      if (inspection?.result?.code === "destination_navigated") return inspection.result.code;
    }
    await pause(250);
  } while (Date.now() < deadline);
  return "composer_missing";
}
