import { randomUUID } from 'node:crypto';
import type { LinuxResources } from '../contracts/engineResources';
import type { DataCapacity } from '../contracts/dataCapacity';
import type { LinuxObservation } from '../contracts/linuxHistory';

type Counters = Map<string, bigint[]>;
type Frame = { time:number; mono:number; scope:string; segment:string; cpu:bigint[]; disk:Counters; net:Counters };
const ignoredDisk = /^(?:(?:ram|loop|fd|(?:h|s|v|xv)d[a-z]|nvme\d+n\d+p)\d+)$/;
function fields(parts: string[], indexes: number[]) {
  const result: bigint[] = [];
  for (const i of indexes) {
    const raw = parts[i];
    if (!raw || !/^\d{1,20}$/.test(raw)) return [];
    result.push(BigInt(raw));
  }
  return result;
}
function devices(text:string, disk:boolean):Counters {
  const out: Counters = new Map();
  for (const line of text.trim().split('\n')) {
    const separator = line.lastIndexOf(':');
    if (!disk && separator < 0) continue;
    const parts = (disk ? line : line.slice(separator+1)).trim().split(/\s+/);
    const name = disk ? parts[2] : line.slice(0,separator).trim();
    if (!name || (disk ? ignoredDisk.test(name) : name==='lo')) continue;
    const counters = fields(parts, disk ? [5,9,12] : [0,8]);
    const key = disk ? parts[0]+':'+parts[1]+'/'+name : name;
    if (!counters.length || out.has(key) || out.size >= 512) return new Map();
    out.set(key,counters);
  }
  return out;
}
function delta(next:bigint[], prev:bigint[]|undefined) {
  if (!prev || !next.length || next.length!==prev.length) return null;
  const result:number[]=[];
  for (const [i,n] of next.entries()) {
    const before=prev[i];
    if (before===undefined || n<before || n-before>BigInt(Number.MAX_SAFE_INTEGER)) return null;
    result.push(Number(n-before));
  }
  return result;
}
function rate(next:Counters, prev:Counters|undefined, ms:number, i:number, units:number) {
  if (!ms || !prev || !next.size || next.size!==prev.size) return null;
  let result=0;
  for (const [key,value] of next) {
    const n=delta(value,prev.get(key))?.[i];
    if (n===undefined) return null;
    result+=n;
  }
  return result*units*1000/ms;
}

export function linuxObservation(vm:LinuxResources, scope:string, stat:string, mem:string, disk:string, net:string,
  capacity:DataCapacity|null, time:number, mono:number, last?:Frame):{frame:Frame;row:LinuxObservation;interfaces:Map<string,{rx:number|null;tx:number|null}>} {
  const elapsed = last && scope && scope===last.scope && time>last.time && time-last.time<=90000 &&
    Math.abs((time-last.time)-(mono-last.mono))<2000 ? time-last.time : 0;
  const cpu = fields(/^cpu\s+([^\n]+)/m.exec(stat)?.[1]?.trim().split(/\s+/) ?? [],[0,1,2,3,4,5,6,7]);
  const frame:Frame={time,mono,scope,segment:elapsed && last ? last.segment : randomUUID(),cpu,disk:devices(disk,true),net:devices(net,false)};
  const ticks = elapsed ? delta(cpu,last?.cpu) : null;
  const total=ticks?.reduce((a,b)=>a+b,0) ?? 0;
  const amount=(field:string)=>{
    const raw = new RegExp('^'+field+':\\s*(\\d+) kB$','m').exec(mem)?.[1];
    const n=Number(raw)*1024;
    return Number.isSafeInteger(n) && n>=0 && n<=vm.memoryTotal ? n : null;
  };
  const ramFree=amount('MemFree'),ramCache=amount('Cached'),ramBuffers=amount('Buffers');
  const other=ramFree!==null && ramCache!==null && ramBuffers!==null ? vm.memoryTotal-ramFree-ramCache-ramBuffers : null;
  const interfaces=new Map<string,{rx:number|null;tx:number|null}>();
  for (const [name,pair] of frame.net) {
    const change=elapsed ? delta(pair,last?.net.get(name)) : null;
    interfaces.set(name,{rx:change?.[0]===undefined?null:change[0]*1000/elapsed,
      tx:change?.[1]===undefined?null:change[1]*1000/elapsed});
  }
  return {frame,interfaces,row:{time,segment:frame.segment,elapsed,values:{
    cpuBusy:ticks && total && ticks[3]!==undefined ? (total-ticks[3])*100/total : null,
    ramUsed:vm.memoryAvailable===null ? null : vm.memoryTotal-vm.memoryAvailable,ramAvailable:vm.memoryAvailable,
    ramFree,ramCache,ramBuffers,ramOther:other!==null && other>=0 ? other : null,
    swapUsed:vm.swapFree!==null && vm.swapTotal!==null ? vm.swapTotal-vm.swapFree : null,load:vm.load1,
    readRate:rate(frame.disk,last?.disk,elapsed,0,512),writeRate:rate(frame.disk,last?.disk,elapsed,1,512),
    ioBusy:rate(frame.disk,last?.disk,elapsed,2,0.001),netRx:rate(frame.net,last?.net,elapsed,0,1),netTx:rate(frame.net,last?.net,elapsed,1,1),
    dataUsed:capacity && Number.isSafeInteger(Number(capacity.used)) ? Number(capacity.used) : null,
  }}};
}
