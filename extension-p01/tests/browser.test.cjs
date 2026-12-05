const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs/promises");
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

test("production keeps the prototype platform adapters and DOM readers", async () => {
  const adapterSource = async (folder) =>
    (await fs.readFile(path.join(folder, "extractor.js"), "utf8")).split("  function waitForTranscript")[0];
  assert.equal(await adapterSource(extension), await adapterSource(path.join(root, "prototype")));
});

test("P01 unpacked extension and real Django handoff in disposable Chrome", { timeout: 150_000 }, async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "memrelay-p01-"));
  const dist = path.join(temp, "extension");
  const port = await availablePort();
  const website = `http://127.0.0.1:${port}`;
  const dbEnv = { ...process.env, MEMRELAY_FIXTURE_DB: path.join(temp, "fixture.sqlite3"),
    DJANGO_DEBUG: "True", DJANGO_ALLOWED_HOSTS: "127.0.0.1", DJANGO_COLORS: "nocolor" };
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
    await fs.writeFile(file, (await fs.readFile(file, "utf8")).replaceAll("http://127.0.0.1:8000", website));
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
  await context.route("https://**/*", (route) => {
    const url = new URL(route.request().url());
    const platform = Object.keys(sites).find((name) => new URL(sites[name]).origin === url.origin);
    return route.fulfill({
      contentType: "text/html", body: platform && platform !== "unsupported" ? chat(platform, url) : "<!doctype html><title>Unsupported fixture</title>"
    });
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
    assert.equal(await panel.getByRole("radio", { name: /Raw/ }).isChecked(), true);
    assert.equal(await panel.getByRole("radio", { name: /Balanced/ }).isDisabled(), true);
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
    assert.equal(await panel.getByRole("button", { name: "Prepare raw context" }).isEnabled(), true);
    const retained = await run();
    await panel.getByRole("button", { name: "Prepare raw context" }).click();
    await heading("Ready to continue.").waitFor();
    assert.match(await panel.locator("#preview-notice").innerText(), /Partial transcript/);
    const prepared = await panel.locator("#preview-text").textContent();
    await panel.getByRole("button", { name: "Edit context" }).click();
    await panel.locator("#edit-text").fill("cancel these edits");
    await panel.getByRole("button", { name: "Cancel edits" }).click();
    assert.equal(await panel.locator("#preview-text").textContent(), prepared);
    await panel.getByRole("button", { name: "Edit context" }).click();
    const edited = "日本語\n\n~~~js\n  const n = 1;\n~~~\npassword=fixture-edit";
    await panel.locator("#edit-text").fill(edited);
    await panel.getByRole("button", { name: "Done" }).click();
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

  await t.test("expired sessions return to onboarding and clear temporary extraction", async () => {
    execFileSync(python, ["-c", django, "manage.py", "shell", "-c",
      "from accounts.models import ExtensionSession; from django.utils import timezone; ExtensionSession.objects.update(expires_at=timezone.now())"
    ], { cwd: backend, env: dbEnv, stdio: "pipe" });
    await heading("Sign in to continue.").waitFor();
    assert.equal(await run(), undefined);
    assert.deepEqual(await toolbar(), { popup: base + "popup.html", opensPanel: false });
    await getScreenshot(panel, "18-session-expired");
    assert.ok(appCalls.every((url) => /\/(start|redeem|session)\/$/.test(url)), appCalls.join(", "));
    assert.deepEqual(errors, []);
  });
});
