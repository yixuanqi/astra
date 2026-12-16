// In-memory production audit, followed by the historical v0.24.3 counterfactual.
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {flightGalaxy} from '../src/catalog.mjs';
import {createDiscovery} from '../src/discovery.mjs';
import {allFieldSites,satelliteFieldSites} from '../src/field-research.mjs';
import {codes,cost,reward,instruments,createResearch} from '../src/research.mjs';
import {surfaceHeading} from '../src/rover.mjs';
import {legacyRewards,validateRewards} from '../src/workshop.mjs';

const total=rows=>rows.reduce((sum,r)=>sum+r.points,0);
const nearby=['blue','belt','ochre','rings','drift','dawn','dusk','pulse','veil'];
const body=id=>flightGalaxy.find(b=>b.id===id);

function fixture(){
  const db=new Map();
  const storage=()=>({getItem:key=>db.get(key)??null,setItem:(key,v)=>db.set(key,v),removeItem:key=>db.delete(key)});
  const d=createDiscovery(flightGalaxy,storage,{});
  return {d,r:createResearch(d,storage,{},null)};
}
function visit({r,d},{id,key,normal},withRegion){
  const frame={id,normal,forward:surfaceHeading(normal),phase:'drive',tick:60};
  const sample=withRegion?d.sample(frame):0;
  r.collectField(frame);
  const pair=r.surveyField(frame,65);
  if(!r.field(key).paired)throw Error('未取得地标配对 '+key);
  return {key,sample,pair:pair.points,points:sample+pair.points,balance:r.balance};
}

// Separate books prevent counting the satellites' nine pairs twice.
export function legacyAudit(){
  const tech=codes.filter(k=>!instruments[k].metalTech).map(code=>({code,name:instruments[code].name,cost:cost(code),first:reward(code)}));
  const fields=fixture(),home=fixture();
  const pairs=allFieldSites.filter(s=>!['gold','diamond'].includes(s.id)).map(site=>visit(fields,site,false));
  const scans=nearby.map(id=>{
    if(!(body(id)?.scanRange>0))throw Error('现有目标不可扫描 '+id);
    return {id,name:body(id).name,points:home.d.scan({id,position:[0,0,0],tick:60})};
  });
  const satellites=[...new Set(satelliteFieldSites.filter(s=>!['gold','diamond'].includes(s.id)).map(site=>site.id))].map(id=>{
    const game=fixture(),record={id,tick:60,position:[0,0,0]};
    const scan=game.d.scan(record),land=game.d.land(id,{...record,landed:id});
    const sites=satelliteFieldSites.filter(s=>s.id===id).map(site=>visit(game,site,true));
    return {id,name:body(id).name,scan,land,sites,points:game.r.balance};
  });
  return {tech,cost:tech.reduce((sum,t)=>sum+t.cost,0),first:tech.reduce((sum,t)=>sum+t.first,0),
    pairs,fieldPoints:fields.r.fieldPoints,satellites,satellitePoints:total(satellites),scans,scanPoints:total(scans)};
}

export const goldAudit=()=>expansionAudit('gold');
export const diamondAudit=()=>expansionAudit('diamond');
function expansionAudit(id){
  const diamond=id==='diamond';
  const game=fixture(),{r,d}=game,frame={id,position:body(id).position,tick:60};
  const tech=codes.map(code=>({code,name:instruments[code].name,cost:cost(code),first:reward(code)}));
  const scan=d.scan(frame),land=d.land(id,{...frame,landed:id});
  const sites=satelliteFieldSites.filter(s=>s.id===id).map(s=>({
    ...visit(game,s,true),elementEvidence:r.requirements('E1')[0].met,gravityEvidence:r.requirements('D1')[0].met
  }));
  const angles=diamond?[20,40,65].map(a=>r.metals.illuminate(a).points):[15,70].map(a=>r.metals.expose(a).points);
  const conclude=()=>diamond?r.metals.identify(4):r.metals.compare('texture');
  const experiment=conclude().points,repeat=conclude().points;
  const afterFirst=r.balance-cost('E1')+reward('E1');
  const fields=fixture(),pairs=allFieldSites.filter(s=>diamond||s.id!=='diamond').map(site=>visit(fields,site,false));
  return {tech,cost:tech.reduce((sum,t)=>sum+t.cost,0),first:tech.reduce((sum,t)=>sum+t.first,0),
    sites,scan,land,angles,experiment,repeat,base:r.balance,eligible:r.available('E1'),afterFirst,
    short:Math.max(0,cost('D1')-afterFirst),pairs,fieldPoints:fields.r.fieldPoints};
}

