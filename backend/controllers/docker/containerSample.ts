import type { MetricValues, Observation } from '../../contracts/monitoring';
import type { ContainerSample } from '../../contracts/containerSample';
import { isRecord } from '../../contracts/record';
import { CommandError, type CommandLifetime } from '../operation';
import { engineJson, engineSession } from './engine';

const object = (value: unknown) => isRecord(value) ? value : {};
const counter = (value: unknown) => typeof value === 'bigint' && value >= 0n ? value : null;

function sum(values: unknown[]) {
  if (!values.length) return null;
  let total = 0n;
  for (const value of values) {
    const n = counter(value);
    if (n === null) return null;
    total += n;
  }
  return String(total);
}

function cpuCounters(raw: unknown) {
  const cpu = object(raw), usage = object(cpu.cpu_usage);
  return { total: counter(usage.total_usage), system: counter(cpu.system_cpu_usage),
    cores: counter(cpu.online_cpus) ?? (Array.isArray(usage.percpu_usage) ? BigInt(usage.percpu_usage.length) : null) };
}

function cpuDelta(cpu: ReturnType<typeof cpuCounters>, prev?: ReturnType<typeof cpuCounters>) {
  return prev && cpu.cores && cpu.cores === prev.cores && cpu.total !== null && prev.total !== null &&
    cpu.system !== null && prev.system !== null && cpu.total >= prev.total && cpu.system > prev.system
    ? 100 * Number(cpu.cores) * Number(cpu.total-prev.total)/Number(cpu.system-prev.system) : null;
}

function nanos(value: unknown) {
  if (typeof value !== 'string') return null;
  const parts = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts) return null;
  const ms = Date.parse(parts[1] + String(parts[3]));
  return Number.isFinite(ms) ? BigInt(ms) * 1000000n + BigInt((parts[2] ?? '').padEnd(9, '0')) : null;
}

function decode(bytes: Buffer, id: string, oneShot = false) {
  // Docker nanosecond counters can exceed 2^53. Node 26 supplies the original numeric token.
  const reviver = (_key: string, value: unknown, ctx?: { source?: string }) => {
    if (typeof value !== 'number') return value;
    return ctx?.source && /^\d{1,20}$/.test(ctx.source) ? BigInt(ctx.source) : null;
  };
  let raw: unknown;
  try { raw = JSON.parse(bytes.toString(), reviver); }
  catch { throw new CommandError(502, 'Invalid Docker statistics'); }
  // Engine 28 omits identity in the one-shot payload. Only the immutable-ID
  // request followed by an exact inspect may establish the source in that case.
  const omitId = oneShot && /^[a-f0-9]{64}$/.test(id) && isRecord(raw) && (raw.id === undefined || raw.id === '');
  if (!isRecord(raw) || (!omitId && raw.id !== id)) throw new CommandError(502, 'Invalid Docker statistics identity');
  return raw;
}

function project(raw: Record<string, unknown>, id: string, started: string): ContainerSample | null {
  const time = typeof raw.read === 'string' ? raw.read : '';
  const now = nanos(time), begin = nanos(started), prev = nanos(raw.preread);
  if (now === null || begin === null || begin <= 0n || now < begin) return null;
  const cpu = cpuCounters(raw.cpu_stats), last = cpuCounters(raw.precpu_stats);
  const valid = prev !== null && prev >= begin && now > prev && now - prev <= 15_000_000_000n;
  let cpuPercent = null;
  if (valid && cpu.cores && cpu.total !== null && last.total !== null && cpu.system !== null && last.system !== null &&
      cpu.total >= last.total && cpu.system > last.system && (last.cores === null || last.cores === cpu.cores)) {
    cpuPercent = 100 * Number(cpu.cores) * Number(cpu.total - last.total) / Number(cpu.system - last.system);
  }
  const mem = object(raw.memory_stats), stats = object(mem.stats);
  const memory = counter(mem.usage), v1 = counter(stats.total_inactive_file), v2 = counter(stats.inactive_file);
  const inactive = v1 !== null && memory !== null && v1 < memory ? v1 : v2 ?? v1;
  const working = memory === null || inactive === null ? null : inactive < memory ? memory - inactive : memory;
  const nets = Object.values(object(raw.networks)).map(object);
  const entries = object(raw.blkio_stats).io_service_bytes_recursive;
  const io = (op: string) => sum(Array.isArray(entries) ? entries.filter(entry => isRecord(entry) &&
    typeof entry.op === 'string' && entry.op.toLowerCase() === op).map(entry => object(entry).value) : []);
  return { id, time, started, cpuPercent, memory: memory?.toString() ?? null, workingSet: working?.toString() ?? null,
    limit: counter(mem.limit)?.toString() ?? null, rx: sum(nets.map(n => n.rx_bytes)), tx: sum(nets.map(n => n.tx_bytes)),
    readBytes: io('read'), writeBytes: io('write'), pids: counter(object(raw.pids_stats).current)?.toString() ?? null };
}

export function projectSample(bytes: Buffer, id: string, started: string) {
  return project(decode(bytes, id), id, started);
}

export interface CounterFrame {
  started: string;
  time: number;
  cpu: ReturnType<typeof cpuCounters>;
  io: Record<string, Map<string, bigint>>;
}

// A delta is valid only when *every* contributing interface/device survives
// the interval and none of its counters regresses. Never subtract aggregate totals.
function rate(before: Map<string, bigint> | undefined, after: Map<string, bigint> | undefined, ms: number) {
  if (!before?.size || !after || before.size !== after.size || ms <= 0) return null;
  let delta = 0n;
  for (const [key, n] of after) {
    const last = before.get(key);
    if (last === undefined || last > n) return null;
    delta += n - last;
  }
  return Number(delta) * 1000 / ms;
}

