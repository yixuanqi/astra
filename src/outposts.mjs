import {flightGalaxy as galaxy,flightSystems as systems,layoutId} from './catalog.mjs';
import {flightConfig} from './tuning.mjs';
import {allFieldSites,fieldSite} from './field-research.mjs';
import {groundDistance} from './field-guide.mjs';
import {reliefHeight} from './relief.mjs';

export const outpostKey='astra:outposts:1:'+layoutId;
export const studyReward=8;
export const stationRules=Object.freeze({
  period:20,capacity:6,lot:2,limit:6,upgradeCost:2,studyCost:1
});
const {period,capacity,lot,limit,upgradeCost,studyCost}=stationRules;
const hz=flightConfig.stepHz,cycle=period*hz;
const ports=new Map(systems.map(s=>[s.id,s]));
const bodies=new Map(galaxy.map(b=>[b.id,b]));
// Legacy layouts can omit a planet entirely. Never invent an address
// for a landmark outside the active flight catalog.
const sites=new Map(allFieldSites.filter(site=>bodies.has(site.id)).map(site=>{
  const body=bodies.get(site.id),system=body.system??'home';
  return [site.key,{...site,system,systemName:ports.get(system).name,world:body.name}];
}));
const ticks=n=>Number.isSafeInteger(n)&&n>=0;
const result=(ok,message)=>({ok,message});
const different=(a,b)=>a&&b&&a.system!==b.system;
const validAnchor=(site,n)=>Array.isArray(n)&&n.length===3&&n.every(Number.isFinite)&&
  Math.abs(Math.hypot(...n)-1)<1e-6&&groundDistance(site.id,n,site.normal)<=.51&&
  (site.id!=='blue'||reliefHeight(site.id,n)>0);
function duration(from,to){
  const a=sites.get(from),b=sites.get(to);
  if(!different(a,b))return 0;
  const p=ports.get(a.system).position,q=ports.get(b.system).position;
  return 8+Math.ceil(Math.hypot(...p.map((x,i)=>x-q[i]))/380);
}

function empty(){
  return {now:0,stations:[],byKey:new Map(),shipments:[],events:[],points:0};
}
const cargo=(p,from)=>p.imports.find(item=>item.from===from);
const flight=(s,from)=>s.shipments.find(f=>f.from===from);
function canSend(s,a,b){
  if(!different(a,b))return '请选择另一星系的科研站';
  if(flight(s,a.key))return '本站已有一艘补给船在途';
  if(a.stock<lot)return '本站需要 '+lot+' 份自产资源';
  if((cargo(b,a.key)?.quantity??0)+lot>limit)return '目的站没有足够的接收空间';
  return '';
}

// Production is measured in fixed flight ticks, including when the rover is
// deployed. A full bin stops work. There is no wall clock or offline accrual.
function elapse(s,dt){
  s.now+=dt;
  for(const a of s.stations){
    if(a.stock===a.capacity)continue;
    const work=a.work+dt*a.level;
    a.stock=Math.min(a.capacity,a.stock+Math.floor(work/cycle));
    a.work=a.stock===a.capacity?0:work%cycle;
    a.progress=a.work/cycle;
  }
  let delivered=0;
  for(let i=s.shipments.length-1;i>=0;i--){
    const f=s.shipments[i];
    f.remaining=(f.arrival-s.now)/hz;
    if(f.remaining>0)continue;
    const b=s.byKey.get(f.to),item=cargo(b,f.from);
    if(item)item.quantity+=lot;
    else b.imports.push({from:f.from,quantity:lot});
    s.shipments.splice(i,1);
    delivered++;
  }
  return delivered;
}

