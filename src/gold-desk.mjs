import {workshop,systemAt} from './catalog.mjs';
import {beamView,beamTable} from './diamond-desk.mjs';
import {metalWorlds,metalTech,goldStandard,carbonStandard} from './gold-science.mjs';
import {glyph} from './lab-art.mjs';

const world=id=>workshop.get(id).body;
const digits=(n,d=3)=>n.toFixed(d);
const percent=n=>digits(100*n,2)+'%';
const button=(attrs,label,disabled=false)=>`<button ${attrs} ${disabled?'disabled':''}>${label}</button>`;
const pick=(group,value,label,on)=>button(`data-${group}="${value}" aria-pressed="${on}"`,label);
const action=(id,label,on=true)=>button(`id="gold${id}" class="goldAction"`,label,!on);
const colors=['#ffdb81','#ecac5d','#c29782'];

export function metalNetwork(research,selected){
  return `<div id="metalNetwork"><h3>物质与引力</h3>
    <p>光学实验和双轨估算免费。仪器可在不同天体复用，每台只结算一次首测。</p>
    ${Object.entries(metalTech).map(([code,t])=>`<button class="labEquipment" data-tech="${code}" aria-pressed="${code===selected}">
    ${glyph(code)}<span><b>${code}　${t.name}</b><small>${research.requirements(code)[0].label}</small></span>
    <em>${research.has(code)?'已安装':t.cost+' TP'}</em></button>`).join('')}
    ${button('id="openGold"','前往实验台 ↗')}</div>`;
}

function optics(f,angle,selected){
  const ix=angle===15?0:1;
  const recorded=f.angles[ix],tilt=angle*Math.PI/180;
  const x=128-86*Math.sin(tilt),y=106-86*Math.cos(tilt);
  const contrast=f.angles.every(Boolean);
  return `<h3>反光从哪里来？</h3>
    <p>光源绕样本移动，接收器固定在 15° 入射时的镜面反射方向。比较同一份样本在两个入射角下的亮度变化。</p>
    <div class="goldBench">
    <svg viewBox="0 0 254 133" aria-label="相对法线 ${angle} 度入射，接收器固定">
      <path d="M128 12V105" stroke-dasharray="3 4" stroke="#799bac"/>
      <path d="M${x} ${y}L128 105 ${256-x} ${y}" stroke="#ffdb81" fill="none" stroke-width="2"/>
      ${angle===70?'<path d="M128 105L150 22" stroke="#99e8ea" stroke-dasharray="3 4"/><text x="170" y="57">散射光</text>':''}
      <circle cx="${x}" cy="${y}" r="7" fill="#ffde98" stroke="none"/>
      <path d="M140 21l21 6 3-10-21-6Z" stroke="#99e8ea" fill="#236878"/>
      <path d="M79 106h98l-7 9H86Z" fill="#b3873c" stroke="#ffd380"/>
      <path d="M69 119h119" stroke="#698c9a"/>
      <text x="19" y="48">${angle}°</text><text x="174" y="32">接收器</text>
    </svg>
    <div>${f.sites.map(({material,sample,name},i)=>`<div class="goldReading">${sample?material:name} <b>${recorded?.readings[i]??'—'}</b>
      <i style="--l:${recorded?.readings[i]??0}%;--ink:${colors[i]}"></i></div>`).join('')}</div>
    </div><div class="goldActions">${[15,70].map((v,i)=>pick('angle',v,v+'°'+(f.angles[i]?' · 已记录':' · 照明'),v===angle&&!!recorded)).join('')}</div>
    ${contrast?`<table><thead><tr><th>相对亮度</th><th>15°</th><th>70°</th><th>变化量</th></tr></thead><tbody>
      ${f.sites.map((s,i)=>`<tr><td>${s.material}</td><td>${f.angles[0].readings[i]}</td><td>${f.angles[1].readings[i]}</td>
      <td>${f.angles[0].readings[i]-f.angles[1].readings[i]}</td></tr>`).join('')}</tbody></table>`:''}
    ${f.compared?'<p class="goldFinding">薄片的高光变化最强，暗粉的反光更分散。单看明暗分不出成分。</p>':
      `<p>${f.ready?'哪种解释符合读数？':'先完成三个地标的配对。'}　首次比较 +${workshop.rewards('gold').experiment} TP</p>
      <div class="goldActions">${pick('reflect','purity','越亮越纯',selected==='purity')}${pick('reflect','texture','纹理改变反光',selected==='texture')}
      ${action('Compare','核对解释',contrast&&!!selected)}</div>`}`;
}

