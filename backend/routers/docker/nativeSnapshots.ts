import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { commandInput, historyRecordId, isHistoryPage } from '../../commandInput';
import { nativeIndex, nativeRecord, saveNative } from '../../db/history';
import { CommandError } from '../../controllers/operation';
import { currentObservations } from '../../services/containerHistory';
import { readLinuxResources } from '../../services/linuxResources';
import { dataCapacity } from '../../services/dataCapacity';

const router = Router();
const kind = 'monitoring.snapshot.v1';
router.post('/', commandInput({body:{scope:v=>v===undefined || v==='linux-environment'}}), async (req,res) => {
  const systemOnly = req.body?.scope==='linux-environment';
  const local = systemOnly ? null : currentObservations();
  if (!systemOnly && !local) throw new CommandError(409,'A complete recent collection is required to save a snapshot.');
  const [vm,capacity] = await Promise.all([readLinuxResources(res),dataCapacity()]);
  if (!vm) throw new CommandError(503,'Linux Engine summary unavailable');
  const id=randomUUID(), captured=Date.now();
  await saveNative(kind,id,captured,{kind,source:'Docker Engine',captured,vm,capacity,
    scope:systemOnly?'linux-environment':'all-running-containers',
    collection:local ?? {completedAt:captured,rows:[]}})
    .catch(()=>{throw new CommandError(503,'Snapshot write could not be confirmed');});
  res.status(201).json({id,captured});
});
router.get('/',async (req,res)=>{
  const query=req.query;
  if (!isHistoryPage(query)) throw new CommandError(400,'Invalid snapshot cursor');
  try {res.json(await nativeIndex(kind,query.before));}
  catch {throw new CommandError(503,'Snapshot index unavailable');}
});
router.get('/:id',commandInput({params:{id:historyRecordId}}),async (req,res)=>{
  const body=await nativeRecord(kind,String(req.params.id)).catch(()=>{throw new CommandError(503,'Snapshot unavailable');});
  if (!body) throw new CommandError(404,'Snapshot not found');
  res.type('json').send(body);
});
export default router;
