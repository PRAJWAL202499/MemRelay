# MemRelay API contract

The local base URL is `http://127.0.0.1:8000`. Keep the trailing slash on routes. Use `Content-Type: application/json` for request bodies and `Authorization: Token <token>` on protected routes. Registration and login are public. Private endpoints return 401 for missing, invalid or revoked tokens and for inactive users. Invalid input returns 400 with field errors, or a `detail` message for malformed JSON. Access by database ID returns 404 for both missing and other users' conversations.


## Chrome extension through P03

The routes in this section are used by the on-demand extension. The protected ones accept Authorization: Extension <credential>. The credential is separate from legacy DRF tokens and tied to the approving Django website session.

The P01 popup starts website sign-in or registration. The worker keeps the verifier in Chrome session storage. It checks for approval when the website tab completes navigation, while the popup is visible, and on a Chrome alarm. After redemption, the worker checks the credential and configures Chrome’s toolbar to open the native side panel. A 401 or 403 clears the extension credential and temporary transcript and restores the onboarding popup. If Django is unreachable, the panel shows Offline and retries its session check.

| Route | Body or result |
| --- | --- |
| POST /api/extension/start/ | Send a 64-character hexadecimal SHA-256 challenge. Returns 201 with expires_at. |
| GET/POST /extension/authorize/{challenge}/ | Website sign-in and explicit CSRF-protected Connect extension approval. |
| POST /api/extension/redeem/ | Send the 64-character hexadecimal verifier in JSON. Returns 202 while waiting, a one-time 200 with the extension credential when approved, or 404 when expired, invalid or already used. |
| GET /api/extension/session/ | Returns user_id and overlay_enabled. A revoked or expired session returns 401. |
| DELETE /api/extension/session/ | Revokes the credential and returns 204. |

Website sign-out revokes the associated extension credential and the worker clears temporary context when it detects revocation. The sidebar and worker use internal Chrome messages for identification, extraction, progress and cancellation. The content script redacts the extracted text before sending it to the worker. Counts and coverage appear after extraction. Preparing Raw text and editing in the sidebar stay local. Explicitly confirming transfer or copying starts the history request.

### Generation and history

| Route | Body or result |
| --- | --- |
| POST /api/extension/generate/ | Send source, source_id, title, mode, optional coverage and ordered messages with role and content. AI modes are detailed, balanced and minimal. Returns text, original_token_estimate, output_token_estimate, warnings and a signed generation receipt. Raw is prepared locally. |
| POST /api/extension/history/ | Send source, source_id, title, mode, operation_id, destination, outcome, clipboard_copied, coverage, message_count, original_token_estimate and the final approved text. Include messages for Raw or the generation receipt for an AI transfer. Returns id, title and the primary outcome after saving. |

History destination is a supported AI platform or copy. The extension can save with pending while the browser action is underway, then post the same operation UUID with inserted, copied, failed or unverified. An unverified attempt may already have populated the composer. A stale pending report cannot replace a resolved outcome. Sending clipboard_copied as true on a platform transfer records one additional copy outcome under the original summary. A conflicting context or destination returns 409 and a different account’s operation UUID returns 404.

Raw sends messages as an ordered array with id, sequence, role, content and optional is_complete. Django upserts the sanitized rows and saves the approved text and first outcome in one transaction. Raw history validates up to 5 million characters each for the source transcript and approved text, subject to Chrome storage limits. Earlier clients that omit messages can still save approved text.

AI generation leaves no transcript or draft in SQLite. It records actual provider attempts and reported usage, when available. The history receipt binds generation metadata to the owner, source and mode. The saved record includes the final approved text, whether it differs from the generated text, and the original and approved size estimates. In the generation response, `output_token_estimate` estimates transferable text. Usage totals in generation metadata cover all provider requests. Oversized input or a provider length stop returns 413. Provider rate limits return 429, timeouts 504, and configuration, transport or response failures return 502 or 503 with a safe user-facing detail.

The website accepts copy as a destination filter. GET and POST /summaries/{id}/delete/ show a confirmation and then delete the owned context and its outcomes. POST /account/ saves the floating button preference. /developer/ requires the explicit configured account ID.

## Legacy API


## Website interfaces

The website serves HTML. `/register/`, `/login/` and `/logout/` use Django forms, sessions and CSRF. A website session applies to website pages. The legacy JSON endpoints below continue to use DRF token authentication.

`GET /summaries/` accepts `q` for title or saved text and `source`, `mode` and `destination` as filters. `GET /summaries/{id}/download/txt/` and `GET /summaries/{id}/download/md/` require an owner's session and stream a UTF-8 attachment named `memrelay-summary-{id}.txt` or `memrelay-summary-{id}.md`. Summary detail and downloads return 404 for another account's record. The clipboard action copies the text embedded in the detail page. `GET /transfers/` shows the owner's recorded outcomes. Developer metrics require the designated account at `/developer/`.

