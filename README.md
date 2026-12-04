# MemRelay V2

MemRelay is a college project for recording AI conversations and carrying context between ChatGPT, Claude and Gemini. One Django backend and SQLite database serve both the website and the token API. The website supports session sign-in, conversation browsing, saved summary exports, transfer history, and a staff dashboard for usage and status.

Browser capture, local redaction, AI summary generation and destination insertion are planned for later phases.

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

## Using the website

Open [MemRelay on localhost](http://127.0.0.1:8000/) and register or sign in. The workspace contains your conversations, saved summaries, transfers and account guidance. A fresh database displays empty states until records are saved through the API or by later features.

For the staff dashboard and Django Admin, create a local administrator:

```powershell
.\.venv\Scripts\python.exe backend/manage.py createsuperuser
```

Sign in at `/login/` and choose **Developer** in the workspace navigation or visit `/developer/`. Use **Manage users in Django Admin** at `/admin/` to activate or disable users. Staff accounts without permission to change users can view the developer dashboard.

## Verification

From the project root:

```powershell
.\.venv\Scripts\python.exe backend/manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe backend/manage.py test website dev_dashboard accounts conversations
```

See the [API contract](docs/API.md) for JSON payloads and a PowerShell smoke test, [development notes](docs/DEVELOPMENT.md) for the models and request flow, and [phase progress](docs/PROGRESS.md) for verified results.
