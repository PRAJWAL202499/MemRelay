const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const test = require("node:test");
const { chromium } = require("playwright");

const extension = path.resolve(__dirname, "..");
const root = path.resolve(extension, "..");
const sites = {
  chatgpt: "https://chatgpt.com/c/fixture-chat",
  claude: "https://claude.ai/chat/fixture-chat",
  gemini: "https://gemini.google.com/u/1/app/fixture-chat?pli=1&source=test",
  unsupported: "https://example.test/"
};
const python = process.env.MEMRELAY_TEST_PYTHON ?? path.join(root, ".venv", "Scripts", "python.exe");
const screenshotDir = process.env.MEMRELAY_P01_SCREENSHOTS ? path.resolve(process.env.MEMRELAY_P01_SCREENSHOTS) : null;
const p02Screenshots = process.env.MEMRELAY_P02_SCREENSHOTS ? path.resolve(process.env.MEMRELAY_P02_SCREENSHOTS) : null;
const p03Screenshots = process.env.MEMRELAY_P03_SCREENSHOTS ? path.resolve(process.env.MEMRELAY_P03_SCREENSHOTS) : null;
const django = "import os,sys; os.environ['DJANGO_SETTINGS_MODULE']='config.settings'; " +
  "from django.conf import settings; settings.DATABASES['default']['NAME']=os.environ['MEMRELAY_FIXTURE_DB']; " +
  "from django.core.management import color; color.supports_color=lambda: False; " +
  "from django.core.management import execute_from_command_line; execute_from_command_line(sys.argv[1:])";

async function waitFor(check, message, timeout = 12_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(80);
  }
  assert.fail(message);
}

async function availablePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function getScreenshot(page, name, locator) {
  if (!screenshotDir) return;
  await fs.mkdir(screenshotDir, { recursive: true });
  await (locator ?? page).screenshot({ path: path.join(screenshotDir, name + ".png"), animations: "disabled" });
}

async function p02Shot(page, name) {
  if (!p02Screenshots) return;
  await fs.mkdir(p02Screenshots, { recursive: true });
  await page.screenshot({ path: path.join(p02Screenshots, name + ".png"), animations: "disabled" });
}

async function p03Shot(page, name) {
  if (!p03Screenshots) return;
  await fs.mkdir(p03Screenshots, { recursive: true });
  await page.screenshot({ path: path.join(p03Screenshots, name + ".png"), animations: "disabled" });
}

function row(platform, i, partial, blank) {
  const role = i % 2 ? "assistant" : "user";
  const body = blank ? "" : i === 0 ? "<p>password=fixture-only-secret</p>" :
    i === 1 ? "<p><strong>Fixture reply</strong></p><pre><code class='language-python'>print(1)</code></pre>" :
    "<p>Synthetic " + role + " message " + (i + 1) + "</p>";
  if (platform === "chatgpt") {
    return `<div data-testid="conversation-turn-${i}"><div data-message-author-role="${role}" data-message-id="m-${i}"><div class="markdown">${body}</div></div></div>`;
  }
  if (platform === "claude") {
    const streaming = partial && i === 5 ? 'data-perf-row-streaming="true"' : "";
    return `<div data-index="${i}" ${streaming}><div data-testid="${role}-message" data-message-id="m-${i}"><div class="prose">${body}</div></div></div>`;
  }
  if (role === "user") return `<user-query data-message-id="m-${i}"><div class="query-text">${body}</div></user-query>`;
  return `<model-response data-message-id="m-${i}"><message-content><div class="markdown">${body}</div></message-content></model-response>`;
}

function chat(platform, url) {
  const blank = url.pathname.endsWith("/broken");
  const empty = url.pathname.endsWith("/empty");
  const partial = url.pathname.endsWith("/partial");
  const loading = url.pathname.endsWith("/loading");
  const count = blank ? 1 : partial ? 6 : 36;
  const rows = empty ? "" : Array.from({ length: count }, (_, i) => row(platform, i, partial, blank)).join("");
  const metadata = platform === "gemini" ? 'id="chat-history" class="chat-history-scroll-container"' :
    platform === "claude" ? 'data-virtuoso-scroller="true" aria-rowcount="' + count + '"' : "";
  const title = url.pathname.endsWith("/fixture-chat") ? "MemRelay development" :
    url.pathname.split("/").at(-1).replace(/-/g, " ");
  return `<!doctype html><title>${title}</title>
    <style>body{color:#ededee;background:#242527;font:14px system-ui;margin:0}
    main{width:min(640px,80vw);margin:30px auto;height:250px;overflow:auto;padding:0 12px}
    main>div,user-query,model-response{display:block;min-height:48px;overflow:hidden}
    body>p{width:min(640px,80vw);margin:20px auto;color:#a1a5ae}</style>
    <main ${metadata} ${loading ? 'aria-busy="true"' : ""}>${loading ? "" : rows}</main>
    <p>Synthetic browser fixture</p>`;
}

