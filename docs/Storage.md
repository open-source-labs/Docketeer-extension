# SQLite operation and recovery

A fresh project receives its own volume at `/var/lib/docketeer`. Startup opens both databases on a dedicated worker before accepting requests. `history.sqlite` holds explicit saves. `monitoring.sqlite` holds bounded sampled history, which can expire under retention and space limits. The directory uses mode 0700 and database files use 0600. Keep a single backend writer per installation.

History uses application ID 1146376777 and schema version 2. Opening an empty database creates the schema inside a transaction. Opening a version 1 database adds the summary table without scanning the saved reports. Unsupported identities and newer schema versions fail closed. History uses WAL, full synchronous writes, bounded admission and a checkpoint size guard. Monitoring uses application ID 1146375501, schema version 2, its own page limit and transactional schema maintenance. Future schema revisions must verify the starting ID/version, preserve acknowledged records, and advance the version in the same transaction as the changes.

The scan comparison page reads compact summaries from a bounded index range. New scans save their summary and full report in one transaction. The worker extracts summaries for older reports on the requested page as needed. Full reports retain their exact saved payload. The index returns its continuation in `more` and the chart in `next`. [Scan-history benchmark](Modernization.md#measured-impact)

## Make and verify a backup

1. Stop the modern backend cleanly. Verify exit code zero, no other writers, and no outstanding job receipts in the private `scan-jobs` directory. If receipt recovery is pending, restart the original installation and let it finish before moving the data. Keep the original volume intact.
2. Mount the stopped source volume read-only in a trusted environment under its owning UID. Create new, owner-only (0700) writable staging and backup directories. Copy both database files and all present SQLite companions (`-wal`, `-shm` and `-journal`) from the stopped volume into staging, preserving their basenames and private modes. Use regular files owned by the application UID. Open only the staged copies with the utility. SQLite can need writable staging to initialize missing WAL companions even on a read-only database connection. [SQLite WAL and read-only databases](https://sqlite.org/wal.html#read_only_databases)

   ```sh
   python3 tools/sqlite/copy_store.py /staging/history.sqlite /backup/history.sqlite
   python3 tools/sqlite/copy_store.py /staging/monitoring.sqlite /backup/monitoring.sqlite
   ```

   The utility opens the source through SQLite so committed WAL data is included. It checks the file identity and schema version, performs an integrity check on the copy and publishes only to a new destination basename with no existing companion files. Keep the two completed backups together and private. Preserve the originals if either copy fails.
3. Restore both copies into a **new, empty** volume prepared with the same UID and private directory mode. Use the same two commands with the backup directory as source and the fresh directory as destination. Start a separate matching modern installation, reopen a known snapshot and scan, and verify monitored series and time ranges. Keep the original stopped volume until this check succeeds.

## Moving from Docketeer 20.0.0

Docketeer 21 starts a fresh SQLite store. Legacy MongoDB scan reports, PostgreSQL snapshots, Prometheus history and Grafana data stay in their original formats and are not imported.

Before replacing 20.0.0, pause writes and save the old image reference, deployment configuration and verified backups outside the extension project. Use `mongodump` for the Docketeer database on the configured MongoDB instance and `pg_dump` for the Docketeer PostgreSQL database. Back up Prometheus and Grafana separately if you need their data. Restore the backups to an isolated 20.0.0 installation and open a known scan and snapshot before proceeding.

For rollback, back up the 21 SQLite volume first. Reinstall the original release and restore the legacy backups into its corresponding services. Use the new SQLite backup if you later return to 21. Docker Desktop removal can delete extension-managed volumes, so keep both generations' backups outside the project.

A local Docker Desktop 4.100.1 rehearsal used an isolated extension identity, the published 20.0.0 backend, and an AMD64 21.0.0 production build. In this setup, 21 opened with empty history, a new saved scan survived a guest restart, and reinstalling 20 and restoring its independent database backups reproduced both legacy scans and both snapshots. The rehearsal used synthetic data. Upgrade through the Marketplace and restart of the full Docker Desktop application remain separate checks.

A native AMD64 Linux Compose rehearsal preserved a modern snapshot through image replacement and restart. Explicit removal of the fixture volume produced a fresh store on reinstall.
