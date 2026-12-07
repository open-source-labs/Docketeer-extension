# Docketeer modernization report

Docketeer 21 brings container management, resource monitoring, snapshots and image vulnerability history into one persistent Docker Desktop extension container. The public 20.0.0 stack required seven. Release remains on hold pending security review and qualification.

## What changed

The React UI calls a Node.js backend that talks directly to the local Docker Engine. A worker stores measurements and saved records in SQLite on one volume. This removes six permanent supporting services, the packaged Docker CLI and the mandatory local vulnerability database. Existing installations need a data-safe transition because the new application uses a different storage model. [Storage and recovery](Storage.md)

Image scans use a temporary, network-isolated worker to discover packages. The backend sends package coordinates to Google OSV for advisory matching. This reduces permanent disk use but requires network access for fresh matches, can disclose private package names, and can miss standalone binaries. Failed scans remain visible. Saved-scan comparisons exclude incomplete image pairs when determining which findings appeared or cleared.

The preview puts Images first, with scan progress, severity tables and history. Containers shows network membership and supports configurable creation from an image. Metrics shows CPU, memory, filesystem usage and container health. Its latest preview ranks observed containers by CPU or memory and opens their resource history. Snapshot comparisons highlight changed readings. These UI changes postdate the measurements below.

## Measured impact

Docketeer 21 uses Node 26.14.0. The December 6 refresh measures the application at public revision `ac8626b7` (private `1c62ee12`). The later public tip `5d5a3a6e` and private tip `b004b6c8` contain documentation changes only. The baseline is the published 20.0.0 stack for images and runtime, and the archived upstream rebuild for source, npm and browser assets. MB and GB use decimal units.

| Measure | Earlier | Docketeer 21 | Scope |
|---|---:|---:|---|
| Persistent containers | 7 | 1 | Temporary scan jobs reuse the application image. |
| Cold AMD64 compressed layer payload | 655.05 MB | 82.96 MB | 87.34% smaller across distinct OCI layer bodies. |
| Fresh allocated Linux storage | 3.285 GB | 0.333 GB | December 5 clean-guest measurement at `09a91457`. Docker Desktop installation size is unmeasured. |
| Fresh persistent volume allocation | 48.46 MB | 0.102 MB | December 5 measurement of five legacy volumes and one candidate volume. External MongoDB is outside the baseline. |
| Mandatory local vulnerability database | 1.123 GB | 0 B | Fresh matches use OSV over the network. Image export uses temporary storage. |
| Direct npm package names | 51 | 17 | Distinct production and development names across workspace roots. |
| Production npm declarations | 33 | 4 | All four remaining declarations are in the UI. |
| Production npm lockfile entries | 295 | 8 | Package locations across locks, excluding root entries and dev-only locations. |
| Backend production-only npm install | 24,840,894 B | 0 B | Regular files under node_modules after a clean install with dev packages omitted and scripts disabled. |
| Application source | 12,918 lines | 10,003 lines | Complete Git trees using the established application census. |
| Tests, fixtures, mocks and Jest configuration | 1,806 lines / 11 files | 6,078 lines / 68 files | Tracked physical lines in the test trees and root Jest configuration. |
| Initial JavaScript, gzip-6 | 396,259 B | 79,653 B | 79.90% smaller. Entry script referenced by the HTML bootstrap. |
| All emitted JavaScript, gzip-6 | 396,466 B | 120,163 B | 69.69% smaller. Sum across all production JS assets. |
| Cold landing-page JavaScript, gzip-6 | 396,466 B | 87,500 B | 77.93% smaller. Standalone Chrome, legacy Containers landing page versus current Images. |
| Cold Containers JavaScript, gzip-6 | 396,466 B | 85,375 B | 78.47% smaller. Standalone Chrome opening Containers directly. |

The separate gzip-9 application budgets measured **87,314 B for Images** (95,000 B limit) and **85,186 B for Containers** (92,000 B limit). Each method compresses individual JS assets before summing.

The December 5 paired scan-history worker benchmark at `09a91457` used the earlier Phase 5 implementation as its baseline. Across 60 timed pairs, a 32-record page took **123.49 ms → 0.56 ms** at the median and **228.52 ms → 0.84 ms** at p95. Existing fields and cursor matched. The current response also supplies coverage and failed images. These timings measure query work in the worker with synthetic data. The database worker source matches the current candidate. The timings and clean-guest storage figures are dated measurements.

Local verification at private tip `b004b6c8` passed 391 tests in 37 suites and both TypeScript checks. The matching packaged UI scored 100/100 in all 36 standalone Lighthouse accessibility snapshots across nine addresses, phone and desktop widths, and both themes. Installed Docker Desktop WebView qualification remains open.

