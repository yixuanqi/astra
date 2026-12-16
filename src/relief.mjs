import {frame,unit} from './workshop.mjs';
import {workshop} from './catalog.mjs';
import {impact,ejecta,crack,suture,sheet,hollowDust,talus,saddle,goldPlain,goldCanyon,goldDust,grove,mist,steps} from './satellite-data.mjs';
import {canyonHome,canyonRight,canyonForward,canyonNormal,ridgeHeight} from './rock.mjs';
import {echoBayNormal,bayNormal,bayRight,bayForward} from './echo-bay.mjs';

// Radial distances in flight units, measured from the reference sphere. The
// same smooth, body-fixed field is sampled on both sides of every cube edge.
// There is no dependence on the landing site, player, camera or detail level.
const dot=(x,y,z,n)=>x*n[0]+y*n[1]+z*n[2];
const {abs,sin,cos,sqrt,max,min}=Math;
function ramp(lo,hi,value) {
  const u=min(1,max(0,(value-lo)/(hi-lo)));
  return u*u*(3-2*u);
}
export function hasRelief(body){
  if(!body)return false;
  const entry=workshop.get(body.id);
  if(entry)return body.kind===entry.body.kind && body.radius===entry.body.radius;
  return body.id==='ochre'||body.id==='amber'||body.id==='dune'||body.id==='caldera' ? body.kind==='rock' && body.radius===8 :
    body.id==='drift'||body.id==='prism'||body.id==='brine' ? body.kind==='rogue' && body.radius===6.5 :
    body.id==='blue' && body.kind==='ocean' && body.radius===10;
}
export function reliefLimit(id){
  // Each sub-field is bounded and all transitions are convex blends.
  // Ochre's summit is at most .508, the ice rim .329, and the islands .37.
  return id==='ochre' ? .51 : id==='drift' ? .34 : id==='blue' ? .38 :
    id==='amber' ? .46 : id==='prism' ? .42 :
    id==='dune' ? .42 : id==='caldera' ? .5 : id==='brine' ? .36 :
    workshop.get(id)?.limit??0;
}

// Chord distances, so relief remains continuous through the poles. A volcanic
// cone carries a raised rim around a recessed basin; erosion breaks the ring.
const cone=[-.8,0,.6];
const crater=[.36,.8,-.48];
function chord(x,y,z,center,radius) {
  return radius*sqrt(max(0,2-2*dot(x,y,z,center)));
}
const atoll=frame([.69,.57,-.56],10);
export const lagoonCenter=Object.freeze(atoll.center);
const fork=frame([-.284513,.570236,-.770639],6.5);
const iceTable=frame([.47,.088,-.84],6.5);
const volcano=frame(cone,8),impactField=frame(crater,8);
const satellites=[
  [impactField.offset(2.62,.61),.78],
  [impactField.offset(3.32,-.93),.56],
  [impactField.offset(1.74,-2.26),.68],
  [impactField.offset(-2.48,-.86),.61]
];
const cape=bayNormal(-2.8,1.5);
const eastern=bayNormal(2.18,.36), western=bayNormal(-2.41,.15);
const sites=[
  ['blue',2,eastern,'回声东岛'],
  ['blue',4,cape,'白沙岬'],
  ['blue',3,atoll.offset(1.75,0),'月牙环礁'],
  ['drift',2,unit([-.522447,.784701,-.333606]),'晨光冰脊'],
  ['drift',3,fork.center,'双枝冰隙'],
  ['drift',4,iceTable.center,'层冰台'],
  ['ochre',2,canyonNormal(-1.94,.68),'断层西壁'],
  ['ochre',3,cone,'余烬火山'],
  ['ochre',4,crater,'星落盆地']
];
export const terrainSites=Object.freeze(sites.map(([id,kind,normal,name])=>
  Object.freeze({id,kind,normal:Object.freeze(normal),name})));

// Keep the nine home sites stable. The second and third sites in each
// system are within driving distance of the primary landing basin.
const desert=frame([43,-8,72],8),frost=frame([-41,-9,-75],6.5);
const wall=frame(desert.offset(3.68,.86),8),salt=desert.offset(-3.61,-.58);
const crystal=frame(frost.offset(-3.49,.62),6.5),well=frame(frost.offset(3.36,-1.19),6.5);
// The three primary sites face Gloam's approach point. Each of their
// satellite sites has its own tangent frame, including near the poles.
const erg=frame([0,15,81],8), lava=frame([-79,0,-18],8), tidal=frame([65,11,-45],6.5);
const hollow=frame(erg.offset(-3.54,.75),8), aisles=frame(erg.offset(3.48,.3),8);
const vent=frame(lava.offset(3.62,1.09),8), basalt=frame(lava.offset(-3.74,.6),8);
const tiers=frame(tidal.offset(3.39,.32),6.5), lagoon=frame(tidal.offset(-3.42,.88),6.5);
const remoteSites=[
  ['amber',2,desert.center,'琥珀沙海'],
  ['amber',3,wall.center,'风蚀长壁'],
  ['amber',4,salt,'镜盐洼地'],
  ['prism',2,frost.center,'弦光冰原'],
  ['prism',3,crystal.center,'六棱晶脊'],
  ['prism',4,well.center,'星辉冰井'],
  ['dune',2,erg.center,'长风沙垄'],
  ['dune',3,hollow.center,'风蚀洼地'],
  ['dune',4,aisles.center,'列岩走廊'],
  ['caldera',2,lava.center,'熔脉平原'],
  ['caldera',3,vent.center,'赤环火口'],
  ['caldera',4,basalt.center,'玄武柱台'],
  ['brine',2,tidal.center,'碧盐浅滩'],
  ['brine',3,tiers.center,'潮痕阶地'],
  ['brine',4,lagoon.center,'雾心盐湖']
];
export const satelliteTerrainSites=workshop.sites;
export const allTerrainSites=Object.freeze([...terrainSites,...remoteSites.map(([id,kind,normal,name])=>
  Object.freeze({id,kind,normal:Object.freeze(normal),name})),...satelliteTerrainSites]);

