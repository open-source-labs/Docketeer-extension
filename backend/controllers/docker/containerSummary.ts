import { age, createdAt, integer, invalid, labelEntries, object, objects, shortId, size, string, strings } from './summary';

const shorten = (value: string, length: number) => {
  const chars = Array.from(value);
  return chars.length <= length ? value : chars.slice(0, length - 1).join('') + '…';
};

function publishedPorts(raw: unknown) {
  const ports = objects(raw ?? []).map(p => ({ port: integer(p.PrivatePort), host: integer(p.PublicPort ?? 0),
    ip: string(p.IP ?? ''), type: string(p.Type) }));
  ports.sort((a, b) => a.port - b.port || a.ip.localeCompare(b.ip) || a.host - b.host || a.type.localeCompare(b.type));
  const groups = new Map<string, { first: number; last: number; ip: string; type: string }>();
  const ranges: string[] = [], mappings: string[] = [];
  function range({ first, last, ip, type }: { first: number; last: number; ip: string; type: string }) {
    const span = first === last ? String(first) : first + '-' + last;
    return (ip ? ip + ':' + span + '->' : '') + span + '/' + type;
  }
  for (const { port, host, ip, type } of ports) {
    const address = ip.includes(':') ? '[' + ip + ']' : ip;
    if (ip && host !== port) {
      mappings.push(address + ':' + host + '->' + port + '/' + type);
      continue;
    }
    const key = ip + '/' + type, group = groups.get(key);
    if (group && port === group.last + 1) group.last = port;
    else {
      if (group) ranges.push(range(group));
      groups.set(key, { first: port, last: port, ip: address, type });
    }
  }
  return [...ranges, ...Array.from(groups.values(), range), ...mappings];
}

export function containerName(value: unknown) {
  const names = strings(value).map(name => name.replace(/^\//, ''));
  return names.find(name => !name.includes('/')) ?? names.join(',');
}

function containerSize(row: Record<string, unknown>) {
  const root = integer(row.SizeRootFs ?? 0);
  // Moby can omit a zero in list responses, including when a driver supplies no measurement.
  const writable = row.SizeRw == null ? -1 : integer(row.SizeRw);
  return (writable < 0 ? 'N/A' : size(writable, 3)) + (root > 0 ? ' (virtual ' + size(root, 3) + ')' : '');
}

export function containerSummary(row: Record<string, unknown>, running: boolean, includeSize: boolean) {
  const name = containerName(row.Names);
  if (!name) return invalid();
  const mounts = objects(row.Mounts ?? []);
  const image = string(row.Image);
  const imageId = string(row.ImageID);
  const created = integer(row.Created);
  const status = string(row.Status);
  const descriptor = row.ImageManifestDescriptor ? object(row.ImageManifestDescriptor) : undefined;
  const health = row.Health ? object(row.Health).Status : undefined;
  const labels = labelEntries(row.Labels);
  const networks = Object.keys(object(object(row.NetworkSettings ?? {}).Networks ?? {}));
  const ports = publishedPorts(row.Ports);
  return {
    ...(running && { statsId: string(row.Id) }),
    ID: shortId(row.Id), Names: name, Status: status, State: string(row.State),
    Command: JSON.stringify(shorten(string(row.Command), 20)),
    ImageID: imageId,
    Image: image === imageId ? imageId.replace(/^sha256:/, '').slice(0, 12) :
      image.replace(/@.*$/, '').replace(/^docker\.io\/(?:library\/)?/, '') || '<no image>',
    CreatedAt: createdAt(created), RunningFor: age(created), Labels: running ? labels : labels.join(','),
    LocalVolumes: String(mounts.filter(m => m.Driver === 'local').length),
    Mounts: mounts.map(m => shorten(string(m.Name || m.Source || ''), 15)).join(','),
    Networks: running ? networks : networks.join(','), Ports: running ? ports : ports.join(', '),
    ...(includeSize && { Size: containerSize(row) }),
    Platform: descriptor?.platform ?? null, HealthStatus: typeof health === 'string' && health ? health : /\((?:health: )?(healthy|unhealthy|starting)\)$/.exec(status)?.[1] ?? '',
  };
}
