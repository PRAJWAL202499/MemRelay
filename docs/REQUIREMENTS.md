# MemRelay requirements

The local baseline follows [AGENTS.md](../AGENTS.md) and the [revised specification](MemRelay_V2_Revised_Specification.pdf). The user builds and verifies the baseline. Teammate presentation work is optional.

| Area | Required behavior |
| --- | --- |
| Account | Use Django registration and sign-in, then approve a short-lived extension request. Website logout revokes the related extension session. |
| Extraction | Extract only on explicit request. Preserve the readable active branch, message order, site IDs and scroll position where supported. Explain partial coverage. |
| Data | Redact recognized secrets in Chrome before temporary storage or transport. Keep historical records in SQLite. Store new approved contexts and outcomes. |
| Controls | Cancel extraction from the panel and manage the floating button in website account settings. |
| Transfer | Prepare Raw locally or request Detailed, Balanced or Minimal context. Review and edit before copying or inserting into a composer. Send manually on the destination site. |
| History | View, copy, download or delete owned contexts on the website. Show actual insertion, copy and failure outcomes. |
| Developer | Authorize one configured account and display measured aggregate data and system status. Keep private conversation text and credentials out of the dashboard. |

The release target is a local PowerShell setup with an unpacked Manifest V3 extension. See the [API contract](API.md) and [production acceptance steps](DEVELOPMENT.md#manual-acceptance-on-signed-in-ai-sites).
