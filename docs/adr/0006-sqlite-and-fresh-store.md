# 0006. Store Docketeer 21 data in SQLite and start fresh on upgrade

**Accepted for Docketeer 21 · retrospective · 2026-11-27**

Docketeer needs local persistence for both explicit saves and expiring monitoring data. A dedicated worker owns two SQLite databases on one volume. This removes the need to operate separate database services and lets monitoring retention run independently of saved scan history.

During development, Docketeer had already [moved saved scans and configuration exports from MongoDB to PostgreSQL](0001-postgresql-for-saved-history.md). Published Docketeer 20 still used MongoDB for saved scans and PostgreSQL for snapshots.

Docketeer 21 starts with an empty store. Retaining the legacy services would preserve their operational cost. Automatic import would require translating MongoDB scans, PostgreSQL snapshots, and monitoring data with different formats and retention rules. Operators who need earlier records must preserve and verify independent backups before replacement and use the earlier installation to read them.

A disposable upgrade rehearsal recovered both legacy scans and snapshots after rollback. Marketplace upgrade qualification remains a release gate. [Storage and recovery](../Storage.md)
