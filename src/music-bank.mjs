import {assetPath,layers,prologue} from './music-score.mjs';

async function readAsset(path,signal) {
  const block = document.getElementById(path);
  if (block) {
    const raw = block.textContent;
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(raw).buffer;
    const text = atob(raw), bytes = new Uint8Array(text.length);
    for (let i=0;i<text.length;i++) bytes[i]=text.charCodeAt(i);
    return bytes.buffer;
  }
  const response = await fetch(new URL(path,document.baseURI),{signal});
  if (!response.ok) throw new Error('Music unavailable: '+response.status);
  return response.arrayBuffer();
}

// One playing section and one anticipated transition. Decode requests cannot
// be cancelled by Web Audio, so an evicted result is never put back in cache.
export function createBank(ctx,read=readAsset) {
  const cache=new Map(), retry=new Map();
  let errors=0, closed=false;
  function evict(entry) {
    entry.request.abort();
    cache.delete(entry.key);
  }
  function load(id,part) {
    const key=id+'/'+part;
    if (closed || ctx.currentTime<retry.get(key)) return null;
    const found=cache.get(key);
    if (found) {
      cache.delete(key);
      cache.set(key,found);
      return found;
    }
    if (cache.size===2) evict(cache.values().next().value);
    const request=new AbortController(), entry={key,request,buffers:null};
    cache.set(key,entry);
    const paths=id==='title' ? [prologue.file] : layers.map(layer=>assetPath(id,part,layer));
    const decode=async path=>{
      const data=await read(path,request.signal);
      if (request.signal.aborted) return;
      return ctx.decodeAudioData(data);
    };
    // Never start a source from a promise. The next live frame re-evaluates
    // the camera, reset epoch and mute state before using the result.
    entry.ready=Promise.all(paths.map(decode)).then(buffers=>{
      if (!request.signal.aborted) entry.buffers=buffers;
    }).catch(()=>{
      if (request.signal.aborted) return;
      errors++;
      retry.set(key,ctx.currentTime+15);
      evict(entry);
    });
    return entry;
  }
  function clear() { for (const entry of cache.values()) evict(entry); }
  return {
    load,clear,
    dispose(){ closed=true; clear(); },
    get size(){return cache.size;},
    get errors(){return errors;},
  };
}