export const candidate=validateRewards({scan:4,land:8,sample:0,pair:0,experiment:8});
const material='地标一的材料',line='地标二的测线';
const devices={
  element:{name:'元素分析仪',cost:20,first:4,needs:material},
  gravity:{name:'轨道测重仪',cost:40,first:4,needs:line},
  N1:{name:instruments.N1.name,cost:cost('N1'),first:reward('N1')}
};
const names={scan:'扫描',land:'着陆',sample:'区域取样',pair:'配对',experiment:'基础实验',install:'安装',measure:'首测',known:'本地首扫'};

// Actions record an observed result or a purchase attempt. Independent evidence
// can exist with 0 TP. Rejecting an attempt must leave its key available.
export function replay({start=0,owned=[],proof=[],events,pages},rules,scans=[]){
  const rates=validateRewards(rules);
  if(!Number.isSafeInteger(start)||start<0)throw Error('起始余额无效');
  if(owned.some(k=>!Object.hasOwn(instruments,k)&&!Object.hasOwn(devices,k)))throw Error('未知设备');
  const installed=new Set(owned),evidence=new Set(proof),seen=new Set();
  const first={},rows=[];
  let balance=start,earned=0,spent=0;
  function snapshot(step){
    const missing=[],available=[];
    for(const [key,d] of Object.entries(devices)){
      if(installed.has(key))continue;
      const short=Math.max(0,d.cost-balance),needs=d.needs&&!evidence.has(d.needs)?d.needs:null;
      if(short||needs)missing.push({key,short,needs});
      else {first[key]??=step;available.push(key)}
    }
    return {step,balance,earned,spent,installed:[...installed],available,missing};
  }
  const initial=snapshot(0);
  for(const event of events){
    const [action,target,site]=event,key=event.join(':');
    const atSite=action==='sample'||action==='pair';
    if(event.length!==(atSite?3:2)||atSite&&![1,2,3].includes(site))throw Error('无效模拟事件 '+key);
    let points=0,reason='',subject;
    if(action==='install'||action==='measure'){
      if(!Object.hasOwn(devices,target))throw Error('未知设备');
      const device=devices[target];
      subject=device.name;
      if(action==='install'){
        if(installed.has(target))reason='已安装';
        else if(device.needs&&!evidence.has(device.needs))reason='缺'+device.needs;
        else if(balance<device.cost)reason='差'+(device.cost-balance)+' TP';
        else {installed.add(target);points=-device.cost}
      }else if(!installed.has(target))reason='尚未安装';
      else points=device.first;
    }else if(action==='known'){
      const scan=scans.find(s=>s.id===target);
      if(!scan)throw Error('未知首扫目标');
      subject=scan.name;
      points=scan.points;
    }else{
      if(!Object.hasOwn(rates,action)||![1,2,3].includes(target))throw Error('无效模拟事件 '+key);
      subject='模拟 '+target+(site?' · '+site+' 号地标':'');
      if(action==='pair'&&!seen.has('sample:'+target+':'+site))reason='缺同址样本';
      if(action==='experiment'&&!seen.has('pair:'+target+':3'))reason='缺地标三配对';
      if(!reason&&action==='sample'&&site===1)evidence.add(material);
      if(!reason&&action==='pair'&&site===2)evidence.add(line);
      points=rates[action];
    }
    if(seen.has(key))reason='已记账';
    if(reason)points=0;
    else seen.add(key);
    if(!Number.isSafeInteger(balance+points))throw Error('余额超出可计范围');
    earned+=Math.max(points,0);
    spent+=Math.max(-points,0);
    balance+=points;
    const page=pages?.[rows.length];
    rows.push({key,page,event:(page?page+' · ':'')+subject+' · '+names[action],points,reason,...snapshot(rows.length+1)});
  }
  return {initial,first,rows,earned,spent,balance};
}

