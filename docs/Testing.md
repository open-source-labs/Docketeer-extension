# Verification

Jest suites and their shared setup live in `tests/jest/`. Standalone checks for
Compose, the browser proxy, SQLite, and OSV live in `tests/integration/`.
Checks that run against a built Docker image live in `tests/qualification/`.

Use Node 26.15.0 and the root, backend and UI locks. Run from the repository root.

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

`npm run verify` runs lint, builds both applications, checks the JavaScript size limits and runs Jest in random order. To reproduce a test order, use `npm test -- --randomize --seed=42027` with the seed from Jest.

## Testing Docker images

Use disposable resources on a local Docker Engine. Run system cleanup tests only on an isolated Engine. The browser tests require Chrome and an available port 4000. The scanner tests send synthetic package metadata to OSV.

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
