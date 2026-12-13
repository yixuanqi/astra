import {createMusicDirector} from './music-director.mjs';
import {createBank} from './music-bank.mjs';
import {envelope,retarget} from './envelope.mjs';
import {scores,sections,phrases,prologue} from './music-score.mjs';

// Each phrase is finite. The opening can build into a close approach, but
// only an on-screen encounter can start the orchestral entrance.
const gaps={echo:38,distant:41,approach:19,reveal:12,near:39,surface:46};
const quiet={title:.34,echo:.7,space:.34,distant:.65,approach:.88,reveal:1,near:.58,surface:.75};
const cooldown=95;
// Only the accompaniment plays here. The neutral rising figure on Ochre
// answers the two existing coda textures. Camera changes, decode delays
// and title replays never advance the sequence.
const spaceBeds=['ochre','drift','rings'];
const spaceGaps=[37,51,32,45];

// Timings in audio seconds. Natural endings have the longest tails.
// Changing worlds leaves more room than continuing the same theme.
const transition={title:.36,depart:5.2,world:3.8,surface:4.4,reveal:2.65,near:3.2,
  distant:5,loadGrace:1.8,return:1.5,urgent:.72};

function plan(id,cue,returning,alternate,fast,lateApproach) {
  const {approach,crest,second,settle,coda,seconds}=scores[id];
  const end=seconds-.3;
  const cut=phrases[id];
  switch (cue) {
    case 'space': return ['rest',settle+1,settle+1+cut.spaceEnd,3.2];
    // Skip the shared piano pickup for the lens, entering on the organ.
    case 'distant': return ['opening',cut.distantStart??0,crest-.12,2.15];
    case 'approach': return lateApproach ? ['rest',settle,Math.min(end,settle+13),2.1] :
      ['opening',approach-1.2,crest-.12,1.85];
    case 'reveal': {
      const at=returning ? second : crest;
      const from=fast ? at-1.05 : returning ? at-1.85 : cut.entrance;
      return ['panorama',from,returning ? cut.returnEnd : cut.firstEnd,fast ? 1.3 : 2.1];
    }
    case 'echo': return ['rest',cut.rest,end,1.3];
    case 'near': return ['rest',settle,end,id==='hole'?1.5:2.8];
    case 'surface': return ['rest',alternate?coda:cut.rest,end,2.35];
  }
}

