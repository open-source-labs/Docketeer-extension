# 0001. Move saved scans and configuration exports from MongoDB to PostgreSQL

**Superseded by [the Docketeer 21 SQLite decision](0006-sqlite-and-fresh-store.md) · retrospective · 2026-11-25**

PostgreSQL already stored snapshots. Docketeer moved saved scan batches and Prometheus configuration exports into a private schema in that same local database, removing the backend’s external MongoDB connection and Mongoose dependency. Using JSONB preserved the document-shaped payloads. Existing MongoDB records required a separate archive and transfer step.

This was an intermediate development architecture. The [storage and recovery guide](../Storage.md) describes the upgrade from published Docketeer 20 to 21.
