# P01 development notes

## Architecture

MemRelay uses one Django process and one central SQLite database in development. The Chrome Manifest V3 extension will interact with ChatGPT, Claude and Gemini through their rendered pages. It will recognise new chats, require manual capture for unknown old chats, redact recognised secrets before upload or local retry and submit normalised messages to DRF. Django templates, HTML/CSS and vanilla JavaScript will serve the website using Django sessions and CSRF protection. The extension uses the separate token API.

On a requested transfer, the backend will load the selected owned conversation, call one configurable external LLM when compression is requested and save the resulting summary. The user will review the draft before the extension inserts it in the destination composer. The user sends it. Saved summaries will support website viewing, copy and download using the stored text. A staff dashboard will aggregate real usage and status. P01 supplies the schema for these later features.

## Files and data model

- `backend/config/` contains settings, the root URL configuration and WSGI entry point. Settings read the root `.env`, install the apps and configure SQLite and DRF. Django's session, authentication and CSRF middleware is enabled for later web forms.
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

## Setup, migrations and testing

Follow the [Windows setup](../README.md). Django runs the app and ORM, DRF handles serializers and token endpoints, and `python-dotenv` loads the local environment file. SQLite comes with Python.

Each model app has an initial migration in its `migrations/` folder. These files describe schema changes and belong in version control. `migrate` applies them and Django's built-in auth, session, content type and token migrations. After intentional model changes, run `backend/manage.py makemigrations` through the virtual environment, review the generated files and run `migrate` again.

The P01 tests use Django's isolated test database and DRF's API client with real token authentication. Run `test accounts conversations` through `manage.py` for the focused acceptance checks. From inside `backend`, run `..\.venv\Scripts\python.exe manage.py test` for discovery across all apps.

## P01 limitations

The server depends on the future capture client for recording consent, new-chat evidence, secret redaction and suppression after deletion. A sync creation signal is a client assertion. The JSON list and detail endpoints are unpaginated for the local demo. DRF tokens are long-lived until revoked. The API accepts the last successfully received version of a message. Later capture code should send its latest redacted version when retrying.
