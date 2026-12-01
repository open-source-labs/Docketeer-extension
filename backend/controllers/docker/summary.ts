import { isNetworkId } from '../../contracts/dockerInventory';
import { isRecord } from '../../contracts/record';
import { CommandError } from '../operation';

export function invalid(): never { throw new CommandError(502, 'Invalid inventory result'); }
export function object(value: unknown) { return isRecord(value) ? value : invalid(); }
export function string(value: unknown) { return typeof value === 'string' ? value : invalid(); }
export function integer(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : invalid();
}
export function objects(value: unknown) { return Array.isArray(value) ? value.map(object) : invalid(); }
export function strings(value: unknown): string[] { return Array.isArray(value) ? value.map(string) : invalid(); }
function flag(value: unknown, fallback: boolean) {
  if (value === undefined) return String(fallback);
  return typeof value === 'boolean' ? String(value) : invalid();
}
export function labelEntries(value: unknown) {
  return Object.entries(object(value ?? {})).map(([key, val]) => key + '=' + string(val)).sort();
}
export function shortId(value: unknown) {
  const id = string(value);
  return /^[a-f0-9]{64}$/.test(id) ? id.slice(0, 12) : invalid();
}

export function size(value: number, precision = 4) {
  const units = ['B', 'kB', 'MB', 'GB', 'TB', 'PB'];
  let index = 0;
  while (Math.abs(value) >= 1000 && index < units.length - 1) { value /= 1000; index++; }
  return String(Number(value.toPrecision(precision))) + units[index];
}

export function createdAt(seconds: number) {
  const date = new Date(seconds * 1000);
  if (!Number.isFinite(date.valueOf())) return invalid();
  return date.toISOString().slice(0, 19).replace('T', ' ') + ' +0000 UTC';
}

export function age(created: number) {
  const seconds = Math.floor(Date.now() / 1000) - created;
  const minutes = Math.floor(seconds / 60), hours = Math.round(seconds / 3600);
  if (seconds < 1) return 'Less than a second ago';
  if (seconds === 1) return '1 second ago';
  if (seconds < 60) return seconds + ' seconds ago';
  if (minutes === 1) return 'About a minute ago';
  if (minutes < 60) return minutes + ' minutes ago';
  if (hours === 1) return 'About an hour ago';
  if (hours < 48) return hours + ' hours ago';
  if (hours < 336) return Math.floor(hours / 24) + ' days ago';
  if (hours < 1440) return Math.floor(hours / 168) + ' weeks ago';
  if (hours < 17520) return Math.floor(hours / 720) + ' months ago';
  return Math.floor(seconds / 31536000) + ' years ago';
}

export function networkSummary(row: Record<string, unknown>) {
  const created = string(row.Created);
  const time = Date.parse(created);
  if (!Number.isFinite(time)) return invalid();
  const fraction = /\.(\d+)/.exec(created)?.[1]?.replace(/0+$/, '');
  return {
    ID: isNetworkId(row.Id) ? row.Id : invalid(), Name: string(row.Name), Driver: string(row.Driver), Scope: string(row.Scope),
    CreatedAt: createdAt(Math.floor(time / 1000)).replace(' +', (fraction ? '.' + fraction : '') + ' +'),
    IPv4: flag(row.EnableIPv4, true), IPv6: flag(row.EnableIPv6, false),
    Internal: flag(row.Internal, false), Labels: labelEntries(row.Labels).join(','),
  };
}

export function volumeSummary(row: Record<string, unknown>) {
  const usage = row.UsageData ? object(row.UsageData) : undefined;
  const cluster = row.ClusterVolume ? object(row.ClusterVolume) : undefined;
  const spec = cluster ? object(cluster.Spec) : undefined;
  const nodes = cluster ? objects(cluster.PublishStatus ?? []).length : 0;
  let status = 'N/A';
  if (cluster) {
    const ready = cluster.Info && object(cluster.Info).VolumeID;
    status = !ready ? 'pending creation' : nodes ? 'in use (' + nodes + (nodes === 1 ? ' node)' : ' nodes)') : 'created';
  }
  return {
    Name: string(row.Name), Driver: string(row.Driver), Scope: string(row.Scope),
    Mountpoint: string(row.Mountpoint), Labels: labelEntries(row.Labels).join(','), Links: usage ? String(integer(usage.RefCount)) : 'N/A',
    Size: usage ? size(integer(usage.Size)) : 'N/A', Status: status,
    Availability: spec ? string(spec.Availability) : 'N/A', Group: spec ? string(spec.Group ?? '') : 'N/A',
  };
}

const familiar = (reference: string) => reference.replace(/^docker\.io\/(?:library\/)?/, '');
export function* imageSummaries(row: Record<string, unknown>) {
  const tags = strings(row.RepoTags ?? []), digests = strings(row.RepoDigests ?? []);
  // docker images (without -a) hides dangling images, including digest-only images without tags.
  if (!tags.length || (tags.length === 1 && tags[0] === '<none>:<none>' && digests[0] === '<none>@<none>')) return;
  const ID = string(row.Id);
  if (!/^sha256:[0-9a-f]{64}$/.test(ID)) return invalid();
  const bytes = integer(row.Size), shared = integer(row.SharedSize ?? -1), created = integer(row.Created);
  const containers = integer(row.Containers ?? -1);
  const base = { ID, CreatedAt: createdAt(created), CreatedSince: age(created), Size: size(bytes, 3),
    SharedSize: shared === -1 ? 'N/A' : size(shared), UniqueSize: shared === -1 || bytes === -1 ? 'N/A' : size(bytes - shared),
    Containers: containers === -1 ? 'N/A' : String(containers) };
  const seen = new Set<string>();
  for (const tag of tags) {
    const split = tag.lastIndexOf(':');
    if (split <= tag.lastIndexOf('/') || split === tag.length - 1) return invalid();
    const Repository = familiar(tag.slice(0, split));
    seen.add(Repository);
    yield { ...base, Repository, Tag: tag.slice(split + 1), Digest: '<none>' };
  }
  for (const digest of digests) {
    const at = digest.indexOf('@');
    if (at <= 0) return invalid();
    const Repository = familiar(digest.slice(0, at));
    if (!seen.has(Repository)) yield { ...base, Repository, Tag: '<none>', Digest: '' };
    seen.add(Repository);
  }
}