function instrument(r,tech,target,label,ready){
  if(r.has(tech))return action(target,label,ready);
  const t=metalTech[tech],short=t.cost-r.balance;
  const hint=!r.requirements(tech)[0].met?r.requirements(tech)[0].label:short>0?'还差 '+short+' TP，可首次扫描新天体。'+(r.sky.known('gold')?'金曜星只凭配对不加分，可去其他天体首次配对。':'也可以去未配对的地标取样和测绘。'):'可研究 · 首测 +'+t.reward+' TP';
  return `<div class="goldActions">${button('data-buy="'+tech+'"',t.name+' · '+t.cost+' TP ↗')}<small>${hint}</small></div>`;
}
function spectra(r,f){
  const rows=f.elements?.lines,crystal=f.id==='diamond',standard=crystal?carbonStandard:goldStandard;
  const title=crystal?'碳参照片':'金标准片';
  return `<h3>元素参照　/　E1</h3><p>将三处样本与${title}的三个模拟谱道对齐。每道相差不超过 3 格视为吻合。</p>
    ${rows?`<table><thead><tr><th>相对响应</th><th>α</th><th>β</th><th>γ</th><th>最大差</th></tr></thead>
    <tbody>${[standard,...rows.map(line=>line.spectrum)].map((s,i)=>`<tr><td>${i?f.sites[i-1].material:title}</td>
      ${s.map(x=>`<td>${x}</td>`).join('')}<td>${i?rows[i-1].deviation:'—'}</td></tr>`).join('')}</tbody></table>
      <p class="goldFinding">${crystal?'棱柱与薄片的三个通道都接近碳参照，谷中碎晶有偏差。元素相似也不能确定原子怎样排列。':rows.every(l=>l.deviation<=3)?'三处响应均接近高纯金参照，包含峡谷断面。':'碎砾的响应偏离金参照。细颗粒的外观相似，谱线却有差异。'}</p>`:
      instrument(r,'E1','Element','分析三份样本',f.ready)}`;
}
function gravity(r,f,preview){
  const {estimates:arcs,pair,density}=f;
  const refs=metalWorlds.filter(id=>id!==f.id&&r.sky.known(id));
  const other=refs.find(id=>r.metals.file(id).pair)??refs[0];
  const ref=other&&r.metals.file(other);
  const radius=world(f.id).radius;
  const tracks=arcs.map(a=>a.r);
  return `<h3>无推力弧段</h3>
    <div class="goldGravity">
      <svg viewBox="-96 -88 192 176" aria-hidden="true">
        <circle r="${radius*4}" fill="#a87833" stroke="#ffd383"/>
        ${[0,1].map(i=>`<circle r="${(tracks[i]??(radius+(i?12:4)))*4}" stroke="${tracks[i]?['#ffda88','#86e9eb'][i]:'#587180'}"
          stroke-dasharray="${tracks[i]?'none':'3 5'}"/>`).join('')}
        ${tracks.map((t,i)=>`<path d="M0 0h${t*4*(i?-1:1)}" stroke="#9bb1c9"/><circle cx="${t*4*(i?-1:1)}" r="4" fill="white" stroke="none"/>`).join('')}
      </svg>
      <div><p>在 O 选择环绕，建议高度 4 u 和 12 u。稳定后按 J 结束机动，松开推力和制动，滑行至少 3 秒，按 K 回到这里记录。</p>
      <small>两档相差至少 2 u。可先取高轨。半径变化与近圆偏差须在 1% 以内。</small></div>
    </div>
    <p>${pair?'两次估算吻合。':preview.message}</p>
    ${!pair?action('Weigh',arcs.length?'记录第二档':'记录第一档'):''}
    ${arcs.length?`<table><thead><tr><th>高度 u</th><th>中心距 r</th><th>切速 v⊥</th><th>估计 μ</th></tr></thead><tbody>
    ${arcs.map(a=>`<tr><td>${digits(a.height)}</td><td>${digits(a.r)}</td><td>${digits(a.speed,4)}</td><td>${digits(a.mu,4)}</td></tr>`).join('')}</tbody></table>
    <small>μ ≈ r × v⊥²，取七个时刻的中位数。参考半径 R = ${radius} u。</small>
    <details><summary>查看原始航迹</summary>${f.orbits.map((o,i)=>`<b>${digits(arcs[i].height)} u · 径向变化 ${percent(arcs[i].drift)}</b>
    ${o.frames.map(p=>`<div class="goldVector">T ${p.tick}　位置 ${p.position.map(x=>digits(x,5)).join(' / ')}<br>速度 ${p.velocity.map(x=>digits(x,6)).join(' / ')}</div>`).join('')}`).join('')}</details>`:''}
    ${pair?`<p class="goldFinding">免费估算 μ ≈ ${digits(pair.mu)}　·　μ/R³ ≈ ${digits(pair.density,4)}</p>`:''}
    ${pair&&ref?.pair?`<p>${world(f.id).name}的相对密度约为${world(other).name}的 ${digits(pair.density/ref.pair.density,2)} 倍。</p>`:''}
    <h3>轨道测重　/　D1</h3>
    ${density?`<div class="goldFinding">双轨相对差 ${percent(pair.error)}<br>
      动力学校核偏差 ${arcs.map(a=>percent(a.error)).join(' / ')}<br>平均 μ ${digits(pair.mu,5)}　·　μ/R³ ${digits(pair.density,6)}</div>
      <small>由滑行初段速度变化独立校核。密度为游戏内比较量，不能换算成真实材料密度。</small>`:
      instrument(r,'D1','Density','校核两条轨道',!!pair)}
    ${ref&&!ref.pair?`<p>可再去${world(other).name}量取两档轨道，比较相同方法下的密度。</p>`:''}`;
}

