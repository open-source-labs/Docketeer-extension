"""Verify package target isolation. Neither responder has access to any Engine."""
import hashlib
import json
import sys

from engine_routes import REQUEST
from fixture import Fixture, docker, wait

SOCKET = 'unix:///var/run/docker.sock'
SERVER = r"""
const [address, identity] = process.argv.slice(1);
const fs = require('node:fs');
const server = require('node:http').createServer((req,res) => {
  fs.appendFileSync('/tmp/requests', req.method + '\n');
  if (identity && req.headers['x-fixture-identity'] !== identity) return res.writeHead(403).end();
  if (req.url === '/version') return res.end(JSON.stringify({ApiVersion:'1.56', MinAPIVersion:'1.44'}));
  if (req.method === 'GET' && req.url === '/v1.51/containers/fixture/json') return res.end(JSON.stringify({Id:'b'.repeat(64)}));
  res.writeHead(405).end();
});
server.listen(address.startsWith('/') ? address : Number(address), () => fs.writeFileSync('/tmp/ready','1'));
"""
READ = ['GET', 'container/fixture/inspect', None]
REMOVALS = [['DELETE', path, None] for path in ['container/fixture', 'image/fixture', 'volume/fixture',
                                                'network/resource/fixture', 'network/prune', 'system/prune']]


def check(image):
    with Fixture() as f:
        remote = f.run(image, '--cap-drop', 'ALL', '--read-only', '--tmpfs', '/tmp', '--entrypoint', 'node',
                       command=['-e', SERVER, '2375'], alias='remote-engine')
        endpoint = 'tcp://remote-engine:2375'
        cases = [
            ('ordinary mount', {}, {}, 200),
            ('stored remote', {'currentContext': 'away'}, {}, 409),
            ('stored local', {'currentContext': 'here'}, {}, 200),
            ('explicit remote context', {}, {'DOCKER_CONTEXT': 'away'}, 409),
            ('explicit local host over saved remote', {'currentContext': 'away'}, {'DOCKER_HOST': SOCKET}, 200),
            ('explicit default over saved remote', {'currentContext': 'away'}, {'DOCKER_CONTEXT': 'default'}, 200),
            ('explicit remote host', {}, {'DOCKER_HOST': endpoint}, 409),
            ('conflicting settings', {}, {'DOCKER_HOST': SOCKET, 'DOCKER_CONTEXT': 'away'}, 409),
            ('protected local socket', {'HttpHeaders': {'X-Fixture-Identity': 'restricted'}}, {}, 200),
            ('unavailable context', {}, {'DOCKER_CONTEXT': 'missing'}, 409),
            ('malformed context', {'currentContext': 123}, {}, 409),
            ('alternate socket', {}, {'DOCKER_HOST': 'unix:///tmp/other.sock'}, 409),
            ('empty guest configuration', None, {}, 503),
            ('malformed endpoint TLS', {'currentContext': 'invalid'}, {}, 409),
            ('unavailable mount', {}, {}, 503),
        ]
        for desc, config, env, status in cases:
            cfg = f.path / desc
            cfg.mkdir()
            for name, host in [('away', endpoint), ('here', SOCKET), ('invalid', SOCKET)]:
                folder = cfg / 'contexts/meta' / hashlib.sha256(name.encode()).hexdigest()
                folder.mkdir(parents=True)
                settings = {'Host': host, **({'SkipTLSVerify': 'false'} if name == 'invalid' else {})}
                (folder / 'meta.json').write_text(json.dumps({'Name': name, 'Endpoints': {'docker': settings}}))
            (cfg / 'config.json').write_text('' if config is None else json.dumps(config))
            options = [part for k, v in env.items() for part in ('-e', k + '=' + v)]
            service = f.run(image, '--cap-drop', 'ALL', '--read-only', '--tmpfs', '/run/guest-services', '--tmpfs', '/var/lib/docketeer:mode=0700', '--tmpfs', '/tmp',
                            '--tmpfs', '/var/run', '-v', str(cfg) + ':/fixture:ro', '-e', 'DOCKER_CONFIG=/fixture', *options)
            mounted = desc != 'unavailable mount'
            denied = mounted and status != 200
            if mounted:
                identity = ['restricted'] if config and 'HttpHeaders' in config else []
                docker('exec', '-d', service, 'node', '-e', SERVER, '/var/run/docker.sock', *identity)
            files = ['/run/guest-services/backend.sock'] + (['/tmp/ready'] if mounted else [])
            wait(lambda: docker('exec', service, 'node', '-e',
                                "process.exit(process.argv.slice(1).every(p=>require('node:fs').existsSync(p))?0:1)", *files) == b'')
            if status in (200, 409):
                diag = ['GET', 'system/target', None]
                code, body = json.loads(docker('exec', '-i', service, 'node', '-e', REQUEST, data=json.dumps(diag).encode()))
                assert code == 200 and json.loads(body) == {'unsupported': status == 409}
                cap = ['GET', 'system/data-capacity', None]
                code, body = json.loads(docker('exec', '-i', service, 'node', '-e', REQUEST, data=json.dumps(cap).encode()))
                assert code == status, (desc, code, body)
                if status == 200:
                    assert json.loads(body) == {'capacity': None}  # tmpfs is not durable capacity
            for action in ([READ, *REMOVALS] if denied else [READ]):
                code, body = json.loads(docker('exec', '-i', service, 'node', '-e', REQUEST, data=json.dumps(action).encode()))
                assert code == status, (desc, action, code, body)
                if code == 200:
                    assert json.loads(body)['Id'] == 'b' * 64
                else:
                    assert ('configuration' if config is None else 'Desktop') in body, (desc, body)
            if denied:
                docker('exec', service, 'node', '-e', "if(require('node:fs').existsSync('/tmp/requests'))process.exit(1)")
            docker('stop', '-t', '2', service)
            print(desc, status, flush=True)
        docker('exec', remote, 'node', '-e', "if(require('node:fs').existsSync('/tmp/requests'))process.exit(1)")


if __name__ == '__main__':
    check(sys.argv[1])
