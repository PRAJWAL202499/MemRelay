# MemRelay progress

## P03 AI context and final transfer

Version **0.9.0** enables Detailed, Balanced and Minimal from the same on-demand extraction, with Balanced selected initially. Raw still builds a local transcript. The existing preview, editing, composer insertion, clipboard, history and retry controls accept every mode. Changing modes keeps previously prepared drafts and edits for the current extraction. New generation uses the authenticated Django route and the configured OpenAI-compatible provider. The current local settings leave the provider and model unset.

Confirming a copy or transfer saves the approved version and its outcome. AI generation stores usage metadata without storing the source transcript. Raw confirmation saves the original extracted messages. The normal dashboard offers viewing, copying and TXT or Markdown download. See the [generation limits and manual acceptance checklist](DEVELOPMENT.md#p03-production-extension).

### Extraction verification

P03 retains the existing production sweep. Its fixtures reproduced the original warning with missing overlap and a forced deadline, then verified the existing longer-window repair with a 156-message timeline, delayed prepends, native IDs, correct order and scroll restoration. The repaired fixture reports Best effort because it has no independent message count. The exact cause on the earlier signed-in site remains unverified. The standalone prototype and all three composer adapters match the recovery checkpoint.

### Automated verification

| Check | Result |
| --- | --- |
| Django tests and checks | 46 tests passed, system check clear, and no migration drift. |
| Existing SQLite data | Migration `summaries.0003` passed on an in-memory copy with existing accounts, conversations, messages, summaries and outcomes identical. |
| Raw, lifecycle, extraction and prototype tests | 30 tests passed. |
| AI limits | Mocked chunking and consolidation covered all 156 messages of a synthetic transcript above 51,934 estimated input tokens with a configured 16,384-token window. |
| P01/P02 packaged Chrome regression | All legacy scenarios passed, including auth, popup dimensions, all six Raw directions, composer verification, clipboard fallback and scoped recovery. Raw made zero provider calls. |
| P03 packaged Chrome rerun | 6 tests passed, including the suite wrapper and adapter parity. The AI scenario verified cancellation, rate-limit recovery, three mode outputs, editing, all six AI transfer directions, approved Markdown download and save retry without additional composer writes. Session expiry returned to onboarding. |

The browser checks ran in two passes. The full run passed the P01/P02 scenarios and exposed a P03 fixture assumption that multiline insertion emits exactly one input event. The focused P03 rerun verified exact composer text and unchanged event counts across save retry.

The real provider and signed-in AI websites remain pending manual verification. The fixture provider incurs zero external API usage.

### Screenshots

These captures show the packaged sidebar running in disposable Chrome with synthetic site transcripts and a local fixture provider. They use the existing Obsidian Silver components from the [P03 reference](../design-reference/p03-overview.png). The preview displays literal Markdown for inspection before transfer.

| Screen | Capture |
| --- | --- |
| Four modes | [Balanced selected](p03-screenshots/01-modes.png) |
| Generation | [Waiting for the provider](p03-screenshots/02-generation.png) · [Rate-limit error](p03-screenshots/03-generation-error.png) |
| Preview | [280 px](p03-screenshots/04-preview-280px.png) · [320 px](p03-screenshots/04-preview-320px.png) · [360 px](p03-screenshots/04-preview-360px.png) · [400 px](p03-screenshots/04-preview-400px.png) · [500 px](p03-screenshots/04-preview-500px.png) |
| Editing | [Long synthetic draft](p03-screenshots/05-editor.png) |
| Transfer | [Composer pending](p03-screenshots/06-transfer.png) · [Inserted, save needs retry](p03-screenshots/07-transfer-error.png) · [Saved and inserted](p03-screenshots/08-complete.png) |

### Recovery checkpoints

- `ac6c6a4` captured P02 before implementation.
- `357aa19` added bounded AI handovers and confirmed history metadata.
- `58bb5bd` verified the backend modes, failure responses, long input and history contract.
- `6dc1109` connected sidebar generation, per-mode drafts and existing transfer recovery.
- `f283f13` verified the exact AI draft and retry behavior in Chrome.

## P02 Raw context and cross-platform transfer

The production extension now loads as **0.8.0** from [extension-p01](../extension-p01/). Raw preparation uses the redacted P01 extraction already in Chrome. The preview shows estimated tokens and requires explicit acknowledgment of partial coverage. Edits keep the original source messages intact, and **Done** returns the redacted draft for confirmation.

Confirming transfer or copying saves the original messages and approved context separately. Earlier exports could omit the message array, creating a conversation with a title but leaving its message list empty. P02 always sends the ordered array to the existing history endpoint. Use **Conversations** to read those turns, **Summaries** to view, copy and download the approved handover, and **Transfer history** to see the outcome. Re-exporting a previously title-only conversation fills in its messages.

The destination adapters use each site's new-chat editor and Send control. The worker checks progress for saving, opening, locating and inserting separately. A retry verifies an existing draft before making any edit, and a failed save can retry without touching the destination. Chrome may retain draft text even when the extension cannot verify insertion. Clipboard fallback keeps the original context available.

Migration `transfers.0004` adds an awaiting-result state. Existing records remain available. Detailed, Balanced and Minimal remain disabled. Chrome’s session quota and site editor limits can affect very large handovers. Local redaction can miss secrets, and extraction coverage still depends on the history visible to the platform adapters.

### Recovery checkpoints

- `7e0f20b` captured the P01 working tree before P02 changes.
- `004127c` added local Raw preparation, preview and editing.
- `bccb6b2` added independent, idempotent Raw history persistence.
- `5010738` connected the destination adapters, clipboard and recovery screens.

### Automated verification

| Check | Result |
| --- | --- |
| Django suite | 44 passed |
| Django system check and migration drift | No issues or missing migrations. `transfers.0004` applied locally |
| P01 and P02 Chrome suite | 14 passed. All six directions, exact multiline text, delayed and remounted composers, large drafts, clipboard, interrupted transfers and independent retries |
| Raw preparation, content lifecycle, long extraction and prototype | 30 passed |
| Provider usage | Zero external LLM requests in Raw tests. The browser fixture recorded zero provider usage rows |

Chrome tests used synthetic site documents, a disposable Chrome profile and a separate Django SQLite database. They verified layout from 280 to 500 px. Signed-in AI-site acceptance remains a separate manual check.

### Screenshots

The screenshots show the packaged sidebar running in disposable Chrome with synthetic site fixtures. The available design reference is the [P02 overview](../design-reference/p02-overview.png). The working tree contained no interactive design preview or reference stylesheet.

| Sidebar screen | Fixture capture |
| --- | --- |
| Raw mode | [360 px](p02-screenshots/01-raw.png) · [280 px](p02-screenshots/01-raw-narrow.png) |
| Preview | [360 px](p02-screenshots/02-preview.png) · [500 px](p02-screenshots/02-preview-wide.png) |
| Editing | [Edit context](p02-screenshots/03-editor.png) |
| Progress | [Waiting for the destination composer](p02-screenshots/04-progress.png) |
| Completion | [Saved and inserted](p02-screenshots/05-complete.png) |
| Error | [Saved and insertion unverified](p02-screenshots/06-error.png) |

See the [PowerShell commands and manual checklist](DEVELOPMENT.md).

## P01 production extension replacement

MemRelay **0.7.0** loads from [extension-p01](../extension-p01/). It reuses the Django website and handoff, account preferences, and the standalone prototype extractor. The extension supports on-demand extraction for existing and newly created conversations once they have stable conversation URLs. Extracted text stays in temporary Chrome session storage. The context mode screen defaults to Balanced and the preparation action is disabled for this phase.

The design follows the supplied P01 overview, branding and floating shortcut PNGs. The brief also named an HTML preview, a CSS reference, separate screenshots and packaged branding icons. Those files were missing from the workspace. The implementation uses the supplied platform SVGs from [icons](../icons/) and Chrome-sized PNGs derived from the approved branding image.

### Automated verification

| Check | Result |
| --- | --- |
| Django system check and migration drift | No issues and no new migrations |
| Django regression suite | 43 passed |
| Standalone extractor and coverage suite | 21 passed, including the 156-message synthetic ChatGPT fixture |
| P01 Chrome suite | 11 passed, including the byte-for-byte extractor check and nine browser scenarios with disposable Django |
| Content lifecycle | 2 passed, covering synchronous and rejected-promise invalidation |
| Browser layout | 280, 320, 360, 400 and 500 px, plus keyboard and reduced-motion checks |

The browser suite used a fresh Chrome profile, a temporary SQLite database and synthetic ChatGPT, Claude and Gemini pages. It verified website signup and approval, toolbar configuration, a trusted shortcut click opening Chrome’s side panel, extraction counts and ordering, local redaction, cancellation and scroll restoration, stale SPA state, preference changes, result recovery and session expiry. See [test commands and manual acceptance](DEVELOPMENT.md#automated-verification).

### Rendered interface

The [18 fixture screenshots](p01-screenshots/) show the shipped Chrome extension pages.

- [Onboarding](p01-screenshots/01-onboarding.png) and [authentication pending](p01-screenshots/02-authentication-pending.png)
- [Sidebar](p01-screenshots/03-main-sidebar.png), [detection](p01-screenshots/11-conversation-detection.png) and [unsupported site](p01-screenshots/10-unsupported-site.png)
- [Progress](p01-screenshots/07-extraction-progress.png), [results](p01-screenshots/08-extraction-results.png), [partial coverage](p01-screenshots/12-partial-coverage.png) and [error](p01-screenshots/13-extraction-error.png)
- [Shortcut](p01-screenshots/05-shortcut.png), [hover state](p01-screenshots/06-shortcut-hover.png) and [280 px sidebar](p01-screenshots/17-sidebar-280px.png)

### Recovery and manual acceptance

- Baseline `3e533266bf0c7537929a696d3bdd3a7b53a00cee` in `.checkpoints/p01-baseline.bundle` captures the existing workspace before P01.
- Implementation `413a5c9e0fb37bd04de40914e0e28c0f37b918db` in `.checkpoints/p01-implementation.bundle` captures the fixture-verified extension. Both bundles passed `git bundle verify`.
- The prior production implementation remains available in `.checkpoints/before-exact-recovery.bundle`. The standalone prototype is unchanged.

Manual testing on authenticated ChatGPT, Claude and Gemini remains pending. Follow the [manual checklist](DEVELOPMENT.md#manual-acceptance-on-signed-in-ai-sites) and the documented [long conversation and rich-content limits](DEVELOPMENT.md#standalone-extraction-prototype).

## P01 backend foundation

Implemented the Django/DRF project, central SQLite schema, built-in user and token endpoints, and owner-scoped conversation and message API. The four model apps have initial migrations. The API implements read-only lookup, capture-gated creation, batch upsert, and deletion. Summary, transfer and AI usage models are available for later phases.

### Automated verification

Run from the project root in PowerShell:

```powershell
.\.venv\Scripts\python.exe backend/manage.py migrate
.\.venv\Scripts\python.exe backend/manage.py check
.\.venv\Scripts\python.exe backend/manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe backend/manage.py test accounts conversations
Push-Location backend
..\.venv\Scripts\python.exe manage.py test
Pop-Location
```

Migrations applied successfully. The system check found zero issues and the migration check found no model changes. All nine tests passed both as a focused run and under full backend discovery. The acceptance suite covers registration and password hashing, login and token revocation, inactive users, unauthenticated denial, two-account isolation, read-only lookup, capture signals, idempotent row creation, message updates, validation without partial writes and cascading deletion.

### Local HTTP verification

The PowerShell smoke test passed against Django's development server. The detail response showed one stored message after sending the same batch twice. The chat was deleted, logout revoked the token, and a later request with that token returned 401. The synthetic smoke-test account was removed afterward.

### Handoff

The [API contract](API.md) includes a PowerShell smoke test. The [development notes](DEVELOPMENT.md) cover routing, serializers, model relationships and transaction behavior. The [README](../README.md) has the Windows setup commands.

P01 used the phase prompt supplied in chat because the separate phase-prompt file was absent. The migrations are included with the backend source. Work stopped at P01.

## P02 website and dashboards

Added session registration, sign-in and sign-out, a shared responsive layout, and an owner-scoped workspace with overview counts, conversation search and deletion, saved summary copy and downloads, transfer history and account guidance. The developer dashboard reads aggregate usage and status from the database, and Django Admin handles user activation. The existing JSON API continues to accept DRF tokens.

### Automated verification

```powershell
.\.venv\Scripts\python.exe backend/manage.py migrate
.\.venv\Scripts\python.exe backend/manage.py check
.\.venv\Scripts\python.exe backend/manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe backend/manage.py test website dev_dashboard accounts conversations
Push-Location backend
..\.venv\Scripts\python.exe manage.py test
Pop-Location
```

Django Admin's built-in migrations applied, the system check found zero issues, and the schema check found no changes to generate. All 21 tests passed under both targeted labels and full discovery. The 12 website and staff tests cover the session flow and CSRF, protected routes, two-account counts, search and filtering, ordered and escaped transcripts, delete confirmation and cascade, saved-summary access and downloads, cross-user denial, staff gating, aggregate data, and unknown and failed status handling. The nine token API tests passed as regression coverage.

### Browser verification

Chrome ran against localhost using an isolated synthetic SQLite fixture. The landing page and both dashboards were checked at 1440 px and 390 px. The landing page also fit at 320 px, and the staff table scrolled horizontally on the mobile layout. The browser exercised sign-in and sign-out, combined chat filtering, staff and cross-user denial, real clipboard copy, and both attachment downloads. The screenshots were visually reviewed. A physical mobile device was outside this browser check.

To review locally, start Django from the [README](../README.md), visit `/`, and register or sign in. Check the workspace at desktop and mobile widths. A fresh account shows empty lists. For the developer check, sign in as a staff user and open `/developer/`. With no AI logs, expect **Unknown** and **No requests logged**. With a stored summary, verify that copying and both downloads return its saved text.

Browser adapters, capture and redaction, AI generation, composer insertion and sync telemetry remain pending.

## P03 Chrome extension and hybrid capture

Added an unpacked Manifest V3 extension with a side panel, rendered-DOM adapters for ChatGPT, Claude and Gemini, hybrid new-chat and manual capture, local credential redaction and a bounded account-scoped retry queue. The worker uses the existing DRF contract and SQLite. The staff dashboard uses existing conversation timestamps for **Last recorded sync** and shows **Not measured** for recent sync errors.

### Automated verification

```powershell
node --test extension/tests/redaction.test.cjs extension/tests/sync.test.cjs
node --test extension/tests/browser.test.cjs
.\.venv\Scripts\python.exe backend/manage.py check
.\.venv\Scripts\python.exe backend/manage.py makemigrations --check --dry-run
Push-Location backend
..\.venv\Scripts\python.exe manage.py test
Pop-Location
git diff --check
```

The Django suite passed 22 tests, including the staff sync timestamp case. The Django system check reported no issues, and the migration check found no model changes. Seven JavaScript unit tests passed for normalisation, redaction, acknowledgement, queue bounds and deletion safety. All five Chrome scenarios passed against synthetic site HTML and a disposable migrated SQLite database behind real Django HTTP routes. They cover manual import and automatic capture on all three adapters, SPA navigation with delayed transcript replacement, drafts, optimistic first turns, incomplete replies, stable-ID edits and reloads, identical prompts, deletion, redaction before storage and upload, offline retry, pause and account switching. See the [development notes](DEVELOPMENT.md#extension-verification) for the Playwright test dependency and manual checklist.

### Live sites

An isolated signed-out Chrome visit returned HTTP 403 for ChatGPT and Claude. Gemini returned HTTP 200 and showed a sign-in prompt without the supported composer. Signed-in live capture, scrolling and platform completion markers are unverified on all three sites. Browser fixtures exercise the side panel page and its toolbar configuration. Manually verify opening the docked panel from the Chrome toolbar as part of the load-unpacked check.

### Handoff

The [README](../README.md#using-the-chrome-extension) covers installation. The [API contract](API.md#extension-sync-flow) documents requests and acknowledgements. The [selector and capture notes](DEVELOPMENT.md#selector-and-capture-coverage) list known gaps. AI generation and destination transfer remain pending.

## P04 AI summarisation and compression

Added token-authenticated `POST /api/compress/` for owned conversations. It uses saved completed messages, estimates size, extracts and merges source-cited facts through one configurable provider, and saves each successful Markdown handover. Raw mode saves the full bounded transcript without provider calls. Existing developer metrics now consume real per-call records. The website displays the cited message numbers in saved transcripts. P04 uses the existing models and migrations.

### Automated verification

```powershell
.\.venv\Scripts\python.exe backend/manage.py test summaries
Push-Location backend
..\.venv\Scripts\python.exe manage.py test
Pop-Location
.\.venv\Scripts\python.exe backend/manage.py check
.\.venv\Scripts\python.exe backend/manage.py makemigrations --check --dry-run
node --test extension/tests/redaction.test.cjs extension/tests/sync.test.cjs
node --test extension/tests/browser.test.cjs
git diff --check
```

The 12 P04 tests passed with a mocked provider, and the full Django suite passed all 34 tests. System and migration checks passed. The P04 tests cover short and overlapping multi-chunk chats, changed and differently scoped decisions, conflicts, deduplication, exact source excerpts, validation, timeout and retry, size caps, raw mode, ownership, deletion during a call, separate persisted summaries and real dashboard aggregates. Sync, website history and both downloads were exercised with zero provider calls. All seven JavaScript unit tests and all five synthetic Chrome scenarios passed. The first Chrome run hit the sandbox's loopback restriction and passed after rerunning with loopback access and bundled Playwright. The diff check found no whitespace errors.

### Handoff

See the [API payloads and errors](API.md#compress-a-saved-conversation) and [provider setup and acceptance checks](DEVELOPMENT.md#ai-summarisation-and-compression). Live provider requests and manual P04 acceptance were unrun. Token counts in handovers are estimates. No retention benchmark was run. Draft review, composer insertion and transfer outcome recording remain future work.

## P05 context transfer and summary history

The side panel now checks the current recording and its successful sync acknowledgement before requesting a saved handover. It asks before using a partial transcript, defaults to Balanced mode, and displays warnings, estimated tokens and an editable preview. Approving the draft saves the text and recomputes the output estimate. The destination adapter reuses or opens a new-chat tab, asks about existing drafts, and verifies native editor insertion. The user sends the draft. Clipboard success, failed verification or a successful insertion are recorded through the owner-scoped transfer API. A cancelled preview or failed attempt leaves its summary in the website library.

`backend/config/urls.py`, `summaries/views.py`, `transfers/views.py` and `ai_engine/pipeline.py` wire the API and historical handover text. The existing Django models and SQLite schema serve the website views, templates, clipboard/download script and dashboard counts. In the extension, `background.js`, `core/api.js`, `core/sync.js` and `content/capture.js` coordinate transfer requests. `content/destination.js`, the shared/site adapters, navigation, manifest and side panel handle review and insertion. Targeted coverage lives in `backend/transfers/tests.py`, `backend/website/tests.py` and `extension/tests/browser.test.cjs`.

### Automated verification

```powershell
.\.venv\Scripts\python.exe backend/manage.py check
.\.venv\Scripts\python.exe backend/manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe backend/manage.py test summaries transfers website
Push-Location backend
..\.venv\Scripts\python.exe manage.py test
Pop-Location
node --test extension/tests/redaction.test.cjs extension/tests/sync.test.cjs
# Set NODE_PATH to the directory containing Playwright if needed.
node --test extension/tests/browser.test.cjs
git diff --check
```

The focused Django suite passed 23 tests. The full suite passed 37. The Django system and migration checks, seven JavaScript unit tests, JavaScript syntax checks and diff whitespace check passed.

All 11 Chrome fixture scenarios passed, including the five capture regressions. With real Django HTTP endpoints and disposable SQLite, the Raw mode matrix covered all six cross-platform directions and all three same-platform combinations. It verified source acknowledgement, partial confirmation, separate generations, cancel, approved edits, existing-draft rechecks, append/replace, copy fallback, a failed editor verification, sign-in and composer errors, input size limits, cross-user denial, exact TXT and Markdown bytes, and one normal capture after manual submission. The destination checks verified that unsent inserted drafts caused no chat recording. The insertion matrix used preloaded new-chat fixtures. Separate Chrome probes with external DNS blocked verified that each blank destination opens when none is available and that the textarea fallback respects its native input event and length limit. Initial fixture runs exposed loopback restrictions, Chrome's multiline editor representation and a revoked test token. The final run used loopback access and the corrected checks.

### Signed-out live checks

In disposable Chrome 158, the public ChatGPT and Claude destination pages returned HTTP 403. Gemini returned HTTP 200 and showed a composer and a signed-out control. This verified the Gemini sign-in marker used for fallback. Signed-in source capture and destination insertion remain unverified for every live pair. The local server had no external LLM configuration, so no live provider request was made. The [demo checklist](DEVELOPMENT.md#demo-and-manual-acceptance) covers the signed-in and provider steps.

## P06 integration, testing and delivery

Reviewed `AGENTS.md`, the 10-page revised specification and the existing application. The PDF was readable with bundled `pypdf` after the system `pdftotext` failed to load. The pre-existing worktree changes on `main` were kept. P06 fixed the summary download handler, which previously registered only after a copy click, and the dashboard sync timestamp, which previously could advance on a title edit. Regression coverage checks that a download works with feedback before any copy click and that renaming a chat leaves the last message sync time unchanged.

### Pass, fail and not-run matrix

| Check | P06 result | Evidence |
| --- | --- | --- |
| Django system check and migration drift | PASS | No issues or model changes. |
| Fresh SQLite migration | PASS | All 26 migrations applied in the backend test database. The Chrome fixture harness also migrated disposable on-disk SQLite. |
| Backend unit and integration regression | PASS | 37 of 37. Token and session auth, CSRF, owner isolation, staff-only access, sync validation and deduplication, AI persistence and failures, export bytes, and dashboard status. |
| Focused website and dashboard regression | PASS | 14 of 14. |
| Extension sync and redaction unit tests | PASS | 7 of 7. |
| Unpacked extension in Chrome with fixture pages | PASS | 11 of 11 scenarios (12 TAP passes including the enclosing test). New chat and old-chat import across all three adapters, reopening, streaming, repeated prompts, pause, logout, deletion, navigation, sanitised offline retry, transfer and export. Raw mode exercised all six cross-platform directions and three same-platform combinations. Verified approved draft insertion before manual submit, failed insertion persistence, copy fallback and download feedback. |
| Annotated Balanced handovers and measured dashboard values | PASS | Two scripted extraction responses passed through the real Django validation, merge, persistence and dashboard. See the observations below. |
| Signed-in ChatGPT, Claude and Gemini acceptance | NOT RUN | Signed-in site sessions were unavailable. Follow the [per-platform manual matrix](DEVELOPMENT.md#signed-in-chrome-acceptance-checklist). |
| Real-provider quality, token usage and live demo | NOT RUN | No provider credentials or model configured. The synthetic Chrome and Django runs verify the local paths. |
| Deployment | NOT RUN | No hosting choice supplied. Local SQLite remains the delivery target. |

The initial root-level unlabelled Django invocation discovered zero tests. The explicit app labels below selected all 37. The first browser attempts lacked Playwright on the Node module path and then hit a sandbox loopback `EACCES`. The final run used bundled Playwright 1.62.1, installed Chrome 158.0.8127.108, Node 22.19.0 and loopback access. Final required automated failures were zero.

```powershell
.\.venv\Scripts\python.exe backend/manage.py check
.\.venv\Scripts\python.exe backend/manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe backend/manage.py test dev_dashboard website --verbosity 1
.\.venv\Scripts\python.exe backend/manage.py test accounts conversations website dev_dashboard summaries transfers --verbosity 2
node --test extension/tests/redaction.test.cjs extension/tests/sync.test.cjs
# For the browser command, set NODE_PATH to the installed Playwright module directory.
node --test extension/tests/browser.test.cjs
Get-ChildItem extension,backend/static -Recurse -File -Include *.js,*.cjs | ForEach-Object { node --check $_.FullName }
git -c core.safecrlf=false diff --check
```

### Annotated handover check

An in-memory Django run applied migrations, synced two synthetic chats, posted to `/api/compress/` in Balanced mode, and read the staff dashboard. The provider function was patched with reference-bearing extractions built from the annotations below. The saved inputs included redacted credential placeholders to mirror extension output. Chrome fixtures separately verified that fake credentials are masked before pending storage and upload.

| Sample | Source estimate | Markdown estimate | Reduction | Checked in saved output |
| --- | ---: | ---: | ---: | --- |
| Database, 3 turns | 66 | 329 | −398.5% | MongoDB superseded by SQLite, login complete, registration pending, HTTP 400 and the exact two-line view. |
| Export, 12 turns including 9 repeated notes | 447 | 326 | 27.1% | CSV superseded by Markdown, export page complete, Unicode download check pending and the exact two-line export function. |

- Database turns use “Use MongoDB for the demo. API_KEY=[REDACTED]”, “Login is complete.” followed by the view below, and “Switch to SQLite for the demo. Registration returns 400. Fix registration.”
- Export turns use “Use CSV for the export. DB_PASSWORD=[REDACTED]”, “The export page is complete.” followed by the export function below, and “Switch to Markdown for the export. Verify Unicode downloads.” Nine copies of the note “The demo should be easy to reproduce in PowerShell. Please keep the setup and the walkthrough focused on a single local process.” follow.

```python
def home(request):
    return render(request, "home.html")

def export_name():
    return "report.md"
```

The scripted extraction omitted the credential assignments and the repeated PowerShell note, which was treated as background for this sample. Comparison against the annotated facts found no unsupported claims or missing annotated code in these outputs. Generated headings, citations and capture warnings account for template overhead on short input. The figures use `ceil(UTF-8 bytes / 3)` for saved input message bodies joined with newlines and the full output Markdown. Reduction is `100 × (1 − output / input)`. Live retention, omission and hallucination rates remain unmeasured.

### Dashboard observation

The dashboard read 1 user, 2 ChatGPT conversations, 15 messages, 2 summaries, 1 reported failed insertion and 2 successful mocked extraction logs from the disposable database. Backend responded and the aggregate queries passed. The latest saved message and extraction result were both recorded at 20:24:29 IST on 4 December 2026. Provider-reported input and output token totals and recent sync errors were unmeasured. These are actual database counts for the synthetic run.

### Handoff

Use the [Windows setup and walkthrough](../README.md) and [baseline and hosting notes](DEVELOPMENT.md#local-baseline-and-hosting). The signed-in site selectors and real-provider acceptance remain open. Regex redaction and capture of partially loaded transcripts have the limitations documented in the [extension notes](DEVELOPMENT.md#chrome-extension). No commit, tag, branch or push was made during P06.

## Capture repair for 0.5.1

The shared adapter scanned only the first matching transcript area. When the visible turns mounted elsewhere, platform and title detection still worked and Django lookup still ran. The extraction stage returned zero rows, so the capture action stayed hidden and no message batch reached the queue. Chrome fixtures reproduce this condition for ChatGPT, Claude and Gemini. The exact DOM layouts in the reported live sessions remain unconfirmed.

The extension scans site-specific containers across the document and watches text and stream-marker mutations. Automatic capture carries the first-submit proof through supported same-document route changes. Manual capture remains actionable when detection returns zero and reports the outcome from the same worker queue and Django acknowledgement path as automatic capture. The existing transfer flow becomes available after at least one saved message. Unpacked installs expose sanitized diagnostics. The database schema and existing accounts were preserved.

The repair adds browser regressions for detached transcript areas, formatted replies, empty manual capture, and new chats with the panel closed on all three sites. The new-chat check reads the disposable Django database through the API and verifies the user dashboard links and transcript text.

Final verification passed Django's system check, migration check and all 37 backend tests. All seven JavaScript unit tests and 13 Chrome fixture scenarios passed. The browser run used loopback access for the disposable Django database and isolated the dashboard login from the existing export scenario. The transfer matrix verified Raw summary history and destination composer insertion across all nine source and destination combinations.

Authenticated Chrome Person 1 validation and a live external provider request remain unverified. Chrome automation could not verify the active URL in the native window, and the in-app browser had no existing AI session available in its open tabs. Follow the [live new-chat, existing-chat and transfer checks](DEVELOPMENT.md#extension-verification) after reloading the unpacked extension.

## Architecture rebuild research and standalone prototype

Cloned the five requested exporters into a temporary directory, read their implementation files and licenses, and recorded the pinned findings in [extraction research](EXTRACTION_RESEARCH.md). Added a separate unpacked extension under `prototype/`. It extracts the open conversation into a local JSON download using matching loaded state where available and overlapping rendered transcript windows otherwise. The export reports whether the complete text branch could be established and distinguishes stable, positional and capture-local message IDs.

In the authenticated in-app Gemini session, the read-only extraction path returned an ordered user and assistant pair for a new disposable chat and for a separate existing test chat. The new exchange had two distinct site IDs and preserved the fenced Python code. The live check uncovered the nested Gemini query container and the visible prompt lines marked `aria-hidden` for assistive technology. Added a fixture that represents this layout. ChatGPT and Claude displayed sign-in screens. Live verification of the packaged popup, long scrolling and streaming remains open.

Six synthetic Chrome scenarios passed, including the unpacked popup and JSON download in a disposable profile. Each platform’s virtualized fixture captures 48 messages and restores the scroll position. The fixtures also cover selected ChatGPT branches, stale state after editing, repeated prompts, partial streams and navigation cancellation. The seven existing extension unit tests and 37 Django tests passed. Django’s system and migration checks passed.

The remaining phases are gated on authenticated prototype acceptance on all three platforms. The production extension, Django code and database, accounts and history were kept in place. [Prototype setup and live acceptance](DEVELOPMENT.md#standalone-extraction-prototype)

### ChatGPT prototype 0.1.1

The user reported successful extraction on Claude and Gemini and an empty-transcript error on ChatGPT. A disposable signed-out ChatGPT exchange used a transcript list with `data-message-role` entries and rendered the user’s text inside a button. The previous adapter only looked for `data-message-author-role`, and the Markdown reader skipped button content. Version 0.1.1 handles both layouts, reads the prompt bubble and assistant Markdown body, and accepts the observed `/uc/<id>` route. The live read-only extraction returned the prompt and completed response in order with distinct site IDs and a fenced Python block. The authenticated Chrome popup flow remains to be checked on the reported chat.

Seven Chrome fixture scenarios passed, including newer ChatGPT markup on saved and unsaved routes and the existing Claude and Gemini checks. All seven production extension unit tests passed.

### Standalone extraction prototype 0.1.2

Reviewed the pinned exporter clones and found that ChatGPT turn wrappers, nested role markers and alternative message bodies can escape the previous selectors. The exact cause on the user's authenticated tab remains open. The prototype now collects visible rows before scrolling, merges overlapping windows during the sweep, waits for delayed history at the boundaries, preserves visible Markdown, code and TeX, and restores the viewport after an older page is prepended. The popup reports extraction stages and unique counts, with a best-effort result for a stable sweep that lacks independent coverage evidence. Copyable diagnostics contain selectors, counts, boundary and loading observations, and safe failures.

Four coverage unit tests and ten standalone Chrome scenarios passed, including delayed ChatGPT pagination, remounting with repeated prompts, viewport restoration, a timed-out loader, progress, diagnostics and the packaged popup's JSON download. The regression suites passed seven production extension unit tests, thirteen production Chrome scenarios in a disposable profile with a temporary SQLite database, and 37 Django tests. Authenticated Chrome acceptance remains pending on the user's profile. [Reload and acceptance steps](DEVELOPMENT.md#standalone-extraction-prototype)

## Production extension integration and redesign (0.6.0)

The production side panel runs the 0.1.3 prototype extraction engine on demand. The manifest and worker no longer load the continuous recording, queue or synchronization workflow. The standalone prototype remains usable, and the pre-integration sources are recoverable from .checkpoints/prototype-0.1.3.zip. The packaged extractor matches the independent prototype, including the new identify-only and cancellation hooks.

The extension uses website sign-in and explicit approval. It prepares Raw locally or requests an AI handover, retains the temporary transcript for switching modes, and saves the approved result and outcome after confirmation. The user dashboard supports the floating button preference and owned context deletion. Developer metrics require the configured existing account ID.

| Verification | Result |
| --- | --- |
| Django system check and migration drift | Passed. No system issues or missing migrations. |
| Django regression | 42 tests passed. Includes handoff proof, CSRF, expiry, revocation, owner-only history and developer access. |
| Node compatibility and coverage | 13 tests passed for redaction, legacy sync helpers, production/prototype extractor parity and coverage classification. |
| Standalone Chrome extraction | 20 reported tests passed including coverage checks, all three adapters, legacy/new ChatGPT layouts, scrolling, virtualized rows, deduplication, streaming, restoration and the JSON popup. |
| Isolated production Chrome workflow | Passed. Covers registration and sign-in, logout, all six composer transfers, copy and save retry, edited history, AI modes against a fixture provider, partial acknowledgement, cancellation, source changes, preview recovery, dev dashboard denial and native opening from the overlay. |
| Existing database preservation | Applied all three migrations to an in-memory backup. Existing account, conversation, message, summary and transfer rows matched before and after. The on-disk database hash was unchanged. |
| Visual inspection | Reviewed 12 panel screenshots made with synthetic data. Main view checked at 320 and 520 pixels, with most screenshots taken at 376 pixels. |
| Signed-in live AI websites and configured external provider | Pending user acceptance. No authenticated Chrome profile was used. |

The prototype regression fixture was adjusted so the streaming marker survives virtual DOM remounts. No platform selectors changed. The authenticated product workflow remains subject to live site layouts and provider behavior. Follow the [manual acceptance checklist](DEVELOPMENT.md#manual-acceptance-on-signed-in-ai-sites) and see the [side panel gallery](extension-screenshots/gallery.png).

## Bug fixes and native popup redesign (0.6.1)

The 400 px toolbar popup uses Chrome's action popup API from the floating button and highlights the destination selector. Extraction stays in the source tab. AI requests run in an offscreen worker and report back by job ID. The popup can close without restarting either operation.

Raw confirmation now saves ordered source messages and approved context in the same history transaction. Conversation detail shows the original extracted messages, and Summaries shows the edited approval. ChatGPT draft verification accounts for native editor input, DOM remounts and whitespace normalization. The unverified outcome is separate from failure, and retry checks the original destination tab for the expected draft before any write.

The shared extractor retries disjoint ChatGPT windows with smaller scroll steps, advances sooner through settled interior windows and budgets loader stalls from the most recent progress. The extraction hard cap remains 60 seconds. Native IDs and partial-coverage warnings are retained.

| Verification | Result |
| --- | --- |
| Django checks and regression | System and migration checks passed. 43 tests passed. |
| JavaScript and standalone extraction | 29 tests passed. Includes an ordered 156-message ChatGPT fixture with narrow virtualized windows and scroll restoration. |
| Native popup and production workflow | Passed in an isolated Chrome profile. Covered all six transfers, delayed ChatGPT verification with a single insertion, Raw history, closing and reopening the popup, forced service-worker suspension during generation, and overlay focus. |
| Existing database | Migration passed on an in-memory copy with unchanged historical rows. The original SQLite file stayed unchanged. |
| Visual inspection | Reviewed 12 screenshots captured from Chrome's native popup at 400–415 px wide. |
| Signed-in live sites and real provider | Awaiting user acceptance. |

See the [native popup gallery](popup-screenshots/gallery.png) and [manual acceptance checklist](DEVELOPMENT.md#manual-acceptance-on-signed-in-ai-sites).

## Sidebar restoration and hybrid onboarding (0.6.2)

The project history records a working on-demand side panel in 0.6.0. The recoverable older Git sidebar tree used continuous recording, so this phase restores the side panel entry point around the current on-demand workflow. Sign-in and registration use the compact popup and the existing website approval flow. The service worker can complete that flow with the popup closed. The toolbar opens the side panel after authentication and returns to the onboarding popup after revocation or expiry. The floating button uses the same routing and highlights **Continue with** in the side panel.

The popup-only migration moved the active-tab workflow into a short-lived interface. Detection also had failure paths that never answered identify, and the UI rendered an unavailable source like a blank conversation with an untitled heading. The service worker now checks the active route against the content script's response. The side panel discards a response if the active tab or URL changed while it was waiting. The prototype and production extractor already agreed on Gemini's pathname parsing, so conversation detection keeps the existing selectors and accepts query parameters and account-prefixed routes. A live Gemini title still depends on the browser page providing it.

The content script now catches invalidated runtime calls that throw synchronously or reject. It cancels the active run and removes the overlay, the 15-second preference timer and listeners. Missing helpers and empty results return consistent errors, and the run lock releases after failure. Scroll restoration still uses the extractor's existing cleanup.

| Verification | Result |
| --- | --- |
| Django system and migration checks | Passed. No system issues or migration drift. |
| Django regression | 43 tests passed. |
| Node extension and coverage tests | 17 tests passed. |
| Standalone Chromium extraction | 16 tests passed, including the unpacked prototype and all three platform fixtures. |
| Packaged Chrome workflow | Passed with a disposable profile, a temporary database and a fixture provider. |
| Existing data and scope | The development SQLite file checksum matched the pre-task value. The backend, platform adapters, extraction engine and standalone prototype match the pre-task checkpoint. |
| Signed-in live AI sites | Pending user verification. ChatGPT destination insertion, Raw history persistence and long-thread extraction repairs are deferred until that verification. |

See the [manual acceptance checklist](DEVELOPMENT.md#manual-acceptance-on-signed-in-ai-sites).
