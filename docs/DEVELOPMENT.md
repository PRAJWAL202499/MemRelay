# MemRelay development notes

## P03 production extension

Balanced is selected on each new extraction. Detailed retains more technical and decision history, Balanced keeps material continuation context, and Minimal focuses on immediate continuation. Raw builds a local transcript. AI mode selection keeps the existing extraction and making an edit never calls the provider. The sidebar keeps one approved draft per prepared mode for the current extraction, including edits. To start from a fresh transcript or changed provider settings, discard the extraction and extract again.

### Provider setup and input limits

Set `MEMRELAY_AI_BASE_URL`, `MEMRELAY_AI_MODEL` and `MEMRELAY_AI_API_KEY` in the root `.env`. The backend POSTs to `<base URL>/chat/completions` using the configured model and a server-side bearer key. There is no default provider or model. Adjust `MEMRELAY_AI_CONTEXT_TOKENS` and `MEMRELAY_AI_MAX_OUTPUT_TOKENS` for the model. The defaults are 8,192 and 2,048. The model and endpoint must support the Chat Completions `max_tokens` field. Some providers count tokens differently.

[handover.py](../backend/ai_engine/handover.py) budgets the trusted instructions, serialized message data, output reserve and a safety margin. Shorter conversations use one call. Larger ones use up to eight chronological message-boundary chunks and one consolidation call under the same provider. Each chunk retains technical details and the final pass applies the selected mode. The service allows 1,000 messages and 500,000 characters before model budgeting. It rejects a single oversized turn, an over-budget transcript, intermediate notes that cannot fit, or a response ended by a token limit. The sidebar offers a different mode or Raw in these cases. Estimates use UTF-8 bytes divided by three, rounded up. Provider usage stays separate from output size and includes intermediate calls where reported.

The provider client has bounded socket timeouts. Generation checks its 110-second budget before each request, with at most 25 seconds of socket timeout per call and no automatic retries. The sidebar has a 125-second fetch timeout. Its generation ticket permits one request at a time and prevents discarded or stale responses from replacing the current context. Cancel aborts the sidebar's fetch and invalidates the ticket. Django or the provider can still complete work after the browser cancels. Closing the sidebar interrupts a pending request. If the close notification cannot reach the worker, the ticket expires after 135 seconds. The source tab is never scrolled during generation.

### Confirmed contexts and recovery

Django records provider usage without saving the original AI transcript. Confirming an AI copy or transfer stores the approved text, title, source, mode, destination, signed generation metadata, edit status and transfer outcome. It creates a conversation reference for ownership and source attribution. Only Raw saves the extracted message rows. The generation receipt contains estimates and provider metadata, and the server checks the owner, source and mode before accepting it. The browser retains redacted text only for the active extraction and recovers independently from an unsuccessful generation, save, insertion or clipboard write.

The AI preview shows original and prepared estimates and the actual calculated reduction, including negative values when an edited or generated handover grows. Review details before confirming. A model can omit or misstate details, and local pattern redaction can miss secrets.

## Production extension foundation

Run Django at `http://127.0.0.1:8000` and load `D:\MemRelay\extension-p01` using the [README](../README.md). After reloading the unpacked extension, refresh open source tabs so Chrome can replace their old content scripts. The previous 0.6.2 production code is recoverable from `.checkpoints/before-exact-recovery.bundle`, branch `before-exact-recovery`. The standalone [prototype](../prototype/README.md) remains independently loadable.

