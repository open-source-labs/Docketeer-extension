import type { CommandLifetime } from '../operation';
import { engineSession } from './engine';
import { isRecord } from '../../contracts/record';

const actions = ['start','die','restart','pause','unpause','destroy'];
export function changedExecutions(bytes:Buffer) {
  if (bytes.length>2*1024*1024) return null;
  const lines = bytes.toString().split('\n').filter(Boolean);
  // The daemon retains at most 256 past events. Saturation cannot prove completeness.
  if (lines.length>=256) return null;
  const ids=new Set<string>();
  for (const line of lines) {
    let event:unknown;
    try {event=JSON.parse(line);} catch {return null;}
    if (!isRecord(event) || event.Type!=='container' || typeof event.Action!=='string' || !actions.includes(event.Action) ||
        !isRecord(event.Actor) || typeof event.Actor.ID!=='string' || !/^[a-f0-9]{64}$/.test(event.Actor.ID)) return null;
    ids.add(event.Actor.ID);
  }
  return ids;
}
export function lifecycleWindow(owner:CommandLifetime,since:number,until:number) {
  // The Engine HTTP API expects Unix seconds, with an optional fractional part.
  const query=new URLSearchParams({since:(since/1000).toFixed(3),until:(until/1000).toFixed(3),
    filters:JSON.stringify({type:['container'],event:actions})});
  return engineSession(owner,4000,51,async session=>changedExecutions(await session.request('GET','/events?'+query,[200])));
}
