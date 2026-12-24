"""Inspect the release OCI layout in place, without loading or extracting images."""
import gzip
import hashlib
import json
import re
import sys
import tarfile


def inspect(path):
    with tarfile.open(path, 'r:') as archive:
        verified = set()

        def blob(descriptor):
            digest = descriptor['digest']
            if not re.fullmatch(r'sha256:[0-9a-f]{64}', digest):
                raise ValueError('invalid OCI digest')
            entry = archive.getmember('blobs/sha256/' + digest[7:])
            if not entry.isfile() or entry.size != descriptor['size']:
                raise ValueError('incorrect OCI blob size or type: ' + digest)
            stream = archive.extractfile(entry)
            if digest not in verified:
                checksum = hashlib.sha256()
                while chunk := stream.read(1024 * 1024):
                    checksum.update(chunk)
                if checksum.hexdigest() != digest[7:]:
                    raise ValueError('corrupt OCI blob: ' + digest)
                verified.add(digest)
                stream.seek(0)
            return stream

        index = json.load(archive.extractfile('index.json'))
        if len(index['manifests']) == 1:
            index = json.load(blob(index['manifests'][0]))
        configs = {}
        diff_ids = {}
        for descriptor in index['manifests']:
            manifest = json.load(blob(descriptor))
            config = json.load(blob(manifest['config']))
            if descriptor['platform']['os'] != 'linux':
                for layer in manifest['layers']:
                    blob(layer).close()
                continue
            arch = descriptor['platform']['architecture']
            configs[arch] = config
            raw = []
            for layer in manifest['layers']:
                with blob(layer) as packed:
                    if layer['digest'] not in diff_ids:
                        checksum = hashlib.sha256()
                        with gzip.GzipFile(fileobj=packed) as unpacked:
                            while chunk := unpacked.read(1024 * 1024):
                                checksum.update(chunk)
                        diff_ids[layer['digest']] = 'sha256:' + checksum.hexdigest()
                raw.append(diff_ids[layer['digest']])
            if raw != config['rootfs']['diff_ids']:
                raise ValueError('Uncompressed layer diffIDs do not match image config')
        return {'index': index, 'configs': configs}


if __name__ == '__main__':
    print(json.dumps(inspect(sys.argv[1])))
