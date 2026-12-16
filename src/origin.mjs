import {layoutId} from './catalog.mjs';
import {fieldSites,fieldSite} from './field-research.mjs';
import {groundDistance} from './field-guide.mjs';

const freeze=Object.freeze;
export const originPrefix='astra:research:1:origin:'+layoutId+':';
export const originDepths=freeze([0,6,10]);
const viewKey=d=>'view'+d;
export const originKeys=freeze(Object.fromEntries(
  ['plan','bore',...originDepths.map(viewKey),'case'].map(k=>[k,originPrefix+k])));
export const originMin=.14,originMax=.26;

const site=fieldSites.find(s=>s.key==='drift:4');
const signature=freeze([1,3,1]); // narrow, wide, narrow in both cores
const modes=freeze(['light','dark']);
const instant=t=>Number.isSafeInteger(t)&&t>=0;
const unit=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)&&Math.abs(Math.hypot(...v)-1)<1e-6;
export function originRange(car){
  if(car?.id!==site.id||!unit(car.normal))return null;
  return groundDistance(site.id,car.normal,site.normal);
}
function located(car){
  const distance=originRange(car);
  if(distance===null||distance<originMin-1e-12||distance>originMax+1e-12||
      fieldSite(car.id,car.normal)!==site||!instant(car.tick)||!unit(car.forward))return false;
  return Math.abs(car.normal.reduce((dot,v,i)=>dot+v*car.forward[i],0))<1e-6;
}
const at=car=>car?.phase==='drive'&&!car.dive&&car.speed===0&&car.turn===0&&
  (car.slip??0)===0&&located(car);

// A local, authored stratigraphic section. The image depends on the layer,
// never on the prediction, chosen interpretation or order of observations.
export function originProfile(depth){
  if(!originDepths.includes(depth))return null;
  if(depth===0)return {rings:2,groups:0};
  return depth===6?{rings:4,groups:3}:{rings:3,groups:0};
}
function same(a,b){
  return a===b||!!a&&!!b&&typeof a==='object'&&typeof b==='object'&&
    Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&
    Object.keys(b).every(k=>Object.hasOwn(a,k)&&same(a[k],b[k]));
}

function prediction(choice,ice){
  if(!ice.solved||!['depth','band'].includes(choice))return null;
  return freeze({v:1,choice,basis:ice.views});
}
function drill(plan,pose){
  if(!plan||!located(pose))return null;
  const reference=plan.basis.find(view=>view.groups>0)?.depth;
  if(reference!==10)return null;
  // The second bore first establishes the correlation. An old centre
  // profile alone contributes no observation of the marker band.
  return freeze({v:1,id:site.id,site:site.key,tick:pose.tick,normal:freeze([...pose.normal]),
    forward:freeze([...pose.forward]),reference,band:6,signature,plan});
}
function image(bore,depth,tick){
  if(!bore||!instant(tick))return null;
  return freeze({v:1,tech:'B1',depth,tick,modes,...originProfile(depth),
    source:freeze({normal:bore.normal,forward:bore.forward,tick:bore.tick})});
}
function conclusion(bore,views,ice,choice){
  if(!bore||!ice.linked||choice!=='band'||views.length!==originDepths.length)return null;
  if(!views.every(v=>v.depth===bore.band?v.groups>0:v.groups===0))return null;
  return freeze({v:1,choice,bore,views,basis:ice.basis});
}

const fail=message=>({ok:false,message});
const stale=()=>fail('记录已更新，请核对当前孔位和观测后再试。');