export function createGoldDesk({research:r,orbitLog,state,menu,select,page,show,changed}){
  const science=r.metals;
  const visible=()=>metalWorlds.filter(r.sky.known);
  let id,angle,reflectChoice,explanation,message,beam,facet,face;
  function choose(next){
    id=next;
    beam=next==='diamond'?science.file(next).beams.find(Boolean)?.angle??20:20;
    facet=2;face=null;
    angle=15;reflectChoice=explanation=message='';
  }
  function open(target){
    const list=visible();
    if(!list.length)return show('archive');
    choose(list.includes(target)?target:list.find(key=>world(key).system===systemAt(state.position).id)??list[0]);
    show();
  }
  function summary(){
    if(r.sky.known('diamond')&&world('diamond').system===systemAt(state.position).id)return diamondSummary();
    if(!r.sky.known('gold'))return '物质与引力 · 参照调查';
    const f=science.file('gold');
    return f.solved?'黄金世界 · 已核验':f.compared?'黄金世界 · 已比较反光':'黄金世界 · 比较样本';
  }
  function diamondSummary(){
    const f=science.file('diamond');
    if(f.solved)return '晶光之境 · 已核验';
    if(f.ready)return '晶光之境 · 转动光源';
    return '样本与剖面 · 已配对 '+f.sites.filter(s=>s.paired).length+' / 3';
  }
  function render(){
    const list=visible();
    if(!list.includes(id))choose(list[0]);
    if(!id)return button('id="goldBack"','返回科学档案');
    const f=science.file(id),local=systemAt(state.position).id===world(id).system;
    const g=id==='gold',crystal=id==='diamond',ready=f.compared&&f.density&&f.elements;
    const preview=orbitLog.capture(id,state);
    return `<section id="goldDesk" data-world="${id}" data-ready="${f.ready}" data-compared="${f.compared}" data-count="${f.orbits.length}" data-solved="${f.solved}">
    <header><button id="goldBack">‹ 科学档案</button><h2>${g?'黄金世界':crystal?'晶光之境':'物质与引力'}</h2>
    ${list.map(k=>pick('metal',k,world(k).name,k===id)).join('')}</header>
    ${crystal?`<div class="goldColumns crystalBench">${beamView(f,beam,facet)}
      ${beamTable(f,face,facet,beam,r.sky.known('gold')?science.file('gold'):null)}</div>`:''}
    <div class="goldColumns"><div>
      <small>01　/　地表实验</small><h3>${g?'镜面与细尘':crystal?'晶体薄片':'碎砾参照'}</h3>
      <p>同一地点按住 F 采样，按 N 取剖面。${crystal?'三处配对后可免费转动光源。折射判断只计一次，仪器可选。':g?'每处只存证，完成反光实验再计分。':'也可在卫星调查中复查粒径。'}</p>
      ${f.sites.map(s=>`<div class="goldRow"><span><b>${s.name}</b><small>${s.sample?s.material:'缺样本'} · ${s.section?'高差 '+digits(s.section.high-s.section.low)+' u':'缺剖面'}</small></span>
      ${button('data-landing="'+s.key+'"',s.paired?'已配对 ↗':'预览 ↗',!local||state.landed&&state.landed!==id)}</div>`).join('')}
      ${!local?button('id="goldRoute"','查看星系 ↗'):''}
      ${g?optics(f,angle,reflectChoice):''}${spectra(r,f)}
    </div><div><small>02　/　轨道复核</small>${gravity(r,f,preview)}
      ${!g?'':`<h3>能推断到哪一步？</h3>
      ${!ready?'<p>可先保留免费的亮度和轨道估算。进一步判断需比较反光，取得元素响应谱和双轨校核。</p>':`
      <div class="goldActions">${[['coating','只有表面镀层'],['whole','整颗星都是纯金'],['surface','三处样本富金，内部待查']].map(([v,t])=>pick('explain',v,t,explanation===v)).join('')}
        ${action('Verify','核验推断',!!explanation)}</div>`}
      ${f.solved?`<div id="goldConclusion"><b>明暗不同，响应相近</b>
        <p>镜面、峡谷断口和暗粉均接近高纯金参照。三处表层富金，不能由此判定整个内部的成分。</p>
        <p>两条轨道约束了平均密度。深处是否还有别的层次？这些物质又是怎样聚集在一起的？</p></div>`:''}`}
    </div></div></section>`;
  }
  function handle(b){
    if(b.id==='goldBack')return show('archive');
    if(b.dataset.metal){choose(b.dataset.metal);return show()}
    if(b.dataset.buy)return select(b.dataset.buy);
    if(b.dataset.landing)return menu('planner',{id,site:b.dataset.landing});
    if(b.id==='goldRoute')return menu('galactic',world(id).system);
    const top=page.scrollTop;
    let result;
    message='';
    if(id==='diamond'&&b.dataset.beam){beam=+b.dataset.beam;result=science.illuminate(beam)}
    else if(id==='diamond'&&b.dataset.facet)facet=+b.dataset.facet;
    else if(id==='diamond'&&b.dataset.face)face=+b.dataset.face;
    else if(id==='diamond'&&b.id==='diamondCompare')result=science.identify(face);
    else if(b.dataset.angle){angle=+b.dataset.angle;result=science.expose(angle)}
    else if(b.dataset.reflect)reflectChoice=b.dataset.reflect;
    else if(b.dataset.explain)explanation=b.dataset.explain;
    else if(b.id==='goldCompare')result=science.compare(reflectChoice);
    else if(b.id==='goldElement'||b.id==='goldDensity')result=science.analyze(b.id==='goldElement'?'E1':'D1',id,state.tick);
    else if(b.id==='goldVerify')result=science.verify(explanation);
    else if(b.id==='goldWeigh'){
      const observation=orbitLog.capture(id,state);
      result=observation.ok?science.weigh(observation.record):observation;
    }else return;
    if(result){message=result.message;changed()}
    show();page.scrollTop=top;
    const [key,value]=Object.entries(b.dataset)[0]??[];
    const next=page.querySelector(b.id?'#'+b.id:'[data-'+key+'="'+value+'"]');
    next?.focus({preventScroll:true});
    if(message){
      const target=next??page.querySelector(b.id==='diamondCompare'?'#diamondConclusion':b.id==='goldCompare'?'.goldFinding':b.id==='goldElement'?'.goldColumns:not(.crystalBench)>div:first-child table:last-of-type':
        b.id==='goldWeigh'?'.goldGravity':'.goldColumns>div:last-child .goldFinding:last-of-type');
      const feedback=document.createElement('div');
      feedback.id='goldMessage';feedback.setAttribute('role','status');feedback.textContent=message;
      const anchor=b.dataset.beam?next?.parentElement:target;
      (anchor??page.querySelector('#goldDesk header')).after(feedback);
      (b.id==='goldVerify'&&result.ok?page.querySelector('#goldConclusion'):feedback)?.scrollIntoView({block:'nearest'});
    }
    // Keep the optical diagram and its switches together in a short cockpit.
    if((b.dataset.beam||b.dataset.facet)&&matchMedia('(max-width:850px)').matches){
      page.querySelector('#crystalPath')?.scrollIntoView({block:'center'});
    }
  }
  return {open,handle,render,summary,diamondSummary,visible};
}
