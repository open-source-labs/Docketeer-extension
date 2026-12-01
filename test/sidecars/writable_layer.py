"""Compare only fixture-owned containers. The production API never reads private daemon files."""
from fixture import docker, wait


def check_layers(f, image, api):
    target = f.run(image, '--cap-drop', 'ALL', '--log-driver', 'json-file', '-v', f.volume('layer') + ':/data',
                   '--entrypoint', 'node', command=['-e', 'setInterval(()=>{},60000)'])
    path = 'container/' + target + '/writable-layer'
    def size():
        result = api('GET',path,200)
        assert result['metric'] == 'docker.container.writable_layer_bytes.v1' and result['id'] == target
        assert result['observedAt'].endswith('Z')
        return int(result['bytes'])
    def write(where):
        docker('exec',target,'node','-e','require("fs").writeFileSync(process.argv[1],Buffer.alloc(1048576,97))',where)
    assert any(row['id']==target for row in api('GET','container/identities',200))
    initial = size()
    write('/proc/1/fd/1')
    assert len(docker('logs',target)) >= 1048576 and size() == initial
    write('/data/volume-bytes')
    assert size() == initial
    write('/writable-bytes')
    stored = wait(lambda: (n if (n:=size()) >= initial + 1048576 else None))
    assert stored == int(docker('inspect','--size','--format','{{.SizeRw}}',target))
    docker('stop','--time','1',target)
    assert size() == stored
    docker('start',target)
    assert size() == stored
    readonly = f.run(image,'--read-only','--cap-drop','ALL','--entrypoint','node',
                     command=['-e','setInterval(()=>{},60000)'])
    readonly_path = 'container/' + readonly + '/writable-layer'
    # Some snapshotters allocate a directory block even for an untouched read-only root.
    baseline = str(int(docker('inspect','--size','--format','{{.SizeRw}}',readonly)))
    assert api('GET',readonly_path,200)['bytes'] == baseline
    docker('exec', readonly, 'node', '-e', '''
        require('node:assert/strict').throws(
          () => require('node:fs').writeFileSync('/fixture-readonly-probe', '1'), { code: 'EROFS' });
    ''')
    assert api('GET',readonly_path,200)['bytes'] == baseline
    print(f'Writable Layer Size bytes before/log/volume/file/stop/start: {initial}/{initial}/{initial}/{stored}/{stored}/{stored}. Read-only control: {baseline} bytes, write denied.',flush=True)
