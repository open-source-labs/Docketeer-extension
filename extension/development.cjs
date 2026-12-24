// Keep both dev servers under PID 1 so Docker stop can drain the SQLite worker.
const { spawn } = require('node:child_process');
const path = require('node:path');
const children = new Set();
let stopping = false;

function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
}

function start(name, directory, script) {
  const cwd = path.resolve(__dirname, '..', directory);
  const child = spawn(process.execPath, [script], { cwd, stdio: ['pipe', 'inherit', 'inherit'] });
  children.add(child);
  child.on('error', error => { console.error(name + ': ' + error.message); process.exitCode = 1; });
  child.once('close', (code, signal) => {
    children.delete(child);
    // Terminal interrupts reach the whole foreground group. The API must acknowledge its drain with zero.
    const viteStopped = name === 'Vite' && (code === 130 || code === 143 || signal === 'SIGINT' || signal === 'SIGTERM');
    const graceful = code === 0 || viteStopped;
    if (!stopping || !graceful) {
      console.error(name + ' exited with ' + (signal || code));
      process.exitCode = 1;
    }
    stop();
  });
}

process.on('SIGTERM', stop);
process.on('SIGINT', stop);
start('API', 'backend', 'dist/server.js');
start('Vite', 'ui', 'node_modules/vite/bin/vite.js');