// The flight director is simulation-clocked. The score is sample-clocked:
// playback follows the displayed situation without modifying flight time.
export function createMusic(ctx,bodies,destination,track,release,
  bank=createBank(ctx),director=createMusicDirector(bodies)) {
  const playing=new Set(), lastReveal=new Map(), lastOpening=new Map();
  let active, previous, recovered, next=0, scene, serial=0, closed=false;
  let spaceIndex=0, lastBed, surfaceCount=0;
  let visit, counter=0, echo=false, receding, waitingSince, lastIntroId;

  function remove(p) {
    if (!playing.delete(p)) return;
    for (const src of p.sources) src.onended=null;
    for (const node of p.nodes) release(node);
    if (active===p) active=null;
    if (receding===p) receding=null;
  }
  function releasePhrase(p,seconds) {
    const now=ctx.currentTime;
    // The scored envelope keeps its attack and its natural ending. A
    // separate gain can shorten a release but must never restart it.
    const end=Math.min(p.end,now+seconds);
    if (end<=now || p.stop<=end) return;
    // Let the melody yield to sustained harmony before the last wash
    // of sound. Do not bring a new foreground note in on the way out.
    if (p.lead) retarget(p.lead,0,now,(end-now)*.63);
    retarget(p.exit,0,now,end-now);
    p.stop=end;
    for (const src of p.sources) src.stop(Math.min(p.end,end+.01));
  }
  function depart(seconds) {
    if (!active) return;
    receding=active;
    releasePhrase(active,seconds);
    active=null;
  }
  function rejoin(now) {
    // AudioBufferSourceNode.stop can be rescheduled until the stop
    // actually occurs. Keep both stems on their original sample clock.
    active=receding;
    receding=null;
    for (const src of active.sources) src.stop(active.end);
    active.stop=Infinity;
    const level=active.lead.value;
    active.lead.cancelScheduledValues(now);
    active.lead.setValueAtTime(level,now);
    active.leadLevel=undefined;
    retarget(active.exit,1,now,transition.return);
    next=active.next;
  }
  function releaseAll(seconds) {
    for (const p of playing) releasePhrase(p,seconds);
    active=receding=null;
    waitingSince=undefined;
  }
  function start(buffers,id,cue,part,from,to,attack,returning,bedOnly) {
    const when=ctx.currentTime+.02,offset=part==='title'?0:from-sections(id)[part][0];
    const duration=Math.min(to-from,...buffers.map(b=>b.duration-offset));
    if (duration<=.3) return;
    // Only retire the old phrase once both new stems are ready.
    if (active) {
      const overlap=active.id===id ? transition[cue]??transition.world : transition.world;
      releasePhrase(active,overlap);
    }
    receding=null;
    waitingSince=undefined;
    const p={id,cue,part,from,when,end:when+duration,stop:Infinity,nodes:[],sources:[],bedOnly};
    function own(node) { p.nodes.push(track(node));return node; }
    const exit=own(ctx.createGain());
    p.exit=exit.gain;
    exit.connect(destination);
    const level=own(ctx.createGain());
    level.connect(exit);
    const peak=quiet[cue]*(returning && cue==='reveal' ? .76:1);
    envelope(level.gain,0,peak,when,Math.min(attack,duration*.28));
    const tail=Math.min(part==='title'?2.2:part==='rest'?3.5:5.6,duration*.42);
    envelope(level.gain,peak,0,p.end-tail,tail-.015);
    let remaining=buffers.length;
    const levels=[];
    for (const buffer of buffers) {
      const src=own(ctx.createBufferSource()),gain=own(ctx.createGain());
      src.buffer=buffer;
      gain.gain.value=0;
      levels.push(gain.gain);
      src.connect(gain).connect(level);
      src.onended=()=>{if (!--remaining) remove(p);};
      p.sources.push(src);
      src.start(when,offset,duration);
    }
    [p.bed,p.lead]=levels;
    playing.add(p);
    active=p;
    if (cue==='space') {
      lastBed=id;
      next=p.end+spaceGaps[spaceIndex%spaceGaps.length];
      spaceIndex++;
    } else next=cue==='title' ? 0 : p.end+gaps[cue]+(serial%3)*5;
    p.next=next;
    if (cue==='surface') surfaceCount++;
    serial++;
    if (cue==='reveal') lastReveal.set(id,when);
    if (part==='opening' && cue!=='space') lastOpening.set(id,when);
  }

  // One cue per explicit screening, including its idle menu. Claim the
  // screening only after decoding so a delayed unlock can still start it.
  function preview(introId=0) {
    if (closed || lastIntroId===introId || playing.size>=2) return;
    const item=bank.load('title','title');
    if (!item?.buffers) return;
    start(item.buffers,'title','title','title',0,prologue.seconds,.42);
    if (active?.cue==='title') {
      active.bed.value=1;
      lastIntroId=introId;
    }
  }

  function mix(p,s,rover) {
    const now=ctx.currentTime;
    const intensity=Math.min(1,Math.max(0,s.approach/18)+s.coverage);
    const ground=p.cue==='surface';
    const building=p.cue==='approach'||p.cue==='distant';
    const quietPass=p.cue==='near'||p.cue==='space';
    const distantBed=p.id==='hole' ? .85+.15*intensity : .57+.43*intensity;
    const bed=building ? distantBed : ground&&rover ? .64:1;
    // Keep the first piano pickup for an actual approach.
    const distantRock=p.id==='ochre' && p.cue==='distant';
    const lead=p.bedOnly || distantRock ? 0 : quietPass ? .36 : ground ? (rover ? .63:.9) :
      building ? .62+.38*intensity : s.phase==='near' ? .68:1;
    if (p.bedLevel!==bed) { p.bed.setTargetAtTime(bed,now,.45); p.bedLevel=bed; }
    if (p.leadLevel!==lead) { p.lead.setTargetAtTime(lead,now,.54); p.leadLevel=lead; }
  }

  function update(state,camera,rover,measuring=false) {
    if (closed) return;
    const now=ctx.currentTime;
    const s=scene=director.update(state,camera,rover);
    if (active && active.end<=now) active=null;
    if (recovered!==undefined && recovered!==state.recoveries) {
      echo=state.contact?.kind==='capture';
      releaseAll(state.contact?.kind==='manual' ? .8 : echo ? 2.1 : 2.8);
      next=now+2.2;
      visit=previous=null;
    }
    recovered=state.recoveries;
    // With no deliberate approach, let the opening crest and make room
    // for a choice of heading before scoring the launch point.
    if (active?.cue==='title' && (s.phase==='space' ||
        (s.phase==='distant' && now<active.end-3.6))) return;
    const changed=previous && previous.id!==s.id;
    const entered=previous?.phase!==s.phase;
    previous=s;
    // The director marks a possible departure while the player glances
    // away. Only a confirmed change of scene hands the phrase back.
    if (s.phase==='depart') return;
    if (changed) {
      waitingSince=undefined;
      if (!s.id) depart(transition.depart);
      next=now+(s.id ? 0 : transition.depart+5.5);
      echo=false;
    }
    if (visit!==s.id) { visit=s.id; counter=surfaceCount=0; }
    if (s.id) echo=false;
    let cue=echo ? 'echo' : s.phase;
    if (cue==='space' && measuring) {
      // A scan or timing observation takes precedence over incidental
      // phrases, even if a pending decode completes during the reading.
      if (active?.cue==='space') { releasePhrase(active,transition.urgent); active=null; }
      waitingSince=undefined;
      next=Math.max(next,now+4);
      return;
    }
    const id=s.id || active?.id || (echo?'hole':spaceBeds[spaceIndex%spaceBeds.length]);
    if (cue==='reveal' && now-(lastReveal.get(id)??-Infinity)<cooldown) cue='near';
    if (!active && receding && receding.id===s.id && receding.stop>now+.08 &&
        (changed || cue==='approach')) rejoin(now);

    if (active && active.id===id && !(active.cue==='space' && s.id)) {
      const p=active;
      const replace=cue==='surface' && p.cue!=='surface' ||
        cue==='reveal' && p.cue!=='reveal' || cue==='near' && p.part==='opening';
      if (!replace) {
        waitingSince=undefined;
        if (cue==='approach' && p.cue==='distant') p.cue='approach';
        if (cue==='near' && p.cue==='reveal' && now-p.when>=5) p.cue='near';
        if (p.part==='opening' && s.phase==='distant' &&
            p.from+now-p.when>=phrases[id].distantEnd-transition.distant) {
          depart(transition.distant);
          next=now+transition.distant+gaps.distant;
          return;
        }
        if (!p.prefetched) {
          if (cue==='approach' && p.part==='opening') p.prefetched=bank.load(id,'panorama');
          if (p.part==='panorama' && (id==='blue'||id==='drift'||id==='ochre') && s.coverage>.67)
            p.prefetched=bank.load(id,'rest');
        }
        mix(p,s,rover);
        return;
      }
    }
    if (active || (entered && ['approach','reveal','surface'].includes(cue))) next=now;
    if (now<next) return;
    if (cue==='distant' && now-(lastOpening.get(id)??-Infinity)<24) {
      if (active) depart(transition.world);
      return;
    }
    // Use the bridge after a distant opening. Ochre's first hearing was
    // bed-only, so its piano pickup is still waiting for the approach.
    const lateApproach=cue==='approach' && id!=='ochre' && now-(lastOpening.get(id)??-Infinity)<60;
    const [part,from,to,attack]=plan(id,cue,s.revisit,surfaceCount%3===2,s.approach>16,lateApproach);
    const item=bank.load(id,part);
    if (!item?.buffers) {
      // A slow or broken download should neither cut a chord immediately
      // nor leave the previous planet's theme playing indefinitely.
      waitingSince??=now;
      if (active && now-waitingSince>=transition.loadGrace) depart(transition.world);
      if (!item) {
        // A missing file has a retry cooldown. Skip just that space bed
        // instead of leaving every other ambient phrase stuck behind it.
        if (cue==='space') {
          spaceIndex++;
          if (spaceBeds[spaceIndex%spaceBeds.length]===lastBed) spaceIndex++;
        }
        next=now+1;
      }
      return;
    }
    if (playing.size>=2) {
      // On a third rapid change shorten only the oldest outgoing tail.
      releasePhrase(playing.values().next().value,transition.urgent);
      return;
    }
    const sparse=cue==='space' || lateApproach || (cue==='surface' && surfaceCount%3===1) ||
      (id==='hole' && ['distant','approach','near'].includes(cue)) ||
      (counter%2===1 && (cue==='near' || cue==='distant' && id!=='ochre'));
    start(item.buffers,id,cue,part,from,to,attack,s.revisit,sparse);
    if (active) {
      mix(active,s,rover);
      counter++;
      echo=false;
    }
  }
  function reset() {
    releaseAll(.16);
    // While paused the clock cannot advance a release. The master is
    // already silent, so discard those stems before a later unmute.
    if (ctx.state==='suspended') for (const p of playing) remove(p);
    director.reset();
    lastIntroId=undefined;
    lastOpening.clear();
    previous=scene=visit=null;
    next=counter=surfaceCount=0;
    recovered=undefined;
    echo=false;
    bank.clear();
  }
  return {
    update,preview,reset,
    get metrics() {
      return {musicId:scene?.id??'',musicPhase:scene?.phase??'space',musicTrack:active?.id??'',
        musicCue:active?.cue??'',musicStarts:serial,musicCache:bank.size,musicErrors:bank.errors,
        musicVoices:playing.size,musicCursor:active?Math.max(0,ctx.currentTime-active.when):0};
    },
    dispose(){
      closed=true;
      for (const p of playing) {
        for (const src of p.sources) src.stop();
        remove(p);
      }
      bank.dispose();
    },
  };
}