### Idle memory, page readiness and scanning

On December 7 the seven Docketeer 20 services used **767.44 MB** at idle and the one Docketeer 21 service used **27.07 MB**, a **96.5% reduction in this AMD64 Linux deployment**. Each stack ran in its own fresh two-vCPU, 4 GiB guest. Figures are medians of 16 service working-set samples taken five seconds apart. The legacy app connected to MongoDB; including that separate database brought its median to 861.97 MB. The legacy app ran ARM64 executables under emulation, while the candidate ran natively. These figures compare the deployed service stacks. Native ARM64 and installed Desktop memory remain unmeasured.

The December 5 run with MongoDB unreachable measured 669.11 MB → 31.67 MB (95.27%). Its percentage should be quoted only with that run's conditions.

On December 7 we compared the published Docketeer 20.0.0 UI with the Docketeer 21 candidate at public revision `ac8626b7` (private `1c62ee12`). In standalone desktop Chrome we timed navigation until three fixture inventory items and their corresponding action controls were available. Cold visits used an empty browser cache. Repeat visits reopened the same page with its assets cached. Each cell summarizes 20 visits. The fixture supplied inventory immediately and held scan work pending. These are frontend readiness times. Real Engine latency, the legacy database update on Images, scan completion and installed Desktop startup are outside this measurement.

| Page and visit | Docketeer 20 median / p95 | Docketeer 21 median / p95 | Change in median / p95 |
|---|---:|---:|---:|
| Images, cold | 395 / 680 ms | 433 / 490 ms | +9.7% / -27.9% |
| Images, repeat | 182 / 431 ms | 345 / 366 ms | +89.5% / -15.1% |
| Containers, cold | 415 / 683 ms | 426 / 541 ms | +2.6% / -20.8% |
| Containers, repeat | 200 / 424 ms | 346 / 363 ms | +73.0% / -14.3% |

Median readiness was slower on both candidate pages; p95 was lower in all four cases. The decrease in downloaded JavaScript is the stronger portfolio claim.

**Scan completion.** With normal public advisory access, Docketeer 20.0.0's bundled Grype 0.91.0 failed to activate a fresh database after 289.09 seconds. This prevented a valid first-scan or repeat-scan comparison with current advisories. Across three trials of the same two public images, Docketeer 21 returned both results in a median **5.56 seconds on first requests** and **2.60 seconds on immediate repeats** (sequential request times summed). Alpine had complete coverage of the discovered supported versions and its repeated result came from cache. Memcached had one skipped package coordinate and returned partial coverage on every request. A scan-speed improvement over Docketeer 20 has not been established.

## Production security review

On November 29, the production images examined in that review each returned one critical and 15 high OSV matches across 268 queried package coordinates. The findings comprised one critical and four high in glibc, nine high in OpenSSL and two high in the GCC runtime. Debian 13 listed no fixed package for those 16 findings on the review date. The critical glibc finding requires a separate memory-safety flaw. Reachability of one GCC heap operation remains unresolved. Grype independently reported 20 high binary-package matches covering 12 distinct advisories per platform. Both ARM64 and AMD64 were scanned by digest. ARM64 execution used emulation.

