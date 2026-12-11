# What changed in Docketeer 21

Docketeer 21 runs one persistent service. Its Node.js backend talks directly to the local Docker Engine and stores saved scans, snapshots and monitoring history in SQLite. The React dashboard replaces embedded Grafana panels with built-in charts and tables.

**Back up your data before updating.** Docketeer 21 starts with empty history. [Moving from Docketeer 20](Storage.md#moving-from-docketeer-2000)

## Measured impact

These measurements compare Docketeer 20.0.0 with Docketeer 21. Image and runtime measurements use the published 20.0.0 image. Dependency and JavaScript counts use a rebuild of the 20 source. MB and GB are decimal.

| Measure | Docketeer 20 | Docketeer 21 |
|---|---:|---:|
| Persistent containers | 7 | 1 |
| Compressed AMD64 image layers | 655.05 MB | 82.96 MB |
| Median idle service memory | 767.44 MB | 27.66 MB |
| Required local vulnerability database | 1.123 GB | 0 B |
| Grype package–vulnerability matches | 617 | 49 |
| Production npm dependencies across the UI and backend | 33 | 4 |
| Production npm lockfile entries | 295 | 8 |
| Cold Containers JavaScript (gzip level 6) | 396,466 B | 85,679 B |

**Image scans.** Grype 0.122.1 reported **92% fewer matches** in the AMD64 extension image using the same December 10, 2026 advisory database. The comparison excludes separate services. Grype warned that coverage of Alpine 3.16 in Docketeer 20 may be incomplete. One advisory can match multiple packages.

**Memory.** Each stack ran in a fresh two-vCPU Linux VM with 4 GiB of RAM. The median covers 16 samples at five-second intervals. The older stack ran ARM64 backend executables under emulation and used an external MongoDB instance excluded from the total.

### Page readiness

Each page loaded three items in standalone Chrome. Timing ended when all three names appeared and their controls were enabled. Each version had 20 cold and 20 repeat visits per page after two warm-ups. The inventory responded immediately, so these figures exclude Engine latency and Docker Desktop startup.

| Page and visit | Docketeer 20 median / p95 | Docketeer 21 median / p95 | Change in median / p95 |
|---|---:|---:|---:|
| Images, cold | 303 / 510 ms | 147 / 230 ms | -51.3% / -54.9% |
| Images, repeat | 130 / 478 ms | 73 / 188 ms | -43.8% / -60.7% |
| Containers, cold | 292 / 559 ms | 150 / 264 ms | -48.7% / -52.8% |
| Containers, repeat | 222 / 337 ms | 58 / 90 ms | -73.7% / -73.2% |

## Live container metrics

Newly visible cards get priority. Memory appears after the first reading. CPU needs two samples from the same container run. Cards that stay in view keep their readings during a refresh. A failed read clears the affected card, and hiding the page stops polling.

With six visible containers in Docker Desktop, the median wait for memory fell from 2,631 to 51 ms and the wait for CPU fell from 2,631 to 1,113 ms when switching to one-shot sampling. This comparison measures the two sampling methods within Docketeer 21.

## Reading scan results

Docketeer discovers packages locally and sends package names, versions and ecosystems to Google OSV with your consent. Check the coverage summary for skipped packages. Standalone binaries can go undetected. Fresh matches require internet access.

Docketeer uses the publisher’s severity when available. Otherwise it uses the highest supported CVSS score. A zero score appears as **Negligible**. A finding without a supported rating appears as **Unknown**. Saved scans retain their original ratings.

The results table displays 100 findings at a time. Search in Docketeer to check the entire result. Browser Find sees only the rows already displayed.

[Architecture decisions](adr/) · [Release notes](changelogs/docketeer21notes.md)
