# Docketeer modernization report

Docketeer 21 brings container management, resource monitoring, snapshots and image vulnerability history into one persistent Docker Desktop extension container. The public 20.0.0 stack required seven.

## What changed

The React UI calls a Node.js backend that talks directly to the local Docker Engine. A worker stores measurements and saved records in SQLite on one volume. This removes six permanent supporting services, the packaged Docker CLI and the mandatory local vulnerability database. Existing installations need a data-safe transition because the new application uses a different storage model. [Storage and recovery](Storage.md)

Image scans use a temporary, network-isolated worker to discover packages. The backend sends package coordinates to Google OSV for advisory matching. This reduces permanent disk use but requires network access for fresh matches, can disclose private package names, and can miss standalone binaries. Failed scans remain visible. Saved-scan comparisons exclude incomplete image pairs when determining which findings appeared or cleared.

The dashboard puts Images first, with scan progress, severity tables and history. Containers shows network membership and supports configurable creation from an image. Metrics shows CPU, memory, filesystem usage and container health. It ranks observed containers by CPU or memory and opens their resource history. Snapshot comparisons highlight changed readings.

## Measured impact

The December 9 measurements use the release candidate at public revision `845cf57f`. Both platform images were built with Node 26.15.0 and run Node 26.14.0 on Distroless. The image and Linux storage baselines come from published Docketeer 20.0.0. The source, npm and JavaScript size baselines come from the archived upstream rebuild. The page-readiness comparison below runs both versions again using the published 20.0.0 UI and the UI extracted from the final AMD64 image. MB and GB are decimal.

| Measure | Earlier | Docketeer 21 | Scope |
|---|---:|---:|---|
| Persistent containers | 7 | 1 | Temporary scan jobs reuse the application image. |
| Cold AMD64 compressed layer payload | 655.05 MB | 82.96 MB | 87.34% smaller across distinct OCI layer bodies. The candidate totals 82,956,190 B on AMD64 and 80,633,665 B on ARM64. |
| Grype package–vulnerability matches in the shipped AMD64 extension image | 617 | 49 | 92% fewer. Grype 0.122.1 scanned published 20.0.0 and candidate `dbcc9ace` with the same December 10, 2026 database. Separate services are excluded. Grype flagged incomplete advisory coverage for Alpine 3.16 in the older image. |
| Fresh allocated Linux storage | 3.285 GB | 0.329 GB | Allocated Linux guest storage at readiness, above the empty guest. The December 5 legacy guest ran with external MongoDB unreachable. Docker Desktop installation size is unmeasured. |
| Fresh persistent volume allocation | 48.46 MB | 0.102 MB | Five legacy volumes versus one candidate volume at readiness. External MongoDB is outside the baseline. |
| Mandatory local vulnerability database | 1.123 GB | 0 B | Fresh matches use OSV over the network. Image export uses temporary storage. |
| Direct npm package names | 51 | 17 | Distinct production and development names across workspace roots. |
| Production npm declarations | 33 | 4 | All four remaining declarations are in the UI. |
| Production npm lockfile entries | 295 | 8 | Package locations across locks, excluding root entries and dev-only locations. |
| Backend production-only npm install | 24,840,894 B | 0 B | Regular files under node_modules after a clean install with dev packages omitted and scripts disabled. |
| Application source | 12,918 lines | 10,162 lines | Complete Git trees using the established application census. |
| Tests, fixtures, mocks and Jest configuration | 1,806 lines / 11 files | 6,262 lines / 69 files | Tracked physical lines in the test trees and root Jest configuration. |
| Initial JavaScript, gzip-6 | 396,259 B | 79,796 B | 79.86% smaller. Entry script referenced by the HTML bootstrap. |
| All emitted JavaScript, gzip-6 | 396,466 B | 119,086 B | 69.96% smaller. Sum across all production JS assets. |
| Cold landing-page JavaScript, gzip-6 | 396,466 B | 89,453 B | 77.44% smaller. Standalone Chrome, legacy Containers landing page versus current Images. |
| Cold Containers JavaScript, gzip-6 | 396,466 B | 85,679 B | 78.39% smaller. Standalone Chrome opening Containers directly. |