function newChat(platform, behavior) {
  const editors = {
    chatgpt: '<div id="prompt-textarea"><div class="ProseMirror" contenteditable="true" role="textbox"><p><br></p></div></div>',
    claude: '<div class="ProseMirror" data-testid="chat-input" contenteditable="true" role="textbox"><p><br></p></div>',
    gemini: '<rich-textarea><div class="ql-editor" contenteditable="true" role="textbox"><p><br></p></div></rich-textarea>'
  };
  const send = platform === "gemini" ? "Send prompt" : "Send message";
  return `<!doctype html><title>Synthetic destination</title>
    <style>form{width:80%;min-height:100px} [contenteditable]{min-height:80px;white-space:pre-wrap}</style>
    <form></form><script>
      const mode = ${JSON.stringify(behavior)};
      const form = document.querySelector("form");
      window.inputCount = 0;
      window.submissions = 0;
      let accept;
      form.addEventListener("submit", event => { event.preventDefault(); window.submissions++; });
      form.addEventListener("input", event => {
        window.inputCount++;
        if (${platform === "chatgpt"} && window.inputCount === 1) {
          setTimeout(() => { if (event.target.isConnected) event.target.replaceWith(event.target.cloneNode(true)); }, 100);
        }
        clearTimeout(accept);
        accept = setTimeout(() => {
          const editor = form.querySelector("[contenteditable]");
          // The fixture editor's document is a sequence of paragraph nodes.
          window.appText = Array.from(editor.children, paragraph => paragraph.textContent).join("\\n").replaceAll("\\u00a0", " ");
          if (mode !== "unverified") form.querySelector("button").disabled = false;
        }, 480);
      });
      setTimeout(() => {
        form.innerHTML = ${JSON.stringify(editors[platform] + `<button data-testid="send-button" aria-label="${send}" disabled>Send</button>`)};
        if (mode === "occupied") form.querySelector("[contenteditable]").textContent = "Existing draft";
      }, mode === "delayed" ? 1800 : 150);
    </script>`;
}

test("production keeps the prototype platform adapters and DOM readers", async () => {
  const adapterSource = async (folder) =>
    (await fs.readFile(path.join(folder, "extractor.js"), "utf8")).split("  function waitForTranscript")[0];
  assert.equal(await adapterSource(extension), await adapterSource(path.join(root, "prototype")));
});