- [popup.js](../extension-p01/popup.js), [auth.js](../extension-p01/auth.js) and [api.js](../extension-p01/api.js) start and redeem the existing Django website handoff. The toolbar popup measures 360 × 560 CSS pixels with 20 px of internal padding in all states. The worker keeps checking approval after the popup closes. Once Django validates the credential, the Chrome toolbar opens the native side panel. If the popup is still visible, **Open MemRelay** uses that click to open it. [Chrome sidePanel API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)
- [worker.js](../extension-p01/worker.js) checks message senders and routes requests. [source.js](../extension-p01/source.js) checks the active tab before and after identification. It can inject the packaged scripts if Chrome reports a missing receiver. [content.js](../extension-p01/content.js) calls the prototype's `identify()` with the current URL pathname and looks for visible message containers. It distinguishes loading, empty, unsupported, stale and failed detection. Gemini account prefixes and query strings are supported.
- [sidebar.js](../extension-p01/sidebar.js) shows the source and destination. [runs.js](../extension-p01/runs.js) matches the selected tab, document and chat before sending the explicit start request. The [production extractor](../extension-p01/extractor.js) uses the prototype's platform adapters and DOM readers with a separate scroll sweep. The content script reports stages and unique counts and redacts recognized secrets before returning text to the worker.
- [shortcut.js](../extension-p01/shortcut.js) mounts the floating button in Shadow DOM. The worker invokes Chrome's side panel API directly in the click handler to retain Chrome's user gesture, then signals a 1.5-second outline on **Continue with** when a source is ready. Signed-out clicks start website sign-in. Preference changes apply on the next site check, focus or refresh. Old content scripts remove their overlay and listeners when a replacement mounts or when Chrome invalidates the context.

