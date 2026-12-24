// The release command works on a private candidate and verification receipts in this suite.
jest.unmock('node:fs');
jest.unmock('fs');

const fs = jest.requireActual('node:fs');
const os = require('node:os');
const path = require('node:path');
const { elfMachine } = require('../../../extension/verify-runtime.cjs');
const { manifests, checkImageConfigs, requireMissingTag } = require('../../../extension/release.cjs');

const version = '19.0.1';
const revision = 'a'.repeat(40);
const arches = ['amd64', 'arm64'];
const hash = ch => 'sha256:' + ch.repeat(64);
const index = { schemaVersion: 2, manifests: arches.map((arch, i) => ({
  platform: { os: 'linux', architecture: arch }, digest: hash(String(i)),
})) };
const configs = () => Object.fromEntries(arches.map((arch, i) => [arch, {
  os: 'linux', architecture: arch, rootfs: { diff_ids: [hash(String(i))] },
  config: { WorkingDir: '/backend', Entrypoint: ['/nodejs/bin/node'], Cmd: ['dist/server.js'], Labels: {
    'org.opencontainers.image.revision': revision, 'org.opencontainers.image.version': version,
  } },
}]));
const response = (status, body) => ({ status, ok: status === 200, json: async () => body });
const absent = response(404, { errors: [{ code: 'MANIFEST_UNKNOWN' }] });
const root = path.resolve(__dirname, '../../..');
let temp;

beforeEach(() => { temp = fs.mkdtempSync(path.join(os.tmpdir(), 'docketeer-package-test-')); });
afterEach(() => { fs.rmSync(temp, { recursive: true, force: true }); });

test('image index and platform configs identify distinct Linux filesystems and the approved entrypoint', () => {
  expect(manifests(JSON.stringify(index))).toEqual({ amd64: hash('0'), arm64: hash('1') });
  checkImageConfigs(configs(), version, revision);
  const images = configs();
  images.arm64.rootfs = images.amd64.rootfs;
  expect(() => checkImageConfigs(images, version, revision)).toThrow(/identical filesystems/);
  expect(() => checkImageConfigs(configs(), version, 'other-revision')).toThrow();
  images.arm64.architecture = 'amd64';
  expect(() => checkImageConfigs(images, version, revision)).toThrow();
});

test('duplicate platforms, missing images and unbound provenance are rejected', () => {
  const proof = { digest: hash('2'), platform: { os: 'unknown', architecture: 'unknown' },
    annotations: { 'vnd.docker.reference.type': 'attestation-manifest', 'vnd.docker.reference.digest': hash('0') } };
  expect(manifests(JSON.stringify({ ...index, manifests: [...index.manifests, proof] }))).toEqual({ amd64: hash('0'), arm64: hash('1') });
  for (const entries of [[index.manifests[0]], [index.manifests[0], index.manifests[0]],
    [...index.manifests, { digest: hash('2'), platform: { os: 'unknown', architecture: 'unknown' },
      annotations: { 'vnd.docker.reference.type': 'attestation-manifest' } }]]) {
    expect(() => manifests(JSON.stringify({ schemaVersion: 2, manifests: entries }))).toThrow();
  }
});

test.each([[200, {}], [401, {}], [403, {}], [429, {}], [500, {}],
  [404, { errors: [{ code: 'NAME_UNKNOWN' }] }], [404, {}]])(
  'registry response %i %j cannot authorize an upload', async (status, body) => {
    const request = jest.fn().mockResolvedValueOnce(response(200, { token: 'fixture' }))
      .mockResolvedValueOnce(response(status, body));
    await expect(requireMissingTag(version, request)).rejects.toThrow();
  });

