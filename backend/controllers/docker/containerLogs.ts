import type { RequestHandler } from 'express';
import type { LogObject } from '../../../types';
import { CommandError, maxOutputBytes } from '../operation';
import { readLogs } from './logStream';

const toUTC = (dateString: string, offset: number): string => {
  const explicitOffset = /(?:Z|[+-]\d\d:\d\d)$/.test(dateString);
  const date = new Date(dateString.includes('T') && !explicitOffset
    ? dateString + 'Z' : dateString);
  const utc = new Date(date.getTime() + (explicitOffset ? 0 : offset) * 60_000);
  if (utc.getUTCFullYear() < 0 || utc.getUTCFullYear() > 9999) throw new CommandError(400, 'Invalid log time');
  const fraction = /\.\d{1,9}/.exec(dateString)?.[0].slice(1).replace(/0+$/, '');
  return utc.toISOString().slice(0, 19) + (fraction ? '.' + fraction : '') + 'Z';
}

const convertDates = (utcString: string, offset: number): string => {
  const local = new Date(Date.parse(utcString) - offset * 60_000);
  return local.toISOString().slice(0, 19).replace('T', ' ');
};

// Docker -t prefixes each log record with an RFC3339Nano timestamp and a space.
// Slice lazily so the route can check the size before retaining each enriched record.
function* parseLogString(output: string, containerName: string, offset: number): Generator<LogObject> {
  const prefix = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{9}Z /gm;
  let match = prefix.exec(output);
  while (match) {
    const start = prefix.lastIndex;
    const next = prefix.exec(output);
    yield {
      containerName,
      timeStamp: convertDates(match[0].trimEnd(), offset),
      logMsg: output.slice(start, next?.index ?? output.length),
    };
    match = next;
  }
}

export const getAllLogs: RequestHandler<{}, unknown, unknown, { containerNames: string; start?: string; stop?: string; offset?: string }> = async (req, res) => {
  const containerLogs: Record<'stdout' | 'stderr', LogObject[]> = {
    stdout: [],
    stderr: [],
  };
  const { containerNames, start, stop } = req.query;
  // The router validates query values before dispatch.
  const containerList = containerNames.split(',');
  const offset = Number(req.query.offset ?? 0);
  const since = start ? toUTC(start, offset) : undefined;
  const until = stop ? toUTC(stop, offset) : undefined;
  // Compare normalized UTC seconds and fractions without losing nanoseconds to Date.parse.
  if (since && until && since.slice(0, -1) > until.slice(0, -1)) {
    res.status(400).json({ error: 'Start must precede stop' });
    return;
  }
  let responseBytes = Buffer.byteLength(JSON.stringify(containerLogs));
  for (const name of containerList) {
    const output = await readLogs(res, name, since, until);
    for (const stream of ['stdout', 'stderr'] as const) {
      const records = containerLogs[stream];
      for (const entry of parseLogString(output[stream], name, offset)) {
        responseBytes += Buffer.byteLength(JSON.stringify(entry)) + (records.length ? 1 : 0);
        if (responseBytes > maxOutputBytes) throw new CommandError(502, 'Log response limit exceeded');
        records.push(entry);
      }
    }
  }
  res.json(containerLogs);
};