export function createOrigin({ice,read,write,retire,persistent,refresh,changed}){
  const records=new Map(),session=new Map();
  const saved=()=>persistent()&&!session.size;
  const done=message=>({ok:true,message:message+(saved()?'':' · 仅本次会话')});
  const record=key=>records.get(key)??null;
  const plan=()=>record(originKeys.plan);
  const bore=()=>record(originKeys.bore);
  const views=()=>freeze(originDepths.map(d=>record(originKeys[viewKey(d)])).filter(Boolean));
  function save(key,value){
    if(!saved()||!write(key,value))session.set(key,value);
    records.set(key,value);
    changed();
  }
  function replay(key,build){
    let value=null,invalid=false;
    function validate(raw){
      const expected=build(raw);
      if(!expected||!same(raw,expected)){invalid=true;return false}
      value=expected;
      return true;
    }
    if(session.has(key)){
      const raw=session.get(key);
      if(raw)validate(raw);
    }else read(key,validate);
    // Isolate a broken link, including its dependent verdict. Restoring
    // missing evidence later must not make a new choice for the player.
    if(invalid){
      if(saved())retire(key);
      else session.set(key,null);
    }
    if(!same(record(key),value)){
      if(value)records.set(key,value);
      else records.delete(key);
      changed();
    }
  }
  function restore(){
    const centre=ice.file;
    replay(originKeys.plan,r=>prediction(r?.choice,centre));
    replay(originKeys.bore,r=>drill(plan(),r));
    for(const d of originDepths)replay(originKeys[viewKey(d)],r=>image(bore(),d,r?.tick));
    replay(originKeys.case,r=>conclusion(bore(),views(),centre,r?.choice));
  }
  function repair(){
    // Moving the marker in this tab doesn't fire a storage event.
    if(plan()&&!ice.file.solved||record(originKeys.case)&&!ice.file.linked)restore();
  }
  function current(){
    const before=[...records.values()],centre=ice.file;
    refresh();
    return same(before,[...records.values()])&&same(centre,ice.file);
  }
  function predict(choice){
    if(!current())return stale();
    const next=prediction(choice,ice.file);
    if(!ice.file.solved)return fail('先在冰下世界核验中心孔的异常层。');
    if(!next)return fail('请选择随暗带输入或在同一埋深形成。');
    if(plan()?.choice===choice)return done('原预测已保留。');
    if(bore())return fail('旁孔已封存，保留采样前的预测。可根据观测修改判断。');
    save(originKeys.plan,next);
    return done('已记下预测。可回层冰台，在中心孔附近另取一孔。');
  }
  function take(car){
    if(!current())return stale();
    if(!plan())return fail('先根据中心孔记录预测。');
    if(!at(car))return fail('在层冰台距中心孔 0.14～0.26 u 处停稳探测车。');
    if(bore())return done('已保留旁孔首样和原孔位。');
    const next=drill(plan(),car);
    if(!next)return fail('中心孔记录已变化，请重新核验。');
    save(originKeys.bore,next);
    return done('旁孔已封存。中心孔 10 m 的窄、宽、窄暗带在旁孔位于 6 m。请用 B1 分层复查。');
  }
  function inspect(depth,tick,lights){
    if(!originDepths.includes(depth)||!instant(tick))return fail('请选择旁孔的一层样本。');
    if(!Array.isArray(lights)||lights.length!==2||!modes.every(m=>lights.includes(m)))
      return fail('请在明场和暗场分别观察同一层。');
    if(!current())return stale();
    if(!bore())return fail('先到层冰台封存旁孔。');
    const key=originKeys[viewKey(depth)];
    if(record(key))return done('保留这层的首次明暗场记录。');
    save(key,image(bore(),depth,tick));
    return done('已复查旁孔'+(depth===0?'表面':depth+' m')+'的明暗场。');
  }
  function verify(choice){
    if(!current())return stale();
    if(!bore())return fail('先到层冰台取得旁孔记录。');
    const missing=originDepths.filter(d=>!record(originKeys[viewKey(d)]));
    if(missing.length)return fail('旁孔还缺 '+missing.map(d=>d?d+' m':'表面').join('、')+' 的明暗场复查。');
    if(!ice.file.linked)return fail('还需在冰下世界对照同份水样的两颗微粒、中层细砂与气泡，检验外来沉积假说。');
    if(choice==='kin')return fail('微观结构相似，仍不能证明生命存在或同源。');
    if(choice==='depth')return fail('旁孔 10 m 只有轮廓，点群出现在 6 m。相同埋深的预测没能复现。');
    if(choice==='inconclusive')return fail('生命起源仍未确定，但可比对两孔中点群与暗带的位置。');
    const result=conclusion(bore(),views(),ice.file,choice);
    if(!result)return fail('请根据两孔的对照选择一种解释。');
    if(!record(originKeys.case))save(originKeys.case,result);
    return done('相似结构随暗带改变深度，局部支持同批沉积输入。仍需排查污染和非生物成因，不能排除独立演化。');
  }
  const book=freeze({predict,take,inspect,verify,at,
    owns(key){repair();return !!record(key)},
    get file(){
      repair();
      const list=views();
      return freeze({plan:plan(),bore:bore(),views:list,ready:list.length===originDepths.length,solved:!!record(originKeys.case)});
    }});
  return {book,restore,repair,get persistent(){return !session.size}};
}
