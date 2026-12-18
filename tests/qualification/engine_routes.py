"""Exercise the production guest API against resources owned by this invocation."""
import json
import os
import subprocess
import sys
import uuid
from urllib.parse import quote

from fixture import Fixture, docker, wait
from pull_fixture import cold_pull

REQUEST = """
const [method, path, body] = JSON.parse(require('node:fs').readFileSync(0));
const req = require('node:http').request({socketPath:'/run/guest-services/backend.sock',
  method, path:'/api/docker/'+path, headers:{'content-type':'application/json'}}, res => {
  const chunks = [];
  res.on('data', chunk => chunks.push(chunk));
  res.on('end', () => console.log(JSON.stringify([res.statusCode, Buffer.concat(chunks).toString()])));
});
req.on('error', () => process.exit(1));
req.end(body === null ? undefined : JSON.stringify(body));
"""


def check(image):
    with Fixture() as f:
        service = f.run(image, '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
                        '--tmpfs', '/run/guest-services', '--tmpfs', '/var/lib/docketeer:mode=0700', '-v', '/var/run/docker.sock:/var/run/docker.sock:ro')
        target = f.run(image, '--cap-drop', 'ALL', '--read-only', '--entrypoint', 'node',
                       command=['-e', "console.log('fixture-out');console.error('fixture-err');setInterval(()=>{}, 60000)"])

        def api(method, path, status, body=None):
            code, text = json.loads(docker('exec', '-i', service, 'node', '-e', REQUEST,
                                           data=json.dumps([method, path, body]).encode()))
            assert code == status, (method, path, code, status)
            return json.loads(text) if status == 200 or (status == 201 and text.startswith('{')) else None

        wait(lambda: api('GET', 'container/' + target + '/inspect', 200)['Id'] == target)
        from writable_layer import check_layers
        check_layers(f, image, api)
        environment = api('GET', 'system/resources', 200)['resources']
        capacity = json.loads(docker('info', '--format', '{{json .}}'))
        assert environment['cpuCount'] == capacity['NCPU'] and environment['memoryTotal'] == capacity['MemTotal']
        if environment['memoryAvailable'] is not None:
            assert 0 <= environment['memoryAvailable'] <= environment['memoryTotal']
        detail = api('GET', 'container/' + target + '/inspect', 200)
        assert detail['Config']['Labels']['io.docketeer.fixture'] == f.prefix
        api('POST', 'container/bashed', 404, {'id': target})

        def sample(selector):
            row = api('POST', 'container/stats', 200, {'id': selector, 'token': str(uuid.uuid4())})
            assert row['id'] == target and row['started'] == detail['State']['StartedAt']
            assert int(row['memory']) >= int(row['workingSet']) and int(row['limit']) > 0
            return row

        prefix = sample(target[:12])
        assert prefix['cpuPercent'] is not None and prefix['cpuPercent'] >= 0 and int(prefix['pids']) > 0

        # The dashboard uses full IDs for one-shot reads. CPU needs a second observation.
        first = sample(target)

        def next_cpu():
            row = sample(target)
            return row if row['time'] != first['time'] and row['cpuPercent'] is not None else None

        assert wait(next_cpu, 10)['cpuPercent'] >= 0
        early = str(uuid.uuid4())
        api('POST', 'container/stats/cancel', 204, {'token': early})
        api('POST', 'container/stats', 409, {'id': target, 'token': early})
        ident = detail['Image']
        assert api('GET', 'image/' + quote(ident, safe='') + '/inspect', 200)['Id'] == ident
        logs = api('GET', 'container/logs?containerNames=' + target + '&start=2000-01-01T00:00:00.000000001Z', 200)
        for stream, expected in [('stdout', 'fixture-out'), ('stderr', 'fixture-err')]:
            assert [(r['containerName'], r['logMsg'].strip()) for r in logs[stream]] == [(target, expected)]
        listed = [r for r in api('GET', 'container/running', 200) if r['ID'] == target[:12]]
        assert len(listed) == 1 and listed[0]['Names'] == detail['Name'].lstrip('/')
        assert listed[0]['ImageID'] == ident
        assert f.label in listed[0]['Labels'] and listed[0]['State'] == 'running'
        members = [r for r in api('GET', 'network/container', 200) if r['networkId'] == f.network]
        assert len(members) == 1 and target in {c['ID'] for c in members[0]['containers']}
        for action, status, running in [('stop', 203, False), ('stop', 203, False),
                                        ('start', 201, True), ('start', 201, True)]:
            api('POST', 'container/' + action, status, {'id': target})
            assert json.loads(docker('inspect', '-f', '{{.State.Running}}', target)) == running

        # Create a network through the API, operate by its immutable acknowledgement and
        # remove only if the returned identity and the random requested name both match.
        name = f.prefix + '-created'
        created = api('POST', 'network', 201, {'networkName': name})['hash'].strip()
        network = json.loads(docker('network', 'inspect', created))[0]
        assert network['Id'] == created and network['Name'] == name
        try:
            api('POST', 'network/container', 201, {'networkName': created, 'containerName': target})
            assert target in json.loads(docker('network', 'inspect', created))[0]['Containers']
            api('DELETE', 'network/removeContainer?networkName=' + created + '&containerName=' + target, 204)
            assert target not in (json.loads(docker('network', 'inspect', created))[0]['Containers'] or {})
            assert api('DELETE', 'network/resource/' + created, 200)['hash'].strip() == created
        finally:
            if created in docker('network', 'ls', '--no-trunc', '-q').decode().split():
                if target in json.loads(docker('network', 'inspect', created))[0]['Containers']:
                    docker('network', 'disconnect', created, target)
                docker('network', 'rm', created)

        # Name this disposable volume uniquely and verify ownership before both deletion paths.
        volume = f.prefix + '-remove'
        docker('volume', 'create', '--label', f.label, volume)
        try:
            assert json.loads(docker('volume', 'inspect', volume))[0]['Labels']['io.docketeer.fixture'] == f.prefix
            volumes = [v for v in api('GET', 'volume', 200) if v['Name'] == volume]
            assert len(volumes) == 1 and volumes[0]['Labels'] == f.label
            assert api('GET', 'volume/' + volume + '/containers', 200) == []
            with Fixture(network=False) as member_fixture:
                member = member_fixture.run(image, '--cap-drop', 'ALL', '--read-only', '--entrypoint', 'node',
                                            '--mount', f'type=volume,source={volume},target=/fixture-volume',
                                            command=['-e', 'process.exit(0)'])
                assert docker('wait', member).strip() == b'0'
                memberships = [v for v in api('GET', 'volume/memberships', 200) if v['Name'] == volume]
                assert len(memberships) == 1
                assert [(c['ID'], c['State']) for c in memberships[0]['containers']] == [(member, 'exited')]
            assert [v['containers'] for v in api('GET', 'volume/memberships', 200) if v['Name'] == volume] == [[]]
            api('DELETE', 'volume/' + volume, 204)
            api('DELETE', 'volume/' + volume, 404)
        finally:
            if volume in docker('volume', 'ls', '-q').decode().split():
                f.remove_owned('volume', volume)

        # An in-use resource must survive a failed removal.
        api('DELETE', 'container/' + target, 500)
        assert json.loads(docker('inspect', '-f', '{{.State.Running}}', target))

        # Commit only this invocation's synthetic, read-only workload. The image
        # label and immutable image ID identify any partially created container.
        for exit_code, expected in [(0, 201), (3, 500)]:
            tag = f.prefix + ':run-' + str(exit_code)
            name = f.prefix + '-launch-' + str(exit_code)
            script = "console.log('stdout');console.error('stderr');process.exit(" + str(exit_code) + ")"
            docker('commit', '--pause=false', '--change', 'ENTRYPOINT ["/nodejs/bin/node"]',
                                 '--change', 'CMD ' + json.dumps(['-e', script]), target, tag)
            image_record = json.loads(docker('image', 'inspect', tag))[0]
            assert image_record['RepoTags'] == [tag] and image_record['Config']['Labels']['io.docketeer.fixture'] == f.prefix
            owned_image = image_record['Id']
            try:
                api('POST', 'image/run', expected, {'imageName': tag, 'containerName': name})
                launched = json.loads(docker('container', 'inspect', name))[0]
                assert launched['Image'] == owned_image and launched['Config']['Labels']['io.docketeer.fixture'] == f.prefix
                assert launched['State']['Status'] == 'exited' and launched['State']['ExitCode'] == exit_code
                api('DELETE', 'container/' + launched['Id'], 204)
            finally:
                if name in docker('ps', '-a', '--format', '{{.Names}}').decode().split():
                    row = json.loads(docker('container', 'inspect', name))[0]
                    assert row['Image'] == owned_image
                    f.remove_owned('container', row['Id'])
                assert json.loads(docker('image', 'inspect', tag))[0]['Id'] == owned_image
                docker('image', 'rm', '--no-prune', tag)

        with open(__file__.replace('engine_routes.py', 'engine_streams.cjs'), 'rb') as src:
            docker('exec', '-i', service, 'node', '-', target, f.prefix, data=src.read())
        cold_pull(f, image, service, api)

        # The packaged CLI baseline formatted timestamps in UTC. Match that
        # display timezone when the independent reference runs on the host.
        def reference_cli(*args):
            return subprocess.check_output(['docker', *args], env=dict(os.environ, TZ='UTC'))
        reference = json.loads(reference_cli('ps', '--filter', 'id=' + target, '--format', '{{json .}}'))
        # Older host clients join the Go label map in random iteration order.
        # Compare the pinned client's sorted rendering using independent CLI inspection.
        labels = json.loads(reference_cli('container', 'inspect', '--format', '{{json .Config.Labels}}', target))
        reference['inspectedLabels'] = labels
        cli_images = [row for line in reference_cli('images', '--no-trunc', '--format', '{{json .}}').splitlines()
                      if (row := json.loads(line))['ID'] == ident]
        with open(__file__.replace('engine_routes.py', 'engine_timings.cjs'), 'rb') as src:
            print(docker('exec', '-i', service, 'node', '-', target,
                         json.dumps(reference), json.dumps(cli_images), data=src.read()).decode().strip())


if __name__ == '__main__':
    check(sys.argv[1])
