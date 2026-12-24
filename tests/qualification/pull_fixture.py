"""A loopback registry serving one synthetic, native, executable OCI image."""
import gzip
import hashlib
import io
import json
import tarfile

from fixture import docker, wait

SERVER = """
const http = require('node:http'), fs = require('node:fs'), base = '/fixture/';
const server = http.createServer((req,res) => {
  const table = JSON.parse(fs.readFileSync(base+'routes'));
  const url = new URL(req.url, 'http://localhost');
  const row = table[url.pathname];
  if (!['GET','HEAD'].includes(req.method) || !Array.isArray(row)) return res.writeHead(404).end();
  const [digest,type] = row, body = fs.readFileSync(base+digest);
  res.writeHead(200, {'content-type':type, 'content-length':body.length, 'docker-content-digest':digest,
    'docker-distribution-api-version':'registry/2.0'});
  res.end(req.method === 'HEAD' ? undefined : body);
});
server.listen(0, '127.0.0.1', () => console.log(server.address().port));
"""

def digest(data):
    return 'sha256:' + hashlib.sha256(data).hexdigest()


def encode(obj):
    return json.dumps(obj, separators=(',', ':')).encode()


def cold_pull(f, image, service, api):
    # The Distroless package's native ELF interpreter can print its own help
    # without any other executable or library. Serve only this file and a label.
    extract = r"""const fs=require('node:fs');
      const line=fs.readFileSync('/proc/self/maps','utf8').split('\n').find(s=>/\/ld-linux-[^/ ]+\.so\.\d+$/.test(s));
      process.stdout.write(fs.readFileSync(line.slice(line.indexOf('/'))));"""
    binary = docker('exec', service, 'node', '-e', extract)
    assert binary[:4] == b'\x7fELF' and len(binary) < 2**20
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode='w') as archive:
        entry = tarfile.TarInfo('fixture-loader')
        entry.size, entry.mode = len(binary), 0o755
        archive.addfile(entry, io.BytesIO(binary))
    # The Engine resolves its own loopback address inside the Desktop VM.
    # Binding only there also works on native Linux without publishing a host port.
    registry = docker('create', '--network', 'host', '--label', f.label, '--read-only',
                      '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--tmpfs', '/fixture',
                      '--entrypoint', 'node', image, '-e', SERVER).decode().strip()
    f.callback(f.remove_owned, 'container', registry)
    docker('start', registry)
    routes = {}

    def store(paths, media_type, data):
        identity = digest(data)
        docker('exec', '-i', registry, 'node', '-e',
               "require('node:fs').writeFileSync(process.argv[1],require('node:fs').readFileSync(0))",
               '/fixture/' + identity, data=data)
        for path in paths:
            routes[path] = [identity, media_type]
        return {'digest': identity, 'size': len(data), 'mediaType': media_type}

    prefix = '/v2/' + f.prefix
    media = 'application/vnd.oci.image.'
    store(['/v2/', '/v2'], 'application/json', b'{}')
    layer = gzip.compress(raw.getvalue(), mtime=0)
    layers = [store([prefix + '/blobs/' + digest(layer)], media + 'layer.v1.tar+gzip', layer)]
    arch = docker('image', 'inspect', '-f', '{{.Architecture}}', image).decode().strip()
    config = encode({'architecture': arch, 'os': 'linux', 'rootfs': {'type': 'layers', 'diff_ids': [digest(raw.getvalue())]},
                     'config': {'Entrypoint': ['/fixture-loader', '--help'], 'Labels': {'io.docketeer.fixture': f.prefix}}})
    descriptor = store([prefix + '/blobs/' + digest(config)], media + 'config.v1+json', config)
    manifest = encode({'schemaVersion': 2, 'mediaType': media + 'manifest.v1+json', 'config': descriptor, 'layers': layers})
    store([prefix + '/manifests/latest', prefix + '/manifests/' + digest(manifest)], media + 'manifest.v1+json', manifest)
    docker('exec', '-i', registry, 'node', '-e',
           "require('node:fs').writeFileSync('/fixture/routes',require('node:fs').readFileSync(0))", data=encode(routes))
    port = int(wait(lambda: docker('logs', registry).decode().strip()))
    assert 0 < port < 65536
    address = '127.0.0.1:' + str(port)
    tag, name = address + '/' + f.prefix + ':latest', f.prefix + '-pulled'
    assert tag not in docker('image', 'ls', '--format', '{{.Repository}}:{{.Tag}}').decode().split()
    try:
        api('POST', 'image/run', 201, {'imageName': tag, 'containerName': name})
        detail = json.loads(docker('container', 'inspect', name))[0]
        assert detail['State']['ExitCode'] == 0 and detail['State']['Status'] == 'exited'
        assert detail['Config']['Labels']['io.docketeer.fixture'] == f.prefix
        pulled = json.loads(docker('image', 'inspect', tag))[0]
        assert address + '/' + f.prefix + '@' + digest(manifest) in pulled['RepoDigests']
        assert detail['Image'] == pulled['Id']
        export = r'''const { engineRequest } = require('/backend/dist/controllers/docker/engine');
          const { EventEmitter } = require('node:events');
          const id = process.argv[1];
          if (!/^sha256:[a-f0-9]{64}$/.test(id)) throw Error('invalid fixture image');
          engineRequest(new EventEmitter(), 'GET', '/images/' + id + '/get', [200])
            .then(bytes => process.stdout.write(bytes), () => { process.exitCode = 1; });'''
        saved = docker('exec', service, 'node', '-e', export, pulled['Id'])
        with tarfile.open(fileobj=io.BytesIO(saved)) as archive:
            rows = json.load(archive.extractfile('manifest.json'))
            assert len(rows) == 1
            assert digest(archive.extractfile(rows[0]['Config']).read()) == digest(config)
    finally:
        if name in docker('container', 'ls', '-a', '--format', '{{.Names}}').decode().split():
            f.remove_owned('container', name)
        if tag in docker('image', 'ls', '--format', '{{.Repository}}:{{.Tag}}').decode().split():
            row = json.loads(docker('image', 'inspect', tag))[0]
            assert row['Config']['Labels']['io.docketeer.fixture'] == f.prefix and row['RepoTags'] == [tag]
            docker('image', 'rm', '--no-prune', tag)
