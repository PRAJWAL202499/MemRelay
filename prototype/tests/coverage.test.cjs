const assert = require("node:assert/strict");
const test = require("node:test");
const { classifyCoverage } = require("../extractor.js");

const stableSnapshot = { topReached: true, bottomReached: true, count: 14 };
const positions = Array.from({ length: 14 }, (_, index) => index + 1);

test("a stable snapshot with both boundaries and an unknown count is best effort", () => {
  const coverage = classifyCoverage(stableSnapshot);
  assert.equal(coverage.status, "best_effort");
  assert.equal(coverage.expected_count, null);
  assert.match(coverage.reasons[0], /no independent confirmation/);
  assert.equal(classifyCoverage({ ...stableSnapshot, expectedCount: 14 }).status, "best_effort");
});

test("ChatGPT coverage flags missing reply evidence and permits uneven role counts", () => {
  const checked = (chatgptRoles) => classifyCoverage({ ...stableSnapshot, chatgptRoles });
  const promptOnly = checked({ users: 12, assistants: 0 });
  assert.equal(promptOnly.status, "partial");
  assert.match(promptOnly.reasons.join(" "), /multiple prompts and no readable assistant replies/);
  const unreadable = checked({ users: 12, assistants: 2, rejectedAssistants: 1 });
  assert.equal(unreadable.status, "partial");
  assert.match(unreadable.reasons.join(" "), /assistant replies were unreadable/);
  const hidden = checked({ users: 1, assistants: 0, hiddenAssistantCandidates: 1 });
  assert.equal(hidden.status, "partial");
  assert.match(hidden.reasons.join(" "), /filtered by visibility/);
  assert.equal(checked({ users: 12, assistants: 2 }).status, "best_effort");
  assert.equal(checked({ users: 1, assistants: 0 }).status, "best_effort");
});

test("complete coverage requires independent branch evidence or a matching contiguous range", () => {
  const indexed = classifyCoverage({ ...stableSnapshot, expectedCount: 14, positions });
  assert.equal(indexed.status, "complete");
  assert.deepEqual(indexed.reasons, []);
  const loaded = classifyCoverage({ stateVerified: true, count: 14 });
  assert.equal(loaded.status, "complete");
  assert.equal(loaded.expected_count, 14);
});

test("missing or unstable evidence makes a readable extraction partial", () => {
  const cases = [
    [{ expectedCount: 16 }, /reported 16/],
    [{ expectedCount: -1 }, /conflicting/],
    [{ positions: [...positions.slice(0, 13), 15] }, /indexes contain gaps/],
    [{ expectedCount: 14, positions: positions.map((position) => position + 1) }, /exceed the range/],
    [{ topReached: false }, /could not confirm both ends/],
    [{ bottomReached: false }, /could not confirm both ends/],
    [{ unresolvedLoading: true }, /still loading/],
    [{ limit: "The extraction time limit was reached." }, /time limit/],
    [{ alignmentIssue: true }, /aligned reliably/],
    [{ contentChanged: true }, /changed while extracting/],
    [{ unreadable: 1 }, /unreadable/],
    [{ generating: true }, /still generating/]
  ];
  for (const [options, reason] of cases) {
    const coverage = classifyCoverage({ ...stableSnapshot, ...options });
    assert.equal(coverage.status, "partial");
    assert.match(coverage.reasons.join(" "), reason);
  }
});

test("an empty transcript or fatal error uses failed coverage", () => {
  const empty = classifyCoverage({ ...stableSnapshot, count: 0 });
  assert.equal(empty.status, "failed");
  assert.equal(empty.reasons[0], "No readable messages were found in this conversation.");
  const error = "Conversation changed during extraction.";
  const fatal = classifyCoverage({ ...stableSnapshot, error });
  assert.equal(fatal.status, "failed");
  assert.equal(fatal.reasons[0], error);
});
