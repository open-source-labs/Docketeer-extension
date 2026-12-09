# 0008. Keep React and load UI work when the interaction needs it

**Accepted · retrospective · 2026-12-08**

A Preact alias experiment produced smaller bundles and rendered both landing pages in Chrome. React was still installed and the tests still used React, leaving production dependency savings and compatibility unresolved. For an infrequently maintained extension, keeping one tested renderer has value. Docketeer keeps React and renders each route as soon as its chunk loads. With React, cached median time to usable Images controls fell from 340 to 55 ms. [Route and dialog measurements](../Modernization.md#route-readiness-and-image-result-dialogs)

The same principle applies to scans. Opening history starts the data request alongside the view import. Dialogs establish keyboard focus promptly. Large tables render findings in groups of 100 while application search covers the full result. A comparison reuses the last pair’s indexes until the dialog closes. These choices trade some initial code or retained memory for faster interaction. Browser Find covers only rendered rows. [Saved history](../Modernization.md#saved-online-scan-history) · [Comparison measurements](../Modernization.md#changing-one-side-of-a-saved-scan-comparison) · [Large tables](../Modernization.md#large-vulnerability-findings-tables)

Rendering in batches does not change the save boundary. One **Save scan** click persists the complete batch. The alternative SQLite projection increased median confirmation time for all three tested workloads. [Full-batch save benchmark](../Modernization.md#saving-complete-scan-batches)
