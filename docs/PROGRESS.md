# MemRelay progress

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
