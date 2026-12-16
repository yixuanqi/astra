import {version} from './version.mjs';
import {createPerfLog} from './perf-log.mjs';

const $=id=>document.getElementById(id);
const preference='astra-device-pace-v1';
const hints={
  eco:'减少绘制次数，使用流畅画质和较低分辨率。切换后恢复原画质。',
  balanced:'每秒最多绘制 30 帧，适合长途巡航。',
  smooth:'每秒最多绘制 60 帧，操作更连贯，耗电可能增加。',
  auto:'从 30 帧开始。持续掉帧时降到 24 帧，稳定后再尝试恢复。',
  native:'跟随浏览器刷新。高刷屏上可能增加发热和耗电。'
};
export function deviceMode() {
  try {return localStorage.getItem(preference);} catch {return null;}
}
function clock(ms) {
  const seconds=Math.floor(ms/1000);
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}

export function createEnergy(quality,change) {
  const log=createPerfLog(), panel=$('energy');
  const buttons=panel.querySelectorAll('[data-pace]');
  let temporary=false, startupDrawMs=0;
  function sync() {
    for (const button of buttons) {
      const selected=button.dataset.pace===quality.mode;
      button.setAttribute('aria-pressed',selected);
      if (selected) $('paceNow').textContent=button.firstChild.data+(quality.cap?' · '+quality.cap+' FPS':'');
    }
    $('detail').disabled=quality.mode==='eco'||quality.limited;
    $('paceHelp').textContent=hints[quality.mode]+(temporary?' 本次选择仅在本页有效。':'');
  }
  function render() {
    if (!panel.open) return;
    const r=log.report(), rows=r.samples.filter(s=>s.intervals).slice(-36);
    $('perfTime').textContent=clock(r.activeMs);
    $('perfFps').textContent=r.intervals?r.fps.toFixed(1):'—';
    $('perfP95').textContent=r.intervals?r.p95Ms.toFixed(1):'—';
    $('perfStalls').textContent=r.stalls;
    $('exportPerf').disabled=!r.intervals;
    const max=Math.max(50,...rows.map(s=>s.p95Ms));
    $('perfCurve').setAttribute('points',rows.map((s,i)=>
      (i*360/Math.max(1,rows.length-1))+','+(36-33*s.p95Ms/max)).join(' '));
    $('perfRange').textContent=rows.length<2?'飞行 10 秒后显示趋势':
      '分段 P95 · 最近 '+clock(rows.at(-1).atMs-rows[0].atMs+rows[0].activeMs)+' · 峰值 '+maxObserved(rows)+' ms';
  }
  function maxObserved(rows){return Math.max(...rows.map(s=>s.p95Ms)).toFixed(1);}
  for (const button of buttons) button.onclick=()=>{
    quality.select(button.dataset.pace);
    try {localStorage.setItem(preference,quality.mode);temporary=false;} catch {temporary=true;}
    change();
  };
  panel.ontoggle=()=>{
    if (!panel.open) return;
    render();
    panel.scrollIntoView({block:'nearest'});
  };
  $('resetPerf').onclick=()=>{
    log.reset();
    render();
    $('perfNotice').textContent='已清空本次性能记录。继续飞行后开始计时。';
  };
  $('exportPerf').onclick=()=>{
    const report={format:'astra-performance',schema:1,version,startupDrawMs,...log.report()};
    try {
      const link=document.createElement('a');
      link.download='ASTRA-performance-'+version+'-'+Date.now()+'.json';
      link.href=URL.createObjectURL(new Blob([JSON.stringify(report)],{type:'application/json'}));
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      link.click();
      $('perfNotice').textContent='已请求保存 JSON，请在下载列表中确认。报告仅保存在本机。';
    } catch {
      $('perfNotice').textContent='浏览器无法下载。请保留本页并记录上方读数。';
    }
  };
  return {log,sync,render,startup(ms){startupDrawMs=Math.round(ms*10)/10;}};
}
