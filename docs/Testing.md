# Verification

Jest suites and their shared setup live in `tests/jest/`. Standalone checks for
Compose, the browser proxy, SQLite, and OSV live in `tests/integration/`.
Checks that run against a built Docker image live in `tests/qualification/`.

With Node 26.15.1 installed, run these commands from the repository root. The first three install dependencies for the test tools, backend and UI.

```sh
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix backend
npm ci --ignore-scripts --prefix ui
npm run verify
npm run typecheck
npm run test:proxy
npm run test:compose
node tests/integration/osv-service.cjs
node tests/integration/monitor-history.cjs
node tests/integration/sqlite-wal.cjs
python3 -B tests/integration/package-archive.py
```

`npm run verify` runs the linter, builds both applications, checks JavaScript bundle sizes and runs Jest in random order. If a test fails, you can replay the same order with `npm test -- --randomize --seed=42027`. Replace `42027` with the seed Jest printed.

With Chrome installed, run `node tests/qualification/saved_history_disclosure.cjs` after `npm run verify`. It opens the compiled UI using a simulated Desktop SDK and checks keyboard navigation, lazy loading and saved history selection.

## Testing Docker images

Choose unused image tags and disposable resources on a local Docker Engine. Leave Python assertions enabled. **Run system cleanup tests only on an isolated Engine.** The browser test needs Chrome and a free port 4000. The scanner tests send sample package names and versions to OSV.

```sh
make build-prod IMAGE=your-unused-fixture:local
make verify-prod IMAGE=your-unused-fixture:local
python3 -B tests/qualification/scanner_gate.py your-unused-fixture:local
python3 -B tests/qualification/scanner_gate.py your-unused-fixture:local --check-failure-cleanup
python3 -B tests/qualification/monitoring.py your-unused-fixture:local --browser
```

```sh
make build-extension-dev DEV_IMAGE=your-unused-dev:local
make verify-dev DEV_IMAGE=your-unused-dev:local
```

The production tests cover startup, Engine access, storage and monitoring. The development tests exercise Vite, browser authentication and shutdown. The SQLite tests require Python with SQLite support for STRICT tables and JSON functions.