// Only successful operations become evidence. Restore by replaying at their
// original ticks, never trusting a persisted balance, timer, yield or reward.
function apply(s,op,key,arg,field){
  const a=s.byKey.get(key),b=s.byKey.get(arg),site=sites.get(key);
  if(!site)return result(false,'请选择已调查的地标');
  let message;
  if(op==='build'){
    if(a)return result(false,'这处地标已有科研站');
    if(!field(key).paired||!validAnchor(site,arg))return result(false,'需要已配对的资源、剖面和稳固地面');
    const post={...site,anchor:[...arg],level:1,stock:0,capacity,work:0,progress:0,period,
      imports:[],route:'',upgradedFrom:'',studiedFrom:'',studied:false};
    s.stations.push(post);s.byKey.set(key,post);
    message=site.name+'科研站已部署，返回游戏后自动开采';
  }else if(!a||!different(a,b)){
    return result(false,'需要两个不同星系的科研站');
  }else if(op==='send'){
    const reason=canSend(s,a,b);
    if(reason)return result(false,reason);
    const seconds=duration(key,arg);
    a.stock-=lot;
    s.shipments.push({from:key,to:arg,remaining:seconds,duration:seconds,arrival:s.now+seconds*hz});
    message='已发出 '+a.resource+' × '+lot+'，预计 '+seconds+' 秒抵达';
  }else if(op==='upgrade'||op==='study'){
    const upgrade=op==='upgrade',cost=upgrade?upgradeCost:studyCost;
    if(upgrade?a.level===2:a.studied)return result(false,upgrade?'科研站已升至二级':'本站已完成联合研究');
    const item=cargo(a,arg);
    if(!item?.quantity||a.stock<cost)return result(false,'需要本站资源 × '+cost+' 和外来资源 × 1');
    a.stock-=cost;
    item.quantity--;
    if(!item.quantity)a.imports.splice(a.imports.indexOf(item),1);
    if(upgrade){
      a.upgradedFrom=arg;a.level=2;a.capacity=capacity*2;a.period=period/2;
      message='科研站已升至二级 · 产能与仓容翻倍';
    }else{
      a.studiedFrom=arg;a.studied=true;s.points+=studyReward;
      message='联合研究已存入科学档案 · +'+studyReward+' TP';
    }
  }else return result(false,'无法执行该操作');
  s.events.push([s.now,op,key,op==='build'?[...arg]:arg]);
  return result(true,message);
}
function launchReady(s,field){
  let sent=0;
  for(const a of s.stations)if(a.route&&a.stock>=lot&&
    apply(s,'send',a.key,a.route,field).ok)sent++;
  return sent;
}
function advance(s,dt,field){
  let arrived=0,sent=0;
  // Split long frames at each arrival and automatic departure. This keeps
  // the same transfer history at different refresh rates and in replays.
  while(dt>0){
    let span=dt;
    for(const f of s.shipments)span=Math.min(span,f.arrival-s.now);
    for(const a of s.stations){
      if(!a.route||a.stock>=lot||flight(s,a.key))continue;
      span=Math.min(span,Math.ceil(((lot-a.stock)*cycle-a.work)/a.level));
    }
    arrived+=elapse(s,span);dt-=span;
    sent+=launchReady(s,field);
  }
  return {arrived,sent};
}
function encode(s,rev){
  return {rev,now:s.now,events:s.events,links:s.stations.filter(a=>a.route).map(a=>[a.key,a.route])};
}
function replay(raw,field){
  const s=empty();
  // Each site has only two irreversible uses of an import. At most four
  // lots can be sent per ordered pair, even on an indefinitely active link.
  if(!raw||!ticks(raw.now)||raw.now>1e12||!ticks(raw.rev)||!Array.isArray(raw.events)||
    raw.events.length>sites.size*(3+4*sites.size)||!Array.isArray(raw.links)||raw.links.length>sites.size)return null;
  for(const row of raw.events){
    if(!Array.isArray(row)||row.length!==4)return null;
    const [at,op,key,arg]=row;
    if(!ticks(at)||at<s.now||at>raw.now)return null;
    elapse(s,at-s.now);
    if(!apply(s,op,key,arg,field).ok)return null;
  }
  elapse(s,raw.now-s.now);
  for(const pair of raw.links){
    if(!Array.isArray(pair)||pair.length!==2)return null;
    const a=s.byKey.get(pair[0]),b=s.byKey.get(pair[1]);
    if(!different(a,b)||a.route)return null;
    a.route=b.key;
  }
  return s;
}