// Zero designates the datum surface. Higher codes are specific to each
// world, and can reuse a height already computed for terrain or the wheels.
export function terrainKind(id,n,h=reliefHeight(id,n)){
  if(!(h>0))return 0;
  id=workshop.profile(id);
  const x=n[0],y=n[1],z=n[2];
  if(id==='diamond'){
    if(chord(x,y,z,grove.center,4)<1.13)return 2;
    if(chord(x,y,z,mist.center,4)<1.08)return 3;
    return chord(x,y,z,steps.center,4)<1.08?4:1;
  }
  if(id==='gold'){
    if(chord(x,y,z,goldPlain.center,4)<1.02)return 2;
    if(chord(x,y,z,goldCanyon.center,4)<1.18)return 3;
    return chord(x,y,z,goldDust.center,4)<1.04?4:1;
  }
  if(id==='kiln'){
    const d=chord(x,y,z,impact.center,5);
    return d<.74?2:d<1.93?3:d<3.52?4:1;
  }
  if(id==='rime'){
    if(chord(x,y,z,crack.center,4.5)<1.09)return 2;
    if(chord(x,y,z,suture.center,4.5)<1.05)return 3;
    return chord(x,y,z,sheet,4.5)<1.04?4:1;
  }
  if(id==='shoal'){
    if(chord(x,y,z,hollowDust.center,3.2)<.95)return 2;
    if(chord(x,y,z,talus.center,3.2)<1.02)return 3;
    return chord(x,y,z,saddle.center,3.2)<1.21?4:1;
  }
  if(id==='amber'){
    if(chord(x,y,z,wall.center,8)<1.86)return 3;
    if(chord(x,y,z,salt,8)<1.64)return 4;
    return chord(x,y,z,desert.center,8)<1.76?2:1;
  }
  if(id==='prism'){
    if(chord(x,y,z,crystal.center,6.5)<1.7)return 3;
    if(chord(x,y,z,well.center,6.5)<1.56)return 4;
    return chord(x,y,z,frost.center,6.5)<1.57?2:1;
  }
  if(id==='dune'){
    if(chord(x,y,z,hollow.center,8)<1.65)return 3;
    if(chord(x,y,z,aisles.center,8)<1.61)return 4;
    return chord(x,y,z,erg.center,8)<1.69?2:1;
  }
  if(id==='caldera'){
    if(chord(x,y,z,vent.center,8)<1.87)return 3;
    if(chord(x,y,z,basalt.center,8)<1.61)return 4;
    return chord(x,y,z,lava.center,8)<1.72?2:1;
  }
  if(id==='brine'){
    if(chord(x,y,z,tiers.center,6.5)<1.63)return 3;
    if(chord(x,y,z,lagoon.center,6.5)<1.6)return 4;
    return chord(x,y,z,tidal.center,6.5)<1.57?2:1;
  }
  if(id==='blue'){
    if(chord(x,y,z,atoll.center,10)<2.58)return 3;
    if(chord(x,y,z,cape,10)<.86)return 4;
    return h<.042?1:2;
  }
  if(id==='drift'){
    if(chord(x,y,z,iceTable.center,6.5)<1.96)return 4;
    if(chord(x,y,z,fork.center,6.5)<2.18 && h<.11)return 3;
    return h>.13?2:1;
  }
  if(id==='ochre'){
    if(chord(x,y,z,cone,8)<2.35)return 3;
    if(chord(x,y,z,crater,8)<2.38)return 4;
    for(const [center,size] of satellites)if(chord(x,y,z,center,8)<size)return 4;
    return dot(x,y,z,canyonHome)>.9?2:1;
  }
  return 0;
}
function ochre(x,y,z,legacy){
  const facing=dot(x,y,z,canyonHome);
  const u=8*dot(x,y,z,canyonRight), v=8*dot(x,y,z,canyonForward);
  // Preserve the old wash, mineral fault and switchback. Their small rock
  // formations sit on the valley floor. The bypass is part of the same field.
  const valley=facing>.9 ? max(ramp(1.08,1.90,abs(u)),ramp(1.82,2.7,v),ramp(.41,1.19,-v)):1;
  if(valley===0)return ridgeHeight([x,y,z]);
  if(z>.995)return 0;
  const warp=sin(8*x+6*z)+.67*sin(12*y-9*z);
  const fold=sin(9*x-5*y+7*z+warp);
  const basin=.5+.25*sin(6*x+4*y-2*z)+.25*cos(9*z-6*y+warp);
  const ribs=1-sqrt(.006+fold*fold);
  const grain=.5+.25*sin(37*x+27*z+2*fold)+.25*cos(54*y-23*z+warp);
  let h=.019+.22*basin*basin+.20*ribs*(.35+.65*basin)+.055*grain;
  const coneDistance=chord(x,y,z,cone,8);
  if(coneDistance<2.5){
    const ring=.14+.33*ramp(.06,.59,coneDistance)*(1-ramp(.59,2.3,coneDistance))+.038*grain;
    h+=(ring-h)*(1-ramp(1.6,2.5,coneDistance));
    if(!legacy && coneDistance>.65){
      // A winding lava channel lies between two raised levees. It broadens
      // into a fan on the lower flank and never changes the original vent.
      const run=8*dot(x,y,z,volcano.east);
      const cross=8*dot(x,y,z,volcano.north)-.14*sin(4*run)-.19*sin(2*run);
      const flank=abs(cross)/(.25+.12*max(0,run));
      const fan=ramp(.69,1.26,run)*(1-ramp(1.62,2.42,coneDistance));
      const bed=.091+.146*ramp(.08,.84,flank)+.08*grain;
      h+=(bed-h)*fan*(1-ramp(.94,1.63,flank));
    }
  }
  const impact=chord(x,y,z,crater,8);
  if(impact<2.4) {
    const rim=.02+.36*ramp(.69,1.39,impact)*(1-ramp(1.39,2.35,impact))+.048*grain;
    h+=(rim-h)*(1-ramp(1.65,2.4,impact));
  }
  if(!legacy && impact<5) {
    // A family of smaller bowls partially overlaps the main ejecta apron.
    for(const [center,size] of satellites){
      const d=chord(x,y,z,center,8)/size;
      if(d>=1.67)continue;
      const bowl=.016+.037*grain+size*.30*ramp(.24,.91,d);
      h+=(bowl-h)*(1-ramp(.94,1.67,d));
    }
  }
  if(facing>.9){
    let cliffs=.30+.12*basin+.055*ribs+.03*grain;
    if(!legacy && u<-1.48) {
      // Erosion exposes three beds on the west wall. The channel floor
      // and the original right-hand mineral outcrop stay traversable.
      const along=-u+.09*sin(4*v)+.05*cos(9*v);
      const bench=.29+.025*grain+.071*ramp(1.81,2.05,along)+
        .064*ramp(2.24,2.41,along)+.042*ramp(2.64,2.79,along);
      cliffs+=(bench-cliffs)*ramp(1.48,1.85,-u);
    }
    h+=(cliffs-h)*ramp(.9,.956,facing);
  }
  return valley*(1-ramp(.967,.995,z))*h;
}

