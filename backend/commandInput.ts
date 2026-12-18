import { mediaType, type Guard } from './http';
import { isIPv6 } from 'node:net';

type Check = (value: unknown) => boolean;
type Fields = Record<string, Check>;
type Inputs = { body?: Fields; params?: Fields; query?: Fields };

export function commandInput(schema: Inputs = {}, message = 'Invalid command input'): Guard {
  return (req, res) => {
    const hasBody = req.raw.headers['transfer-encoding'] || Number(req.raw.headers['content-length']) > 0;
    if (hasBody && !['application/json', 'application/x-www-form-urlencoded'].includes(mediaType(req.raw) ?? '')) {
      res.status(415).json({ error: 'Unsupported command content type' });
      return false;
    }
    for (const location of ['body', 'params', 'query'] as const) {
      const fields: Fields = schema[location] ?? {};
      const values = req[location] ?? {};
      if (typeof values !== 'object' || Array.isArray(values) ||
          Object.keys(values).some(key => !Object.prototype.hasOwnProperty.call(fields, key)) ||
          Object.entries(fields).some(([key, check]) => !check(values[key]))) {
        res.status(400).json({ error: message });
        return false;
      }
    }
    return true;
  };
}

export const resourceName: Check = value => typeof value === 'string' && value.length <= 4096 &&
  /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(value) && !/\s/.test(value);

export const inventorySize: Check = value => value === undefined || value === '0';

// Creation requires a name. Lookup also accepts short, unambiguous ID prefixes.
export const newContainerName: Check = value => {
  if (typeof value !== 'string') return false;
  const name = value.startsWith('/') ? value.slice(1) : value;
  return name.length >= 2 && resourceName(name);
};
export const containerSelector: Check = value => newContainerName(value) ||
  (typeof value === 'string' && value.length === 1 && /[0-9a-f]/.test(value));

// Network aliases have a broader grammar than container and volume names.
// Keep names safe for Docker's resource paths and allow ordinary spaces and Unicode.
export const networkName: Check = value => typeof value === 'string' && value.length <= 4096 &&
  value.trim().length > 0 && !value.trimStart().startsWith('-') && value !== '.' && value !== '..' &&
  // Reject ASCII control bytes in Docker resource paths.
  // oxlint-disable-next-line no-control-regex
  !/[/\\?#%\u0000-\u001f\u007f]/.test(value);

// Docker distribution reference grammar. Match path components separately from registry and tag.
const pathPart = '[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*';
const domainPart = '[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?';
const domain = `(?:${domainPart}(?:\\.${domainPart})*|\\[[0-9a-fA-F:]+\\])(?::[0-9]+)?`;
const repo = new RegExp(`^(?:${domain}/)?${pathPart}(?:/${pathPart})*$`);
const repository: Check = value => typeof value === 'string' && value.length <= 255 &&
  !/\s/.test(value) && repo.test(value) && (!value.startsWith('[') || isIPv6(value.slice(1, value.indexOf(']'))));
export const imageTag: Check = value => typeof value === 'string' && !/\s/.test(value) && /^[\w][\w.-]{0,127}$/.test(value);
export const imageReference: Check = value => {
  if (typeof value !== 'string' || value.length > 520 || /\s/.test(value)) return false;
  const [name, digest, ...extra] = value.split('@');
  if (!name || extra.length || (digest !== undefined && !/^(?:sha256:[a-f0-9]{64}|sha384:[a-f0-9]{96}|sha512:[a-f0-9]{128})$/.test(digest))) return false;
  const colon = name.lastIndexOf(':');
  return colon > name.lastIndexOf('/') ? repository(name.slice(0, colon)) && imageTag(name.slice(colon + 1)) : repository(name);
};

// Scan timestamps are display metadata (locale-specific strings in saved records).
export const scanTime: Check = value => typeof value === 'string' && value.trim().length > 0 &&
  // Locale-specific timestamps may contain Unicode but cannot carry protocol controls.
  // oxlint-disable-next-line no-control-regex
  value.length <= 128 && !/[\u0000-\u001f\u007f]/.test(value);
export const historyRecordId: Check = value => typeof value === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(value);
export function isHistoryPage(query: Record<string, unknown>): query is { before?: string } {
  return Object.keys(query).every(key => key === 'before') && (query.before === undefined ||
    (typeof query.before === 'string' && /^\d{1,16}\/[a-zA-Z0-9._-]{1,128}$/.test(query.before)));
}
export const containerList: Check = value => {
  if (typeof value !== 'string') return false;
  const names = value.split(',');
  return names.length <= 256 && names.every(containerSelector);
};
export const logTime: Check = value => {
  if (value === undefined || value === '') return true;
  if (typeof value !== 'string' || /\s/.test(value)) return false;
  const iso = /^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/.exec(value);
  if (!iso || !Number.isFinite(Date.parse(value))) return false;
  const calendarDate = value.slice(0, 10);
  return new Date(calendarDate).toISOString().startsWith(calendarDate);
};
export const offset: Check = value => value === undefined ||
  (typeof value === 'string' && /^-?\d{1,3}$/.test(value) && !/\s/.test(value) && Math.abs(Number(value)) <= 840);
