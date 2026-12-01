import { isRecord } from './record';

export const writableLayerMetric = 'docker.container.writable_layer_bytes.v1';
export interface ContainerIdentity { id: string; name: string }
export function isContainerIdentity(row: unknown): row is ContainerIdentity {
  return isRecord(row) && typeof row.id === 'string' && /^[a-f0-9]{64}$/.test(row.id) && typeof row.name === 'string';
}
export interface WritableLayer {
  metric: typeof writableLayerMetric;
  id: string;
  bytes: string | null;
  observedAt: string;
}
export function isWritableLayer(row: unknown): row is WritableLayer {
  return isRecord(row) && row.metric === writableLayerMetric && typeof row.id === 'string' && /^[a-f0-9]{64}$/.test(row.id) &&
    typeof row.observedAt === 'string' && Number.isFinite(Date.parse(row.observedAt)) &&
    (row.bytes === null || (typeof row.bytes === 'string' && /^\d{1,19}$/.test(row.bytes)));
}