Chrome holds one extraction or transfer in extension-only session storage. Before preparation, switching tabs hides the extraction result until the source is active again. Once prepared, the workflow stays in its originating browser window through tab switches and sidebar closure. Recent redacted editor changes can reopen with the draft. Discarding a workflow, closing its window, signing out, reloading the extension or exiting Chrome clears it. Idle results expire after about 30 minutes. A successful transfer clears the temporary transcript as soon as Django acknowledges history. Chrome has a 10 MB session storage limit, which includes the extracted transcript and prepared draft. [Chrome storage API](https://developer.chrome.com/docs/extensions/reference/api/storage#property-session)

### Raw preparation and transfer

1. [raw.js](../extension-p01/raw.js) makes the handover from the retained P01 transcript. It adds the title, background instructions and ordered role headings, then applies local redaction. The original message bodies remain separate from edits. Raw token counts estimate about four JavaScript characters per token.
2. The mode screen shows coverage and its reasons. Partial coverage requires acknowledgment before preparation and keeps its label in the preview and saved history. The editor applies redaction locally and shows the resulting text for approval.
3. [transfer.js](../extension-p01/transfer.js) starts saving and opening the destination independently when the user confirms. The same operation ID identifies the source messages, approved context and primary transfer outcome. **Retry save** repeats only the history request. A clipboard transfer uses Chrome’s clipboard writer in the sidebar. A failed write reveals selectable approved text.
4. [destination.js](../extension-p01/destination.js) keeps selectors for each site separate from the extractor. The worker waits for a visible editor on a new-chat route and targets the identified Chrome document for insertion. Native browser editing handles contenteditable and dispatches the browser’s input events. A textarea receives an input event after its value is set. Verification compares paragraph-aware text and waits for the destination’s Send control to become available. It reports an unverified result when the editor looks populated but verification cannot finish. **Retry insertion** checks for matching text first and leaves unrelated drafts intact. [Chrome scripting API](https://developer.chrome.com/docs/extensions/reference/api/scripting) · [Native edit commands](https://developer.mozilla.org/en-US/docs/Web/API/Document/execCommand)
5. [transfer-ui.js](../extension-p01/transfer-ui.js) displays the independent results. If a save succeeded and its final outcome update failed, **Retry save** retries that update. If a destination rejects or cannot verify text, the editor remains available for inspection and the sidebar offers **Copy context**.

## Backend and data flow

[accounts/extension.py](../backend/accounts/extension.py) binds a five-minute approval request to a browser-generated verifier. Django's registration and sign-in forms lead to a CSRF-protected approval page. Redeeming a request requires the verifier and consumes the approval once. The extension stores the resulting opaque credential in extension-only Chrome storage. Sign-out from the related website session, account deactivation or expiration invalidates it.

[summaries/on_demand.py](../backend/summaries/on_demand.py) serves AI generation and confirmed history for all modes. For Raw, it upserts the ordered, redacted source messages and creates the approved summary and first transfer state in one transaction. It reuses native message IDs where available. A stable platform position or a content fingerprint with an occurrence number covers the remaining messages. If a page offers neither native IDs nor absolute positions, different partial exports may expose identical turns ambiguously. **Conversations** shows original messages and **Summaries** shows approved text. Re-export the source in Raw mode to populate a title-only conversation.

Django's website views are session- and owner-scoped. The **Summaries** page offers filter, copy, TXT/Markdown download and confirmation-based deletion. The **Account** page sets overlay visibility using a CSRF-protected form. Signed-in preference changes apply to open AI pages on refresh, focus or their next preference check.

### Migrations

| App | Change |
| --- | --- |
| accounts 0001 | Extension approval, extension session and overlay preference tables |
| summaries 0002 | Optional operation ID, source title snapshot, message count and coverage fields, plus Copy destination |
| summaries 0003 | Optional AI generation metadata on the saved summary |
| transfers 0002 | Copy destination |
| transfers 0003 | Distinguish unverified insertion from failure |
| transfers 0004 | Add the pending outcome while the composer or clipboard action is underway |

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
$env:MEMRELAY_P02_SCREENSHOTS = Join-Path (Get-Location) 'docs/p02-screenshots'
$env:MEMRELAY_P03_SCREENSHOTS = Join-Path (Get-Location) 'docs/p03-screenshots'
node --test extension-p01/tests/raw.test.cjs
node --test extension-p01/tests/browser.test.cjs
```

For a fresh setup, install Playwright with `npm install --prefix .fixture-deps --no-save playwright` and have Chrome installed. The browser suites use disposable Chrome profiles and synthetic AI pages. The production suite starts local Django and a fixture provider, with a temporary SQLite database. The screenshot variables are optional.

## Manual acceptance on signed-in AI sites

1. Run the Windows setup and migrations in the [README](../README.md). In `chrome://extensions`, reload the MemRelay card and verify version 0.9.0. Refresh your AI tabs. If the toolbar opens onboarding, finish **Connect extension** on the website and click the toolbar icon again.
2. On each AI site, hover the shortcut, click it and check the silver **Continue with** outline. Toggle the preference under **Account** and focus or refresh the AI tab. Verify **Open dashboard** and the settings icon reach their website pages.
3. Check an existing conversation and a newly started conversation on ChatGPT, Claude and Gemini. Confirm the active platform and title, including a Gemini link with query parameters. Switch chats and tabs and check the loading, unsupported and empty states. Choose a destination and confirm extraction starts only when clicked.
4. Compare the totals, user and assistant counts, and coverage label with the conversation. Start from mid-scroll in a long thread. Cancel a second run and confirm the source returns to the same scroll position. Reopen the panel after a successful extraction and confirm it still shows the result.
5. Try ChatGPT → Claude and Gemini, Claude → ChatGPT and Gemini, then Gemini → ChatGPT and Claude. Use a conversation with Unicode, Markdown and a multiline code block. Open **Edit context**, cancel an edit, and confirm a second edit. Confirm the preview shows any recognized redaction. For a partial extraction, verify the checkbox is required. Switch tabs or reopen the sidebar while the destination loads. Check the approved draft in the destination composer and send only if you choose to.
6. Try **Copy context**, then paste into a local text editor and compare it with the preview. Open **Conversations**, **Summaries** and **Transfer history** from the normal dashboard. Verify original messages, the distinct edited handover, its TXT and Markdown downloads and the actual outcome.
7. Close the destination tab before insertion to test **Retry insertion**. Stop Django after preparing a preview to test **Retry save** after restarting Django. Check that retries keep one saved context and one primary outcome, plus a copy outcome only when that fallback succeeds. A prefilled destination draft should remain intact.
8. With the configured provider, generate Detailed, Balanced and Minimal from the same synthetic conversation with code, revisions and an unresolved issue. Compare the handovers with the source and inspect the estimates. Edit one, switch modes, and return to the edited version. Confirm a copy and check its website download. Try an oversized transcript or invalid model setting to exercise the error and Raw fallback. Cancelling may consume provider usage.
8. Sign out on the MemRelay website or let the credential expire. The sidebar should return to sign-in and the toolbar should open onboarding again. Reload the extension and refresh an open AI tab. Check for a single working shortcut and a clean Chrome extension error log.
