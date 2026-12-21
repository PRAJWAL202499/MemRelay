# MemRelay V2

MemRelay is a local-first web app and Chrome extension for continuing an AI conversation across ChatGPT, Claude, and Gemini. It extracts the conversation you have open, prepares an editable handover, and copies it or inserts it into a new chat. You review the draft and send it yourself.

## What you can do

| Feature | What it does |
| --- | --- |
| Extract a conversation | Reads the active conversation when you ask. The sidebar shows message counts and warns when it can only recover part of the thread. |
| Prepare Raw context | Formats the extracted transcript without an AI provider. |
| Generate context | Uses a configured provider to produce a Detailed, Balanced, or Minimal handover. Detailed retains more context, Balanced condenses it, and Minimal keeps the essentials. |
| Review and transfer | Edit the draft, choose a destination, and insert it into the composer or copy it to the clipboard. |
| Reuse saved context | Open Context history to view, copy, download as TXT or Markdown, or delete an approved handover. Reusing saved text requires no provider call. |
| Review activity | Open Conversations for the original redacted messages and Transfers for clipboard and insertion outcomes. |
| Manage the instance | The designated administrator can manage users, inspect usage and outcomes, check database health, and test and activate provider settings. |

## Requirements and Windows setup

Use Python 3.13, PowerShell, and Chrome 127 or later. Node.js is needed for the JavaScript tests. An OpenAI-compatible API key is optional and is only needed for AI generation.

