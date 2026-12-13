// Ochre's canyon is fixed to the planet, independently of the landing point.
// Local coordinates are orthographic offsets on a sphere, in flight units.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const freeze=a=>Object.freeze(a.map(x=>x/Math.hypot(...a)));
export const rockRadius=8;
export const rockAxis=freeze([.32,1,.24]);
export const canyonHome=freeze([.5625959420686669,-.21132107317285787,.799267921288577]);
export const canyonRight=freeze([-.35163046743039855,-.936138886263519,0]);
export const canyonForward=freeze([.7482257816612465,-.28104695276482533,-.6009748663621657]);

export function canyonNormal(x,y,out=[]) {
  const c=Math.sqrt(rockRadius**2-x*x-y*y);
  for(let j=0;j<3;j++)out[j]=(c*canyonHome[j]+x*canyonRight[j]+y*canyonForward[j])/rockRadius;
  return out;
}
export const outcrop=canyonNormal(0,1.31);
export const rockSamples=[
  ['玄武岩台地','玄武岩屑','深色碎粒中有封闭的气孔，棱边仍然锐利。'],
  ['风蚀脊','风化砂粒','石脊背风侧堆着细砂，迎风面留下细密的磨痕。'],
  ['碎石坡','砾岩碎片','大小不一的碎砾嵌在同一块基质里。'],
  ['古河床','层状泥岩','细纹层沿浅槽弯折。可能是古老的沉积环境留下的痕迹。'],
  ['矿脉露头','石英晶簇','浅色棱柱沿裂缝生长。断层另一侧也有相似的反光。'],
  ['极区沉积带','红色沉积砂','细砂里夹着多层暗色粉尘，层与层之间边界分明。'],
];
function ramp(a,b,x){
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)));
  return t*t*(3-2*t);
}

// The longer right-hand bypass rises above the dry wash. Taper to zero at
// all mesh edges and near any landing rail, including arrivals on the ridge.
export function ridgeHeight(n,home){
  if(dot(n,canyonHome)<.959)return 0;
  const x=rockRadius*dot(n,canyonRight),y=rockRadius*dot(n,canyonForward);
  if(x<=.12||x>=1.02||y<=.08||y>=1.42)return 0;
  const shoulder=.082*ramp(.16+.039*Math.sin(16*y),.44,x)*(1-ramp(.64,.96+.059*Math.sin(12*y),x));
  const port=home?ramp(.13,.39,rockRadius*Math.sqrt(Math.max(0,2-2*dot(n,home)))):1;
  return shoulder*ramp(.15+.065*Math.sin(13*x),.56,y)*(1-ramp(.93,1.35+.065*Math.sin(10*x),y))*port;
}

// Both the map and the sampler classify the same strata. The high ground
// exposes the continuation of the pale seam across the central fault.
export function rockField(n,s){
  const x=rockRadius*dot(n,canyonRight),y=rockRadius*dot(n,canyonForward);
  const local=dot(n,canyonHome)>.965 && Math.abs(x)<.91 && y>-.23 && y<1.62;
  s.canyon=local;
  s.cross=x;s.along=y;
  let seam=Math.sin(3.1*y+2*x+2.8*s.wide);
  if(local){
    const layer=y+.075*Math.sin(10*x)-.14*ramp(.18,.33,x);
    seam=layer-1.295;
    s.zone=Math.abs(seam)<.089?4:
      y<.24?0:Math.abs(x)>.35?1:Math.abs(x)>.104||y>.52&&y<.69?2:3;
  }
  if(Math.abs(dot(n,rockAxis))>.91)s.zone=5;
  const fault=local?ramp(.27,.5,y):s.wide;
  s.thickness=7+11*fault+3*s.local+1.7*Math.cos(11*seam);
  return s;
}

// Footprints are deliberately separated. A return driver can route through
// the saddles even when another player's approach clears an entire buttress.
const landmarks=[
  [-.238,.348,.087],[-.254,.62,.089],[-.184,.882,.095],[-.226,1.122,.081],
  [.238,.418,.098],[.233,.704,.119],[.222,.99,.105],
  [-.67,.43,.123],[-.681,.85,.099],[-.625,1.165,.15],
  [.789,.32,.106],[.846,.681,.158],[.815,1.008,.106],[.753,1.355,.128],
  [-.473,1.538,.101],[.31,1.67,.148],[-.121,1.763,.136],
  [-.061,.505,.029,0],[.073,.81,.031,0],
  [-.143,1.343,.052,1],[.109,1.245,.043,1],[.53,1.49,.054,1],
];
export const canyonRocks=landmarks.map(([x,y,radius,kind=6],index)=>({
  normal:canyonNormal(x,y),radius,kind,id:71000+index,
}));
