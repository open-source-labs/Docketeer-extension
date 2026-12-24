// Local release tooling. Requires Node 26, Buildx, and (for archive inspection/promotion) Skopeo.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const repository = 'docketeerxiv/docketeer-extension';
const platforms = ['amd64', 'arm64'];
const output = path.resolve('out');
const archive = path.join(output, 'docketeer-extension.oci.tar');
const run = (file, args) => execFileSync(file, args, { stdio: 'inherit' });
const read = (file, args) => execFileSync(file, args, { encoding: 'utf8' }).trim();
const revision = () => read('git', ['rev-parse', '--verify', 'HEAD']);
const report = arch => path.join(output, 'verified-' + arch + '.json');

function releaseRef(version) {
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  return repository + ':' + version;
}

function nativeArch(engine) {
  const arch = { x86_64: 'amd64', amd64: 'amd64', aarch64: 'arm64', arm64: 'arm64' }[engine];
  assert.ok(platforms.includes(arch), 'Expected a native Linux AMD64 or ARM64 Engine');
  return arch;
}

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function manifests(raw) {
  const index = JSON.parse(raw);
  assert.equal(index.schemaVersion, 2);
  for (const descriptor of index.manifests) assert.match(descriptor.digest || '', /^sha256:[a-f0-9]{64}$/);
  const entries = index.manifests.filter(item => item.annotations?.['vnd.docker.reference.type'] !== 'attestation-manifest');
  assert.equal(entries.length, 2, 'Expected exactly two runtime images');
  assert.equal(new Set(entries.map(item => item.digest)).size, 2);
  const runtime = Object.fromEntries(platforms.map(arch => {
    const item = entries.find(m => m.platform?.os === 'linux' && m.platform.architecture === arch);
    assert.ok(item, 'Missing Linux ' + arch + ' manifest');
    return [arch, item.digest];
  }));
  for (const item of index.manifests.filter(m => !entries.includes(m))) {
    assert.equal(item.platform?.os, 'unknown');
    assert.equal(item.platform?.architecture, 'unknown');
    assert.ok(Object.values(runtime).includes(item.annotations['vnd.docker.reference.digest']), 'Unbound attestation');
  }
  return runtime;
}

function checkEntrypoint(config) {
  assert.deepEqual(config.Entrypoint, ['/nodejs/bin/node']);
  assert.deepEqual(config.Cmd, ['dist/server.js']);
}

function checkImageConfigs(configs, version, rev) {
  for (const arch of platforms) {
    const image = configs[arch];
    assert.equal(image.os, 'linux');
    assert.equal(image.architecture, arch);
    assert.equal(image.config.WorkingDir, '/backend');
    checkEntrypoint(image.config);
    assert.equal(image.config.Labels['org.opencontainers.image.version'], version);
    assert.equal(image.config.Labels['org.opencontainers.image.revision'], rev);
    assert.ok(image.rootfs.diff_ids.length && image.rootfs.diff_ids.every(id => /^sha256:[a-f0-9]{64}$/.test(id)));
  }
  assert.notDeepEqual(configs.amd64.rootfs.diff_ids, configs.arm64.rootfs.diff_ids,
    'Different architecture labels reference identical filesystems');
}

async function requireMissingTag(version, request = fetch) {
  const options = { redirect: 'error', signal: AbortSignal.timeout(15000) };
  const auth = await request('https://auth.docker.io/token?service=registry.docker.io&scope=repository:' + repository + ':pull', options);
  assert.equal(auth.status, 200, 'Registry authentication failed');
  const { token } = await auth.json();
  assert.ok(typeof token === 'string' && token.length > 0, 'Registry returned no token');
  const result = await request('https://registry-1.docker.io/v2/' + repository + '/manifests/' + version, {
    ...options, headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json' },
  });
  if (result.ok) throw new Error('Release tag already exists');
  assert.equal(result.status, 404, 'Registry tag lookup failed');
  const { errors } = await result.json();
  assert.ok(Array.isArray(errors) && errors.length === 1 && errors[0].code === 'MANIFEST_UNKNOWN', 'Registry did not confirm an absent tag');
}

