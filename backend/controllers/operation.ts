import type { EventEmitter } from 'node:events';

export type CommandLifetime = Pick<EventEmitter, 'once' | 'off'> & { destroyed: boolean; deadline?: number };
export class CommandError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export const maxOutputBytes = 16 * 1024 * 1024;
const budgets = new WeakMap<CommandLifetime, { bytes: number; started: number }>();
// Receipt cleanup has its own deadline and uses an ordinary operation slot, even during drain.
type Admission = false | 'scan' | 'cleanup';
const pending = new Map<() => void, Admission>();
const cancellations = new Set<(reason: CommandError) => void>();
let active = 0;
let scanners = 0;
let shuttingDown = false;

function available(admission: Admission) {
  return admission === 'scan' ? scanners < 2 : active < 8;
}

function startNext() {
  let next: (() => void) | undefined;
  for (const [start, admission] of pending) {
    if ((shuttingDown && admission !== 'cleanup') || !available(admission)) continue;
    next ??= start;
    if (admission === 'cleanup') { next = start; break; }
  }
  if (next) {
    pending.delete(next);
    next();
  }
}

export function cancelCommands() {
  shuttingDown = true;
  for (const cancel of Array.from(cancellations).reverse()) cancel(new CommandError(503, 'Server shutting down'));
}

export interface Operation {
  signal: AbortSignal;
  account: (bytes: number) => void;
}

// The owner calls finish only when the socket or child has released its resources.
export async function runOperation<T>(owner: CommandLifetime, timeout: number, admission: Admission,
  launch: (operation: Operation, finish: (...outcome: [null, T] | [CommandError, T?]) => void) => void): Promise<T> {
  if (shuttingDown && admission !== 'cleanup') throw new CommandError(503, 'Server shutting down');
  const budget = budgets.get(owner) ?? { bytes: 0, started: Date.now() };
  budgets.set(owner, budget);
  const deadline = owner.deadline === undefined ? budget.started + timeout : Math.min(owner.deadline, Date.now() + timeout);
  if (owner.destroyed) throw new CommandError(499, 'Request closed');
  if (Date.now() >= deadline) throw new CommandError(504, 'Command timed out');
  const canStart = available(admission);
  if (!canStart && admission !== 'cleanup' && pending.size >= 256) throw new CommandError(503, 'Command capacity exceeded');

  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    let running = false;
    let settled = false;
    const onClose = () => cancel(new CommandError(499, 'Request closed'));
    const timer = setTimeout(() => cancel(new CommandError(504, 'Command timed out')), deadline - Date.now());
    owner.once('close', onClose);
    if (admission !== 'cleanup') cancellations.add(cancel);

    function cleanup() {
      clearTimeout(timer);
      owner.off('close', onClose);
      cancellations.delete(cancel);
    }

    function cancel(error: CommandError) {
      if (controller.signal.aborted || settled) return;
      controller.abort(error);
      if (!running) {
        pending.delete(start);
        cleanup();
        reject(error);
      }
    }

    function account(bytes: number) {
      budget.bytes += bytes;
      if (budget.bytes > maxOutputBytes) cancel(new CommandError(502, 'Command output limit exceeded'));
    }

    function start() {
      if (owner.destroyed || Date.now() >= deadline) {
        cancel(new CommandError(owner.destroyed ? 499 : 504, owner.destroyed ? 'Request closed' : 'Command timed out'));
        startNext();
        return;
      }
      running = true;
      if (admission === 'scan') scanners++;
      else active++;
      function release() {
        settled = true;
        cleanup();
        if (admission === 'scan') scanners--;
        else active--;
        startNext();
      }
      try {
        launch({ signal: controller.signal, account }, (...outcome) => {
          if (settled) return;
          release();
          if (controller.signal.aborted) reject(controller.signal.reason);
          else if (outcome[0]) reject(outcome[0]);
          else resolve(outcome[1]);
        });
      } catch (error) {
        if (!settled) { release(); reject(error); }
      }
    }
    if (canStart) start();
    else pending.set(start, admission);
  });
}
