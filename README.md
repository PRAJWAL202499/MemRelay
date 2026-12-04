# MemRelay V2

MemRelay is a college project for recording AI conversations and carrying their working context between ChatGPT, Claude and Gemini. The planned Chrome extension captures submitted prompts and completed replies, redacts recognised secrets locally and syncs them to one Django backend. SQLite stores all accounts and chats in shared tables. An external LLM will run on requested transfers. The Django website will support conversation and summary history.

P01 provides the database schema, registration, token login and logout, and the conversation and message API.

## Windows setup

Run these commands in PowerShell from the project root. The commands use Python 3.13 and invoke the virtual environment directly.

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
.\.venv\Scripts\python.exe backend/manage.py migrate
.\.venv\Scripts\python.exe backend/manage.py check
.\.venv\Scripts\python.exe backend/manage.py runserver 127.0.0.1:8000
```

Django creates `backend/db.sqlite3` on migration. Keep the database, `.env`, the virtual environment and real credentials out of version control. The example key and debug settings are for local development.

## Verification

From the project root:

```powershell
.\.venv\Scripts\python.exe backend/manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe backend/manage.py test accounts conversations
```

See the [API contract](docs/API.md) for JSON payloads and a PowerShell smoke test, [development notes](docs/DEVELOPMENT.md) for the models and request flow, and [phase progress](docs/PROGRESS.md) for verified results.
