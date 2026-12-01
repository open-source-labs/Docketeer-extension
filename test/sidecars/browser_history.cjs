// Optional Chrome gate against the loopback-only, authenticated production bundle.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { chromium } = require('playwright-core');

async function verify() {
  const origin = 'http://127.0.0.1:4000';
  const [containerId, snapshotId] = process.argv.slice(2);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const sidecarRequests=[];
    page.on('request',r=>{if (['49155','49156'].includes(new URL(r.url()).port)) sidecarRequests.push(r.url());});
    await page.goto(origin + '/#/metrics');
    await page.getByLabel('Browser token').fill(readFileSync(0, 'utf8'));
    const connect = performance.now();
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('heading',{name:'Resource monitoring'}).waitFor();
    await page.locator('canvas[aria-label]').waitFor();
    const chartMs=performance.now()-connect;
    await page.getByText('View readings as a table', { exact: true }).click();
    const table = page.getByRole('table', { name: /by observation window/ });
    await table.waitFor();
    assert.match(await table.innerText(), /Unavailable/);
    const assets=await page.evaluate(()=>performance.getEntriesByType('resource').filter(r=>
      new URL(r.name).pathname.startsWith('/assets/') && /\.(?:js|css)$/.test(new URL(r.name).pathname))
      .reduce((sum,r)=>({requests:sum.requests+1,decodedBytes:sum.decodedBytes+r.decodedBodySize}),{requests:0,decodedBytes:0}));
    console.log(JSON.stringify({connectToHistoryCanvasMs:chartMs,connectToReadingTableMs:performance.now()-connect,assets}));
    for (const width of [375, 1280]) {
      await page.setViewportSize({width, height: 900});
      await page.waitForFunction(expected => {
        const chart = document.querySelector('canvas[aria-label]')?.getBoundingClientRect();
        return chart && chart.width > 0 && chart.x >= 0 && chart.right <= expected + 1;
      },width);
    }
    await page.getByLabel('Resource scope').selectOption('linux');
    await page.getByLabel('Measurement', {exact:true}).selectOption('ramAvailable');
    const linuxTable = page.getByRole('table',{name:'Linux memory available (bytes) by observation window'});
    await page.locator('canvas[aria-label="Linux memory available comparison in bytes"]').waitFor();
    if (!await linuxTable.isVisible()) await page.getByText('View readings as a table',{exact:true}).click();
    await linuxTable.waitFor();
    await page.getByLabel('Resource scope').selectOption('interfaces');
    {
      const options=await page.getByLabel('Interface',{exact:true}).locator('option').allTextContents();
      const label=options.find(text=>text.startsWith('Container interfaces · eth0'));
      assert.ok(label);
      await page.getByLabel('Interface',{exact:true}).selectOption({label});
    }
    await page.locator('canvas[aria-label="Network received comparison in bytes/s"]').waitFor();
    await page.goto(origin + '/#/snapshots');
    await page.getByLabel('Second native snapshot').selectOption(snapshotId);
    const snapshot = page.getByRole('table', { name: 'Container CPU (% of one CPU)' });
    await snapshot.waitFor();
    assert.match(await snapshot.innerText(), new RegExp(containerId.slice(0, 12)));
    assert.equal(sidecarRequests.length,0);
    console.log('Chrome rendered native history at 375px and 1280px and selected the stored native snapshot by ID.');
  } finally {
    await browser.close();
  }
}
verify().catch(error => { console.error(error.message); process.exitCode = 1; });
