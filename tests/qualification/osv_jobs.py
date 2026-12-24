"""Exercise the OSV candidate with an immutable, public synthetic image and private SQLite volume."""
import argparse
import json
import threading
import subprocess
import sys
from fixture import Fixture, REQUEST, docker, wait
from sqlite_api import restore_copy

# Exercise the actual application router without starting a collector on non-fixture workloads.
SERVE = """const listener=require('./dist/app').createApp(false).listen('/run/guest-services/backend.sock');
process.once('SIGTERM',()=>listener.close(async()=>{await require('./dist/db/history').closeHistory();process.exit(0);}));"""

def archive_identity(app, target):
    # On a containerd store the immutable tag selection can be an OCI index.
    # The job must inspect the exact local platform manifest exported from it.
    image = json.loads(docker('image', 'inspect', target))[0]
    assert image['Id'] == target
    descriptor = image.get('Descriptor', {}).get('mediaType')
    if descriptor not in ('application/vnd.oci.image.index.v1+json',
                           'application/vnd.docker.distribution.manifest.list.v2+json'):
        return target
    query = REQUEST.replace('/run/guest-services/backend.sock', '/var/run/docker.sock')
    path = '/v1.51/images/' + target + '/json?manifests=true'
    [(code, raw)] = json.loads(docker('exec', '-i', app, 'node', '-e', query,
                                      data=json.dumps([path, None, 1]).encode()))
    image = json.loads(raw)
    assert code == 200 and image['Id'] == target
    local = []
    for manifest in image['Manifests']:
        if manifest['Kind'] == 'image' and manifest['Available']:
            selected = manifest['ImageData']['Platform']
            if (selected['os'], selected['architecture']) == (image['Os'], image['Architecture']) and (
                    not image.get('Variant') or selected.get('variant') == image['Variant']):
                assert manifest['ID'] == manifest['Descriptor']['digest']
                local.append(manifest['ID'])
    assert len(local) == 1, local
    return local[0]

class ScanFixture(Fixture):
    def __init__(self):
        super().__init__()
        self.parents = {}
        self.observed = {}
        self.retained = set()

    def remove_owned(self, kind, ident):
        if kind == 'volume' and ident in self.retained:
            return
        super().remove_owned(kind, ident)

    def observe(self, parent, job):
        # These identities are used only to verify absence. The packaged recovery
        # independently checks its receipt, parent, job, labels and mount before deletion.
        if job['Config']['Labels'].get('io.docketeer.scan-parent') != parent:
            raise AssertionError('Observed job has another scan parent')
        self.observed[job['Id']] = job['Mounts'][0]['Name']

    def recover_failed_check(self):
        for parent, (image, _) in self.parents.items():
            state = json.loads(docker('container', 'inspect', parent))[0]
            if (state['Id'] != parent or state['Image'] != image
                    or state['Config']['Labels'].get('io.docketeer.fixture') != self.prefix):
                raise ValueError('Scanner fixture parent ownership changed')
            if state['State']['Running']:
                docker('container', 'stop', '--time', '1', parent)

        for image, data in set(self.parents.values()):
            label = docker('volume', 'inspect', '-f', '{{index .Labels "io.docketeer.fixture"}}', data)
            if label.decode().strip() != self.prefix:
                raise ValueError('Scanner fixture data ownership changed')
            # A fresh backend process can recover a stopped parent's durable receipts.
            docker('run', '--rm', '--network', 'none', '--label', self.label,
                   '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
                   '-v', data + ':/var/lib/docketeer', '-v', '/var/run/docker.sock:/var/run/docker.sock:ro',
                   '--entrypoint', 'node', image, '-e',
                   "require('./dist/controllers/osv/job').recoverAtStartup().catch(()=>process.exitCode=1)")
        for parent in self.parents:
            wait(lambda: not docker('ps', '-aq', '--filter', 'label=io.docketeer.scan-parent=' + parent).strip(), 30)
        if self.observed:
            wait(lambda: self.observed.keys().isdisjoint(docker('ps', '-aq', '--no-trunc').decode().splitlines()), 30)
            wait(lambda: set(self.observed.values()).isdisjoint(docker('volume', 'ls', '-q').decode().splitlines()), 15)

    def __exit__(self, kind, error, traceback):
        if error is not None:
            try:
                self.recover_failed_check()
            except Exception as recovery_error:
                self.retained.update(data for _, data in self.parents.values())
                print('Scanner fixture recovery incomplete. Retained receipt volumes:',
                      ', '.join(sorted(self.retained)), type(recovery_error).__name__, file=sys.stderr)
        return super().__exit__(kind, error, traceback)


