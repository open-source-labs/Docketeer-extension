import { linuxObservation } from './linuxCounters';
import type { DataCapacity } from '../contracts/dataCapacity';
import { open } from 'node:fs/promises';
import { release } from 'node:os';
import { isRecord } from '../contracts/record';
import type { LinuxResources } from '../contracts/engineResources';
import { engineJson, engineSession } from '../controllers/docker/engine';
import type { CommandLifetime } from '../controllers/operation';

async function boundedRead(path: string, limit: number) {
  try {
    await using file = await open(path);
    // procfs st_size is usually zero. Bound input even on very large hosts.
    const read = Buffer.alloc(limit + 1);
    let length = 0;
    while (length <= limit) {
      const { bytesRead } = await file.read(read, length, read.length - length, null);
      if (!bytesRead) return read.toString('ascii', 0, length);
      length += bytesRead;
    }
  } catch { /* A namespaced or unavailable source yields missing fields. */ }
  return '';
}

const proc = (name:string, size:number) => boundedRead('/proc/'+name,size);
const netFile = '/run/docketeer-vm/netdev';
export function hasVmNetworkMount(mounts:string) {
  return mounts.split('\n').some(line => {
    const [mount,fs] = line.split(' - '), fields = mount?.split(' ');
    // Linux can unhash a proc dentry while the bind still holds the live inode.
    // Accept only the kernel's exact suffix on the verified PID 1 source.
    return (fields?.[3] === '/1/net/dev' || fields?.[3] === '/1/net/dev//deleted') && fields[4] === netFile &&
      fields[5]?.split(',').includes('ro') && fs?.startsWith('proc ');
  });
}
async function vmNetwork() {
  const mounts = await proc('self/mountinfo',512*1024);
  return hasVmNetworkMount(mounts) ? boundedRead(netFile,128*1024) : '';
}

function first(raw: string) {
  const match = /^(\d+(?:\.\d+)?)(?:\s|$)/.exec(raw.trim());
  const n = Number(match?.[1]);
  return Number.isFinite(n) ? n : null;
}

export function linuxSummary(info: unknown, kernel: string, stat: string, mem: string, load: string, up: string): LinuxResources | null {
  if (!isRecord(info) || info.OSType !== 'linux' || typeof info.NCPU !== 'number' || !Number.isSafeInteger(info.NCPU) || info.NCPU < 1 ||
      typeof info.MemTotal !== 'number' || !Number.isSafeInteger(info.MemTotal) || info.MemTotal <= 0) return null;
  const fields = new Map<string, number>();
  for (const [,name,amount] of mem.matchAll(/^(MemTotal|MemAvailable|SwapTotal|SwapFree):\s*(\d+) kB$/gm)) {
    const bytes = Number(amount) * 1024;
    if (name && Number.isSafeInteger(bytes)) fields.set(name, bytes);
  }
  const cpuCount = info.NCPU, memoryTotal = info.MemTotal;
  const verified = info.KernelVersion === kernel && stat.match(/^cpu\d+\s/gm)?.length === cpuCount && fields.get('MemTotal') === memoryTotal;
  const available = verified ? fields.get('MemAvailable') : undefined;
  const swapTotal = verified ? fields.get('SwapTotal') ?? null : null, free = fields.get('SwapFree');
  return {cpuCount, memoryTotal, memoryAvailable: available !== undefined && available <= memoryTotal ? available : null,
    swapTotal, swapFree: swapTotal !== null && free !== undefined && free <= swapTotal ? free : null,
    load1: verified ? first(load) : null, uptimeSeconds: verified ? first(up) : null};
}

async function readScope(owner: CommandLifetime) {
  if (process.platform !== 'linux') return null;
  return engineSession(owner, 4000, 51, async session => {
    const info = engineJson(await session.request('GET', '/info', [200]));
    const [stat, mem, load, up] = await Promise.all([proc('stat', 512 * 1024), proc('meminfo', 32 * 1024),
      proc('loadavg', 1024), proc('uptime', 1024)]);
    session.signal.throwIfAborted();
    const vm = linuxSummary(info, release(), stat, mem, load, up);
    return vm && {vm,stat,mem};
  });
}

export async function readLinuxResources(owner:CommandLifetime) {
  return (await readScope(owner))?.vm ?? null;
}

let last: ReturnType<typeof linuxObservation>['frame'] | undefined;
export async function readLinuxHistory(owner:CommandLifetime, capacity:DataCapacity|null) {
  const data=await readScope(owner);
  if (!data || data.vm.uptimeSeconds===null) {last=undefined;return {vm:data?.vm ?? null,row:null,interfaces:new Map<string,{rx:number|null;tx:number|null}>()};}
  const [disk,net,boot]=await Promise.all([proc('diskstats',256*1024),vmNetwork(),proc('sys/kernel/random/boot_id',128)]);
  const scope=/^[a-f0-9-]{36}$/.test(boot.trim()) ? boot.trim()+'/'+data.vm.cpuCount : '';
  const result=linuxObservation(data.vm,scope,data.stat,data.mem,disk,net,capacity,Date.now(),performance.now(),last);
  last=result.frame;
  return {vm:data.vm,row:result.row,interfaces:result.interfaces};
}