## Accounts

| Route | Request | Success |
| --- | --- | --- |
| POST `/api/register/` | `{"username":"student","email":"student@example.test","password":"Relay-demo!479"}` | 201 with `{"id":1,"username":"student","email":"student@example.test"}` |
| POST `/api/login/` | `{"username":"student","password":"Relay-demo!479"}` | 200 with `{"token":"<token>","user":{"id":1,"username":"student"}}` |
| POST `/api/logout/` | No body | 204 with an empty body |

Email is optional. Registration uses Django's username validation and password validators. Login by username returns 401 with a generic error for wrong credentials or an inactive user. DRF issues one token per user and returns the existing token on repeated login. Logout revokes it for every client using that token. Use HTTPS for any future remote deployment.

## Conversations

Supported platforms are `chatgpt`, `claude` and `gemini`. Source IDs are case-sensitive, nonblank strings of up to 255 characters. Leading and trailing whitespace is trimmed from IDs and titles. The API always takes ownership from the authenticated user.

### Lookup and establish recording

`GET /api/conversations/lookup/?platform=chatgpt&source_chat_id=chat-abc` is read-only. URL-encode the query values. Both outcomes return 200.

```json
{"recorded": false, "conversation_id": null}
```

```json
{"recorded": true, "conversation_id": 1}
```

`POST /api/conversations/sync/` establishes or updates the owner's record:

```json
{
  "platform": "chatgpt",
  "source_chat_id": "chat-abc",
  "title": "Django project",
  "capture_method": "new_chat"
}
```

An unknown chat requires `capture_method` of `new_chat` or `manual_import`. Use `new_chat` only after observing a new chat started while recording was enabled. Use `manual_import` after an explicit manual capture. With no signal, sync of an unknown chat returns 400. Use lookup when opening an existing chat whose recording status is unknown.

The optional title is capped at 255 characters. On creation it defaults to an empty string. For an existing chat, omit `capture_method` and send a title only if it should change. The original capture method is retained. Creation returns 201 and `"created": true`. Existing chats return 200 and `"created": false`.

```json
{
  "created": true,
  "conversation": {
    "id": 1,
    "platform": "chatgpt",
    "source_chat_id": "chat-abc",
    "title": "Django project",
    "capture_method": "new_chat",
    "created_at": "2026-12-04T12:00:00Z",
    "updated_at": "2026-12-04T12:00:00Z"
  }
}
```

### List, detail and deletion

| Route | Success |
| --- | --- |
| GET `/api/conversations/` | 200 with an array of conversation objects, most recently updated first |
| GET `/api/conversations/{id}/` | 200 with one conversation object plus `messages` in sequence order |
| DELETE `/api/conversations/{id}/` | 204 with an empty body |

Here, `id` is MemRelay's integer ID. Detail messages have the fields shown below plus `updated_at` as an ISO 8601 timestamp. Deletion removes the conversation, messages, summaries and dependent transfers. It retains AI usage entries with the conversation link cleared. A later lookup returns `recorded: false`. A stale message batch referencing the deleted ID returns 404. The capture client should treat a deleted chat as manually importable and discard stale creation attempts.

## Message sync

`POST /api/messages/sync/` accepts an existing MemRelay conversation ID. Submit locally redacted content once the prompt has been submitted or the assistant reply has completed.

```json
{
  "conversation_id": 1,
  "messages": [
    {
      "source_message_id": "m01",
      "sequence": 1,
      "role": "user",
      "content": "Use Django.",
      "is_complete": true
    },
    {
      "source_message_id": "m02",
      "sequence": 2,
      "role": "assistant",
      "content": "Start with a Django project.",
      "is_complete": true
    }
  ]
}
```

- Send 1 to 100 messages with distinct source message IDs per batch. Reuse each stable ID when retrying or updating that message.
- Use one-based integer positions from 1 to 2,147,483,647 in strictly increasing order within a batch. Gaps are allowed. If separate batches give different messages the same sequence, detail sorts those ties by database ID.
- Roles are `user` and `assistant`. `is_complete` defaults to true. False is rejected. Content must be nonblank, at most 100,000 characters per message and 500,000 characters in total per batch. Whitespace within valid content is preserved.
- The entire batch is validated before saving. A stable ID updates the row in place, including its position and content. Retrying the same batch preserves row identity and advances sync timestamps. The latest successful upload for each stable ID supplies its current fields.

A committed batch returns 200:

