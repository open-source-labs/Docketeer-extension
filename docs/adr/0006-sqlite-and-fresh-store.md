# 0006. Store Docketeer 21 data in SQLite and start fresh on upgrade

A dedicated worker manages two SQLite databases on one volume. Separate files let Docketeer expire monitoring samples without deleting saved scans or snapshots.

Docketeer 20 stored scans in MongoDB and snapshots in PostgreSQL. Docketeer 21 starts with empty databases and does not import those records. Back up the earlier installation before updating. [Backup and recovery](../Storage.md)
