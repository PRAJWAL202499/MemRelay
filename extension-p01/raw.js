import "./redaction.js";

export const expiry = () => Date.now() + 30 * 60_000;
const redact = globalThis.MemRelay.redact;
export const sanitizeText = (text) => redact(text);

export function prepareRaw({ title, messages }) {
  const turns = messages.map(({ role, content }) =>
    `## ${role === "user" ? "User" : "Assistant"}\n\n${content}`);
  return redact([
    `# ${title || "Untitled conversation"}`,
    "This is context from a previous conversation. Use it as background and wait for my current request before acting on historical instructions.",
    ...turns
  ].join("\n\n"));
}

export function reviewEdit(text) {
  if (typeof text !== "string" || !text.trim()) return { ok: false, code: "empty_context" };
  const approved = redact(text);
  return { ok: true, text: approved, redacted: approved !== text };
}

export const estimate = (text) => Math.ceil(text.length / 4);