function build(version, temp) {
  assert.ok(!fs.existsSync(archive), 'Move the previous candidate to a separate directory first');
  const rev = revision();
  const epoch = read('git', ['show', '-s', '--format=%ct', rev]);
  const source = path.join(temp, 'source.tar');
  const result = path.join(temp, 'candidate.oci.tar');
  // Package only committed inputs, even when ignored credentials or local data exist.
  run('git', ['archive', '--format=tar', '--output=' + source, rev, '--',
    '.dockerignore', 'LICENSE', 'extension/Apache-2.0.txt', 'extension/dockerfile.prod', 'extension/docker-compose-prod.yaml',
    'extension/verify-runtime.cjs', 'extension/development.cjs', 'extension/docker-compose-dev.yaml', 'backend', 'ui',
    'types.d.ts', 'tsconfig.json', 'metadata.json', 'docketeer.svg']);
  const fd = fs.openSync(source, 'r');
  try {
    execFileSync('docker', ['buildx', 'build', '--platform', 'linux/amd64,linux/arm64',
      '--build-arg', 'VERSION=' + version, '--build-arg', 'REVISION=' + rev,
      '--build-arg', 'SOURCE_DATE_EPOCH=' + epoch, '--build-arg', 'BUILDKIT_MULTI_PLATFORM=1',
      '--provenance=mode=min', '--output', 'type=oci,rewrite-timestamp=true,dest=' + result,
      '-t', releaseRef(version), '-f', 'extension/dockerfile.prod', '-'], { stdio: [fd, 'inherit', 'inherit'] });
  } finally { fs.closeSync(fd); }
  const inspected = JSON.parse(read('python3', [path.join(__dirname, 'inspect-archive.py'), result]));
  manifests(JSON.stringify(inspected.index));
  checkImageConfigs(inspected.configs, version, rev);
  fs.linkSync(result, archive); // Never replace an existing local candidate.
}

// A publisher can supply a pullable, immutable staging tag on a disposable Desktop.
function checkStagedIndex(ref, version, localIndex) {
  assert.match(ref, /^[a-z0-9][a-z0-9./:_-]+$/);
  assert.ok(ref.includes('/') && ref.endsWith(':' + version), 'Staging tag must identify the candidate version');
  const raw = execFileSync('skopeo', ['inspect', '--raw', 'docker://' + ref]);
  assert.deepEqual(raw, localIndex, 'Staging index differs from the release archive');
}