const glacialBasin=[-.3928172668079697,.7873051780461555,-.47523168193969195];
const span=Math.hypot(glacialBasin[0],glacialBasin[1]);
const [iceX,iceY,iceZ]=glacialBasin, angle=.35;
const glacialCross=[
  (-iceY*Math.cos(angle)+iceX*iceZ*Math.sin(angle))/span,
  ( iceX*Math.cos(angle)+iceY*iceZ*Math.sin(angle))/span,
  -span*Math.sin(angle)
];
function drift(x,y,z,legacy){
  // Low smooth ice separates the pressure ridges. Deep, sinuous channels
  // divide the raised ice sheet, with a second set of thinner cross fractures.
  const basin=chord(x,y,z,glacialBasin,6.5);
  // A long, smooth ice plain across the valley leaves room to skim before
  // the pressure ridges. Its major axis is tangent to the landing basin.
  const across=6.5*dot(x,y,z,glacialCross);
  const channel=sqrt(max(0,basin*basin-.89*across*across));
  const shelf=ramp(.04,.2+.064*sin(7*x-4*y),abs(z))*(1-ramp(.966,.993,z))*ramp(.71,1.20,channel);
  if(shelf===0)return 0;
  const bend=sin(6*x-5*z)+.41*sin(17*z+8*y);
  const flow=sin(12*x+7*y-6*z+.85*bend);
  const rift=sin(23*z-16*x+9*y+bend);
  const ice=.49+.27*sin(7*x+5*y+2*z+4.59)+.24*cos(x+4*y+6*z-2.737-.6*bend);
  const plate=ramp(.155,.73,ice);
  const pressure=.082+.15*ice+.066*sin(19*x+11*z+bend);
  const comb=.021*cos(57*x-35*z+1.5*flow);
  const cracks=.52+.48*ramp(.015,.72,abs(flow));
  const facets=(pressure+comb)*cracks*(.84+.16*ramp(0,.63,abs(rift)));
  const rim=.25+.056*abs(flow)+.023*cos(32*z+9*x);
  let h=plate*facets+(rim-plate*facets)*(1-ramp(1.25,1.98,basin));
  if(!legacy){
    // From the edge of the landing basin a single channel divides into
    // two. Cutting both branches with a smooth union avoids a knife-edge
    // in the normal at their junction. North points back to the basin.
    const extent=chord(x,y,z,fork.center,6.5);
    if(extent<2.8 && basin>1.78){
      const u=6.5*dot(x,y,z,fork.east),v=-6.5*dot(x,y,z,fork.north);
      const bend=.09*sin(3.2*v)+.032*sin(8*v);
      const branch=max(0,v)*ramp(0,.54,v);
      const left=ramp(.036,.49,abs(u-bend+.59*branch));
      const right=ramp(.036,.48,abs(u-bend-.52*branch));
      const slab=.028+.014*ice+left*right*(.183+.034*ice+.012*cos(14*u+v));
      h+=(slab-h)*ramp(1.78,2.43,basin)*(1-ramp(1.73,2.8,extent));
    }
    // Successive stranded ice shelves. Scalloped edges meet flat treads,
    // with a small continuous rise across the upper shelf.
    const table=chord(x,y,z,iceTable.center,6.5);
    if(table<2.8){
      const ledge=table+.089*sin(19*x+7*z)+.068*cos(21*y-6*z)+.037*rift;
      const bench=.084+.016*ice+.083*(1-ramp(1.25,1.62,ledge))+
        .076*(1-ramp(.68,.96,ledge))+.048*(1-ramp(.24,.44,ledge));
      h+=(bench-h)*(1-ramp(1.81,2.8,table));
    }
  }
  return shelf*max(0,h);
}

