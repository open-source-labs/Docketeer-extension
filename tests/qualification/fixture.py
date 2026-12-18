"""Disposable Docker fixtures. All mutations target resources allocated in this run."""
import subprocess
import tempfile
import time
import uuid
from contextlib import ExitStack
from pathlib import Path

if not __debug__:
    raise RuntimeError('Qualification requires Python assertions. Unset PYTHONOPTIMIZE and omit -O.')

ROOT = Path(__file__).resolve().parents[2]


def docker(*args, data=None):
    return subprocess.run(['docker', *args], input=data, stdout=subprocess.PIPE, check=True).stdout


def wait(check, seconds=60, *, interval=0.5):
    deadline = time.monotonic() + seconds
    while True:
        try:
            result = check()
            if result:
                return result
        except (OSError, ValueError, subprocess.CalledProcessError):
            pass
        if time.monotonic() >= deadline:
            raise AssertionError('service readiness timed out')
        time.sleep(interval)


class Fixture(ExitStack):
    def __init__(self, network=True):
        super().__init__()
        self.prefix = 'docketeer-test-' + uuid.uuid4().hex
        self.label = 'io.docketeer.fixture=' + self.prefix
        self.path = Path(self.enter_context(tempfile.TemporaryDirectory(prefix=self.prefix)))
        self.network = 'none'
        if network:
            self.network = docker('network', 'create', '--label', self.label, self.prefix).decode().strip()
            self.callback(self.remove_owned, 'network', self.network)

    def remove_owned(self, kind, ident):
        labels = '.Config.Labels' if kind == 'container' else '.Labels'
        owner = docker(kind, 'inspect', '-f', '{{index ' + labels + ' "io.docketeer.fixture"}}', ident)
        if owner.decode().strip() != self.prefix:
            raise ValueError(f'refusing to remove {kind} with different fixture owner')
        flags = ['-fv'] if kind == 'container' else []
        docker(kind, 'rm', *flags, ident)

    def volume(self, suffix):
        name = self.prefix + '-' + suffix
        docker('volume', 'create', '--label', self.label, name)
        label = docker('volume', 'inspect', '-f', '{{index .Labels "io.docketeer.fixture"}}', name).decode().strip()
        if label != self.prefix:
            raise ValueError('volume ownership mismatch')
        self.callback(self.remove_owned, 'volume', name)
        return name

    def run(self, image, *options, command=(), alias=None):
        args = ['--network', self.network, '--label', self.label, '--name', self.prefix + '-' + uuid.uuid4().hex[:8]]
        if alias:
            args += ['--network-alias', alias]
        ident = docker('create', *args, *options, image, *command).decode().strip()
        self.callback(self.remove_owned, 'container', ident)
        docker('start', ident)
        return ident


REQUEST = """
const fs = require('node:fs'), http = require('node:http');
const [path, body, copies] = JSON.parse(fs.readFileSync(0));
function request() {
  return new Promise((resolve,reject) => {
    const req = http.request({socketPath:'/run/guest-services/backend.sock',path,
      method:body === null ? 'GET':'POST',headers:{'content-type':'application/json'}}, res => {
      const chunks=[];
      res.on('data',chunk=>chunks.push(chunk));
      res.on('end',()=>resolve([res.statusCode, Buffer.concat(chunks).toString()]));
    });
    req.on('error',reject).end(body === null ? undefined:JSON.stringify(body));
  });
}
Promise.all(Array.from({length:copies},request)).then(rows=>console.log(JSON.stringify(rows)))
  .catch(()=>process.exit(1));
"""
