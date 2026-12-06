// Optional Chrome gate against the loopback-only, authenticated production bundle.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { chromium } = require('playwright-core');

async function verify() {
  const origin = 'http://127.0.0.1:4000';
  const [containerId, containerName, linuxSnapshot, containerSnapshot] = process.argv.slice(2);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    const externalRequests = [];
    await page.route('**/*', route => {
      const target = new URL(route.request().url());
      if (target.origin === origin) return route.continue();
      externalRequests.push(target.origin);
      return route.abort();
    });

    await page.goto(origin + '/#/metrics');
    await page.getByRole('heading', { name: 'Connect to Docketeer' }).waitFor();
    await page.getByLabel('Browser token').fill(readFileSync(0, 'utf8').trim());
    const connect = performance.now();
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    const history = page.locator('section').filter({
      has: page.getByRole('heading', { name: 'Resource history', exact: true }),
    });
    await history.getByLabel('Container', { exact: true }).selectOption(containerId);
    const cpuChart = history.getByLabel(containerName + ' Container CPU in % of one CPU', { exact: true });
    await cpuChart.waitFor();
    const chartMs = performance.now() - connect;
    const readings = history.getByRole('region', { name: 'Historical readings' });
    const cpuTable = readings.getByRole('table', { name: /Container CPU .* by observation window/ });
    await cpuTable.getByRole('cell', { name: 'Unavailable', exact: true }).waitFor();
    const tableMs = performance.now() - connect;
    const assets = await page.evaluate(() => performance.getEntriesByType('resource')
      .filter(resource => /\/assets\/.*[.](js|css)$/.test(new URL(resource.name).pathname))
      .reduce((sum, resource) => ({
        requests: sum.requests + 1,
        decodedBytes: sum.decodedBytes + resource.decodedBodySize,
      }), { requests: 0, decodedBytes: 0 }));
    console.log(JSON.stringify({ connectToHistoryCanvasMs: chartMs, connectToReadingTableMs: tableMs, assets }));

    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForFunction(({ label, expectedWidth }) => {
        const chart = [...document.querySelectorAll('svg[role="img"]')].find(node => node.getAttribute('aria-label') === label);
        const bounds = chart?.getBoundingClientRect();
        return bounds && bounds.width > 0 && bounds.left >= 0 && bounds.right <= expectedWidth + 1;
      }, { label: containerName + ' Container CPU in % of one CPU', expectedWidth: width });
      await cpuTable.waitFor();
    }

    const scope = history.getByLabel('Resource scope', { exact: true });
    await scope.selectOption('linux');
    await history.getByLabel('Measurement', { exact: true }).selectOption('ramAvailable');
    await history.getByLabel('Docker Engine Linux environment Linux memory available in bytes', { exact: true }).waitFor();
    await readings.getByRole('table', { name: /Linux memory available .* by observation window/ }).waitFor();

    await scope.selectOption('interfaces');
    const interfaces = history.getByLabel('Interface', { exact: true });
    await interfaces.locator('option').filter({ hasText: /^Container interfaces · eth0/ }).waitFor({ state: 'attached' });
    const label = (await interfaces.locator('option').allTextContents())
      .find(text => text.startsWith('Container interfaces · eth0'));
    await interfaces.selectOption({ label });
    await history.getByLabel('Container interfaces · eth0 Network received in bytes/s', { exact: true }).waitFor();

    await page.goto(origin + '/#/snapshots');
    await page.getByRole('heading', { name: 'Compare snapshots' }).waitFor();
    await page.getByRole('combobox', { name: /^First snapshot/ }).selectOption(linuxSnapshot);
    await page.getByRole('combobox', { name: /^Second snapshot/ }).selectOption(containerSnapshot);
    const snapshot = page.getByRole('table', { name: 'Container CPU (% of one CPU)', exact: true });
    const row = snapshot.getByRole('row').filter({
      has: page.getByRole('rowheader', { name: containerName + ' (' + containerId.slice(0, 12) + ')', exact: true }),
    });
    await row.waitFor();
    assert.match(await row.getByRole('cell').nth(1).innerText(), /\d/);
    assert.deepEqual(externalRequests, []);
    console.log('Chrome rendered history at 375 px and 1280 px and compared the two restored snapshots.');
  } finally {
    await browser.close();
  }
}

verify().catch(error => { console.error(error.message); process.exitCode = 1; });