def check(app_image, subject, interrupted, cancelled=False, patched=None, unsupported=None, outage=False):
    app_id = docker('image','inspect','-f','{{.Id}}',app_image).decode().strip()
    target = docker('image','inspect','-f','{{.Id}}',subject).decode().strip()
    with ScanFixture() as f:
        data=f.volume('application')
        def serve():
            parent = f.run(app_image,'--cap-drop','ALL','--security-opt','no-new-privileges','--read-only',
                '-e','QUALIFICATION_SECRET=fixture-only','-v',data+':/var/lib/docketeer',
                '-v','/var/run/docker.sock:/var/run/docker.sock:ro','--tmpfs','/run/guest-services',
                '--entrypoint','node',command=['-e',SERVE])
            parent_image = docker('container', 'inspect', '-f', '{{.Image}}', parent).decode().strip()
            f.parents[parent] = (parent_image, data)
            return parent
        app=serve()
        def api(path,body=None,n=1):
            values=json.loads(docker('exec','-i',app,'node','-e',REQUEST,data=json.dumps(['/api/docker/image/'+path,body,n]).encode()))
            return [(code,json.loads(raw)) for code,raw in values]
        wait(lambda:api('history/osv')[0][0]==200)
        archive = archive_identity(app, target)
        parent_image = docker('inspect','-f','{{.Image}}',app).decode().strip()
        body={'scanName':subject,'timeStamp':'duplicate timestamp','imageId':target}
        assert api('scan',body)[0][0]==400
        body['disclosure']='osv-package-metadata'
        results=[]
        def scanning():
            try: results.extend(api('scan',body,2))
            except (ValueError,RuntimeError,OSError,subprocess.CalledProcessError): pass
        def job():
            ids=docker('ps','-aq','--no-trunc','--filter','ancestor='+app_id,'--filter','label=io.docketeer.scan-parent='+app).decode().split()
            if len(ids)==1:
                state = json.loads(docker('inspect',ids[0]))[0]
                if state['Mounts']:
                    f.observe(app, state)
                    return state
            return None
        if cancelled:
            # This single caller closes its Unix HTTP request only after observing
            # a real job. Separate coalescing coverage below still requires both replies.
            control = REQUEST.replace(
                "req.on('error',reject).end", "const timer=setInterval(()=>{if(fs.existsSync('/run/guest-services/cancel')){clearInterval(timer);req.destroy();}},50);req.on('error',reject).end")
            client=subprocess.Popen(['docker','exec','-i',app,'node','-e',control],stdin=subprocess.PIPE)
            client.stdin.write(json.dumps(['/api/docker/image/scan',body,1]).encode())
            client.stdin.close()
            try:
                state=wait(job,30)
                started=state['Id']
                mounted=state['Mounts'][0]['Name']
                docker('exec',app,'node','-e',"require('fs').writeFileSync('/run/guest-services/cancel','1')")
                assert client.wait(timeout=15)!=0
                wait(lambda:started not in docker('ps','-aq','--no-trunc').decode().splitlines(),30)
                wait(lambda:mounted not in docker('volume','ls','-q').decode().splitlines(),15)
            finally:
                if client.poll() is None: client.kill();client.wait()
        thread=threading.Thread(target=scanning,daemon=True)
        thread.start()
        # A small image can finish scanning between the default half-second polls.
        state = wait(job, 20, interval=0.05)
        active=state['Id']
        assert state['Image']==parent_image and state['Config']['Cmd'][-1]==archive
        assert all('QUALIFICATION_SECRET' not in s for s in state['Config']['Env'])
        assert state['HostConfig']['NetworkMode']=='none' and state['HostConfig']['ReadonlyRootfs']
        assert not state['HostConfig']['Privileged'] and state['HostConfig']['CapDrop']==['ALL']
        assert [(m['Type'],m['Destination']) for m in state['Mounts']]==[('volume','/input')]
        scratch=state['Mounts'][0]['Name']
        if interrupted:
            docker('kill',app)
            thread.join(15)
            app=serve()
            wait(lambda:api('history/osv')[0][0]==200)
            results=api('scan',body,2)
        else: thread.join(180)
        assert len(results)==2 and all(r[0]==200 for r in results),[code for code,_ in results]
        first, second=[r[1] for r in results]
        assert first==second and first['provenance']['engine']=='osv' and first['provenance']['image']==target
        assert first['provenance']['archiveIdentity']==archive
        assert first['provenance']['completeness']=='queried' and first['provenance']['queried']==1
        assert any(row['Vulnerability ID']=='PYSEC-2024-60' and row['Package']=='idna' for row in first['everything'])
        assert api('scan',body)[0][1]['scanId']==first['scanId']
        assert active not in docker('ps','-aq','--no-trunc').decode().splitlines()
        assert scratch not in docker('volume','ls','-q').decode().splitlines()
        payload={'timeStamp':body['timeStamp'],'imagesList':[{'ID':target,'ScanName':subject,'scanId':first['scanId'],
                 'provenance':first['provenance'],'Vulnerabilities':first['vulnerabilites'],'findings':first['everything']}]}
        assert api('savescan',{**payload,'imagesList':[{**payload['imagesList'][0],'ID':'sha256:'+'0'*64}]})[0][0]==400
        code,ack=api('savescan',payload)[0]
        assert code==200 and ack['saved']
        key=ack['id']
        assert api('history/osv/summary')[0][1]['records'][0]['_id']==key
        stored=api('history/osv/'+key)[0][1]
        assert stored['imagesList']==payload['imagesList']
        for reference,coverage in [(patched,'queried'),(unsupported,'unsupported')]:
            if not reference: continue
            ident=docker('image','inspect','-f','{{.Id}}',reference).decode().strip()
            code,report=api('scan',{**body,'scanName':reference,'imageId':ident})[0]
            assert code==200 and report['provenance']['completeness']==coverage and report['provenance']['image']==ident
            assert report['provenance']['queried']==int(coverage=='queried') and report['everything']==[]
        if outage:
            assert docker('inspect','-f','{{index .Config.Labels "io.docketeer.fixture"}}',app).decode().strip()==f.prefix
            docker('network','disconnect',f.network,app)
            try:
                code,error=api('rescan',body)[0]
                assert code==503 and isinstance(error,str) and 'OSV' in error
            finally:
                docker('network','connect',f.network,app)
            code,fresh=api('scan',body)[0]
            assert code==200 and fresh['scanId']!=first['scanId'] and fresh['provenance']['completeness']=='queried'
        code, refreshed = api('rescan',body)[0]
        assert code == 200 and refreshed['scanId'] != first['scanId']
        assert refreshed['provenance']['discoveredAt'] == first['provenance']['discoveredAt']
        assert refreshed['provenance']['completedAt'] > first['provenance']['completedAt']
        assert refreshed['everything'] == first['everything']
        docker('stop',app)
        data = restore_copy(f, app_image, data, ('history.sqlite',))
        app = serve()
        assert wait(lambda: api('history/osv/'+key)[0][1] == stored)
        if outage:
            # The restored backend has empty process caches. Lose only online matching.
            assert docker('inspect','-f','{{index .Config.Labels "io.docketeer.fixture"}}',app).decode().strip()==f.prefix
            docker('network','disconnect',f.network,app)
            try:
                code,error=api('scan',body)[0]
                assert code==503 and isinstance(error,str) and 'OSV' in error
                before_reconnect=int(docker('exec',app,'node','-p','Date.now()'))
            finally:
                docker('network','connect',f.network,app)
            code,recovered=api('scan',body)[0]
            assert code==200 and recovered['everything']==first['everything']
            assert recovered['provenance']['discoveredAt'] <= before_reconnect < recovered['provenance']['completedAt']
        print('Isolated same-image discovery, live OSV, coalescing, cache, cleanup and recovered scan history passed.',flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('app');p.add_argument('subject',help='unique local synthetic image with the public idna 3.6 fixture')
    p.add_argument('--interrupt',action='store_true')
    p.add_argument('--outage',action='store_true');p.add_argument('--cancel',action='store_true');p.add_argument('--patched');p.add_argument('--unsupported')
    a=p.parse_args();check(a.app,a.subject,a.interrupt,a.cancel,a.patched,a.unsupported,a.outage)
