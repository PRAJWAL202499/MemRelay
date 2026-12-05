const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { chromium } = require("playwright");

const production = path.resolve(__dirname, "../extractor.js");
const standalone = path.resolve(__dirname, "../../prototype/extractor.js");
const url = "https://chatgpt.com/c/long-extraction-fixture";
const html = "<!doctype html><title>Local history fixture</title>" +
  "<main id='viewport' style='height:240px;overflow-y:auto;overflow-anchor:none'>" +
  "<div id='turns' style='position:relative'></div></main>";

function virtualHistory({ total, first, delayMs, loadFromTop, windowSize = 4, growing = false, disjoint = false }) {
  const viewport = document.querySelector("#viewport");
  const turns = document.querySelector("#turns");
  const rowHeight = 90;
  let oldest = first;
  let pending = false;
  let end = growing ? first + 6 : total;
  let visiblePage = 0;

  function render() {
    turns.style.height = (total - oldest) * rowHeight + "px";
    const atEnd = viewport.scrollTop >= viewport.scrollHeight - viewport.clientHeight - 1;
    const start = disjoint ? visiblePage : windowSize >= total ? oldest : atEnd ? Math.max(oldest, end - windowSize) :
      oldest + Math.floor(viewport.scrollTop / rowHeight);
    const rows = [];
    for (let index = start; index < Math.min(start + windowSize, end); index++) {
      const row = document.createElement("div");
      row.style.cssText = `position:absolute;top:${(index - oldest) * rowHeight}px;inset-inline:0;height:65px`;
      row.dataset.messageAuthorRole = index % 2 ? "assistant" : "user";
      row.dataset.messageId = "native-" + index;
      row.textContent = index % 2 ? "Synthetic reply " + index : "Repeated prompt";
      rows.push(row);
      if (index === start + 1) rows.push(row.cloneNode(true));
    }
    turns.replaceChildren(...rows);
  }

  viewport.addEventListener("scroll", () => {
    render();
    if (!loadFromTop || pending || !oldest || viewport.scrollTop > 1) return;
    pending = true;
    viewport.dataset.testid = "loading-older-messages";
    setTimeout(() => {
      const prepend = Math.min(36, oldest);
      oldest -= prepend;
      render();
      // This site keeps the previously visible turn in view when loading older history.
      viewport.scrollTop = prepend * rowHeight;
      delete viewport.dataset.testid;
      pending = false;
      render();
    }, delayMs);
  });
  render();
  viewport.scrollTop = growing || disjoint ? 0 : Math.max(0, viewport.scrollHeight - viewport.clientHeight - 105);
  render();
  if (growing) {
    viewport.dataset.testid = "conversation-history-loading";
    const timer = setInterval(() => {
      if (++end >= total) clearInterval(timer);
      render();
    }, 150);
  }
  if (disjoint) {
    viewport.dataset.testid = "conversation-history-loading";
    setTimeout(() => {
      visiblePage = 12;
      render();
    }, 250);
  }
  return viewport.scrollTop;
}

test("production scroll coverage on short and long histories", { timeout: 70_000 }, async (t) => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  async function run(script, fixture, options = {}) {
    const page = await browser.newPage();
    try {
      await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: html }));
      await page.goto(url);
      await page.addScriptTag({ path: script });
      const before = await page.evaluate(virtualHistory, fixture);
      const { result, progress } = await page.evaluate(async (options) => {
        const progress = [];
        const result = await MemRelayPrototype.extract({
          ...options, onProgress: (stage) => progress.push(stage),
          isCancelled: () => Boolean(options.cancel && progress.some((event) => event.loading))
        });
        return { result, progress };
      }, options);
      return { result, before, progress, after: await page.locator("#viewport").evaluate((node) => node.scrollTop) };
    } finally {
      await page.close();
    }
  }

  await t.test("short history completes without a lazy-loading wait", async () => {
    const { result, before, after, progress } = await run(production, { total: 8, first: 0, windowSize: 8 });
    assert.equal(result.coverage.status, "best_effort", JSON.stringify(result.coverage));
    assert.equal(result.messages.length, 8);
    assert.equal(after, before);
    assert.equal(progress.some(({ loading }) => loading), false);
  });

  await t.test("slow prepends exceed the old stall window and preserve ordered native IDs", async () => {
    const fixture = { total: 156, first: 36, delayMs: 5000, loadFromTop: true, windowSize: 3 };
    const previous = await run(standalone, fixture);
    assert.equal(previous.result.coverage.status, "partial");
    assert.equal(previous.result.coverage.bottom_reached, false);
    assert.ok(previous.result.messages.length < 156);
    assert.match(previous.result.coverage.reasons.join(" "), /still loading/);

    const { result, before, after, progress } = await run(production, fixture);
    assert.equal(result.coverage.status, "best_effort", JSON.stringify(result.coverage));
    assert.equal(result.coverage.top_reached, true);
    assert.equal(result.coverage.bottom_reached, true);
    assert.deepEqual(result.messages.map(({ id }) => id), Array.from({ length: 156 }, (_, i) => "native-" + i));
    assert.equal(result.messages.filter(({ content }) => content === "Repeated prompt").length, 78);
    assert.ok(result.diagnostics.deduplication.overlap_observations_merged > 0);
    assert.ok(result.diagnostics.deduplication.same_window_rows_removed > 0);
    assert.ok(progress.some(({ stage, loading }) => stage === "checking_top" && loading));
    assert.equal(result.diagnostics.scroll_restored, true);
    assert.equal(after, before + 36 * 90);
  });

  await t.test("hard time limit stays honest even while a loading history changes", async () => {
    const { result, before, after } = await run(production, { total: 22, first: 0, windowSize: 16, growing: true },
      { timeoutMs: 550, historyIdleMs: 275, waitMs: 35 });
    assert.equal(result.coverage.status, "partial");
    assert.match(result.coverage.reasons.join(" "), /time limit was reached/);
    assert.match(result.coverage.reasons.join(" "), /still loading/);
    assert.ok(result.messages.length > 6 && result.messages.length < 22);
    assert.equal(after, before);
  });

  await t.test("a hard deadline with disjoint windows reports the three original warnings", async () => {
    const fixture = { total: 24, first: 0, windowSize: 2, disjoint: true };
    const previous = await run(standalone, fixture, { timeoutMs: 1200, waitMs: 35 });
    const current = await run(production, fixture, { timeoutMs: 1200, waitMs: 35 });
    for (const { result, before, after } of [previous, current]) {
      assert.equal(result.coverage.status, "partial", JSON.stringify(result.coverage));
      assert.match(result.coverage.reasons.join(" "), /could not confirm both ends/);
      assert.match(result.coverage.reasons.join(" "), /time limit was reached/);
      assert.match(result.coverage.reasons.join(" "), /could not be aligned reliably/);
      assert.equal(after, before);
    }
  });

  await t.test("an idle load times out and a separate run can cancel during loading", async () => {
    const fixture = { total: 18, first: 6, delayMs: 5000, loadFromTop: true };
    const stalled = await run(production, fixture, { timeoutMs: 2500, historyIdleMs: 250, waitMs: 40 });
    assert.equal(stalled.result.coverage.status, "partial");
    assert.match(stalled.result.coverage.reasons.join(" "), /No transcript changes/);
    assert.equal(stalled.after, stalled.before);
    const cancelled = await run(production, fixture, { cancel: true, waitMs: 40 });
    assert.equal(cancelled.result.error, "Extraction cancelled.");
    assert.equal(cancelled.result.diagnostics.scroll_restored, true);
    assert.equal(cancelled.after, cancelled.before);
  });
});
