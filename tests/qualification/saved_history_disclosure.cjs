// Run against a local production build with Chrome and a disposable Desktop SDK fixture.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

async function verify() {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--allow-file-access-from-files'] });
  try {
    const page = await browser.newPage();
    const manifest = require('../../ui/build/.vite/manifest.json');
    const historyFile = manifest['src/components/Images/OsvHistory.tsx'].file;
    const requests = [];
    page.on('request', request => requests.push(request.url()));
    await page.addInitScript(() => {
      window.historyReads = [];
      window.ddClient = { extension: { vm: { service: { request: async ({ url }) => {
        const history = '/api/docker/image/history/osv';
        if (!url.startsWith(history)) return [];
        window.historyReads.push(url);
        if (url === history) return { rows: [{ id: 'saved-id', captured_ms: 1 }], more: null };
        if (url === history + '/saved-id') return { kind: 'vulnerability.osv.v1', imagesList: [] };
        throw new Error('Unexpected history request');
      } } } } };
    });
    await page.goto(pathToFileURL(resolve(__dirname, '../../ui/build/index.html')).href + '#/images');
    const summary = page.getByText('Saved online OSV scans', { exact: true });
    await summary.waitFor();
    await page.waitForLoadState('networkidle');
    const historyDownloads = () => requests.filter(url => url.endsWith('/' + historyFile)).length;
    assert.equal(historyDownloads(), 0);
    assert.deepEqual(await page.evaluate(() => window.historyReads), []);

    await summary.press('Enter');
    await page.getByRole('button', { name: /saved-id/ }).click();
    const table = page.getByRole('table', { name: 'OSV package coverage by image' });
    await table.waitFor();
    await summary.press('Space');
    await table.waitFor({ state: 'hidden' });
    await summary.press('Enter');
    await table.waitFor();
    assert.equal(historyDownloads(), 1);
    console.log('Saved scan history loaded on keyboard expansion and retained the selected record on reopening.');
  } finally {
    await browser.close();
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
