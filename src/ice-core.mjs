import {layoutId} from './catalog.mjs';
import {fieldSite,fieldSites} from './field-research.mjs';

const freeze=Object.freeze;
export const icePrefix='astra:research:1:ice:'+layoutId+':';
export const iceDepths=freeze([0,3,6,10,14]);
const coreKey=d=>icePrefix+'core:'+d,viewKey=d=>icePrefix+'view:'+d;
const markKey=icePrefix+'mark',caseKey=icePrefix+'case',linkKey=icePrefix+'link';
export const iceKeys=freeze([...iceDepths.map(coreKey),...iceDepths.map(viewKey),markKey,caseKey,linkKey]);

// All cuts refer to one fixed bore inside the existing 16.8 m ice cover.
// A rover can park nearby without moving the bore or the field baseline.
const site=fieldSites.find(s=>s.key==='drift:4');
const bore=freeze([...site.normal]);
const profile={
  0:{temperature:-66.3,rings:2,groups:0},
  3:{temperature:-63,rings:1,groups:0},
  6:{temperature:-58,rings:3,groups:0},
  10:{temperature:-52,rings:4,groups:3},
  14:{temperature:-46,rings:2,groups:0}
};
export function iceProfile(depth){
  if(!iceDepths.includes(depth))return null;
  const {rings,groups}=profile[depth];
  return {rings,groups};
}
const fields=freeze(['light','dark']);
const instant=t=>Number.isSafeInteger(t)&&t>=0;
function located(pose){
  if(pose?.id!==site.id||!instant(pose.tick)||fieldSite(pose.id,pose.normal)!==site)return false;
  const f=pose.forward;
  return Array.isArray(f)&&f.length===3&&f.every(Number.isFinite)&&Math.abs(Math.hypot(...f)-1)<1e-6&&
    Math.abs(f.reduce((dot,x,i)=>dot+x*pose.normal[i],0))<1e-6;
}
function at(car){
  return car?.phase==='drive'&&!car.dive&&car.speed===0&&car.turn===0&&located(car);
}
function matches(value,model){
  if(model===null||typeof model!=='object')return value===model;
  return value!==null&&typeof value==='object'&&Array.isArray(value)===Array.isArray(model)&&
    Object.keys(value).length===Object.keys(model).length&&
    Object.keys(model).every(k=>Object.hasOwn(value,k)&&matches(value[k],model[k]));
}
const fail=message=>({ok:false,message});

