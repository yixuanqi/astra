// Seconds on the original 82 s masters. Adjacent files overlap so a transition
// can finish its release without leaking the next movement into free flight.
export const scores = Object.freeze({
  blue:  {title:'沧蓝初见', approach:8.1,  crest:21.6, second:39.6, settle:52, coda:66.5},
  hole:  {title:'时间尽头', approach:8.9,  crest:18.7, second:47.8, settle:60, coda:68.1},
  drift: {title:'永夜微光', approach:15.1, crest:33.5, second:51.5, settle:58, coda:61},
  rings: {title:'众神之环', approach:8.4,  crest:20.5, second:39,   settle:60, coda:65.6},
});
export const layers = ['bed','lead'];

export function sections(id) {
  const {crest,settle}=scores[id];
  return {
    opening:[0,crest],
    panorama:[crest-3,settle+2],
    rest:[settle-1,82],
  };
}
export function assetPath(id,part,layer) {
  return 'music/'+id+'-'+part+'-'+layer+'.mp3';
}
export const musicFiles = Object.keys(scores).flatMap(id=>
  Object.keys(sections(id)).flatMap(part=>layers.map(layer=>assetPath(id,part,layer))));