// The two offshore islands are outside the bathymetry survey area. A wide
// beach slopes to sea level and is shallow enough for an amphibious rover.
function blue(x,y,z,legacy){
  const distance=chord(x,y,z,echoBayNormal,10);
  if(distance<=1.38 || abs(y)<=.05 || abs(z)<=.04)return 0;
  // Undercut the distant headlands with coves and narrow, sinuous straits.
  // Leave the current and the two charted islands at the bay mouth intact.
  const offshore=ramp(3.7,5.6,distance);
  const sound=offshore*(.094+.055*sin(13*x-9*z+sin(18*z))+.037*cos(24*x+19*z));
  const inlet=offshore*(.082+.047*cos(17*y-10*x)+.033*sin(29*x+11*y));
  const sea=ramp(.05,.19+.046*cos(8*z),abs(y)-sound)*ramp(.04,.19+.06*sin(9*x),abs(z)-inlet)*ramp(1.38,2.25,distance);
  if(sea===0)return 0;
  const wave=sin(13*x+9*z+5*y)+.52*sin(23*z-17*y);
  const bank=.42*sin(5*x-4*y+5*z+.52*wave+4.96)+.35*cos(9*y+4*x-2*z+.93)+
    .18*sin(12*z-6*y+wave+1.47)+.05*cos(35*x+21*z+3*wave);
  const coast=ramp(.10,.83,bank);
  const dunes=.5+.25*cos(28*x+14*y+wave)+.25*sin(41*y+22*z+wave);
  let h=coast*(.24+.12*dunes);
  if(distance<3.6){
    const a=chord(x,y,z,eastern,10),b=chord(x,y,z,western,10);
    const chain=max(1-ramp(.13,.94,a),1-ramp(.18,1.11,b));
    h=max(h,chain*(.28+.09*dunes));
  }
  if(!legacy){
    // An asymmetric reef with a navigable western inlet. The outer bank
    // shelves into the ocean and the inside of the ring returns to sea
    // level. The lagoon therefore uses the original water and dive model.
    const extent=chord(x,y,z,atoll.center,10);
    if(extent<3.45) {
      const u=10*dot(x,y,z,atoll.east),v=10*dot(x,y,z,atoll.north);
      const rim=sqrt(u*u+v*v*1.38)+.093*sin(3.7*u+1.8*v)+.064*sin(5*v-3*u);
      const passage=u>0?1:ramp(.24,.82,abs(v+.13*sin(4*u)));
      const reef=(.138+.04*dunes+.037*sin(3.6*v+u))*passage*
        ramp(1.18,1.72,rim)*(1-ramp(1.72,2.34,rim));
      h+=(reef-h)*(1-ramp(2.64,3.45,extent));
    }
    // A tapering, curved spit leaves a shallow bay sheltered on one side
    // of the western island. Distances are in the original bay's frame.
    if(chord(x,y,z,cape,10)<1.85){
      const u=10*dot(x,y,z,bayRight),v=10*dot(x,y,z,bayForward);
      const spine=u+2.43+.28*v+.13*sin(4*v);
      // The sheltered face is steeper than the outer beach, leaving an
      // open-water approach alongside the cape for splashdown and skims.
      const width=spine>0?.306:.62-.18*ramp(.8,2.3,v);
      const finger=(.17+.08*dunes)*ramp(.32,1.16,v)*(1-ramp(1.54,2.33,v))*
        (1-ramp(spine>0?.01:.06,width,abs(spine)));
      h+=finger*(1-h/.37);
    }
  }
  return sea*h;
}

