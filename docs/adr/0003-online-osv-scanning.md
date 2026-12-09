# 0003. Discover image packages locally and match advisories through OSV

**Accepted for Docketeer 21 · retrospective · 2026-11-27**

The bundled Grype scanner required Docketeer to download, store, and refresh a local vulnerability database. Docketeer 21 runs OSV-Scanner package discovery in a temporary network-isolated job using the application image. With the user’s consent, the backend sends the discovered package coordinates to Google OSV for advisory matching.

This removes the mandatory local database, measured at 1.123 GB in the earlier stack. Fresh matches depend on OSV availability and can disclose private package names. The UI reports scan coverage because discovery can miss standalone binaries. Grype still has a separate role in independently auditing release images. [Runtime measurements and scan coverage](../Modernization.md#idle-memory-page-readiness-and-scanning)
