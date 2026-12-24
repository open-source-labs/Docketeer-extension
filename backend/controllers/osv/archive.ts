import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { isRecord } from '../../contracts/record';

const digestPattern=/^sha256:[a-f0-9]{64}$/;
const blobPath=(id:string)=>'blobs/sha256/'+id.slice(7);

// Docker's classic store addresses a configuration directly. The containerd
// image store can address its parent manifest or platform index instead.
export async function verifiedLayers(file:string,id:string) {
  if (!digestPattern.test(id)) throw new Error('Invalid expected image digest');
  await using handle=await open(file,'r');
  const length=(await handle.stat()).size;
  async function read(pos:number,size:number) {
    const buffer=Buffer.alloc(size);
    let offset=0;
    while (offset<size) {
      const count=(await handle.read(buffer,offset,size-offset,pos+offset)).bytesRead;
      if (!count) throw new Error('Truncated image archive');
      offset+=count;
    }
    return buffer;
  }
  const entries=new Map<string,{pos:number;size:number}>();
  let finished=false,headers=0;
  for (let pos=0;pos+512<=length;) {
    const header=await read(pos,512);pos+=512;
    if (header.every(n=>n===0)) {
      if (pos+512>length || !(await read(pos,512)).every(n=>n===0)) throw new Error('Incomplete archive trailer');
      finished=true;break;
    }
    if (++headers>20000) throw new Error('Archive directory limit exceeded');
    const name=header.toString('ascii',0,100).split('\0')[0];
    const raw=header.toString('ascii',124,136).replace(/\0.*$/s,'').trim();
    if (!name || !/^[0-7]{1,12}$/.test(raw)) throw new Error('Unsupported archive header');
    const size=parseInt(raw,8);
    if (pos+size>length) throw new Error('Truncated archive entry');
    if ([0,48].includes(header[156]??-1)) {
      if (entries.has(name)) throw new Error('Duplicate archive member');
      entries.set(name,{pos,size});
    }
    pos+=Math.ceil(size/512)*512;
  }
  async function metadata(path:string,digest?:string):Promise<unknown> {
    const entry=entries.get(path);
    if (!entry || entry.size>8*1024**2) throw new Error('Missing or oversized image metadata');
    const bytes=await read(entry.pos,entry.size);
    if (digest && 'sha256:'+createHash('sha256').update(bytes).digest('hex')!==digest) throw new Error('Image metadata digest mismatch');
    return JSON.parse(bytes.toString('utf8'));
  }
  const manifest=await metadata('manifest.json');
  // The extractor receives one image. Multiple local platform variants need
  // platform-specific selection before this archive can yield verified coverage.
  if (!finished || !Array.isArray(manifest) || manifest.length!==1 || !isRecord(manifest[0]) ||
      typeof manifest[0].Config!=='string' || !Array.isArray(manifest[0].Layers)) throw new Error('Expected one complete image');
  const {Config:configName,Layers:paths}=manifest[0];
  const match=/^(?:blobs\/sha256\/([a-f0-9]{64})|([a-f0-9]{64})\.json)$/.exec(configName);
  if (!match || !paths.every(p=>typeof p==='string' && entries.has(p))) throw new Error('Unverified image members');
  const configId='sha256:'+(match[1]??match[2]);
  const config=await metadata(configName,configId);
  if (!isRecord(config) || !isRecord(config.rootfs) || !Array.isArray(config.rootfs.diff_ids) ||
      !config.rootfs.diff_ids.every(d=>typeof d==='string' && digestPattern.test(d)) ||
      paths.length!==config.rootfs.diff_ids.length) throw new Error('Invalid image configuration');
  if (configId!==id) {
    const seen=new Set<string>();
    async function binds(digest:string,depth:number):Promise<boolean> {
      if (seen.has(digest) || !entries.has(blobPath(digest))) return false;
      if (depth>3 || seen.size>=64) throw new Error('Image manifest limit exceeded');
      seen.add(digest);
      const doc=await metadata(blobPath(digest),digest);
      if (!isRecord(doc) || doc.schemaVersion!==2) return false;
      if (isRecord(doc.config) && doc.config.digest===configId && Array.isArray(doc.layers)) {
        return doc.layers.length===paths.length && doc.layers.every((layer,i)=>isRecord(layer) &&
          typeof layer.digest==='string' && digestPattern.test(layer.digest) && blobPath(layer.digest)===paths[i]);
      }
      if (!Array.isArray(doc.manifests) || doc.manifests.length>128) return false;
      for (const item of doc.manifests) {
        if (isRecord(item) && typeof item.digest==='string' && digestPattern.test(item.digest) && await binds(item.digest,depth+1)) return true;
      }
      return false;
    }
    if (!await binds(id,0)) throw new Error('Image descriptor does not bind the scanned configuration and layers');
  }
  return config.rootfs.diff_ids as string[];
}