export function createOutposts({field,storage=()=>localStorage,locks=globalThis.navigator?.locks,
  changed=()=>{},refreshFields=()=>{}}){
  let s=empty(),persistent=true,rev=0,revision=0,dirty=false,readLast=null;
  let ship=null,vehicle=()=>null,anchorAt;
  function connect(state,rover,place){ship=state;vehicle=rover;anchorAt=place}
  function location(){
    const car=vehicle(),body=bodies.get(ship?.landed);
    if(!body||ship.recoveryFailed||ship.sliding||car&&(car.phase!=='drive'||car.dive||car.id!==body.id))return;
    const rel=ship.position.map((x,i)=>x-body.position[i]),length=Math.hypot(...rel);
    const home=rel.map(v=>v/length),n=car?.normal??home;
    const site=fieldSite(body.id,n);
    if(!site)return;
    const away=!!car&&groundDistance(body.id,home,n)>.11;
    return {site:sites.get(site.key),body,home:away?n:home,forward:away?car.forward:car?.bay??ship.forward,away};
  }
  function hint(here){
    if(!ship?.landed)return '请先着陆，驾驶探测车到一处地标。';
    if(!here)return '请在地标附近停车。按 L 查看地标，潜航时请先上浮。';
    const {key,resource}=here.site;
    if(s.byKey.has(key))return '本站已部署';
    const {sample,section}=field(key);
    if(!sample&&!section)return '放车后按住 F 采集'+resource+'，再按 N 测地形。';
    if(!sample)return '驾驶探测车在此按住 F 两秒采集'+resource+'。';
    if(!section)return '驾驶探测车在此按 N 记录地形剖面。';
    return '';
  }
  function restore(){
    if(!persistent)return;
    let text;
    try{
      text=storage().getItem(outpostKey);
      if(!text||text===readLast)return;
      const raw=JSON.parse(text);
      if(ticks(raw?.rev)&&raw.rev<rev)return;
      refreshFields();
      const next=replay(raw,field);
      if(!next)throw Error('invalid station history');
      // A second tab may have committed a transfer since the last frame.
      // Adopt that transaction, advancing only the unshared time interval.
      const extra=Math.max(0,s.now-next.now);
      s=next;rev=raw.rev;readLast=text;dirty=extra>0;
      if(extra)advance(s,extra,field);
      revision++;changed();
    }catch{
      if(text)try{storage().setItem(outpostKey+':damaged',text)}catch{}
      persistent=false;
    }
  }
  function flush(){
    if(!dirty||!persistent)return;
    restore();
    if(!dirty||!persistent)return;
    try{
      const next=JSON.stringify(encode(s,rev+1));
      storage().setItem(outpostKey,next);
      readLast=next;rev++;dirty=false;
    }catch{persistent=false}
  }
  function command(action){
    const run=()=>{
      restore();
      const outcome=action();
      if(outcome.ok){
        launchReady(s,field);dirty=true;revision++;changed();flush();
      }
      return outcome;
    };
    return (async()=>{
      if(locks?.request){
        try{return await locks.request(outpostKey,run)}
        catch(e){if(e.name!=='SecurityError')throw e}
      }
      return run();
    })();
  }
  return {connect,restore,flush,duration,
    get revision(){return revision},get persistent(){return persistent},
    get stations(){return s.stations},get shipments(){return s.shipments},get points(){return s.points},
    get here(){return location()?.site.key??''},
    get buildSite(){
      const site=location()?.site;
      return site?{...site,sample:!!field(site.key).sample,section:!!field(site.key).section}:null;
    },
    get buildHint(){return hint(location())},
    step(dt){
      if(!s.stations.length||!ticks(dt)||!dt)return 0;
      const {arrived,sent}=advance(s,dt,field);
      dirty=true;
      if(arrived||sent){revision++;flush()}
      return arrived;
    },
    build(){
      const key=location()?.site.key;
      return command(()=>{
        const here=location(),reason=hint(here);
        if(reason)return result(false,reason);
        if(here.site.key!==key)return result(false,'当前位置已改变');
        const anchor=anchorAt(here.body,here.home,here.forward,here.away);
        return apply(s,'build',key,anchor,field);
      });
    },
    send:(from,to)=>command(()=>apply(s,'send',from,to,field)),
    link:(from,to)=>command(()=>{
      const a=s.byKey.get(from),b=s.byKey.get(to);
      if(!a||to!==''&&!different(a,b))return result(false,'请选择另一星系的科研站');
      if(a.route===to)return result(false,to?'该航线已启用':'尚未启用自动补给');
      a.route=to;
      return result(true,to?'自动补给已开启 · 每船运送 '+lot+' 份':'自动补给已关闭，在途补给船将继续飞行');
    }),
    upgrade:(key,from)=>command(()=>apply(s,'upgrade',key,from,field)),
    study:(key,from)=>command(()=>apply(s,'study',key,from,field))
  };
}
