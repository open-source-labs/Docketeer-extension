# What changed in Docketeer 21

Docketeer 21 runs one service instead of seven. The Node.js backend talks directly to your local Docker Engine and saves scans, snapshots and monitoring history in SQLite. You can now explore your metrics in built-in charts and tables without running Grafana.

**Back up your data before updating.** Docketeer 21 starts with empty history. [Moving from Docketeer 20](Storage.md#moving-from-docketeer-2000)

## Measured impact

We compared Docketeer 21 with Docketeer 20.0.0. We used the published 20.0.0 image to measure image size and runtime behavior, then rebuilt version 20 from source to count dependencies and measure JavaScript size. MB and GB are decimal.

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

**Image scans.** Grype 0.122.1 found **92% fewer vulnerability matches** in Docketeer 21. We scanned both AMD64 extension images against the same advisory database and excluded separate services. A single advisory can match several packages. Grype also warned that its coverage of Alpine 3.16 in Docketeer 20 may be incomplete.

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

As you scroll, Docketeer checks the containers that just came into view first. Memory appears after one reading. CPU takes a little longer because Docketeer needs two readings from the same container run. Cards already on screen keep their values while they refresh. If a read fails, Docketeer clears that card’s readings. Polling stops when you hide the page.

We compared two ways of collecting metrics in Docketeer 21 with six containers visible in Docker Desktop. Switching to one-shot sampling cut the median wait for memory readings from 2,631 ms to 51 ms and for CPU readings from 2,631 ms to 1,113 ms.

## Reading scan results

Start with the coverage summary. Even a scan with no findings can have skipped packages or missed standalone binaries. Docketeer identifies packages locally and, with your consent, sends their names, versions and ecosystems to Google OSV. You’ll need internet access to check for new advisories.

Docketeer uses the publisher’s severity when available. Otherwise it uses the highest supported CVSS score. A zero score appears as **Negligible**. A finding without a supported rating appears as **Unknown**. Saved scans retain their original ratings.

The results table displays 100 findings at a time. Search in Docketeer to check the entire result. Browser Find sees only the rows already displayed.

## Monitoring scope

Docketeer checks up to 100 running containers about once a minute. It reads two at a time and spends up to 30 seconds per pass. If you have more than 100 containers, it checks each group twice before moving to the next. You may see gaps if a pass ends early, Docker becomes unavailable or a container restarts. After repeated failures, Docketeer can wait up to 16 minutes before trying again.

The history chart updates while you’re looking at it. The Linux environment and data filesystem panels show what Docketeer measured when you opened the page. [Storage and retention](Storage.md)

[Architecture decisions](adr/) · [Release notes](changelogs/docketeer21notes.md)
