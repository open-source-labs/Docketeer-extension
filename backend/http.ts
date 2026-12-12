import { createHash } from 'node:crypto';
import { IncomingMessage, ServerResponse, STATUS_CODES } from 'node:http';
import type { Transform } from 'node:stream';
import { finished } from 'node:stream/promises';
import { parse as parseQuery, type ParsedUrlQuery } from 'node:querystring';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { CommandError } from './controllers/operation';

export interface RequestData {
  raw: IncomingMessage;
  body: Record<string, unknown>;
  query: ParsedUrlQuery;
  params: Record<string, string>;
}

export class Response extends ServerResponse {
  status(code: number) {
    this.statusCode = code;
    return this;
  }

  json(value: unknown) {
    this.sendJson(JSON.stringify(value));
  }

  sendJson(text: string) {
    this.sendText(text, 'application/json; charset=utf-8');
  }

  sendStatus(code: number) {
    this.status(code).sendText(STATUS_CODES[code]!, 'text/plain; charset=utf-8');
  }

  private sendText(text: string, contentType: string) {
    const size = Buffer.byteLength(text);
    // Keep existing weak validators usable across a backend upgrade.
    const hash = createHash('sha1').update(text).digest('base64').slice(0, 27);
    const tag = '"' + size.toString(16) + '-' + hash + '"';
    this.setHeader('ETag', 'W/' + tag);
    const { method, headers } = this.req;
    const matches = headers['if-none-match']?.split(',').map(value => value.trim().replace(/^W\//, ''));
    if ((method === 'GET' || method === 'HEAD') && this.statusCode >= 200 && this.statusCode < 300 &&
        !/(?:^|,)\s*no-cache\s*(?:,|$)/i.test(headers['cache-control'] ?? '') &&
        (headers['if-none-match'] === '*' || matches?.includes(tag))) this.statusCode = 304;
    if (this.statusCode === 204 || this.statusCode === 304) {
      this.end();
      return;
    }
    this.setHeader('Content-Type', contentType);
    this.setHeader('Content-Length', size);
    this.end(method === 'HEAD' ? undefined : text);
  }
}

export type Handler = (req: RequestData, res: Response) => unknown;
export type Guard = (req: RequestData, res: Response) => boolean;
export interface Route {
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  handler: Handler;
  guard?: Guard;
  scope?: string;
}

export function group(prefix: string, routes: Route[]): Route[] {
  return routes.map(route => ({
    ...route,
    scope: prefix + (route.scope ?? ''),
    path: prefix + (route.path === '/' ? '' : route.path),
  }));
}

class InputError extends Error {
  constructor(readonly status: 400 | 413 | 415) { super(); }
}

export function mediaType(req: IncomingMessage) {
  return req.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
}

const decompress = new Map<string, () => Transform>([
  ['gzip', createGunzip], ['br', createBrotliDecompress], ['deflate', createInflate],
]);

async function readBody(req: IncomingMessage, largeReport: boolean) {
  if (!req.headers['content-length'] && !req.headers['transfer-encoding']) return;
  const type = mediaType(req);
  const json = type === 'application/json';
  if (!json && type !== 'application/x-www-form-urlencoded') return;

  const limit = largeReport && json ? 50 * 1024 * 1024 : 64 * 1024;
  const charset = /;\s*charset\s*=\s*"?([^;"\s]+)/i.exec(req.headers['content-type'] ?? '')?.[1]?.toLowerCase() ?? 'utf-8';
  const charsets = json ? ['utf-8', 'utf-16', 'utf-16le', 'utf-16be'] : ['utf-8', 'iso-8859-1'];
  if (!charsets.includes(charset)) throw new InputError(415);
  const encoding = req.headers['content-encoding']?.toLowerCase() ?? 'identity';
  const decoder = decompress.get(encoding)?.();
  if (!decoder && encoding !== 'identity') throw new InputError(415);
  if (!decoder && Number(req.headers['content-length']) > limit) throw new InputError(413);

