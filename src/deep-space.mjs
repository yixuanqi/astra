import {galaxy as bodies,layoutId} from './catalog.mjs';
import {flightConfig} from './tuning.mjs';

// Survey positions, not massive bodies. Adding them must not alter the
// catalogue, the gravitational field, discovery counts or old contact IDs.
const frozen=Object.freeze;
const stop=(id,name,position)=>frozen({id,name,position:frozen(position)});
export const cruiseStops=frozen([
  stop('stationA','近域测站 A',[0,0,0]),
  stop('stationB','远望测站 B',[0,0,-180]),
  stop('signal','回声源',[1950,-360,-2200])
]);
const source=cruiseStops[2].position;
const object=id=>bodies.find(b=>b.id===id);
const target=(id,name,position,kind,color)=>frozen({id,name,position:frozen([...position]),kind,color});
const local=(id,kind,color)=>target(id,object(id).name,object(id).position,kind,color);
export const skyTargets=frozen([
  target('signal','未知信号',source,'异常','#ffca80'),
  local('cinder','远星','#ff9473'),
  local('frost','远星','#9fbaff'),
  local('gloam','远星','#ff9986'),
  local('veil','星云','#dda2f8'),local('blue','海洋','#65efe6'),local('drift','冰层','#acd2ff')
]);
export const bands=frozen([
  {id:'visible',name:'可见光',color:'#82e6da'},
  {id:'ir',name:'红外',color:'#ffaf76'},
  {id:'radio',name:'射电',color:'#b6afff'}
].map(frozen));
export const periods=frozen({blue:3.1,drift:5.6,signal:7.2});
const profiles={
  signal:[[6,31,93],'可见光下只有微弱的散射背景。','热源很弱，和远星的连续热谱不同。','重复窄脉冲，试着换个位置测向。'],
  cinder:[[52,98,14],'偏红的连续光谱。','热辐射峰偏向长波，疑似冷恒星。','背景起伏缓慢，没有稳定脉冲。'],
  frost:[[97,47,9],'偏蓝的强连续光谱。','热峰向短波偏移。','只有微弱的宽带噪声。'],
  gloam:[[4,100,22],'可见光被尘埃吸收，背景中只有暗带。','连续谱上叠着三处热峰，试用 S4 分离热源。','微弱的连续辐射，没有窄脉冲。'],
  veil:[[22,84,46],'暗尘遮蔽了星云背后的光。','尘带在红外波段变亮，露出两个热峰。','宽带辐射穿过尘带，未见周期。'],
  blue:[[68,55,63],'云层在海面上形成高反差亮带。','云缝中露出温暖的海面。','海面散射呈短周期起伏，可与冰层信号对照。'],
  drift:[[26,49,72],'暗冰只反射了少量星光。','低温冰层下有局部热峰。','冰层回波缓慢起伏，记录节律以供比较。']
};
const validPosition=v=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<1e8);
const validTime=t=>Number.isSafeInteger(t)&&t>=0;
const diff=(a,b)=>a.map((x,i)=>x-b[i]);
const length=p=>Math.hypot(...p);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const unit=p=>{const r=length(p);return r?p.map(x=>x/r):[0,0,-1]};
const peak=(v,c,w)=>Math.exp(-.5*((v-c)/w)**2);
export function snapshot(s){
  if(!s||!validTime(s.tick)||!validPosition(s.position))return null;
  if(bodies.some(b=>b.radius>0&&length(diff(s.position,b.position))<b.radius))return null;
  return frozen({position:frozen([...s.position]),tick:s.tick});
}

