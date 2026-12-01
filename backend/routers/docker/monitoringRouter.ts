import { isInterfaceId } from '../../contracts/interfaceHistory';
import { linuxRange, observedInterfaces } from '../../db/history';
import { isLinuxMetric } from '../../contracts/linuxHistory';
import { alertReport } from '../../services/nativeAlerts';
import nativeSnapshots from './nativeSnapshots';
import { Router } from 'express';
import { commandInput } from '../../commandInput';
import { isHistoryMetric } from '../../contracts/monitoring';
import { packagedTarget } from '../../controllers/docker/packagedTarget';
import { CommandError } from '../../controllers/operation';
import { measurementRange, observedContainers } from '../../db/history';
import { collectionStatus } from '../../services/containerHistory';

const router = Router();
router.use(async (_req,_res,next)=>{
  await packagedTarget(AbortSignal.timeout(2000));
  next();
});
router.use('/snapshots',nativeSnapshots);
router.get('/',commandInput(),async (_req,res)=>{
  try {
    const [containers,interfaces]=await Promise.all([observedContainers(),observedInterfaces()]);
    res.json({...collectionStatus(),alerts:alertReport(),containers,interfaces});
  }
  catch { throw new CommandError(503,'Historical measurements unavailable'); }
});
router.get('/interfaces/:id',commandInput({params:{id:isInterfaceId},query:{metric:v=>v==='rx'||v==='tx',hours:v=>['1','24','168','720'].includes(String(v))}}),async (req,res)=>{
  const {metric,hours}=req.query;
  if ((metric!=='rx' && metric!=='tx')) throw new CommandError(503,'Interface history unavailable');
  try {res.json(await measurementRange(String(req.params.id),metric,Number(hours)));}
  catch {throw new CommandError(503,'Interface history unavailable');}
});
router.get('/linux',commandInput({query:{metric:isLinuxMetric,hours:v=>['1','24','168','720'].includes(String(v))}}),async (req,res)=>{
  const {metric,hours}=req.query;
  if (!isLinuxMetric(metric)) throw new CommandError(503,'Linux history unavailable');
  try {res.json(await linuxRange(metric,Number(hours)));}
  catch {throw new CommandError(503,'Linux history unavailable');}
});
router.get('/:id',commandInput({params:{id:v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v)},
  query:{metric:isHistoryMetric,hours:v=>['1','24','168','720'].includes(String(v))}}),async (req,res)=>{
  const {metric,hours}=req.query;
  if (!isHistoryMetric(metric)) throw new CommandError(503,'Historical measurements unavailable');
  try { res.json(await measurementRange(String(req.params.id),metric,Number(hours))); }
  catch { throw new CommandError(503,'Historical measurements unavailable'); }
});
export default router;
