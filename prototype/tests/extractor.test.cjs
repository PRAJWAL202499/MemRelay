const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { chromium } = require("playwright");

const sites = {
  chatgpt: "https://chatgpt.com/c/fixture-chat",
  claude: "https://claude.ai/chat/fixture-chat",
  gemini: "https://gemini.google.com/u/0/app/fixture-chat?pli=1"
};
const source = path.join(__dirname, "..", "extractor.js");
const messageCount = 48;

function virtualTranscript({ platform, total, windowSize = 8 }) {
  const viewport = document.querySelector("#viewport");
  const content = document.querySelector("#turns");
  const rowHeight = 76;
  content.style.height = total * rowHeight + "px";
  if (platform !== "gemini") viewport.setAttribute("aria-rowcount", total);
  if (platform === "claude") viewport.dataset.virtuosoScroller = "true";
  if (platform === "gemini") viewport.className = "chat-history-scroll-container";
  function mount() {
    const atEnd = viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 1;
    const start = windowSize < 8 && atEnd ? total - windowSize :
      Math.max(0, Math.floor(viewport.scrollTop / rowHeight) - 1);
    const first = platform === "gemini" ? start - start % 2 : start;
    content.replaceChildren();
    for (let index = first; index < Math.min(total, first + windowSize); index++) {
      const role = index % 2 ? "assistant" : "user";
      const text = index === 0 || index === 2 ? "Same prompt" : "Synthetic turn " + index;
      const formatted = index === 1 ?
        "<p><strong>Heading</strong> and <code>inline()</code></p><pre><code class='language-python'>print(1)</code></pre>" :
        "<p>" + text + "</p>";
      const hasFixtureSiteId = platform !== "claude" || index % 4 !== 2;
      const messageId = hasFixtureSiteId ? " data-message-id='m-" + index + "'" : "";
      const frame = document.createElement("div");
      frame.style.cssText = "position:absolute;left:0;right:0;top:" + index * rowHeight + "px";
      if (platform === "chatgpt") {
        frame.dataset.testid = "conversation-turn-" + index;
        frame.innerHTML = "<div data-message-author-role='" + role + "'" + messageId + "><div class='markdown'>" + formatted + "</div></div>";
      } else if (platform === "claude") {
        frame.dataset.index = index;
        if (index === total - 1 && viewport.dataset.fixtureStreaming) frame.dataset.perfRowStreaming = "true";
        frame.innerHTML = "<div data-testid='" + role + "-message'" + messageId + "><div class='prose'>" + formatted + "</div></div>";
      } else {
        frame.className = "conversation-container";
        frame.id = "pair-" + Math.floor(index / 2);
        if (role === "user") {
          frame.innerHTML = "<user-query><user-query-content><div class='query-text'>" +
            "<p class='query-text-line' aria-hidden='true'>" + text + "</p>" +
            "<span class='cdk-visually-hidden'>Duplicate accessible text</span></div></user-query-content></user-query>";
        } else {
          const previous = content.lastElementChild;
          previous.insertAdjacentHTML("beforeend", "<model-response><message-content><div class='markdown'>" +
            formatted + "</div></message-content></model-response>");
          continue;
        }
      }
      content.append(frame);
    }
    window.mounted = content.querySelectorAll("[data-message-author-role], [data-testid$='-message'], user-query, model-response").length;
  }
  viewport.addEventListener("scroll", mount);
  viewport.scrollTop = viewport.scrollHeight;
  mount();
}

const html = "<!doctype html><title>Disposable fixture</title><main id='viewport' style='height:240px; overflow-y:auto'>" +
  "<div id='turns' style='position:relative'></div></main>";

async function open(browser, url, body = html) {
  const page = await browser.newPage();
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body }));
  await page.goto(url);
  await page.addScriptTag({ path: source });
  return page;
}

const extract = (page, options = {}) => page.evaluate(
  (options) => MemRelayPrototype.extract({ waitMs: 65, ...options }), options
);