// Wind-sculpted sand. Warp the phase to form a broad windward flank and a
// shorter slipface. Coordinates are body-fixed, with no longitude seam.
function amber(x,y,z){
  const wind=24*x+9*y-16*z+1.31*sin(7*y-5*z)+.43*cos(17*y+7*x);
  const slip=.5+.5*sin(wind+.57*sin(wind-.7));
  const sand=.5+.25*sin(9*z+7*y)+.25*cos(5*x-8*z);
  const ripple=.5+.5*sin(83*x+31*y-54*z+3*sin(10*y-4*z));
  let h=.039+.102*sand+(.128+.114*sand)*slip+.016*ripple;
  // The sheltered floor rises gently into the first dunes.
  const basin=chord(x,y,z,desert.center,8);
  if(basin<1.08)h=.052+(h-.052)*ramp(.16,1.08,basin);
  const cliff=chord(x,y,z,wall.center,8);
  if(cliff<2.39){
    const along=8*dot(x,y,z,wall.north);
    const u=8*dot(x,y,z,wall.east)+.083*sin(4*along)+.041*sin(8*along);
    // A narrow bench separates two exposed strata. The wall is broken
    // by a saddle near its northern end.
    const top=.063+.108*ramp(-.91,-.56,u)+.24*ramp(.27,.68,u);
    const face=top*(.54+.46*ramp(.05,.55,abs(along-1.11)))+.024*ripple;
    h+=(face-h)*(1-ramp(1.5,2.39,cliff));
  }
  const pan=chord(x,y,z,salt,8);
  if(pan<2.25){
    const ledge=pan+.072*sin(23*y-9*z);
    const rim=.012+.006*ripple+.19*ramp(.66,1.22,ledge)+.093*ramp(1.3,1.62,ledge);
    h+=(rim-h)*(1-ramp(1.48,2.25,pan));
  }
  return h;
}

// Distance in a hexagonal cross-section. The six faces share a continuous
// height even where the direction of the steepest descent changes.
function hex(u,v){return max(abs(u),.5*abs(u)+.8660254037844386*abs(v));}
function prism(x,y,z){
  const stria=.5+.5*cos(34*x+17*z-22*y+.44*sin(19*y));
  const plate=.5+.25*sin(7*x-5*y+6*z)+.25*cos(8*z+4*y);
  const seams=min(abs(sin(14*y+9*z+1.2*cos(5*x))),abs(sin(9*x-7*y+8*z)));
  let h=.032+.025*stria+.24*plate*(.23+.77*ramp(.04,.55,seams));
  const plain=chord(x,y,z,frost.center,6.5);
  if(plain<1.91){
    const wave=.083*ramp(.23,.77,plain)+.063*ramp(.83,1.11,plain);
    const shelf=.044+wave*(.71+.29*stria);
    h+=(shelf-h)*(1-ramp(1.14,1.91,plain));
  }
  const ridge=chord(x,y,z,crystal.center,6.5);
  if(ridge<2.35){
    const u=6.5*dot(x,y,z,crystal.east),v=6.5*dot(x,y,z,crystal.north);
    const facet=hex(u,v*.74);
    const crown=.061+.016*stria+.139*(1-ramp(.97,1.33,facet))+
      .192*(1-ramp(.21,.69,facet));
    h+=(crown-h)*(1-ramp(1.57,2.35,ridge));
  }
  const hole=chord(x,y,z,well.center,6.5);
  if(hole<2.05){
    const u=6.5*dot(x,y,z,well.east),v=6.5*dot(x,y,z,well.north);
    const rim=hex(u,v)+.029*sin(12*v);
    const pit=.018+.019*stria+.329*ramp(.24,.77,rim)*(1-ramp(.9,1.51,rim));
    h+=(pit-h)*(1-ramp(1.35,2.05,hole));
  }
  return h;
}

// Long parallel ridges split into two secondary arms. A wind-scoured
// depression has a raised lee lip and a shallow breach on its west side.
function dune(x,y,z){
  const phase=19*x-7*y+4*z+.68*sin(8*y-4*z);
  const lift=.5+.5*cos(6*y+4*z-3*x);
  const main=ramp(-.92,1,sin(phase+.29*cos(phase)));
  const spur=.5+.5*sin(2*phase+.96*sin(13*y+3*z));
  let h=.027+.08*lift+(.12+.09*lift)*main+.045*spur;
  const ridges=chord(x,y,z,erg.center,8);
  if(ridges<1.21)h=.076+(h-.076)*ramp(.24,1.21,ridges);
  const pit=chord(x,y,z,hollow.center,8);
  if(pit<2.32){
    const u=8*dot(x,y,z,hollow.east),v=8*dot(x,y,z,hollow.north);
    const d=sqrt(.78*u*u+1.49*v*v)+.056*sin(5*v);
    const lip=.024+.012*spur+(.184+.138*ramp(-.87,.18,u))*ramp(.51,1.22,d);
    h+=(lip-h)*(1-ramp(1.56,2.32,pit));
  }
  const rock=chord(x,y,z,aisles.center,8);
  if(rock<2.23){
    const v=8*dot(x,y,z,aisles.north);
    const u=8*dot(x,y,z,aisles.east)+.072*sin(3.4*v);
    const wall=.07+.017*spur+.30*ramp(.57,.993,abs(sin(1.93*u)))*(1-ramp(.7,1.76,abs(v)));
    h+=(wall-h)*(1-ramp(1.37,2.23,rock));
  }
  return h;
}

