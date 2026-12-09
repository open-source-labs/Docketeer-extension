# 0005. Run one persistent service and target the local Docker Engine

**Accepted for Docketeer 21 · retrospective · 2026-11-27**

Docketeer packages one long-lived Node.js service. The React UI calls it through the Desktop SDK, and the service uses the local Engine API directly. Scans can start isolated temporary jobs. Monitoring, alerts, and storage run within the application.

The legacy Compose audit counted eight distinct service image references across four configurations. A single published Docketeer 20 production installation ran seven persistent containers. Docketeer 21 ships one production application image per platform and reuses it for temporary scan jobs. The consolidated architecture reduced the cold AMD64 compressed layer payload from 655.05 MB to 82.96 MB. The packaged extension supports local workloads. Remote Engine administration and the [former Grafana dashboards](0004-native-metrics-dashboard.md) are outside its scope.

The backend now owns Engine API negotiation, request cancellation, and target validation. Release qualification exercises those responsibilities against a real local Engine. [Measured impact](../Modernization.md#measured-impact) · [Release scope](../changelogs/docketeer21notes.md) · [Release qualification](../Packaging.md#release-archive-qualification)
