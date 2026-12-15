import {layoutId} from './catalog.mjs';
import {cruiseStops,periods,snapshot} from './deep-space.mjs';
import {flightConfig} from './tuning.mjs';

const freeze=Object.freeze;
export const ancientPrefix='astra:research:1:ancient:'+layoutId+':';
export const ancientKeys=freeze(Object.fromEntries(['plan','prior','sample','case'].map(k=>[k,ancientPrefix+k])));
export const weakSlots=values=>values.flatMap((x,i)=>x<.5?[i+1]:[]);
export const sourceRange=s=>Math.hypot(...cruiseStops[2].position.map((v,i)=>s.position[i]-v));

function same(a,b){
  return a===b||!!a&&!!b&&typeof a==='object'&&typeof b==='object'&&
    Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&
    Object.keys(b).every(k=>Object.hasOwn(a,k)&&same(a[k],b[k]));
}
const ordinal=n=>Number.isSafeInteger(n)&&n>0&&n<1e9;
function prediction(seq,marks,basis){
  if(!basis||!ordinal(seq)||!Array.isArray(marks)||marks.length!==2||
      ![...marks].every(n=>Number.isInteger(n)&&n>=1&&n<=7)||marks[0]===marks[1])return null;
  return freeze({v:1,seq,marks:freeze([...marks].sort((a,b)=>a-b)),basis});
}

// One simulated exposure, like the radio spectrum in M. Both beams use
// the same clock, path delay and seven gates. Readings never use the
// player's choices. Quantize time to ms and amplitude to hundredths.
function exposure(seq,pose,clock,near,plan){
  if(!pose||!clock||!near||!ordinal(seq)||plan&&seq<=plan.seq||sourceRange(pose)>20)return null;
  const {a,b,correction,tick}=clock;
  const period=Math.round(periods.signal*1000),shift=Math.round(correction*1000);
  const travel=Math.round(sourceRange(pose)*1000/400);
  const start=Math.ceil((pose.tick*1000/flightConfig.stepHz-travel)/(7*period))*7*period+travel;
  const gates=Array.from({length:7},(_,i)=>start+i*period-shift);
  // The off-axis reference has its own modulation. Each shutter release
  // advances the noise sequence even when the pilot pauses at one pose.
  let seed=(pose.tick+travel+seq*137+(plan?71:0))>>>0;
  function trace(dips){
    return freeze(gates.map((_,i)=>{
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return ((dips.includes(i+1)?20:77)+(seed>>>24)%17)/100;
    }));
  }
  return freeze({v:1,seq,pose,clock:freeze({tick,a,b,correction}),near:snapshot(near),
    forecast:plan?freeze({seq:plan.seq,marks:plan.marks}):null,rawMs:freeze(gates),
    source:trace([4,7]),control:trace([2,6])});
}
function conclusion(sample,channel){
  if(!sample||channel!=='source'||!same(weakSlots(sample.source),sample.forecast.marks)||
      same(weakSlots(sample.control),sample.forecast.marks))return null;
  return freeze({v:1,channel,sample});
}
const fail=message=>({ok:false,message});
const stale=()=>fail('档案已更新，请复核当前的预测和观测。');

export function createAncient({evidence,timing,deep,refresh,changed,persistent,read,write,retire}){
  let plan=null,prior=null,sample=null,verdict=null;
  const session=new Map();
  const saved=()=>persistent()&&!session.size;
  function save(key,record){
    if(!saved()||!write(ancientKeys[key],record))session.set(key,record);
  }
  function discard(key,damaged=false){
    if(saved())retire(ancientKeys[key],damaged);
    else session.set(key,null);
  }
  function replay(key,build){
    let result=null,bad=false;
    function validate(raw){
      const expected=build(raw);
      if(!expected||!same(raw,expected)){bad=true;return false}
      result=expected;
      return true;
    }
    if(session.has(key)){
      const raw=session.get(key);
      if(raw)validate(raw);
    }else read(ancientKeys[key],validate);
    // Isolate just the invalid dependency. Replacing a missing slide or
    // timing fix later must never silently answer the question again.
    if(bad)discard(key,true);
    return result;
  }
  const measure=(seq,s,p)=>deep.nearby(s)?exposure(seq,snapshot(s),timing(),deep.caseFile.near,p):null;
  const current=()=>[plan,prior,sample,verdict];
  function restore(){
    const before=current();
    prior=replay('prior',r=>measure(r?.seq,r?.pose,null));
    plan=replay('plan',r=>r?.seq>(prior?.seq??0)?prediction(r.seq,r.marks,evidence().basis):null);
    sample=replay('sample',r=>plan&&measure(r?.seq,r?.pose,plan));
    verdict=replay('case',r=>conclusion(sample,r?.channel));
    if(!same(before,current()))changed();
  }
  // Changes made in the same tab (notably moving the ice marker) take
  // effect immediately, even before the next storage event.
  function repair(){
    if(plan&&!same(plan.basis,evidence().basis))restore();
  }
  const next=()=>1+Math.max(plan?.seq??0,prior?.seq??0,sample?.seq??0);
  const done=message=>({ok:true,message:message+(saved()?'':' · 仅本次会话')});
  function predict(marks){
    const before=current(),basis=evidence().basis;
    refresh();
    if(!same(before,current())||!same(basis,evidence().basis))return stale();
    if(!basis)return fail('先复核时间线中缺少的证据。');
    const proposal=prediction(next(),marks,basis);
    if(!proposal)return fail('请标出两个不同的弱脉冲位置。');
    if(same(plan?.marks,proposal.marks))return done('已保留原预测。');
    save('plan',proposal);
    if(sample)discard('sample');
    if(verdict)discard('case');
    plan=proposal;sample=verdict=null;
    changed();
    return done('预测已记录。可在信号源近场采集一组新读数。');
  }
  function capture(s){
    const before=current();
    refresh();
    if(!same(before,current()))return stale();
    if(!timing())return fail('需要 P2 两站授时实测记录。');
    if(!deep.nearby(s))return fail('需完成双站定位，在距回声源 20 u 内复测。');
    const scan=deep.observe('signal','radio',s);
    if(!scan.ok)return scan;
    if(!same(before,current()))return stale();
    const reading=measure(next(),s,plan);
    if(!reading)return fail('接收器未就绪。');
    save(plan?'sample':'prior',reading);
    if(plan)sample=reading;
    else prior=reading;
    if(verdict)discard('case');
    verdict=null;
    changed();
    return done(plan?'已同步采集两路信号。请与预测比对。':'已保留预测前的观测，仅供回看。');
  }
  function verify(channel){
    const before=current();
    refresh();
    if(!same(before,current()))return stale();
    if(!sample)return fail('需要先记录预测，再在近场采集新的一组。');
    const positions=v=>weakSlots(v).join('、');
    if(channel==='control')return fail('旁向参照在第 '+positions(sample.control)+' 拍减弱。它偏离信号来向，请检查源方向。');
    if(channel!=='source')return fail('请选取要判断的通道。');
    const result=conclusion(sample,channel);
    if(!result)return fail('预测第 '+plan.marks.join('、')+' 拍，源方向在第 '+positions(sample.source)+' 拍减弱。可修改预测后重测。');
    if(!verdict){verdict=result;save('case',result);changed()}
    return done('源方向与预测吻合，旁向参照不同。');
  }
  const book=freeze({predict,capture,verify,get file(){
    repair();
    return freeze({...evidence(),timing:timing(),plan,prior,sample,solved:!!verdict});
  }});
  return {book,restore,repair,get persistent(){return !session.size}};
}