```json
{"saved_ids": ["m01", "m02"]}
```

## Compress a saved conversation

`POST /api/compress/` loads one conversation owned by the authenticated token user. The required `destination` is `chatgpt`, `claude` or `gemini`. `mode` accepts `detailed`, `balanced` (default), `minimal` or `raw`. Optional `next_task` accepts up to 1,000 characters and is appended to the handover locally. The endpoint takes its transcript from saved completed messages. Send pending capture batches first.

```json
{
  "conversation_id": 1,
  "destination": "claude",
  "mode": "balanced",
  "next_task": "Investigate the registration error."
}
```

To bypass the external provider, send `{"conversation_id":1,"destination":"claude","mode":"raw"}`. Raw mode includes the complete saved message bodies within the local transcript limits.

Each successful request creates a separate saved summary and returns 201. Example response with abbreviated handover text and illustrative counts:

```json
{
  "summary_id": 12,
  "text": "# MemRelay handover\n\n...",
  "mode": "balanced",
  "destination": "claude",
  "created_at": "2026-12-04T12:00:00Z",
  "message_count": 10,
  "original_token_estimate": 900,
  "output_token_estimate": 350,
  "warnings": [
    "Based on saved completed messages. Unloaded or unsupported content may be missing, and local redaction can miss secrets."
  ]
}
```

Estimates describe transcript content and returned Markdown. The response also warns if Markdown exceeds the approximate mode target. Use the website summary library to open and export the saved result. A successful compression saves the summary independently of any later insertion attempt. Repeating a successful POST creates another record.

| Status | Condition |
| --- | --- |
| 400 | Invalid request fields or `empty_conversation` when no completed messages are saved. |
| 401 / 404 | Missing or invalid token / conversation missing or owned by another account. |
| 413 | `input_limit`. Raw can recover messages that exceed AI budgets if the transcript fits the local cap of 1,000 messages and 500,000 characters. |
| 502 | `provider_http_error`, `invalid_provider_response` or `invalid_extraction`. |
| 503 | `provider_not_configured` or `provider_unavailable`. |
| 504 | `provider_timeout`. |

Pipeline errors return `code` and `detail` with no Summary row. For a provider failure, retry explicitly or choose raw mode. A failed multi-chunk attempt can still have logged calls for earlier chunks.

## Saved summaries and transfer outcomes

| Route | Response |
| --- | --- |
| GET `/api/summaries/` | 200 with owned summaries ordered by newest creation time and ID. Each item has `id`, `conversation_id`, `title`, `source` (platform), `mode`, `destination`, `created_at`, `original_token_estimate`, and `output_token_estimate`. |
| GET `/api/summaries/{id}/` | 200 with the same fields plus the full Markdown in `text`. Here `id` is the `summary_id` from compression. |
| PATCH `/api/summaries/{id}/` | Send `{"text":"Approved Markdown"}`. Returns 200 with the updated detail object and recomputed output token estimate. |
| POST `/api/transfer/` | Send `{"summary_id":12,"destination":"claude","outcome":"inserted"}`. Returns 201 with `id`, `summary_id`, `destination`, `outcome` and `attempted_at`. |
| GET `/api/history/` | 200 with the caller's transfer attempts in descending attempt time and ID order. |

The routes use DRF token authentication and scope through the summary's conversation owner. Detail, edits and transfer creation return 404 for a missing or foreign summary. An edit replaces the saved text in place, preserves whitespace, rejects blank text or text over 750,000 characters with 400, and uses the same UTF-8 size estimator as compression. Editing, listing, transferring, and exporting use zero provider calls. A cancelled preview leaves its generated record available.

An outcome is `inserted` after verifying the destination composer, `copied` after a successful clipboard write, or `failed` after a destination attempt fails. Django stores the client report. A failed insertion followed by a successful copy yields two rows associated with one summary. Destination must match the summary's selected platform when set. Legacy summaries with an empty destination accept any supported platform. Browser-side effects can succeed while the history request loses its acknowledgement, so the panel reports that uncertainty.

## Developer status

`GET /developer/` requires a Django website session for the designated active account. Other users receive 403. This HTML view counts users, conversations, messages, summaries, outcomes and AI request logs. The latest AI status comes from the newest recorded request, and token totals use fields reported by the provider. Missing measurements remain unknown. The database status reflects the dashboard queries on that load, and recent sync errors are currently unmeasured.

## Legacy recording and sync flow

This flow describes the earlier recording extension and its compatibility routes. The current extension extracts on request from the side panel.

