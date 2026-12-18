"""Relay only reads of one real fixture container. The candidate sees no user workloads."""
import json
import subprocess
import sys
import time
from fixture import Fixture, docker, wait, ROOT
from fixture import REQUEST

RELAY = r"""
const http=require('http'),fs=require('fs'),id=process.argv[1];
http.createServer((req,res)=>{
  let p=req.url;
  if(req.method!=='GET'){res.writeHead(403).end();return;}
  if(/^\/v1\.\d+\/containers\/json$/.test(p)) p+='?filters='+encodeURIComponent(JSON.stringify({id:[id]}));
  else if(/^\/v1\.\d+\/events\?/.test(p)){
    const url=new URL(p,'http://local'), f=JSON.parse(url.searchParams.get('filters'));
    if(!url.searchParams.has('until') || f.type?.[0]!=='container'){res.writeHead(403).end();return;}
    f.container=[id];url.searchParams.set('filters',JSON.stringify(f));p=url.pathname+url.search;
  }
  else if(p!=='/version' && !/^\/v1\.\d+\/info$/.test(p) && !new RegExp('^/v1\\.\\d+/containers/'+id+'/(json|stats\\?stream=false&one-shot=true)$').test(p)){
    res.writeHead(403).end();return;
  }
  const upstream=http.get({socketPath:'/engine',path:p},r=>{res.writeHead(r.statusCode);r.pipe(res);});
  upstream.on('error',()=>res.destroy());res.on('close',()=>upstream.destroy());
}).listen('/relay/docker.sock',()=>fs.chmodSync('/relay/docker.sock',0o660));
"""

BROWSER_SERVER = """
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const token = require('node:crypto').randomBytes(32).toString('hex');
const api = require('./dist/app').createApiHandler(true, token);
const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'};
const assets = new Set(['/index.html', ...fs.readdirSync('/ui/assets').map(file => '/assets/' + file)]);
const server = http.createServer({ServerResponse: require('./dist/http').Response}, (req,res) => {
  const file = req.url === '/' ? '/index.html' : req.url;
  if (req.method !== 'GET' || !assets.has(file)) return api(req,res);
  res.setHeader('Content-Type',types[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream('/ui'+file).on('error', () => res.destroy()).pipe(res);
});
server.listen(4000,'0.0.0.0',()=>fs.writeFileSync('/tmp/key',token,{mode:0o600}));
"""

