import {voyageTech,voyageCodes,materials} from './voyage.mjs';
import {voyagePlate,comparisonPlot} from './voyage-art.mjs';

const worlds=['amber','prism'];
const samples=(r,id)=>[...materials.values()].filter(s=>s.id===id&&r.field(s.key).paired);
const reported=(r,tech)=>r.evidence.find(e=>e.tech===tech);
const origin=(r,k)=>k==='N4'?'双星联合':r.sky.label(k==='A4'?'amber':'prism');
export function voyageNetwork(r,selected){
  const cards=voyageCodes.map(k=>{
    const t=voyageTech[k],owned=r.has(k),done=!!reported(r,k);
    const n=t.sites.filter(key=>r.voyage.stock(key)==='ready').length;
    const badge=done?'已归档':owned?'待出报告':t.cost+' TP';
    const status=owned?'已装配':n===2?'精炼完成':'部件 '+n+' / 2';
    return `<button data-tech="${k}" data-owned="${owned}" data-done="${done}" aria-pressed="${selected===k}">
      <small>${k}　/　${origin(r,k)}<em>${badge}</em></small>
      ${voyagePlate(k)}<b>${t.name}</b><span>${t.effect}</span><i>${status}</i></button>`;
  }).join('');
  const canCompare=worlds.every(id=>samples(r,id).length);
  return `<div id="voyageNetwork">${cards}<button id="compareWorlds">跨星剖面对照　↗<small>${canCompare?'移动游标对照两条测线':'两星各配对一处即可使用'}</small></button></div>`;
}

function component(r,key){
  const s=materials.get(key),stock=r.voyage.stock(key),f=r.field(key);
  if(!r.sky.resolved(s.id))return `<div class="voyagePart"><div><small>${r.sky.label(s.id)}</small>
    <span>来源待探测 → ${s.part}</span></div>
    <button data-refine="${key}" data-stock="missing" disabled>待探测</button></div>`;
  const action={raw:'精炼',used:'已装配',ready:'已精炼',
    missing:f.sample?'待测 N':f.section?'待采 F':'待采测'}[stock];
  return `<div class="voyagePart"><div><small>${s.world} · ${s.name}</small>
    <span>${s.resource} → ${s.part}</span></div>
    <button data-refine="${key}" data-stock="${stock}" ${stock!=='raw'?'disabled':''}
      aria-label="${action} · ${s.part}">${action}</button></div>`;
}

export function voyageReport(r,e){
  const lines=r.voyage.lines(voyageTech[e.tech].sites);
  const values=e.stats.map(s=>e.tech==='N4'?s.depth:s.slope);
  const metric=e.tech==='N4'?'车下与最高点的落差':'测线上最大坡角';
  const format=v=>e.tech==='N4'?v.toFixed(3)+' u':v.toFixed(1)+'°';
  return `${comparisonPlot(lines)}<span class="voyageReading">${metric}　${lines[0].label} ${format(values[0])}，
    ${lines[1].label} ${format(values[1])}。相差 ${format(Math.abs(values[0]-values[1]))}。</span>`;
}
export function voyageDetail(r,k,confirming,busy){
  const t=voyageTech[k],owned=r.has(k),report=reported(r,k),can=r.available(k);
  const parts=t.sites.map(key=>component(r,key)).join('');
  const missing=r.requirements(k).filter(v=>!v.met);
  const parents=missing.filter(v=>v.tech);
  const need=parents.map(v=>`<button data-inspect="${v.tech}">${v.tech} · ${v.label} ↗</button>`).join('');
  const raw=t.sites.some(key=>r.voyage.stock(key)==='missing');
  const action=report?'返回驾驶':owned?'生成对照报告':confirming?'确认安装':
    missing.length?'待备齐材料与依据':can?'研究并安装　·　'+t.cost+' TP':'还差 '+(t.cost-r.balance)+' TP';
  const desc=report?'报告已存入科学档案。在太空中在航线中规划下一段航行。':
    owned?'比较两个地标的实测剖面，首次归档可获得 '+t.reward+' TP。':
    confirming?`装配两件部件并扣除 ${t.cost} TP，剩余 ${r.balance-t.cost} TP。样本和剖面保留。`:
    t.sites.some(key=>!r.sky.resolved(materials.get(key).id))?'在深空研究中查找信号。定位后飞抵星系，或用 S4 分辨行星。':
    raw?'在航线中选星系，在机动中选地标。放车后在同一地标按住「采集」两秒采样，点「测地形」记录剖面。':
    missing.some(v=>v.site)?'每件部件可免费精炼一次。确认安装时才会消耗部件。':
    parents.length?'先在对应设备页生成对照报告。':t.use;
  return `<div class="labCaption"><span>${k}　/　星际科研</span><span>${owned?'已安装':confirming?'确认研究':origin(r,k)}</span></div>
    <h2>${t.name}</h2><div class="voyageGain">${t.effect}</div>
    <div class="voyageParts">${parts}</div>
    ${need?'<div class="voyageNeeds">还需取得'+need+'</div>':''}
    <div class="labFinding"><span>${t.result}</span><b>${report?'已归档':'首次 +'+t.reward+' TP'}</b></div>
    ${report?voyageReport(r,report):''}<p>${desc}</p>
    <div class="labActions">${confirming?'<button id="labCancel">取消</button>':''}
      <button id="labAction" class="labPrimary" ${!owned&&!can||busy?'disabled':''}>${action}</button></div>`;
}

