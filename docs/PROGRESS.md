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
