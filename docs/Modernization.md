# What changed in Docketeer 21

Docketeer 21 runs one service instead of seven. The Node.js backend talks directly to your local Docker Engine and saves scans, snapshots and monitoring history in SQLite. You can now explore your metrics in built-in charts and tables without running Grafana.

**Back up your data before updating.** Docketeer 21 starts with empty history. [Moving from Docketeer 20](Storage.md#moving-from-docketeer-2000)

## Measured impact

We compared Docketeer 21 with the published Docketeer 20.0.0 stack. Image sizes count shared layers once across all services. We rebuilt the Docketeer 20 UI from source to measure JavaScript size and used the source manifests and lockfiles to count dependencies. MB and GB are decimal.

| Measure | Docketeer 20 | Docketeer 21 |
|---|---:|---:|
| Persistent containers | 7 | 1 |
| Compressed AMD64 layers across all services | 655.05 MB | 83.01 MB |
| Median idle service memory | 780.30 MB | 27.12 MB |
| Required local vulnerability database | 1.123 GB | 0 B |
| Grype package–vulnerability matches | 643 | 57 |
| Production npm dependencies across the UI and backend | 33 | 4 |
| Production npm lockfile entries | 295 | 8 |
| Cold Containers JavaScript (gzip level 6) | 396,466 B | 85,440 B |

**Build time.** The median of three backend and UI source builds was 150.9 → 13.5 seconds cold and 63.5 → 5.0 seconds warm. Cold runs included fresh dependency installs with install scripts disabled. Warm runs reused installed dependencies. Both ran on Linux AMD64 with two CPUs and 4 GiB of memory, using Node 18 for Docketeer 20 and Node 26 for Docketeer 21. These are source build times and exclude Docker image assembly.

**Image scans.** Grype 0.122.1 found **91% fewer vulnerability matches** in Docketeer 21. We scanned both AMD64 extension images against the same advisory database and excluded separate services. A single advisory can match several packages. Grype also warned that its coverage of Alpine 3.16 in Docketeer 20 may be incomplete.

The latest release checks with Grype 0.124.0 found 56 matches in each Docketeer 21 image, AMD64 and ARM64.

**Memory.** Each stack ran in a fresh two-vCPU Linux VM with 4 GiB of RAM. The median covers 16 samples at five-second intervals. The older stack ran ARM64 backend executables under emulation and used an external MongoDB instance excluded from the total.

### Page readiness

We timed both versions in standalone Chrome with three items per page. We calculated percentages before rounding times to milliseconds. Timing ended when all three names appeared and their controls were enabled. Each version had 20 cold and 20 repeat visits per page after two warm-ups. The inventory responded immediately, so these figures exclude Engine latency and Docker Desktop startup.

| Page and visit | Docketeer 20 median / p95 | Docketeer 21 median / p95 | Change in median / p95 |
|---|---:|---:|---:|
| Images, cold | 360 / 553 ms | 193 / 256 ms | -46.4% / -53.7% |
| Images, repeat | 145 / 291 ms | 94 / 134 ms | -35.3% / -53.8% |
| Containers, cold | 398 / 656 ms | 179 / 260 ms | -55.0% / -60.3% |
| Containers, repeat | 198 / 333 ms | 78 / 198 ms | -60.6% / -40.6% |

## Live container metrics

As you scroll, Docketeer checks the containers that just came into view first. Memory appears after one reading. CPU takes a little longer because Docketeer needs two readings from the same container run. Cards already on screen keep their values while they refresh. If a read fails, Docketeer clears that card’s readings. Polling stops when you hide the page.

We compared two ways of collecting metrics in Docketeer 21 with six containers visible in Docker Desktop. Switching to one-shot sampling cut the median wait for memory readings from 2,631 ms to 51 ms and for CPU readings from 2,631 ms to 1,113 ms.

## Reading scan results

Start with the coverage summary. Even a scan with no findings can have skipped packages or missed standalone binaries. Docketeer identifies packages locally and, with your consent, sends their names, versions and ecosystems to Google OSV. You’ll need internet access to check for new advisories.

Docketeer uses the publisher’s severity when available. Otherwise it uses the highest supported CVSS score. A zero score appears as **Negligible**. A finding without a supported rating appears as **Unknown**. Saved scans retain their original ratings.

The results table displays 100 findings at a time. Search in Docketeer to check the entire result. Browser Find sees only the rows already displayed.

## Monitoring scope

Docketeer checks up to 100 running containers about once a minute. It reads two at a time and spends up to 30 seconds per pass. If you have more than 100 containers, it checks each group twice before moving to the next. You may see gaps if a pass ends early, Docker becomes unavailable or a container restarts. After repeated failures, Docketeer can wait up to 16 minutes before trying again.

The history chart updates while you’re looking at it. The Linux environment and data filesystem panels show what Docketeer measured when you opened the page. [Storage and retention](Storage.md)

## Kubernetes monitoring

Docketeer 20 included an experimental Kubernetes dashboard that relied on Grafana and Prometheus. We removed the preview when we replaced those services with built-in monitoring.

Future contributors could bring back Kubernetes monitoring using the Kubernetes API, Docketeer’s charts and SQLite storage.

[Architecture decisions](adr/) · [Release notes](changelogs/docketeer21notes.md)
