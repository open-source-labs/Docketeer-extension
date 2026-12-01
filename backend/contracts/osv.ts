import { isRecord } from './record';

export const osvVersion='2.7.1';
export const osvSource='Google OSV API';
export const osvConfig='osv-2.7.1-artifact-js-ruby-dotnet-online-v1';
export interface OsvProvenance {
  timings?: {exportMs:number;discoveryMs:number;osvMs:number;cached:boolean};
  engine:'osv'; version:string; source:typeof osvSource; configuration:string;
  image:string;archiveIdentity:string;platform:string;discoveredAt:number;completedAt:number;coverage:'discovered-package-versions';
  completeness:'queried'|'partial'|'unsupported';freshness:'unknown';
  discovered:number;queried:number;skipped:number;extractionWarnings:boolean;
}
export function isOsvProvenance(v:unknown):v is OsvProvenance {
  return isRecord(v) && (v.timings === undefined || (isRecord(v.timings) && typeof v.timings.cached === 'boolean' &&
    [v.timings.exportMs, v.timings.discoveryMs, v.timings.osvMs].every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0))) &&
    v.engine==='osv' && v.source===osvSource &&
    typeof v.version==='string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v.version) &&
    typeof v.configuration==='string' && v.configuration.startsWith('osv-'+v.version+'-') && /^[a-z0-9.-]{1,128}$/.test(v.configuration) &&
    typeof v.image==='string' && /^sha256:[a-f0-9]{64}$/.test(v.image) && typeof v.platform==='string' && /^linux\/[a-z0-9_]{2,15}(?:\/[a-zA-Z0-9_.-]{1,20})?$/.test(v.platform) &&
    typeof v.archiveIdentity==='string' && /^sha256:[a-f0-9]{64}$/.test(v.archiveIdentity) &&
    typeof v.completedAt==='number' && Number.isSafeInteger(v.completedAt) && v.completedAt>0 &&
    typeof v.discoveredAt==='number' && Number.isSafeInteger(v.discoveredAt) && v.discoveredAt>0 &&
    v.coverage==='discovered-package-versions' &&
    ['queried','partial','unsupported'].includes(String(v.completeness)) && v.freshness==='unknown' &&
    typeof v.discovered==='number' && typeof v.skipped==='number' && typeof v.queried==='number' &&
    [v.discovered,v.skipped,v.queried].every(n=>Number.isSafeInteger(n) && n>=0) && v.discovered>=v.skipped+v.queried &&
    typeof v.extractionWarnings==='boolean' && v.completeness===(!v.queried?'unsupported':v.skipped||v.extractionWarnings?'partial':'queried');
}
