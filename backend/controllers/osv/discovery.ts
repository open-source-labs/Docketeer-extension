import { verifiedLayers } from './archive';
import { spawnSync } from 'node:child_process';
import { constants, createWriteStream } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { access, chmod, lstat, readFile, statfs } from 'node:fs/promises';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isRecord } from '../../contracts/record';

// This entry point runs only inside the temporary network-disabled scan container.
const stage='/input', file=stage+'/image.tar';
const reserveFloor=2n*1024n**3n;
async function diskBudget() {
  const fs=await statfs(stage,{bigint:true});
  const reserve=fs.blocks*fs.bsize/10n;
  return fs.bavail*fs.bsize-(reserve>reserveFloor?reserve:reserveFloor);
}
export const scannerFlags = ['scan','image','--no-resolve','--x-disable-plugins','baseimage,vulnmatch/osvdev',
  '--x-plugins','javascript/packagejson,ruby/gemspec,dotnet/depsjson','--all-packages','--verbosity','warn',
  '--archive','--format','json'] as const;

export function projectInventory(report:unknown) {
  if (!isRecord(report) || !Array.isArray(report.results) || !isRecord(report.image_metadata) ||
      !Array.isArray(report.image_metadata.layer_metadata)) throw new Error('Invalid scanner inventory');
  const packages:{name:string;version:string;ecosystem:string}[] = [];
  let unsupported=0, count=0;
  for (const source of report.results) {
    if (!isRecord(source) || !Array.isArray(source.packages)) throw new Error('Invalid inventory source');
    for (const item of source.packages) {
      if (++count>50000 || !isRecord(item) || !isRecord(item.package)) throw new Error('Invalid inventory entry');
      const {name,version,ecosystem}=item.package;
      if (typeof name!=='string' || typeof version!=='string' || typeof ecosystem!=='string') throw new Error('Invalid package coordinates');
      if (!name || !version || !ecosystem || ecosystem==='GIT') {unsupported++;continue;}
      packages.push({name,version,ecosystem});
    }
  }
  const layers:string[]=[];
  for (const layer of report.image_metadata.layer_metadata) {
    if (!isRecord(layer)) throw new Error('Invalid image layer');
    if (layer.is_empty===true) continue;
    if (typeof layer.diff_id!=='string' || !/^sha256:[a-f0-9]{64}$/.test(layer.diff_id)) throw new Error('Unverified image layer');
    layers.push(layer.diff_id);
  }
  return {packages,unsupported,layers};
}

async function main() {
  const dir=await lstat(stage);
  if (!dir.isDirectory() || dir.uid!==0 || (dir.mode&0o022)!==0 || process.getuid?.()!==0) throw new Error('Unsafe archive staging mount');
  const limit=(await diskBudget())/2n;
  let size=0n, nextCheck=16n*1024n**2n;
  const deadline=AbortSignal.timeout(300000);
  const diskGuard=new Transform({transform(chunk:Buffer,_encoding,next){
    size+=BigInt(chunk.length);
    if (size>limit) {next(new Error('Archive exceeds disk reserve'));return;}
    if (size<nextCheck) {next(null,chunk);return;}
    nextCheck=size+16n*1024n**2n;
    void diskBudget().then(remaining=>next(remaining<BigInt(chunk.length)?new Error('Disk reserve reached'):null,chunk),()=>next(new Error('Unable to measure staging capacity')));
  }});
  await pipeline(process.stdin,diskGuard,createWriteStream(file,{mode:0o600,flags:'wx'}),{signal:deadline});
  if (!size) throw new Error('Empty archive');
  await chmod(file,0o444);
  // The extractor may only read the staged image. The daemon reclaims its
  // anonymous volume on job removal, including after a killed process.
  if (!process.setgroups || !process.setgid || !process.setuid) throw new Error('Linux isolation unavailable');
  process.setgroups([]);process.setgid(65532);process.setuid(65532);
  const status=await readFile('/proc/self/status','utf8');
  if (!/^CapEff:\s+0+$/m.test(status) || !/^NoNewPrivs:\s+1$/m.test(status) ||
      Object.keys(networkInterfaces()).some(name=>name!=='lo')) throw new Error('Unqualified job isolation');
  for (const path of [stage,file]) {
    try {await access(path,constants.W_OK);} catch (e) {
      if (e instanceof Error && 'code' in e && (e.code==='EACCES'||e.code==='EROFS')) continue;
      throw e;
    }
    throw new Error('Extractor has writable archive access');
  }
  const layers=await verifiedLayers(file,process.argv[2]??'');
  const scan=spawnSync('/usr/local/bin/osv-scanner',[...scannerFlags,file],{
    env:{HOME:'/tmp',TMPDIR:'/tmp',GOMEMLIMIT:'768MiB',GOMAXPROCS:'2'},
    encoding:'utf8',maxBuffer:16*1024*1024,timeout:240000,killSignal:'SIGKILL',
  });
  // This pinned CLI maps ErrNoPackagesFound to 128. Verify the archive even for this outcome.
  if (scan.error) throw new Error('Package discovery stopped: '+(scan.error as NodeJS.ErrnoException).code);
  if (scan.signal) {
    const events=await readFile('/sys/fs/cgroup/memory.events','utf8').catch(()=>'');
    if (/^oom_kill [1-9]/m.test(events)) throw new Error('Scanner ran out of memory.');
    throw new Error('Package discovery stopped by '+scan.signal);
  }
  if (scan.status!==0 && scan.status!==128) throw new Error('Package discovery failed (exit '+scan.status+').');
  const inventory=scan.status===128 ? {packages:[],unsupported:0,layers} : projectInventory(JSON.parse(scan.stdout));
  if (JSON.stringify(inventory.layers)!==JSON.stringify(layers)) throw new Error('Scanned layer identity mismatch');
  const result=JSON.stringify({...inventory,extractionWarnings:Boolean(scan.stderr.trim())});
  if (Buffer.byteLength(result)>8*1024*1024) throw new Error('Inventory limit exceeded');
  process.stdout.write(result);
}
if (require.main===module) void main().catch(e=>{process.stderr.write(e instanceof SyntaxError?'Invalid scanner or archive JSON.':e instanceof Error?e.message.slice(0,300):'Component discovery failed.');process.exitCode=2;});
