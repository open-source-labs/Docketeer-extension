# SQLite operation and recovery

A fresh project receives its own volume at `/var/lib/docketeer`. Startup opens both databases on a dedicated worker before accepting requests. `history.sqlite` holds explicit saves. `monitoring.sqlite` holds bounded sampled history, which can expire under retention and space limits. The directory uses mode 0700 and database files use 0600. Keep a single backend writer per installation.

Saved reports and their summaries are written in one transaction. Docketeer uses SQLite’s write-ahead log (WAL), so copying only the database files can miss recent writes.

## Make and verify a backup

1. Stop the Docketeer backend cleanly. Verify exit code zero, no other writers, and no outstanding job receipts in the private `scan-jobs` directory. If receipt recovery is pending, restart the original installation and let it finish before moving the data. Keep the original volume intact.
2. Mount the stopped source volume read-only in a trusted environment under its owning UID. Create new, owner-only (0700) writable staging and backup directories. Copy both database files and all present SQLite companions (`-wal`, `-shm` and `-journal`) from the stopped volume into staging, preserving their basenames and private modes. Use regular files owned by the application UID. Open only the staged copies with the utility. SQLite can need writable staging to initialize missing WAL companions even on a read-only database connection. [SQLite WAL and read-only databases](https://sqlite.org/wal.html#read_only_databases)

   ```sh
   python3 tools/sqlite/copy_store.py /staging/history.sqlite /backup/history.sqlite
   python3 tools/sqlite/copy_store.py /staging/monitoring.sqlite /backup/monitoring.sqlite
   ```

   The utility opens the source through SQLite so committed WAL data is included. It checks the file identity and schema version, performs an integrity check on the copy and publishes only to a new destination basename with no existing companion files. Keep the two completed backups together and private. Preserve the originals if either copy fails.
3. Restore both copies into a **new, empty** volume prepared with the same UID and private directory mode. Use the same two commands with the backup directory as source and the fresh directory as destination. Start a separate installation of the same version, reopen a known snapshot and scan, and verify monitored series and time ranges. Keep the original stopped volume until this check succeeds.

## Moving from Docketeer 20.0.0

Docketeer 21 starts a fresh SQLite store. Legacy MongoDB scan reports, PostgreSQL snapshots, Prometheus history and Grafana data stay in their original formats and are not imported.

Before replacing 20.0.0, pause writes and save the old image reference, deployment configuration and verified backups outside the extension project. Use `mongodump` for the Docketeer database on the configured MongoDB instance and `pg_dump` for the Docketeer PostgreSQL database. Back up Prometheus and Grafana separately if you need their data. Restore the backups to an isolated 20.0.0 installation and open a known scan and snapshot before proceeding.

For rollback, back up the 21 SQLite volume first. Reinstall the original release and restore the legacy backups into its corresponding services. Use the new SQLite backup if you later return to 21. Docker Desktop removal can delete extension-managed volumes, so keep both generations' backups outside the project.