// The two intersecting fractures also drive the emissive seams in the
// surface material. The vent has a broken ring and a low spillway.
function caldera(x,y,z){
  const a=sin(9*x+14*y-11*z+.96*sin(8*x+3*z)),b=cos(16*z+5*y+7*x+sin(8*y));
  const edge=ramp(.012,.58,min(abs(a),abs(b)));
  const flow=.5+.25*sin(9*x-6*z+3*y)+.25*cos(7*y+9*z);
  let h=.043+.054*flow+edge*(.056+.119*flow);
  const start=chord(x,y,z,lava.center,8);
  if(start<1.35)h=.068+(h-.068)*ramp(.18,1.35,start);
  const crater=chord(x,y,z,vent.center,8);
  if(crater<2.58){
    const u=8*dot(x,y,z,vent.east),v=8*dot(x,y,z,vent.north);
    const ring=crater+.041*sin(6*u)+.045*sin(8*v);
    const gap=ramp(.22,.8,u)*(1-ramp(.024,.45,abs(v-.11*sin(4*u))));
    const cone=.046+.011*edge+.42*ramp(.41,1.06,ring)*(1-ramp(1.06,2.11,ring))*(1-.72*gap);
    h+=(cone-h)*(1-ramp(1.73,2.58,crater));
  }
  const pillar=chord(x,y,z,basalt.center,8);
  if(pillar<2.22){
    const u=8*dot(x,y,z,basalt.east),v=8*dot(x,y,z,basalt.north);
    const d=min(hex(u,v),.19+hex(u-.8,v-.36),.29+hex(u+.87,v+.43));
    const columns=.077+.013*edge+.285*(1-ramp(.39,.78,d))+.077*(1-ramp(.88,1.23,d));
    h+=(columns-h)*(1-ramp(1.5,2.22,pillar));
  }
  return h;
}

// Saline pans under a solid translucent crust. Three wave-cut strandlines
// rise from the flat apron. No sea-level crossing or ocean physics here.
function brine(x,y,z){
  const swell=.5+.25*cos(6*y+7*z-5*x)+.25*sin(9*y+4*x+.81*cos(9*z));
  const grain=.5+.5*sin(42*x+17*y-25*z);
  let h=.019+.016*grain+.092*ramp(.21,.38,swell)+.113*ramp(.51,.72,swell)+.066*ramp(.72,.94,swell);
  const shore=chord(x,y,z,tidal.center,6.5);
  if(shore<1.98){
    const u=6.5*dot(x,y,z,tidal.east),v=6.5*dot(x,y,z,tidal.north);
    const lip=.034+.008*grain+.159*ramp(.34,1.21,v+.16*sin(3*u)+.22*u);
    h+=(lip-h)*(1-ramp(1.12,1.98,shore));
  }
  const shelf=chord(x,y,z,tiers.center,6.5);
  if(shelf<2.25){
    const u=6.5*dot(x,y,z,tiers.east),v=6.5*dot(x,y,z,tiers.north);
    const d=u+.092*sin(4*v)+.12*v*v;
    const rise=.036+.013*grain+.085*ramp(-1.17,-.85,d)+.10*ramp(-.59,-.29,d)+.099*ramp(.46,.82,d);
    h+=(rise-h)*(1-ramp(1.46,2.25,shelf));
  }
  const lake=chord(x,y,z,lagoon.center,6.5);
  if(lake<2.34){
    const u=6.5*dot(x,y,z,lagoon.east),v=6.5*dot(x,y,z,lagoon.north);
    const basin=sqrt(.7*u*u+1.14*v*v)+.081*sin(4*u)*cos(3*v);
    const crust=.016+.004*grain+.207*ramp(.64,1.34,basin)+.097*ramp(1.4,1.74,basin);
    h+=(crust-h)*(1-ramp(1.52,2.34,lake));
  }
  return h;
}

// Melt pools on the floor, a broken annular crest outside, then fingers
// of ejecta. The azimuth is used only on an annulus where it is defined.
function kiln(x,y,z){
  const grain=.5+.25*cos(26*x-19*y+16*z)+.25*sin(31*y+15*z);
  const plates=.5+.5*sin(9*z-7*x+1.8*cos(8*y));
  const base=.036+.077*grain+.111*plates;
  const d=chord(x,y,z,impact.center,5);
  if(d>=3.92)return base;
  const u=5*dot(x,y,z,impact.east),v=5*dot(x,y,z,impact.north);
  const gap=ramp(.52,1.01,v)*(1-ramp(.24,.81,abs(u-.19)));
  const rim=ramp(.39,.94,d)*(1-ramp(1.58,2.21,d));
  let h=.039+.005*grain+.333*rim*(1-.65*gap);
  if(d>1.66){
    const ray=.5+.5*cos(16*Math.atan2(v,u)+.35*sin(2*d));
    const tail=.036+.185*ray*(1-.47*ramp(2.14,3.56,d))+.048*grain;
    h+=(tail-h)*ramp(1.66,2.20,d);
    // The distal apron flattens where material from adjacent rays meets.
    h+=(.147+.005*grain-h)*(1-ramp(.32,.61,chord(x,y,z,ejecta,5)));
  }
  return h+(base-h)*ramp(3.23,3.92,d);
}