Run from the repository root. Reuse the virtual environment if it already exists.

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
.\.venv\Scripts\python.exe backend/manage.py migrate
.\.venv\Scripts\python.exe backend/manage.py check
.\.venv\Scripts\python.exe backend/manage.py runserver 127.0.0.1:8000
```

Open [MemRelay](http://127.0.0.1:8000/) and create an account. The web server and worker share one SQLite database. Keep the local database, `.env`, and credentials out of Git.

For Detailed, Balanced, or Minimal, configure a provider as described below, then start the worker in a second PowerShell window from the repository root.

```powershell
.\.venv\Scripts\python.exe backend/manage.py run_generation_worker
```

## Load the extension and make a transfer

1. Open `chrome://extensions`, turn on **Developer mode**, and choose **Load unpacked**. Select the repository's `extension-p01` directory. The MemRelay card should show version **0.9.0**. Disable older MemRelay builds and refresh any open ChatGPT, Claude, or Gemini tabs.
2. Pin MemRelay and click its icon. If onboarding opens, sign in or create an account, then click **Connect extension** on the website.
3. Open a conversation on a supported site. Open the MemRelay side panel from the toolbar icon or floating shortcut. Choose a destination and click **Extract conversation**.
4. Review the extraction coverage and acknowledge partial results if prompted. Choose **Raw** and click **Prepare raw context**, or select an AI mode and click **Generate context**.
5. Review the draft and edit it if needed. Click **Continue with [destination]** to insert it into the composer, or **Copy context** to use the clipboard. Confirm the destination draft before sending it.
6. Open the [dashboard](http://127.0.0.1:8000/dashboard/) to find your saved context, conversation, and transfer result.

If a destination composer cannot be reached, use the approved context from the clipboard or Context history.

## Configure AI and administration

For environment-based AI setup, set `MEMRELAY_AI_BASE_URL`, `MEMRELAY_AI_MODEL`, and `MEMRELAY_AI_API_KEY` in the root `.env`. Use the provider's API base URL (often ending in `/v1`) and a model that supports text responses through Chat Completions. Optional settings in [`.env.example`](.env.example) control the timeout, context window, and output budget. Restart the server and worker after changing environment settings.

To enable the administration portal, create a Django superuser and look up its numeric ID. Replace the placeholder username in the command with the one you created.

```powershell
.\.venv\Scripts\python.exe backend/manage.py createsuperuser
.\.venv\Scripts\python.exe backend/manage.py shell -c "from django.contrib.auth import get_user_model; print(get_user_model().objects.get(username='REPLACE_WITH_OWNER_USERNAME').pk)"
.\.venv\Scripts\python.exe -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Set `MEMRELAY_DEVELOPER_USER_ID` to that ID in `.env`. Set `MEMRELAY_AI_ENCRYPTION_KEY` to the generated key if you will store provider credentials through the portal, and keep a secure copy separate from SQLite. Restart Django and sign in at [Administration](http://127.0.0.1:8000/admin/). In **AI configuration**, enter the provider settings, select **Test connection**, then **Save and activate** after a successful test. A failed test leaves the current configuration active.

## Architecture and data flow

The project uses Django and Django REST Framework, SQLite, Django templates, vanilla JavaScript, and a Chrome Manifest V3 extension.

| Location | Responsibility |
| --- | --- |
| [`extension-p01/`](extension-p01/) | Onboarding, platform adapters, extraction, local redaction, draft review, and composer insertion. |
| [`backend/accounts/`](backend/accounts/) | Website authentication and extension authorization. |
| [`backend/conversations/`](backend/conversations/) | Owner-scoped conversations and messages. |
| [`backend/summaries/`](backend/summaries/) and [`backend/ai_engine/`](backend/ai_engine/) | Draft generation jobs, long-transcript chunking, provider requests, and saved context. |
| [`backend/transfers/`](backend/transfers/) and [`backend/website/`](backend/website/) | Transfer results, account pages, and saved-content views and downloads. |
| [`backend/dev_dashboard/`](backend/dev_dashboard/) | Administration, provider configuration, usage and error reporting, and health checks. |
| [`prototype/`](prototype/) | Independent extraction experiments and fixture tests. |

The extension authorizes through the website, reads the visible conversation on the supported AI site, and redacts recognized secret patterns locally. Raw is prepared in the browser. An AI mode queues a Django generation job, and the worker sends the redacted transcript or its chunks to the configured provider. The sidebar polls for the result, so the worker can continue after the sidebar closes. Confirming Copy or Continue saves the redacted original and approved context, and records the transfer outcome.

Extension routes are under `/api/extension/`, including authorization, generation jobs, and history. Django exposes account, conversation, summary, and transfer routes under `/api/` and renders user pages separately. See [Django's URL configuration](backend/config/urls.py) for the route map.

## Privacy and limitations

- Review extracted text before approving a transfer. Pattern-based redaction can miss secrets. AI modes send redacted data to the configured external provider.
- Extraction depends on each site's page structure and loaded messages. Site changes and partially loaded threads can reduce coverage.
- Temporary generation transcripts and notes are cleared when generation completes or expire after 48 hours. Approved contexts and conversations are kept in the account until deleted. Deleting a context removes its associated transfers. Deleting a conversation also removes its messages, contexts, transfers, and temporary generation data.
- The administration dashboard shows operational data and aggregate usage. Provider credentials stay on the server. The extension leaves sending to the user.

## Tests and manual acceptance

Run the backend checks and tests from the repository root.

```powershell
Push-Location backend
..\.venv\Scripts\python.exe manage.py check
..\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
..\.venv\Scripts\python.exe manage.py test --noinput
Pop-Location
```

For the JavaScript and browser fixture suites, install Playwright locally and have Chrome installed. Browser tests use disposable profiles, synthetic AI pages, and a fixture provider where applicable.

```powershell
npm install --prefix .fixture-deps --no-save playwright
$env:NODE_PATH = Join-Path (Get-Location) '.fixture-deps/node_modules'
node --test extension-p01/tests/lifecycle.test.cjs extension-p01/tests/raw.test.cjs extension-p01/tests/long-extraction.test.cjs prototype/tests/extractor.test.cjs prototype/tests/coverage.test.cjs
node --test backend/dev_dashboard/browser.test.cjs backend/website/browser.test.cjs extension-p01/tests/browser.test.cjs
```

For a live check, link the extension, extract a test conversation, and transfer Raw text to a second platform. Confirm the text appears as an unsent draft and the website records the result. Download the saved context in both formats. With the worker running and a test provider configured, repeat the transfer in an AI mode and confirm that the saved context matches the approved draft.
