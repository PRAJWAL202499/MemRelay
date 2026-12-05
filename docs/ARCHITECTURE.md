# MemRelay architecture

One Django process serves the local website and DRF API over loopback. Django Templates, CSS and vanilla JavaScript render the website. Chrome runs the unpacked Manifest V3 extension. Django's ORM uses one SQLite database.

| Entry point | Request flow |
| --- | --- |
| Website | Browser form and session cookie → Django view → owner-scoped ORM query → template or UTF-8 download. |
| Extension connection | Chrome starts a bound request → Django sign-in and explicit approval → Chrome exchanges its proof for a revocable credential. |
| Extraction | User selects Extract conversation → prototype engine reads the selected branch → content script redacts recognized secrets → service worker holds the sanitized transcript in Chrome session storage. |
| Transfer | Chrome prepares Raw locally or requests AI generation → panel reviews and edits → clipboard or destination composer receives the approved text → Django saves the approved text and actual outcome. |
| Developer | Designated account's Django session → developer dashboard view → aggregate counts and measured results from SQLite. |

`content/on-demand.js` connects the extractor to Chrome. `build_handover()` estimates size, chunks when needed, validates provider responses and builds Markdown. `usage_context()` computes dashboard counts from stored rows. [Function walkthrough](DEVELOPMENT.md#backend-and-data-flow)

The extension uses local HTTP for Django. A hosted setup needs an HTTPS origin, corresponding extension configuration and persistent storage for SQLite.