test("standalone extraction in Chromium with synthetic site documents", async (t) => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());

  await t.test("realigns narrow windows in a 156-message ChatGPT thread", async () => {
    const page = await open(browser, sites.chatgpt);
    try {
      await page.evaluate(virtualTranscript, { platform: "chatgpt", total: 156, windowSize: 3 });
      const initial = await page.locator("#viewport").evaluate((node) => node.scrollTop);
      const result = await extract(page, { waitMs: 30 });
      assert.equal(result.coverage.status, "complete", JSON.stringify(result.coverage));
      assert.equal(result.messages.length, 156);
      assert.deepEqual(result.messages.map((row) => row.id), Array.from({ length: 156 }, (_, i) => "m-" + i));
      assert.ok(result.diagnostics.overlap_retries > 0);
      assert.equal(await page.locator("#viewport").evaluate((node) => node.scrollTop), initial);
    } finally {
      await page.close();
    }
  });

  for (const [platform, url] of Object.entries(sites)) {
    await t.test(platform + " sweeps a virtual transcript and restores the viewport", async () => {
      const page = await open(browser, url);
      try {
        await page.evaluate(virtualTranscript, { platform, total: messageCount });
        const before = await page.locator("#viewport").evaluate((node) => node.scrollTop);
        assert.ok(await page.evaluate(() => window.mounted) < messageCount);
        const visible = await extract(page, { scroll: false });
        assert.ok(visible.messages.length < messageCount);
        assert.equal(visible.coverage.status, "partial");
        const result = await extract(page);
        assert.equal(result.platform, platform);
        assert.equal(result.conversation_id, "fixture-chat");
        assert.equal(result.title, "Disposable fixture");
        assert.equal(result.messages.length, messageCount);
        assert.equal(result.coverage.status, platform === "gemini" ? "best_effort" : "complete", JSON.stringify(result.coverage));
        assert.equal(result.coverage.top_reached, true);
        assert.equal(result.coverage.bottom_reached, true);
        assert.deepEqual(result.messages.map((row) => row.sequence), Array.from({ length: messageCount }, (_, i) => i + 1));
        assert.deepEqual(result.messages.map((row) => row.role), Array.from({ length: messageCount }, (_, i) => i % 2 ? "assistant" : "user"));
        assert.equal(new Set(result.messages.map((row) => row.id)).size, messageCount);
        assert.equal(result.messages[0].content, result.messages[2].content);
        assert.match(result.messages[1].content, /\*\*Heading\*\* and \x60inline\(\)\x60/);
        assert.match(result.messages[1].content, /\x60\x60\x60python\nprint\(1\)\n\x60\x60\x60/);
        assert.equal(await page.locator("#viewport").evaluate((node) => node.scrollTop), before);
        if (platform === "claude") assert.equal(result.messages[2].id_kind, "position");
        if (platform === "gemini") assert.equal(result.messages.at(-1).id, "pair-23:assistant");
      } finally {
        await page.close();
      }
    });
  }

  await t.test("ChatGPT extracts the newer transcript on saved and unsaved chat routes", async () => {
    const transcript = "<!doctype html><title>New ChatGPT layout</title><main>" +
      "<ol aria-label='Conversation' data-conversation-transcript>" +
      "<li id='user-id' data-message-role='user'><h4 data-message-attribution>You said:</h4>" +
      "<button data-user-message-bubble><p data-user-message-copy>First paragraph</p><p>Second paragraph</p></button>" +
      "<div data-message-actions>Prompt controls</div></li>" +
      "<li id='reply-id' data-message-role='assistant' aria-busy='true'><h4 data-message-attribution>ChatGPT said:</h4>" +
      "<div data-assistant-markdown-root><p><strong>Reply</strong></p>" +
      "<span data-message-content-controls><span>Copy</span></span><pre><code data-code-language='python'>print(1)</code></pre>" +
      "</div><div data-message-actions>Reply controls</div></li></ol></main>";
    for (const url of [sites.chatgpt, "https://chatgpt.com/uc/fixture-chat"]) {
      const page = await open(browser, url, transcript);
      try {
        const streaming = await extract(page, { scroll: false });
        assert.equal(streaming.messages[1].complete, false);
        await page.locator("#reply-id").evaluate((node) => node.removeAttribute("aria-busy"));
        const result = await extract(page, { scroll: false });
        assert.equal(result.conversation_id, "fixture-chat");
        assert.equal(result.coverage.status, "partial");
        assert.deepEqual(result.messages.map(({ id, role, content, complete }) => ({ id, role, content, complete })), [
          { id: "user-id", role: "user", content: "First paragraph\n\n\n\nSecond paragraph", complete: true },
          { id: "reply-id", role: "assistant", content: "**Reply**\n\n\n\n\x60\x60\x60python\nprint(1)\n\x60\x60\x60", complete: true }
        ]);
      } finally {
        await page.close();
      }
    }
  });

  await t.test("ChatGPT reads wrapped roles and turn fallbacks, including code and original TeX", async () => {
    const transcript = `<!doctype html><title>Private fixture title</title><aside>
      <div data-message-role="assistant">Hidden fixture token</div></aside><main id="thread">
      <div data-conversation-transcript><div>
        <section data-testid="conversation-turn-0" data-turn="user">
          <div data-message-role="user" id="prompt">
            <h4 data-message-attribution>Prompt header</h4><p>Private prompt text</p>
          </div>
        </section>
        <section data-testid="conversation-turn-1" data-turn="assistant" data-turn-id="reply">
          <div class="markdown prose"><p><em>Answer</em> with <span class="katex">
            <span aria-hidden="true"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span>
            <span class="katex-html">duplicate rendering</span></span>.</p>
            <div class="katex-display"><span class="katex"><math><semantics><annotation encoding="application/x-tex">E=mc^2</annotation></semantics></math></span></div>
            <ol start="3"><li>First item</li><li>Second item</li></ol>
            <pre><div class="sticky"><span>Python</span><button>Copy code</button></div><div class="cm-content"><div>if True:</div><div>    print(1)</div></div></pre>
          </div>
        </section>
        <div data-message-role="assistant" data-message-id="empty"><button>Only controls</button></div>
      </div></div></main>`;
    const page = await open(browser, "https://chatgpt.com/g/g-example/c/fixture-chat?source=synthetic", transcript);
    try {
      const result = await extract(page, { scroll: false });
      assert.deepEqual(result.messages.map(({ id, role }) => [id, role]), [["prompt", "user"], ["reply", "assistant"]]);
      assert.equal(result.messages[0].content, "Private prompt text");
      const reply = result.messages[1].content;
      assert.match(reply, /\*Answer\* with \$x\^2\$\./);
      assert.match(reply, /\$\$\nE=mc\^2\n\$\$/);
      assert.match(reply, /3\. First item\n4\. Second item/);
      assert.match(reply, /\x60\x60\x60python\nif True:\n    print\(1\)\n\x60\x60\x60/);
      assert.doesNotMatch(reply, /duplicate rendering|Copy code/);
      assert.equal(result.diagnostics.message_containers_detected, 3);
      assert.equal(result.diagnostics.parsed_messages, 2);
      assert.equal(result.diagnostics.rejected_messages, 1);
      assert.deepEqual(result.diagnostics.rejection_reasons, { "No readable text": 1 });
      assert.ok(result.diagnostics.matched_selectors.includes('[data-turn="assistant"]'));
      assert.doesNotMatch(JSON.stringify(result.diagnostics), /Private|Hidden fixture token|E=mc|synthetic/);
    } finally {
      await page.close();
    }
  });

  await t.test("ChatGPT retains separate nested replies, rich content and role-specific diagnostics", async () => {
    const transcript = [
      "<!doctype html><title>Fixture title</title><main id='thread'>",
      "<section data-turn='user' data-message-id='native-prompt'><div data-user-message-bubble>",
      "<div class='rich-text-user-turn markdown prose'><p>Fixture prompt</p></div>",
      "<section data-testid='conversation-turn-1' data-turn-id='native-answer'>",
      "<h4 class='sr-only'>ChatGPT said:</h4><div data-assistant-markdown-root>",
      "<h2>Result</h2><p>Read <a href='https://example.test/guide'>the guide</a>.</p>",
      "<ul><li>First step</li><li>Second step</li></ul>",
      "<table><caption>Measurements</caption><thead><tr><th>Item</th><th>Value</th></tr></thead>",
      "<tbody><tr><td>A|B</td><td><strong>9</strong></td></tr></tbody></table>",
      "<pre><div class='sticky'><div>C++</div><button>Copy code</button></div>",
      "<code>int total = 9;</code></pre>",
      "<p>Formula <span class='katex'><math><semantics><annotation encoding='application/x-tex'>x^2</annotation>",
      "</semantics></math><span aria-hidden='true'>rendered equation</span></span>.</p></div>",
      "<div data-writing-block><div class='ProseMirror markdown'>Draft excerpt here.</div>",
      "<figure><img alt='Decorative image'><figcaption>Chart for the result.</figcaption></figure></div>",
      "<code-block><p>Text from a widget.</p><button>Copy</button></code-block>",
      "<div data-message-actions>Regenerate</div><span data-testid='good-response-turn-action-button'>Like</span>",
      "<button>Dislike</button></section></div></section>",
      "<article><div class='markdown prose'><p>Additional reply</p></div></article>",
      "<section data-testid='conversation-turn-3' data-turn-id='shared-wrapper'>",
      "<div data-message-role='user'>Follow-up question</div>",
      "<div data-message-role='assistant'>Follow-up reply</div></section>",
      "<div data-message-author-role='assistant' data-message-id='unreadable'><button>Regenerate</button></div>",
      "<div data-message-author-role='assistant' hidden>Private alternate</div></main>"
    ].join("");
    const page = await open(browser, sites.chatgpt, transcript);
    try {
      const result = await extract(page);
      const reply = [
        "## Result", "Read [the guide](<https://example.test/guide>).", "- First step\n- Second step",
        "Measurements", "| Item | Value |\n| --- | --- |\n| A\\|B | **9** |",
        "\x60\x60\x60c++\nint total = 9;\n\x60\x60\x60", "Formula $x^2$.",
        "Draft excerpt here.", "Chart for the result.", "Text from a widget."
      ].join("\n\n");
      assert.deepEqual(result.messages.map(({ sequence, role, content }) => [sequence, role, content.replace(/\n{3,}/g, "\n\n")]), [
        [1, "user", "Fixture prompt"], [2, "assistant", reply], [3, "assistant", "Additional reply"],
        [4, "user", "Follow-up question"], [5, "assistant", "Follow-up reply"]
      ]);
      assert.deepEqual(result.messages.map(({ id, id_kind }) => [id, id_kind]), [
        ["native-prompt", "site"], ["native-answer", "site"], ["capture:1", "capture"],
        ["position:4:user", "position"], ["position:4:assistant", "position"]
      ]);
      assert.equal(result.coverage.status, "partial");
      assert.match(result.coverage.reasons.join(" "), /assistant replies were unreadable/);
      const stats = result.diagnostics;
      assert.deepEqual(stats.containers_by_role, { user: 2, assistant: 4 });
      assert.deepEqual(stats.parsed_by_role, { user: 2, assistant: 3 });
      assert.deepEqual(stats.rejected_by_role.assistant, { total: 1, reasons: { "No readable text": 1 } });
      assert.equal(stats.peak_hidden_candidates_by_role.assistant, 1);
      assert.equal(stats.selector_peak_matches['[data-message-author-role="assistant"]'], 2);
      assert.equal(stats.native_ids, 2);
      assert.deepEqual(stats.fallback_ids, { position: 2, capture: 1 });
      assert.ok(stats.deduplication.peak_nested_aliases > 0);
      assert.ok(stats.deduplication.overlap_observations_merged > 0);
      assert.doesNotMatch(JSON.stringify(stats), /Fixture prompt|Additional reply|Private alternate|example\.test|native-answer/);
    } finally {
      await page.close();
    }
  });

  await t.test("ChatGPT flags the observed twelve-prompt snapshot and keeps the readable copy of a reply", async () => {
    const prompts = Array.from({ length: 12 }, (_, i) =>
      "<button data-user-message-bubble>Prompt " + (i + 1) + "</button>").join("");
    const page = await open(browser, sites.chatgpt, "<!doctype html><main>" + prompts + "</main>");
    try {
      const promptOnly = await extract(page);
      assert.equal(promptOnly.coverage.top_reached, true);
      assert.equal(promptOnly.coverage.bottom_reached, true);
      assert.equal(promptOnly.coverage.status, "partial");
      assert.match(promptOnly.coverage.reasons.join(" "), /multiple prompts and no readable assistant replies/);
      assert.deepEqual(promptOnly.diagnostics.fallback_ids, { position: 0, capture: 12 });
      assert.deepEqual(promptOnly.messages.map(({ role, content }) => [role, content]),
        Array.from({ length: 12 }, (_, i) => ["user", "Prompt " + (i + 1)]));

      await page.locator("main").evaluate((node) => {
        node.insertAdjacentHTML("beforeend", '<div data-message-role="assistant" data-message-id="reply"><button>Copy</button></div>' +
          '<div data-message-author-role="assistant" data-message-id="reply"><p>Readable copy</p></div>');
      });
      const recovered = await extract(page);
      assert.deepEqual(recovered.messages.map(({ role, content }) => [role, content]),
        [...Array.from({ length: 12 }, (_, i) => ["user", "Prompt " + (i + 1)]), ["assistant", "Readable copy"]]);
      assert.equal(recovered.coverage.status, "best_effort");
      assert.deepEqual(recovered.diagnostics.containers_by_role, { user: 12, assistant: 1 });
      assert.equal(recovered.diagnostics.rejected_by_role.assistant.total, 0);
      assert.ok(recovered.diagnostics.deduplication.same_window_rows_removed > 0);
    } finally {
      await page.close();
    }
  });

  await t.test("ChatGPT uses signed-in search units and combines three response blocks into two replies", async () => {
    const page = await open(browser, sites.chatgpt, [
      "<!doctype html><main><div data-app-action-timeline-scroll role='presentation'>",
      "<div data-content-search-unit-key='copy:1:assistant'><p>Inactive timeline</p></div></div>",
      "<div data-app-action-timeline-scroll role='region'><div data-turn-key='paired-turn'>",
      "<div data-chatgpt-search-unit-key='turn1:0:user' data-chatgpt-search-message-ids='question-1'>",
      "<div data-content-search-unit-key='turn1:0:user'><button data-user-message-bubble>Repeat this</button></div></div>",
      "<div data-content-search-unit-key='turn1:1:assistant' data-chatgpt-search-unit-key='turn1:1:assistant'",
      " data-chatgpt-search-message-ids='answer-1,answer-1'><h4 data-conversation-role='assistant'>ChatGPT said</h4>",
      "<div hidden>Hidden reasoning</div><div data-response-body><div data-markdown-text-style='assistant-message'>",
      "<h2>First</h2><p>First body.</p></div></div><div data-response-body data-markdown-text-style='assistant-message'>",
      "<p>Second body.</p><button>Copy</button></div></div></div><div data-turn-key='00000000-1111-2222-3333-444444444444'>",
      "<div data-content-search-unit-key='turn2:0:user'>",
      "<button data-user-message-bubble>Repeat this</button></div>",
      "<div data-content-search-unit-key='turn2:1:assistant'><div data-chatgpt-selection-message-id='answer-2'>",
      "<div data-response-body data-markdown-text-style='assistant-message'><p>Third body.</p></div></div></div>",
      "</div></div></main>"
    ].join(""));
    try {
      const result = await extract(page, { scroll: false });
      assert.deepEqual(result.messages.map(({ id, role, content, sequence }) => [id, role, content.replace(/\n{3,}/g, "\n\n"), sequence]), [
        ["question-1", "user", "Repeat this", 1],
        ["answer-1", "assistant", "## First\n\nFirst body.\n\nSecond body.", 2],
        ["00000000-1111-2222-3333-444444444444", "user", "Repeat this", 3],
        ["answer-2", "assistant", "Third body.", 4]
      ]);
      const stats = result.diagnostics;
      assert.equal(stats.selector_peak_matches['[data-content-search-unit-key$=":assistant"]'], 2);
      assert.equal(stats.selector_peak_matches["[data-response-body]"], 3);
      assert.equal(stats.selector_peak_matches['[data-markdown-text-style="assistant-message"]'], 3);
      assert.deepEqual(stats.multipart_messages, [{ sequence: 2, role: "assistant", blocks: 2 }]);
      assert.equal(stats.native_ids, 4);
      assert.doesNotMatch(JSON.stringify(stats), /First body|Hidden reasoning|answer-1|Repeat this|Inactive timeline/);
    } finally {
      await page.close();
    }
  });

  await t.test("ChatGPT waits for older signed-in history in a reverse virtual scroller", async () => {
    const page = await open(browser, sites.chatgpt, "<!doctype html><main><div id='viewport' role='region' " +
      "data-app-action-timeline-scroll style='height:240px;overflow-y:auto;overflow-anchor:none;display:flex;flex-direction:column-reverse'>" +
      "<div id='turns' style='position:relative;flex:none'></div></div></main>");
    try {
      const before = await page.evaluate(() => {
        const viewport = document.querySelector("#viewport");
        const turns = document.querySelector("#turns");
        let oldest = 5;
        let scheduled = false;
        function render() {
          turns.style.height = ((12 - oldest) * 80) + "px";
          const recent = Math.min(11, 11 - Math.floor(-viewport.scrollTop / 80) + 1);
          turns.replaceChildren();
          for (let turn = recent; turn >= Math.max(oldest, recent - 5); turn--) {
            const pair = document.createElement("div");
            pair.dataset.turnKey = "pair-" + turn;
            pair.style.cssText = "position:absolute;height:80px;bottom:" + ((11 - turn) * 80) + "px";
            pair.innerHTML = '<div data-chatgpt-search-unit-key="t' + turn + ':0:user" data-chatgpt-search-message-ids="u-' + turn +
              '"><div data-user-message-bubble>Prompt ' + turn + '</div></div>' +
              '<div data-chatgpt-search-unit-key="t' + turn + ':1:assistant" data-chatgpt-search-message-ids="a-' + turn +
              ',a-' + turn + '"><div data-response-body>Reply ' + turn + '</div></div>';
            turns.append(pair);
          }
        }
        viewport.addEventListener("scroll", () => {
          render();
          if (scheduled || viewport.scrollTop > -(viewport.scrollHeight - viewport.clientHeight) + 1) return;
          scheduled = true;
          setTimeout(() => {
            oldest = 0;
            render();
          }, 1250);
        });
        render();
        viewport.scrollTop = -91;
        render();
        return viewport.scrollTop;
      });
      const result = await extract(page);
      assert.deepEqual(result.messages.map(({ id, role, content, sequence }) => [id, role, content, sequence]),
        Array.from({ length: 12 }, (_, i) => [
          ["u-" + i, "user", "Prompt " + i, i * 2 + 1], ["a-" + i, "assistant", "Reply " + i, i * 2 + 2]
        ]).flat());
      assert.equal(result.coverage.status, "best_effort");
      assert.equal(result.diagnostics.scroll_container.reversed, true);
      assert.equal(result.diagnostics.scroll_restored, true);
      assert.equal(await page.locator("#viewport").evaluate((node) => node.scrollTop), before);
    } finally {
      await page.close();
    }
  });

  await t.test("ChatGPT waits for older pages, merges remounted rows in order and restores a middle position", async () => {
    const page = await open(browser, sites.chatgpt, html.replace("overflow-y:auto", "overflow-y:auto;overflow-anchor:none"));
    try {
      const before = await page.evaluate(() => {
        const viewport = document.querySelector("#viewport");
        const turns = document.querySelector("#turns");
        const rowHeight = 76;
        let firstLoaded = 12;
        let pending = false;
        function render() {
          const firstVisible = Math.floor(viewport.scrollTop / rowHeight);
          const start = Math.max(firstLoaded, firstLoaded + firstVisible - 1);
          turns.style.height = ((24 - firstLoaded) * rowHeight) + "px";
          turns.replaceChildren();
          for (let index = start; index < Math.min(start + 7, 24); index++) {
            const row = document.createElement("div");
            row.style.cssText = "position:absolute;top:" + ((index - firstLoaded) * rowHeight) + "px";
            const text = index === 0 || index === 2 ? "Repeated prompt" : "Fixture message " + index;
            if (index % 2 && index < 12) {
              row.dataset.testid = "conversation-turn-" + index;
              row.innerHTML = '<h4 class="sr-only">ChatGPT said:</h4><div class="markdown prose" ' +
                'data-message-model-slug="fixture-model" data-message-id="loaded-' + index + '"><p>' + text + '</p></div>';
            } else {
              row.dataset.messageRole = index % 2 ? "assistant" : "user";
              row.dataset.messageId = "loaded-" + index;
              row.textContent = text;
            }
            turns.append(row);
          }
        }
        viewport.addEventListener("scroll", () => {
          render();
          if (viewport.scrollTop > 1 || pending || firstLoaded === 0) return;
          pending = true;
          setTimeout(() => { viewport.dataset.testid = "loading-older-messages"; }, 220);
          setTimeout(() => {
            firstLoaded -= 6;
            delete viewport.dataset.testid;
            pending = false;
            render();
            // The site retains its old top row when it prepends history.
            viewport.scrollTop = 6 * rowHeight;
          }, 520);
        });
        render();
        viewport.scrollTop = 4 * rowHeight + 13;
        render();
        return viewport.scrollTop;
      });
      const result = await extract(page);
      assert.equal(result.coverage.status, "best_effort", JSON.stringify(result.coverage));
      assert.deepEqual(result.messages.map(({ sequence, id, role, content }) => [sequence, id, role, content]),
        Array.from({ length: 24 }, (_, index) => [index + 1, "loaded-" + index, index % 2 ? "assistant" : "user",
          index === 0 || index === 2 ? "Repeated prompt" : "Fixture message " + index]));
      assert.deepEqual(result.diagnostics.parsed_by_role, { user: 12, assistant: 12 });
      assert.equal(result.diagnostics.scroll_container.strategy, "nearest scrollable transcript ancestor");
      assert.equal(result.diagnostics.parsed_messages, 24);
      assert.equal(result.diagnostics.scroll_restored, true);
      assert.ok(result.diagnostics.scroll_iterations.some((iteration) => iteration.loading));
      assert.ok(result.diagnostics.scroll_iterations.some((iteration) => iteration.direction === "top" && iteration.new_messages));
      assert.equal(await page.locator("#viewport").evaluate((node) => node.scrollTop), before + 12 * 76);
    } finally {
      await page.close();
    }
  });

  await t.test("ChatGPT retries the initial render and reports timed-out history or unreadable text", async () => {
    const page = await open(browser, sites.chatgpt, html);
    try {
      await page.evaluate(() => {
        setTimeout(() => {
          document.querySelector("#turns").innerHTML = '<div data-message-author-role="user">Delayed prompt</div>';
        }, 230);
      });
      const delayed = await extract(page, { timeoutMs: 600 });
      assert.equal(delayed.messages[0].content, "Delayed prompt");
      assert.match(delayed.coverage.reasons.join(" "), /time limit/);
      await page.locator("#turns").evaluate((node) => {
        node.insertAdjacentHTML("afterbegin", '<div data-testid="conversation-history-loading">Loading</div>');
      });
      const stalled = await extract(page, { timeoutMs: 400 });
      assert.equal(stalled.coverage.status, "partial");
      assert.match(stalled.coverage.reasons.join(" "), /still loading/);
      assert.equal(stalled.diagnostics.scroll_iterations.at(-1).loading, true);
      await page.locator("#turns").evaluate((node) => {
        node.innerHTML = '<div data-message-author-role="assistant"><button>Fixture confidential text</button></div>';
      });
      const empty = await extract(page, { initialWaitMs: 250, timeoutMs: 600 });
      assert.equal(empty.coverage.status, "failed");
      assert.deepEqual(empty.diagnostics.errors, ["No readable messages were found in this conversation."]);
      assert.equal(empty.diagnostics.rejected_messages, 1);
      assert.doesNotMatch(JSON.stringify(empty.diagnostics), /confidential/);
    } finally {
      await page.close();
    }
  });

  await t.test("ChatGPT parses the selected loaded branch and rejects stale or broken state", async () => {
    const root = { parent: null, message: null };
    const node = (id, parent, role, content) => ({ parent, message: {
      id, author: { role }, content: { parts: [content] }, status: "finished_successfully"
    } });
    const conversation = {
      conversation_id: "fixture-chat", current_node: "chosen", title: "Loaded title",
      mapping: {
        root, q: node("q", "root", "user", "Same prompt"),
        chosen: node("chosen", "q", "assistant", "**Selected branch**\n\n\x60\x60\x60py\nprint(1)\n\x60\x60\x60"),
        sibling: node("sibling", "q", "assistant", "Inactive branch")
      }
    };
    const state = (data) => "<script id='__NEXT_DATA__' type='application/json'>" +
      JSON.stringify({ props: { pageProps: { conversation: data, auth: { accessToken: "fixture-token" } } } }) + "</script>";
    const fallback = "<main><div data-message-author-role='user' data-message-id='unrelated'>Rendered choice</div></main>";
    const page = await open(browser, sites.chatgpt, "<!doctype html>" + state(conversation));
    try {
      const result = await extract(page);
      assert.equal(result.source, "page_state");
      assert.equal(result.coverage.status, "complete");
      assert.deepEqual(result.messages.map((row) => row.id), ["q", "chosen"]);
      assert.doesNotMatch(JSON.stringify(result), /Inactive branch|fixture-token/);
    } finally {
      await page.close();
    }
    for (const data of [conversation, { ...conversation, conversation_id: "another-chat" },
      { ...conversation, current_node: "missing" }]) {
      const page = await open(browser, sites.chatgpt, "<!doctype html>" + state(data) + fallback);
      try {
        const result = await extract(page);
        assert.equal(result.source, "dom_scroll");
        assert.equal(result.coverage.status, "best_effort");
        assert.deepEqual(result.messages.map((row) => row.content), ["Rendered choice"]);
      } finally {
        await page.close();
      }
    }
    const edited = "<main><div data-message-author-role='user' data-message-id='q'>Edited prompt</div></main>";
    const editedPage = await open(browser, sites.chatgpt, "<!doctype html>" + state(conversation) + edited);
    try {
      assert.equal((await extract(editedPage)).messages[0].content, "Edited prompt");
      assert.equal((await extract(editedPage)).source, "dom_scroll");
    } finally {
      await editedPage.close();
    }
  });

  await t.test("marks streaming and bounded snapshots partial, and discards a snapshot after navigation", async () => {
    const page = await open(browser, sites.claude);
    try {
      await page.evaluate(virtualTranscript, { platform: "claude", total: messageCount });
      await page.evaluate(() => {
        document.querySelector("#viewport").dataset.fixtureStreaming = "true";
        document.querySelector("[data-index='47']").dataset.perfRowStreaming = "true";
      });
      const limited = await extract(page, { stepLimit: 1 });
      assert.equal(limited.coverage.status, "partial");
      assert.match(limited.coverage.reasons.join(" "), /still generating/);
      assert.equal(limited.messages.at(-1).complete, false);
      await page.evaluate(() => {
        document.querySelector("#viewport").addEventListener("scroll", () => {
          history.pushState({}, "", "/chat/different");
        }, { once: true });
      });
      assert.match((await extract(page)).error, /Conversation changed/);
    } finally {
      await page.close();
    }
  });
});

