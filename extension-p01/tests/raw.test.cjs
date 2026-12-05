const assert = require("node:assert/strict");
const test = require("node:test");

test("Raw preparation preserves formatting, roles and long transcripts while redacting secrets", async () => {
  const { prepareRaw, estimate, reviewEdit } = await import("../raw.js");
  const code = "日本語 🌱\n\n```python\n    print('one  two')\n```  \n";
  const longReply = "Unabridged reply.\n".repeat(35_000);
  const transcript = {
    title: "Synthetic conversation",
    messages: [
      { role: "user", content: code },
      { role: "assistant", content: longReply },
      { role: "user", content: "password=fixture-only\n**Final turn**" }
    ]
  };
  const raw = prepareRaw(transcript);
  assert.ok(raw.startsWith("# Synthetic conversation\n\nThis is context from a previous conversation."));
  assert.ok(raw.endsWith(
    `## User\n\n${code}\n\n## Assistant\n\n${longReply}\n\n## User\n\npassword=[REDACTED]\n**Final turn**`
  ));
  assert.equal(transcript.messages.at(-1).content, "password=fixture-only\n**Final turn**");
  assert.equal(estimate(raw), Math.ceil(raw.length / 4));
  assert.deepEqual(reviewEdit(" \n "), { ok: false, code: "empty_context" });
  assert.deepEqual(reviewEdit(code + "password=fixture-only"),
    { ok: true, text: code + "password=[REDACTED]", redacted: true });
});
