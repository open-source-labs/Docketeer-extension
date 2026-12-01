import type { ScanObject } from '../../../../backend/contracts/scan';

// All fills use dark ink. Labels carry the meaning in every color mode.
export const severityPalette = {
  Critical: '#f398af',
  High: '#ffb479',
  Medium: '#f2d579',
  Low: '#8ecbee',
  Negligible: '#a6d9cc',
  Unknown: '#c1c5d2',
} satisfies Record<keyof ScanObject, string>;