const survey=(id,sites=[1,2,3])=>[
  ['scan',id],['land',id],...sites.flatMap(site=>[['sample',id,site],['pair',id,site]]),['experiment',id]
];
const use=key=>[['install',key],['measure',key]];
const element=use('element'),gravity=use('gravity'),proof=[material,line];
const single=[...survey(1),...element];
const shared=[...single,...survey(2),...survey(3),...gravity,...element,...gravity];
const scenarios=[
  {name:'单颗 · 从零起步，前置齐备',proof,events:single},
  {name:'三颗 · 从零起步，前置齐备',proof,events:[...survey(1),...survey(2),...survey(3),...element,...gravity]},
  {name:'单颗 · 回本地星系补足差额',proof,events:[...single,['install','gravity'],...nearby.map(id=>['known',id]),...gravity]},
  {name:'无前置 · 漏掉地标二，回访补测',start:40,events:[...survey(1,[1,3]),...gravity,...survey(1,[2]),...gravity]},
  {name:'部分解锁 · 已装航迹标定，先走第二条线',start:40,owned:['N1'],events:[...survey(1,[2]),...gravity,...survey(1,[1,3]),...element]},
  {name:'富余旧档 · 缺材料与测线',start:200,owned:['S1'],events:[...element,...gravity,...survey(1),...element,...gravity]},
  {name:'差 1 TP · 首扫后重试',start:19,proof,events:[...element,['scan',1],...element]},
  {name:'刚好够 · 安装后退出，未首测',start:20,proof,events:[['install','element']]},
  {name:'先买航迹标定 · 实测回款',start:20,proof,events:[['install','N1'],...element,['measure','N1'],...element]},
  {name:'模拟双页交错提交 · 依次记账',events:shared.flatMap(e=>[e,e]),pages:shared.flatMap(()=>['甲页','乙页'])}
];
export function compareBudgets(){
  const audit=legacyAudit();
  const cases=scenarios.map(route=>({route,legacy:replay(route,legacyRewards,audit.scans),candidate:replay(route,candidate,audit.scans)}));
  return {audit,live:goldAudit(),crystal:diamondAudit(),devices,legacyRewards,candidate,cases};
}

