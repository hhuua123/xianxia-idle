import { create } from 'zustand';
import { registerImage, versions, versionedImage } from '../lib/imageUrls';

const keys = new Set(Object.keys(versions).map(versionedImage));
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
      const key=String(row.key);
      if(keys.has(key) && row.value instanceof Blob && row.value.size>0) {
        registerImage(key,row.value);
        missing.delete(key);
      } else row.delete();
      row.continue();
    };
    tx.oncomplete=()=>resolve(missing);
    tx.onabort=()=>reject(tx.error);
  });
}
async function download(db:IDBDatabase, key:string) {
  const response=await fetch(key,{cache:'force-cache',credentials:'omit',signal:AbortSignal.timeout(20000)});
  const blob=await response.blob();
  if(!response.ok || !blob.type.startsWith('image/') || !blob.size) throw Error('无效图片');
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('images','readwrite');
    tx.objectStore('images').put(blob,key);
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
  });
  registerImage(key,blob);
}
let paused=false;
export function pauseImages(){ paused=true; }
export async function downloadImages(){
  const {getState,setState}=useImageDownload;
  if(!keys.size || getState().phase==='downloading') return;
  paused=false;
  let db: IDBDatabase|undefined;
  setState({phase:'downloading',error:''});
  try {
    const connection=db=await openDatabase();
    const missing=await readImages(connection);
    setState({done:keys.size-missing.size});
    const pending=[...missing];
    let failed=0;
    async function worker(){
      while(!paused){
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
    await Promise.all(Array.from({length:4},worker));
    if(failed) setState({phase:'failed',error:'部分图片未保存，请检查网络和浏览器存储空间。'});
    else setState({phase:pending.length?'paused':'complete'});
  }catch{
    setState({phase:'failed',error:'浏览器存储不可用，仍可在线加载图片。'});
  }finally{db?.close();}
}
