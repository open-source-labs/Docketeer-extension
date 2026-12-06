// Exercise the actual transport on a private Unix socket or an ephemeral loopback port.
const { once } = require('node:events');
const http = require('node:http');

const fs = jest.requireActual('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

function serve(appFactory, tcp = false) {
  let dir;
  let socketPath;
  let server;
  beforeAll(async () => {
    if (tcp) server = appFactory().listen(0, '127.0.0.1');
    else {
      dir = fs.mkdtempSync(join(tmpdir(), 'dt-'));
      socketPath = join(dir, 'api.sock');
      server = appFactory().listen(socketPath);
    }
    await once(server, 'listening');
  });
  afterAll(() => new Promise((resolve, reject) => {
    server.close(error => {
      if (dir) fs.rmdirSync(dir);
      if (error) reject(error);
      else resolve();
    });
  }));

  return (method, path, body, headers = {}, signal) => new Promise((resolve, reject) => {
    const payload = Buffer.isBuffer(body) ? body : JSON.stringify(body);
    const request = http.request({
      ...(tcp ? { hostname: '127.0.0.1', port: server.address().port } : { socketPath }), method, path,
      agent: false, signal, headers: { 'Content-Type': 'application/json',
        ...(payload === undefined ? {} : { 'Content-Length': Buffer.byteLength(payload) }), ...headers },
    }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, text }));
    });
    request.on('error', reject);
    request.setTimeout(2000, () => request.destroy(new Error('Route did not finish')));
    request.end(payload);
  });
}
module.exports = { serve };
