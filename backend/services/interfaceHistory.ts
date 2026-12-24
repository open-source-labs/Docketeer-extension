import { randomUUID } from 'node:crypto';
import type { InterfaceSample } from '../contracts/interfaceHistory';
import type { CounterFrame } from '../controllers/docker/containerSample';

type Rates = {rx:number|null;tx:number|null};
type Seen = {frame:CounterFrame;segment:string};
type Group = {name:string;contributors:string[];values:Rates};
type Prior = {signature:string;segment:string;time:number};
function perSecond(value:bigint|undefined,before:bigint|undefined,ms:number) {
  return value!==undefined && before!==undefined && value>=before && ms>0 && ms<=90000
    ? Number(value-before)*1000/ms : null;
}
export function networkGroups(current:Map<string,Seen>, prior:Map<string,Seen>, complete:boolean) {
  const groups = new Map<string,Group>();
  const allKnown = complete && [...current.values()].every(({frame}) => Boolean(frame.io.rx?.size && frame.io.tx?.size));
  for (const [id,{frame,segment}] of current) {
    const previous=prior.get(id), same=previous?.segment===segment;
    const ms=previous && same ? frame.time-previous.frame.time : 0;
    for (const [name,rx] of frame.io.rx ?? []) {
      if (Buffer.byteLength(name)>15 || !name) continue;
      const group=groups.get(name) ?? {name,contributors:[],values:{rx:0,tx:0}};
      group.contributors.push(id+'/'+segment);
      const read=perSecond(rx,previous?.frame.io.rx?.get(name),ms);
      const write=perSecond(frame.io.tx?.get(name),previous?.frame.io.tx?.get(name),ms);
      group.values.rx=allKnown && group.values.rx!==null && read!==null ? group.values.rx+read : null;
      group.values.tx=allKnown && group.values.tx!==null && write!==null ? group.values.tx+write : null;
      groups.set(name,group);
    }
  }
  return groups;
}

// Each resource is an interface name in one explicit accounting scope. A changed
// workload set, interrupted sweep or rotated-out name starts a new stored segment.
export class InterfaceHistory {
  private previous=new Map<string,Prior>();
  private cursor=0;
  private firstOfPair=true;
  sample(containers:Map<string,Group>, vm:Map<string,Rates>, vmSegment:string, time:number) {
    const pending = [
      ...Array.from(containers.values(),g=>({prefix:'d',name:g.name,rates:g.values,signature:g.contributors.sort().join(',')})),
      ...Array.from(vm,([name,rates])=>({prefix:'v',name,rates,signature:vmSegment})),
    ].filter(item=>item.name && Buffer.byteLength(item.name)<=15).sort((a,b)=>a.prefix.localeCompare(b.prefix)||a.name.localeCompare(b.name));
    const count=Math.min(pending.length,64), next=new Map<string,Prior>(), rows:InterfaceSample[]=[];
    if (pending.length<=64) this.cursor=0;
    for (let index=0;index<count;index++) {
      const item=pending[(this.cursor+index)%pending.length];
      if (!item) continue;
      const id='if-'+item.prefix+'-'+Buffer.from(item.name).toString('hex');
      const prior=this.previous.get(id);
      const elapsed=prior && prior.signature===item.signature && time>prior.time && time-prior.time<=90000 ? time-prior.time : 0;
      const segment=elapsed && prior ? prior.segment : randomUUID();
      next.set(id,{signature:item.signature,segment,time});
      rows.push({id,name:(item.prefix==='d'?'Container interfaces · ':'Linux interface · ')+item.name,time,elapsed,segment,
        rx:elapsed?item.rates.rx:null,tx:elapsed?item.rates.tx:null});
    }
    if (pending.length>64) {
      if (!this.firstOfPair) this.cursor=(this.cursor+count)%pending.length;
      this.firstOfPair=!this.firstOfPair;
    } else {this.cursor=0;this.firstOfPair=true;}
    this.previous=next;
    return {rows,eligible:pending.length};
  }
}
