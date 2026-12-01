import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

// The listener mode is selected at startup. Forwarding headers never select the transport.
export function apiTransport(browser: boolean, token?: string): RequestHandler {
  if (browser && (typeof token !== 'string' || token.length !== 64 || /[^a-f0-9]/.test(token))) {
    throw new Error('Missing or invalid browser credential');
  }
  const expected = browser ? Buffer.from('Bearer ' + token) : undefined;
  const hosts = new Set(['localhost', '127.0.0.1', '[::1]']
    .flatMap(name => [3000, 4000].map(port => `${name}:${port}`)));
  return (req, res, next) => {
    if (expected === undefined) {
      if (req.socket.remoteAddress === undefined && req.socket.localPort === undefined) return next();
    } else {
      const host = req.headers.host;
      const origin = req.headers.origin;
      const site = req.get('Sec-Fetch-Site');
      if (host && hosts.has(host) && (origin === undefined || origin === `http://${host}`) &&
          (site === undefined || site === 'same-origin' || site === 'none')) {
        res.set('Cache-Control', 'no-store');
        const supplied = Buffer.from(req.get('Authorization') ?? '');
        if (supplied.length === expected.length && timingSafeEqual(supplied, expected)) return next();
        res.set('WWW-Authenticate', 'Bearer realm="Docketeer"').status(401).json({ error: 'Browser token required' });
        return;
      }
    }
    res.status(403).json({ error: 'Untrusted API transport' });
  };
}
