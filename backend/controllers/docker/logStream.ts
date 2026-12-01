import { isRecord } from '../../contracts/record';
import { CommandError, type CommandLifetime } from '../operation';
import { engineRequest, inspect } from './engine';

function invalid() { return new CommandError(502, 'Invalid Docker log stream'); }

// Docker frames can split UTF-8 sequences. Decode only after reassembling each stream.
// Two bounded passes avoid a new Buffer or array element per frame for tiny writes.
export function decodeLogs(bytes: Buffer, tty: boolean) {
  if (tty) return { stdout: bytes.toString(), stderr: '' };
  let stdoutLength = 0;
  for (let i = 0; i < bytes.length;) {
    if (bytes.length - i < 8 || (bytes[i] !== 1 && bytes[i] !== 2) || bytes.readUIntBE(i + 1, 3) !== 0) throw invalid();
    const length = bytes.readUInt32BE(i + 4);
    if (length > bytes.length - i - 8) throw invalid();
    if (bytes[i] === 1) stdoutLength += length;
    i += 8 + length;
  }
  const combined = Buffer.allocUnsafe(bytes.length);
  let out = 0, err = stdoutLength;
  for (let i = 0; i < bytes.length;) {
    const size = bytes.readUInt32BE(i + 4);
    if (bytes[i] === 1) out += bytes.copy(combined, out, i + 8, i + 8 + size);
    else err += bytes.copy(combined, err, i + 8, i + 8 + size);
    i += 8 + size;
  }
  return { stdout: combined.toString('utf8', 0, out), stderr: combined.toString('utf8', stdoutLength, err) };
}

// The Engine accepts Unix seconds with an optional nanosecond part. The route
// supplies normalized UTC strings; Date only converts the whole-second portion.
function engineTime(utc: string) {
  const [whole, fraction] = utc.slice(0, -1).split('.');
  return String(Date.parse(whole + 'Z') / 1000) + (fraction ? '.' + fraction : '');
}

export async function readLogs(owner: CommandLifetime, name: string, since?: string, until?: string) {
  const row = await inspect(owner, 'container', name);
  if (typeof row.Id !== 'string' || !/^[0-9a-f]{64}$/.test(row.Id) || !isRecord(row.Config) || typeof row.Config.Tty !== 'boolean') {
    throw new CommandError(502, 'Invalid log source');
  }
  const query = new URLSearchParams({ stdout: '1', stderr: '1', timestamps: '1' });
  if (since) query.set('since', engineTime(since));
  if (until) query.set('until', engineTime(until));
  return decodeLogs(await engineRequest(owner, 'GET', '/containers/' + row.Id + '/logs?' + query.toString(), [200]), row.Config.Tty);
}
