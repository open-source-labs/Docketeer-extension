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

type Advisory = Readonly<Pick<ScanFinding, 'Severity' | 'Rating source' | 'Description'> & {
  'Reported severity vectors': string;
  Aliases: string;
  Modified: string;
}>;
type DetailResult = { detail: Advisory } | { error: unknown };
type DetailFlight = { controller: AbortController; waiters: Set<(result: DetailResult) => void> };
const detailFlights = new Map<string, DetailFlight>();
const advisoryCache = new Map<string, { detail: Advisory; bytes: number; expiry: number }>();
let advisoryBytes = 0;

function cacheAdvisory(key: string, detail: Advisory) {
  const bytes = Buffer.byteLength(key) + Buffer.byteLength(JSON.stringify(detail));
  if (bytes > 16 * 1024) return;
  for (const [oldKey, entry] of advisoryCache) {
    if (advisoryCache.size < 1024 && advisoryBytes + bytes <= 2 * 1024 ** 2) break;
    advisoryCache.delete(oldKey);
    advisoryBytes -= entry.bytes;
  }
  advisoryCache.set(key, { detail, bytes, expiry: performance.now() + 15 * 60_000 });
  advisoryBytes += bytes;
}

function compareAdvisoryRevision(detail: string, match: string) {
  const milliseconds = Date.parse(detail) - Date.parse(match);
  if (milliseconds !== 0) return milliseconds;
  // OSV's batch response can truncate fractional seconds that its detail
  // response retains. Compare at the batch precision, beyond Date.parse's ms.
  const fraction = /\d{2}:\d{2}:\d{2}\.\d{3}(\d+)/;
  const expected = fraction.exec(match)?.[1] ?? '';
  const actual = (fraction.exec(detail)?.[1] ?? '').slice(0, expected.length).padEnd(expected.length, '0');
  return actual === expected ? 0 : actual > expected ? 1 : -1;
}

async function readAdvisory(id: string, modified: string, signal: AbortSignal) {
  const doc = await request('vulns/' + encodeURIComponent(id), signal);
  if (!isRecord(doc) || doc.id !== id || typeof doc.modified !== 'string' || !Number.isFinite(Date.parse(doc.modified)) ||
      doc.withdrawn || !Array.isArray(doc.affected) || !doc.affected.length ||
      (doc.aliases !== undefined && (!Array.isArray(doc.aliases) || !doc.aliases.every(v => typeof v === 'string' && advisoryId.test(v))))) throw invalid();
  const difference = compareAdvisoryRevision(doc.modified, modified);
  if (difference > 0) throw invalid();
  if (difference < 0) {
    // The batch confirms the match, but its detail endpoint has not caught up.
    const detail: Advisory = { Severity: 'Unknown', 'Rating source': 'Awaiting current OSV advisory details',
      'Reported severity vectors': '', Aliases: '', Modified: modified, Description: '' };
    return { detail, exact: false };
  }
  const vectors = doc.severity ?? [];
  if (!Array.isArray(vectors) || !vectors.every(v => isRecord(v) && typeof v.type === 'string' && typeof v.score === 'string')) throw invalid();
  const rating = await rateFinding(isRecord(doc.database_specific) ? doc.database_specific.severity : undefined, vectors);
  const detail: Advisory = { ...rating, 'Reported severity vectors': vectors.map(v => v.type + ' ' + v.score).join(', '),
    Aliases: (doc.aliases as string[] | undefined)?.join(', ') ?? '', Modified: doc.modified,
    Description: typeof doc.summary === 'string' ? doc.summary.slice(0, 1024) : '' };
  return { detail, exact: true };
}

function advisory(id: string, modified: string, signal: AbortSignal): Promise<Advisory> {
  signal.throwIfAborted();
  const key = JSON.stringify([id, modified]);
  const cached = advisoryCache.get(key);
  if (cached) {
    advisoryCache.delete(key);
    if (cached.expiry > performance.now()) {
      advisoryCache.set(key, cached);
      return Promise.resolve(cached.detail);
    }
    advisoryBytes -= cached.bytes;
  }
  let flight = detailFlights.get(key);
  if (!flight) {
    const current: DetailFlight = { controller: new AbortController(), waiters: new Set() };
    flight = current;
    detailFlights.set(key, current);
    const finish = (result: DetailResult) => {
      if (detailFlights.get(key) === current) detailFlights.delete(key);
      for (const deliver of current.waiters) deliver(result);
    };
    void readAdvisory(id, modified, current.controller.signal).then(({ detail, exact }) => {
      if (exact && !current.controller.signal.aborted) cacheAdvisory(key, detail);
      finish({ detail });
    }, error => finish({ error }));
  }
  const shared = flight;
  return new Promise((resolve, reject) => {
    const deliver = (result: DetailResult) => {
      shared.waiters.delete(deliver);
      signal.removeEventListener('abort', cancel);
      if ('detail' in result) resolve(result.detail);
      else reject(result.error);
    };
    const cancel = () => {
      deliver({ error: signal.reason });
      if (shared.waiters.size) return;
      if (detailFlights.get(key) === shared) detailFlights.delete(key);
      shared.controller.abort();
    };
    shared.waiters.add(deliver);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
  });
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
      const detail=await advisory(id,hit.modified,lifetime);
      lifetime.throwIfAborted();
      for (const coord of hit.packages) {
        const finding={Package:coord.name,'Version Installed':coord.version,'Vulnerability ID':id,...detail,
          'Data Source':'https://osv.dev/vulnerability/'+encodeURIComponent(id),Ecosystem:coord.ecosystem};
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