test("Unpacked MemRelay with real Django in disposable Chrome", { timeout: 480_000 }, async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "memrelay-p01-"));
  const dist = path.join(temp, "extension");
  const port = await availablePort();
  const website = `http://127.0.0.1:${port}`;
  const providerCalls = [];
  let nextProviderResult = "normal";
  const fixtureProvider = http.createServer(async (request, response) => {
    let body = "";
    for await (const part of request) body += part;
    const payload = JSON.parse(body);
    providerCalls.push(payload);
    const behavior = nextProviderResult;
    nextProviderResult = "normal";
    if (behavior === "limited") {
      response.writeHead(429).end();
      return;
    }
    const instructions = payload.messages[0].content;
    const content = instructions.includes("Favor fidelity") ?
      "## Objective\nContinue the synthetic project.\n\n## Decisions\nUse SQLite. Run `manage.py check`. Keep 日本語. Tests are pending." :
      instructions.includes("Keep only the core") ? "Use SQLite. Run the pending check." :
        "## Next step\nKeep SQLite and the existing Unicode output. Run the pending check.";
    await delay(behavior === "slow" ? 2600 : 100);
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content } }],
      usage: { prompt_tokens: 110, completion_tokens: 30 } }));
  });
  await new Promise((resolve) => fixtureProvider.listen(0, "127.0.0.1", resolve));
  const dbEnv = { ...process.env, MEMRELAY_FIXTURE_DB: path.join(temp, "fixture.sqlite3"),
    DJANGO_DEBUG: "True", DJANGO_ALLOWED_HOSTS: "127.0.0.1", DJANGO_COLORS: "nocolor",
    MEMRELAY_AI_BASE_URL: `http://127.0.0.1:${fixtureProvider.address().port}/v1`,
    MEMRELAY_AI_API_KEY: "fixture-key", MEMRELAY_AI_MODEL: "synthetic-model",
    MEMRELAY_AI_CONTEXT_TOKENS: "8192", MEMRELAY_AI_MAX_OUTPUT_TOKENS: "2048" };
  const backend = path.join(root, "backend");
  let server;
  let context;
  t.after(async () => {
    await context?.close();
    if (server && server.exitCode === null) {
      const stopped = new Promise((resolve) => server.once("exit", resolve));
      server.kill();
      await stopped;
    }
    await new Promise((resolve) => fixtureProvider.close(resolve));
    await fs.rm(temp, { recursive: true, force: true });
  });

  // Use a disposable DB and loopback port while exercising real Django views, forms and cookies.
  execFileSync(python, ["-c", django, "manage.py", "migrate", "--noinput"], { cwd: backend, env: dbEnv, stdio: "pipe" });
  server = spawn(python, ["-c", django, "manage.py", "runserver", `127.0.0.1:${port}`, "--noreload"],
    { cwd: backend, env: dbEnv, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  let serverErrors = "";
  server.stderr.on("data", (chunk) => { serverErrors = (serverErrors + chunk).slice(-3500); });
  await waitFor(async () => {
    if (server.exitCode !== null) assert.fail("Django fixture exited: " + serverErrors);
    const response = await fetch(website).catch(() => null);
    if (response && !response.ok) assert.fail("Django fixture returned " + response.status + ": " + serverErrors);
    return response?.ok;
  }, "Django fixture did not start");
  await fs.cp(extension, dist, { recursive: true, filter: (file) => !file.endsWith(path.sep + "tests") });
  for (const name of ["api.js", "sidebar.html"]) {
    const file = path.join(dist, name);
    let content = (await fs.readFile(file, "utf8")).replaceAll("http://127.0.0.1:8000", website);
    if (name === "api.js") content = content.replace("  const headers = {};", `
      (globalThis.fixtureApiCalls ??= []).push(route);
      if (route === "history" && globalThis.fixtureSaveBlocked) throw new Error("Synthetic network failure");
      const headers = {};`);
    await fs.writeFile(file, content);
  }

  context = await chromium.launchPersistentContext(path.join(temp, "profile"), {
    channel: "chrome", headless: true, ignoreDefaultArgs: ["--disable-extensions"],
    args: ["--enable-unsafe-extension-debugging", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]
  });
  const errors = [];
  const appCalls = [];
  context.on("weberror", (error) => errors.push(error.error().message));
  context.on("request", (request) => {
    if (request.url().startsWith(website + "/api/extension/")) appCalls.push(new URL(request.url()).pathname);
  });
  let destinationBehavior = "normal";
  await context.route("https://**/*", (route) => {
    const url = new URL(route.request().url());
    const platform = Object.keys(sites).find((name) => new URL(sites[name]).origin === url.origin);
    const newConversation = (platform === "chatgpt" && url.pathname === "/") ||
      (platform === "claude" && url.pathname === "/new") || (platform === "gemini" && url.pathname === "/app");
    const body = newConversation ? newChat(platform, destinationBehavior) :
      platform && platform !== "unsupported" ? chat(platform, url) : "<!doctype html><title>Unsupported fixture</title>";
    return route.fulfill({ contentType: "text/html", body });
  });
  const ai = context.pages()[0];
  await ai.goto(sites.chatgpt);
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send("Extensions.loadUnpacked", { path: dist });
  const base = "chrome-extension://" + id + "/";
  const worker = context.serviceWorkers().find((item) => item.url() === base + "worker.js") ??
    await context.waitForEvent("serviceworker", (item) => item.url() === base + "worker.js");
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 360, height: 560 });
  await popup.goto(base + "popup.html");
  const toolbar = () => worker.evaluate(async () => ({
    popup: await chrome.action.getPopup({}),
    opensPanel: (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick
  }));
  const run = () => worker.evaluate(async () => (await chrome.storage.session.get("extractionRun")).extractionRun);

  await t.test("onboarding and registration survive closing the popup", async () => {
    await popup.getByRole("heading", { name: "Switch AI. Not conversations." }).waitFor();
    assert.deepEqual(await toolbar(), { popup: base + "popup.html", opensPanel: false });
    assert.equal(await run(), undefined);
    const layout = (page, message) => page.evaluate((message) => {
      const { body, documentElement } = document;
      const notice = document.querySelector("#auth-notice");
      if (message) notice.textContent = message;
      const last = notice.textContent ? notice : document.querySelector(".popup-main > section:not([hidden])").lastElementChild;
      const style = getComputedStyle(body);
      return {
        width: body.offsetWidth,
        height: body.offsetHeight,
        padding: style.padding,
        sizing: style.boxSizing,
        fits: body.scrollWidth === body.clientWidth && body.scrollHeight === body.clientHeight &&
          documentElement.scrollWidth === innerWidth && documentElement.scrollHeight === innerHeight &&
          last.getBoundingClientRect().bottom <= innerHeight - 20
      };
    }, message);
    const expected = { width: 360, height: 560, padding: "20px", sizing: "border-box", fits: true };
    assert.deepEqual(await layout(popup), expected);
    await getScreenshot(popup, "01-onboarding", popup.locator("body"));
    assert.deepEqual(await layout(popup, "MemRelay could not reach the website. Check that Django is running and try again."), expected);
    const opened = context.waitForEvent("page");
    await popup.getByRole("button", { name: "Create account" }).click();
    const authTab = await opened;
    await authTab.waitForURL(website + "/register/**");
    await popup.getByRole("heading", { name: "Connecting your account." }).waitFor();
    assert.deepEqual(await layout(popup), expected);
    await popup.setViewportSize({ width: 180, height: 560 });
    assert.equal(await popup.locator("body").evaluate((body) => body.offsetWidth), 360);
    await popup.setViewportSize({ width: 360, height: 560 });
    await getScreenshot(popup, "02-authentication-pending", popup.locator("body"));
    await popup.close();
    await authTab.locator("#id_username").fill("p01-fixture-user");
    await authTab.locator("#id_password1").fill("Fixture-P01-passphrase-273!");
    await authTab.locator("#id_password2").fill("Fixture-P01-passphrase-273!");
    await authTab.getByRole("button", { name: "Create account" }).click();
    await authTab.locator("#id_username").fill("p01-fixture-user");
    await authTab.locator("#id_password").fill("Fixture-P01-passphrase-273!");
    await authTab.getByRole("button", { name: "Sign in" }).click();
    await authTab.getByRole("button", { name: "Connect extension" }).click();
    await authTab.getByRole("heading", { name: "Extension connected" }).waitFor();
    await waitFor(async () => (await toolbar()).opensPanel === true && (await toolbar()).popup === "", "toolbar never switched to the native side panel");
    const connected = await context.newPage();
    await connected.setViewportSize({ width: 360, height: 560 });
    await connected.goto(base + "popup.html");
    await connected.getByRole("heading", { name: "You’re connected." }).waitFor();
    assert.deepEqual(await layout(connected), expected);
    await connected.close();
  });

  let panel = await context.newPage();
  await panel.setViewportSize({ width: 360, height: 560 });
  await panel.goto(base + "sidebar.html");
  await ai.bringToFront();
  const heading = (name) => panel.getByRole("heading", { name, exact: true });
  const extract = () => panel.getByRole("button", { name: "Extract conversation" });
  const detected = () => panel.getByText("Detected", { exact: true }).waitFor();
  const retry = () => panel.getByRole("button", { name: "Retry extraction" });

  await t.test("detects the active ChatGPT chat and handles keyboard destination selection without collecting", async () => {
    await heading("Continue anywhere.").waitFor();
    await detected();
    await panel.getByText("MemRelay development", { exact: true }).waitFor();
    assert.equal(await extract().isEnabled(), true);
    await getScreenshot(panel, "03-main-sidebar");
    const destination = panel.getByRole("button", { name: /Continue with Claude/ });
    await destination.focus();
    await panel.keyboard.press("ArrowDown");
    assert.deepEqual(await panel.getByRole("option").allTextContents(), ["Claude", "Gemini", "Copy context"]);
    await getScreenshot(panel, "04-destination-dropdown");
    await panel.keyboard.press("End");
    await panel.keyboard.press("Enter");
    assert.equal(await panel.getByRole("button", { name: /Continue with Copy context/ }).count(), 1);
    assert.equal(await run(), undefined);
    assert.equal(await ai.locator("main").evaluate((node) => node.scrollTop), 0);
  });

  await t.test("renders the shortcut and opens a real side panel through a trusted click", async () => {
    const shortcut = ai.getByRole("button", { name: "Continue with MemRelay" });
    await shortcut.waitFor();
    await ai.mouse.move(100, 100);
    await getScreenshot(ai, "05-shortcut");
    await shortcut.hover();
    await waitFor(async () => (await shortcut.boundingBox()).width > 200, "shortcut did not expand");
    await getScreenshot(ai, "06-shortcut-hover");
    await shortcut.click();
    await waitFor(() => worker.evaluate(async () => Boolean((await chrome.storage.session.get("highlight")).highlight)),
      "Chrome did not accept the shortcut user gesture");
    await panel.locator("#destination.highlight").waitFor();
    await panel.locator("#destination.highlight").waitFor({ state: "detached" });
    assert.equal(await run(), undefined);
  });

  await t.test("extracts in order, redacts locally, restores scroll, and reopens the result after a tab switch", async () => {
    await panel.setViewportSize({ width: 360, height: 620 });
    const initialScroll = await ai.locator("main").evaluate((node) => {
      node.scrollTop = 475;
      return node.scrollTop;
    });
    await extract().click();
    await heading("Reading your conversation.").waitFor();
    const running = await run();
    assert.ok(running.expiresAt - Date.now() > 180_000, "worker deadline must leave time to return the 180-second extraction");
    await waitFor(async () => Number(await panel.locator("#message-count").textContent()) > 0, "no live extraction count");
    await getScreenshot(panel, "07-extraction-progress");
    await heading("Prepare your context.").waitFor();
    const saved = await run();
    assert.deepEqual(saved.stats.total, 36);
    assert.equal(new Set(saved.transcript.messages.map((message) => message.id)).size, 36);
    assert.deepEqual(saved.transcript.messages.map((message) => message.sequence), Array.from({ length: 36 }, (_, i) => i + 1));
    assert.equal(saved.transcript.messages[0].content, "password=[REDACTED]");
    assert.match(saved.transcript.messages[1].content, /\*\*Fixture reply\*\*/);
    assert.match(saved.transcript.messages[1].content, /print\(1\)/);
    assert.equal(saved.transcript.messages[1].complete, true);
    assert.equal(await ai.locator("main").evaluate((node) => node.scrollTop), initialScroll);
    assert.equal(saved.scrollRestored, true);
    assert.equal(await panel.getByRole("radio", { name: /Balanced/ }).isChecked(), true);
    assert.equal(await panel.getByRole("radio", { name: /Balanced/ }).isEnabled(), true);
    await getScreenshot(panel, "08-extraction-results");
    await panel.getByText("Full transcript", { exact: true }).click();
    assert.equal(await panel.getByRole("button", { name: "Prepare raw context" }).isEnabled(), true);
    await getScreenshot(panel, "09-raw-mode");

    await panel.setViewportSize({ width: 360, height: 560 });
    const other = await context.newPage();
    await other.goto(sites.unsupported);
    await other.bringToFront();
    await panel.getByText("Open ChatGPT, Claude or Gemini.", { exact: true }).waitFor();
    await getScreenshot(panel, "10-unsupported-site");
    assert.equal((await run()).id, saved.id);
    await panel.close();
    await other.close();
    panel = await context.newPage();
    await panel.setViewportSize({ width: 360, height: 560 });
    await panel.goto(base + "sidebar.html");
    await worker.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url });
      await chrome.tabs.update(tab.id, { active: true });
    }, ai.url());
    await heading("Prepare your context.").waitFor({ timeout: 8000 }).catch(async () => {
      const current = await run();
      assert.fail("Reopened panel did not recover its result. " +
        JSON.stringify({ retained: current?.id === saved.id, screen: await panel.locator("main").innerText() }));
    });
  });

  await t.test("handles Gemini loading and query strings, plus partial Claude coverage and failure", async () => {
    await ai.goto("https://gemini.google.com/u/1/app/loading?source=test");
    await panel.getByText("Looking for your conversation…", { exact: true }).waitFor();
    assert.equal(await extract().isDisabled(), true);
    await getScreenshot(panel, "11-conversation-detection");
    await ai.goto(sites.gemini);
    await detected();
    assert.equal(await panel.locator("#platform-name").textContent(), "Gemini");
    await extract().click();
    await heading("Prepare your context.").waitFor();
    assert.equal((await run()).source.id, "fixture-chat");
    assert.equal((await run()).coverage.status, "best_effort");

    await ai.goto("https://claude.ai/chat/partial");
    await detected();
    await extract().click();
    await heading("Prepare your context.").waitFor();
    assert.equal((await run()).source.platform, "claude");
    assert.equal((await run()).coverage.status, "partial");
    assert.equal(await panel.getByRole("radio", { name: /Balanced/ }).isDisabled(), true);
    await panel.setViewportSize({ width: 360, height: 645 });
    await getScreenshot(panel, "12-partial-coverage");
    await panel.getByRole("checkbox", { name: "Continue with a partial transcript" }).check();
    assert.equal(await panel.getByRole("radio", { name: /Raw/ }).isEnabled(), true);
    await panel.getByText("Full transcript", { exact: true }).click();
    assert.equal(await panel.getByRole("button", { name: "Prepare raw context" }).isEnabled(), true);
    const retained = await run();
    await panel.getByRole("button", { name: "Prepare raw context" }).click();
    await heading("Ready to continue.").waitFor();
    assert.match(await panel.locator("#preview-notice").innerText(), /Partial transcript/);
    const prepared = await panel.locator("#preview-text").textContent();
    await panel.getByRole("button", { name: "Edit context" }).click();
    await panel.locator("#edit-text").fill("cancel these edits");
    await panel.getByRole("button", { name: "Cancel edits" }).click();
    await heading("Ready to continue.").waitFor();
    assert.equal(await panel.locator("#preview-text").textContent(), prepared);
    await panel.getByRole("button", { name: "Edit context" }).click();
    const edited = "日本語\n\n~~~js\n  const n = 1;\n~~~\npassword=fixture-edit";
    await panel.locator("#edit-text").fill(edited);
    await panel.getByRole("button", { name: "Done" }).click();
    await heading("Ready to continue.").waitFor();
    assert.equal(await panel.locator("#preview-text").textContent(), edited.replace("fixture-edit", "[REDACTED]"));
    assert.match(await panel.locator("#preview-notice").innerText(), /Recognized secrets were redacted/);
    assert.deepEqual((await run()).transcript, retained.transcript);
    await panel.getByRole("button", { name: "Change mode" }).click();
    await heading("Prepare your context.").waitFor();
    assert.equal((await run()).id, retained.id);
    await panel.getByRole("button", { name: "Discard context" }).click();
    await heading("Continue anywhere.").waitFor();
    await panel.setViewportSize({ width: 360, height: 560 });

    await ai.goto("https://chatgpt.com/c/broken");
    await detected();
    await extract().click();
    await heading("Couldn’t extract the conversation.").waitFor();
    assert.equal(await retry().isEnabled(), true);
    assert.equal((await run()).status, "failed");
    await getScreenshot(panel, "13-extraction-error");
  });

  await t.test("cancel restores scroll and SPA navigation rejects stale transcript state", async () => {
    await ai.goto(sites.chatgpt);
    await detected();
    const initial = await ai.locator("main").evaluate((node) => {
      node.scrollTop = 600;
      return node.scrollTop;
    });
    await extract().click();
    await heading("Reading your conversation.").waitFor();
    await waitFor(async () => await ai.locator("main").evaluate((node) => node.scrollTop) !== initial, "extraction never moved the viewport");
    await panel.getByRole("button", { name: "Cancel extraction" }).click();
    await heading("Extraction cancelled.").waitFor();
    assert.equal(await ai.locator("main").evaluate((node) => node.scrollTop), initial);
    assert.equal((await run()).transcript, undefined);
    await getScreenshot(panel, "14-extraction-cancelled");

    await retry().click();
    await heading("Reading your conversation.").waitFor();
    await ai.evaluate(() => {
      history.pushState({}, "", "/c/replacement");
      document.title = "Replacement chat — " + "Long conversation title ".repeat(12);
    });
    await panel.getByText("Looking for your conversation…", { exact: true }).waitFor();
    assert.equal(await extract().isDisabled(), true);
    await panel.getByText("The page still shows the previous conversation. Refresh the AI tab and try again.").waitFor();
    await getScreenshot(panel, "15-identification-error");
    await ai.locator("main").evaluate((node) => {
      const replacement = node.cloneNode(true);
      node.replaceWith(replacement);
    });
    await detected();
    assert.equal(await run(), undefined);
    await ai.goto("https://chatgpt.com/c/empty");
    await panel.getByText("No messages were found in this conversation.").waitFor();
    assert.equal(await extract().isDisabled(), true);
    await getScreenshot(panel, "16-empty-conversation");
  });

  await t.test("fits 280–500px and keeps the footer and keyboard controls reachable", async () => {
    await ai.goto(sites.chatgpt);
    await detected();
    await extract().click();
    await heading("Prepare your context.").waitFor();
    await panel.getByText("Full transcript", { exact: true }).click();
    for (const width of [280, 320, 360, 400, 500]) {
      await panel.setViewportSize({ width, height: 430 });
      const layout = await panel.evaluate(() => {
        const main = document.querySelector("main");
        const footer = document.querySelector("footer").getBoundingClientRect();
        return {
          fits: main.scrollWidth <= main.clientWidth && document.documentElement.scrollWidth <= innerWidth,
          footerVisible: footer.bottom <= innerHeight && main.getBoundingClientRect().bottom <= footer.top
        };
      });
      assert.deepEqual(layout, { fits: true, footerVisible: true }, `viewport ${width}`);
      await panel.getByRole("radio", { name: /Raw/ }).focus();
      await panel.keyboard.press("Tab");
      assert.equal(await panel.getByRole("button", { name: "Prepare raw context" }).evaluate(
        (button) => document.activeElement === button), true);
    }
    await panel.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await panel.locator(".spinner").first().evaluate((node) => getComputedStyle(node).animationName), "none");
    await panel.setViewportSize({ width: 280, height: 620 });
    await panel.evaluate(() => {
      document.activeElement.blur();
      document.querySelector("main").scrollTop = 0;
    });
    await getScreenshot(panel, "17-sidebar-280px");
    await panel.setViewportSize({ width: 360, height: 560 });
  });

  await t.test("content script initializes once and respects the website preference", async () => {
    const aiId = await worker.evaluate(async () => (await chrome.tabs.query({ url: "https://chatgpt.com/*" }))[0].id);
    for (let repeat = 0; repeat < 2; repeat++) {
      await worker.evaluate((tabId) => chrome.scripting.executeScript({
        target: { tabId }, files: ["extractor.js", "redaction.js", "shortcut.js", "content.js"]
      }), aiId);
    }
    assert.equal(await ai.locator("#memrelay-shortcut").count(), 1);
    const account = context.pages().find((page) => page.url().startsWith(website + "/extension/authorize/"));
    await account.goto(website + "/account/");
    await account.getByRole("checkbox").uncheck();
    await account.getByRole("button", { name: "Save settings" }).click();
    await ai.bringToFront();
    await ai.reload();
    await detected();
    await ai.locator("#memrelay-shortcut").waitFor({ state: "detached" });
  });

  async function preview(source, target, width = 360, shot = null) {
    await panel.setViewportSize({ width, height: 690 });
    await ai.goto(sites[source]);
    await ai.bringToFront();
    await detected();
    await panel.locator("#destination").click();
    await panel.getByRole("option", { name: target, exact: true }).click();
    await extract().click();
    await heading("Prepare your context.").waitFor();
    const original = await run();
    const acknowledge = panel.locator("#partial-confirm");
    if (await acknowledge.isVisible()) await acknowledge.check();
    await panel.getByText("Full transcript", { exact: true }).click();
    if (shot) await p02Shot(panel, shot);
    await panel.getByRole("button", { name: "Prepare raw context" }).click();
    await heading("Ready to continue.").waitFor();
    return original;
  }

  function visibleLayout() {
    return panel.evaluate(() => {
      const main = document.querySelector("main");
      const footer = document.querySelector("footer").getBoundingClientRect();
      return main.scrollWidth === main.clientWidth && document.documentElement.scrollWidth <= innerWidth &&
        main.getBoundingClientRect().bottom <= footer.top && footer.bottom <= innerHeight;
    });
  }

  async function beginDestination(target, behavior = "normal") {
    destinationBehavior = behavior;
    const opened = context.waitForEvent("page");
    await panel.getByRole("button", { name: "Continue with " + target }).click();
    return opened;
  }

  async function restart(destinationPage) {
    await panel.getByRole("button", { name: "Start another transfer" }).click();
    await heading("Continue anywhere.").waitFor();
    await destinationPage?.close();
    assert.equal(await run(), undefined);
  }

  async function cleanupTransferFixture() {
    await worker.evaluate(async () => {
      globalThis.fixtureSaveBlocked = false;
      if ((await chrome.storage.session.get("extractionRun")).extractionRun?.workflow) {
        await chrome.storage.session.remove("extractionRun");
      }
    });
    for (const page of context.pages()) {
      if (page !== ai && ["https://chatgpt.com/", "https://claude.ai/new", "https://gemini.google.com/app"].includes(page.url())) {
        await page.close();
      }
    }
  }

  const crossPlatform = [
    ["chatgpt", "Claude"], ["chatgpt", "Gemini"], ["claude", "ChatGPT"],
    ["claude", "Gemini"], ["gemini", "ChatGPT"], ["gemini", "Claude"]
  ];
  const editedText = "日本語 🌱\n\n**Keep Markdown**\n\n```python\n    print('one  two')\n```\n\n";
  await t.test("Raw preview, editing and all six destination combinations", async (scenario) => {
    scenario.after(cleanupTransferFixture);
    assert.equal(await worker.evaluate(() => (globalThis.fixtureApiCalls ?? []).includes("history")), false);
    for (const [index, [source, target]] of crossPlatform.entries()) {
      const original = await preview(source, target, index === 0 ? 280 : index === 1 ? 500 : 360,
        index === 0 ? "01-raw-narrow" : index === 2 ? "01-raw" : null);
      assert.ok(await visibleLayout());
      const raw = await panel.locator("#preview-text").textContent();
      let cursor = 0;
      for (const message of original.transcript.messages) {
        const turn = `## ${message.role === "user" ? "User" : "Assistant"}\n\n${message.content}`;
        const offset = raw.indexOf(turn, cursor);
        assert.ok(offset >= cursor);
        cursor = offset + turn.length;
      }
      if (index === 1) {
        await p02Shot(panel, "02-preview-wide");
        await panel.setViewportSize({ width: 360, height: 690 });
        await p02Shot(panel, "02-preview");
      }
      await panel.getByRole("button", { name: "Edit context" }).click();
      const approved = target === "ChatGPT" && source === "gemini" ?
        editedText + ("Large transcript segment. ".repeat(20) + "\n").repeat(80) : editedText;
      await panel.locator("#edit-text").fill(approved);
      assert.ok(await visibleLayout());
      if (index === 0) {
        await panel.setViewportSize({ width: 360, height: 620 });
        await panel.locator("#edit-text").evaluate((node) => { node.scrollTop = 0; });
        await p02Shot(panel, "03-editor");
      }
      if (index === 1) {
        await waitFor(async () => (await run()).workflow.editText === approved, "Editor draft was not retained");
        await panel.reload();
        await heading("Edit your context.").waitFor();
        assert.equal(await panel.locator("#edit-text").inputValue(), approved);
      }
      await panel.getByRole("button", { name: "Done" }).click();
      await heading("Ready to continue.").waitFor();
      assert.ok(await panel.locator("#preview-text").textContent() === approved, "Preview must preserve the approved edit");
      const destinationPage = await beginDestination(target, index === 0 ? "delayed" : "normal");
      if (index === 0) {
        await heading("Moving your context.").waitFor();
        await panel.getByText("Waiting for composer", { exact: true }).waitFor();
        assert.ok(await visibleLayout());
        await p02Shot(panel, "04-progress");
        await panel.close();
        panel = await context.newPage();
        await panel.setViewportSize({ width: 360, height: 620 });
        await panel.goto(base + "sidebar.html");
        await destinationPage.bringToFront();
      }
      await heading("You’re all set.").waitFor();
      const state = await run();
      assert.ok(state.workflow.savedId);
      assert.equal(state.transcript, undefined);
      assert.equal(state.workflow.text, undefined);
      assert.equal(await panel.locator("#preview-text").textContent(), "");
      assert.ok(await visibleLayout());
      assert.ok(await destinationPage.evaluate(() => window.inputCount > 0 && window.submissions === 0));
      assert.ok(await destinationPage.evaluate(() => window.appText) === approved, "Fixture editor must receive the exact approved text");
      if (index === 0) {
        await p02Shot(panel, "05-complete");
        const dashboard = context.waitForEvent("page");
        await panel.locator("#complete").getByRole("link", { name: "Open dashboard" }).click();
        const history = await dashboard;
        await history.waitForURL(website + "/dashboard/");
        await history.goto(website + "/conversations/");
        await history.getByRole("link", { name: "MemRelay development" }).click();
        await history.getByText("password=[REDACTED]", { exact: true }).waitFor();
        assert.equal(await history.locator(".message-card").count(), original.stats.total);
        await history.goto(website + "/summaries/" + state.workflow.savedId + "/");
        const download = await history.request.get(website + "/summaries/" + state.workflow.savedId + "/download/md/");
        assert.equal(await download.text(), approved);
        await history.close();
      }
      await restart(destinationPage);
    }
  });

  await t.test("separate insertion and save failures with scoped retries", async (scenario) => {
    scenario.after(cleanupTransferFixture);
    await preview("gemini", "ChatGPT");
    await worker.evaluate(() => { globalThis.fixtureSaveBlocked = true; });
    const destinationPage = await beginDestination("ChatGPT");
    await heading("Couldn’t save your history.").waitFor();
    assert.equal(await panel.locator("#error-summary").getByText("Inserted", { exact: true }).count(), 1);
    const insertedEvents = await destinationPage.evaluate(() => window.inputCount);
    assert.ok(insertedEvents > 0);
    await worker.evaluate(() => { globalThis.fixtureSaveBlocked = false; });
    await panel.getByRole("button", { name: "Retry save" }).click();
    await heading("You’re all set.").waitFor();
    assert.equal(await destinationPage.evaluate(() => window.inputCount), insertedEvents);
    await restart(destinationPage);

    await preview("claude", "ChatGPT");
    const unverified = await beginDestination("ChatGPT", "unverified");
    await heading("Couldn’t verify insertion.").waitFor();
    assert.equal(await panel.locator("#error-summary").getByText("Saved", { exact: true }).count(), 1);
    await p02Shot(panel, "06-error");
    for (const width of [280, 500]) {
      await panel.setViewportSize({ width, height: 560 });
      assert.ok(await visibleLayout());
      await panel.getByRole("button", { name: "Retry insertion" }).focus();
    }
    await panel.setViewportSize({ width: 360, height: 690 });
    const savedId = (await run()).workflow.savedId;
    const unverifiedEvents = await unverified.evaluate(() => window.inputCount);
    assert.ok(unverifiedEvents > 0);
    await unverified.locator("button[aria-label='Send message']").evaluate((button) => { button.disabled = false; });
    await panel.getByRole("button", { name: "Retry insertion" }).click();
    await heading("You’re all set.").waitFor();
    assert.equal((await run()).workflow.savedId, savedId);
    assert.deepEqual(await unverified.evaluate(() => [window.inputCount, window.submissions]), [unverifiedEvents, 0]);
    await restart(unverified);

    await preview("claude", "Gemini");
    await worker.evaluate(() => { globalThis.fixtureSaveBlocked = true; });
    const closed = await beginDestination("Gemini", "delayed");
    await closed.close();
    await heading("The destination tab closed.").waitFor();
    assert.match(await panel.locator("#transfer-error-detail").innerText(), /website didn’t acknowledge/);
    await worker.evaluate(() => { globalThis.fixtureSaveBlocked = false; });
    await panel.getByRole("button", { name: "Retry save" }).click();
    await panel.locator("#error-summary").getByText("Saved", { exact: true }).waitFor();
    destinationBehavior = "normal";
    const nextTab = context.waitForEvent("page");
    await panel.getByRole("button", { name: "Retry insertion" }).click();
    const reopened = await nextTab;
    await heading("You’re all set.").waitFor();
    await restart(reopened);
  });

  await t.test("clipboard success, selectable fallback and occupied drafts", async (scenario) => {
    scenario.after(cleanupTransferFixture);
    await preview("chatgpt", "Copy context");
    const approved = await panel.locator("#preview-text").textContent();
    await panel.evaluate(() => {
      const native = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = async (value) => {
        if (!window.allowFixtureCopy) throw new DOMException("Synthetic clipboard denial", "NotAllowedError");
        await native(value);
        window.lastCopied = value;
      };
    });
    await panel.getByRole("button", { name: "Copy context" }).click();
    await heading("Couldn’t copy your context.").waitFor();
    assert.equal(await panel.locator("#manual-text").inputValue(), approved);
    const savedId = (await run()).workflow.savedId;
    await panel.evaluate(() => { window.allowFixtureCopy = true; });
    await panel.bringToFront();
    await panel.getByRole("button", { name: "Copy context" }).click();
    await heading("You’re all set.").waitFor();
    assert.equal(await panel.evaluate(() => window.lastCopied), approved);
    assert.equal((await run()).workflow.savedId, savedId);
    await restart();

    await preview("chatgpt", "Claude");
    const occupied = await beginDestination("Claude", "occupied");
    await heading("The composer already has a draft.").waitFor();
    assert.equal(await occupied.locator("[contenteditable]").innerText(), "Existing draft");
    assert.equal(await occupied.evaluate(() => window.inputCount), 0);
    await panel.bringToFront();
    await panel.getByRole("button", { name: "Copy context" }).click();
    await panel.locator("#error-summary").getByText("Copied", { exact: true }).waitFor();
    assert.equal(await occupied.evaluate(() => window.submissions), 0);
    await restart(occupied);
    const calls = await worker.evaluate(() => globalThis.fixtureApiCalls);
    assert.ok(calls.includes("history"));
    assert.ok(calls.every((route) => ["start", "redeem", "session", "history"].includes(route)));
    const usage = execFileSync(python, ["-c", django, "manage.py", "shell", "-c",
      "from dev_dashboard.models import AIRequestLog; print(AIRequestLog.objects.count())"
    ], { cwd: backend, env: dbEnv, stdio: "pipe", encoding: "utf8" });
    assert.equal(usage.trim().split(/\r?\n/).at(-1), "0");
  });

  await t.test("AI generation, cancellation, retries, edited preview and saved history", async (scenario) => {
    scenario.after(cleanupTransferFixture);
    async function extractFor(target, source = "chatgpt") {
      await ai.goto(sites[source]);
      await ai.bringToFront();
      await detected();
      await panel.locator("#destination").click();
      await panel.getByRole("option", { name: target, exact: true }).click();
      await extract().click();
      await heading("Prepare your context.").waitFor();
    }
    const choose = (mode) => panel.locator(".mode-card").getByText(mode, { exact: true }).click();
    const generate = () => panel.getByRole("button", { name: "Generate context" }).click();
    const previewText = () => panel.locator("#preview-text").textContent();
    const changeMode = () => panel.getByRole("button", { name: "Change mode" }).click();
    await panel.setViewportSize({ width: 360, height: 720 });
    await extractFor("Claude");
    const retained = await run();
    const initialScroll = await ai.locator("main").evaluate((node) => node.scrollTop);
    await p03Shot(panel, "01-modes");
    assert.equal(providerCalls.length, 0, "Raw regression must never reach the provider");
    assert.equal(await panel.getByRole("radio", { name: /Balanced/ }).isChecked(), true);
    nextProviderResult = "slow";
    await generate();
    await heading("Preparing your context.").waitFor();
    await waitFor(() => providerCalls.length === 1, "Django did not reach the fixture provider");
    await p03Shot(panel, "02-generation");
    await panel.getByRole("button", { name: "Cancel generation" }).click();
    await panel.getByText(/provider may already have processed/).waitFor();
    await choose("Minimal");
    nextProviderResult = "limited";
    await generate();
    await panel.getByText(/rate or quota limit/).waitFor();
    await p03Shot(panel, "03-generation-error");
    await generate();
    await heading("Ready to continue.").waitFor();
    assert.match(await previewText(), /Use SQLite\. Run the pending check\./);
    await changeMode();
    await choose("Detailed");
    await generate();
    await heading("Ready to continue.").waitFor();
    assert.match(await previewText(), /Tests are pending/);
    await changeMode();
    await choose("Balanced");
    await generate();
    await heading("Ready to continue.").waitFor();
    assert.match(await previewText(), /Keep SQLite and the existing Unicode output/);
    assert.equal((await run()).id, retained.id);
    assert.deepEqual((await run()).transcript, retained.transcript);
    assert.equal(await ai.locator("main").evaluate((node) => node.scrollTop), initialScroll);
    assert.equal(providerCalls.length, 5);
    assert.match(providerCalls[0].messages[1].content, /password=\[REDACTED\]/);
    assert.doesNotMatch(providerCalls[0].messages[1].content, /fixture-only-secret/);
    for (const width of [280, 320, 360, 400, 500]) {
      await panel.setViewportSize({ width, height: 720 });
      assert.equal(await visibleLayout(), true, `AI preview at ${width}px`);
      await p03Shot(panel, `04-preview-${width}px`);
    }
    await panel.setViewportSize({ width: 360, height: 720 });
    await panel.getByRole("button", { name: "Edit context" }).click();
    const edit = "## Approved\n\n日本語\n\n`check`\n\n" + "long ".repeat(600) + "\npassword=secret-in-edit";
    await panel.locator("#edit-text").fill(edit);
    await p03Shot(panel, "05-editor");
    await panel.getByRole("button", { name: "Done" }).click();
    const approved = edit.replace("secret-in-edit", "[REDACTED]");
    assert.match(await panel.locator("#preview-reduction").textContent(), /^-/);
    await changeMode();
    await choose("Balanced");
    await generate();
    await heading("Ready to continue.").waitFor();
    assert.equal(await previewText(), approved);
    assert.equal(providerCalls.length, 5);
    await worker.evaluate(() => { globalThis.fixtureSaveBlocked = true; });
    const target = await beginDestination("Claude", "delayed");
    await heading("Moving your context.").waitFor();
    await p03Shot(panel, "06-transfer");
    await heading("Couldn’t save your history.").waitFor();
    await p03Shot(panel, "07-transfer-error");
    const inputEvents = await target.evaluate(() => window.inputCount);
    assert.ok(inputEvents > 0);
    await worker.evaluate(() => { globalThis.fixtureSaveBlocked = false; });
    await panel.getByRole("button", { name: "Retry save" }).click();
    await heading("You’re all set.").waitFor();
    await p03Shot(panel, "08-complete");
    assert.match(await panel.locator("#complete-summary").innerText(), /Balanced/);
    assert.deepEqual(await target.evaluate(() => [window.inputCount, window.submissions, window.appText]),
      [inputEvents, 0, approved]);
    assert.equal(providerCalls.length, 5);
    const id = (await run()).workflow.savedId;
    const history = await context.request.get(website + `/summaries/${id}/download/md/`);
    assert.equal(await history.text(), approved);
    await restart(target);

    for (const [source, destination] of [
      ["chatgpt", "Gemini"], ["claude", "ChatGPT"], ["claude", "Gemini"],
      ["gemini", "ChatGPT"], ["gemini", "Claude"]
    ]) {
      await extractFor(destination, source);
      await choose("Minimal");
      await generate();
      await heading("Ready to continue.").waitFor();
      const approvedText = await previewText();
      const tab = await beginDestination(destination);
      await heading("You’re all set.").waitFor();
      assert.ok(await tab.evaluate(() => window.inputCount > 0));
      assert.deepEqual(await tab.evaluate(() => [window.submissions, window.appText]), [0, approvedText]);
      await restart(tab);
    }
  });

  await t.test("expired sessions return to onboarding and clear temporary extraction", async () => {
    execFileSync(python, ["-c", django, "manage.py", "shell", "-c",
      "from accounts.models import ExtensionSession; from django.utils import timezone; ExtensionSession.objects.update(expires_at=timezone.now())"
    ], { cwd: backend, env: dbEnv, stdio: "pipe" });
    await heading("Sign in to continue.").waitFor();
    assert.equal(await run(), undefined);
    assert.deepEqual(await toolbar(), { popup: base + "popup.html", opensPanel: false });
    await getScreenshot(panel, "18-session-expired");
    assert.ok(appCalls.every((url) => /\/(start|redeem|session|generate|history)\/$/.test(url)), appCalls.join(", "));
    assert.deepEqual(errors, []);
  });
});
