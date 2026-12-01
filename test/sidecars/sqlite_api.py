"""Exercise packaged fresh SQLite, denied reads, transaction recovery and verified independent copies."""
import json
import subprocess
import sys

from fixture import Fixture, REQUEST, ROOT, docker, wait

sys.path.insert(0, str(ROOT / 'tools/sqlite'))
from copy_store import copy_store

DATA = '/var/lib/docketeer'


def restore_copy(f, image, volume, names):
    # Call after stopping the only service that writes this fixture's volume.
    # Refuse an uncheckpointed WAL or hot rollback journal before transport.
    restored = f.volume('restored')
    for directory in ('source', 'backup', 'dest'):
        (f.path / directory).mkdir(mode=0o700)
    for name in names:
        source = f.path / 'source' / name
        source.write_bytes(docker('run', '--rm', '--network', 'none', '--label', f.label,
            '-v', volume + ':/data:ro', '--entrypoint', 'node', image, '-e', """
              const fs=require('node:fs'),path='/data/'+process.argv[1];
              for(const suffix of ['-wal','-journal']) if(fs.statSync(path+suffix,{throwIfNoEntry:false})?.size) process.exit(1);
              process.stdout.write(fs.readFileSync(path));""", name))
        source.chmod(0o600)
        backup = f.path / 'backup' / name
        copy_store(source, backup)
        destination = f.path / 'dest' / name
        copy_store(backup, destination)
        docker('run', '--rm', '-i', '--network', 'none', '--label', f.label, '-v', restored + ':' + DATA,
               '--entrypoint', 'node', image, '-e', """
               const fs=require('node:fs');
               fs.writeFileSync('/var/lib/docketeer/'+process.argv[1],fs.readFileSync(0),{flag:'wx',mode:0o600});""",
               name, data=destination.read_bytes())
        for suffix in ('', '-wal', '-shm', '-journal'):
            marker = f.path / 'dest' / (name + suffix)
            if suffix:
                destination.unlink(missing_ok=True)
                marker.write_bytes(b'preserve')
            try:
                copy_store(backup, destination)
            except ValueError:
                pass
            else:
                raise AssertionError('Existing SQLite path was replaced')
            if suffix:
                assert marker.read_bytes() == b'preserve' and not destination.exists()
                marker.unlink()
    return restored


def main(image):
    with Fixture(network=False) as f:
        volume = f.volume('data')
        app = f.run(image, '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
                    '--tmpfs', '/run/guest-services', '--tmpfs', '/tmp', '-v', volume + ':' + DATA)
        def request(path):
            return json.loads(docker('exec','-i',app,'node','-e',REQUEST,data=json.dumps(['/api/'+path,None,1]).encode()))[0]
        def index():
            code, body = request('docker/image/history/osv')
            return json.loads(body) if code == 200 else None
        assert wait(index)['rows'] == []
        capacity = json.loads(request('docker/system/data-capacity')[1])['capacity']
        assert int(capacity['total']) > 0 and sum(int(capacity[k]) for k in ('available','used','reserved')) == int(capacity['total'])
        denied = subprocess.run(['docker','exec','-u','65532:65532',app,'node','-e',"""
            try{require('node:fs').readFileSync('/var/lib/docketeer/history.sqlite')}catch(e){process.exit(e.code==='EACCES'?0:2)}process.exit(1)"""])
        assert denied.returncode == 0
        docker('exec','-d',app,'node','-e',"""
            const db=new(require('node:sqlite').Database)('/var/lib/docketeer/history.sqlite');
            db.exec("BEGIN IMMEDIATE; INSERT INTO native_records VALUES('vulnerability.osv.v1','uncommitted',1,'{}')");
            require('node:fs').writeFileSync('/tmp/writer','ready');setInterval(()=>{},1000);""")
        wait(lambda: docker('exec',app,'node','-e',"process.exit(require('fs').existsSync('/tmp/writer')?0:1)")==b'')
        assert index()['rows'] == []
        docker('kill',app)
        docker('start',app)
        assert wait(index)['rows'] == []
        docker('stop',app)
        assert docker('inspect','-f','{{.State.ExitCode}}',app).strip()==b'0'
        restored = restore_copy(f, image, volume, ('history.sqlite',))
        app = f.run(image, '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
                    '--tmpfs', '/run/guest-services', '-v', restored + ':' + DATA)
        assert wait(index)['rows'] == []
        print('Fresh volume, private file, capacity accounting, WAL reader isolation, SIGKILL rollback and restored-volume startup passed.')


if __name__ == '__main__':
    main(sys.argv[1])
