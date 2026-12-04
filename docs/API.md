# MemRelay API contract

The local base URL is `http://127.0.0.1:8000`. Keep the trailing slash on routes. Use `Content-Type: application/json` for request bodies and `Authorization: Token <token>` on protected routes. Registration and login are public. Private endpoints return 401 for missing, invalid or revoked tokens and for inactive users. Invalid input returns 400 with field errors, or a `detail` message for malformed JSON. Access by database ID returns 404 for both missing and other users' conversations.

## Website interfaces

The website serves HTML. `/register/`, `/login/` and `/logout/` use Django forms, sessions and CSRF. A website session applies to website pages. The JSON endpoints below continue to use DRF token authentication. The [website route map](DEVELOPMENT.md#website-pages-and-rendering) lists the dashboard and library routes.

`GET /summaries/{id}/download/txt/` and `GET /summaries/{id}/download/md/` require an owner's session and stream a UTF-8 attachment named `memrelay-summary-{id}.txt` or `memrelay-summary-{id}.md`. Summary detail and downloads return 404 for another account's record. The clipboard action copies the text embedded in the detail page. Developer metrics are available as staff-only HTML at `/developer/`. AI generation, transfer recording and extension features remain pending.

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
Invoke-RestMethod "$base/conversations/$id/" -Method Delete -Headers $auth
Invoke-RestMethod "$base/logout/" -Method Post -Headers $auth
```

Expect an unknown lookup, one conversation, two acknowledgements of `m01`, one saved message in detail, then successful deletion and logout. A subsequent protected request with the old token should return 401.