The separate gzip-9 application budgets measured **89,295 B for Images** (95,000 B limit) and **85,515 B for Containers** (92,000 B limit). Each method compresses individual JS assets before summing. Compared with the December 6 candidate, the final optimized UI loads 1,981 B more on Images (87,314 → 89,295 B) and 329 B more on Containers (85,186 → 85,515 B) at gzip-9. The earlier interaction measurements below show where the extra initial code shortened user waits.

A 32-record scan-history query in the SQLite worker took **107.25 → 0.45 ms** at the median and **129.42 → 0.72 ms** at p95. Three runs compared the SQLite worker before query optimization with the worker from the final AMD64 image, for 60 timed pairs using synthetic data. The harness verified the original fields and cursor plus the candidate’s coverage and failed-image fields.

Verification on Node 26.15.0 passed all 400 tests across 38 suites, both TypeScript checks and both gzip-9 budgets. The final packaged UI scored 100/100 on all 36 standalone Lighthouse accessibility snapshots across nine routes, two widths and two themes. All 32 open-dialog axe checks passed. The AMD64 candidate installed and its service started. A locked host screen prevented repeating the WebView interaction check on this build. The preceding installed AMD64 smoke test displayed Engine inventory and saved and reopened a monitoring snapshot. Native ARM64 Desktop qualification remains open.

