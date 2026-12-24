const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { gzipSync } = require('node:zlib');

const build = resolve(__dirname, '../../ui/build');
const manifest = JSON.parse(readFileSync(resolve(build, '.vite/manifest.json'), 'utf8'));

function coldBytes(page) {
  const pending = ['index.html', `src/components/${page}/${page}.tsx`];
  const files = new Set();
  for (const key of pending) {
    const chunk = manifest[key];
    if (!chunk?.file?.endsWith('.js')) throw new Error(`Missing cold ${page} chunk in build manifest (${key})`);
    if (files.has(chunk.file)) continue;
    files.add(chunk.file);
    pending.push(...(chunk.imports ?? []));
  }
  let total = 0;
  for (const file of files) total += gzipSync(readFileSync(resolve(build, file)), { level: 9 }).length;
  return total;
}

for (const [page, limit] of Object.entries({ Images: 95_000, Containers: 92_000 })) {
  const total = coldBytes(page);
  console.log(`Cold ${page} JavaScript ${total} bytes gzipped (${limit} limit)`);
  if (total > limit) {
    console.error(`Cold ${page} exceeds its JavaScript budget by ${total - limit} bytes.`);
    process.exitCode = 1;
  }
}
