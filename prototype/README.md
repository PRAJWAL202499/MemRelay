# Standalone MemRelay extraction prototype

## Reload and test version 0.1.3

1. Open `chrome://extensions`, enable **Developer mode**, and select **Reload** on **MemRelay Extraction Prototype**. For a first install, use **Load unpacked** and select `D:\MemRelay\prototype`. Confirm the version shows **0.1.3**.
2. Refresh your signed-in ChatGPT conversation. Start at the latest reply, open the prototype popup and click **Extract conversation**. Keep the chat and popup visible until extraction finishes. The oldest edge can take several seconds to confirm while the prototype waits for another history batch.
3. Select **Download JSON**. On the reported conversation, check for 12 prompts and 12 replies. Compare the oldest, middle and latest messages with the timeline, check for duplicate or missing content blocks, and confirm the page returns to the starting position. If a reply contains a table, equation or code block, compare its rendered content with the JSON.
4. If turns are missing or the result is **Partial**, expand **Extraction diagnostics**, click **Copy Diagnostics**, and share the report along with the expected counts and where any gaps occurred. The diagnostics contain selectors, counts, sequence numbers and coverage reasons. Keep the private transcript local.

## How extraction works

The adapter prioritizes role-suffixed search units in the active timeline. A paired turn wrapper can enclose both roles. Native message IDs identify rows across scroll windows. Nested body and Markdown markers are read once per block, and sibling blocks are joined in page order. The reader also supports the legacy author-role and transcript-list layouts. It reuses the bounded overlapping scroll sweep. A reverse scroller has its latest message at raw offset zero and older messages at negative offsets.

The selector counts are peak matches within a scan of the selected timeline and can include hidden candidates and overlapping selectors. Per-role container counts describe logical rows after deduplication. Overlap observations count repeated sightings across scroll scans. Multipart diagnostics report the sequence and number of blocks. A multi-prompt ChatGPT DOM snapshot with no replies is partial. Rich content is limited to readable DOM text and supported formatting. A stable export without independent evidence of the full range is best effort.

The September notes document both key families, native IDs and delayed reverse scrolling. The October and November records document the active region and distinguish message units from the wrapper shared by a prompt and its reply. The exporter and issue notes corroborate incremental capture and reporting of missing rows. [September exporter DOM notes](https://github.com/rashidazarang/chatgpt-chat-exporter/blob/master/CLAUDE.md) · [October and November navigator DOM records](https://github.com/JoonJ14/ai-conversation-navigator/blob/main/DOM-REFERENCE.md#chatgpt) · [Exporter limitations](https://github.com/maks-bond/chatgpt-conversation-exporter#limitations) · [Virtualization issue #282](https://github.com/sho7650/obsidian-AI-exporter/issues/282)

## Automated verification

Run from the repository root in PowerShell with installed Chrome and an existing Playwright installation available through Node resolution or `NODE_PATH`.

```powershell
node --test prototype/tests/coverage.test.cjs prototype/tests/extractor.test.cjs
node --test extension/tests/redaction.test.cjs extension/tests/sync.test.cjs
node --test extension/tests/browser.test.cjs
.\.venv\Scripts\python.exe backend/manage.py test accounts conversations website dev_dashboard summaries transfers --verbosity 1
```

The browser fixtures use disposable Chrome profiles and synthetic pages. The production browser regression uses an isolated Django process and temporary SQLite database on loopback. Authenticated ChatGPT acceptance is pending.