test('network and authentication failures stop the lookup', async () => {
  for (const request of [jest.fn().mockRejectedValue(new Error('timeout')),
    jest.fn().mockResolvedValue(response(401, {})), jest.fn().mockResolvedValue(response(200, {}))]) {
    await expect(requireMissingTag(version, request)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  }
});

test.each([62, 183])('reads native ELF64 machine %i and rejects invalid executables', machine => {
  const file = path.join(temp, 'binary');
  const header = Buffer.alloc(20);
  Buffer.from([127, 69, 76, 70, 2, 1]).copy(header);
  header.writeUInt16LE(machine, 18);
  fs.writeFileSync(file, header);
  expect(elfMachine(file)).toBe(machine);
  header[4] = 1;
  fs.writeFileSync(file, header);
  expect(() => elfMachine(file)).toThrow();
});

test('production and development use pinned target-native scanners, run image verification and retain one shipping default', () => {
  const recipe = fs.readFileSync(path.join(root, 'extension/dockerfile.prod'), 'utf8');
  const inputs = recipe.split('\n').filter(line => /^(# syntax|ARG NODE_IMAGE|FROM gcr.io|ADD --checksum)/.test(line));
  expect(inputs).toHaveLength(5);
  for (const line of inputs) expect(line).toMatch(/sha256:[0-9a-f]{64}\b/);
  for (const arch of arches) expect(recipe).toContain('/v2.8.1/osv-scanner_linux_' + arch + ' /osv');
  const stages = Array.from(recipe.matchAll(/^FROM (.+) AS (.+)$/gm));
  expect(stages.at(-1)[2]).toEqual('production');
  expect(recipe).toContain('FROM osv-${TARGETARCH} AS osv-binary');
  expect(recipe).not.toContain('AS production-deps');
  expect(recipe).toContain("verify(process.env.TARGETARCH, 'production')");
  expect(recipe).toContain('node /tmp/verify-runtime.cjs "$TARGETARCH" development');
});

test('promotion requires both successful native checks against the exact archive', async () => {
  const previousRef = process.env.PUBLISH_REF;
  const previousStage = process.env.SDK_VALIDATION_REF;
  delete process.env.SDK_VALIDATION_REF;
  const cwd = process.cwd();
  const out = path.join(temp, 'out');
  const archive = path.join(out, 'docketeer-extension.oci.tar');
  fs.mkdirSync(out);
  fs.writeFileSync(archive, 'private OCI fixture');
  let arch = 'amd64';
  let failValidation = false;
  const staging = 'example/qualification:' + version;
  let stagedIndex = index;
  let stagedId = hash('0');
  const exec = jest.fn((file, args) => {
    if (file === 'git') return revision;
    if (file === 'skopeo' && args.includes('inspect')) {
      return JSON.stringify(args.at(-1) === 'docker://' + staging ? stagedIndex : index);
    }
    if (file === 'skopeo' && args.includes('copy')) {
      const target = args.at(-1);
      if (target.startsWith('docker-archive:')) fs.writeFileSync(target.split(':')[1], 'native fixture');
      if (target.startsWith('oci-archive:')) {
        expect(args).toEqual(['copy', '--all', '--preserve-digests', expect.stringMatching(/^oci-archive:/), target]);
        fs.writeFileSync(target.split(':')[1], 'full index fixture');
      }
      return '';
    }
    if (file === 'sh' && args[0] === 'extension/smoke-image.sh') return '';
    if (file === 'uname') return arch;
    if (file === 'python3' && args.includes('tests/qualification/scanner_gate.py')) return '';
    if (file !== 'docker') throw new Error('Unexpected executable');
    if (args[0] === 'info') return JSON.stringify({ OSType: 'linux', Architecture: arch });
    if (args[0] === 'image' && ['load', 'rm'].includes(args[1])) return '';
    if (args[0] === 'image' && args[1] === 'inspect') return JSON.stringify([{ Os: 'linux',
      Architecture: arch, Id: args.at(-1) === staging ? stagedId : hash('0'),
      RootFS: { Layers: configs()[arch].rootfs.diff_ids }, Config: configs()[arch].config }]);
    if (args.includes('/metadata.json')) return '{"icon":"docketeer.svg"}';
    if (args[0] === 'extension' && !failValidation) {
      if (args.at(-1).endsWith('/metadata.json')) {
        expect(JSON.parse(fs.readFileSync(args.at(-1)))).toEqual({ icon: 'docketeer.svg' });
      } else if (process.env.SDK_VALIDATION_REF) {
        expect(args.at(-1)).toEqual(staging);
      } else {
        expect(args.at(-1)).toMatch(/^docker\.io\/library\/docketeer-verification-[a-f0-9-]+:19\.0\.1$/);
      }
      return '';
    }
    throw new Error('validation failed');
  });
  const uploads = () => exec.mock.calls.filter(([file, args]) => file === 'skopeo' && args[0] === 'copy' && args.at(-1).startsWith('docker://'));
  const recorder = jest.spyOn(require('node:child_process'), 'execFileSync').mockImplementation(exec);
  let main;
  try {
    process.chdir(temp);
    jest.isolateModules(() => { ({ main } = require('../../../extension/release.cjs')); });
    process.chdir(cwd);
    delete process.env.PUBLISH_REF;
    await expect(main('publish', version)).rejects.toThrow(/PUBLISH_REF/);
    expect(exec).not.toHaveBeenCalled();
    process.env.PUBLISH_REF = 'docketeerxiv/docketeer-extension:' + version;
    await main('verify-native', version);
    await expect(main('publish', version)).rejects.toThrow();
    arch = 'arm64';
    await main('verify-native-local', version);
    expect(fs.existsSync(path.join(out, 'verified-arm64.json'))).toBe(false);
    await expect(main('publish', version)).rejects.toThrow();
    fs.copyFileSync(path.join(out, 'local-arm64.json'), path.join(out, 'verified-arm64.json'));
    await expect(main('publish', version)).rejects.toThrow(/stale native verification/);
    await main('verify-native', version);
    failValidation = true;
    await expect(main('verify-native', version)).rejects.toThrow(/validation failed/);
    expect(fs.existsSync(path.join(out, 'verified-arm64.json'))).toBe(false);
    failValidation = false;
    process.env.SDK_VALIDATION_REF = staging;
    stagedIndex = { ...index, annotations: { changed: 'yes' } };
    await expect(main('verify-native', version)).rejects.toThrow(/Staging index differs/);
    expect(fs.existsSync(path.join(out, 'verified-arm64.json'))).toBe(false);
    stagedIndex = index;
    stagedId = hash('9');
    await expect(main('verify-native', version)).rejects.toThrow(/SDK staging image differs/);
    stagedId = hash('0');
    await main('verify-native', version);
    fs.appendFileSync(archive, 'modified');
    await expect(main('publish', version)).rejects.toThrow(/stale native verification/);
    expect(uploads()).toHaveLength(0);
    expect(global.fetch).not.toHaveBeenCalled();
    fs.writeFileSync(archive, 'private OCI fixture');
    global.fetch.mockResolvedValueOnce(response(200, { token: 'fixture' })).mockResolvedValueOnce(absent);
    await main('publish', version);
    expect(uploads()).toHaveLength(1);
    expect(uploads()[0][1]).toEqual(['copy', '--all', '--preserve-digests', expect.stringMatching(/^oci-archive:/),
      'docker://' + process.env.PUBLISH_REF]);
  } finally {
    if (previousStage === undefined) delete process.env.SDK_VALIDATION_REF;
    else process.env.SDK_VALIDATION_REF = previousStage;
    recorder.mockRestore();
    process.chdir(cwd);
    if (previousRef === undefined) delete process.env.PUBLISH_REF;
    else process.env.PUBLISH_REF = previousRef;
  }
});

test.each([true, false])('packaging a committed source tree with identical filesystems = %s', async identicalLayers => {
  const cwd = process.cwd();
  const archive = path.join(temp, 'out', 'docketeer-extension.oci.tar');
  const images = configs();
  if (identicalLayers) images.arm64.rootfs = images.amd64.rootfs;
  const exec = jest.spyOn(require('node:child_process'), 'execFileSync').mockImplementation((file, args) => {
    if (file === 'git' && args[0] === 'rev-parse') return revision;
    if (file === 'git' && args[0] === 'show') return '1700000000';
    if (file === 'git' && args[0] === 'archive') {
      expect(args).toContain(revision);
      expect(args).toContain('extension/docker-compose-prod.yaml');
      expect(args).toContain('LICENSE');
      expect(args).toContain('extension/Apache-2.0.txt');
      expect(args).not.toContain('ui.zip');
      fs.writeFileSync(args.find(a => a.startsWith('--output=')).slice(9), 'committed fixture');
      return '';
    }
    if (file === 'docker' && args[0] === 'buildx') {
      expect(args).toContain('linux/amd64,linux/arm64');
      expect(args).not.toContain('--push');
      expect(args.at(-1)).toBe('-');
      const dest = args[args.indexOf('--output') + 1].split('dest=')[1];
      fs.writeFileSync(dest, 'verified candidate');
      return '';
    }
    if (file === 'python3' && args[0].endsWith('/inspect-archive.py')) return JSON.stringify({ index, configs: images });
    throw new Error('Unexpected external operation');
  });
  try {
    let main;
    process.chdir(temp);
    jest.isolateModules(() => { ({ main } = require('../../../extension/release.cjs')); });
    process.chdir(cwd);
    if (identicalLayers) {
      await expect(main('package', version)).rejects.toThrow(/identical filesystems/);
      expect(fs.existsSync(archive)).toBe(false);
    } else {
      await main('package', version);
      expect(fs.readFileSync(archive, 'utf8')).toBe('verified candidate');
      await expect(main('package', version)).rejects.toThrow(/previous candidate/);
    }
  } finally { exec.mockRestore(); process.chdir(cwd); }
});
