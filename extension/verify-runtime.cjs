// Run inside the target image, without a Docker socket, network or live services.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');

function elfMachine(path) {
  const header = Buffer.alloc(20);
  const fd = fs.openSync(path, 'r');
  try { assert.equal(fs.readSync(fd, header, 0, header.length, 0), header.length); }
  finally { fs.closeSync(fd); }
  assert.deepEqual([...header.subarray(0, 6)], [127, 69, 76, 70, 2, 1], path);
  return header.readUInt16LE(18);
}

async function verify(arch, mode) {
  assert.ok(['amd64', 'arm64'].includes(arch), 'unsupported target');
  assert.ok(['production', 'development'].includes(mode));
  assert.equal(process.platform, 'linux');
  assert.equal(process.arch, arch === 'amd64' ? 'x64' : 'arm64');
  assert.equal(process.version, 'v26.15.0');
  for (const file of [process.execPath, '/usr/local/bin/osv-scanner']) {
    assert.equal(elfMachine(file), arch === 'amd64' ? 62 : 183, file);
  }
  const version = (file, args) => execFileSync(file, args, { encoding: 'utf8' });
  for (const dir of process.env.PATH.split(':')) assert.ok(!fs.existsSync(path.join(dir, 'docker')), 'packaged Docker CLI');
  assert.match(version('/usr/local/bin/osv-scanner', ['--version']), /^osv-scanner version: 2\.7\.1$/m);
  for (const file of ['/usr/local/bin/grype', '/root/.cache/grype', '/opt/docketeer-db', '/grafana', '/prometheus']) assert.ok(!fs.existsSync(file), file);
  fs.accessSync('/backend/dist/controllers/osv/discovery.js');
  assert.equal(process.report.getReport().header.glibcVersionRuntime, '2.41');
  assert.ok(require('node:tls').getCACertificates('system').length > 0, 'system CA roots');
  const meta = JSON.parse(fs.readFileSync('/metadata.json'));
  assert.equal(meta.icon, 'docketeer.svg');
  assert.equal(meta.vm.composefile, 'docker-compose.yaml');
  assert.equal(meta.vm.exposes.socket, 'backend.sock');
  assert.equal(meta.ui['dashboard-tab'].root, mode === 'development' ? 'ui/build' : 'ui');
  const ui = path.join('/', meta.ui['dashboard-tab'].root);
  fs.accessSync(path.join(ui, meta.ui['dashboard-tab'].src));
  const notices = fs.readFileSync(path.join(ui, 'THIRD-PARTY.md'), 'utf8');
  assert.match(notices, /@docker\/extension-api-client .*\(Apache-2\.0\)/);
  assert.match(notices, /Permission is hereby granted/);
  assert.match(fs.readFileSync('/backend/licenses/LICENSE', 'utf8'), /Copyright .* Docketeer/);
  assert.match(fs.readFileSync('/backend/licenses/Apache-2.0.txt', 'utf8'), /END OF TERMS AND CONDITIONS/);
  assert.equal(fs.statSync('/var/lib/docketeer').mode & 0o777, 0o700);
  for (const file of ['/docker-compose.yaml', '/docketeer.svg']) fs.accessSync(file);
  const appRequire = createRequire('/backend/package.json');
  if (mode === 'production') {
    assert.ok(!fs.existsSync('/backend/node_modules'), 'production backend has no installed npm packages');
    fs.accessSync('/backend/licenses/cvss-v4');
    assert.equal(process.execPath, '/nodejs/bin/node');
    for (const binary of ['sh', 'bash', 'busybox', 'apt', 'dpkg', 'npm', 'npx', 'corepack', 'yarn', 'yarnpkg']) {
      for (const dir of process.env.PATH.split(':')) assert.ok(!fs.existsSync(path.join(dir, binary)), binary);
    }
    for (const pkg of ['typescript', 'tsx', 'ts-node', 'nodemon', 'concurrently', 'jest', 'mongoose', 'mongodb', 'bson', 'pg', 'js-yaml']) {
      assert.throws(() => appRequire.resolve(pkg), { code: 'MODULE_NOT_FOUND' });
    }
    fs.accessSync('/backend/dist/server.js');
    const compiled = fs.readdirSync('/backend/dist', { recursive: true });
    assert.ok(!compiled.some(file => file.endsWith('.map')), 'production backend source maps');
  } else {
    // Vite loads its target-native Rolldown/Oxc binding when transforming TypeScript.
    const transformed = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { transformWithOxc } from 'vite';
      const result = await transformWithOxc('export const n: number = 1', 'probe.ts');
      process.stdout.write(result.code);
    `], { cwd: '/ui', encoding: 'utf8' });
    assert.match(transformed, /export const n = 1/);
  }
  // Verify real schema bootstrap without writing build-time data into the installed volume.
  const directory = fs.mkdtempSync('/tmp/docketeer-verify-');
  process.env.DOCKETEER_DATA_DIR = directory;
  try {
    const history = appRequire('./dist/db/history');
    try {
      appRequire('./dist/app').createApp(false);
      await history.openHistory();
    } finally {
      await history.closeHistory();
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

if (require.main === module || process.argv[1] === '-') {
  verify(...process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
}
module.exports = { elfMachine, verify };