export function createIce({field,installed,micro,read,write,retire,refresh,persistent,changed,markerChanged=()=>{}}){
  const cores=new Map(),views=new Map(),session=new Map(),detached=new Set();
  let marker=null,peak=null,link=null;
  const ordered=records=>freeze(iceDepths.map(d=>records.get(d)).filter(Boolean));
  const ready=()=>views.size===iceDepths.length;
  const saved=()=>persistent()&&!session.size;
  const done=message=>({ok:true,message:message+(saved()?'':'仅在本次会话保留。')});
  function save(key,record){
    if(!saved()||key===linkKey&&!micro.persistent||!write(key,record))session.set(key,record);
    detached.delete(key);
    changed();
  }
  function cut(depth,pose){
    const {paired,sample,section}=field(site.key);
    if(!paired||!located(pose))return null;
    return freeze({v:1,id:site.id,site:site.key,bore,depth,temperature:profile[depth].temperature,
      tick:pose.tick,normal:freeze([...pose.normal]),forward:freeze([...pose.forward]),
      sample:freeze({normal:sample.normal,tick:sample.tick}),
      section:freeze({normal:section.normal,forward:section.forward})});
  }
  function image(depth,tick){
    if(!installed()||!cores.has(depth)||!instant(tick))return null;
    return freeze({v:1,tech:'B1',depth,tick,modes:fields,...iceProfile(depth),source:cores.get(depth)});
  }
  function pin(depth){
    return views.has(depth)?freeze({v:1,depth,source:views.get(depth)}):null;
  }
  function finding(){
    if(!ready()||!marker)return null;
    const {depth,source}=marker;
    if(!source.groups||iceDepths.some(d=>d!==depth&&views.get(d).groups>=source.groups))return null;
    return freeze({v:1,depth,basis:ordered(views)});
  }
  // Reopen the exact slides cited by the pilot even if a different pair
  // or sand grain has since become the default in the microscope.
  function hypothesis(water,sandParticle){
    if(!peak||typeof water!=='string'||!water.startsWith('sample:blue:'))return null;
    const {observations}=micro.book.file;
    const pair=observations.filter(o=>o.key===water&&o.shape==='ring');
    const sand=observations.find(o=>o.key==='sand'&&o.particle===sandParticle&&o.shape==='ring');
    const control=observations.find(o=>o.key==='control');
    if(pair.length!==2||!sand||!control)return null;
    return freeze({v:1,choice:'deposit',peak,basis:freeze([...pair,sand,control])});
  }
  function replay(key,build){
    let record;
    function valid(raw){
      const expected=build(raw);
      if(!expected||!matches(raw,expected)){
        detached.add(key);
        return false;
      }
      record=expected;
      detached.delete(key);
      changed();
      return true;
    }
    if(session.get(key)===null)return null;
    if(session.has(key))valid(session.get(key));
    else read(key,valid);
    return record??null;
  }
  function restore(reset){
    if(reset){
      cores.clear();views.clear();detached.clear();
      marker=peak=link=null;
      changed();
    }
    for(const d of iceDepths){
      if(!cores.has(d)){
        const item=replay(coreKey(d),raw=>cut(d,raw));
        if(item)cores.set(d,item);
      }
      if(!views.has(d)){
        const item=replay(viewKey(d),raw=>image(d,raw?.tick));
        if(item)views.set(d,item);
      }
    }
    marker??=replay(markKey,raw=>pin(raw?.depth));
    peak??=replay(caseKey,finding);
    link??=replay(linkKey,raw=>hypothesis(raw?.basis?.[0]?.key,raw?.basis?.[2]?.particle));
  }
  // Passive replay leaves original bytes untouched. Explicit repairs can
  // recover a preserved image, but cannot make a decision for the pilot.
  function discard(key,damaged=true){
    // A session-only replacement must hide, never remove, the last
    // consistent decision shared by other pages.
    if(saved())retire(key,damaged);
    else session.set(key,null);
  }
  function repair(slidesOnly=false){
    for(const key of slidesOnly?[linkKey]:[markKey,caseKey,linkKey]){
      if(!detached.delete(key))continue;
      discard(key);
    }
  }
  function take(depth,car){
    if(!iceDepths.includes(depth))return fail('请选择取样深度。');
    if(!at(car))return fail('请在静夜流浪星的层冰台放车并停稳。');
    refresh();
    if(cores.has(depth))return done('已保存该层首样及取样位置。');
    const {sample,section}=field(site.key);
    if(!sample)return fail('请先在层冰台按住「采集」两秒采集层状冰芯，记录地标资源。');
    if(!section)return fail('请先在层冰台点「测地形」记录剖面。');
    const item=cut(depth,car);
    repair();
    cores.set(depth,item);
    save(coreKey(depth),item);
    restore(false);
    return done((depth===0?'已复取表面冰样':'已取出 '+depth+' m 冰芯')+'，冰温 '+item.temperature+' °C。');
  }
  function inspect(depth,tick,modes){
    if(!iceDepths.includes(depth)||!instant(tick))return fail('请选择一层冰样。');
    if(!Array.isArray(modes)||modes.length!==fields.length||!fields.every(m=>modes.includes(m)))
      return fail('请在明场和暗场分别观察同一深度的冰样。');
    // A different valid cut may have replaced the one on screen before
    // the storage event arrived. Never transfer its two light settings.
    const observed=cores.get(depth);
    refresh();
    if(!installed())return fail('请先安装 B1 样本显微。');
    if(!cores.has(depth))return fail('请先在层冰台取得 '+depth+' m 冰样。');
    if(observed&&!matches(observed,cores.get(depth)))return fail('这层冰样已更新，请重新查看明场和暗场。');
    if(views.has(depth))return done('这层冰样已经复查，保留首次记录。');
    const item=image(depth,tick);
    repair();
    views.set(depth,item);
    save(viewKey(depth),item);
    return done('已记录 '+depth+' m 冰样的明暗场图像。');
  }
  function mark(depth){
    const observed=views.get(depth);
    refresh();
    const next=pin(depth);
    if(!next)return fail('请先完成该层的明暗场复查。');
    if(observed&&!matches(observed,next.source))return fail('该层图像已更新，请复核后再标记。');
    if(marker?.depth!==depth){
      repair();
      marker=next;
      save(markKey,marker);
      if(link)discard(linkKey,false);
      if(peak)discard(caseKey,false);
      peak=link=null;
      // Direct edits have no storage event in this tab. Invalidate dependent
      // interpretations before a save can be exported from the same menu.
      markerChanged();
    }
    return done('已标记 '+depth+' m。');
  }
  function verify(){
    const previous=marker;
    refresh();
    const missing=iceDepths.filter(d=>!cores.has(d));
    if(missing.length)return fail('还需在层冰台取样，缺少 '+missing.join('、')+' m。');
    if(!ready())return fail('还需复查 '+iceDepths.filter(d=>!views.has(d)).join('、')+' m 冰样的明暗场。');
    if(!marker)return fail('请在剖面上标记一处相似结构集中的深度。');
    if(previous&&!matches(previous,marker))return fail('标记已更改，请确认当前选中的深度。');
    if(!peak){
      const next=finding();
      if(!next)return fail(marker.depth+' m 有环形轮廓，但没有同时看见内圈和三点、两点成组的亮点。请比较各层暗场。');
      repair();
      peak=next;
      save(caseKey,peak);
    }
    return done('在这五层中，仅 '+peak.depth+' m 冰芯出现三组带内圈和成组亮点的结构。相邻层与表面均未见。');
  }
  function propose(choice){
    const slides=micro.book.file;
    const previous=link??hypothesis(slides.water,slides.sandParticle);
    refresh();
    if(!peak)return fail('请先核验同一钻孔各层的分布。');
    const {water,sand,sandParticle,control}=micro.book.file;
    if(!water)return fail('请在同一份沧蓝星水样中复查两颗带双圈和成组亮点的微粒。');
    if(!sand)return fail('请复查赭岩星断层西壁中层细砂上的残弧和点群。');
    if(!control)return fail('还需在显微仪中复查气泡，作为非生物参照。');
    if(choice==='surface')return fail('表面与上下邻层都未见同样点群。单靠表面沾染难以解释局部集中，但仍需排查取样污染。');
    if(choice==='kin')return fail('形态相似不足以证明生命或同源，非生物过程也可能留下相似结构。');
    if(choice==='native')return fail('单孔的局部峰值无法说明结构在这里形成，也无法确认冰下有生命。');
    if(choice!=='deposit')return fail('请选择一种可继续检验的解释。');
    if(!link){
      const next=hypothesis(water,sandParticle);
      if(!next||previous&&!matches(previous,next))return fail('比对依据已更新，请查看新的参照图后再判断。');
      repair(true);
      link=next;
      save(linkKey,link);
    }
    return done('可检验外来物质沉积和潜在迁徙的假说。仍需其他钻孔排查污染与非生物成因，不能确认生命或同源。');
  }
  const book=freeze({at,take,inspect,mark,verify,propose,get file(){
    return freeze({cores:ordered(cores),views:ordered(views),ready:ready(),marked:marker?.depth??null,solved:!!peak,linked:!!link,
      water:link?.basis[0].key??null,sandParticle:link?.basis[2].particle??null,basis:link?.basis??null});
  }});
  return {book,restore,repair,get persistent(){return !session.size}};
}
