# MemRelay database

The local data file is `backend/db.sqlite3`. Django's auth, content type, token and session tables share it with the application tables. Model definitions and migrations are the schema source.

| Entity | Important fields and relationships |
| --- | --- |
| Django User | Username, optional email, hashed password, join date, active and staff flags. A DRF token belongs to one user. |
| Conversation | Owner foreign key, platform, source chat ID, title, capture method and timestamps. The combination of owner, platform and source chat ID is unique. |
| Message | Conversation foreign key, source message ID, position, role, content, completion flag and update timestamp. The combination of conversation and source message ID is unique. Reads sort by position and then by database ID. |
| Summary | Conversation foreign key, mode, approved Markdown, destination, estimated tokens and creation time. On-demand records also store an operation UUID, title snapshot, extracted message count and coverage. |
| TransferHistory | Summary foreign key, destination, reported outcome and attempt time. An on-demand operation has one outcome record. A retry can update a failed outcome. Historical summaries can have multiple outcomes. |
| ExtensionHandoff | Verifier challenge, expiration, website session binding and single-use redemption flag. |
| ExtensionSession | Owner, credential digest, approving website session key and expiration. |
| ExtensionPreference | Owner and floating button visibility. |
| AIRequestLog | Owner and optional conversation foreign key, model, status, error code, duration, nullable reported input and output counts and creation time. Stores request metadata. |

Deleting a conversation removes its messages, summaries and transfer outcomes. Usage logs keep their owner and lose their conversation link. Deleting a user also deletes their token and usage logs. Keeping an older chat's record separate from a new one relies on the owner and source identity constraints. `migrate` initializes the schema and the test suite uses a disposable database.

On-demand operations create a conversation metadata row when needed. Raw finalization also upserts the extracted, redacted messages using each conversation's source message ID and saves the approved context independently. AI generation does not write source message rows. Deleting a saved context also deletes its transfer outcomes.
