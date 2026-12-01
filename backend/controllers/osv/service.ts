import { rateFinding } from './rating';
import { setTimeout as delay } from 'node:timers/promises';
import { isRecord } from '../../contracts/record';
import { type ScanFinding } from '../../contracts/scan';
import { CommandError } from '../operation';

export interface Coordinate {name:string;version:string;ecosystem:string}
const ecosystems=new Set(['Alpine','AlmaLinux','Android','Azure Linux','BellSoft Hardened Containers','Bioconductor','Bitnami','Chainguard','ConanCenter','CRAN','crates.io','Debian','Echo','FreeBSD','GitHub Actions','Go','Hackage','Hex','Julia','Linux','Mageia','Maven','MinimOS','npm','NuGet','openEuler','openSUSE','Oracle Linux','OSS-Fuzz','Packagist','Photon OS','Pub','PyPI','Red Hat','Rocky Linux','RubyGems','SUSE','SwiftURL','Ubuntu','Wolfi']);
const advisoryId=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
export function coordinate(input:unknown):Coordinate|null {
  if (!isRecord(input)) return null;
  const {name,version,ecosystem}=input;
  if (typeof name!=='string' || typeof version!=='string' || typeof ecosystem!=='string') return null;
  const [family,...variants]=ecosystem.split(':');
  if (!family || !ecosystems.has(family) || variants.length>2 || !variants.every(v=>/^[a-zA-Z0-9._-]{1,30}$/.test(v))) return null;
  if (name.length>255 || !/^(?:@[a-z0-9._-]+\/)?[a-zA-Z0-9][a-zA-Z0-9+_./:-]*$/.test(name) ||
      name.includes('..') || name.includes('//') || name.includes(':/') || (name.startsWith('@') && family!=='npm') ||
      (family==='Maven' && name==='unknown') || !/^[a-zA-Z0-9][a-zA-Z0-9:.~+_-]{0,191}$/.test(version)) return null;
  return {name,version,ecosystem};
}
const invalid=()=>new CommandError(502,'OSV returned an incomplete or invalid response.');
let coolUntil=0;
async function readBody(response:Response,limit:number) {
  if (!response.body) throw invalid();
  const reader=response.body.getReader(),parts:Buffer[]=[];
  let length=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      length+=value.length;
      if (length>limit) throw invalid();
      parts.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown;
  } finally {await reader.cancel();}
}
async function request(path:string,signal:AbortSignal,body?:string) {
  for (let attempt=0;attempt<3;attempt++) {
    signal.throwIfAborted();
    // An overlapping response may extend Retry-After while this request sleeps.
    for (let wait=coolUntil-Date.now();wait>0;wait=coolUntil-Date.now()) {
      if (wait>30000) throw new CommandError(503,'OSV asked clients to retry later.');
      await delay(wait,undefined,{signal});
    }
    let reply:Response;
    try {
      reply=await fetch('https://api.osv.dev/v1/'+path,{
        method:body?'POST':'GET',...(body && {body,headers:{'Content-Type':'application/json'}}),
        redirect:'error',credentials:'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),
      });
    } catch {
      signal.throwIfAborted();
      coolUntil=Math.max(coolUntil,Date.now()+500*2**attempt);
      continue;
    }
    if (reply.ok && reply.status===200) return readBody(reply,8*1024**2).catch(()=>{signal.throwIfAborted();throw invalid();});
    await reply.body?.cancel();
    if (![429,502,503,504].includes(reply.status)) throw invalid();
    const raw=reply.headers.get('retry-after') ?? '';
    const next=/^\d+$/.test(raw)?Date.now()+Number(raw)*1000:Date.parse(raw);
    coolUntil=Math.max(coolUntil,Number.isFinite(next)?next:0,Date.now()+500*2**attempt);
  }
  throw new CommandError(503,'Google OSV is unavailable. Retry the scan later.');
}