1. The side panel sends the MemRelay login to the extension service worker. The worker calls `POST /api/login/` and uses its `token` and `user.id`. Local server settings accept HTTP origins on `127.0.0.1` or `localhost`, with an optional port. A 401 on protected calls turns recording off and clears the extension session.
2. The content script sends the platform and stable chat ID after SPA navigation. The worker checks them against the active document's site and current tab URL and calls `GET /api/conversations/lookup/`. A recorded chat uses `conversation_id` and the detail response to compare loaded messages against saved versions. An unknown chat requires observed first submission on a blank route or a manual capture click.
3. `POST /api/conversations/sync/` supplies `capture_method` only to start a recording. After Django returns the record, pending work uses `conversation.id`. Before retry, the worker rechecks lookup and drops work for a deleted or replaced ID. If the first create response was lost and lookup finds no record, a new manual capture is required because Django may have committed the create before the chat was deleted.
4. `POST /api/messages/sync/` receives locally redacted changes, up to 25 messages and 400,000 JavaScript string units per extension batch. Only an exact `saved_ids` acknowledgement clears the batch. Replies remain in the content script while visibly generating or incomplete. After message acknowledgement the worker reads detail again for Django's `updated_at` and saved count. The timestamp also reflects conversation metadata changes.
5. Pause and logout suspend retry. Logout disables recording locally first, then requests token revocation when Django is reachable. Pending content stays with the matching local origin and account. A message sync retry uses the same source IDs, so a lost acknowledgement can be retried without creating another row.
6. A transfer request scans the selected source, flushes its pending work and reads server detail again. A queue error, changed source, or missing saved chat stops generation. When visible turns may be incomplete or skipped, **Use saved messages** confirms a partial transfer. The panel requests compression once, saves approved text with PATCH, then sends a separate transfer report after insertion or copy.

The content script and service worker can complete the capture flow while the side panel is closed. In an existing, unrecorded chat, **Capture Conversation** scans the current DOM and reports the acknowledged and pending counts or an extraction error. Transfer buttons become available after Django acknowledges at least one message. The unpacked extension shows capture and sync metadata locally. The API routes and payloads are unchanged.

## Optional local smoke test

Start the server using the README commands, then run this in a second PowerShell window. The sample registers a synthetic local account and removes its sample chat at the end.

```powershell
$base = 'http://127.0.0.1:8000/api'
$account = @{
    username = "p01_demo_$([guid]::NewGuid().ToString('N').Substring(0, 8))"
    password = 'Relay-demo!479'
} | ConvertTo-Json
Invoke-RestMethod "$base/register/" -Method Post -ContentType 'application/json' -Body $account
$login = Invoke-RestMethod "$base/login/" -Method Post -ContentType 'application/json' -Body $account
$auth = @{ Authorization = "Token $($login.token)" }

Invoke-RestMethod "$base/conversations/lookup/?platform=chatgpt&source_chat_id=demo" -Headers $auth
$chatBody = @{ platform = 'chatgpt'; source_chat_id = 'demo'; capture_method = 'new_chat' } | ConvertTo-Json
$chat = Invoke-RestMethod "$base/conversations/sync/" -Method Post -Headers $auth -ContentType 'application/json' -Body $chatBody
$id = $chat.conversation.id
$batch = @{
    conversation_id = $id
    messages = @(@{ source_message_id = 'm01'; sequence = 1; role = 'user'; content = 'Use Django.' })
} | ConvertTo-Json -Depth 4
1..2 | ForEach-Object {
    Invoke-RestMethod "$base/messages/sync/" -Method Post -Headers $auth -ContentType 'application/json' -Body $batch
}
Invoke-RestMethod "$base/conversations/$id/" -Headers $auth | ConvertTo-Json -Depth 5
$body = @{ conversation_id = $id; destination = 'claude'; mode = 'raw' } | ConvertTo-Json
$summary = Invoke-RestMethod "$base/compress/" -Method Post -Headers $auth -ContentType 'application/json' -Body $body
$edit = @{ text = "# Approved handover`nUse Django." } | ConvertTo-Json
Invoke-RestMethod "$base/summaries/$($summary.summary_id)/" -Method Patch -Headers $auth -ContentType 'application/json' -Body $edit
Invoke-RestMethod "$base/summaries/" -Headers $auth
Invoke-RestMethod "$base/history/" -Headers $auth
Invoke-RestMethod "$base/conversations/$id/" -Method Delete -Headers $auth
Invoke-RestMethod "$base/logout/" -Method Post -Headers $auth
```

Expect an unknown lookup, one conversation, two acknowledgements of `m01`, one saved message in detail, a separately saved and edited handover, then successful deletion and logout. History stays empty during this API smoke test. Exercise Composer and Clipboard outcomes through the extension. A subsequent protected request with the old token should return 401.
