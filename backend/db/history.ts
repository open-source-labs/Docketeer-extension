import type { InterfaceSample } from '../contracts/interfaceHistory';
import type { LinuxMetric, LinuxObservation } from '../contracts/linuxHistory';
import type { HistoryMetric, HistoryPoint, Observation } from '../contracts/monitoring';
import { join } from 'node:path';
import { dataDirectory } from './dataDirectory';
import { HistoryClient } from './historyClient';

const sqlite = new HistoryClient(join(dataDirectory, 'history.sqlite'));
export const openHistory = () => sqlite.call<void>('ready');
export const closeHistory = () => sqlite.call<void>('close');
const pageSize = 32;
function pageStart(before: string | undefined) {
  return before?.split('/') ?? [String(Number.MAX_SAFE_INTEGER), '~'];
}

export async function saveObservations(rows: Observation[], now: number, environment:LinuxObservation|null,interfaces:InterfaceSample[]) {
  await sqlite.call('metricBatch',[JSON.stringify(rows),String(now),JSON.stringify(environment),JSON.stringify(interfaces)]);
}
export async function observedContainers() {
  return sqlite.call<{id:string;name:string;seen:number}[]>('metricSources');
}
export async function measurementRange(id: string, key: HistoryMetric, hours: number) {
  return sqlite.call<{step:number;partial:boolean;points:HistoryPoint[]}>('metricRange',[id,key,String(hours)]);
}

type NativeKind = 'monitoring.snapshot.v1' | 'vulnerability.osv.v1';
export async function saveNative(kind:NativeKind, id:string, time:number, payload:unknown) {
  await sqlite.call('saveNative',[kind,id,String(time),JSON.stringify(payload)]);
}
export async function nativeIndex(kind:NativeKind, before:string|undefined) {
  const all = await sqlite.call<{id:string;captured_ms:number}[]>('nativeIndex',[kind,...pageStart(before)]);
  const rows=all.slice(0,64), last=rows[rows.length-1];
  return {rows,more:all.length>64 && last ? String(last.captured_ms)+'/'+last.id : null};
}
export async function nativeRecord(kind:NativeKind,id:string) {
  return sqlite.call<string|undefined>('nativeRecord',[kind,id]);
}

export async function linuxRange(metric:LinuxMetric,hours:number) {
  return sqlite.call('linuxRange',[metric,String(hours)]);
}

export async function observedInterfaces() {
  return sqlite.call<{id:string;name:string;seen:number}[]>('interfaceSources');
}

export async function onlineScanSummary(before:string|undefined) {
  const rows=await sqlite.call<{_id:string;captured_ms:number;summary:string}[]>('osvSummary',pageStart(before));
  const page=rows.slice(0,pageSize),last=page[page.length-1];
  return {next:rows.length>pageSize && last?last.captured_ms+'/'+last._id:null,
    records:page.reverse().map(({_id,summary})=>{
      const {timeStamp,comparable,failedImages,imagesList}=JSON.parse(summary) as {
        timeStamp:string;comparable:number|null;failedImages:unknown[];imagesList:unknown[];
      };
      return {_id,timeStamp,comparable:Boolean(comparable),failedImages,imagesList};
    })};
}