The feature comparisons below retain the original measurements from each optimization. Their baselines are identified separately because several experiments used intermediate builds or tested prototypes. The final release-to-release page measurements appear under [idle memory, page readiness and scanning](#idle-memory-page-readiness-and-scanning).

### Route readiness and image result dialogs

Images, Containers, Metrics and Volumes keep separate JavaScript chunks and render when their import resolves. Metrics includes its history chart in its route chunk. In the earlier standalone Chrome comparison, cached median time to usable controls fell from 340 to 55 ms on Images and from 334 to 50 ms on Containers. Cached Metrics chart readiness fell from 350–355 to 67–68 ms. In the installed Docker Desktop WebView, the optimized Metrics chart and range control appeared in 75 ms after one navigation from Images and a median of 136 ms over ten direct reloads with fixture data.

The follow-up compared the previous build with the Volumes and image dialog changes in standalone desktop Chrome. Each cell gives median / p95 milliseconds across 20 visits after two warm-up pairs. Each cold visit used a fresh context. Repeat visits reopened the page via about:blank with cached assets. Variant order alternated by round. The fixture returned immediately. Configuration served as the control in this experiment. Its own route update is measured below.

| Milestone | Cold before | Cold after | Repeat before | Repeat after |
|---|---:|---:|---:|---:|
| Volumes membership request | 388 / 404 | 110 / 133 | 326 / 330 | 45 / 85 |
| Volumes row and enabled Remove button | 398 / 414 | 122 / 140 | 336 / 343 | 49 / 90 |
| Configuration download link | 399 / 420 | 398 / 439 | 334 / 346 | 337 / 346 |
| Chart click to modal focus | 328 / 331 | 29 / 32 | 329 / 330 | 27 / 30 |
| Chart click to focused dialog with severity SVG | 328 / 331 | 29 / 32 | 329 / 330 | 28 / 30 |
| Table click to modal focus | 323 / 327 | 31 / 33 | 312 / 314 | 28 / 30 |
| Table click to focused dialog with results table | 323 / 327 | 31 / 33 | 312 / 314 | 28 / 30 |

Volumes starts the membership lookup on mount. The row milestone requires the named fixture volume and an enabled action. For dialogs the clock starts at the first click after a fixture scan finishes. Focus and content are observed on animation frames, so they can appear in the same sample. The shell, Chart and Table now load together on demand. Switching views keeps the same modal, and Escape returns focus to its opener. The initial Images download excludes the result-dialog chunk. These follow-up timings cover standalone Chrome; installed WebView timings above cover Metrics only.

### Remaining routes and Remove confirmation

Configuration, Snapshots, Logs and Network now use the same loader as the other four routes. The shared notification and confirmation component also uses it and still downloads on demand. The comparison below uses production builds before and after this change. Standalone desktop Chrome ran at 1280 × 900 with immediate, disposable SDK responses. The clock started at document navigation for routes and at the first image Remove click for the prompt.

| Readiness milestone | Cold before | Cold after | Repeat before | Repeat after |
|---|---:|---:|---:|---:|
| Visible configuration download link | 402 / 742 | 118 / 279 | 336 / 357 | 55 / 159 |
| Enabled snapshot picker containing the fixture record | 415 / 520 | 146 / 325 | 344 / 492 | 58 / 267 |
| Enabled log-source checkbox for the fixture container | 407 / 760 | 132 / 471 | 344 / 357 | 65 / 293 |
| Network row displaying its fixture member | 406 / 443 | 118 / 227 | 336 / 400 | 52 / 402 |
| First Remove click to Close focused in the modal | 310 / 323 | 92 / 143 | 310 / 311 | 27 / 36 |

Cells are median / p95 in milliseconds (20 visits, p95 is the 19th ordered sample). Two warm-up pairs were discarded. Build order alternated each round. Each pair used a fresh browser context followed by a repeat navigation via about:blank. JavaScript transferred on every cold visit and was cached on every repeat. For all 80 timed Remove prompts, Escape dismissed the modal, focus returned to the same Remove button, and the fixture received zero write requests. These timings cover standalone Chrome with synthetic inventory; installed Desktop and real Engine latency were outside this run.

A follow-up on the installed Desktop WebView measured 60 foreground full reloads and 60 in-app revisits per data source. With real Engine rows, Network took 104 / 152 ms on reload and 49 / 69 ms on revisit (median / p95). With fixture rows it took 71 / 111 ms and 15 / 23 ms respectively. The 402 ms cached Chrome p95 above did not recur in those Desktop samples.

### Saved online scan history

The first keyboard expansion now starts the history index request and loads the view concurrently. The view, its styles and the history reads remain deferred until expansion. Moving the request hook into the Images path adds 402 bytes to the cold Images gzip-9 budget measurement (87,339 to 87,741 bytes). Record details are still fetched on selection.

| Keyboard milestone (ms, median / p95) | Cold before | Cold after | Repeat before | Repeat after |
|---|---:|---:|---:|---:|
| Expand to index request | 321.6 / 323.7 | 16.6 / 22.1 | 319.3 / 321.4 | 17.6 / 20.2 |
| Expand to selectable saved record | 340.4 / 349.7 | 34.2 / 40.5 | 327.1 / 332.5 | 27.0 / 32.5 |
| Select to detail request | 1.5 / 2.0 | 1.9 / 2.5 | 0.8 / 0.9 | 1.2 / 1.5 |
| Select to populated coverage table | 10.4 / 14.8 | 7.3 / 13.0 | 5.4 / 14.4 | 8.8 / 16.7 |

Standalone desktop Chrome compared production builds using immediate SDK responses and two distinct saved records. Each build had two discarded warm-up pairs and 20 measured cold/repeat pairs in alternating build order. A repeat reopened Images through about:blank in the same browser context. The history script transferred bytes cold and zero bytes on repeats. Timings start at Enter on the disclosure or the second record and end at the first frame observing the enabled record button or the selected record’s coverage row. Selection follows expansion in both cases, so its view code is already loaded. These are frontend timings with fixture data.

In both builds, the unopened disclosure made no history request or history-view download. Expansion kept focus on the summary. Tab, Tab, Enter selected the second record. The updated view moved focus to the Back button when the record button disappeared. Space to close and Enter to reopen kept focus on the summary and fetched the selected record again without downloading the view a second time.

### Scan history comparison dialog

Images now includes the dialog shell. Activating **Scan history** mounts the dialog, focuses Close and starts the history summary request while the chart and comparison controls load. An unopened dialog makes no history request and downloads no comparison chunk. The shell increases cold Images JavaScript from 87,741 to 89,165 bytes (gzip-9).

| Keyboard milestone (ms, median / p95) | Cold before | Cold after | Cached before | Cached after |
|---|---:|---:|---:|---:|
| Open to Close focused | 43.0 / 55.1 | 9.2 / 19.6 | 27.0 / 33.1 | 7.5 / 20.1 |
| Open to summary request | 33.1 / 39.2 | 7.3 / 9.3 | 25.0 / 28.2 | 4.7 / 5.9 |
| Open to visible, enabled Compare saved findings button | 51.8 / 58.1 | 44.8 / 48.7 | 34.8 / 46.8 | 31.4 / 38.9 |
| Activate Compare saved findings to populated From and To selectors | 8.5 / 15.0 | 6.5 / 15.4 | 8.6 / 16.3 | 4.5 / 13.3 |

Standalone Chrome 158 compared production builds with two comparable saved records and immediate local SDK fixture responses. Each build had two discarded warm-up pairs and 20 timed cold/cached pairs, alternating build order. Cold visits used fresh browser contexts. Cached visits returned to Images through about:blank in the same context. The dialog chunk transferred bytes on every cold visit and zero bytes on every cached visit. UI timings run from Enter to the first animation-frame observation of the milestone. The summary request timestamp is taken at the SDK call. The p95 is the 19th ordered sample.

On all 80 measured visits, Tab and Enter opened the comparison. The default A → B selection showed an appeared finding. Tabbing to From and typing B produced the same-record prompt. Tabbing to To and typing A reversed the comparison and showed the cleared finding. Escape closed the dialog and restored focus to Scan history. The largest measured gain was earlier keyboard focus. The cold comparison button became usable 7 ms sooner at the median. Installed Docker Desktop WebView and real saved-history service latency were outside this run.

### Live container metrics

The Containers page samples up to three visible running containers at a time. A card shows memory from its first one-shot Docker Engine read. CPU needs two readings from the same execution. When a card scrolls back into view, the collector can reuse a CPU counter up to 15 seconds old if the full container ID and start time match. Older inventories that supply only short IDs use the standard stats read.

When the viewport changes, cards awaiting a first reading get priority. Cards that stay visible keep their displayed values and any read in progress. Leaving view cancels the card’s pending read and clears its display. A failed sample clears that card’s readings. Hiding the page stops polling and clears all readings.

The next sweep starts one second after the queue drains while a card is waiting for CPU. Once every visible card has a full ID and numeric CPU, the delay is three seconds. This gives new cards a prompt second reading while limiting steady polling. With six visible cards, the three-second delay averaged 60 sample starts per 30 seconds, compared with 174 at a one-second delay.

| Six visible cards | Baseline | Paced one-shot sampling |
|---|---:|---:|
| First memory, median / p95 | 2,631 / 4,147 ms | 51 / 78 ms |
| First numeric CPU, median / p95 | 2,631 / 4,147 ms | 1,113 / 1,129 ms |
| Memory and CPU after scrolling back, median / p95 | 3,022 / 4,048 ms | 45 / 66 ms |
| Docker daemon CPU, mean (% of one logical core) | 4.59% | 4.29% |
| Whole Linux VM CPU, mean (% of one logical core) | 53.00% | 53.53% |

The paired benchmark compared the previous collector with paced one-shot sampling. The installed Docker Desktop 4.100.1 WebView used Engine 29.9.3 and a controlled 1300 × 1800 scroll pane. Five Alpine containers slept and one ran with a 0.25-core CPU quota. Each collector had four visits in alternating pair order, with an empty cache on entry. Timings cover 24 card observations per collector, measured from first visibility or the return scroll to a displayed numeric value. CPU averages cover four 30-second steady polling windows per collector.

### Saving complete scan batches

In the installed Docker Desktop 4.100.1 WebView, a single click on **Save scan** submitted the whole batch from the first inventory page. Each trial reopened the new record by ID through **Saved online OSV scans**. The coverage table included every image. A separate read from SQLite matched every finding and its metadata, scan ID, provenance, severity count, timestamp, and any failed-image reason against the fixture. The projected history summary also matched. The multi-image case had 25 completed images with 80 findings each and one failed image on the second inventory page.

Production builds shared the UI and save API. The storage prototype built the SQLite history summary directly from the submitted JSON using SQLite's JSONB representation. The baseline read the newly inserted record to produce the same summary. Both committed the full record and summary in one transaction. The locally installed fixture supplied synthetic inventory and scanner responses. The Desktop SDK, save handler, validation, history worker and SQLite writes used the application code and disposable disk-backed storage.

| Batch | Build | Request body | Save click to visible confirmation | Click to service arrival¹ | Validation | History write² |
|---|---|---:|---:|---:|---:|---:|
| 1 image, 24 findings | Baseline | 5,436 B | 18.2 / 31.1 | 2.5 / 6.0 | 0.0 / 0.1 | 3.9 / 16.8 |
| 1 image, 24 findings | Prototype | 5,436 B | 19.7 / 37.1 | 2.5 / 4.0 | 0.0 / 0.2 | 3.9 / 25.9 |
| 1 image, 2,000 findings | Baseline | 396,562 B | 39.9 / 61.8 | 10.0 / 23.0 | 0.3 / 0.6 | 8.4 / 28.9 |
| 1 image, 2,000 findings | Prototype | 396,562 B | 40.2 / 60.2 | 10.0 / 14.5 | 0.3 / 1.2 | 9.7 / 26.9 |
| 26 images, 2,000 findings | Baseline | 410,493 B | 43.9 / 64.3 | 11.8 / 14.5 | 0.6 / 1.4 | 8.5 / 22.3 |
| 26 images, 2,000 findings | Prototype | 410,493 B | 44.2 / 81.5 | 11.2 / 22.5 | 0.6 / 1.6 | 10.2 / 32.6 |

Times are median / p95 milliseconds from 20 trials per build and batch after two discarded warm-ups per cell. Build order alternated by round. Each trial reloaded the WebView and clicked Save once after scanning finished. Confirmation required the visible success or partial-save notification. Reopening and integrity checks ran after timing. Request sizes are medians.

¹ Arrival is an estimate across host and guest clocks, aligned before each click using the shortest of three SDK clock round trips. ² The write includes serializing the validated record, crossing the worker boundary and committing the SQLite transaction.

Docketeer retained the baseline save path. The prototype increased median click-to-confirmation time in all three cases. The multi-image p95 rose from 64.3 to 81.5 ms.

### Changing one side of a saved scan comparison

The installed Docker Desktop 4.100.1 WebView compared local production builds. Each trial opened A → B, then changed To from B to C. Each record had one image and the stated number of package–advisory findings. All but one finding were shared, giving each comparison one appeared and one cleared row. The fixture served records over the Desktop SDK socket. Timing started with a scripted click or selection change and ended when both correct rows were present and laid out. Two runs contributed 20 and 40 measured trials per cell, each after two warm-ups, alternating build order on reload. Values are pooled median / p95 milliseconds. Index times sum the instrumented record-indexing calls within an interaction.

| Findings per record | Build | First pair ready | Changed pair ready | First pair indexing | Changed pair indexing |
|---:|---|---:|---:|---:|---:|
| 24 | Baseline | 23.5 / 51.9 | 15.5 / 25.3 | 0.4 / 2.4 | 0.1 / 0.3 |
| 24 | Prototype | 23.0 / 73.1 | 14.6 / 27.2 | 0.4 / 1.0 | 0.1 / 0.2 |
| 500 | Baseline | 29.7 / 66.9 | 19.3 / 34.2 | 1.1 / 3.4 | 0.6 / 0.8 |
| 500 | Prototype | 31.5 / 72.1 | 18.3 / 37.8 | 1.1 / 3.2 | 0.3 / 0.7 |
| 2000 | Baseline | 46.0 / 96.7 | 36.1 / 68.0 | 2.8 / 8.7 | 2.2 / 4.4 |
| 2000 | Prototype | 45.5 / 88.2 | 26.3 / 42.7 | 3.1 / 8.7 | 1.1 / 1.7 |

Docketeer keeps the two indexes from the last completed comparison while the dialog is open. Closing the dialog releases them. With 2,000 findings, switching one side was faster in 55 of 60 paired trials. First-comparison medians differed by less than 2 ms at all sizes, although the 24-finding first-comparison p95 rose from 51.9 to 73.1 ms.

Both builds read and indexed two full records for the first comparison. Changing one side read and indexed two in the baseline and one in the prototype. Chrome keyboard checks held an earlier selection’s response until the newer pair was visible, then delivered either a success or an error. Both directions, picker focus, appeared/cleared labels, Escape focus restoration and fresh reads on reopening were checked at each fixture size.

### Large vulnerability findings tables

The image Table dialog initially renders up to 100 findings from the selected severity. **Show more findings** appends up to 100 more and moves focus to the first added row. Searching still covers every severity and every finding, including rows beyond the current limit. Clearing search restores the first 100 rows of the selected severity. A browser’s built-in Find command covers only the rendered rows.

Two production builds used synthetic completed scans of 24, 500 and 2,000 findings. Each scan had one Low finding at the end and all other findings were High. Timings below are median / p95 milliseconds for 20 trials per cell after two warm-ups. Build order alternated. Each trial opened High, searched across severities for the unique Low finding, then cleared the query. Readiness required the expected row count, a laid-out first row containing the expected package, and focus inside the dialog (open) or on search (edit).

**Standalone Chrome** used fresh browser contexts and measured from keyboard events. Escape restored focus to Table in every measured trial. A separate keyboard check expanded the candidate through its final batch, checked row order and focus after each expansion, and opened the last severity.

| Findings | Build | Open Table | Narrow search | Clear search |
|---:|---|---:|---:|---:|
| 24 | Before | 29.2 / 36.9 | 13.0 / 16.2 | 4.1 / 15.6 |
| 24 | After | 28.6 / 37.6 | 12.8 / 16.8 | 4.0 / 14.2 |
| 500 | Before | 54.9 / 60.8 | 11.1 / 13.4 | 26.3 / 29.0 |
| 500 | After | 34.9 / 40.5 | 10.5 / 14.8 | 8.1 / 8.8 |
| 2000 | Before | 132.4 / 141.0 | 15.8 / 17.0 | 106.6 / 119.8 |
| 2000 | After | 36.3 / 42.1 | 10.1 / 14.3 | 8.2 / 16.8 |

**Installed Docker Desktop WebView** used a temporary, locally installed extension with a fixture service. Each trial reloaded the page with the build selected for that run. Timings start at a scripted click or input event. They measure renderer response after event delivery and exclude physical input latency and scan time.

| Findings | Build | Open Table | Narrow search | Clear search |
|---:|---|---:|---:|---:|
| 24 | Before | 19.5 / 29.5 | 5.6 / 13.4 | 7.7 / 9.9 |
| 24 | After | 19.1 / 27.0 | 6.1 / 12.5 | 6.9 / 10.7 |
| 500 | Before | 59.5 / 95.2 | 9.0 / 14.9 | 49.8 / 147.6 |
| 500 | After | 24.8 / 44.4 | 4.8 / 9.8 | 11.4 / 19.5 |
| 2000 | Before | 183.0 / 248.0 | 20.8 / 22.7 | 335.7 / 459.5 |
| 2000 | After | 19.6 / 31.3 | 5.1 / 6.8 | 11.5 / 18.9 |

### Idle memory, page readiness and scanning

The final candidate used **27.66 MB** of median idle service memory, compared with **767.44 MB** for the seven Docketeer 20 services (96.4% lower). The December 9 candidate run and the December 7 connected legacy run each used a fresh two-vCPU, 4 GiB AMD64 Linux guest, Engine 29.1.3 and 16 working-set samples five seconds apart. Including the separate MongoDB fixture raised the legacy median to 861.97 MB. The legacy backend used emulated ARM64 executables. These figures describe the deployed stacks in that environment.

Standalone Chrome loaded the published Docketeer 20 UI and the final packaged Docketeer 21 UI against the same three-item fixture. Timing stopped when all three item names and their enabled action controls appeared. Each build had two discarded warm-up rounds, then 20 cold and 20 cached visits per page. Build and page order alternated. Fresh browser contexts supplied cold visits. Repeat visits reopened the page with cached assets. The fixture returned inventory immediately and held scan work pending.

| Page and visit | Docketeer 20 median / p95 | Docketeer 21 median / p95 | Change in median / p95 |
|---|---:|---:|---:|
| Images, cold | 303 / 510 ms | 147 / 230 ms | -51.3% / -54.9% |
| Images, repeat | 130 / 478 ms | 73 / 188 ms | -43.8% / -60.7% |
| Containers, cold | 292 / 559 ms | 150 / 264 ms | -48.7% / -52.8% |
| Containers, repeat | 222 / 337 ms | 58 / 90 ms | -73.7% / -73.2% |

Both median and p95 readiness improved for both pages in this comparison. These timings cover frontend navigation and controls. Engine latency and Docker Desktop startup are outside the measurement.

**Scan completion.** On December 9, Docketeer 20.0.0’s bundled Grype 0.91.0 failed to refresh its expired database after 255.48 seconds. This prevented a valid first-scan or repeat-scan comparison with current advisories. Across three December 9 trials of the same Alpine and Memcached images, the final candidate returned both results in a median **3.45 seconds on first requests** and **1.41 seconds on immediate repeats** (sequential request times summed). Alpine had complete coverage of the discovered supported versions and its repeated result came from cache. Memcached had one skipped package coordinate and returned partial coverage on every request. A scan-speed improvement over Docketeer 20 has not been established.

## Production security review

The December 9 production rebuild at public revision `2d640beb` runs Node 26.15.0 with embedded OpenSSL 3.5.10 and Debian glibc `2.41-12+deb13u6`. AMD64 and emulated ARM64 passed the production startup and shutdown checks. Docketeer queried 202 package versions per architecture with zero skipped. Each image returned one Critical and seven High findings across glibc and the GCC runtime. The update cleared two previously High glibc findings (CVE-2026-136270 and CVE-2026-84243). An existing glibc finding (CVE-2026-146838) changed from Unknown to High between scans. [Node security release](https://nodejs.org/en/blog/release/v26.15.0/)

As of December 10, Debian 13 lists all eight remaining Critical or High findings as open. The Critical finding, CVE-2019-1010022, requires a separate native stack overflow. Debian classifies it as unimportant. The two GCC findings concern specific C++ heap and allocation operations. Whether Docketeer can reach those operations remains unresolved. [Critical glibc finding](https://security-tracker.debian.org/tracker/CVE-2019-1010022) · [GCC heap operation](https://security-tracker.debian.org/tracker/CVE-2026-102010) · [GCC aligned allocation](https://security-tracker.debian.org/tracker/CVE-2026-95619)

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

Retained packages kept their locked versions. The revision passed 366 tests across 35 suites and both TypeScript checks. Standalone Chrome scored 100 in all 36 Lighthouse accessibility checks. Separate axe checks found no WCAG A/AA violations in 32 open-dialog cases. The installed Docker Desktop fixture served scan history successfully. That fixture did not exercise the open dialogs in the installed WebView.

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
| Security | Rebuild the intended shipping revision, rescan both digests and review any new or changed Critical or High findings. Check Debian’s shared OpenSSL and Node’s embedded copy. |
| Platform qualification | Verify the final archive on native AMD64 and ARM64. Prior native AMD64 receipts cover an earlier archive. Exercise installed Desktop lifecycle, WebView, SDK transport and data protection on supported platforms, and measure installed storage. |
| SDK and publication | Complete strict SDK multi-platform validation, secure publisher approval, and verify an informed, data-safe transition for existing installations. |

[Packaging and qualification procedure](Packaging.md) · [Verification commands](Testing.md)

## Project history

Andy White contributed image vulnerability visibility and scan history to Team 18 in March 2024.