export function historyFrame(bytes: Buffer, id: string, started: string, last?: CounterFrame) {
  const raw = decode(bytes, id, true);
  const sample = project(raw, id, started);
  if (!sample) return null;
  const time = Date.parse(sample.time);
  const io: CounterFrame['io'] = {};
  for (const [key, property] of [['rx','rx_bytes'],['tx','tx_bytes']] as const) {
    const list = Object.entries(object(raw.networks));
    if (list.length > 256) continue;
    const values = new Map<string,bigint>();
    for (const [name,item] of list) {
      const n = counter(object(item)[property]);
      if (n === null) { values.clear(); break; }
      values.set(name,n);
    }
    io[key] = values;
  }
  const devices = object(raw.blkio_stats).io_service_bytes_recursive;
  if (Array.isArray(devices) && devices.length <= 1024) {
    for (const [key,op] of [['rd','read'],['wr','write']] as const) {
      const values = new Map<string,bigint>();
      for (const item of devices) {
        if (!isRecord(item) || typeof item.op !== 'string' || item.op.toLowerCase() !== op) continue;
        const n = counter(item.value), major = counter(item.major), minor = counter(item.minor);
        const device = String(major) + ':' + String(minor);
        if (n === null || major === null || minor === null || values.has(device)) { values.clear(); break; }
        values.set(device,n);
      }
      io[key] = values;
    }
  }
  const cpu = cpuCounters(raw.cpu_stats);
  const frame: CounterFrame = {started, time, cpu, io};
  const elapsed = last && last.started === started && time > last.time && time-last.time <= 90_000 ? time-last.time : 0;
  const prev = elapsed ? last?.cpu : undefined;
  const numeric = (n: string | null) => n !== null && Number.isSafeInteger(Number(n)) ? Number(n) : null;
  const cpuPercent = cpuDelta(cpu, prev);
  const memoryFields = object(object(raw.memory_stats).stats);
  const exact = (value:unknown) => {
    const n=counter(value);
    return n!==null && n<=BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : null;
  };
  // Prefer hierarchical v1 values. v2 reports anonymous resident memory as anon.
  // Neither swap limits nor VM-wide swap describe usage by this container.
  const rss=exact(memoryFields.anon ?? memoryFields.total_rss ?? memoryFields.rss);
  const swapBytes=exact(memoryFields.total_swap ?? memoryFields.swap);
  const values: MetricValues = {cpu:cpuPercent, memory:numeric(sample.memory), rss, memoryLimit:numeric(sample.limit), swapBytes, working:numeric(sample.workingSet), pids:numeric(sample.pids),
    rx:rate(last?.io.rx, io.rx,elapsed), tx:rate(last?.io.tx,io.tx,elapsed),
    rd:rate(last?.io.rd, io.rd,elapsed), wr:rate(last?.io.wr,io.wr,elapsed)};
  return {frame, elapsed, values};
}

function collect<T>(owner: CommandLifetime, selector: string, once: boolean, consume: (bytes: Buffer,id: string,started: string,health: NonNullable<Observation['health']>) => T) {
  return engineSession(owner, 6000, 51, async session => {
    const base = '/containers/' + selector;
    const result = await session.request('GET', base + '/stats?stream=false' + (once ? '&one-shot=true' : ''), [200]);
    // Inspect after the read. A replacement or later execution cannot inherit this observation.
    const row = engineJson(await session.request('GET', base + '/json', [200]));
    if (!isRecord(row) || typeof row.Id !== 'string' || !/^[a-f0-9]{64}$/.test(row.Id) ||
      !row.Id.startsWith(selector) || !isRecord(row.State)) throw new CommandError(502, 'Invalid statistics source');
    if (row.State.Running !== true || typeof row.State.StartedAt !== 'string') return null;
    const health = row.State.Health;
    const status = isRecord(health) ? health.Status : undefined;
    const observed = status === 'healthy' || status === 'starting' || status === 'unhealthy' ? status :
      health === undefined ? 'none' : 'unknown';
    return consume(result, row.Id, row.State.StartedAt, observed);
  });
}

// Keep only recent CPU baselines. The first sample can already display memory and I/O.
const liveFrames = new Map<string, Pick<CounterFrame, 'time' | 'started' | 'cpu'>>();

export function readSample(owner: CommandLifetime, selector: string) {
  if (!/^[a-f0-9]{64}$/.test(selector)) return collect(owner, selector, false, projectSample);
  return collect(owner, selector, true, (bytes, id, started) => {
    const raw = decode(bytes, id, true);
    const sample = project(raw, id, started);
    if (!sample) return null;
    const time = Date.parse(sample.time);
    const cpu = cpuCounters(raw.cpu_stats);
    const previous = liveFrames.get(id);
    if (previous?.started === started && time > previous.time && time - previous.time <= 15_000) {
      sample.cpuPercent = cpuDelta(cpu, previous.cpu);
    }
    if (!previous || time > previous.time) {
      liveFrames.delete(id);
      liveFrames.set(id, { time, started, cpu });
      if (liveFrames.size > 256) liveFrames.delete(liveFrames.keys().next().value!);
    }
    return sample;
  });
}

export function readHistoryFrame(owner: CommandLifetime, id: string, last?: CounterFrame) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new CommandError(400, 'An immutable container ID is required for history');
  return collect(owner, id, true, (bytes, source, started, health) => {
    const result = historyFrame(bytes, source, started, last);
    return result && { ...result, health };
  });
}
