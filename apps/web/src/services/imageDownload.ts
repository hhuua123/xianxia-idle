import { create } from 'zustand';
import { registerImage, versions, versionedImage } from '../lib/imageUrls';
import { syncClient } from './syncClient';

// Mobile play uses normal <img> requests to COS, without an eager library scan.
// Only an explicit offline download needs readable blobs. A private install
// origin is not in COS's CORS allowlist, so use its same-origin copies for that.
const privateInstall = import.meta.env.VITE_ART_ON_DEMAND === '1';
export const onDemandArt = privateInstall ||
  (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
const sources = new Map<string, string>();
const localKeys = new Map<string, string>();
for (const path of Object.keys(versions)) {
  const url = versionedImage(path);
  const digest = privateInstall && url.match(/^https:\/\/[^/]+\/assets\/img\/([0-9a-f]{20})\./)?.[1];
  const source = digest ? path + '?v=' + digest : url;
  if (digest) localKeys.set(source, url);
  sources.set(url, source);
}
const keys = new Set(sources.keys());
const preloadPreference = 'xianxia-preload-art';
export const useImageDownload = create<{
  phase: 'idle'|'downloading'|'paused'|'complete'|'failed';
  done: number; total: number; error: string;
}>(()=>({phase:'idle', done:0, total:keys.size, error:''}));

function openDatabase() {
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request = indexedDB.open('xianxia-game-art',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('images');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
}
function readImages(db:IDBDatabase) {
  const missing=new Set(keys);
  return new Promise<Set<string>>((resolve,reject)=>{
    const tx=db.transaction('images','readwrite');
    const cursor=tx.objectStore('images').openCursor();
    cursor.onsuccess=()=>{
      const row=cursor.result;
      if(!row) return;
      const key=localKeys.get(String(row.key)) ?? String(row.key);
      const value: unknown = row.value;
      const blob = value instanceof Blob ? value :
        value && typeof value === 'object' && 'bytes' in value && value.bytes instanceof ArrayBuffer &&
        'type' in value && typeof value.type === 'string' && value.type.startsWith('image/')
          ? new Blob([value.bytes],{type:value.type}) : undefined;
      if(missing.has(key) && blob?.size) {
        registerImage(key,blob);
        missing.delete(key);
      } else row.delete();
      row.continue();
    };
    tx.oncomplete=()=>resolve(missing);
    tx.onabort=()=>reject(tx.error);
  });
}
async function download(db:IDBDatabase, key:string) {
  const response=await fetch(sources.get(key) ?? key,{cache:'force-cache',credentials:'omit',priority:'low',signal:AbortSignal.timeout(20000)});
  const blob=await response.blob();
  if(!response.ok || !blob.type.startsWith('image/') || !blob.size) throw Error('无效图片');
  // WebKit can reject Blob writes in a temporary data store. Prepare the
  // bytes before opening the transaction so it stays active through put().
  const record = onDemandArt ? {type:blob.type, bytes:await blob.arrayBuffer()} : blob;
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('images','readwrite');
    tx.objectStore('images').put(record,key);
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
  });
  registerImage(key,blob);
}
let paused=false;
const resume = new Set<() => void>();
export function pauseImages(){ paused=true; for (const wake of resume) wake(); }
function waitForPlay() {
  if (!syncClient.getSnapshot().busy && !document.hidden) return;
  return new Promise<void>(resolve => {
    const wake = () => {
      if (!paused && (syncClient.getSnapshot().busy || document.hidden)) return;
      unsubscribe();
      document.removeEventListener('visibilitychange', wake);
      resume.delete(wake);
      resolve();
    };
    const unsubscribe = syncClient.subscribe(wake);
    resume.add(wake);
    document.addEventListener('visibilitychange', wake);
  });
}
export async function restoreImages() {
  if (!onDemandArt) return downloadImages();
  try {
    if (localStorage.getItem(preloadPreference) === '1') await downloadImages(true);
  } catch { /* Storage-disabled installs keep using on-demand images. */ }
}
export async function downloadImages(cacheOnly=false){
  const {getState,setState}=useImageDownload;
  if(!keys.size || getState().phase==='downloading') return;
  if (onDemandArt && !cacheOnly) {
    try { localStorage.setItem(preloadPreference,'1'); } catch { /* The current session may still cache images. */ }
  }
  paused=false;
  let db: IDBDatabase|undefined;
  setState({phase:'downloading',error:''});
  try {
    const connection=db=await openDatabase();
    const missing=await readImages(connection);
    setState({done:keys.size-missing.size});
    if (cacheOnly) {
      setState({phase:missing.size?'paused':'complete'});
      return;
    }
    const pending=[...missing];
    let failed=0;
    async function worker(){
      while(!paused){
        await waitForPlay();
        if (paused) break;
        const key=pending.pop();
        if(!key) return;
        try{
          await download(connection,key);
          setState(s=>({done:s.done+1}));
        }catch(e){
          failed++;
          if(e instanceof DOMException && e.name==='QuotaExceededError') paused=true;
        }
      }
    }
    await Promise.all(Array.from({length:onDemandArt ? 1 : 4},worker));
    if(failed) setState({phase:'failed',error:'部分图片未保存，请检查网络和浏览器存储空间。'});
    else setState({phase:pending.length?'paused':'complete'});
  }catch{
    setState({phase:'failed',error:'浏览器存储不可用，仍可在线加载图片。'});
  }finally{db?.close();}
}
