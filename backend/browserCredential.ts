import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function createBrowserCredential() {
  if (process.platform === 'win32') {
    throw new Error('Browser mode requires private Unix file permissions. Run the backend in the development container or WSL.');
  }
  const token = randomBytes(32).toString('hex');
  // Outside the UI, its public directory and the source bind mounts. mkdtemp creates mode 0700.
  const directory = mkdtempSync('/tmp/docketeer-browser-');
  const path = join(directory, '.env.docketeer-token');
  const remove = () => {
    rmSync(path, { force: true });
    // Remove only the directory we created, and only if it is empty.
    try {
      rmdirSync(directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  };
  try {
    writeFileSync(path, token + '\n', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    remove();
    throw error;
  }
  return { token, path, remove };
}
