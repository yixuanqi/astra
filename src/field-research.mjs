import {legacyRewards} from './workshop.mjs';
import {flightGalaxy,gloamPlanets,workshop} from './catalog.mjs';
import {section,siteAt} from './field-guide.mjs';
import {terrainSites,allTerrainSites,reliefHeight,reliefNormal} from './relief.mjs';

// Keep keys independent of translated names and of the order in the landing picker.
export const pairReward=legacyRewards.pair;
export const siteRadius=.28;
function branch(id,world,code,parent,name,result,benefit,resources){
  const sites=terrainSites.filter(s=>s.id===id).map(s=>Object.freeze({
    ...s,key:id+':'+s.kind,code,resource:resources[s.kind]
  }));
  return Object.freeze({id,world,code,parent,name,result,benefit,sites:Object.freeze(sites)});
}
export const branches=Object.freeze([
  branch('blue','沧蓝星','B2','B1','礁岸分析','岸线测线',
    '沿车头方向测出剖面上的陆地占比和最近岸线。',{2:'海蚀玄武岩',3:'珊瑚砂',4:'石英砂'}),
  branch('drift','静夜流浪星','S2','S1','冰坡测绘','冰坡测线',
    '测出前方最陡冰坡及横跨低谷的落差。',{2:'压实冰芯',3:'裂隙霜晶',4:'层状冰芯'}),
  branch('ochre','赭岩星','M2','M1','岩层勘探','岩壁测线',
    '区分前方上升和下降幅度，测出最陡岩壁。',{2:'层状砂岩',3:'火山玻璃',4:'冲击角砾岩'}),
]);
export const fieldSites=Object.freeze(branches.flatMap(b=>b.sites));
// Remote specimens pair with a local section, without counting as an
// instrument measurement on any of the three original study worlds.
const resources={
  amber:{2:'琥珀砂',3:'蜂巢砂岩',4:'透明石盐'},
  prism:{2:'银辉霜粒',3:'六棱晶簇',4:'深井蓝冰'},
  dune:{2:'赤铁细砂',3:'风磨砾石',4:'条纹砂岩'},
  caldera:{2:'黑曜岩',3:'多孔浮岩',4:'柱状玄武岩'},
  brine:{2:'青盐晶',3:'层纹石膏',4:'高盐卤浆'},
};
const sitesFor=ids=>Object.freeze(allTerrainSites.filter(s=>ids.includes(s.id))
  .map(s=>Object.freeze({...s,key:s.id+':'+s.kind,code:'',resource:workshop.get(s.id)?.regions[s.kind].resource??resources[s.id][s.kind]})));
// Only the original six specimens are part of the twin-world workshop.
export const remoteFieldSites=sitesFor(['amber','prism']);
export const gloamFieldSites=sitesFor(gloamPlanets);
export const satelliteFieldSites=sitesFor(workshop.bodies.map(b=>b.id));
export const allFieldSites=Object.freeze([...fieldSites,...remoteFieldSites,...gloamFieldSites,...satelliteFieldSites]);
const byLocation=new Map(allFieldSites.map(s=>[s.normal,s]));
const validNormal=n=>Array.isArray(n)&&n.length===3&&n.every(Number.isFinite)&&Math.abs(Math.hypot(...n)-1)<1e-6;
export function fieldSite(id,normal){
  if(!validNormal(normal))return null;
  const s=siteAt(id,normal,siteRadius);
  if(!s||id==='blue'&&reliefHeight(id,normal)<=0)return null;
  return byLocation.get(s.normal);
}

export function fieldSample(r){
  if(!Number.isSafeInteger(r?.tick)||r.tick<0)return null;
  const site=fieldSite(r.id,r.normal);
  if(!site)return null;
  return {site,sample:Object.freeze({id:r.id,normal:Object.freeze([...r.normal]),tick:r.tick})};
}
export function fieldSection(r){
  const site=fieldSite(r?.id,r?.normal);
  if(!site)return null;
  const line=section(r);
  if(!line)return null;
  Object.freeze(line.normal);Object.freeze(line.forward);Object.freeze(line.profile);
  return {site,section:Object.freeze(line)};
}

// Profile distances are arc lengths on the reference sphere, not screen pixels.
function reading(line){
  const {id,profile,h,low,high}=line;
  const mid=(profile.length-1)/2,step=1.2/mid;
  if(id==='blue'){
    const land=profile.filter(v=>v>0).length;
    for(let i=1;i<=mid;i++){
      for(const sign of [1,-1])if(profile[mid+sign*i]===0)
        return '陆地 '+Math.round(100*land/profile.length)+'% · 最近岸线在'+(sign>0?'前':'后')+'方约 '+(i*step).toFixed(2)+' u';
    }
    return '陆地 100% · 前后 1.2 u 内未见岸线';
  }
  let slope=0,up=0,down=0;
  for(let i=mid+1;i<profile.length;i++){
    const rise=profile[i]-profile[i-1];
    slope=Math.max(slope,Math.abs(rise)/step);
    up=Math.max(up,profile[i]-h);
    down=Math.max(down,h-profile[i]);
  }
  const grade='前方最陡 '+Math.round(Math.atan(slope)*180/Math.PI)+'°';
  if(id==='drift')return grade+' · 冰面高差 '+(high-low).toFixed(3)+' u';
  const offset=(v,sign)=>(v<.0005?'':sign)+v.toFixed(3);
  return grade+' · 最高 '+offset(up,'+')+' / 最低 '+offset(down,'−')+' u';
}
export function fieldMeasurement(tech,r){
  const data=fieldSection(r);
  if(!data||!tech||data.site.code!==tech)return null;
  return analyzeField(data,r.tick);
}
export function analyzeField({site,section},tick){
  return {tech:site.code,id:site.id,tick,site:site.key,section,reading:reading(section)};
}

// The landing preview samples the centre and concentric rings once per site.
// This information never feeds into guidance, physics or landing permission.
const forecasts=new Map();
export function siteForecast(site){
  if(forecasts.has(site))return forecasts.get(site);
  const {id,normal:n}=site,r=flightGalaxy.find(b=>b.id===id).radius;
  const l=Math.hypot(n[0],n[2]),a=[n[2]/l,0,-n[0]/l];
  const b=[n[1]*a[2],l,-n[1]*a[0]];
  let low=Infinity,high=-Infinity,maxSlope=0;
  for(let k=0;k<=7;k++){
    const count=k?8*k:1,angle=k*siteRadius/(7*r);
    for(let i=0;i<count;i++){
      const t=i*Math.PI*2/count;
      const p=n.map((v,j)=>v*Math.cos(angle)+(a[j]*Math.cos(t)+b[j]*Math.sin(t))*Math.sin(angle));
      const h=reliefHeight(id,p),g=reliefNormal(id,p);
      low=Math.min(low,h);high=Math.max(high,h);
      maxSlope=Math.max(maxSlope,Math.acos(Math.min(1,g[0]*p[0]+g[1]*p[1]+g[2]*p[2]))*180/Math.PI);
    }
  }
  const result=Object.freeze({low,high,maxSlope});
  forecasts.set(site,result);
  return result;
}
