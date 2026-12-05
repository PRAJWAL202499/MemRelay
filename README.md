# MemRelay V2

MemRelay P03 extracts the active ChatGPT, Claude or Gemini conversation on demand. Review and edit a Raw, Detailed, Balanced or Minimal handover in the Chrome side panel, then copy it or insert it into a new chat on another platform. Confirmation saves the approved context to the Django website. Raw also saves the original extracted messages and uses no external AI service.

## Windows setup

Run from the project root in PowerShell. If the virtual environment already exists, skip its creation and dependency install.

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
.\.venv\Scripts\python.exe backend/manage.py migrate
.\.venv\Scripts\python.exe backend/manage.py check
.\.venv\Scripts\python.exe backend/manage.py runserver 127.0.0.1:8000
```

Keep the local SQLite database and .env out of version control. Migrations upgrade the existing database in place.

For AI generation, configure `MEMRELAY_AI_BASE_URL`, `MEMRELAY_AI_MODEL` and `MEMRELAY_AI_API_KEY` in the root `.env` and restart Django. Use an OpenAI-compatible chat completions API. Match `MEMRELAY_AI_CONTEXT_TOKENS` and `MEMRELAY_AI_MAX_OUTPUT_TOKENS` to your model's usable limits. The example leaves the provider and model unset. Raw works with that configuration.

## Load and use the Chrome extension

1. In Chrome 127 or later, open `chrome://extensions` and enable **Developer mode**. Click **Reload** on the existing MemRelay card or choose **Load unpacked** and select `D:\MemRelay\extension-p01`. Confirm version **0.9.0**. If you have another MemRelay build loaded, disable its card to avoid duplicate shortcuts.
2. Refresh any open ChatGPT, Claude and Gemini tabs. Pin MemRelay and click its icon. If onboarding opens, select **Sign in** or **Create account**, then select **Connect extension** on the website. You can close the popup during sign-in.
3. Open a conversation on a supported AI site and click the MemRelay icon again to open Chrome’s side panel. You can also use the floating shortcut. Select a destination under **Continue with**, then click **Extract conversation**.
4. Check the counts and coverage, then acknowledge a partial transcript if prompted. Select Raw and click **Prepare raw context**, or select an AI mode and click **Generate context**. Use **Edit context** if needed. Then click **Continue with [destination]** or **Copy context**.
5. Use **Open dashboard** to find the approved text in **Summaries**, original Raw messages in **Conversations**, and the composer or clipboard result in **Transfer history**. Send an inserted draft yourself when you’re ready.

To grant private developer access, set MEMRELAY_DEVELOPER_USER_ID to the numeric Django ID of the existing designated account and restart Django. An empty value denies access. Find the ID in Django Admin or use the one-time setup command in [Development](docs/DEVELOPMENT.md#developer-access). View the dashboard at /developer/.

## Verification and references

- [Development and manual acceptance](docs/DEVELOPMENT.md)
- [API contract](docs/API.md)
- [Phase results](docs/PROGRESS.md)
- [P03 AI context screenshots from synthetic Chrome fixtures](docs/p03-screenshots/)
- [P01 interface screenshots from synthetic Chrome fixtures](docs/p01-screenshots/)
- [P02 Raw transfer screenshots from synthetic Chrome fixtures](docs/p02-screenshots/)
- [Independent extraction prototype](prototype/README.md)