  const abort = () => decoder?.destroy(new Error('Request aborted'));
  req.once('aborted', abort);
  const stream = decoder ? req.pipe(decoder) : req;
  try {
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const chunk of stream.iterator({ destroyOnReturn: false })) {
      length += chunk.length;
      if (length > limit) throw new InputError(413);
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks, length);
    const utf = charset === 'utf-16' && bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : charset;
    const text = charset === 'iso-8859-1' ? bytes.toString('latin1') : new TextDecoder(utf).decode(bytes);
    if (json) {
      if (!text) return {};
      const value = JSON.parse(text);
      if (value === null || typeof value !== 'object') throw new InputError(400);
      return value;
    }
    if (text.split('&', 1001).length > 1000) throw new InputError(413);
    const options = charset === 'iso-8859-1' ? { decodeURIComponent: unescape } : {};
    return parseQuery(text, '&', '=', options);
  } catch (error) {
    throw error instanceof InputError ? error : new InputError(400);
  } finally {
    req.off('aborted', abort);
    if (decoder) {
      req.unpipe(decoder);
      decoder.destroy();
    }
  }
}

function compileRoute(route: Route) {
  const names: string[] = [];
  const pattern = route.path.split('/').map(segment => {
    if (!segment.startsWith(':')) return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    names.push(segment.slice(1));
    return '([^/]+)';
  }).join('/');
  return { ...route, names, match: new RegExp('^' + pattern + '/?$', 'i') };
}

function sendOptions(res: Response, routes: Route[]) {
  const scope = routes[0]?.scope;
  if (!scope) return false;
  const methods = new Set<string>(routes.filter(route => route.scope === scope).map(route => route.method));
  if (methods.has('GET')) methods.add('HEAD');
  const allow = [...methods].sort().join(', ');
  res.writeHead(200, { Allow: allow, 'Content-Type': 'text/plain', 'Content-Length': allow.length,
    'X-Content-Type-Options': 'nosniff' }).end(allow);
  return true;
}

export function apiHandler(routes: Route[], authorize: (req: IncomingMessage, res: Response) => boolean,
  beforeMonitoring: () => Promise<unknown>) {
  const table = routes.map(compileRoute);
  return async (req: IncomingMessage, res: Response) => {
    try {
      const url = req.url ?? '/';
      const index = url.indexOf('?');
      const path = index < 0 ? url : url.slice(0, index);
      if (/^\/api(?:\/|$)/i.test(path) && !authorize(req, res)) return;
      const largeReport = req.method === 'POST' && /^\/api\/docker\/image\/savescan\/?$/i.test(path);
      const body = /^\/api\/(docker|test\/cpu-stress)(?:\/|$)/i.test(path) ? await readBody(req, largeReport) : undefined;
      if (/^\/api\/docker\/monitoring(?:\/|$)/i.test(path)) await beforeMonitoring();
      const query = parseQuery(index < 0 ? '' : url.slice(index + 1), '&', '=', { maxKeys: 0 });
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      const options: Route[] = [];
      for (const route of table) {
        const matched = route.match.exec(path);
        if (!matched) continue;
        const params: Record<string, string> = Object.create(null);
        try {
          route.names.forEach((name, i) => { params[name] = decodeURIComponent(matched[i + 1]!); });
        } catch { throw new InputError(400); }
        if (method === 'OPTIONS') options.push(route);
        if (route.method !== method) continue;
        const data = { raw: req, body, params, query };
        if (!route.guard || route.guard(data, res)) await route.handler(data, res);
        return;
      }
      if (method === 'OPTIONS' && sendOptions(res, options)) return;
      res.status(404).json({ error: 'Endpoint does not exist' });
    } catch (error) {
      // Let a client finish writing its upload before a parser error closes the connection.
      if (error instanceof InputError && !req.complete && !req.destroyed) {
        req.resume();
        await finished(req).catch(() => {});
      }
      if (res.destroyed || res.headersSent) return res.destroy();
      if (error instanceof CommandError) res.status(error.status).json(error.message);
      else if (error instanceof InputError) {
        const messages = { 400: 'Invalid request', 413: 'Request too large', 415: 'Unsupported request encoding' };
        res.status(error.status).json({ error: messages[error.status] });
      } else {
        console.error('Unexpected backend request failure');
        res.status(500).json('internal server error');
      }
    } finally {
      req.resume();
    }
  };
}
