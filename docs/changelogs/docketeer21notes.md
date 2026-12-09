# Docketeer 21.0.0 release notes

**Docketeer 21 starts with empty history. Before clicking Update, back up anything you want to keep.** Save backups outside the extension and verify that you can restore them. Version 21 does not import earlier scans, snapshots, metrics, dashboards, alert rules, or configuration. Keep your earlier installation available if you still need it to read those records. [Backup and recovery guide](../Storage.md)

## What changed

- **Smaller installation.** Docketeer 21 runs one persistent service on a Distroless image. It connects directly to the local Docker Engine and stores saved scans, snapshots, and monitoring history in SQLite. The extension no longer needs separate database or monitoring services.
- **Built-in monitoring.** The Metrics page replaces the embedded Grafana dashboards. View CPU and memory readings, switch between charts and tables, and save snapshots to compare later. When you scroll the Containers page, newly visible cards get priority for their first reading.
- **Online vulnerability scans.** Docketeer replaces Grype with local package discovery and online advisory matching. With your consent, it sends detected package names, ecosystems, and versions to Google OSV. Fresh matches require internet access. Check the coverage shown with each result because discovery can miss standalone binaries.
- **Saved scan comparisons.** Save a full scan batch in one click. Reopen a saved scan or select two records to see which findings appeared or cleared. Incomplete image pairs are excluded from that comparison.

With three fixture items in standalone Chrome, median time to usable controls on cached visits fell from 130 to 73 ms on Images and from 222 to 58 ms on Containers compared with Docketeer 20. [Performance measurements](../Modernization.md#idle-memory-page-readiness-and-scanning)
