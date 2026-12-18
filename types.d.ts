import type { ScanFinding, ScanObject, severityGroups } from './backend/contracts/scan';
export type { ScanFinding, ScanObject } from './backend/contracts/scan';

type SeverityKey = typeof severityGroups[number][1];
type Top3Obj = Partial<Record<SeverityKey, [string, number][]>>;
export type EverythingObj = Record<SeverityKey, ScanFinding[]>;

export interface ContainerPS {
  statsId?: string;
  ID: string;
  Command?: string;
  CreatedAt?: string;
  Image?: string;
  ImageID?: string;
  Labels?: string | string[];
  LocalVolumes?: string;
  Mounts?: string;
  Names: string;
  Networks?: string | string[];
  Ports?: string | string[];
  RunningFor?: string;
  Size?: string;
  State?: string;
  Status?: string;
}

export interface LogObject {
  timeStamp: string;
  logMsg: string;
  containerName: string;
}

export interface VolumeType {
  Availability?: string;
  Driver?: string;
  Group?: string;
  Labels?: string;
  Links?: string;
  Mountpoint?: string;
  Name: string;
  Scope?: string;
  Size?: string;
  Status?: string;
}

export type VolumeContainer = Required<Pick<ContainerPS, 'ID' | 'Names' | 'State' | 'Status'>>;

export interface VolumeWithContainers extends VolumeType {
  containers: VolumeContainer[];
}

export interface NetworkType {
  CreatedAt?: string;
  Driver?: string;
  ID: string;
  IPv6?: string;
  Internal?: string;
  Labels?: string;
  Name: string;
  Scope?: string;
}

export interface NetworkContainerType {
  ID: string;
  Name: string;
  EndpointID?: string;
  MacAddress?: string;
  IPv4Address?: string;
  IPv6Address?: string;
}

export interface DockerImage {
  Containers?: string;
  CreatedAt?: string;
  CreatedSince?: string;
  Digest?: string;
  ID: string;
  Repository: string;
  SharedSize?: string;
  ScanName?: string;
  Size?: string;
  Tag: string;
  UniqueSize?: string;
}

export interface ImageType extends DockerImage {
  scanId?: string;
  provenance?: import('./backend/contracts/osv').OsvProvenance;
  Vulnerabilities?: ScanObject;
  Top3Obj?: Top3Obj;
  Everything?: EverythingObj;
}

export interface NetworkAndContainer {
  networkId: string;
  networkName: string;
  containers: NetworkContainerType[];
}
