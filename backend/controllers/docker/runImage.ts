import { isRecord } from '../../contracts/record';
import { CommandError, type CommandLifetime } from '../operation';
import { engineJson, engineSession, EngineStatusError } from './engine';
import { containerProxyEnv, dockerConfig, pullAuth } from './clientConfig';
import { decodeLogs } from './logStream';

function pullQuery(reference: string) {
  const at = reference.indexOf('@');
  const name = at < 0 ? reference : reference.slice(0, at);
  const colon = name.lastIndexOf(':');
  const tagged = colon > name.lastIndexOf('/');
  return new URLSearchParams({ fromImage: tagged ? name.slice(0, colon) : name,
    tag: at >= 0 ? reference.slice(at + 1) : tagged ? name.slice(colon + 1) : 'latest' });
}

export async function runImage(owner: CommandLifetime, name: string, reference: string, detached = false, ports?: { host: number; container: number }) {
  await engineSession(owner, 15 * 60_000, 51, async session => {
    const query = new URLSearchParams({ name: name.replace(/^\//, '') });
    const platform = process.env.DOCKER_DEFAULT_PLATFORM;
    if (platform) query.set('platform', platform);
    const config = await dockerConfig(session.signal);
    const env = containerProxyEnv(config, process.env.DOCKER_HOST || 'unix:///var/run/docker.sock');
    const port = ports && `${ports.container}/tcp`;
    const create = async () => engineJson(await session.request('POST', '/containers/create?' + query.toString(), [201],
      { Image: reference, AttachStdout: true, AttachStderr: true, Env: env, ...(port && { ExposedPorts: { [port]: {} } }),
        HostConfig: port && ports ? { PortBindings: { [port]: [{ HostIp: '127.0.0.1', HostPort: String(ports.host) }] } } : {} }));
    let created: unknown;
    try { created = await create(); }
    catch (error) {
      if (!(error instanceof EngineStatusError) || error.engineStatus !== 404) throw error;
      if (/^(?:[a-f0-9]{64}|sha256:[a-f0-9]{64}|sha384:[a-f0-9]{96}|sha512:[a-f0-9]{128})$/.test(reference)) throw error;
      // Resolve a definite missing image before any registry action. A name
      // collision, lost create acknowledgement or missing network must not replay.
      try { await session.request('GET', '/images/' + encodeURIComponent(reference) + '/json', [200]); }
      catch (inspection) {
        if (!(inspection instanceof EngineStatusError) || inspection.engineStatus !== 404) throw inspection;
        const auth = await pullAuth(config, reference, session.signal);
        const pull = pullQuery(reference);
        if (platform) pull.set('platform', platform);
        const progress = await session.request('POST', '/images/create?' + pull.toString(), [200], undefined, auth);
        for (const line of progress.toString().trim().split('\n')) {
          let row: unknown;
          try { row = JSON.parse(line); } catch { throw new CommandError(502, 'Invalid Docker pull response'); }
          if (!isRecord(row) || row.error || row.errorDetail) throw new CommandError(500, 'Docker image pull failed');
        }
        created = await create();
      }
      if (!created) throw error;
    }
    if (!isRecord(created) || typeof created.Id !== 'string' || !/^[a-f0-9]{64}$/.test(created.Id)) {
      throw new CommandError(502, 'Invalid container creation acknowledgement. Check resource state before retrying.');
    }
    const path = '/containers/' + created.Id;
    if (detached) {
      await session.request('POST', path + '/start', [204]);
      return;
    }
    const attach = await session.stream('POST', path + '/attach?stream=1&stdout=1&stderr=1', [200]);
    const output = session.read(attach, 'POST');
    // Observe early I/O failures while subsequent headers are pending.
    void output.catch(() => {});
    const waiting = await session.stream('POST', path + '/wait?condition=next-exit', [200]);
    const exit = session.read(waiting, 'POST');
    void exit.catch(() => {});
    await session.request('POST', path + '/start', [204]);
    const [raw, status] = await Promise.all([output, exit]);
    decodeLogs(raw, false);
    const result = engineJson(status);
    if (!isRecord(result) || !Number.isInteger(result.StatusCode) || result.Error) throw new CommandError(502, 'Invalid container exit acknowledgement');
    if (result.StatusCode !== 0) throw new CommandError(500, 'internal server error');
  });
}
