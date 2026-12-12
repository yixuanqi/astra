import {createMusicDirector} from './music-director.mjs';
import {createBank} from './music-bank.mjs';
import {scores,sections} from './music-score.mjs';

// Each phrase is finite. The opening can build into a close approach, but
// only an on-screen encounter can start the orchestral entrance.
const gaps={echo:38,space:54,distant:41,approach:19,reveal:12,near:39,surface:46};
const quiet={echo:.7,space:.34,distant:.65,approach:.88,reveal:1,near:.58,surface:.75};
const cooldown=95;

function plan(id,cue,returning,alternate,fast) {
  const {approach,crest,second,settle,coda}=scores[id];
  switch (cue) {
    case 'space': return ['opening',0,Math.min(11,crest-4)];
    case 'distant': return ['opening',0,crest-.32];
    case 'approach': return ['opening',approach-1.2,crest-.32];
    case 'reveal': {
      const at=returning ? second : crest;
      return ['panorama',at-(fast ? .66:1.6),Math.min(at+(returning?10:21),settle+1)];
    }
    case 'echo': return ['rest',coda,79.5];
    case 'near': return id==='hole' ? ['rest',coda,79.5] : ['rest',settle,Math.min(coda+5,78)];
    case 'surface': return ['rest',alternate?settle+.8:coda-.36,79.8];
  }
}

