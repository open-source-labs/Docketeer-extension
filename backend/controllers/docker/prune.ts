import { dockerConfig } from './clientConfig';
import { isRecord } from '../../contracts/record';
import { CommandError, runOperation, type CommandLifetime } from '../operation';
import { engineRequest, engineJson, EngineStatusError } from './engine';

type Filters = Record<string, string[]>;

// CLI defaults may protect operator-labelled objects. Reading a damaged or
// oversized configuration must never turn a filtered prune into an unfiltered one.
async function filters(signal: AbortSignal): Promise<Filters> {
  const config = await dockerConfig(signal);
  const configError = () => new CommandError(503, 'Docker prune configuration could not be verified. Restore a valid guest Docker configuration before retrying.');
  const result: Filters = Object.create(null);
  const keys = Object.keys(config).filter(key => key.toLowerCase() === 'prunefilters');
  if (keys.length > 1) throw configError();
  if (keys[0] === undefined) return result;
  const rules = config[keys[0]];
  if (!Array.isArray(rules)) throw configError();
  for (const rule of rules) {
    if (typeof rule !== 'string') throw configError();
    const i = rule.indexOf('='), key = rule.slice(0, i), value = rule.slice(i + 1);
    if (i < 1 || !key.trim() || !value.trim()) throw configError();
    const values = result[key] ??= [];
    if (!values.includes(value)) values.push(value);
  }
  return result;
}

const stages = [
  ['containers', 'ContainersDeleted'], ['networks', 'NetworksDeleted'],
  ['images', 'ImagesDeleted'], ['build', 'CachesDeleted'],
] as const;

export async function prune(owner: CommandLifetime, scope: 'network' | 'system') {
  const defaults = await runOperation<Filters>(owner, 120_000, false, ({ signal }, finish) => {
    void filters(signal).then(result => finish(null, result), () => finish(new CommandError(503, 'Docker prune configuration could not be verified. Restore a valid guest Docker configuration before retrying.'), {}));
  });
  for (const [stage, key] of stages) {
    if (scope === 'network' && stage !== 'networks') continue;
    const applied = stage === 'images' ? { ...defaults, dangling: [...new Set([...(defaults.dangling ?? []), 'true'])] } : defaults;
    const query = Object.keys(applied).length ? '?' + new URLSearchParams({ filters: JSON.stringify(applied) }).toString() : '';
    try {
      const report = engineJson(await engineRequest(owner, 'POST', '/' + stage + '/prune' + query, [200]));
      if (!isRecord(report) || !(key in report) || (report[key] !== null && !Array.isArray(report[key]))) {
        throw new CommandError(502, 'Invalid Docker prune acknowledgement');
      }
    } catch (error) {
      if (scope === 'system' && error instanceof EngineStatusError && error.engineStatus === 501) continue;
      if (error instanceof CommandError && !(error instanceof EngineStatusError) && [409, 499, 503, 504].includes(error.status)) throw error;
      throw new CommandError(error instanceof CommandError ? error.status : 500,
        'Docker ' + stage + ' prune could not be confirmed. Check resource state before retrying.');
    }
  }
}
