import {createPhotometry} from './galactic-survey.mjs';
import {flightGalaxy as galaxy,flightSystems as systems,layoutId,systemAt,localTargets} from './catalog.mjs';
import {arrivalLog} from './arrivals.mjs';
import {bearing,triangulate,snapshot} from './deep-space.mjs';
import {allFieldSites} from './field-research.mjs';

export const stageNames=Object.freeze({
  hidden:'未探测',anomaly:'异常信号',candidate:'候选天体',located:'已定位',surveyed:'已调查'
});
const remote=systems.slice(1);
const hosts=new Map(remote.flatMap(s=>[s.id,...localTargets(s)].map(id=>[id,s])));
const catalog=new Map(galaxy.map(b=>[b.id,b]));
const host=id=>hosts.get(id);
const body=id=>catalog.get(id);
const star=body('frost');
const result=(ok,message,points=0)=>({ok,message,points});
export const independentReward=8;

// The catalogue remains physical. Only the chart and the navigation computer
// consume this model. Rebuild every stage from evidence, never from a saved
// level, a UI selection, or a stored balance.
export function createSurvey({discovery,field,deep,has,record,read,write,archive,storage,prefix,changed}){
  const arrivals=arrivalLog(storage),encounters=new Map();
  const root=prefix+'survey:'+layoutId+':';
  const light=createPhotometry({root,read,write,changed,has});
  let first=null;
  const info=id=>discovery.info?.(id)??{};
  const pairedEvidence=id=>!body(id)?.generated&&allFieldSites.some(s=>s.id===id&&(field(s.key).sample||field(s.key).section));
  const studied=id=>info(id).scanned||info(id).landed||info(id).samples>0||pairedEvidence(id);
  const visited=s=>encounters.has(s.id)||arrivals.has(s.id)||info(s.id).seen||
    localTargets(s).some(id=>info(id).seen||pairedEvidence(id));
  const independent=id=>encounters.get(host(id)?.id)?.independent===true;
  const fix=id=>id==='frost'?record('P3:frost')??null:null;
  const imaged=id=>!!record('S4:'+id);
  function resolved(id){
    const s=host(id);
    if(s?.generated)return visited(s)||(has('S4')&&light.solved(s.id));
    return !!s&&(visited(s)||imaged(id===s.id?s.planet:id));
  }
  const surveyed=s=>studied(s.id)||localTargets(s).some(studied);
  function status(id){
    const s=host(id);
    if(!s)return id==='home'?'located':!body(id)?'hidden':studied(id)?'surveyed':'located';
    if(id!==s.id){
      if(studied(id))return 'surveyed';
      if(resolved(id))return 'located';
      return known(s.id)?'candidate':'hidden';
    }
    if(surveyed(s))return 'surveyed';
    if(visited(s)||fix(id))return 'located';
    if(s.generated){
      if(!light.detectable(s))return 'hidden';
      return light.solved(id)?'located':light.spectrum(id)?'candidate':'anomaly';
    }
    const ir=deep.has(id,'ir'),visible=deep.has(id,'visible');
    if(id==='gloam'){
      if(!has('S4'))return 'hidden';
      return imaged(s.planet)?'located':ir?'candidate':'anomaly';
    }
    if(id==='cinder')return ir&&visible?'located':ir||visible?'candidate':'anomaly';
    if(ir)return 'candidate';
    // A v0.14–16 optical record remains available even without S3.
    return has('S3')||visible?'anomaly':'hidden';
  }
  function known(id){return ['located','surveyed'].includes(status(id))}
  function label(id){
    const s=host(id),stage=status(id);
    if(!s)return id==='home'?systems[0].name:discovery.name?.(id)??'';
    if(stage==='hidden')return '未探测';
    if(s.generated&&stage==='anomaly')return '未识别星光';
    if(s.generated&&stage==='candidate')return id===s.id?'候选恒星':body(id)?.satellite?'候选伴体':'候选行星';
    if(id==='gloam'&&stage==='anomaly')return '暗尘带';
    if(id==='gloam'&&stage==='candidate')return '复合热源';
    if(stage==='anomaly')return s.id==='cinder'?'微弱光斑':'微弱蓝光';
    if(stage==='candidate')return id===s.planet?'候选行星':id==='cinder'?'长波候选星':'短波候选星';
    return s.id===id?s.name:body(id).name;
  }
  function hint(id){
    const s=host(id);
    if(!s)return '';
    if(s.generated){
      const stage=status(id);
      if(stage==='hidden')return '提升探测设备灵敏度，寻找更远的信号。';
      if(stage==='anomaly')return '采集蓝、绿、红和近红外四个波段的星光。';
      if(stage==='candidate'&&id===s.id)return '拟合光谱以确定恒星温度和距离。';
      if(!resolved(id))return '飞抵星系或安装 S4 后可分辨行星。';
      if(localTargets(s).length>s.planets.length)return '按 O 选择巨行星环绕或卫星着陆。抵达后按 M 可预览地标。';
      return '抵达后按 O 选择环绕，按 B 对准并按住 F 扫描。';
    }
    if(s.id==='gloam'){
      if(known(s.id)){
        const count=s.planets.filter(studied).length;
        return '行星调查 '+count+' / '+s.planets.length+' · '+(count===s.planets.length?'调查资料已归档':'抵达后按 O 选择行星与地标。');
      }
      if(!has('S4'))return '在深空研究中安装 S4 红外望远镜。';
      return deep.has(id,'ir')?'用 S4 穿透尘埃，分离重叠的热源。':'切换到红外，记录尘埃深处的热辐射。';
    }
    if(known(s.id)){
      if(resolved(s.planet))return label(s.planet)+' · '+(studied(s.planet)?'调查资料已归档':'靠近后按住 F 扫描');
      return '航线已定位。抵达后可识别行星，也可用 S4 提前分辨。';
    }
    if(id==='cinder'&&!deep.has(id,'visible'))return '记录可见光，分离背景中的微弱光斑。';
    if(!has('S3'))return '按 K，先安装 S1，再到深空研究安装 S3 多谱成像。';
    if(!deep.has(s.id,'ir'))return '在深空星图切换到红外，记录这处信号。';
    if(!has('P3'))return '给「未知信号」记录红外与射电，再按 K 安装 P3 双站测向。';
    return first?'横向飞离首站至少 48 u，再对该候选星做第二站测向。':'在安全的太空航段对这颗候选星做首站测向。';
  }
  function restore(){
    arrivals.restore();
    light.restore();
    for(const s of remote){
      if(encounters.has(s.id))continue;
      const data=read(root+'entry:'+s.id,r=>Array.isArray(r?.position)&&r.position.length===3&&
        r.position.every(Number.isFinite)&&systemAt(r.position)===s&&typeof r.independent==='boolean');
      if(data){encounters.set(s.id,data);changed()}
    }
    if(!first)first=bearing(read(root+'first',r=>!!bearing(r,star.position)),star.position);
  }
  function sample(position){
    const s=systemAt(position);
    if(s.id==='home')return '';
    let found='';
    if(!encounters.has(s.id)&&!arrivals.has(s.id)){
      restore();
      if(!encounters.has(s.id)&&!arrivals.has(s.id)){
        const entry={position:[...position],independent:!known(s.id)};
        encounters.set(s.id,entry);write(root+'entry:'+s.id,entry);changed();
        found=s.id;
      }
    }
    const arrival=arrivals.sample(position);
    return found||arrival;
  }
  function measurement(tech,r){
    if(!Number.isSafeInteger(r?.tick)||r.tick<0)return null;
    if(tech==='P3'&&r.id==='frost'){
      const solution=triangulate(first,r.b,star.position);
      if(!solution||r.tick!==solution.b.tick)return null;
      return {tech,id:r.id,tick:r.tick,...solution};
    }
    const system=host(r.id),pose=snapshot(r);
    if(tech!=='S4'||!system||system.generated||!system.planets.includes(r.id)||!pose)return null;
    const dir=id=>bearing(pose,body(id).position)?.direction;
    const a=dir(system.id),b=dir(r.id);
    if(!a||!b)return null;
    const angle=Math.acos(Math.max(-1,Math.min(1,a.reduce((sum,x,i)=>sum+x*b[i],0))))*180/Math.PI;
    if(angle<.01)return null;
    // Position angle of the companion in the tangent plane at the star.
    const az=Math.atan2(a[0],-a[2]),el=Math.asin(Math.max(-1,Math.min(1,a[1])));
    const east=b[0]*Math.cos(az)+b[2]*Math.sin(az);
    const north=b[1]*Math.cos(el)+(b[2]*Math.cos(az)-b[0]*Math.sin(az))*Math.sin(el);
    return {tech,id:r.id,...pose,angle,orientation:Math.atan2(north,east),
      distance:Math.hypot(...body(r.id).position.map((x,i)=>x-pose.position[i]))};
  }
  function locate(id,s){
    if(id!=='frost'||!has('P3')||!deep.has(id,'ir'))return result(false,'需要 P3 和候选星的红外记录');
    restore();
    if(fix(id))return result(true,'已定位 · 可规划航线');
    const station=bearing(s,star.position);
    if(!station||s.landed||s.sliding||s.warning||s.recoveryFailed)return result(false,'请在安全的太空航段测向');
    if(!first){
      first=station;write(root+'first',snapshot(first));changed();
      return result(true,'首站已记录 · 横向飞离至少 48 u 后再测');
    }
    const data=measurement('P3',{id,tick:s.tick,b:station});
    if(!data)return result(false,'基线不足 48 u 或测向线接近平行，请向侧方移动');
    return result(true,'霜白星系已定位 · 可规划航线',archive(data));
  }
  // The three angles belong to a single exposure. Validate the whole
  // frame before publishing it and derive each angle again on restore.
  function exposure(s){
    const system=host('gloam');
    const frames=system.planets.map(id=>measurement('S4',{id,position:s?.position,tick:s?.tick}));
    return frames.every(Boolean)?frames:null;
  }
  function resolve(id,s){
    const system=host(id);
    if(id==='gloam'){
      if(!has('S4')||!deep.has(id,'ir'))return result(false,'请用 S4 记录暗尘带的红外辐射');
      if(imaged(system.planet))return result(true,'暮尘星系热像已归档');
      const frames=exposure(s);
      if(!frames||s.recoveryFailed)return result(false,'热源重叠或接收器未就绪，请换个位置再试');
      const points=archive(frames[0]);
      return result(true,'暮尘星系已定位 · 分辨出三颗行星',points);
    }
    if(!system||system.id!==id||!has('S4')||!known(id)||!deep.has(id,'ir'))
      return result(false,'请先定位星系、记录红外并安装 S4');
    if(imaged(system.planet))return result(true,'热像已归档');
    const data=measurement('S4',{id:system.planet,position:s?.position,tick:s?.tick});
    if(!data||s.recoveryFailed)return result(false,'角距过小或接收器未就绪，请换个位置再试');
    const points=archive(data);
    return result(true,'已分辨 '+label(system.planet)+' · 角距 '+data.angle.toFixed(2)+'°',points);
  }
  function supported(r){
    if(r.tech==='P3'&&r.id==='frost')return deep.has('frost','ir');
    if(r.tech==='S4'){
      const s=host(r.id);
      return !!s&&has('S4')&&deep.has(s.id,'ir')&&(s.id==='gloam'||known(s.id));
    }
    return true;
  }
  function observeSector(id,state){
    const system=host(id);
    if(!system?.generated||system.id!==id||known(id))return result(false,'请选择未定位的银河信号');
    return light.expose(system,state);
  }
  return {arrivals,sample,status,label,known,hint,resolved,independent,imaged,fix,restore,observeSector,
    spectrum:id=>host(id)?.generated&&status(id)!=='hidden'?light.spectrum(id):null,
    bearings:id=>id!=='frost'||!has('P3')||!deep.has('frost','ir')?[]:
      fix(id)?[fix(id).a,fix(id).b]:first?[first]:[],
    get points(){return remote.filter(s=>independent(s.id)).length*independentReward},
    locate,resolve,measurement,exposure,supported};
}
