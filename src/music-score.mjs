// Times on each master in seconds. Adjacent files overlap so a transition
// can finish its release without leaking the next movement into free flight.
export const scores = Object.freeze({
  blue:  {title:'沧蓝初见', seconds:82, approach:8.1,  crest:21.6, second:39.6, settle:52, coda:66.5},
  hole:  {title:'时间尽头', seconds:82, approach:8.9,  crest:18.7, second:47.8, settle:60, coda:68.1},
  drift: {title:'永夜微光', seconds:82, approach:15.1, crest:33.5, second:51.5, settle:58, coda:61},
  rings: {title:'众神之环', seconds:82, approach:8.4,  crest:20.5, second:39,   settle:60, coda:65.6},
  ochre: {title:'风过古河床', seconds:38, approach:3.3, crest:11, second:19.5, settle:26, coda:30},
});
// Absolute positions in each master, chosen at the end of a melodic line
// or in the trough before the next swell. At the lens retain just the last
// piano note of the coda as an echo after capture.
export const phrases = Object.freeze({
  blue:  {spaceEnd:8.7,  distantEnd:16.2, entrance:20.2, firstEnd:53.6, returnEnd:53.6, rest:65.7},
  hole:  {spaceEnd:11, distantStart:5.6, distantEnd:17.2, entrance:17.2, firstEnd:38.4, returnEnd:54.5, rest:73.6},
  drift: {spaceEnd:12, distantEnd:15.3, entrance:30.9, firstEnd:59.7, returnEnd:59.7, rest:60.0},
  rings: {spaceEnd:11,   distantEnd:18.9, entrance:18.9, firstEnd:37.7, returnEnd:59.7, rest:64.5},
  ochre: {spaceEnd:9.5, distantEnd:10.7, entrance:9.2, firstEnd:27.5, returnEnd:27.5, rest:28.2},
});
export const layers = ['bed','lead'];

export function sections(id) {
  const {crest,settle,seconds}=scores[id];
  return {
    opening:[0,crest],
    panorama:[crest-3,settle+2],
    rest:[settle-1,seconds],
  };
}
export function assetPath(id,part,layer) {
  return 'music/'+id+'-'+part+'-'+layer+'.mp3';
}
export const musicFiles = Object.keys(scores).flatMap(id=>
  Object.keys(sections(id)).flatMap(part=>layers.map(layer=>assetPath(id,part,layer))));

// The title is a short, self-contained stereo cue. It has no planet or stems.
export const prologue=Object.freeze({title:'初航',file:'music/prologue.mp3',seconds:11.6});
export const soundtrackFiles=[...musicFiles,prologue.file];
