# MemRelay development notes

## P01 production extension

Run Django at `http://127.0.0.1:8000` and load `D:\MemRelay\extension-p01` using the [README](../README.md). After reloading the unpacked extension, refresh open source tabs so Chrome can replace their old content scripts. The previous 0.6.2 production code is recoverable from `.checkpoints/before-exact-recovery.bundle`, branch `before-exact-recovery`. The standalone [prototype](../prototype/README.md) remains independently loadable.

- [popup.js](../extension-p01/popup.js), [auth.js](../extension-p01/auth.js) and [api.js](../extension-p01/api.js) start and redeem the existing Django website handoff. The toolbar popup measures 360 × 560 CSS pixels with 20 px of internal padding in all states. The worker keeps checking approval after the popup closes. Once Django validates the credential, the Chrome toolbar opens the native side panel. If the popup is still visible, **Open MemRelay** uses that click to open it. [Chrome sidePanel API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)
- [worker.js](../extension-p01/worker.js) checks message senders and routes requests. [source.js](../extension-p01/source.js) checks the active tab before and after identification. It can inject the packaged scripts if Chrome reports a missing receiver. [content.js](../extension-p01/content.js) calls the prototype's `identify()` with the current URL pathname and looks for visible message containers. It distinguishes loading, empty, unsupported, stale and failed detection. Gemini account prefixes and query strings are supported.
- [sidebar.js](../extension-p01/sidebar.js) shows the source and destination. [runs.js](../extension-p01/runs.js) matches the selected tab, document and chat before sending the explicit start request. The [production extractor](../extension-p01/extractor.js) uses the prototype's platform adapters and DOM readers with a separate scroll sweep. The content script reports stages and unique counts and redacts recognized secrets before returning text to the worker. The worker sends counts and coverage to the sidebar.
- [shortcut.js](../extension-p01/shortcut.js) mounts the floating button in Shadow DOM. The worker invokes Chrome's side panel API directly in the click handler to retain Chrome's user gesture, then signals a 1.5-second outline on **Continue with** when a source is ready. Signed-out clicks start website sign-in. Preference changes apply on the next site check, focus or refresh. Old content scripts remove their overlay and listeners when a replacement mounts or when Chrome invalidates the context.

Chrome's extension-only session storage holds one active extraction or recent redacted result. It survives panel close and worker suspension. Switching tabs hides the result until the original source is active again. Changing the source route, closing its tab, starting another extraction, session expiry, extension reload or browser exit clears it. Finished results expire after roughly 30 minutes. Chrome caps session storage at 10 MB, so very large transcripts may fail to retain. [Chrome storage API](https://developer.chrome.com/docs/extensions/reference/api/storage#property-session)

P01 shows four context modes and disables context preparation, generation and transfer. It makes no calls to the generation, history or legacy capture endpoints. Estimated tokens use approximately four characters per token.

## Backend and data flow

[accounts/extension.py](../backend/accounts/extension.py) binds a five-minute approval request to a browser-generated verifier. Django's registration and sign-in forms lead to a CSRF-protected approval page. Redeeming a request requires the verifier and consumes the approval once. The extension stores the resulting opaque credential in extension-only Chrome storage. Sign-out from the related website session, account deactivation or expiration invalidates it.

[summaries/on_demand.py](../backend/summaries/on_demand.py) validates AI input and calls the existing chunking, provider and handover rendering. AI credentials stay on the server. Raw formatting runs locally and makes no provider request. On confirmation, Raw history saves the approved text and upserts the ordered, redacted source messages separately, using native IDs where available. **Conversations** displays the extracted messages and **Summaries** displays approved text. Existing Raw records created before 0.6.1 can still be downloaded from **Summaries**. Re-export the source in Raw mode to populate its **Conversations** detail. AI-mode generation does not create source message rows.

Django's website views are session- and owner-scoped. The **Summaries** page offers filter, copy, TXT/Markdown download and confirmation-based deletion. The **Account** page sets overlay visibility using a CSRF-protected form. Signed-in preference changes apply to open AI pages on refresh, focus or their next preference check.

### Migrations

| App | Change |
| --- | --- |
| accounts 0001 | Extension approval, extension session and overlay preference tables |
| summaries 0002 | Optional operation ID, source title snapshot, message count and coverage fields, plus Copy destination |
| transfers 0002 | Copy destination |
| transfers 0003 | Distinguish unverified insertion from failure |

Existing users, conversations, messages, summaries and transfer rows are retained. The former DRF token login and saved-conversation compression remain available for legacy API clients.

### Developer access

Access is denied until MEMRELAY_DEVELOPER_USER_ID is set. Find the existing account ID in Django Admin or run this after substituting its exact username.

```powershell
.\.venv\Scripts\python.exe backend/manage.py shell -c "from django.contrib.auth import get_user_model; print(get_user_model().objects.get(username='REPLACE_WITH_EXISTING_USERNAME').pk)"
```

Put the returned numeric ID in the root .env and restart Django. The designated active account can open /developer/. Django Admin's existing permissions still govern the user management link. Extraction coverage counts are measured from saved records. Discarded and failed extractions are unavailable, as are legacy sync error counts. Private chats and provider secrets are absent from the metrics.

## Standalone extraction prototype