def main(image, browser=False):
    with Fixture() as f:
        target=f.run(image,'--read-only','--cap-drop','ALL','--memory','128m','--memory-swap','192m','--entrypoint','node',command=['-e',
            "setInterval(()=>{const end=Date.now()+50;while(Date.now()<end) Math.sqrt(Math.random())},300)"])
        sock=f.volume('relay')
        relay=f.run(image,'--read-only','--cap-drop','ALL','-v',sock+':/relay','-v','/var/run/docker.sock:/engine:ro',
                    '--entrypoint','node',command=['-e',RELAY,target])
        wait(lambda: docker('exec',relay,'node','-e',"process.exit(require('fs').existsSync('/relay/docker.sock')?0:1)")==b'')
        data=f.volume('history')+':/var/lib/docketeer'
        app=f.run(image,'--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','-v',data,'-v',sock+':/var/run:ro',
                  '--mount','type=bind,source=/proc/1/net/dev,target=/run/docketeer-vm/netdev,readonly',
                  '--tmpfs','/run/guest-services')
        def query(path,body=None):
            code,body=json.loads(docker('exec','-i',app,'node','-e',REQUEST,data=json.dumps(['/api/docker/monitoring'+path,body,1]).encode()))[0]
            if code not in (200,201): raise ValueError((path,code,body))
            return json.loads(body)
        def observed():
            s=query('')
            return s if s['state']=='current' and s['observed']==1 else None
        state=wait(observed,30)
        assert [c['id'] for c in state['containers']]==[target]
        def points(metric):
            return query('/'+target+'?metric='+metric+'&hours=1')['points']
        first=points('cpu')
        assert len(first)==1 and first[0]['v'] is None
        assert points('memory')[0]['v']>0
        assert points('memoryLimit')[0]['v']==128*1024*1024
        assert points('rss')[0]['v']>0
        # Check swap against only the source fields in this workload's Engine response.
        read_swap = """const http=require('http');http.get({socketPath:'/engine',path:'/v1.41/containers/'+process.argv[1]+'/stats?stream=false&one-shot=true'},r=>{
          let b='';r.on('data',s=>b+=s);r.on('end',()=>{const stats=JSON.parse(b).memory_stats.stats;console.log(JSON.stringify(stats.total_swap??stats.swap??null));});
        });"""
        # Negotiate through the fixture relay's existing Engine connection (1.41 is below newer daemons' minimum).
        version=json.loads(docker('version','--format','{{json .Server.APIVersion}}'))
        swap=json.loads(docker('exec',relay,'node','-e',read_swap.replace('v1.41','v'+version),target))
        measured=points('swapBytes')[0]['v']
        assert measured is None if swap is None else measured is not None

        time.sleep(55)
        values=wait(lambda: any(p['v'] is not None and p['v']>0 for p in points('cpu')),30)
        assert values
        def assessed():
            report=query('')['alerts']
            return report if report and report['readings']['cpu'] is not None else None
        report=wait(assessed,15)
        assert report['readings']['cpu']>0 and report['readings']['health']==0 and not report['email']
        linux = lambda key: query('/linux?metric='+key+'&hours=1')['points']
        assert any(p['v'] is not None and 0 <= p['v'] <= 100 for p in linux('cpuBusy'))
        assert any(p['v'] is not None and p['v']>0 for p in linux('ramAvailable'))
        # Whole-VM rates need an unchanged interface set across sweeps. Chrome
        # exercises the fixture container's interface and Linux memory history.
        if not browser:
            wait(lambda:any(p['v'] is not None and p['v']>=0 for p in linux('netRx')),140)
        index=query('')
        assert [r['id'] for r in index['containers']]==[target]
        link=next(r for r in index['interfaces'] if r['name']=='Container interfaces · eth0')
        rate=query('/interfaces/'+link['id']+'?metric=rx&hours=1')['points']
        assert any(p['v'] is not None and p['v']>=0 for p in rate)
        snap = query('/snapshots',{})
        doc = query('/snapshots/'+snap['id'])
        assert doc['kind']=='monitoring.snapshot.v1' and doc['collection']['rows'][0]['id']==target
        assert doc['vm']['cpuCount']>0 and doc['capacity']['total']!='0'
        assert query('/snapshots')['rows'][0]['id']==snap['id']
        system_snap=query('/snapshots',{'scope':'linux-environment'})
        system_doc=query('/snapshots/'+system_snap['id'])
        assert system_doc['scope']=='linux-environment' and not system_doc['collection']['rows']
        assert system_doc['vm']['cpuCount']>0
        docker('stop','--time','8',app)
        assert docker('inspect','-f','{{.State.ExitCode}}',app).strip()==b'0'
        # Copy both checkpointed files, then restore into a fresh volume and read the snapshot via HTTP.
        from sqlite_api import restore_copy
        restored = restore_copy(f, image, data.split(':')[0], ('history.sqlite', 'monitoring.sqlite'))
        data = restored + ':/var/lib/docketeer'
        app = f.run(image,'--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','-v',data,
                    '-v',sock+':/var/run:ro','--mount','type=bind,source=/proc/1/net/dev,target=/run/docketeer-vm/netdev,readonly',
                    '--tmpfs','/run/guest-services')
        assert wait(lambda: any(p['v'] is not None for p in points('cpu')))
        assert query('/snapshots/'+snap['id'])==doc
        if browser:
            docker('stop','--time','8',app)
            host = f.run(image,'--read-only','--cap-drop','ALL','--security-opt','no-new-privileges',
                '--tmpfs','/tmp','-v',data,'-v',sock+':/var/run:ro',
                '-p','127.0.0.1:4000:4000','--entrypoint','node',command=['-e',BROWSER_SERVER])
            token = wait(lambda: docker('exec',host,'node','-e',"const fs=require('fs');if(fs.existsSync('/tmp/key'))process.stdout.write(fs.readFileSync('/tmp/key'))"))
            subprocess.run(['node', str(ROOT/'tests/qualification/browser_history.cjs'), target,
                            doc['collection']['rows'][0]['name'], system_snap['id'], snap['id']],
                           input=token, check=True)
        print('Real native snapshot reopened from an independently restored history and monitoring volume.',flush=True)
        print('Authenticated native history collected two real sweeps from one isolated workload, distinguished missing CPU, persisted through restart.')
if __name__=='__main__':
    main(sys.argv[1], browser='--browser' in sys.argv)
