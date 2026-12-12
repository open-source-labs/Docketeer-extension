import fs from 'fs';
import process from 'process';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { openHistory, closeHistory } from './db/history';
import { recoverAtStartup } from './controllers/osv/job';
import { stopScans } from './controllers/osv/scan';
import { cancelCommands } from './controllers/operation';
import { createBrowserCredential } from './browserCredential';
import { createApp } from './app';
import { startContainerHistory, stopContainerHistory } from './services/containerHistory';

const browser = process.env.MODE === 'browser';
const credential = browser ? createBrowserCredential() : undefined;
if (credential) process.once('exit', credential.remove);
const app = createApp(browser, credential?.token);

let listener: Server | undefined;
let draining = false;
async function start() {
  await openHistory();
  if (draining) return;
  if (credential) {
    const host = process.env.DOCKETEER_DEV_HOST || '127.0.0.1';
    listener = app.listen(3000, host, () => {
      console.log(`Listening on http://${host}:3000`);
      console.log(`Browser token file: ${credential.path}`);
    });
  } else {
    const socketPath = '/run/guest-services/backend.sock';

    // The guest-services directory is private to this extension.
    try {
      fs.unlinkSync(socketPath);
    }
    catch (err) {
      if (!(err instanceof Error && 'code' in err && err.code === 'ENOENT')) throw err;
    }

    listener = app.listen(socketPath, () => console.log(`Listening on socket: ${socketPath}`));
  }
  // Bind errors are asynchronous. Route them through startup cleanup before starting any jobs.
  await once(listener, 'listening');
  if (draining) return;
  startContainerHistory();
  void recoverAtStartup().catch(() => console.error('Pending scanner jobs require recovery on the Docketeer data volume.'));
}
void start().catch(async () => {
  console.error('Backend startup failed. Check the private Docketeer data directory and listener.');
  await closeHistory().catch(() => {});
  process.exit(1);
});

process.once('exit', cancelCommands);

function shutdown() {
  if (draining) return;
  draining = true;
  const collected = stopContainerHistory();
  const scans = stopScans();
  async function drained(error?: Error) {
    try {
      await scans;
      await collected;
      await closeHistory();
      if (error) throw error;
      process.exit(0);
    } catch {
      console.error('Backend resource cleanup failed.');
      process.exit(1);
    }
  }
  if (listener) {
    listener.close(drained);
    listener.closeIdleConnections();
  } else drained().catch(() => process.exit(1));
  cancelCommands();
  // Bound draining clients even when another service is unavailable.
  setTimeout(() => process.exit(1), 8_000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
if (process.env.STATUS === 'development') process.on('SIGUSR2', shutdown); // manual development restart

module.exports = app;
