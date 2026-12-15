// Run after test:gold. The price controls recompute only hypothetical options.
// The two replay ledgers are immutable and never use browser/player storage.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,statSync} from 'node:fs';
import {goldAudit} from './workshop-budget.mjs';
import {cost,reward} from '../src/research.mjs';
import {release} from '../src/version.mjs';

const label={
  'empty':'新档','shoal-2 landed and scanned':'砾舟 · 初降与首扫','shoal-2 paired':'砾舟 · 第一处取样配对',
  'shoal-3 paired':'砾舟 · 第二处取样配对','shoal-4 paired':'砾舟 · 第三处取样配对',
  'S1 + S3':'安装 S1、S3','G04 berth':'飞抵朔风','gold-2 landed and scanned':'金曜星 · 初降与首扫',
  'gold-2 paired':'镜金原 · 配对','gold-3 paired':'晶簇峡谷 · 配对','gold-4 paired':'金尘海 · 配对',
  'optical comparison once':'反光比较','purchase E1':'安装 E1','gold E1':'首次元素分析',
  'gold-low free':'金曜星 · 低轨滑行','gold-high free':'金曜星 · 高轨滑行','insufficient D1':'尝试安装 D1 · 余额不足',
  'first scan of gx04a':'首次扫描千帆星','purchase D1':'安装 D1','gold D1':'首次双轨校核',
  'shoal-low free':'砾舟 · 低轨滑行','shoal-high free':'砾舟 · 高轨滑行',
  'second body, no repeat reward':'砾舟 · 仪器复用','revisit':'重访金曜星','restored':'重载存档'
};
const root='reports/browser/gold/';
const a=goldAudit();
function route(name,title){
  const log=JSON.parse(readFileSync(root+name+'/report.json','utf8'));
  assert.ok(log.passed&&!log.errors.length);
  assert.equal(log.offlineBytes,statSync('offline/ASTRA.html').size);
  const {ledger}=log;
  const table=ledger.map(({event,tick,balance},i)=>{
    assert.ok(Object.hasOwn(label,event),event);
    assert.ok(Number.isSafeInteger(balance)&&balance>=0&&Number.isSafeInteger(tick));
    const delta=balance-(ledger[i-1]?.balance??0);
    return `<tr><td>${tick}</td><th>${label[event]}</th>
      <td class="${delta<0?'spend':'gain'}">${delta>0?'+':''}${delta||'·'}</td>
      <td>${balance}</td><td><i style="width:${balance/Math.max(...ledger.map(row=>row.balance))*100}%"></i></td></tr>`;
  }).join('');
  return `<details open><summary>${title}　·　余 ${ledger.at(-1).balance} TP</summary>
    <table><thead><tr><td>模拟步</td><th>操作</th><td>变化</td><td>余额</td><td></td></tr></thead><tbody>${table}</tbody></table></details>`;
}
const page=`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>黄金世界 · 科研点与实飞</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:4vw 4vw 8vw;max-width:1420px;background:#07131f;color:#dfecf6;font:16px/1.68 system-ui;font-variant-numeric:tabular-nums}
h1,h2,p{margin:0 0 .55em}h1{font-size:clamp(26px,4vw,50px);letter-spacing:.03em}h2,summary{font-size:19px;letter-spacing:.04em}
small,p,td:first-child{color:#a6bfd2}small{letter-spacing:.13em}summary,output,.spend,b{color:#ffda84}.gain{color:#6be0cb}
section,details{border:1px solid #294358;border-radius:12px;background:#0d2032;padding:clamp(12px,1.6vw,25px)}
section{margin:1.6em 0}main,form{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(440px,100%),1fr))}
form{grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr))}input{accent-color:#ffc365;width:100%}
label{display:block}output{float:right}button{color:#bbe7f8;border:1px solid #366280;border-radius:7px;background:none;padding:8px 14px;cursor:pointer}
summary{cursor:pointer;font-weight:600}table{margin-top:12px;width:100%;border-collapse:collapse;font-size:14px;text-align:right}td,th{padding:6px 2px;border-top:1px solid #203b50}td:first-child{font-size:.84em;text-align:left}td:last-child{width:22%;padding-left:10px}th{text-align:left;font-weight:500}i{display:block;height:6px;background:#58c8c6;border-radius:5px}
#out{margin-top:.6em}tr:hover{background:#19354a}p{max-width:55em}@media(max-width:550px){td:last-child{display:none}table{font-size:12px}}
</style><body><small>ASTRA　/　${release}　　W3</small><h1>金曜星的 20 TP 能走多远？</h1>
<p>首扫 +${a.scan}，初降 +${a.land}，第一次反光比较 +${a.experiment}。三处取样和剖面留作证据。两条实飞路线在下方逐笔列出。</p>
<section><h2>试算价格与起始余额</h2><p>从抵达金曜星前算起，假定还没在这里领过奖。先完成反光比较和两档滑行，先装 E1，再装 D1。每件设备只领一次首测。调整这里不会改变下方实测记录或游戏存档。</p>
<form id="budget">
${[['start','抵达前',35,160],['element','元素分析仪',cost('E1'),80],['gravity','轨道测重仪',cost('D1'),80]].map(([k,n,v,max])=>`<label>${n}<output for="${k}"></output><input type="range" min="0" max="${max}" value="${v}" id="${k}"></label>`).join('')}
</form><p id="out" aria-live="polite"></p>
<button id="empty">从零起步</button> <button id="basic">砾舟只取一处</button> <button id="restore">恢复网页实测价格</button></section>
<main>${route('web','网页 · 完整调查')}${route('offline','断网单页 · 只做基础观测')}</main>
<p>模拟步在重新载入后重新计时。基础比较免费。旧设备定价不变，当前 ${a.tech.length} 项全装 ${a.cost} TP，全部首测共 ${a.first} TP。实飞示例只计途中实际发生的动作。</p>
<script>
const form=document.querySelector('#budget'),result=document.querySelector('#out');
function calculate(){
  const [a,b,c]=Array.from(form.querySelectorAll('input'),input=>{
    input.previousElementSibling.value=input.value+' TP';
    return +input.value;
  });
  const ready=a+${a.base},next=ready-b+${reward('E1')};
  result.textContent='首次探索后有 '+ready+' TP。'+(ready<b?'安装 E1 还差 '+(b-ready)+' TP。':
    'E1 首测后余 '+next+' TP。'+(next<c?'安装 D1 还差 '+(c-next)+' TP。':'D1 首测后余 '+(next-c+${reward('D1')})+' TP。'));
}
form.oninput=calculate;
document.querySelector('#empty').onclick=()=>{form.querySelector('input').value=0;calculate()};
document.querySelector('#basic').onclick=()=>{form.querySelector('input').value=1;calculate()};
document.querySelector('#restore').onclick=()=>{form.reset();calculate()};
calculate();
</script></body></html>`;
writeFileSync('reports/gold-review.html',page);
console.log('Verified both replay ledgers. Open reports/gold-review.html.');