const name=k=>devices[k]?.name??instruments[k].name;
const list=items=>items.map(name).join('、')||'无';
function account({points,reason='',earned,spent,balance,installed,available,missing}){
  const change=points>0?'+'+points:points??'期初';
  const needs=missing.map(({key,short,needs})=>name(key)+'缺'+[needs,short&&short+' TP'].filter(Boolean).join('、'));
  return `<td><strong>${change}　→　${balance} TP</strong> ${reason}
    <br>收入 ${earned}　支出 ${spent}　已装 ${list(installed)}
    <br>可装 ${list(available)}<small>${needs.join(' ｜ ')}</small></td>`;
}
function timing({first}){
  return ['element','gravity'].map(k=>name(k)+' '+(first[k]==null?'未达':first[k]===0?'期初':'第 '+first[k]+' 步')).join(' · ');
}
function table({route,legacy,candidate},index){
  const rows=[legacy.initial,...legacy.rows].map((row,i)=>`<tr>
    <th>${i}　${row.event||'期初'}<small>${row.key||route.proof?.join('、')||'无预置证据'}</small></th>
    ${account(row)}${account(i===0?candidate.initial:candidate.rows[i-1])}</tr>`).join('');
  return `<details name="case" ${index?'':'open'}><summary>${route.name}
    <span>结余　旧 ${legacy.balance}　候选 ${candidate.balance} TP</span></summary>
    <div><table><thead><tr><th>动作与去重键</th><th>旧奖励<small>首次可装　${timing(legacy)}</small></th>
    <th>候选奖励<small>首次可装　${timing(candidate)}</small></th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
}
export function renderBudget({audit:a,live,crystal,cases,devices,legacyRewards,candidate}){
  const rates=policy=>Object.entries(policy).filter(([,p])=>p).map(([k,p])=>names[k]+' '+p).join('、');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>星球工坊 · 科研点预算</title>
<style>
body{max-width:1180px;margin:3rem auto;padding:0 4%;background:#091524;color:#dae5f5;font:15px/1.65 system-ui;font-variant-numeric:tabular-nums}
h1{margin:.3em 0}small{display:block;color:#afc4df;font-weight:400}strong,span{color:#86ebda}
details{margin:1em 0;border:1px solid #314b62;border-radius:9px;background:#101f32}
summary{padding:.8em 1em;font-weight:600;cursor:pointer}summary:hover{background:#17334b}span{display:inline-block;margin-left:1em}
div{overflow:auto;max-height:68vh}table{width:100%;border-spacing:0;text-align:left;font-size:14px}
td,th{border-top:1px solid #314b62;padding:.75em;vertical-align:top;min-width:16rem}th:first-child{min-width:12rem;width:20%}
thead th{position:sticky;top:0;background:#213950}tr:hover{background:#17334b}
</style><body>
<strong>ASTRA　/　星球工坊　·　W3</strong><h1>科研点预算推演</h1>
<h2>v0.27.0 · 钻石星</h2>
<p>现有 ${crystal.tech.length} 项，全装 ${crystal.cost} TP，首测共 ${crystal.first} TP。${crystal.pairs.length} 处地标仅首配共 ${crystal.fieldPoints} TP。</p>
<p>从零起步。首扫 +${crystal.scan}，初降 +${crystal.land}。三处配对后分别余 ${crystal.sites.map(s=>s.balance).join('、')} TP。
三档折射复查免费，首次判断 +${crystal.experiment}，重复 +${crystal.repeat}。共 ${crystal.base} TP。单星刚好够装 E1，首测后还差 ${crystal.short} TP 才够购买 D1。</p>
<p>两颗星球的基础调查合计 ${live.base+crystal.base} TP。若都只做基础调查且具备两条稳定轨道，足够先装 D1。仪器首测跨星只结算一次。</p>
<h2>v0.26.0 · 金曜星实测</h2>
<p>当时 ${live.tech.length} 项，全装 ${live.cost} TP，全部首测共 ${live.first} TP。${live.pairs.length} 处地标仅首配共 ${live.fieldPoints} TP。</p>
<p>扫描 +${live.scan}，初次着陆 +${live.land}。三次配对后余额依次为 ${live.sites.map(s=>s.balance).join('、')} TP。反光比较 +${live.experiment}，重做 +${live.repeat}。<strong>从零开始共 ${live.base} TP。</strong></p>
<table><tr><th>新设备</th><th>证据与首测条件</th><th>安装 / 首测</th></tr>
${live.tech.filter(t=>instruments[t.code].metalTech).map(t=>`<tr><th>${t.code}　${t.name}</th><td>${t.code==='E1'?'同星两处配对可装，三处可测':'同星两档独立滑行，可免费估算'}</td><td>−${t.cost} / +${t.first} TP</td></tr>`).join('')}</table>
<p>按正式价格推算，元素首测后余 ${live.afterFirst} TP，距测重仪差 ${live.short} TP。砾舟可复用两项设备，同一设备跨星只发一次首测奖励。</p>
<h2>历史基线及十组候选规则推演</h2>
<p>v0.24.3 科技 ${a.tech.length} 项，全装 ${a.cost} TP，全部完成首测可得 ${a.first} TP。${a.pairs.length} 处地标仅首配共 ${a.fieldPoints} TP。
三颗卫星标准路线共 ${a.satellitePoints} TP，已含其中九处配对。</p>
<details><summary>查看基线科技与卫星明细</summary><div><table><tr><th>科技</th><th>安装支出</th><th>首测收入</th></tr>
${a.tech.map(t=>`<tr><th>${t.code}　${t.name}</th><td>${t.cost}</td><td>${t.first}</td></tr>`).join('')}
</table>${a.satellites.map(s=>`<p>　${s.name}　0 → ${[s.scan+s.land,...s.sites.map(v=>v.balance)].join(' → ')} TP</p>`).join('')}</div></details>
<p>以下为旧版试算，使用当时假定的证据条件。两组共用同一组动作。旧奖励按${rates(legacyRewards)} 计。候选奖励按${rates(candidate)} 计。两套试算都可在地标三配对后完成基础实验。地标一的材料解锁元素分析仪（${devices.element.cost} TP），地标二的测线解锁轨道测重仪（${devices.gravity.cost} TP），各首测一次得 4 TP。模拟提交按顺序结算，不读写存档。</p>
<p>若仅一颗试点，完成元素首测后余 4 TP。可回本地首扫 ${a.scans.map(s=>s.name).join('、')}，共 ${a.scanPoints} TP。此例假设九处均未扫。旧档已扫的目标不可重领，需改选其他未扫目标或未配对地标。本版已开放免费比较。</p>
${cases.map(table).join('')}</body></html>`;
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const report=compareBudgets(),a=report.audit;
  const dir=new URL('../reports/',import.meta.url);
  await mkdir(dir,{recursive:true});
  await writeFile(new URL('workshop-budget.json',dir),JSON.stringify(report,null,2)+'\n');
  await writeFile(new URL('workshop-budget.html',dir),renderBudget(report));
  const {live,crystal}=report;
  console.log(`钻石星 ${crystal.base} TP，折射判读 +${crystal.experiment}，复查 +${crystal.repeat}。${crystal.pairs.length} 处地标首配共 ${crystal.fieldPoints} TP。`);
  console.log(`本版 ${live.tech.length} 项共 ${live.cost} TP，首测 ${live.first} TP，金曜星 ${live.base} TP，元素首测后差 ${live.short} TP 可装测重仪。`);
  console.log(`基线科技全装 ${a.cost} TP，首次成果 ${a.first} TP。仅地标配对 ${a.fieldPoints} TP。三颗卫星路线 ${a.satellitePoints} TP。`);
  for(const {route,legacy,candidate} of report.cases)console.log(`${route.name}　旧 ${legacy.balance} / 候选 ${candidate.balance} TP　${timing(candidate)}`);
  console.log('逐笔对照见 reports/workshop-budget.html 和 reports/workshop-budget.json');
}