**December 5 follow-up.** OpenSSL released 3.5.10 on December 1, and Debian published `3.5.10-1~deb13u1` through trixie-security on December 4. The updated Distroless Node 26 production base includes Debian’s patched shared library on AMD64 and ARM64. The Node 26.14.0 executable still reports its embedded OpenSSL as 3.5.9. Node’s OpenSSL upgrade landed in source, and the project announced security releases on or shortly after December 9. Verify the embedded version separately when qualifying a later runtime. [OpenSSL release notes](https://openssl-library.org/news/openssl-3.5-notes/) · [Debian security advisory](https://security-tracker.debian.org/tracker/DSA-6682-1) · [Node security release announcement](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases)

The December 5 production rescan (build revision `55dc8265`) queried 268 discovered package coordinates per architecture. Against a same-day scan with the previous pin, AMD64 and ARM64 each cleared 14 Debian OpenSSL matches (nine high, three medium, and two unknown). Each updated scan returned one critical, six high, 13 medium, three low, and five unknown matches. Two medium matches remain in Debian OpenSSL. The remaining critical and high matches are in glibc and the GCC runtime. The discovered-package scan does not assess Node’s embedded OpenSSL. Both architectures passed production startup and shutdown checks, with ARM64 under emulation.

## Native dialogs and UI dependencies

The native-dialog revision removed Material UI and Emotion. Create container, Filter metrics, Manage networks, image results, scan history and confirmations share the browser’s modal dialog. Toasts remain non-modal and dismissible. The comparison below measures this change against the December 5 candidate.

| Measure | Before | After | Reduction |
|---|---:|---:|---:|
| UI production package locations in the lockfile and clean install | 104 | 25 | 79 |
| Cold Images JavaScript, gzip level 9 | 110,304 B | 110,262 B | 42 B |
| Cold Containers JavaScript, gzip level 9 | 142,879 B | 106,949 B | 35,930 B |

Retained packages kept their locked versions. The revision passed 366 tests across 35 suites and both TypeScript checks. Standalone Chrome scored 100 in all 36 Lighthouse accessibility checks. Separate axe checks found no WCAG A/AA violations in 32 open-dialog cases. The installed Docker Desktop fixture served scan history successfully. Interactive checks in its WebView remain pending.

## SVG charts

Image severity, resource history and saved scan comparisons now render with SVG. Removing Chart.js, its React wrapper and its data-label plugin reduced UI production lockfile entries from 25 to 21. Across all emitted JavaScript files, the sum of their individually compressed gzip-9 sizes fell from 207,109 to 141,633 bytes. Cold Images JavaScript measured 110,283 bytes against the 120,000-byte CI budget.

## Native HTTP backend

Docketeer now serves its API with Node’s built-in HTTP server. The backend production lockfile and a clean production install both went from 66 package locations to one. At that revision, the remaining package, `@turingpointde/cvss.js` 2.1.0, scored vulnerability findings. All retained packages kept their locked versions. Counting regular files under `node_modules` after `npm ci --omit=dev --ignore-scripts`, the install fell from 2,530,974 to 212,071 bytes, saving 2,318,903 bytes.

The transport checks the Desktop socket or browser credential before parsing commands. Command bodies keep their 64 KiB limit, and JSON scan uploads keep their 50 MiB limit after decompression. A side-by-side fixture compared the Express and native servers on container inventory, cancellable statistics and saved scan uploads. All 35 paired cases matched on status, response body, selected HTTP headers and calls to the underlying operations. The installed AMD64 Desktop fixture also read inventory, sampled a disposable container and saved and reopened a synthetic scan over the guest socket.

## Vulnerability ratings for new scans

The backend now has zero production npm dependencies. When OSV supplies a recognized publisher severity, Docketeer uses it. Otherwise it validates the reported vectors and uses the highest supported score. CVSS 3.0 and 3.1 use the base score. CVSS 4.0 applies the threat and environmental metrics supplied in the vector. A score of zero appears as Negligible. Findings without a supported rating appear as Unknown.

New scans use FIRST’s scoring rules. A rescan can therefore show a different score or severity for the same advisory. Opening a saved scan displays its recorded ratings. There is no history migration. The versioned CVSS 4.0 tables and their BSD license ship with the backend. [FIRST scoring tables and reference calculator](https://github.com/FIRSTdotorg/cvss-v4-calculator/tree/c5b0d409ae9f57c44264c6ce5f27d89298e1d32a) · [CVSS 3.1 specification](https://www.first.org/cvss/v3-1/specification-document)

## Hash navigation

The eight UI pages use ordinary hash links and the browser’s history. Opening Docketeer at its root takes the user to Images. The older system-cleanup link opens Containers. Both redirects replace the current history entry, so Back returns to the preceding page. Removing React Router reduced UI production lockfile entries from 21 to 17. The cold Images build went from 110,283 to 97,768 bytes with the CI gzip measurement, saving 12,515 bytes.

## Shared UI state

Docketeer uses Zustand 5.1.0 for shared UI state. React components subscribe to the state they need and call store actions directly. Each store owns its inventory requests and confirmation state. Regression tests cover stale responses, cancellation and duplicate confirmations.

Replacing Redux Toolkit and React Redux reduced production UI lockfile entries from 17 to 8. Cold Images JavaScript fell from 97,768 to 88,506 bytes gzipped, a saving of 9,262 bytes.

## Release blockers

| Before public release | Evidence needed |
|---|---|
| Security | Rebuild the intended shipping revision, rescan both digests and resolve or document a maintainer disposition for outstanding critical and high findings. Check Debian’s shared OpenSSL and Node’s embedded copy. |
| Platform qualification | Verify the final archive on native AMD64 and ARM64. Prior native AMD64 receipts cover an earlier archive. Exercise installed Desktop lifecycle, WebView, SDK transport and data protection on supported platforms, and measure installed storage. |
| SDK and publication | Complete strict SDK multi-platform validation, secure publisher approval, and verify an informed, data-safe transition for existing installations. |

[Packaging and qualification procedure](Packaging.md) · [Verification commands](Testing.md)

## Project history

Andy White contributed image vulnerability visibility and scan history to Team 18 in March 2024. He independently directed the later AI-assisted modernization, setting goals, tradeoffs and verification criteria.