// Tension leaves a recessed fracture, compression stacks two plates.
// The transverse cuts end gradually instead of mirroring at the antipode.
function rime(x,y,z){
  const grain=.5+.25*cos(19*x+13*z)+.25*sin(17*y-8*z);
  const slab=.5+.5*cos(8*x-7*y+sin(11*z));
  let h=.044+.086*grain+.115*slab*ramp(.08,.73,abs(sin(22*y+12*x+sin(5*z))));
  const trough=chord(x,y,z,crack.center,4.5);
  if(trough<1.86){
    const v=4.5*dot(x,y,z,crack.north);
    const u=4.5*dot(x,y,z,crack.east)-.10*sin(2.4*v);
    const cut=.032+.006*grain+.212*ramp(.33,.76,abs(u))+.125*ramp(.4,1.04,abs(v));
    h+=(cut-h)*(1-ramp(.86,1.86,trough));
  }
  const ridge=chord(x,y,z,suture.center,4.5);
  if(ridge<1.69){
    const v=4.5*dot(x,y,z,suture.north);
    const u=4.5*dot(x,y,z,suture.east)-.08*sin(3.2*v);
    const stack=.064+.008*grain+(.122*(1-ramp(.72,1.06,abs(u)))+
      .178*(1-ramp(.32,.63,abs(u))))*(1-.62*ramp(.62,1.24,abs(v)));
    h+=(stack-h)*(1-ramp(.79,1.69,ridge));
  }
  const plain=chord(x,y,z,sheet,4.5);
  if(plain<1.42){
    const plate=.156+.003*grain+.114*ramp(.56,.89,plain);
    h+=(plate-h)*(1-ramp(.92,1.42,plain));
  }
  return h;
}

// Two lobes of an irregular rubble pile. Fines settle in a low hollow;
// the higher exposed shoulder breaks into several short shelves.
function shoal(x,y,z){
  const grains=.5+.25*sin(19*x-9*z)+.25*cos(17*y-15*x);
  const ridge=.5+.5*cos(4*x-3*y+1.63*sin(3*z));
  const scarp=abs(sin(7*y+2*z+cos(9*x)));
  let h=.032+.158*ridge+.072*grains+.069*ramp(.24,.79,scarp);
  const floor=chord(x,y,z,hollowDust.center,3.2);
  if(floor<1.37){
    const basin=.026+.004*grains+.154*ramp(.34,.97,floor);
    h+=(basin-h)*(1-ramp(.86,1.37,floor));
  }
  const bank=chord(x,y,z,talus.center,3.2);
  if(bank<1.61){
    const u=3.2*dot(x,y,z,talus.east),v=3.2*dot(x,y,z,talus.north);
    const step=bank+.041*sin(7*u)+.046*sin(9*v);
    const face=.044+.009*grains+.172*(1-ramp(.39,.73,step))+.138*(1-ramp(.79,1.21,step));
    h+=(face-h)*(1-ramp(.76,1.61,bank));
  }
  const neck=chord(x,y,z,saddle.center,3.2);
  if(neck<1.64){
    const u=3.2*dot(x,y,z,saddle.east),v=3.2*dot(x,y,z,saddle.north);
    const lobes=.151+.008*grains+.228*ramp(.32,.87,abs(u))*(1-ramp(.092,.78,abs(v)))-
      .128*ramp(.34,.82,abs(v));
    h+=(lobes-h)*(1-ramp(1.03,1.64,neck));
  }
  return h;
}

// The mirror floor lies inside a raised polygonal sill. An open trench
// cuts across a crystalline ridge, while the loose powder gathers in
// parallel banks. Each 0.28 u sampling footprint stays on its own floor.
function gold(x,y,z){
  const grain=.5+.25*sin(23*x+11*z)+.25*cos(17*z-23*y);
  const plate=.5+.5*cos(8*x-7*z+1.8*sin(4*y));
  let h=.044+.026*grain+.110*plate+.062*ramp(.38,.77,abs(sin(19*y+7*x+3*z)));
  const mirror=chord(x,y,z,goldPlain.center,4);
  if(mirror<1.46){
    const u=4*dot(x,y,z,goldPlain.east),v=4*dot(x,y,z,goldPlain.north);
    const hex=max(abs(u),.5*abs(u)+.8660254*abs(v));
    const sill=.023+.002*grain+.170*ramp(.46,.91,hex);
    h+=(sill-h)*(1-ramp(.97,1.46,mirror));
  }
  const canyon=chord(x,y,z,goldCanyon.center,4);
  if(canyon<1.58){
    const v=4*dot(x,y,z,goldCanyon.north),u=4*dot(x,y,z,goldCanyon.east)+.056*sin(3*v);
    const floor=.216+.005*grain-.168*ramp(.34,.99,abs(v));
    const lip=.348+.024*grain;
    const wall=floor+(lip-floor)*ramp(.334,.70,abs(u));
    h+=(wall-h)*(1-ramp(.91,1.58,canyon));
  }
  const dust=chord(x,y,z,goldDust.center,4);
  if(dust<1.53){
    const u=4*dot(x,y,z,goldDust.east),v=4*dot(x,y,z,goldDust.north);
    const bank=abs(u+.072*sin(4*v));
    const swale=.134+.006*grain+.149*ramp(.34,.85,bank)-.104*ramp(.32,.89,abs(v));
    h+=(swale-h)*(1-ramp(.96,1.53,dust));
  }
  return h;
}

