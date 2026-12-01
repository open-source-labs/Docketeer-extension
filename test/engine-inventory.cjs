// Minimal representative Engine summaries. Tests override the field under examination.
exports.container = (prefix = 'a', name = 'api') => ({
  Id: prefix.repeat(64), Names: ['/' + name], Command: 'echo ok', Image: 'fixture:v1',
  ImageID: 'sha256:' + 'f'.repeat(64), Created: 1, State: 'running', Status: 'Up 2 seconds',
  Labels: {}, Ports: [], Mounts: [], NetworkSettings: { Networks: {} },
});
exports.network = (prefix, name) => ({ Id: prefix.repeat(64), Name: name, Driver: 'bridge',
  Scope: 'local', Created: '2026-11-26T00:00:00.012300000Z' });
exports.json = value => Buffer.from(JSON.stringify(value));
