# Backing up and restoring Docketeer

Each project has its own volume at `/var/lib/docketeer`. What you need to back up depends on which version you’re running. If you’re upgrading from Docketeer 20, [start with the upgrade instructions](#moving-from-docketeer-2000).

Docketeer 21 keeps two databases in the volume.

| File | What it stores | How long it lasts |
|---|---|---|
| `history.sqlite` | Scans and snapshots you save | No automatic expiration. Keep an eye on free space. |
| `monitoring.sqlite` | Container readings and hourly summaries | Up to one day for raw readings and 30 days for summaries. Older data can expire sooner as the database approaches its 56 MiB limit. |

A dedicated worker opens both databases before the backend accepts requests. Run only one backend writer per installation. Keep the directory at mode 0700 and the files at 0600.

**Copying the two database files alone can miss recent saves.** Docketeer saves each report and its summary in one transaction. SQLite may still hold that transaction in its write-ahead log (WAL).

## Make and verify a backup

1. **Stop Docketeer cleanly.** Check that the backend exited with code zero, no other process is writing to the volume and the private `scan-jobs` directory has no pending receipts. If any remain, restart the original installation, let recovery finish and stop it again. Keep the original volume intact.

2. **Make a working copy.** In a trusted environment, mount the stopped volume read-only using the application’s UID. Create separate writable staging and backup directories with mode 0700. Copy both databases and any accompanying `-wal`, `-shm` and `-journal` files into staging. Keep their names and permissions. Use regular files owned by the application UID.

3. **Back up the staged files.** Run the utility only on the working copy. [SQLite may need to create WAL files](https://sqlite.org/wal.html#read_only_databases) even when it opens a database for reading.

   ```sh
   python3 tools/sqlite/copy_store.py /staging/history.sqlite /backup/history.sqlite
   python3 tools/sqlite/copy_store.py /staging/monitoring.sqlite /backup/monitoring.sqlite
   ```

   The utility includes committed WAL data, checks the database identity and schema version, and verifies the copy’s integrity. It refuses to overwrite an existing database or its companion files. Keep the backups together and private. If either command fails, preserve the originals.

4. **Test the restore.** Prepare a new, empty volume with the same UID and directory permissions. Run both commands again using the backup directory as the source and the new volume as the destination. Start a separate installation of the same version. Open a familiar snapshot and scan, then check that the charts cover the time ranges you expect. Keep the original volume until these checks pass.

## Moving from Docketeer 20.0.0

Docketeer 21 starts with empty databases. It won’t import your scans, snapshots, Prometheus history or Grafana dashboards. **Keep backups outside the extension project.** Docker Desktop can delete extension volumes during removal.

Before you update, pause writes and save the 20.0.0 image reference and deployment configuration.

- Export scans with `mongodump` and PostgreSQL snapshots with `pg_dump`. If someone else manages either database, ask them for an export.
- Back up Prometheus and Grafana separately if you want to keep their data.
- Restore the backups to an isolated 20.0.0 installation. Open a scan and a snapshot you recognize before updating.

If you need to roll back, back up the Docketeer 21 volume first. Reinstall the original release and restore each backup to its original service. Keep the SQLite backup for when you return to Docketeer 21.