test("the unpacked popup creates a local JSON download from an isolated Chrome tab", async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "memrelay-prototype-test-"));
  let context;
  try {
    for (const file of ["index.html", "panel.js", "extractor.js"]) {
      await fs.copyFile(path.join(__dirname, "..", file), path.join(temporary, file));
    }
    const manifest = JSON.parse(await fs.readFile(path.join(__dirname, "..", "manifest.json"), "utf8"));
    assert.deepEqual(manifest.permissions, ["activeTab", "scripting"]);
    assert.equal(manifest.host_permissions, undefined);
    // Playwright opens the popup as a normal tab. Grant it access to the synthetic
    // origin for this test in place of a Chrome toolbar gesture.
    manifest.host_permissions = ["https://gemini.google.com/*"];
    await fs.writeFile(path.join(temporary, "manifest.json"), JSON.stringify(manifest));
    context = await chromium.launchPersistentContext("", {
      channel: "chrome", headless: true, ignoreDefaultArgs: ["--disable-extensions"],
      args: ["--enable-unsafe-extension-debugging", "--host-resolver-rules=MAP gemini.google.com ~NOTFOUND"]
    });
    const cdp = await context.browser().newBrowserCDPSession();
    const { id } = await cdp.send("Extensions.loadUnpacked", { path: temporary });
    await context.route("https://gemini.google.com/**", (route) => route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Popup fixture</title><main class='chat-history-scroll-container'>" +
        "<div class='conversation-container' id='sample'><user-query><div class='query-text'>Local prompt</div></user-query>" +
        "<model-response><message-content><div class='markdown'>Local reply</div></message-content></model-response></div></main>"
    }));
    const fixtureTab = context.pages()[0];
    await fixtureTab.goto(sites.gemini);
    const popup = await context.newPage();
    await popup.goto("chrome-extension://" + id + "/index.html");
    await popup.evaluate(() => {
      const query = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query = () => query({ url: "https://gemini.google.com/*" });
    });
    await popup.getByRole("button", { name: "Extract conversation" }).click();
    await popup.getByText(/Reading visible messages|Checking the start of the conversation/).waitFor();
    await popup.getByText("2 messages extracted · 1 user · 1 assistant").waitFor({ timeout: 7000 });
    await popup.getByText(/Best effort/).waitFor();
    await popup.getByText("Extraction diagnostics").click();
    const diagnosticReport = await popup.locator("#diagnostics").textContent();
    const diagnostics = JSON.parse(diagnosticReport);
    assert.equal(diagnostics.prototype_version, manifest.version);
    assert.equal(diagnostics.platform, "gemini");
    assert.equal(diagnostics.conversation_id, "fixture-chat");
    assert.equal(diagnostics.coverage.status, "best_effort");
    assert.equal(diagnostics.parsed_messages, 2);
    assert.deepEqual(diagnostics.parsed_by_role, { user: 1, assistant: 1 });
    assert.deepEqual(diagnostics.containers_by_role, { user: 1, assistant: 1 });
    assert.equal(diagnostics.native_ids, 2);
    assert.doesNotMatch(diagnosticReport, /Local prompt|Local reply|Popup fixture/);
    await popup.getByRole("button", { name: "Copy Diagnostics" }).click();
    await popup.getByText("Copied.", { exact: true }).waitFor({ timeout: 3000 });
    const downloaded = popup.waitForEvent("download");
    await popup.getByRole("link", { name: "Download JSON" }).click();
    const file = await downloaded;
    const result = JSON.parse(await fs.readFile(await file.path(), "utf8"));
    assert.equal(file.suggestedFilename(), "memrelay-gemini-fixture-chat.json");
    assert.deepEqual(result.messages.map((row) => row.content), ["Local prompt", "Local reply"]);
    assert.equal(result.diagnostics, undefined);
    await fixtureTab.goto("https://gemini.google.com/app");
    await popup.getByRole("button", { name: "Extract conversation" }).click();
    await popup.getByText("Failed", { exact: true }).waitFor();
    assert.equal(await popup.locator("#download").isHidden(), true);
    assert.deepEqual(JSON.parse(await popup.locator("#diagnostics").textContent()).errors,
      ["Open an existing conversation with a stable conversation URL."]);
  } finally {
    await context?.close();
    await fs.rm(temporary, { recursive: true, force: true });
  }
});
