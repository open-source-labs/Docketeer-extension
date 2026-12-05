"""Exercise the release archive reader with real OCI blobs, without a Docker daemon."""
import gzip
import hashlib
import io
import json
import runpy
import tarfile
import tempfile
import unittest
from pathlib import Path

inspect = runpy.run_path(str(Path(__file__).resolve().parents[2] / 'extension/inspect-archive.py'))['inspect']


def add_file(archive, name, data):
    entry = tarfile.TarInfo(name)
    entry.size = len(data)
    archive.addfile(entry, io.BytesIO(data))


def fixture(path, wrong_diffid=False, corrupt=False):
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode='w') as layer:
        add_file(layer, 'fixture', b'fixture')
    blobs = {}

    def blob(data):
        digest = hashlib.sha256(data).hexdigest()
        blobs['blobs/sha256/' + digest] = data
        return {'digest': 'sha256:' + digest, 'size': len(data)}

    manifests = []
    for i, arch in enumerate(['amd64', 'arm64']):
        compressed = gzip.compress(raw.getvalue(), mtime=i)
        layer = blob(compressed)
        diffid = 'sha256:' + hashlib.sha256(raw.getvalue()).hexdigest()
        config = {'architecture': arch, 'rootfs': {'diff_ids': ['incorrect' if wrong_diffid else diffid]}}
        manifest = {'layers': [layer], 'config': blob(json.dumps(config).encode())}
        manifests.append({**blob(json.dumps(manifest).encode()), 'platform': {'os': 'linux', 'architecture': arch}})
    if corrupt:
        blobs['blobs/sha256/' + layer['digest'][7:]] = bytes(layer['size'])
    with tarfile.open(path, 'w') as output:
        add_file(output, 'index.json', json.dumps({'manifests': manifests}).encode())
        for name, data in blobs.items():
            add_file(output, name, data)


class ArchiveTest(unittest.TestCase):
    def test_compressed_and_extracted_identities(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'fixture.tar'
            for wrong_id, corrupt, error in [(False, False, None), (True, False, 'diffIDs'), (False, True, 'corrupt')]:
                with self.subTest(separate=wrong_id, corrupt=corrupt):
                    fixture(path, wrong_id, corrupt)
                    if error:
                        with self.assertRaisesRegex(ValueError, error):
                            inspect(path)
                    else:
                        self.assertEqual(set(inspect(path)['configs']), {'amd64', 'arm64'})


if __name__ == '__main__':
    unittest.main()
