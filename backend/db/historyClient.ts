import { Worker } from 'node:worker_threads';
import type { HistoryOp } from './historyWorker';

const unavailable = () => new Error('History operation could not be confirmed');

export class HistoryClient {
  private readonly worker: Worker;
  private next = 0;
  private closing = false;
  private bytes = 0;
  private readonly pending = new Map<number, { resolve(value: unknown): void; reject(reason: Error): void; bytes: number }>();

  constructor(path: string) {
    this.worker = new Worker(require.resolve('./historyWorker'), { workerData: path });
    this.worker.on('message', ({ id, value, failed }: { id: number; value: unknown; failed?: boolean }) => {
      const job = this.pending.get(id);
      if (!job) return;
      this.pending.delete(id);
      this.bytes -= job.bytes;
      if (failed) job.reject(unavailable());
      else job.resolve(value);
    });
    const stop = () => {
      this.closing = true;
      for (const job of this.pending.values()) job.reject(unavailable());
      this.pending.clear();
      this.bytes = 0;
    };
    this.worker.on('error', stop);
    this.worker.on('exit', stop);
  }

  call<T>(op: HistoryOp, args: string[] = []): Promise<T> {
    const bytes = args.reduce((sum, arg) => sum + Buffer.byteLength(arg), 0);
    const read = op !== 'close' && !op.startsWith('save');
    if (this.closing || (op !== 'close' && (this.pending.size >= (read ? 28 : 32) ||
      this.bytes + bytes > 64 * 1024 * 1024))) return Promise.reject(unavailable());
    if (op === 'close') this.closing = true;
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      this.worker.postMessage({ id, op, args });
      this.pending.set(id, { resolve: value => resolve(value as T), reject, bytes });
      this.bytes += bytes;
    });
  }
}
