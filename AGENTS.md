# MemRelay - AGENTS.md

## Project and authority
Build MemRelay V2 as a simple, working college full-stack project. The user builds the entire application first; teammate enhancements are optional and must not block delivery. Follow this file and the current phase prompt. The revised specification at docs/MemRelay_V2_Revised_Specification.pdf is background; its page 9 work allocation is superseded. Do not use the original 23-page specification to reintroduce removed features. If there is a genuine conflict, report it and follow the latest explicit user decision.

## Fixed scope
- One Django/DRF backend and central SQLite database; Django Templates, HTML/CSS and vanilla JavaScript; Chrome Manifest V3; ChatGPT, Claude and Gemini adapters; one configurable external LLM API. No database per user/chat.
- New chats started while recording is enabled capture automatically. Previously unrecorded old chats require manual capture; once captured, resume recording on reopening. If uncertain whether a chat is new, require manual capture. Record submitted prompts and completed replies, not drafts. Pause/log out stops capture. Redact recognised secrets locally before upload or pending storage. Regex is not foolproof.
- AI is called only on a requested context transfer, not on each message. Save each successful summary, even if insertion fails. Review/edit the transfer draft; insert into destination composer and let the user send. Website-only summary library supports view, copy and TXT/Markdown download without another AI call. Staff dashboard shows users, real usage and system status, not private chats or secret values.

## Keep implementation simple
- Use standard Django Auth, ORM, migrations and DRF. Use straightforward functions, conventional app files and a few focused services; create files when needed. No React, TypeScript, Redis, Celery, Docker requirement, microservices, RAG, embeddings, vector DB, custom refresh tokens, elaborate security, or unnecessary frameworks.
- Keep basic login, owner-scoped data access, staff-only developer views, CSRF for session forms, server-only provider key, scoped extension permissions and explicit recording opt-in. Never put real keys, passwords, user chats or db.sqlite3 in Git. No hidden API scraping, cookies or automatic message submission.
- Use local-first development on Windows; provide PowerShell commands. Reuse existing working code and installed dependencies where reasonable; no destructive resets or unrelated changes. No fake production data or fake health checks. Use fixtures/mocks only in tests or explicitly labelled demos.

## Workflow for every phase
Read this file, the current phase, README and existing docs/code. Inspect repository status and tests. Implement only that phase, preserving earlier interfaces. Update docs/API.md, docs/DEVELOPMENT.md and docs/PROGRESS.md as applicable; explain key functions, request/data flow, dependencies and known limitations in plain language. Run focused and regression tests; separate verified results from manual/live tests not run. Report changed files, commands, actual test results, manual acceptance steps and blockers. Do not claim a phase complete if a required test fails. Stop after the phase; user reviews and commits before starting the next. No automatic commits/pushes without instruction.
