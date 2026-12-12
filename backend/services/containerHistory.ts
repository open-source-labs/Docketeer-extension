import { lifecycleWindow } from '../controllers/docker/lifecycle';
import { InterfaceHistory, networkGroups } from './interfaceHistory';
import { readLinuxHistory } from './linuxResources';
import { dataCapacity } from './dataCapacity';
import { evaluateNative, nativeReadings } from './nativeAlerts';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { Observation } from '../contracts/monitoring';
import { readHistoryFrame, type CounterFrame } from '../controllers/docker/containerSample';
import { containerIdentities } from '../controllers/docker/inventory';
import { saveObservations } from '../db/history';

const period = 60000, maxContainers = 100;
const interfaces = new InterfaceHistory();
const info = {interfacesObserved:0,interfacesEligible:0,state:'starting',lastSweep:null as number | null, running:0, attempted:0, observed:0};
export function collectionStatus() {
  const readings = latest.map(({id,name,values}) => ({id,name,cpu:values.cpu,memory:values.memory}));
  return {enabled:true,...info,readings};
}
type Previous = { frame:CounterFrame; segment:string };
let previous = new Map<string,Previous>();
let latest: readonly Observation[] = [];
export function currentObservations() {
  const age = info.lastSweep === null ? Infinity : Date.now() - info.lastSweep;
  return info.state === 'current' && age >= 0 && age <= 90000 && latest.every(row => Math.abs(Date.now()-row.time) <= 90000)
    ? {completedAt:info.lastSweep, rows:latest} : null;
}
let timer: NodeJS.Timeout | undefined, pending: Promise<void> | undefined, stopping = false;
const shutdown = new AbortController();
let firstOfPair = true;
let cursor = 0, lastWall = 0, lastMono = 0, failures = 0;
const owners = new Set<EventEmitter & {destroyed:boolean;deadline:number}>();

async function owned<T>(deadline: number, action:(owner:EventEmitter & {destroyed:boolean;deadline:number})=>Promise<T>) {
  const owner = Object.assign(new EventEmitter(),{destroyed:stopping,deadline});
  owners.add(owner);
  try { return await action(owner); }
  finally { owners.delete(owner); }
}

async function sweep() {
  const now = Date.now(), mono = performance.now(), deadline = now+30000;
  if (Math.abs(now-lastWall-(mono-lastMono)) > 2000 || mono-lastMono > 90000) previous.clear();
  // Query completed event windows on the same minute schedule. No continuously
  // occupied Engine slot, retry loop or second inventory poll is needed.
  if (lastWall && previous.size) {
    const changed=await owned(deadline,owner=>lifecycleWindow(owner,lastWall,now)).catch(()=>null);
    if (changed===null) previous.clear();
    else for (const id of changed) previous.delete(id);
  }
  lastWall = now; lastMono = mono;
  const running = await owned(deadline,owner=>containerIdentities(owner,false));
  running.sort((a,b)=>a.id.localeCompare(b.id));
  const total = running.length, count = Math.min(total,maxContainers);
  const next = new Map<string,Previous>(), rows: Observation[] = [];
  let pos = 0;
  // At most two Engine slots for history. Statistics never use size=true or an exec.
  async function collect() {
    while (!stopping && pos<count && Date.now()<deadline) {
      const item = running[(cursor+pos++)%total];
      if (!item) continue;
      const last = previous.get(item.id);
      try {
        const read = await owned(deadline,owner=>readHistoryFrame(owner,item.id,last?.frame));
        if (!read || Math.abs(read.frame.time-Date.now())>15000 || stopping) continue;
        const segment = last && read.elapsed ? last.segment : randomUUID();
        next.set(item.id,{frame:read.frame,segment});
        rows.push({id:item.id,name:item.name,started:read.frame.started,segment,time:read.frame.time,elapsed:read.elapsed,health:read.health,values:read.values});
      } catch { /* A removed, restarted or unavailable container has a gap. */ }
    }
  }
  await Promise.all([collect(),collect()]);
  if (stopping) return;
  // Pair samples before rotating whenever the time or count budget cut the sweep short.
  if (pos<total) {
    if (!firstOfPair) cursor=(cursor+pos)%total;
    firstOfPair=!firstOfPair;
  } else {cursor=0;firstOfPair=true;}
  const capacity=await dataCapacity();
  const environment=await owned(Date.now()+4000,owner=>readLinuxHistory(owner,capacity)).catch(()=>({vm:null,row:null,interfaces:new Map<string,{rx:number|null;tx:number|null}>()}));
  if (stopping) return;
  const complete = rows.length === total;
  const links=interfaces.sample(networkGroups(next,previous,complete),environment.interfaces,environment.row?.segment ?? '',now);
  try {
    await saveObservations(rows,now,environment.row,links.rows);
    info.interfacesObserved=links.rows.length;
    info.interfacesEligible=links.eligible;
    previous = next;
    latest = rows;
    Object.assign(info,{state:complete?'current':'partial',lastSweep:Date.now(),running:total,attempted:pos,observed:rows.length});
  } finally {
    // A full disk can block persistence while the disk alert is most useful.
    if (!stopping) await evaluateNative(nativeReadings(rows,complete,environment.vm,capacity),now,shutdown.signal);
  }
}

export function startContainerHistory() {
  if (timer || pending || stopping) return;
  function tick() {
    timer = undefined;
    const start = performance.now();
    pending = sweep().then(()=>{failures=0;}).catch(()=>{
      previous.clear(); info.state='unavailable'; failures=Math.min(4,failures+1);
    }).finally(()=>{
      pending=undefined;
      if (!stopping) timer=setTimeout(tick,Math.max(1000,period*2**failures-(performance.now()-start))).unref();
    });
  }
  timer=setTimeout(tick,1000).unref();
}

export async function stopContainerHistory() {
  stopping=true;
  shutdown.abort();
  clearTimeout(timer);
  for (const owner of owners) { owner.destroyed=true; owner.emit('close'); }
  await pending;
}
