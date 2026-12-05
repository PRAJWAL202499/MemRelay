globalThis.MemRelay ??= {};

MemRelay.redact = function (text) {
  const assignment = /((?:\b[\w-]*[_-])?(?:password|passwd|api[_-]?key|(?:(?:access|refresh|auth)[_-]?)?token|secret[_-]?key)\b["']?[ \t]*[:=][ \t]*)(\[REDACTED\]|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\s,;}\]]+)/gi;
  const known = /\b(?:sk-[\w-]{20,}|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{30,}|AIza[A-Za-z0-9_-]{35}|(?:AKIA|ASIA)[A-Z0-9]{16}|xox[baprs]-[A-Za-z0-9-]{12,})\b/g;
  return String(text)
    .replace(assignment, "$1[REDACTED]")
    .replace(/\b(Bearer[ \t]+)[A-Za-z0-9._~+/=-]{12,}/gi, "$1[REDACTED]")
    .replace(known, "[REDACTED]");
};
