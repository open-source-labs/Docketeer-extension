const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { gzipSync } = require('node:zlib');

const build = resolve(__dirname, '../../ui/build');
const manifest = JSON.parse(readFileSync(resolve(build, '.vite/manifest.json'), 'utf8'));
const baseline = 110_325;
const limit = 120_000;

// Both lazy components mount on cold entry, including the closed scan-history disclosure.
const pending = ['index.html', 'src/components/Images/Images.tsx', 'src/components/Images/OsvHistory.tsx'];
const visited = new Set();
const files = new Set();
for (const key of pending) {
  if (visited.has(key)) continue;
  const chunk = manifest[key];
  if (!chunk?.file?.endsWith('.js')) throw new Error(`Missing cold Images chunk in build manifest (${key})`);
  visited.add(key);
  files.add(chunk.file);
  pending.push(...(chunk.imports ?? []));
}

let total = 0;
for (const file of files) total += gzipSync(readFileSync(resolve(build, file)), { level: 9 }).length;
console.log(`Cold Images JavaScript ${total} bytes gzipped (${baseline} baseline, ${limit} limit)`);
if (total > limit) {
  console.error(`Cold Images exceeds its JavaScript budget by ${total - limit} bytes.`);
  process.exitCode = 1;
}
