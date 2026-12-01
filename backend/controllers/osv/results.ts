import { randomUUID } from 'node:crypto';
import type { ScanResult } from '../../contracts/scan';
const maxAge = 15 * 60_000;

const maxEntries = 64;
const maxBytes = 16 * 1024 * 1024;
const maxItem = 1024 * 1024;

type Entry = { identity: string; bytes: Buffer; scanId: string; expires: number; saved?: { savedBatch: string; savedCount: number } };

// Only locally validated scan envelopes enter this store. Retain a single UTF-8
// buffer per entry, never the parsed tree. Map insertion order supplies LRU.
export class ScanResults {
  private readonly entries = new Map<string, Entry>();
  private bytes = 0;
  private expiry?: NodeJS.Timeout | undefined;

  private remove(key: string, entry: Entry) {
    this.bytes -= entry.bytes.length;
    this.entries.delete(key);
  }

  forget(key: string) {
    const entry = this.entries.get(key);
    if (entry) this.remove(key, entry);
  }

  get(key: string, identity: string): ScanResult | undefined {
    const entry = this.entries.get(key);
    if (entry?.identity !== identity) return;
    if (Date.now() >= entry.expires) { this.remove(key, entry); return; }
    this.entries.delete(key);
    this.entries.set(key, entry);
    const scan: ScanResult = JSON.parse(entry.bytes.toString('utf8'));
    return entry.saved ? { ...scan, ...entry.saved, saved: true } : scan;
  }

  put(key: string, identity: string, scan: ScanResult & { scanId: string }, validUntil: number) {
    this.forget(key);
    const expires = Math.min(Date.now() + maxAge, validUntil);
    if (!(expires > Date.now())) return;
    const json = JSON.stringify(scan);
    const size = Buffer.byteLength(json);
    if (size > maxItem) return;
    for (const [oldKey, entry] of this.entries) {
      if (this.entries.size < maxEntries && this.bytes + size <= maxBytes) break;
      this.remove(oldKey, entry);
    }
    let bytes: Buffer;
    try { bytes = Buffer.from(json); } catch (error) {
      if (error instanceof RangeError) return;
      throw error;
    }
    this.entries.set(key, { identity, bytes, scanId: scan.scanId, expires });
    this.bytes += size;
    this.scheduleExpiry();
  }

  acknowledge(images: readonly { scanId?: unknown }[]) {
    const byId = new Map<string, Entry>();
    for (const entry of this.entries.values()) {
      delete entry.saved;
      byId.set(entry.scanId, entry);
    }
    const batch = randomUUID();
    for (const image of images) {
      const entry = typeof image.scanId === 'string' && byId.get(image.scanId);
      if (entry) entry.saved = { savedBatch: batch, savedCount: images.length };
    }
  }

  private scheduleExpiry() {
    clearTimeout(this.expiry);
    if (!this.entries.size) return;
    let next = Infinity;
    for (const entry of this.entries.values()) next = Math.min(next, entry.expires);
    this.expiry = setTimeout(() => {
      for (const [key, entry] of this.entries) if (Date.now() >= entry.expires) this.remove(key, entry);
      this.scheduleExpiry();
    }, Math.max(1, next - Date.now())).unref();
  }

  clear() {
    clearTimeout(this.expiry);
    this.entries.clear();
    this.bytes = 0;
  }
}