// The flight director is simulation-clocked. The score is sample-clocked:
// playback follows the displayed situation without modifying flight time.
export function createMusic(ctx,bodies,destination,track,release,
  bank=createBank(ctx),director=createMusicDirector(bodies)) {
  const playing=new Set(), lastReveal=new Map(), lastOpening=new Map();
  let active, previous, recovered, next=0, scene, serial=0, closed=false;
  let visit, counter=0, echo=false;

  function remove(p) {
    if (!playing.delete(p)) return;
    for (const node of p.nodes) release(node);
    if (active===p) active=null;
  }
  function fade(seconds) {
    if (!active) return;
    const now=ctx.currentTime,p=active;
    // A separate exit gain never cancels the scored attack or tail.
    p.exit.gain.setValueAtTime(1,now);
    p.exit.gain.linearRampToValueAtTime(0,now+seconds);
    for (const src of p.sources) src.stop(Math.min(p.end,now+seconds+.01));
    active=null;
  }
  function start(buffers,id,cue,part,from,to,returning,bedOnly) {
    const when=ctx.currentTime+.02,offset=from-sections(id)[part][0];
    const duration=Math.min(to-from,...buffers.map(b=>b.duration-offset));
    if (duration<=.3) return;
    const p={id,cue,part,when,end:when+duration,nodes:[],sources:[],bedOnly};
    function own(node) { p.nodes.push(track(node));return node; }
    p.exit=own(ctx.createGain());
    p.exit.connect(destination);
    const envelope=own(ctx.createGain());
    envelope.connect(p.exit);
    const attack=cue==='reveal' ? .58:cue==='space'?2.7:1.14;
    const peak=quiet[cue]*(returning && cue==='reveal' ? .76:1);
    envelope.gain.setValueAtTime(0,when);
    envelope.gain.linearRampToValueAtTime(peak,when+Math.min(attack,duration*.28));
    envelope.gain.setValueAtTime(peak,p.end-Math.min(3.35,duration*.37));
    envelope.gain.linearRampToValueAtTime(0,p.end-.015);
    let remaining=buffers.length;
    const levels=[];
    for (const buffer of buffers) {
      const src=own(ctx.createBufferSource()),gain=own(ctx.createGain());
      src.buffer=buffer;
      gain.gain.value=0;
      levels.push(gain.gain);
      src.connect(gain).connect(envelope);
      src.onended=()=>{if (!--remaining) remove(p);};
      p.sources.push(src);
      src.start(when,offset,duration);
    }
    [p.bed,p.lead]=levels;
    playing.add(p);
    active=p;
    next=p.end+gaps[cue]+(serial%3)*5;
    serial++;
    if (cue==='reveal') lastReveal.set(id,when);
    if (part==='opening') lastOpening.set(id,when);
  }

  function mix(p,s,rover) {
    const now=ctx.currentTime;
    const intensity=Math.min(1,Math.max(0,s.approach/18)+s.coverage);
    const ground=p.cue==='surface';
    const building=p.cue==='approach'||p.cue==='distant';
    const quietPass=p.cue==='near'||p.cue==='space';
    const bed=building ? .57+.43*intensity : ground&&rover ? .64:1;
    const lead=p.bedOnly ? .06 : quietPass ? .36 : ground ? (rover ? .63:.9) :
      building ? .62+.38*intensity : s.phase==='near' ? .68:1;
    if (p.bedLevel!==bed) { p.bed.setTargetAtTime(bed,now,.23); p.bedLevel=bed; }
    if (p.leadLevel!==lead) { p.lead.setTargetAtTime(lead,now,.29); p.leadLevel=lead; }
  }

  function update(state,camera,rover) {
    if (closed) return;
    const now=ctx.currentTime;
    const s=scene=director.update(state,camera,rover);
    if (recovered!==undefined && recovered!==state.recoveries) {
      fade(.35);
      next=now+2.2;
      echo=state.contact?.kind==='capture';
      visit=null;
      previous=null;
    }
    recovered=state.recoveries;
    if (s.phase==='depart') {
      fade(1.45);
      previous=s;
      next=now+3;
      return;
    }
    const changed=previous && previous.id!==s.id;
    if (changed) {
      fade(1.53);
      next=now+(s.id ? .16:5.5);
      echo=false;
    }
    if (visit!==s.id) { visit=s.id; counter=0; }
    const entered=previous?.phase!==s.phase;
    previous=s;
    if (active && active.end<=now) active=null;

    if (s.id) echo=false;
    const id=s.id || active?.id || (echo?'hole':serial%2?'drift':'blue');
    let cue=echo ? 'echo' : s.phase;
    if (cue==='reveal' && now-(lastReveal.get(id)??-Infinity)<cooldown) cue='near';
    if (active && active.id===id) {
      const p=active;
      // Retain the running chord as the ship moves from distant to approach
      // and from climax to orbit. Never restart on small throttle changes.
      if (cue==='surface' && p.cue!=='surface' || cue==='reveal' && p.cue!=='reveal') {
        fade(cue==='surface'?1.65:1.03);
        next=now;
      } else if (cue==='near' && p.part==='opening') {
        fade(1.2);
        next=now;
      } else {
        if (cue==='approach' && p.cue==='distant') p.cue='approach';
        if (p.part==='opening' && s.phase==='distant' &&
            now-p.when>Math.min(11,scores[id].approach+1.2)) {
          fade(2.68);
          next=now+gaps.distant;
          return;
        }
        if (!p.prefetched) {
          if (cue==='approach' && p.part==='opening') p.prefetched=bank.load(id,'panorama');
          if (p.cue==='reveal' && (id==='blue'||id==='drift') && s.coverage>.67)
            p.prefetched=bank.load(id,'rest');
        }
        mix(p,s,rover);
        return;
      }
    }
    if (entered && ['approach','reveal','surface'].includes(cue)) next=now;
    if (now<next || playing.size>=2) return;
    if (cue==='distant' && now-(lastOpening.get(id)??-Infinity)<24) return;
    const [part,from,to]=plan(id,cue,s.revisit,counter>2 && counter%2===1,s.approach>16);
    const item=bank.load(id,part);
    if (!item) { next=now+1; return; }
    if (!item.buffers) return;
    const sparse=cue==='space' || (counter%2===1 && ['distant','near'].includes(cue));
    start(item.buffers,id,cue,part,from,to,s.revisit,sparse);
    if (active) {
      mix(active,s,rover);
      counter++;
      echo=false;
    }
  }
  function reset() {
    fade(.16);
    director.reset();
    lastOpening.clear();
    previous=scene=visit=null;
    next=counter=0;
    recovered=undefined;
    echo=false;
    bank.clear();
  }
  return {
    update,reset,
    get metrics() {
      return {musicId:scene?.id??'',musicPhase:scene?.phase??'space',musicTrack:active?.id??'',
        musicCue:active?.cue??'',musicStarts:serial,musicCache:bank.size,musicErrors:bank.errors,
        musicVoices:playing.size,musicCursor:active?Math.max(0,ctx.currentTime-active.when):0};
    },
    dispose(){
      closed=true;
      for (const p of playing) {
        for (const src of p.sources) { src.onended=null;src.stop(); }
        remove(p);
      }
      bank.dispose();
    },
  };
}
