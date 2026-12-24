import { isRecord } from './record';

export const capacityFields = ['total', 'used', 'available', 'reserved'] as const;
export type DataCapacity = Record<typeof capacityFields[number], string>;

export function isDataCapacity(value: unknown): value is DataCapacity {
  return isRecord(value) && capacityFields.every(field => typeof value[field] === 'string' && /^\d{1,30}$/.test(value[field]));
}
