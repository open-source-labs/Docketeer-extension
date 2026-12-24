import { jobDirectory as directory } from '../../db/dataDirectory';
import { setTimeout as delay } from 'node:timers/promises';
import { constants } from 'node:fs';
import { lstat, mkdir, open, opendir, rename, unlink } from 'node:fs/promises';
import { isRecord } from '../../contracts/record';
import { CommandError } from '../operation';
import { EngineStatusError, engineJson } from '../docker/engine';

export const jobLabel='io.docketeer.scan-job';
const ticketPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const idPattern=/^[a-f0-9]{64}$/;
interface Receipt {ticket:string;parent:string;image:string;created:number;id?:string}
type Request=(method:'GET'|'DELETE',path:string,success:readonly number[])=>Promise<Buffer>;
const unsafe=()=>new CommandError(503,'Scan job recovery requires inspection. Check the private scan-jobs directory on the Docketeer data volume.');

async function syncDirectory() {
  await using dir=await open(directory,constants.O_DIRECTORY|constants.O_NOFOLLOW);
  await dir.sync();
}
export async function recordJob(receipt:Receipt) {
  const file=directory+'/'+receipt.ticket;
  const dest=file+'.'+receipt.parent+'.new';
  await using h=await open(dest,'wx',0o600);
  await h.writeFile(JSON.stringify(receipt));await h.sync();
  await rename(dest,file);
  await syncDirectory();
}
async function forget(ticket:string) {
  await unlink(directory+'/'+ticket);
  await syncDirectory();
}
async function lookup(request:Request,id:string) {
  const result=engineJson(await request('GET','/containers/'+id+'/json',[200,404]));
  if (!isRecord(result)) throw unsafe();
  if (typeof result.message==='string' && !('Id' in result)) {
    // A filtered proxy may return arbitrary error bodies. Only the normal absent-container response clears a receipt.
    if (/^No such container:/i.test(result.message)) return null;
    throw unsafe();
  }
  return result;
}

export async function reclaim(request:Request,receipt:Receipt) {
  const job=await lookup(request,receipt.id??'docketeer-scan-'+receipt.ticket);
  if (job) {
    if (typeof job.Id!=='string' || !idPattern.test(job.Id) || (receipt.id && job.Id!==receipt.id) ||
        job.Name!=='/docketeer-scan-'+receipt.ticket || job.Image!==receipt.image || !isRecord(job.Config) ||
        !isRecord(job.Config.Labels) || job.Config.Labels[jobLabel]!==receipt.ticket ||
        job.Config.Labels['io.docketeer.scan-parent']!==receipt.parent || !isRecord(job.HostConfig) ||
        job.HostConfig.NetworkMode!=='none' || job.HostConfig.AutoRemove!==true || job.HostConfig.ReadonlyRootfs!==true ||
        !Array.isArray(job.Mounts) || job.Mounts.length!==1 || job.Mounts[0]?.Type!=='volume' || job.Mounts[0].Destination!=='/input') throw unsafe();
    try {
      await request('DELETE','/containers/'+job.Id+'?force=1&v=1',[204]);
    } catch (error) {
      // AutoRemove can win the race after inspect. A 404 or 409 alone does not
      // confirm removal. Keep the receipt unless the immutable ID disappears.
      if (!(error instanceof EngineStatusError) || ![404,409].includes(error.engineStatus)) throw error;
      for (let attempt=0; await lookup(request,job.Id); attempt++) {
        if (attempt===6) throw unsafe();
        await delay(50 * (attempt+1));
      }
    }
  }
  await forget(receipt.ticket);
}

let initialized:Promise<void>|undefined;
async function recover(request:Request,self:string) {
  await mkdir(directory,{mode:0o700,recursive:true});
  const info=await lstat(directory);
  if (!info.isDirectory() || info.uid!==process.getuid?.() || (info.mode&0o077)!==0) throw unsafe();
  let count=0;
  for await (const entry of await opendir(directory)) {
    if (++count>256 || !entry.isFile()) throw unsafe();
    // A temporary receipt can be incomplete. Its writer identity is in its name;
    // the Engine request occurs only after the first durable rename.
    const [ticket,writer,suffix,...extra]=entry.name.split('.');
    if (!ticket || !ticketPattern.test(ticket) || extra.length) throw unsafe();
    if (writer!==undefined) {
      if (!idPattern.test(writer) || suffix!=='new') throw unsafe();
      if (writer!==self) {
        const owner=await lookup(request,writer);
        if (owner && (!isRecord(owner.State) || owner.State.Running!==false)) throw unsafe();
      }
      await unlink(directory+'/'+entry.name);
      await syncDirectory();
      continue;
    }
    await using file=await open(directory+'/'+ticket,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    if ((await file.stat()).size>1024) throw unsafe();
    const r:unknown=JSON.parse(await file.readFile('utf8'));
    if (!isRecord(r) || r.ticket!==ticket || typeof r.parent!=='string' || !idPattern.test(r.parent) ||
        typeof r.image!=='string' || !/^sha256:[a-f0-9]{64}$/.test(r.image) ||
        typeof r.created!=='number' || !Number.isSafeInteger(r.created) || (r.id!==undefined && (typeof r.id!=='string' || !idPattern.test(r.id)))) throw unsafe();
    if (r.parent!==self) {
      const owner=await lookup(request,r.parent);
      if (owner && (!isRecord(owner.State) || owner.State.Running!==false)) throw unsafe();
    }
    await reclaim(request,{ticket,parent:r.parent,image:r.image,created:r.created,...(typeof r.id==='string' && {id:r.id})});
  }
}
export async function recoverJobs(request:Request,self:string) {
  initialized??=recover(request,self).catch(err=>{initialized=undefined;throw err;});
  await initialized;
}
