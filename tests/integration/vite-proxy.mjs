import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createBrowserCredential } from '../../backend/dist/browserCredential.js';
import { apiTransport } from '../../backend/dist/apiTransport.js';

const fromUI = createRequire(new URL('../../ui/package.json', import.meta.url));
const fromBackend = createRequire(new URL('../../backend/package.json', import.meta.url));
const { createServer, loadConfigFromFile } = await import(pathToFileURL(fromUI.resolve('vite')));
const express = fromBackend('express');
process.env.MODE = 'browser';
const config = (await loadConfigFromFile({ command: 'serve', mode: 'development' }, './ui/vite.config.mts')).config;
const proxy = config.server.proxy['/api'];
assert.equal(proxy.target, 'http://127.0.0.1:3000');
assert.equal(proxy.changeOrigin, false);
const app = express();
const credential = createBrowserCredential();
process.once('exit', credential.remove);
let accepted = 0;
app.use('/api', apiTransport(true, credential.token), (req, res) => { accepted++; res.sendStatus(204); });
const backend = app.listen(0, '127.0.0.1');
await once(backend, 'listening');
proxy.target = 'http://127.0.0.1:' + backend.address().port;
const vite = await createServer({ ...config, configFile: false, root: './ui', logLevel: 'error',
  server: { ...config.server, host: '127.0.0.1', port: 0, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
try {
  await vite.listen();
  const send = (host, origin, bearer) => new Promise((resolve, reject) => {
    request({ hostname: '127.0.0.1', port: vite.httpServer.address().port, path: '/api/fixture',
      method: 'DELETE', headers: { Host: host, Origin: origin, ...(bearer && { Authorization: 'Bearer ' + bearer }) } }, res => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject).end();
  });
  assert.equal(await send('localhost:4000', 'http://localhost:4000'), 401);
  assert.equal(await send('localhost:4000', 'http://localhost:4000', 'invalid'), 401);
  assert.equal(await send('localhost:4000', 'http://localhost:4000', credential.token), 204);
  assert.equal(await send('localhost:4000', 'https://other.test', credential.token), 403);
  assert.equal(await send('invalid.test:4000', 'http://invalid.test:4000', credential.token), 403);
  const fileResponse = await fetch('http://127.0.0.1:' + vite.httpServer.address().port + '/@fs' + credential.path);
  assert.ok([403, 404].includes(fileResponse.status), 'Vite must deny the private token file');
  await fileResponse.body?.cancel();
  assert.equal(accepted, 1);
  console.log('Only the authorized same-origin request reached the fixture. Private token file access was denied.');
} finally {
  await vite.close();
  await new Promise(resolve => backend.close(resolve));
}
