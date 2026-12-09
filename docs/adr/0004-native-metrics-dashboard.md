# 0004. Replace embedded Grafana panels with Docketeer’s Metrics dashboard

**Accepted for Docketeer 21 · retrospective · 2026-11-27**

Docketeer replaced its embedded Grafana panels with a Metrics view in the extension. Users can chart recent local resource readings, inspect container history and save snapshots. Keeping Grafana would have preserved custom dashboards but required maintaining a separate service, its data sources and its credentials. Docketeer now owns the charts and the collection and retention of the readings they display.

The native dashboard passed qualification on November 26 and became the sole monitoring path the following day. Docketeer 21 starts fresh. Operators who need existing Grafana dashboards or alert rules must retain access to their earlier installation. [Release scope](../changelogs/docketeer21notes.md) · [Storage and recovery](../Storage.md)