export function crossLab(r){
  const menus=worlds.map(id=>{
    const world=r.sky.label(id);
    const options=samples(r,id).map(s=>`<option value="${s.key}">${s.name}</option>`).join('');
    return `<label>${world} <select id="${id}Trace" ${options?'':'disabled'}>${options||'<option>待配对</option>'}</select></label>`;
  });
  return `<div id="crossLab" class="labList"><button data-tech="N4">‹　星际科研</button>
    <h2>跨星剖面对照</h2><div class="traceMenus">${menus.join('')}</div>
    <div id="tracePlot"></div><input id="traceCursor" type="range" min="0" max="120" value="60" aria-label="沿测线移动游标">
    <output id="traceReading" for="traceCursor"></output>
    <p>每条测线以车轮下方为原点，向车头和车尾各延伸 1.2 u。高度相对于各自行星的基准面。</p></div>`;
}

export function bindCrossLab(page,r){
  const menus=page.querySelectorAll('select'),cursor=page.querySelector('#traceCursor');
  const chart=page.querySelector('#tracePlot'),reading=page.querySelector('#traceReading');
  function update(){
    const lines=r.voyage.lines([...menus].map(m=>m.value));
    if(!lines){
      cursor.hidden=true;
      reading.textContent='需要两个外星地标，每颗行星各一处。按住「采集」取样，测地形。无需安装设备。';
      return;
    }
    chart.innerHTML=comparisonPlot(lines);
    const svg=chart.querySelector('svg'),mark=document.createElementNS(svg.namespaceURI,'path');
    mark.setAttribute('stroke','#ffffffad');
    svg.append(mark);
    cursor.max=lines[0].section.profile.length-1;
    cursor.oninput=()=>{
      const i=+cursor.value,ratio=i/cursor.max;
      const [a,b]=lines.map(l=>l.section.profile[i]);
      mark.setAttribute('d','M'+(50+250*ratio)+' 24V92');
      const pos=ratio===.5?'车下':(ratio<.5?'后方 ':'前方 ')+Math.abs(2.4*ratio-1.2).toFixed(2)+' u';
      reading.textContent=pos+'　·　珀沙星 '+a.toFixed(3)+' u　·　晶潮星 '+b.toFixed(3)+' u　·　高度差 '+Math.abs(a-b).toFixed(3)+' u';
    };
    cursor.oninput();
  }
  for(const m of menus)m.onchange=update;
  update();
}
