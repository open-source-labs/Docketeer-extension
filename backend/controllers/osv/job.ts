import { jobDirectory } from '../../db/dataDirectory';
import { jobLabel, reclaim, recordJob, recoverJobs } from './jobRecovery';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { access, readFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { isRecord } from '../../contracts/record';
import { engineJson, engineSession } from '../docker/engine';
import { decodeLogs } from '../docker/logStream';
import { CommandError, type CommandLifetime } from '../operation';
import { coordinate } from './service';

const validId=/^[a-f0-9]{64}$/;
const imageId=/^sha256:[a-f0-9]{64}$/;
const unavailable=(message:string)=>new CommandError(503,message);

export function ownContainer(mounts:string) {
  const identities=new Map<string,string>();
  for (const line of mounts.split('\n')) {
    const [, , , root, target]=line.split(' ');
    if (!root || !target || !['/etc/hostname','/etc/hosts','/etc/resolv.conf'].includes(target)) continue;
    const match=/\/containers\/([a-f0-9]{64})\/(hostname|hosts|resolv\.conf)$/.exec(root);
    if (match?.[1] && target==='/etc/'+match[2]) identities.set(target,match[1]);
  }
  if (identities.size<2 || new Set(identities.values()).size!==1) throw unavailable('Cannot verify the installed Docketeer container for scanning.');
  return [...identities.values()][0]!;
}

export async function recoverAtStartup() {
  try {await access(jobDirectory);}
  catch (e) {if (e instanceof Error && 'code' in e && e.code==='ENOENT') return;throw e;}
  const self=ownContainer(await readFile('/proc/self/mountinfo','utf8'));
  await engineSession(Object.assign(new EventEmitter(),{destroyed:false}),15000,51,session=>recoverJobs(session.request,self));
}

interface Inventory {packages:unknown[];unsupported:number;extractionWarnings:boolean}
interface CachedInventory {document:string;discoveredAt:number}
// Keep at most 16 small, verified inventories for one hour in this backend.
// Results, credentials, archive bytes and failed discoveries never enter this map.
const inventories = new Map<string, CachedInventory>();
const inventoryLifetime = 60 * 60 * 1000;
export async function withInventory<T>(owner:CommandLifetime, target:string, consume:(inventory:Inventory,platform:string,signal:AbortSignal,archiveIdentity:string,discoveredAt:number,stages:{exportMs:number;discoveryMs:number;cached:boolean})=>Promise<T>) {
  if (!imageId.test(target)) throw new CommandError(400,'An immutable image ID is required');
  const self=ownContainer(await readFile('/proc/self/mountinfo','utf8'));
  const ticket=randomUUID();
  let receipt:{ticket:string;parent:string;image:string;created:number;id?:string}|undefined;
  let remember: { key:string; entry:CachedInventory } | undefined;
  try {
    return await engineSession(owner,8*60000,51,async session=>{
      const parent=engineJson(await session.request('GET','/containers/'+self+'/json',[200]));
      const subject=engineJson(await session.request('GET','/images/'+target+'/json',[200]));
      if (!isRecord(parent) || parent.Id!==self || typeof parent.Image!=='string' || !imageId.test(parent.Image) ||
          !isRecord(subject) || subject.Id!==target || !isRecord(subject.RootFS) || !Array.isArray(subject.RootFS.Layers) ||
          !subject.RootFS.Layers.every(x=>typeof x==='string' && imageId.test(x))) throw unavailable('Unverified scan image identity.');
      if (subject.Os!=='linux' || typeof subject.Architecture!=='string' || !/^[a-z0-9_]{2,15}$/.test(subject.Architecture) ||
          (subject.Variant && (typeof subject.Variant!=='string' || !/^[a-zA-Z0-9_.-]{1,20}$/.test(subject.Variant)))) throw unavailable('Unsupported image platform.');
      const platform={os:subject.Os,architecture:subject.Architecture,...(typeof subject.Variant==='string' && subject.Variant && {variant:subject.Variant})};
      let archiveIdentity=target, exportPath='/images/'+target+'/get';
      if (isRecord(subject.Descriptor) && ['application/vnd.oci.image.index.v1+json','application/vnd.docker.distribution.manifest.list.v2+json'].includes(String(subject.Descriptor.mediaType))) {
        const full=engineJson(await session.request('GET','/images/'+target+'/json?manifests=true',[200]));
        if (!isRecord(full) || full.Id!==target || !Array.isArray(full.Manifests)) throw unavailable('Cannot verify this image platform on the selected Engine API.');
        const local=full.Manifests.filter(m=>isRecord(m) && m.Kind==='image' && m.Available===true && isRecord(m.ImageData) &&
          isRecord(m.ImageData.Platform) && m.ImageData.Platform.os===platform.os && m.ImageData.Platform.architecture===platform.architecture &&
          (!platform.variant || m.ImageData.Platform.variant===platform.variant));
        if (local.length!==1 || !isRecord(local[0].Descriptor) || local[0].Descriptor.digest!==local[0].ID ||
            typeof local[0].ID!=='string' || !imageId.test(local[0].ID)) throw unavailable('No unambiguous local image manifest for the inspected platform.');
        archiveIdentity=local[0].ID;
        exportPath+='?platform='+encodeURIComponent(JSON.stringify(platform));
      }
      const expected=subject.RootFS.Layers;
      await recoverJobs(session.request,self);
      const platformName=[platform.os,platform.architecture,platform.variant].filter(Boolean).join('/');
      const cacheKey=JSON.stringify([parent.Image,target,archiveIdentity,platformName]);
      const cached=inventories.get(cacheKey);
      if (cached) {
        const age=Date.now()-cached.discoveredAt;
        if (age>=0 && age<inventoryLifetime) {
          const inventory=JSON.parse(cached.document) as Inventory & {layers:string[]};
          if (JSON.stringify(inventory.layers)===JSON.stringify(expected)) {
            return consume(inventory,platformName,session.signal,archiveIdentity,cached.discoveredAt,{exportMs:0,discoveryMs:0,cached:true});
          }
        }
        inventories.delete(cacheKey);
      }
      const planned={ticket,parent:self,image:parent.Image,created:Date.now()};
      await recordJob(planned);receipt=planned;
      const created=engineJson(await session.request('POST','/containers/create?name=docketeer-scan-'+ticket,[201],{
        Image:parent.Image,User:'0:0',WorkingDir:'/tmp',Entrypoint:[process.execPath],
        Cmd:['/backend/dist/controllers/osv/discovery.js',archiveIdentity],OpenStdin:true,StdinOnce:true,AttachStdin:true,AttachStdout:true,AttachStderr:true,
        Labels:{[jobLabel]:ticket,'io.docketeer.scan-parent':self},NetworkDisabled:true,HostConfig:{
          NetworkMode:'none',AutoRemove:true,ReadonlyRootfs:true,CapDrop:['ALL'],CapAdd:['SETUID','SETGID'],Mounts:[{Type:'volume',Target:'/input'}],SecurityOpt:['no-new-privileges'],
          PidsLimit:64,Memory:3*1024**3,MemorySwap:3*1024**3,NanoCpus:1000000000,LogConfig:{Type:'none'},
          Tmpfs:{'/tmp':'rw,nosuid,nodev,noexec,size=2g,mode=1777'},
        },
      }));
      if (!isRecord(created) || typeof created.Id!=='string' || !validId.test(created.Id)) throw unavailable('Scan job creation was not acknowledged.');
      const jobId=created.Id;
      receipt={...planned,id:jobId};await recordJob(receipt);
      const path='/containers/'+jobId;
      const socket=await session.attachJob(jobId);
      const output=(async ()=>{
        const chunks:Buffer[]=[];let size=0;
        for await (const chunk of socket) {
          const bytes=Buffer.from(chunk);size+=bytes.length;
          if (size>9*1024**2) throw unavailable('Component inventory exceeded the scan limit.');
          chunks.push(bytes);
        }
        return decodeLogs(Buffer.concat(chunks),false);
      })();
      void output.catch(()=>socket.destroy());
      const wait=await session.stream('POST',path+'/wait?condition=next-exit',[200]);
      const exit=session.read(wait,'POST');void exit.catch(()=>socket.destroy());
      await session.request('POST',path+'/start',[204]);
      const exportStart=performance.now();
      const archive=await session.stream('GET',exportPath,[200]);
      await pipeline(archive,socket,{signal:session.signal}).catch(()=>{
        throw unavailable('Image export interrupted. Check free Docker disk space and retry.');
      });
      const exportEnd=performance.now();
      const [result,status]=await Promise.all([output,exit]);
      const ack=engineJson(status);
      if (!archive.complete || !isRecord(ack) || ack.StatusCode!==0 || ack.Error || result.stderr) {
        const reason=result.stderr.trim().slice(0,300);
        if (reason) throw unavailable(reason);
        if (isRecord(ack) && ack.StatusCode===137) throw unavailable('Scan worker was killed (exit 137).');
        throw unavailable('Image component discovery ended without a verified inventory.');
      }
      const doc:unknown=JSON.parse(result.stdout);
      if (!isRecord(doc) || !Array.isArray(doc.packages) || doc.packages.length>50000 ||
          typeof doc.unsupported!=='number' || !Number.isSafeInteger(doc.unsupported) || doc.unsupported<0 || typeof doc.extractionWarnings!=='boolean' ||
          JSON.stringify(doc.layers)!==JSON.stringify(expected)) throw unavailable('Component inventory or image layers could not be verified.');
      const discoveredAt=Date.now();
      // Matching can fail after an independently verified local discovery. Publish
      // its cache entry only after the job receipt has been reclaimed below.
      if (doc.packages.length && !doc.unsupported && !doc.extractionWarnings &&
          Buffer.byteLength(result.stdout)<=256*1024 && doc.packages.every(pkg=>coordinate(pkg)!==null)) {
        remember={key:cacheKey,entry:{document:result.stdout,discoveredAt}};
      }
      return consume({packages:doc.packages,unsupported:doc.unsupported,extractionWarnings:doc.extractionWarnings},
        platformName,session.signal,archiveIdentity,discoveredAt,{exportMs:Math.round(exportEnd-exportStart),
          discoveryMs:Math.round(performance.now()-exportEnd),cached:false});
    },true);
  } finally {
    if (receipt) {
      const owned=receipt;
      await engineSession(Object.assign(new EventEmitter(),{destroyed:false}),5000,51,
        session=>reclaim(session.request,owned),'cleanup');
    }
    if (remember && !owner.destroyed) {
      inventories.set(remember.key,remember.entry);
      if (inventories.size>16) inventories.delete(inventories.keys().next().value!);
    }
  }
}
