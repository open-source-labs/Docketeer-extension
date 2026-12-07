# Verification

Jest suites and their shared setup live in `tests/jest/`. Standalone checks for
Compose, the browser proxy, SQLite, and OSV live in `tests/integration/`.
Checks that run against a built Docker image live in `tests/qualification/`.

Use Node 26.14.0 and the root, backend and UI locks. Run from the repository root.

```sh
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix backend
npm ci --ignore-scripts --prefix ui
npm run verify
npm test -- --randomize --seed=42027
npm run test:proxy
npm run test:compose
node tests/integration/osv-service.cjs
node tests/integration/monitor-history.cjs
node tests/integration/sqlite-wal.cjs
python3 -B tests/integration/package-archive.py
```

Pull requests run the application checks. Manual dispatch also runs the native Linux package jobs. Dependabot checks the three npm locks and GitHub Actions monthly, grouping minor and patch updates by ecosystem. The Chrome checks run locally. The application gate includes type-aware lint, both application builds and randomized backend/UI tests. The fixed-seed command above is available for a reproducible repeat. Both TypeScript projects include all application sources and use strict checking. The HTTP endpoint tests cover validation, browser and guest transport isolation, live Unix HTTP fixtures, mutation acknowledgements, cancellation and scheduler limits. Additional compiled tests cover OSV responses and outage handling, historical rates and retention, SQLite WAL isolation, backup and recovery.

The application gate measures cold JavaScript for Images (95,000-byte limit) and Containers (92,000-byte limit) by compressing each requested entry or static import separately at gzip level 9. After building the UI with its Vite manifest, run `node tests/qualification/saved_history_disclosure.cjs` with Chrome installed to check that opening saved history loads its code and reopening it keeps the selected record.

Render the production, Desktop development and browser Compose configurations. All use one persistent service. Inspect their mounts, network exposure and security options. Check all three locks with full and production-only npm audit, generate production SBOMs and review lock and image findings against a fresh vulnerability database. Never put a scan of a private image on a public service.

## Production runtime gate

Capture Docker context, containers, creation/start/finish state, image references and IDs, volumes, networks, builders and installed extensions before creating anything. Use unused image references and disposable, ownership-checked fixtures. System-wide prune comparisons require isolated empty Engines. Never apply that operation to a shared developer daemon.

```sh
make build-prod IMAGE=your-unused-fixture:local
make verify-prod IMAGE=your-unused-fixture:local
python3 -B tests/qualification/scanner_gate.py your-unused-fixture:local
python3 -B tests/qualification/scanner_gate.py your-unused-fixture:local --check-failure-cleanup
python3 -B tests/qualification/monitoring.py your-unused-fixture:local --browser
```

The browser fixture uses an installed Google Chrome and the root lock’s `playwright-core` development dependency. Keep `127.0.0.1:4000` available for the fixture. It verifies authenticated container, Linux and interface history, charts at 375 px and 1280 px, and comparison of two restored snapshots. It also checks for requests outside the fixture origin.

The scanner gate uses public synthetic package metadata with explicit OSV disclosure. Check affected, patched and unsupported coverage, deduplication, cancellation, outage, cleanup, persisted restart, and a forced fresh match. Exercise SIGTERM during a real export. The separate fixture-failure control interrupts verification after observing a real job and checks that recovery removes its staging volume. A failed recovery keeps the fixture’s labelled receipt volume for inspection and preserves the original test failure. Compare the final inventory to the original.

Build and run the development target on the same native host.

```sh
make build-extension-dev DEV_IMAGE=your-unused-dev:local
make verify-dev DEV_IMAGE=your-unused-dev:local
```

The development fixture checks the Vite index and transformed entry module. It exercises unauthenticated, cross-origin and authenticated API requests, saves a synthetic record and reads it from the checkpointed SQLite file after a clean stop. A second run verifies that an unexpected API child exit also stops Vite and reports failure. The probe uses container loopback, an isolated data volume and network mode `none`. The token stays inside the fixture. Use Python with SQLite support for STRICT tables and JSON functions when running the backup probes. The local host used Python 3.15 and SQLite 3.54.1.

The read-only writable-layer check compares the API to the daemon and requires EROFS, including on snapshotters that allocate a directory block for an untouched container.

On permitted native hosts qualify both build targets and retain exact image identities. An Intel host running ARM64 instructions through emulation supplies supplemental coverage. Installed WebView, lifecycle and actual installed storage require a permitted installed Desktop run. Keep hosted execution subject to owner approval. [Release gates](Modernization.md#release-blockers)
