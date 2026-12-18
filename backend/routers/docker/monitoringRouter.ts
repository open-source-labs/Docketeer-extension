import { isInterfaceId } from '../../contracts/interfaceHistory';
import { linuxRange, observedInterfaces } from '../../db/history';
import { isLinuxMetric } from '../../contracts/linuxHistory';
import { alertReport } from '../../services/nativeAlerts';
import nativeSnapshots from './nativeSnapshots';
import { group, type Route } from '../../http';
import { commandInput } from '../../commandInput';
import { isHistoryMetric } from '../../contracts/monitoring';
import { CommandError } from '../../controllers/operation';
import { measurementRange, observedContainers } from '../../db/history';
import { collectionStatus } from '../../services/containerHistory';

export default [
  ...group('/snapshots', nativeSnapshots),
  { method: 'GET', path: '/', guard: commandInput(), handler: async (_req,res)=>{
    try {
      const [containers,interfaces]=await Promise.all([observedContainers(),observedInterfaces()]);
      res.json({...collectionStatus(),alerts:alertReport(),containers,interfaces});
    }
    catch { throw new CommandError(503,'Historical measurements unavailable'); }
  } },
  { method: 'GET', path: '/interfaces/:id', guard: commandInput({params:{id:isInterfaceId},query:{metric:v=>v==='rx'||v==='tx',hours:v=>['1','24','168','720'].includes(String(v))}}), handler: async (req,res)=>{
    const {metric,hours}=req.query;
    if ((metric!=='rx' && metric!=='tx')) throw new CommandError(503,'Interface history unavailable');
    try {res.json(await measurementRange(String(req.params.id),metric,Number(hours)));}
    catch {throw new CommandError(503,'Interface history unavailable');}
  } },
  { method: 'GET', path: '/linux', guard: commandInput({query:{metric:isLinuxMetric,hours:v=>['1','24','168','720'].includes(String(v))}}), handler: async (req,res)=>{
    const {metric,hours}=req.query;
    if (!isLinuxMetric(metric)) throw new CommandError(503,'Linux history unavailable');
    try {res.json(await linuxRange(metric,Number(hours)));}
    catch {throw new CommandError(503,'Linux history unavailable');}
  } },
  { method: 'GET', path: '/:id', guard: commandInput({params:{id:v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v)},
    query:{metric:isHistoryMetric,hours:v=>['1','24','168','720'].includes(String(v))}}), handler: async (req,res)=>{
    const {metric,hours}=req.query;
    if (!isHistoryMetric(metric)) throw new CommandError(503,'Historical measurements unavailable');
    try { res.json(await measurementRange(String(req.params.id),metric,Number(hours))); }
    catch { throw new CommandError(503,'Historical measurements unavailable'); }
  } }
] satisfies Route[];
