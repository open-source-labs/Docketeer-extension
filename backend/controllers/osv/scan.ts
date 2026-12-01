import { randomUUID } from 'node:crypto';
import { osvConfig, osvSource, osvVersion, type OsvProvenance } from '../../contracts/osv';
import { withInventory } from '../osv/job';
import { queryInventory } from '../osv/service';
import { EventEmitter } from 'node:events';
import type { ScanObject, ScanResult } from '../../contracts/scan';
import { CommandError, type CommandLifetime } from '../operation';
import { inspect } from '../docker/engine';
import { ScanResults } from './results';


const results = new ScanResults();
const flights = new Map<string, ScanFlight>();
const active = new Map<ScanFlight, Promise<void>>();
const forced = new Map<string, symbol>();
let callers = 0;
let stopped = false;
type Reply = ScanResult & { scanId: string };
const closed = () => new CommandError(499, 'Request closed');
const changed = () => new CommandError(409, 'Image or scan revision changed. Refresh and retry.');

// A flight owns the child. Each live response owns one removable subscription.
// Detaching never leaves a promise reaction holding the disconnected response.
class ScanFlight extends EventEmitter {
  constructor(readonly deadline: number, readonly identity: string) { super(); }
  destroyed = false;
  private readonly waiters = new Set<(result: Reply | Error) => void>();

  join(request: CommandLifetime, deadline: number): Promise<Reply> {
    return new Promise((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const finish = (value: Reply | Error) => {
        clearTimeout(timer);
        this.waiters.delete(finish);
        request.off('close', cancel);
        if (value instanceof Error) reject(value);
        else resolve(value);
      };
      const detach = (reason: CommandError) => {
        finish(reason);
        if (!this.waiters.size) this.stop(reason);
      };
      const cancel = () => detach(closed());
      if (deadline < this.deadline) {
        timer = setTimeout(() => detach(new CommandError(504, 'Command timed out')), Math.max(0, deadline - Date.now())).unref();
      }
      this.waiters.add(finish);
      request.once('close', cancel);
      if (request.destroyed) cancel();
    });
  }

  finish(result: Reply | Error) {
    for (const waiter of this.waiters) waiter(result);
  }

  stop(reason: Error) {
    if (this.destroyed) return;
    this.destroyed = true;
    this.emit('close');
    this.finish(reason);
  }
}

async function imageId(name: string, lifetime: CommandLifetime) {
  const { Id } = await inspect(lifetime, 'image', name);
  if (typeof Id !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(Id)) {
    throw new CommandError(502, 'Cannot verify the image identity on the mounted Engine.');
  }
  return Id;
}

async function compute(name: string, timeStamp: string, flight: ScanFlight) {
  return withInventory(flight,name,async (inventory,platform,signal,archiveIdentity,discoveredAt,stages)=>{
    const lookupStart=performance.now();
    const {everything,queried,skipped}=await queryInventory(inventory.packages,signal);
    const omitted=skipped+inventory.unsupported,completedAt=Date.now();
    const provenance:OsvProvenance={engine:'osv',version:osvVersion,source:osvSource,configuration:osvConfig,image:name,platform,archiveIdentity,discoveredAt,completedAt,
      timings:{...stages,osvMs:Math.round(performance.now()-lookupStart)},
      coverage:'discovered-package-versions',completeness:!queried?'unsupported':omitted||inventory.extractionWarnings?'partial':'queried',
      freshness:'unknown',discovered:inventory.packages.length+inventory.unsupported,queried,skipped:omitted,extractionWarnings:inventory.extractionWarnings};
    const counts:ScanObject={};
    for (const row of everything) counts[row.Severity]=(counts[row.Severity]??0)+1;
    const scan:Reply={scanId:randomUUID(),timeStamp,provenance,vulnerabilites:counts,everything,saved:false};
    return {scan,validUntil:provenance.completeness==='queried'?completedAt+15*60000:0};
  });
}

export async function scanImage(name: string, time: string, expected: string | undefined, force: boolean, request: CommandLifetime) {
  if (stopped || callers >= 256) throw new CommandError(503, 'Scan capacity unavailable');
  const deadline = Date.now() + 15 * 60_000;
  const ticket = force ? Symbol() : undefined;
  if (ticket) forced.set(name, ticket);
  callers++;
  try {
    const id = await imageId(name, request);
    if (ticket && forced.get(name) !== ticket) throw changed();
    if (expected && !id.slice(7).startsWith(expected.replace(/^sha256:/, ''))) throw changed();
    if (request.destroyed) throw closed();
    if (stopped) throw new CommandError(503, 'Server shutting down');
    const key = id;
    const pending = flights.get(name);
    if (!force) {
      if (pending?.identity === key && !pending.destroyed) return await pending.join(request, deadline);
      const hit = results.get(name, key);
      if (hit) return hit;
    }
    if (active.size >= 256) throw new CommandError(503, 'Scan capacity unavailable');
    if (force && pending?.identity === key) pending?.stop(changed());
    results.forget(name);
    const flight = new ScanFlight(deadline, key);
    flights.set(name, flight);
    const reply = flight.join(request, deadline);
    async function execute() {
      try {
        const { scan, validUntil } = await compute(id, time, flight);
        const current = name !== id ? await imageId(name, flight) : id;
        if (current !== id) throw changed();
        if (flight.destroyed) return;
        if (flights.get(name) === flight) results.put(name, key, scan, validUntil);
        flight.finish(scan);
      } catch (err) {
        flight.finish(err instanceof Error ? err : new Error('Scan failed'));
      } finally {
        active.delete(flight);
        if (flights.get(name) === flight) flights.delete(name);
      }
    }
    // Both lifetimes settle on cancellation, including during child teardown.
    const execution = execute();
    active.set(flight, execution);
    const [, result] = await Promise.all([execution, reply]);
    return result;
  } finally {
    callers--;
    if (ticket && forced.get(name) === ticket) forced.delete(name);
  }
}

export const acknowledgeScanSave = (images: readonly { scanId?: unknown }[]) => results.acknowledge(images);

export function stopScans() {
  stopped = true;
  for (const flight of active.keys()) flight.stop(new CommandError(503, 'Server shutting down'));
  results.clear();
  return Promise.all(active.values());
}