// Three traversable sampling floors. The spurs alternate around the grove,
// the steepest slopes flank the cloudy basin, and two parallel ledges
// run across the cleavage site. Column footprints follow these same ridges.
function diamond(x,y,z){
  const grain=.5+.25*sin(29*x+19*z)+.25*cos(26*z-18*y);
  const ridges=abs(sin(7*x+3*y-5*z)+.32*cos(15*y+4*z));
  let h=.052+.021*grain+.127*ramp(.22,1.28,ridges)+.048*abs(cos(22*z-5*x));
  const forest=chord(x,y,z,grove.center,4);
  if(forest<1.51){
    const u=4*dot(x,y,z,grove.east),v=4*dot(x,y,z,grove.north);
    const spur=max(abs(u),abs(v))+.066*cos(7*(u-v));
    const ridge=.081+.006*grain+(.124+.077*abs(sin(6*(u+v))))*ramp(.40,.87,spur);
    h+=(ridge-h)*(1-ramp(.93,1.51,forest));
  }
  const valley=chord(x,y,z,mist.center,4);
  if(valley<1.66){
    const u=4*dot(x,y,z,mist.east),v=4*dot(x,y,z,mist.north);
    const drift=.032+.017*grain+.250*ramp(.32,.94,abs(u+.054*sin(5*v)))+.044*ramp(.32,.90,abs(v));
    h+=(drift-h)*(1-ramp(.99,1.66,valley));
  }
  const cliff=chord(x,y,z,steps.center,4);
  if(cliff<1.64){
    const u=4*dot(x,y,z,steps.east),v=4*dot(x,y,z,steps.north);
    const across=u+.17*v;
    const terrace=.038+.003*grain+.146*ramp(-.76,-.32,across)+.180*ramp(.32,.76,across);
    h+=(terrace-h)*(1-ramp(.97,1.64,cliff));
  }
  return h;
}

function sample(id,x,y,z,legacy=false) {
  id=workshop.profile(id);
  if(id==='diamond')return diamond(x,y,z);
  if(id==='gold')return gold(x,y,z);
  if(id==='kiln')return kiln(x,y,z);
  if(id==='rime')return rime(x,y,z);
  if(id==='shoal')return shoal(x,y,z);
  if(id==='amber')return amber(x,y,z);
  if(id==='prism')return prism(x,y,z);
  if(id==='dune')return dune(x,y,z);
  if(id==='caldera')return caldera(x,y,z);
  if(id==='brine')return brine(x,y,z);
  return id==='ochre'?ochre(x,y,z,legacy):id==='drift'?drift(x,y,z,legacy):id==='blue'?blue(x,y,z,legacy):0;
}
export function reliefHeight(id,n){
  return sample(id,n[0],n[1],n[2]);
}
// Recreate the exact v0.11 support radius when validating an old anchor.
// New collision and vehicle queries always use reliefHeight above.
export function legacyReliefHeight(id,n){
  return sample(id,n[0],n[1],n[2],true);
}

// Central differences on two orthogonal great circles. The outward normal
// of a radial graph is radial minus its intrinsic slope in each direction.
export function reliefNormal(id,n,out=[]){
  const x=n[0],y=n[1],z=n[2];
  const r=id==='blue'?10:id==='drift'||id==='prism'||id==='brine'?6.5:
    workshop.get(id)?.body.radius??8;
  const step=.001/r,c=1/sqrt(1+step*step),s=c*step;
  const nearPole=abs(y)>.9;
  const l=1/sqrt(nearPole?y*y+x*x:x*x+z*z);
  const ax=nearPole?-y*l:z*l,ay=nearPole?x*l:0,az=nearPole?0:-x*l;
  const bx=y*az-z*ay,by=z*ax-x*az,bz=x*ay-y*ax;
  const scale=1/(2*s*(r+sample(id,x,y,z)));
  const da=scale*(sample(id,c*x+s*ax,c*y+s*ay,c*z+s*az)-sample(id,c*x-s*ax,c*y-s*ay,c*z-s*az));
  const db=scale*(sample(id,c*x+s*bx,c*y+s*by,c*z+s*bz)-sample(id,c*x-s*bx,c*y-s*by,c*z-s*bz));
  const inv=1/sqrt(1+da*da+db*db);
  out[0]=(x-da*ax-db*bx)*inv;
  out[1]=(y-da*ay-db*by)*inv;
  out[2]=(z-da*az-db*bz)*inv;
  return out;
}

// A unit vector in the wrong basin is as unusable as an invalid vector.
// Run only after all of the analytic height fields have been initialized.
for(const {id,kind,normal} of satelliteTerrainSites){
  const h=reliefHeight(id,normal);
  if(!(h>0 && h<=reliefLimit(id)) || terrainKind(id,normal,h)!==kind)
    throw new TypeError('workshop '+id+' / terrain '+kind);
}