type BatchItem={coord:Coordinate;token:string;seen:Set<string>};
export async function queryInventory(raw:unknown[],signal:AbortSignal) {
  const unique=new Map<string,Coordinate>();
  let skipped=0;
  for (const item of raw) {
    const coord=coordinate(item);
    if (!coord) {skipped++;continue;}
    unique.set(JSON.stringify(coord),coord);
  }
  if (unique.size>12000) throw new CommandError(413,'Package inventory exceeds the scan limit.');
  const hits=new Map<string,{modified:string;packages:Set<Coordinate>}>();
  let occurrences=0;
  const pending:BatchItem[]=[...unique.values()].map(coord=>({coord,token:'',seen:new Set()}));
  for (let batch=0;pending.length;batch++) {
    if (batch>=256) throw invalid();
    const items=pending.splice(0,100);
    const queries=items.map(({coord,token})=>({package:{name:coord.name,ecosystem:coord.ecosystem},version:coord.version,...(token && {page_token:token})}));
    const doc=await request('querybatch',signal,JSON.stringify({queries}));
    if (!isRecord(doc) || !Array.isArray(doc.results) || doc.results.length!==items.length) throw invalid();
    for (const [i,result] of doc.results.entries()) {
      const item=items[i];
      if (!item || !isRecord(result) || Object.keys(result).some(k=>k!=='vulns'&&k!=='next_page_token') ||
          (result.vulns!==undefined && !Array.isArray(result.vulns))) throw invalid();
      for (const v of result.vulns ?? []) {
        if (!isRecord(v) || typeof v.id!=='string' || !advisoryId.test(v.id) || typeof v.modified!=='string' ||
            !Number.isFinite(Date.parse(v.modified))) throw invalid();
        const hit=hits.get(v.id) ?? {modified:v.modified,packages:new Set<Coordinate>()};
        if (hit.modified!==v.modified) throw invalid();
        if (!hit.packages.has(item.coord)) {hit.packages.add(item.coord);occurrences++;}
        hits.set(v.id,hit);
        if (hits.size>4096 || occurrences>12000) throw invalid();
      }
      const token=result.next_page_token;
      if (token===undefined || token==='') continue;
      if (typeof token!=='string' || token.length>2048 || item.seen.has(token) || item.seen.size>=16) throw invalid();
      item.token=token;item.seen.add(token);pending.push(item);
    }
  }
  const everything:ScanFinding[]=[];
  // Two concurrent lookups per admitted job. At most two jobs share the scheduler.
  const iterator=hits.entries();
  const stop=new AbortController(), lifetime=AbortSignal.any([signal,stop.signal]);
  let projectedBytes=0;
  async function details() {
    for (const [id,hit] of iterator) {
      const doc=await request('vulns/'+encodeURIComponent(id),lifetime);
      if (!isRecord(doc) || doc.id!==id || typeof doc.modified!=='string' || !Number.isFinite(Date.parse(doc.modified)) || Date.parse(doc.modified)>Date.parse(hit.modified) ||
          doc.withdrawn || !Array.isArray(doc.affected) || !doc.affected.length ||
          (doc.aliases!==undefined && (!Array.isArray(doc.aliases) || !doc.aliases.every(v=>typeof v==='string' && advisoryId.test(v))))) throw invalid();
      // The batch endpoint confirms the match for the queried package version.
      // Older detail documents may describe a different set of affected releases.
      const staleDetails = Date.parse(doc.modified) < Date.parse(hit.modified);
      const aliases=staleDetails ? '' : (doc.aliases as string[]|undefined)?.join(', ') ?? '';
      const reported=!staleDetails && isRecord(doc.database_specific)?doc.database_specific.severity:undefined;
      const vectors=staleDetails ? [] : doc.severity ?? [];
      if (!Array.isArray(vectors) || !vectors.every(v=>isRecord(v) && typeof v.type==='string' && typeof v.score==='string')) throw invalid();
      const rating=staleDetails ? {Severity:'Unknown' as const,'Rating source':'Awaiting current OSV advisory details'} : await rateFinding(reported,vectors);
      const scores=vectors.map(v=>v.type+' '+v.score).join(', ');
      for (const coord of hit.packages) {
        const finding={Package:coord.name,'Version Installed':coord.version,'Vulnerability ID':id,...rating,'Data Source':'https://osv.dev/vulnerability/'+encodeURIComponent(id),
          Ecosystem:coord.ecosystem,'Reported severity vectors':scores,Aliases:aliases,Modified:staleDetails?hit.modified:doc.modified,
          Description:!staleDetails && typeof doc.summary==='string'?doc.summary.slice(0,1024):''};
        projectedBytes+=Buffer.byteLength(JSON.stringify(finding));
        if (projectedBytes>6*1024**2) throw invalid();
        everything.push(finding);
      }
    }
  }
  try {await Promise.all([details(),details()]);} finally {stop.abort();}
  everything.sort((a,b)=>a.Package.localeCompare(b.Package) || (a['Version Installed']??'').localeCompare(b['Version Installed']??'') || (a.Ecosystem??'').localeCompare(b.Ecosystem??'') || (a['Vulnerability ID']??'').localeCompare(b['Vulnerability ID']??''));
  return {everything,queried:unique.size,skipped};
}
