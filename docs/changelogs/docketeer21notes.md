# Docketeer 21.0.0 release notes

**Back up your data before you click Update.** Docketeer 21 starts with empty history. It won’t import earlier scans, snapshots, metrics, dashboards, alert rules or configuration. Store your backups outside the extension and test that you can restore them. Keep your previous installation available if you still need to read those records. [Backup and recovery guide](../Storage.md)

## What changed

- **One service instead of seven.** Docketeer connects directly to your local Docker Engine and saves scans, snapshots and monitoring history in SQLite. The backend and temporary scan workers use the same Distroless image.
- **Built-in monitoring.** The Metrics page replaces the embedded Grafana dashboards. View CPU and memory readings, switch between charts and tables, and save snapshots to compare later. When you scroll the Containers page, newly visible cards get priority for their first reading.
- **Online vulnerability scans.** Docketeer replaces Grype with local package discovery and online advisory matching. With your consent, it sends detected package names, ecosystems, and versions to Google OSV. Fresh matches require internet access. Check the coverage shown with each result because discovery can miss standalone binaries.
- **Compare saved scans.** Save the whole batch in one click. Open a scan later or pick two to see which findings appeared or disappeared. Docketeer compares an image only when both scans have complete results for it.

## Workflow changes

- Open **Containers** to start a local image. If you publish a TCP port, Docketeer binds it to the loopback address (127.0.0.1). Docketeer uses the mounted local Engine.
- Open **Networks** to see which containers belong to each network or to prune unused networks. To connect or disconnect a running container, choose **Manage networks** on its card. Use Docker Desktop or the Docker CLI to create or remove individual networks. Docketeer 21 no longer includes the network diagram.
- Docketeer 21 no longer includes the [Kubernetes monitoring preview](../Modernization.md#kubernetes-monitoring).
- In **Configurations**, you can view and export the built-in alert rules. The built-in rules replace the Prometheus editor.
- Docketeer follows your system theme.
- **Process logs** shows 100 matches at a time. Search and selection work across all matches, including those you haven’t loaded on screen. The CSV includes every selected match.

[Performance and footprint](../Modernization.md#measured-impact)
