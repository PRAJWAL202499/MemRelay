# MemRelay development notes

## Architecture

MemRelay uses one Django process and one central SQLite database in development. Django templates, HTML/CSS and vanilla JavaScript serve the website using Django sessions and CSRF protection. The future Chrome Manifest V3 extension will interact with ChatGPT, Claude and Gemini through their rendered pages. It will recognise new chats, require manual capture for unknown old chats, redact recognised secrets before upload or local retry and submit normalised messages to DRF using the separate token API.

On a future requested transfer, the backend will load the selected owned conversation, call one configurable external LLM when compression is requested and save the summary. The user will review the draft before the extension inserts it in the destination composer. The user sends it. The website already supports viewing, copying and downloading saved summaries, and staff can view actual usage and recorded status.

## Files and data model

- `backend/config/` contains settings, the root URL configuration and WSGI entry point. Settings load the root `.env`, configure SQLite and DRF, and enable Django sessions, CSRF, messages, template rendering and static files.
- `backend/accounts/` uses Django's built-in `User` and DRF's built-in `Token`. The registration serializer validates credentials and uses `create_user()` to hash the password. Login calls Django `authenticate()`, which rejects inactive accounts, then retrieves or issues the user's token. Logout deletes the authenticated token.
- `backend/conversations/models.py` stores owner-scoped conversations and their messages. The database enforces unique `(owner, platform, source_chat_id)` and `(conversation, source_message_id)` tuples. A message's source ID remains stable when its content or position changes.
- `backend/summaries/models.py` stores generated or raw summary text, mode, estimated input/output tokens and optional destination. `backend/transfers/models.py` stores an outcome and timestamp for a summary's destination attempt.
- `backend/dev_dashboard/models.py` stores AI request metadata with optional provider-reported token counts and conversation link. Deleting a conversation keeps the usage row and clears its chat link. Deleting a user removes their conversations, tokens and usage logs. Conversation deletion cascades through messages, summaries and transfers.

## Request flow and important functions

1. `config/urls.py` sends `/api/` requests to the accounts and conversations URL modules. DRF parses JSON and authenticates protected calls before the views run.
2. Input serializers validate platform, capture signal, stable IDs, roles, sequence and size limits. Output serializers control which fields are returned and expand the ordered messages only on conversation detail.
3. `conversation_lookup()` reads by authenticated owner, platform and external chat ID. `conversation_sync()` uses the same identity and requires a capture signal for creation. A retry reuses the record and only updates its title if supplied and changed.
4. `message_sync()` validates the batch, resolves the owned conversation by integer ID, then bulk-upserts by stable message ID and updates the chat's activity timestamp in the same transaction. A saved-ID acknowledgement comes after the commit. SQLite's immediate transaction mode acquires the write lock before sync's initial read, so parallel writes do not both make decisions from the same pre-write snapshot.
5. `conversation_list()` filters by owner. `conversation_detail()` resolves the ID within the same owner scope for reads and deletes. Ownership comes from the token even if a caller supplies extra fields.

## Website pages and rendering

| Routes | Behavior |
| --- | --- |
| `/`, `/register/`, `/login/`, `/logout/` | Public landing page and account forms. Django's `UserCreationForm` validates registration. `LoginView` creates a session and logout uses POST. |
| `/dashboard/`, `/account/` | Owned counts, recent conversations and account/recording guidance. |
| `/conversations/`, `/conversations/{id}/`, `/conversations/{id}/delete/` | Title search, platform filter, ordered transcript and deletion confirmation. |
| `/summaries/`, `/summaries/{id}/`, `/summaries/{id}/download/{kind}/` | Saved-summary library, exact-text copy and attachment downloads for `txt` and `md`. |
| `/transfers/` | Saved outcomes linked to their summaries. |
| `/developer/`, `/admin/` | Staff usage dashboard and permission-controlled Django Admin user management. |

`website/views.py` reads SQLite through existing ORM models and passes the results to templates in `backend/templates/`. Pages extend `base.html` and use shared navigation, empty states and conversation rows. CSS and the clipboard script live in `backend/static/memrelay/`, served by Django's development server. User pages require a session and consult the owner on reads and writes. Conversation deletion shares `delete_owned_conversation()` with the API. That service deletes the owned record and its dependent rows in a transaction. Transcript and summary text use Django escaping, and the summary clipboard script reads the original text through Django's `json_script` filter. Downloads stream those same stored UTF-8 bytes.

The dashboard's token reduction uses the summed original and output estimates from the user's non-raw summaries with positive original estimates. It shows **Not measured** when that baseline is missing. Repeated summaries may include estimates for the same conversation. The percentage describes saved summary records, rather than provider usage.

`dev_dashboard/views.py` checks the signed-in user's staff status and renders grouped ORM counts by owner, platform, transfer outcome and AI status. Token totals use values reported in logs, and average latency uses the recorded request durations. The latest AI status and timestamp come from the newest request log. The database check reflects the dashboard queries, and the backend status describes the current response. A query failure after authentication returns a 503 dashboard with usage totals omitted. Sync telemetry still reads **Not measured**. The developer template receives account fields and aggregate counts, with private conversation content excluded from its queries.

## Setup, migrations and testing

Follow the [Windows setup](../README.md). Django runs the app and ORM, DRF handles serializers and token endpoints, and `python-dotenv` loads the local environment file. SQLite comes with Python.

Each model app has an initial migration in its `migrations/` folder. These files describe schema changes and belong in version control. `migrate` applies them and Django's built-in auth, session, content type and token migrations. After intentional model changes, run `backend/manage.py makemigrations` through the virtual environment, review the generated files and run `migrate` again.

The API tests use Django's isolated test database and DRF's API client with real token authentication. Run `test accounts conversations` for the API checks and `test website dev_dashboard` for the website checks. From inside `backend`, run `..\.venv\Scripts\python.exe manage.py test` for discovery across all apps.

## Remaining gaps

The server depends on the future capture client for recording consent, new-chat evidence, secret redaction, pending uploads and suppression after deletion. AI generation, composer insertion and sync telemetry remain pending. The website sign-out ends the Django session. The token API uses its own login and logout. The HTML lists and JSON chat endpoints are unpaginated for the local demo. A sync creation signal is a client assertion, and message sync accepts the last successfully received version for each stable ID. Later capture code should retry with its latest redacted version.