Chrome can also load D:\MemRelay\prototype separately. Open its toolbar popup, select **Extract conversation** and then **Download JSON**. No MemRelay account or backend is required. The download contains private transcript text. Use **Copy Diagnostics** when reporting a layout issue instead of sharing the transcript.

Both extractors first check for matching, already-loaded ChatGPT state. Otherwise they read the active DOM and collect overlapping windows during an upward and downward sweep, including reversed layouts. They preserve native IDs, fall back to indexed or capture-local IDs, and restore scroll using an anchor when older history shifts the page. **Complete** requires verified branch data or an independently reported count with contiguous row positions. **Best effort** reached the edges with no verified count. **Partial** indicates missing or unstable coverage and requires confirmation. **Failed** means there is no usable transcript.

### Production long conversations

- Production previously inherited the prototype's 60-second hard deadline, 4.5-second history stall threshold, and 240 or 600 scroll-iteration limit. The worker expired the run after 75 seconds. Production now allows 180 seconds for capture plus a 15-second worker cleanup margin. Initial DOM discovery allows up to five seconds, and a visible history loader allows up to 12 seconds without a changed message window or scroll extent. The hard deadline and stall checks bound the sweep.
- Each scroll move starts at 65% of the viewport and shrinks when the next window has no shared native or position ID. The sweep can re-read the same offset while a virtual window renders. It monitors relevant DOM mutations, visible loading indicators, scroll extent and message changes. A boundary must hold a stable window with no loading signal. Production requires a one-second quiet period at ordinary boundaries and keeps the 7.5-second oldest-edge wait for the signed-in ChatGPT timeline.
- Production deduplicates by native message ID when available. It resolves chronological order from the order observed within each window and allows later overlaps to connect earlier windows. Identical text under different native IDs counts as distinct messages. A deadline, persistent loader or ambiguous order still produces Partial coverage when there is readable text.
- A local 156-message fixture waits five seconds before prepending older history. The standalone build stopped at its history stall threshold and the production build captured all 156 messages in order and restored the same visible row. Production reported Best effort because the fixture supplied no independent count. A separate short fixture exercised extraction with all rows mounted.

The standalone extractor keeps its original limits. A site can delay history beyond the boundary wait without exposing a loading signal, and some views render windows without shared IDs or stable positions. Those constraints limit coverage verification. Cancellation restores the scroll position while the source conversation is open, but navigating away can remove the original viewport. Live authenticated acceptance on long conversations remains a manual check.

ChatGPT Writing Blocks may export as the word Writing. Interactive widgets, attachments, alternate branches, unrendered text and some hyperlink targets may be missing. Redaction catches common patterns and can miss secrets. A new chat becomes identifiable when its platform assigns a stable conversation URL. A refresh can resolve stale DOM left behind during site navigation.

## Automated verification

```powershell
.\.venv\Scripts\python.exe backend/manage.py check
.\.venv\Scripts\python.exe backend/manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe backend/manage.py test accounts conversations website dev_dashboard summaries transfers --verbosity 1
$env:NODE_PATH = Join-Path (Get-Location) '.fixture-deps/node_modules'
node --test prototype/tests/coverage.test.cjs prototype/tests/extractor.test.cjs
node --test extension-p01/tests/long-extraction.test.cjs
node --test extension-p01/tests/lifecycle.test.cjs
$env:MEMRELAY_P01_SCREENSHOTS = Join-Path (Get-Location) 'docs/p01-screenshots'
node --test extension-p01/tests/browser.test.cjs
```

For a fresh setup, install Playwright with `npm install --prefix .fixture-deps --no-save playwright` and have Chrome installed. The browser suites use disposable Chrome profiles and synthetic AI pages. The P01 suite starts Django on a temporary loopback port with a fresh SQLite database. The screenshot variable is optional.

## Manual acceptance on signed-in AI sites

1. Load P01 in `chrome://extensions` and refresh the AI tabs. Click the toolbar icon to see the onboarding popup. Try **Sign in** or **Create account**, close the popup, and finish with **Connect extension** on the website. Click the toolbar icon again and confirm the native side panel opens.
2. On each AI site, hover the shortcut, click it and check the silver **Continue with** outline. Toggle the preference under **Account** and focus or refresh the AI tab. Verify **Open dashboard** and the settings icon reach their website pages.
3. Check an existing conversation and a newly started conversation on ChatGPT, Claude and Gemini. Confirm the active platform and title, including a Gemini link with query parameters. Switch chats and tabs and check the loading, unsupported and empty states. Choose a destination and confirm extraction starts only when clicked.
4. Compare the totals, user and assistant counts, and coverage label with the conversation. Start from mid-scroll in a long thread. Cancel a second run and confirm the source returns to the same scroll position. Reopen the panel after a successful extraction and confirm it still shows the result.
5. Inspect the Partial warning on an incomplete extraction if available. Confirm it enables mode selection only after acknowledgment. Verify Balanced is initially selected, Raw changes the action label and context actions stay disabled. Failures should offer Retry.
6. Sign out on the MemRelay website or let the credential expire. The sidebar should return to sign-in and the toolbar should open onboarding again. Reload the extension and refresh an open AI tab. Check for a single working shortcut and a clean Chrome extension error log.
