// Exercise the compiled native SQLite implementation in a private, disposable directory.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Database } = require('node:sqlite');
const { openMonitor } = require('../../backend/dist/db/monitorStore');
const { hasVmNetworkMount } = require('../../backend/dist/services/linuxResources');
const { changedExecutions } = require('../../backend/dist/controllers/docker/lifecycle');
const { InterfaceHistory, networkGroups } = require('../../backend/dist/services/interfaceHistory');
const { linuxObservation } = require('../../backend/dist/services/linuxCounters');
const { historyFrame } = require('../../backend/dist/controllers/docker/containerSample');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'docketeer-monitor-'));
const file=path.join(dir,'monitoring.sqlite'), id='a'.repeat(64), t=Date.UTC(2026,1,1), hour=3600000;
const values={ cpu:null,memory:0,working:null,rss:null,memoryLimit:null,swapBytes:null,pids:1,rx:null,tx:null,rd:null,wr:null };
function packet(n, time, restarted=false) {
  const started=new Date(t-(restarted?10:20)*hour).toISOString();
  const body=Buffer.from(JSON.stringify({id, read:new Date(time).toISOString(),
    cpu_stats:{cpu_usage:{total_usage:n},system_cpu_usage:n*4,online_cpus:2},
    networks:{eth0:{rx_bytes:n,tx_bytes:n},eth1:{rx_bytes:100,tx_bytes:100}},
    blkio_stats:{io_service_bytes_recursive:[{major:8,minor:1,op:'Write',value:n}]}}));
  return {started,body};
}
try {
  const mount='59 12 0:25 /1/net/dev /run/docketeer-vm/netdev ro,nosuid - proc proc rw';
  assert.ok(hasVmNetworkMount(mount));
  assert.ok(hasVmNetworkMount(mount.replace('/1/net/dev ', '/1/net/dev//deleted ')));
  for (const modified of [mount.replace('/1/net','/2/net'),mount.replace('ro,nosuid','rw,nosuid'),
    mount.replace('- proc proc','- ext4 dev'),mount.replace('/1/net/dev ','/1/net/dev//other ')]) {
    assert.equal(hasVmNetworkMount(modified),false);
  }
  const a=packet(100,t),b=packet(200,t+60000),c=packet(1,t+120000),d=packet(20,t+180000,true);
  const f1=historyFrame(a.body,id,a.started), f2=historyFrame(b.body,id,b.started,f1.frame);
  const legacy = JSON.parse(a.body);
  delete legacy.id;
  assert.deepEqual(historyFrame(Buffer.from(JSON.stringify(legacy)),id,a.started).values,f1.values);
  assert.throws(()=>historyFrame(Buffer.from(JSON.stringify(legacy)),id.slice(0,12),a.started));
  assert.throws(()=>historyFrame(a.body,'b'.repeat(64),a.started));
  assert.equal(f1.values.cpu,null);
  assert.equal(f2.values.cpu,50);
  assert.equal(f2.values.rd,null);
  assert.equal(f2.values.rx,100/60);
  assert.equal(f2.values.wr,100/60);
  assert.equal(historyFrame(c.body,id,c.started,f2.frame).values.wr,null);
  assert.equal(historyFrame(d.body,id,d.started,f2.frame).values.cpu,null);
  assert.equal(historyFrame(a.body,id,a.started,f2.frame).values.rx,null);
  const vm={cpuCount:2,memoryTotal:40960,memoryAvailable:10240,swapTotal:0,swapFree:0,load1:0,uptimeSeconds:120};
  function environment(n,time,last,network='eth0',scope='boot') {
    return linuxObservation(vm,scope,'cpu '+n+' 0 0 '+n+' 0 0 0 0',
      'MemFree: 4 kB\nBuffers: 1 kB\nCached: 2 kB',
      '8 0 sda 0 0 '+n+' 0 0 0 '+n+' 0 0 '+n+' 0',
      network+':'+n+' 0 0 0 0 0 0 0 '+n+' 0 0 0 0 0 0 0',null,time,time-t,last);
  }
  const sys1=environment(100,t),sys2=environment(220,t+60000,sys1.frame);
  assert.equal(sys1.row.values.cpuBusy,null);
  assert.equal(sys2.row.values.cpuBusy,50);
  assert.equal(sys2.row.values.netRx,2);
  assert.equal(sys2.row.values.ioBusy,0.002);
  assert.equal(sys2.row.values.readRate,1024);
  assert.equal(sys2.row.values.swapUsed,0);
  assert.equal(sys2.row.values.ramOther,40960-7168);
  assert.equal(environment(240,t+120000,sys2.frame,'veth1').row.values.netRx,null);
  assert.equal(environment(1,t+120000,sys2.frame).row.values.writeRate,null);
  assert.equal(environment(250,t+120000,sys2.frame,'eth0','new-boot').row.values.cpuBusy,null);
  const event=JSON.stringify({Type:'container',Action:'pause',Actor:{ID:id}})+'\n';
  assert.deepEqual([...changedExecutions(Buffer.from(event+event))],[id]);
  assert.equal(changedExecutions(Buffer.from(event.repeat(256))),null);
  assert.equal(changedExecutions(Buffer.from('partial')),null);
  const named1=new Map([[id,{frame:f1.frame,segment:'workload'}]]);
  const named2=new Map([[id,{frame:f2.frame,segment:'workload'}]]);
  const groups=networkGroups(named2,named1,true);
  assert.equal(groups.get('eth0').values.rx,100/60);
  assert.equal(networkGroups(named2,named1,false).get('eth0').values.rx,null);
  const comparisons=new InterfaceHistory();
  const virtual=new Map(Array.from({length:150},(_,i)=>['link'+i,{rx:0,tx:50}]));
  const eligible=comparisons.sample(groups,virtual,'boot',t);
  const paired=comparisons.sample(groups,virtual,'boot',t+60000);
  const rotated=comparisons.sample(groups,virtual,'boot',t+120000);
  assert.equal(eligible.eligible,152);
  assert.equal(eligible.rows.length,64);
  assert.ok(eligible.rows.every(r=>r.rx===null));
  assert.deepEqual(eligible.rows.map(r=>r.id),paired.rows.map(r=>r.id));
  assert.ok(paired.rows.some(r=>r.rx===0));
  assert.notDeepEqual(rotated.rows.map(r=>r.id),paired.rows.map(r=>r.id));
  const memory=(stats,limit=67108864)=>{
    const raw=JSON.parse(a.body);
    raw.memory_stats={usage:1000,limit,stats};
    return historyFrame(Buffer.from(JSON.stringify(raw)),id,a.started).values;
  };
  assert.equal(memory({anon:901,swapcached:1024}).swapBytes,null);
  assert.equal(memory({anon:901}).rss,901);
  assert.equal(memory({total_swap:0,swap:42}).swapBytes,0);
  assert.equal(memory({total_rss:123,rss:111}).rss,123);
  assert.equal(memory({swap:456}).swapBytes,456);
  assert.equal(memory({swap:-1}).swapBytes,null);
  assert.equal(memory({}).memoryLimit,67108864);
  // Construct the v1 monitoring layout independently and migrate a measured zero.
  // The application-history database is separate from this bounded file.
  const privateStore=()=>path.join(fs.mkdtempSync(path.join(dir,'v1-')),'monitoring.sqlite');
  const oldPath=privateStore(), backup=privateStore(), restored=privateStore();
  fs.closeSync(fs.openSync(oldPath,'wx',0o600));
  const old=new Database(oldPath);
  const original=['cpu','memory','working','pids','rx','tx','rd','wr'];
  old.exec(`PRAGMA application_id=1146375501; PRAGMA user_version=1;
    CREATE TABLE series(s INTEGER PRIMARY KEY,id TEXT,name TEXT,started TEXT,segment TEXT,seen INTEGER,UNIQUE(id,started,segment));
    CREATE TABLE raw(s INTEGER,t INTEGER,elapsed INTEGER,${original.map(k=>k+' REAL').join(',')},PRIMARY KEY(s,t)) WITHOUT ROWID;
    CREATE TABLE hourly(s INTEGER,t INTEGER,${original.map(k=>k+'_sum REAL NOT NULL,'+k+'_w INTEGER NOT NULL,'+k+'_n INTEGER NOT NULL').join(',')},PRIMARY KEY(s,t)) WITHOUT ROWID;`);
  old.prepare('INSERT INTO series VALUES(1,?,?,?,?,?)').run(id,'fixture',a.started,'one',t);
  old.prepare('INSERT INTO raw(s,t,elapsed,memory) VALUES(1,?,0,0)').run(t);
  old.close();
  const copy=(src,dest)=>execFileSync('python3',['-B',path.join(__dirname,'../../tools/sqlite/copy_store.py'),src,dest],{stdio:'pipe'});
  copy(oldPath,backup);
  copy(backup,restored);
  const upgraded=openMonitor(restored);
  assert.equal(upgraded.range(id,'memory',1,t).points[0].v,0);
  for (const key of ['rss','swapBytes','memoryLimit']) assert.equal(upgraded.range(id,key,1,t).points[0].v,null);
  upgraded.batch([{id,name:'fixture',started:a.started,segment:'one',time:t+60000,elapsed:60000,
    values:{...values,rss:2048,memoryLimit:4194304,swapBytes:0}}],t+60000);
  assert.equal(upgraded.range(id,'swapBytes',1,t+60000).points[1].v,0);
  upgraded.close();
  const source=new Database(oldPath);
  assert.equal(source.prepare('PRAGMA user_version').get().user_version,1);
  source.exec('PRAGMA user_version=99');
  source.close();
  const rejected=privateStore();
  assert.throws(()=>copy(oldPath,rejected),/Unsupported Docketeer database/);
  assert.equal(fs.existsSync(rejected),false);
  const store=openMonitor(file);
  const row={id,name:'fixture',started:a.started,segment:'one',time:t,elapsed:0,values};
  store.batch([row],t,sys1.row);
  store.batch([{...row,time:t+60000,elapsed:60000,values:{...values,cpu:25}}],t+60000,sys2.row);
  store.batch([{...row,time:t+90000,elapsed:30000,values:{...values,cpu:100}}],t+90000);
  store.batch([{...row,segment:'two',time:t+60000}],t+60000);
  assert.equal(store.range(id,'cpu',168,t+hour).points.find(p=>p.n===2).v,50);
  store.batch([],t+120000,null,paired.rows);
  const link=paired.rows.find(r=>r.name==='Container interfaces · eth0');
  assert.equal(store.range(link.id,'rx',1,t+120000).points[0].v,100/60);
  assert.equal(store.sources(t+120000).length,1);
  assert.equal(store.sources(t+120000,true).length,64);
  assert.throws(()=>store.range(link.id,'memory',1,t+120000));
  const buckets=store.range(id,'cpu',24,t+hour).points;
  assert.equal(buckets.length,2); // Two segments in the same ten-minute bucket.
  assert.equal(buckets.find(p=>p.n===2).v,50);
  assert.equal(store.range(id,'memory',1,t+hour).points[0].v,0);
  assert.ok(store.range(id,'wr',1,t+hour).points.every(p=>p.v===null && p.n===0));
  assert.equal(new Set(store.range(id,'memory',1,t+hour).points.map(p=>p.segment)).size,2);
  assert.equal(store.linuxRange('netRx',24,t+hour).points[0].v,2);
  assert.equal(store.linuxRange('swapUsed',1,t).points[0].v,0);
  assert.equal(store.linuxRange('cpuBusy',1,t).points[0].v,null);
  store.close();
  const reopened=openMonitor(file);
  assert.equal(reopened.sources(t+hour)[0].name,'fixture');
  reopened.batch([],t+31*24*hour);
  assert.equal(reopened.sources(t+31*24*hour).length,0);
  reopened.close();
  const db=new Database(file,{readOnly:true});
  for(const table of ['raw','hourly','series','linux_v1']) assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  db.close();
  console.log('Counter reset/restart, clock regression, weighted windows, missing vs zero, restart and expiry passed.');
} finally { fs.rmSync(dir,{recursive:true,force:true}); }