// Synthetic channel responses. The same physical position, simulation tick
// and channel always reproduce the spectrum, including after a reload.
export function spectrum(id,band,s){
  const b=skyTargets.find(t=>t.id===id),k=bands.findIndex(v=>v.id===band);
  if(!b||k<0||!validPosition(s?.position)||!validTime(s.tick))return null;
  const delta=diff(b.position,s.position),range=length(delta),direction=unit(delta);
  const model=profiles[id],period=k===2?periods[id]??0:0;
  const phase=s.tick/flightConfig.stepHz;
  const falloff=.24+.76/(1+(range/(b.kind==='远星'?6100:3600))**2);
  const strength=Math.round(model[0][k]*falloff);
  const shift=direction[1]*.045;
  const values=Array.from({length:64},(_,i)=>{
    const x=i/63,noise=.045*(1+Math.sin(1.73*i+direction[0]*9)*Math.cos(5*i+phase*.23));
    let v;
    if(period){
      const a=(phase+12*x-range/400)/period;
      v=peak(a,Math.round(a),id==='signal'?.065:.14);
    }else if(k===2)v=.32+.19*Math.sin(i*.65)+.16*Math.cos(i*2.04);
    else if(k===1&&id==='gloam')v=.27*peak(x,.56,.3)+.54*peak(x,.23+shift,.045)+
      .85*peak(x,.52+shift,.055)+.65*peak(x,.79+shift,.04);
    else if(k===1&&['veil','drift'].includes(id))v=.77*peak(x,.25+shift,.11)+.93*peak(x,.69+shift,.07);
    else{
      const center=id==='cinder'?.72:id==='frost'?.24:.53;
      v=peak(x,center+shift-k*.09,k?.135:.22);
    }
    return Math.min(1,noise+.94*strength*v/100);
  });
  const near=id==='signal'&&band==='radio'&&range<=20;
  return {direction,strength,period,values,hint:near?'近场复测仍为 7.2 秒周期，信号最强处没有可见天体。':model[k+1]};
}
export function bearing(raw,source=cruiseStops[2].position){
  const pose=snapshot(raw);
  if(!pose||length(diff(source,pose.position))<.01)return null;
  return frozen({...pose,direction:frozen(unit(diff(source,pose.position)))});
}

// Closest points on the two forward rays in 3D. Reject parallel bearings,
// short baselines and the false intersection behind either observer.
export function triangulate(first,last,source=cruiseStops[2].position){
  const a=bearing(first,source),b=bearing(last,source);
  if(!a||!b)return null;
  const u=a.direction,v=b.direction,w=diff(b.position,a.position);
  const baseline=length(w),c=dot(u,v),det=1-c*c;
  if(baseline<48||det<1e-6)return null;
  const x=(dot(u,w)-c*dot(v,w))/det,y=c*x-dot(v,w);
  if(x<=0||y<=0)return null;
  const p=u.map((n,i)=>a.position[i]+x*n),q=v.map((n,i)=>b.position[i]+y*n);
  const position=p.map((n,i)=>(n+q[i])/2),error=length(diff(p,q));
  if(!validPosition(position)||error>.01||length(diff(position,source))>.01)return null;
  return frozen({a,b,position:frozen(position),error,baseline,angle:Math.acos(c)*180/Math.PI});
}

// Passive reception only suggests a measurement. It never awards evidence,
// changes the heading or interrupts an active flight.
export function createReceiverAlerts(deep,tell,mobile=false){
  let heard=false,next=0,nearby=false,second=false;
  return s=>{
    if(s.tick<next)return;
    next=s.tick+flightConfig.stepHz/2;
    if(deep.fix){
      if(!nearby&&!deep.visited&&deep.nearby(s)){
        nearby=true;tell(mobile?'进入近场 · 齿轮 → 星图复测射电':'进入回声源近场 · 按 M 在深空星图复测射电');
      }
      return;
    }
    const first=deep.bearings[0];
    if(first){
      if(!second&&triangulate(first,s)){
        second=true;tell(mobile?'基线已拉开 · 齿轮 → 星图记录第二站':'已拉开测向基线 · 按 M 在深空星图记录第二站');
      }
    }else if(!heard&&!deep.has('signal','radio')&&length(s.position)>60&&length(s.velocity)>4){
      heard=true;tell(mobile?'收到重复脉冲 · 齿轮 → 星图':'收到重复脉冲 · 按 M 打开深空星图');
    }
  };
}

