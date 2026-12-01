export interface InterfaceSample {
  id:string;
  name:string;
  time:number;
  elapsed:number;
  segment:string;
  rx:number|null;
  tx:number|null;
}
export function isInterfaceId(value:unknown): value is string {
  return typeof value==='string' && /^if-[dv]-(?:[a-f0-9]{2}){1,15}$/.test(value);
}
