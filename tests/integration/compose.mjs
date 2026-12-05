// Rendering is read-only and requires no Engine or installed extension.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const env = { ...process.env, COMPOSE_DISABLE_ENV_FILE: '1', COMPOSE_PROJECT_NAME: 'docketeer-check',
  DESKTOP_PLUGIN_IMAGE: 'docketeer-fixture:local', DOCKETEER_EMAIL_ALERTS: 'false',
  ALERT_EMAIL_RECIPIENTS: 'fixture@example.invalid', MAILTRAP_TOKEN: '', MAILTRAP_SENDER_NAME: '', MAILTRAP_SENDER_EMAIL: '' };
for (const target of ['prod-config', 'extension-dev-config', 'browser-config']) {
  const model = JSON.parse(execFileSync('make', ['-s', target], { env, encoding: 'utf8' }));
  assert.deepEqual(Object.keys(model.services), ['docketeer']);
  assert.deepEqual(Object.keys(model.volumes), ['history']);
  assert.equal(model.volumes.history.name, model.name + '_history');
  assert.ok(!model.volumes.history.external);
  const app = model.services.docketeer;
  assert.equal(app.container_name, undefined);
  assert.deepEqual(app.cap_drop, ['ALL']);
  assert.equal(app.cap_add, undefined);
  assert.deepEqual(app.security_opt, ['no-new-privileges:true']);
  assert.deepEqual(app.volumes.map(v => [v.type, v.source, v.target, Boolean(v.read_only)]), [
    ['bind','/var/run/docker.sock','/var/run/docker.sock',true],
    ['bind','/proc/1/net/dev','/run/docketeer-vm/netdev',true],
    ['volume','history','/var/lib/docketeer',false],
  ]);
  assert.equal(app.environment.DOCKETEER_EMAIL_ALERTS, 'false');
  assert.equal(app.environment.ALERT_EMAIL_RECIPIENTS, env.ALERT_EMAIL_RECIPIENTS);
  for (const port of app.ports ?? []) assert.equal(port.host_ip, '127.0.0.1');
  if (target === 'browser-config') {
    assert.equal(app.build.target, 'development');
    assert.equal(app.environment.MODE, 'browser');
    assert.deepEqual(app.ports.map(p => p.target).sort(), [3000,4000]);
  } else {
    assert.equal(app.image, env.DESKTOP_PLUGIN_IMAGE);
    assert.equal(app.environment.MODE, undefined);
    if (target === 'prod-config') {
      assert.equal(app.read_only, true);
      assert.equal(app.ports, undefined);
    }
  }
}
console.log('Desktop production, Desktop development and browser Compose each render one service and one project-owned history volume.');
