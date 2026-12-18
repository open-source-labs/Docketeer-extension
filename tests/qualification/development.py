"""Run the native development entrypoint, Vite proxy and SQLite on private fixture resources."""
import json
import sys
from fixture import Fixture, docker, wait

CHECK = """
const fs = require('node:fs'), assert = require('node:assert/strict');
async function run() {
  const address = 'http://127.0.0.1:4000';
  const page = await fetch(address);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /@vite\\/client/);
  assert.equal((await fetch(address+'/src/index.tsx')).status, 200);
  const endpoint = address+'/api/docker/image/history/osv';
  assert.equal((await fetch(endpoint)).status, 401);
  const directory = fs.readdirSync('/tmp').find(name => name.startsWith('docketeer-browser-'));
  const file = '/tmp/'+directory+'/.env.docketeer-token';
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const headers = {Origin:address, Authorization:'Bearer '+fs.readFileSync(file,'utf8').trim()};
  assert.equal((await fetch(endpoint,{headers:{...headers,Origin:'https://other.invalid'}})).status, 403);
  const index = await fetch(endpoint,{headers});
  assert.equal(index.status, 200);
  assert.deepEqual((await index.json()).rows, []);
  const id = 'sha256:'+'a'.repeat(64);
  const {osvVersion,osvConfig,osvSource} = require('./dist/contracts/osv');
  const item = {ID:id, ScanName:'fixture', scanId:require('node:crypto').randomUUID(), findings:[], Vulnerabilities:{},
    provenance:{engine:'osv',version:osvVersion,source:osvSource,configuration:osvConfig,image:id,archiveIdentity:id,
      platform:'linux/'+(process.arch==='arm64'?'arm64':'amd64'),discoveredAt:1,completedAt:1,coverage:'discovered-package-versions',
      completeness:'unsupported',freshness:'unknown',discovered:0,queried:0,skipped:0,extractionWarnings:false}};
  const saved = await fetch(address+'/api/docker/image/savescan',{method:'POST',headers:{...headers,'content-type':'application/json'},
    body:JSON.stringify({timeStamp:'development fixture', imagesList:[item]})});
  assert.equal(saved.status,200);
  console.log((await saved.json()).id);
}
run().catch(err=>{console.error(err.message);process.exitCode=1});
"""


def main(image):
    with Fixture(network=False) as f:
        data = f.volume('development') + ':/var/lib/docketeer'
        app = f.run(image, '--cap-drop','ALL','--security-opt','no-new-privileges','--tmpfs','/tmp',
                    '-e','MODE=browser','-e','DOCKETEER_DEV_HOST=0.0.0.0','-v',data)
        wait(lambda: docker('exec',app,'node','-e',"""
            fetch('http://127.0.0.1:4000/api/docker/image/history/osv').then(r=>process.exit(r.status===401?0:1),()=>process.exit(1))""")==b'')
        record = docker('exec',app,'node','-e',CHECK).decode().strip()
        docker('stop','--time','12',app)
        state = json.loads(docker('inspect','-f','{{json .State}}',app))
        assert not state['OOMKilled'] and state['ExitCode'] == 0, state
        # A killed process can leave committed WAL frames. Require an independently readable, checkpointed record.
        docker('run','--rm','--network','none','--read-only','--tmpfs','/tmp','--label',f.label,'-v',data+':ro',
               '--entrypoint','node',image,'-e',"""
                 const fs=require('fs'),assert=require('node:assert/strict'),file='/var/lib/docketeer/history.sqlite';
                 assert.ok(!fs.statSync(file+'-wal',{throwIfNoEntry:false})?.size);
                 fs.copyFileSync(file,'/tmp/read.sqlite');
                 const db=new(require('node:sqlite').Database)('/tmp/read.sqlite',{readOnly:true});
                 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM native_records WHERE id=?').get(process.argv[1]).n,1);
                 db.close();""",record)
        # A failed API child must stop Vite and surface an error to the operator.
        docker('start',app)
        wait(lambda: docker('exec',app,'node','-e',"""
            fetch('http://127.0.0.1:4000/api/docker/image/history/osv').then(r=>process.exit(r.status===401?0:1),()=>process.exit(1))""")==b'')
        docker('exec',app,'node','-e',r"""
            const fs=require('fs'),assert=require('assert/strict');
            const children=fs.readFileSync('/proc/1/task/1/children','utf8').trim().split(/\s+/);
            const api=children.filter(id=>fs.readFileSync('/proc/'+id+'/cmdline','utf8').split('\x00').includes('dist/server.js'));
            assert.equal(api.length,1);process.kill(Number(api[0]),'SIGKILL');""")
        wait(lambda: docker('inspect','-f','{{.State.Status}}',app).strip()==b'exited', 20)
        assert docker('wait',app).strip()==b'1'
        print(f'Verified Vite UI, 401/403/200 authenticated proxy, fresh database, committed record and checkpointed shutdown (exit {state["ExitCode"]}).')


if __name__ == '__main__':
    main(sys.argv[1])
