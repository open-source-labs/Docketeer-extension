import { randomUUID } from 'node:crypto';
import { osvConfig, osvSource, osvVersion, type OsvProvenance } from '../../contracts/osv';
import { readInventory } from '../osv/job';
import { queryInventory } from '../osv/service';
import { EventEmitter } from 'node:events';
import type { ScanData, ScanObject, ScanResult } from '../../contracts/scan';
import { CommandError, runOperation, type CommandLifetime } from '../operation';
import { inspect } from '../docker/engine';
import { ScanResults } from './results';


const results = new ScanResults();
const flights = new Map<string, ScanFlight<ScanResult>>();
const sharedComputations = new Map<string, ScanFlight<Computed>>();
const active = new Map<ScanFlight<ScanResult>, Promise<void>>();
const computations = new Map<ScanFlight<Computed>, Promise<void>>();
const forced = new Map<string, symbol>();
const jobTimeout = 8 * 60_000;
let callers = 0;
let stopped = false;
type Computed = Omit<ScanData, 'scanId' | 'timeStamp'>;
const closed = () => new CommandError(499, 'Request closed');
const changed = () => new CommandError(409, 'Image or scan revision changed. Refresh and retry.');

// Both tag rows and immutable computations have removable subscriptions.
class ScanFlight<T> extends EventEmitter {
  constructor(readonly deadline: number, readonly identity: string) { super(); }
  destroyed = false;
  private readonly waiters = new Set<(result: T | Error) => void>();

  join(request: CommandLifetime, deadline: number): Promise<T> {
    return new Promise((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const finish = (value: T | Error) => {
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

  finish(result: T | Error) {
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

async function compute(target: string, flight: ScanFlight<Computed>, signal: AbortSignal): Promise<Computed> {
  const {inventory,platform,archiveIdentity,discoveredAt,stages} = await readInventory(flight, target);
  signal.throwIfAborted();
  const lookupStart=performance.now();
  const {everything,queried,skipped}=await queryInventory(inventory.packages,signal);
  const omitted=skipped+inventory.unsupported;
  const provenance:OsvProvenance={engine:'osv',version:osvVersion,source:osvSource,configuration:osvConfig,image:target,platform,archiveIdentity,discoveredAt,completedAt:Date.now(),
    timings:{...stages,osvMs:Math.round(performance.now()-lookupStart)},
    coverage:'discovered-package-versions',completeness:!queried?'unsupported':omitted||inventory.extractionWarnings?'partial':'queried',
    freshness:'unknown',discovered:inventory.packages.length+inventory.unsupported,queried,skipped:omitted,extractionWarnings:inventory.extractionWarnings};
  const counts:ScanObject={};
  for (const row of everything) counts[row.Severity]=(counts[row.Severity]??0)+1;
  return {provenance,vulnerabilites:counts,everything};
}

function scanContents(target: string, owner: ScanFlight<ScanResult>, force: boolean) {
  // A forced revision starts fresh package matching. Ordinary aliases may share
  // work while it is in flight, without sharing their tag-specific result state.
  const pending = !force && sharedComputations.get(target);
  if (pending && !pending.destroyed) return pending.join(owner, owner.deadline);
  if (computations.size >= 256) throw new CommandError(503, 'Scan capacity unavailable');
  const flight = new ScanFlight<Computed>(Math.min(owner.deadline, Date.now() + jobTimeout), target);
  if (!force) sharedComputations.set(target, flight);
  const reply = flight.join(owner, owner.deadline);
  async function execute() {
    let outcome: Computed | Error;
    try {
      // The scan slot spans discovery, cleanup and matching. Only discovery and
      // receipt cleanup acquire an Engine slot.
      outcome = await runOperation<Computed>(flight, jobTimeout, 'scan', ({ signal }, finish) => {
        void compute(target, flight, signal).then(value => finish(null, value), error => {
          finish(error instanceof CommandError ? error : new CommandError(502, 'Scan failed'));
        });
      });
    } catch (error) {
      outcome = error instanceof Error ? error : new Error('Scan failed');
    } finally {
      computations.delete(flight);
      if (sharedComputations.get(target) === flight) sharedComputations.delete(target);
    }
    flight.finish(outcome);
  }
  computations.set(flight, execute());
  return reply;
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
    if (force && pending) pending.stop(changed());
    results.forget(name);
    const flight = new ScanFlight<ScanResult>(deadline, key);
    flights.set(name, flight);
    const reply = flight.join(request, deadline);
    async function execute() {
      try {
        const computed = await scanContents(id, flight, force);
        const current = name !== id ? await imageId(name, flight) : id;
        if (current !== id) throw changed();
        if (flight.destroyed) return;
        const scan = { ...computed, scanId: randomUUID(), timeStamp: time, saved: false };
        const validUntil = computed.provenance.completeness === 'queried' ? computed.provenance.completedAt + 15 * 60_000 : 0;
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
  const reason = new CommandError(503, 'Server shutting down');
  for (const flight of computations.keys()) flight.stop(reason);
  for (const flight of active.keys()) flight.stop(reason);
  results.clear();
  return Promise.all([...active.values(), ...computations.values()]);
}