async function verifyNative(version, temp, localOnly) {
  const engine = JSON.parse(read('docker', ['info', '--format', '{{json .}}']));
  assert.equal(engine.OSType, 'linux');
  const arch = nativeArch(engine.Architecture);
  if (!localOnly) {
    const host = nativeArch(read('uname', ['-m']));
    assert.equal(host, arch, 'Run strict verification on the native host attached to this Engine');
  }
  const receipt = localOnly ? path.join(output, 'local-' + arch + '.json') : report(arch);
  fs.rmSync(receipt, { force: true });
  const image = 'docker.io/library/docketeer-verification-' + randomUUID() + ':' + version;
  const sha = await digest(archive);
  const localIndex = execFileSync('skopeo', ['inspect', '--raw', 'oci-archive:' + archive]);
  const descriptors = manifests(localIndex);
  const staged = !localOnly && process.env.SDK_VALIDATION_REF;
  if (staged) checkStagedIndex(staged, version, localIndex);
  // Use the Docker CLI for loading as well as verification so both honor the same Desktop context.
  const importTar = path.join(temp, 'import.tar');
  if (localOnly) {
    run('skopeo', ['--override-os', 'linux', '--override-arch', arch, 'copy',
      'oci-archive:' + archive, 'docker-archive:' + importTar + ':' + image]);
  } else {
    // The SDK image validator needs both architectures under the same semantic tag.
    run('skopeo', ['copy', '--all', '--preserve-digests', 'oci-archive:' + archive, 'oci-archive:' + importTar + ':' + image]);
    assert.deepEqual(manifests(read('skopeo', ['inspect', '--raw', 'oci-archive:' + importTar])), descriptors);
  }
  run('docker', ['image', 'load', '--input', importTar]);
  try {
    fs.unlinkSync(importTar);
    const [config] = JSON.parse(read('docker', ['image', 'inspect', image]));
    const rev = revision();
    assert.equal(config.Architecture, arch);
    assert.equal(config.Os, 'linux');
    checkEntrypoint(config.Config);
    assert.equal(config.Config.Labels['org.opencontainers.image.version'], version);
    assert.equal(config.Config.Labels['org.opencontainers.image.revision'], rev);
    let validationTarget = staged || image;
    if (localOnly) {
      // A classic Engine imports one child. The local archive above proves its platform set.
      validationTarget = path.join(temp, 'metadata.json');
      const metadata = read('docker', ['run', '--rm', '--network', 'none', '--read-only',
        '--entrypoint', 'node', image, '-p', "require('node:fs').readFileSync(process.argv[1],'utf8')", '/metadata.json']);
      fs.writeFileSync(validationTarget, metadata);
    }
    run('docker', ['extension', 'validate', '--sdk-compatibility', validationTarget]);
    if (staged) {
      checkStagedIndex(staged, version, localIndex);
      const [validated] = JSON.parse(read('docker', ['image', 'inspect', staged]));
      assert.ok(config.RootFS.Layers.length > 0 && config.Id);
      assert.equal(validated.Id, config.Id, 'SDK staging image differs from the loaded candidate');
      assert.deepEqual(validated.RootFS.Layers, config.RootFS.Layers);
    }
    run('sh', ['extension/smoke-image.sh', image, arch]);
    // Use a fresh synthetic public package fixture to check the scanner shipped in this archive.
    run('python3', ['-B', 'tests/qualification/scanner_gate.py', image]);
    assert.equal(await digest(archive), sha, 'Candidate changed during verification');
    const record = { arch, version, revision: rev, archiveSha256: sha, manifest: descriptors[arch], scanner: 'osv-2.8.1' };
    if (localOnly) record.scope = 'local-runtime';
    fs.writeFileSync(path.join(temp, 'report'), JSON.stringify(record, null, 2) + '\n');
  } finally { run('docker', ['image', 'rm', '--no-prune', image]); }
  fs.renameSync(path.join(temp, 'report'), receipt);
}

function checkReports(records, version, rev, sha, descriptors) {
  for (const arch of platforms) {
    assert.deepEqual(records[arch], { arch, version, revision: rev, archiveSha256: sha, manifest: descriptors[arch], scanner: 'osv-2.8.1' },
      'Missing or stale native verification for ' + arch);
  }
}

async function publish(version, temp) {
  const ref = releaseRef(version);
  const records = Object.fromEntries(platforms.map(arch => [arch, JSON.parse(fs.readFileSync(report(arch)))]));
  // Inspect and promote the same private copy. No release rebuild or tag-dependent pull.
  const file = path.join(temp, 'approved.oci.tar');
  fs.copyFileSync(archive, file, fs.constants.COPYFILE_FICLONE);
  const from = 'oci-archive:' + file;
  checkReports(records, version, revision(), await digest(file), manifests(read('skopeo', ['inspect', '--raw', from])));
  await requireMissingTag(version);
  run('skopeo', ['copy', '--all', '--preserve-digests', from, 'docker://' + ref]);
}

async function main(action, version) {
  releaseRef(version);
  assert.ok(['package', 'verify-native', 'verify-native-local', 'publish'].includes(action));
  if (action === 'publish') assert.ok(process.env.PUBLISH_REF === releaseRef(version), 'Explicit PUBLISH_REF matching the publisher and version is required');
  fs.mkdirSync(output, { recursive: true });
  const temp = fs.mkdtempSync(path.join(output, '.package-'));
  try {
    if (action === 'package') build(version, temp);
    else if (action === 'publish') await publish(version, temp);
    else await verifyNative(version, temp, action === 'verify-native-local');
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

if (require.main === module) main(...process.argv.slice(2)).catch(err => { console.error(err.message); process.exitCode = 1; });
module.exports = { main, checkImageConfigs, releaseRef, nativeArch, manifests, requireMissingTag, checkReports };
