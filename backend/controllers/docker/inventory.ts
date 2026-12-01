import type { ContainerIdentity } from '../../contracts/writableLayer';
import type { CommandLifetime } from '../operation';
import type { RequestHandler, Response } from 'express';
import { isNetworkMember } from '../../contracts/dockerInventory';
import { isRecord } from '../../contracts/record';
import { engineJson, engineSession, engineRequest, inspect } from './engine';
import { containerSummary } from './containerSummary';
import { imageSummaries, invalid, networkSummary, object, objects, volumeSummary } from './summary';
import { CommandError, maxOutputBytes } from '../operation';
import type { DockerImage, NetworkContainerType, NetworkType, NetworkAndContainer } from '../../../types';

function bounded<T>(rows: Iterable<T>) {
  const result: T[] = [];
  let bytes = 2;
  for (const row of rows) {
    bytes += Buffer.byteLength(JSON.stringify(row)) + 1;
    if (bytes > maxOutputBytes) throw new CommandError(502, 'Inventory response limit exceeded');
    result.push(row);
  }
  return result;
}

export async function listContainers(res: Response, scope: 'running' | 'stopped' | 'volume', volume?: string) {
  const filter = scope === 'stopped' ? { status: ['exited'] } : scope === 'volume' ? { volume: [volume] } : undefined;
  const query = new URLSearchParams({ size: '1' });
  if (scope === 'volume') query.set('all', '1');
  if (filter) query.set('filters', JSON.stringify(filter));
  const data = engineJson(await engineRequest(res, 'GET', '/containers/json?' + query.toString(), [200], undefined, 56));
  return bounded(objects(data).map(row => containerSummary(row, scope === 'running')));
}

export async function listImages(res: Response): Promise<DockerImage[]> {
  const data = engineJson(await engineRequest(res, 'GET', '/images/json', [200]));
  function* rows() { for (const item of objects(data)) yield* imageSummaries(item); }
  return bounded(rows());
}

export async function listVolumes(res: Response) {
  const data = object(engineJson(await engineRequest(res, 'GET', '/volumes', [200])));
  if (!('Volumes' in data)) return invalid();
  return bounded(objects(data.Volumes ?? []).map(volumeSummary));
}

export async function listNetworks(res: Response) {
  const omitted = (row: unknown) => isRecord(row) && (row.Name === 'host' || row.Name === 'none');
  const data = engineJson(await engineRequest(res, 'GET', '/networks', [200]));
  return bounded(objects(data).filter(row => !omitted(row)).map(networkSummary));
}

export function inspectResource(kind: 'container' | 'image'): RequestHandler<{ id: string }> {
  return async (req, res) => { res.json(await inspect(res, kind, req.params.id)); };
}

function parseMembers(members: unknown): NetworkContainerType[] {
  const invalid = () => new CommandError(502, 'Invalid network inspection result');
  if (members === null) return [];
  if (!isRecord(members)) throw invalid();
  return Object.entries(members).map(([ID, value]) => {
    if (!isRecord(value)) throw invalid();
    const { Name, EndpointID, IPv4Address, IPv6Address, MacAddress } = value;
    const member = { ID, Name, EndpointID, IPv4Address, IPv6Address, MacAddress };
    if (!isNetworkMember(member)) throw invalid();
    return member;
  });
}

export async function networkMemberships(networks: NetworkType[], res: Response) {
  const memberships: NetworkAndContainer[] = [];
  // Lists can omit members. Verify each selected identity and reject the whole
  // result on a missing/replaced network. Limit each batch to four sockets.
  for (let i = 0; i < networks.length; i += 4) {
    const batch = await Promise.all(networks.slice(i, i + 4).map(async ({ ID, Name }) => {
      const row = object(engineJson(await engineRequest(res, 'GET', '/networks/' + ID, [200])));
      if (row.Id !== ID || row.Name !== Name) {
        throw new CommandError(502, 'Unexpected network identity');
      }
      return { networkId: ID, networkName: Name, containers: parseMembers(row.Containers) };
    }));
    memberships.push(...batch);
  }
  return bounded(memberships);
}

export function containerIdentities(owner: CommandLifetime, all = true) {
  return engineSession(owner, 8000, 51, async session => {
    const rows = engineJson(await session.request('GET', all ? '/containers/json?all=1' : '/containers/json', [200]));
    if (!Array.isArray(rows)) throw new CommandError(502, 'Invalid container list');
    return rows.map((row: unknown): ContainerIdentity => {
      if (!isRecord(row) || typeof row.Id !== 'string' || !/^[a-f0-9]{64}$/.test(row.Id)) throw new CommandError(502, 'Invalid container identity');
      const name: unknown = Array.isArray(row.Names) ? row.Names[0] : undefined;
      return {id: row.Id, name: typeof name === 'string' ? name.replace(/^\//, '') : row.Id.slice(0, 12)};
    });
  });
}