export function createDeepSpace({installed,record,read,write,archive,changed,prefix,refresh,retire,observable=()=>true}){
  const root=prefix+'deep:'+layoutId+':',scans=new Map();
  let first=null,close=null,hypothesis=false,selected='',cached=null;
  const fix=()=>record('P3')??null;
  const bearings=()=>!installed('P3')?[]:fix()?[fix().a,fix().b]:first?[first]:[];
  const collected=(id,band)=>scans.has(id+':'+band)&&(band==='visible'||installed('S3'));
  const ready=()=>!!fix()&&collected('blue','radio')&&collected('drift','radio');
  const near=r=>!!snapshot(r)&&length(diff(r.position,source))<=20;
  const nearby=s=>!!fix()&&!s?.recoveryFailed&&near(s);
  const response=(ok,message,points=0)=>({ok,message,points});
  const update=()=>{cached=null;changed()};
  function restore(reset=false){
    if(reset){
      scans.clear();first=close=null;hypothesis=false;update();
    }
    for(const target of skyTargets)for(const band of bands){
      const k=target.id+':'+band.id;
      if(scans.has(k))continue;
      const sample=read(root+k,r=>!!snapshot(r));
      if(sample){scans.set(k,snapshot(sample));update()}
    }
    const wasFirst=first,wasClose=close,wasSolved=hypothesis;
    if(!first)first=bearing(read(root+'bearing',r=>!!bearing(r)));
    if(!close)close=snapshot(read(root+'near',near));
    if(!hypothesis)hypothesis=read(root+'case',v=>v==='remote')==='remote';
    if(first!==wasFirst||close!==wasClose||hypothesis!==wasSolved)update();
  }
  // A verdict whose evidence has gone missing must not become true just by
  // filling the gap. Do this only at a player's repair, never during replay.
  function retireOrphans(){
    if(hypothesis&&!ready()){retire(root+'case');hypothesis=false;update()}
    if(close&&!fix()){retire(root+'near');close=null;update()}
  }
  function trace(id,sample,local=false){
    if(!sample||!installed('S3'))return null;
    const {strength,period,values}=spectrum(id,'radio',sample);
    return frozen({id,band:'radio',...sample,strength,period,values:frozen(values),
      ...(local?{distance:length(diff(sample.position,source))}:{})});
  }
  // Only replay the original poses when the dossier is requested and the
  // underlying evidence has changed. Flight and passive alerts need no plots.
  function caseFile(){
    const hasS3=installed('S3'),hasP3=installed('P3'),multispectral=!!record('S3');
    if(cached&&cached.fix===fix()&&cached.hasS3===hasS3&&cached.hasP3===hasP3&&
        cached.multispectral===multispectral)return cached;
    const traces=frozen(Object.fromEntries(['signal','blue','drift'].map(id=>[id,trace(id,scans.get(id+':radio'))])));
    const infrared=collected('signal','ir'),stations=frozen(bearings());
    const present={S3:hasS3,ir:infrared,signal:traces.signal,P3:hasP3,
      first:stations[0],second:stations[1],blue:traces.blue,drift:traces.drift};
    const missing=frozen(Object.keys(present).filter(k=>!present[k]));
    const near=fix()?trace('signal',close,true):null;
    cached=frozen({traces,near,fix:fix(),bearings:stations,missing,ready:ready(),
      solved:ready()&&hypothesis,visited:!!near,infrared,hasS3,hasP3,multispectral});
    return cached;
  }
  function measurement(tech,r){
    if(r?.id!=='space'||!validTime(r.tick))return null;
    if(tech==='S3'){
      const ir=scans.get('signal:ir'),radio=scans.get('signal:radio');
      if(!ir||!radio)return null;
      return {tech,id:'space',tick:r.tick,infrared:spectrum('signal','ir',ir).strength,radio:spectrum('signal','radio',radio).strength};
    }
    if(tech==='P3'){
      const result=triangulate(first,r.b);
      if(!result||r.tick!==result.b.tick)return null;
      // Older records may omit the duplicate first station. If supplied,
      // it must agree with the independent log, even after a clock reset.
      if(r.a!==undefined&&(!snapshot(r.a)||r.a.tick!==first.tick||
          r.a.position.some((n,i)=>n!==first.position[i])))return null;
      return {tech,id:'space',tick:r.tick,...result};
    }
    return null;
  }
  function observe(id,band,s){
    refresh();
    if(!observable(id))return response(false,'当前设备尚未探测到这处信号');
    const pose=snapshot(s),signal=pose&&spectrum(id,band,pose);
    if(!signal||s.recoveryFailed)return response(false,'接收器未就绪');
    if(band!=='visible'&&!installed('S3'))return response(false,'请先在科研舱安装 S3 多谱成像');
    const key=id+':'+band;
    const repeat=scans.has(key);
    const measuring=id==='signal'&&band!=='visible'&&!record('S3');
    if((measuring&&(!repeat||scans.has('signal:ir')&&scans.has('signal:radio')))||
        (!repeat&&band==='radio'&&(id==='blue'||id==='drift')))retireOrphans();
    if(!repeat){scans.set(key,pose);write(root+key,pose);update()}
    const sample=id==='signal'&&band==='radio'&&nearby(s);
    if(sample&&!close){close=pose;write(root+'near',pose);update()}
    let points=0,completed=false;
    if(measuring){
      const r=measurement('S3',{id:'space',tick:s.tick});
      // Repair can re-enable an existing, funded P3 in the same save.
      if(r){points=archive(r);completed=true;refresh()}
    }
    const note=sample?'近场复测已归档 · 按 K 查看科学档案':completed?'波段差异图已归档 · 按 K 查看深空研究':
      (repeat?'已有记录':'已记录')+(signal.period?' · 周期 '+signal.period.toFixed(1)+' 秒':' · 相对强度 '+signal.strength);
    return response(true,note,points);
  }
  function locate(s){
    refresh();
    if(!installed('P3'))return response(false,'请先安装 P3 双站测向');
    if(fix())return response(true,'已定位 · 可标记回声源');
    if(s?.landed||s?.sliding||s?.warning||s?.recoveryFailed)return response(false,'请在安全的太空航段测向');
    const station=bearing(s);
    if(!station)return response(false,'当前位置无法测向');
    if(!first){
      retireOrphans();
      first=station;write(root+'bearing',snapshot(first));update();
      refresh();
      if(fix())return response(true,'首站与原测向记录一致，双站交点已恢复');
      return response(true,'第一站已记录 · 横向飞离至少 48 u 后再测');
    }
    const r=measurement('P3',{id:'space',tick:s.tick,b:station});
    if(!r)return response(false,length(diff(first.position,s.position))<48?
      '基线不足 48 u · 飞远后再测':'两条测向线过于接近 · 请侧向飞行');
    retireOrphans();
    const points=archive(r);
    return response(true,'双站已定位 · 可前往回声源或在 K 对照冰海信号',points);
  }
  function verify(id){
    refresh();
    if(!ready())return response(false,'还需双站定位与冰、海两份射电记录');
    if(id==='ice'||id==='ocean'){
      const period=id==='ice'?periods.drift:periods.blue;
      return response(false,(id==='ice'?'冰层':'海洋')+'背景周期为 '+period+' 秒，与信号的 '+periods.signal+
        ' 秒不符。双站交点也在这处背景之外。');
    }
    if(id!=='remote')return response(false,'请先选择一种解释');
    if(!hypothesis){hypothesis=true;write(root+'case','remote');update()}
    return response(true,'方位和节律均指向独立的远处信号，成因尚不明确。');
  }
  return {restore,measurement,preview:spectrum,observe,locate,verify,has:collected,nearby,retireOrphans,
    get caseFile(){return caseFile()},
    get bearings(){return bearings()},
    get fix(){return fix()},
    get solved(){return ready()&&hypothesis},
    get visited(){return !!(fix()&&close)},
    get destinations(){return fix()?cruiseStops:cruiseStops.slice(0,2)},
    get target(){return selected},
    select(id){
      if(id==='signal')refresh();
      if(id!==''&&!this.destinations.some(d=>d.id===id))return false;
      if(id===selected)return true;
      selected=id;changed();return true;
    }
  };
}
