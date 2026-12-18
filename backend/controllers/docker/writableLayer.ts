import { isRecord } from '../../contracts/record';
import { writableLayerMetric, type WritableLayer } from '../../contracts/writableLayer';
import { CommandError, type CommandLifetime } from '../operation';
import { engineSession } from './engine';

export function projectWritableLayer(body: Buffer, id: string): WritableLayer {
  let row: unknown;
  try {
    // Keep exact Engine int64 tokens. Never accept quoted numbers as size measurements.
    row = JSON.parse(body.toString(), (key: string, value: unknown, ctx?: {source?: string}) =>
      key === 'SizeRw' ? (typeof value === 'number' && ctx?.source && /^\d{1,19}$/.test(ctx.source) &&
        BigInt(ctx.source) <= 9223372036854775807n ? ctx.source : null) : value);
  } catch { throw new CommandError(502, 'Invalid container size response'); }
  if (!isRecord(row) || row.Id !== id) throw new CommandError(502, 'Invalid container size identity');
  return {metric: writableLayerMetric, id, bytes: typeof row.SizeRw === 'string' ? row.SizeRw : null, observedAt: new Date().toISOString()};
}

export function readWritableLayer(owner: CommandLifetime, id: string) {
  return engineSession(owner, 15000, 51, async session =>
    projectWritableLayer(await session.request('GET', '/containers/' + id + '/json?size=1', [200]), id));
}
