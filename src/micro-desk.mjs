import {particle,particleName,features,lens,stack,bindStack} from './micro-art.mjs';

const control={key:'control',material:'封装气泡',site:'非生物参照',reading:'B1 内置标本'};
const sand={key:'sand',id:'ochre',material:'中层细砂',site:'断层西壁',reading:'取自已复查的砂砾层'};
const pressed=on=>' aria-pressed="'+!!on+'"';
const disabled=on=>on?' disabled':'';
const n=i=>String(i+1).padStart(2,'0');
const modes=['light','dark'];
const labels=['明场','暗场'];
const guesses=[
  ['bubble','圆环都能用气泡解释'],
  ['certain','砂中的压印已能确认为化石'],
  ['possible','有生命活动的可能，仍需独立证据'],
  ['kin','两处结构相似，足以证明同源']
];
const link=(key,label)=>`<button data-slide="${key}">${label} ↗</button>`;
export function microSummary(file){
  if(file.solved)return '已核验 · 回看形态与参照';
  if(file.ready)return '比较两处记录与气泡';
  return file.observations.length?'显微复查 '+file.observations.length+' 处 · 对照形态':'在 B1 里重看旧样本';
}

export function createMicroDesk({research,discovery,state,samples,page,show,changed,install,strata,ice}){
  const book=research.micro;
  const specimens=()=>[...samples(),...(research.strata.file.readings.bed?[sand]:[]),control];
  const wallKnown=()=>discovery.info('ochre').scanned||discovery.info('ochre').landed||
    state.landed==='ochre'||research.strata.file.sites.some(s=>s.sample||s.section);
  const at=key=>specimens().find(s=>s.key===key);
  const title=s=>s===control||s===sand?s.site:discovery.name(s.id);
  const q=id=>page.querySelector('#'+id);
  let key,choice,views,mode,origin,source,hypothesis='',feedback='',dark=true,marked=false;
  let last;
  function signature(){
    const file=book.file,rock=research.strata.file;
    return JSON.stringify([research.has('B1'),research.persistent,file.observations,file.solved,file.water,file.sandParticle,
      rock.readings.bed,rock.solved,samples().map(s=>[s.key,s.tick,s.normal,title(s)]),discovery.info('ochre').scanned,
      discovery.info('ochre').landed,state.landed]);
  }
  function slide(k,from='gear'){
    if(!research.has('B1'))return install();
    origin=from;
    key=k??specimens()[0].key;choice=null;mode='light';views=new Set();
    const s=at(key);
    if(s?.id==='blue')source=s.key;
    show('scope');
  }
  function scope(){
    const sample=at(key),file=book.file;
    if(!sample||!research.has('B1'))return '<div class="labList"><h2>样本显微</h2><p>来源有变化，请重新选择样本或检查 B1。</p><button id="toMicro">回到生命微光</button></div>';
    const options=specimens().map(s=>`<option value="${s.key}" ${s.key===key?'selected':''}>${title(s)} · ${s.material}</option>`).join('');
    const prior=research.evidence.find(e=>e.sample===key);
    const archived=file.observations.filter(x=>x.key===key);
    const seen=i=>archived.some(r=>r.particle===i);
    const selected=choice!==null;
    const reading=archived.find(x=>x.particle===choice);
    const grains=Array.from({length:sample===control?1:6},(_,i)=>{
      const g=particle(sample,i,mode==='dark');
      return `<button aria-label="观察颗粒 ${i+1}" data-grain="${i}" data-seen="${seen(i)}"${pressed(choice===i)}
        style="left:${g.x}%;top:${g.y}%">${g.svg}<span>${n(i)}${seen(i)?' ✓':''}</span></button>`;
    }).join('');
    const light=modes.map((m,i)=>`<button data-light="${m}"${pressed(mode===m)}>${labels[i]}${views.has(m)?' ✓':''}</button>`).join('');
    const observed=selected?`<b>${n(choice)} · ${particleName(sample,choice)}</b>　${features(sample,choice)[Number(mode==='dark')]}`:'先点选一颗微粒，再切换照明，留意边缘和内部。';
    const hint=reading?'双场已归档 · 模拟步 '+reading.tick:!selected?'每颗微粒独立记录':views.size<2?
      '再切换至'+(mode==='dark'?'明场':'暗场')+'复查这一颗。':'两种照明都看过了，可以记录。';
    const first=prior?'原首测 '+n(prior.particle)+' · '+particleName(sample,prior.particle)+' · 保留':
      sample===sand?'只复查中层，不推定化石年代。':sample===control?'气泡也会留下圆形轮廓。':'首测与后续复查分别保存。';
    return `<div id="labScope" data-key="${key}" data-material="${sample.id??'blue'}" data-mode="${mode}">
      <div id="labOptics"><div id="labSlide" aria-label="显微视野">${grains}</div></div>
      <div id="labScopeControls">
        <div class="labCaption">B1　/　生命科学</div><h2>样本显微</h2>
        <select id="labSpecimen" aria-label="选择样本">${options}</select>
        <p>${sample.site}　·　${sample.reading}</p>
        <div class="labActions">${light}</div>
        <div id="labObservation" role="status">${observed}<small>${hint}</small></div>
        <div class="labActions"><button id="labReturn">返回</button>
          <button id="labRecord"${disabled(reading||views.size<2)}>${reading?'已记录':prior||sample===sand||sample===control?'记录复查':'记录形态'}</button></div>
        <p class="microFirst">${first}</p>
        <button id="toMicro">生命微光　·　比对样本 ↗</button>
      </div></div>`;
  }
  function plate(s,r,label,missing){
    const i=r?.particle;
    const name=r?particleName(s,i)+' '+n(i):missing;
    return `<div class="microPlate"><strong>${label}</strong>${lens(s,i,dark,marked)}
      <b>${name}</b><span>${r?features(s,i)[Number(dark)]:''}</span></div>`;
  }
  function shelf(file,water,bed){
    const marine=water.length?water.map(s=>{
      const rings=file.observations.filter(r=>r.key===s.key&&r.shape==='ring').length;
      return `<div><span>${s.site} · ${s.material}<small>${rings?'见环形颗粒 '+rings+' 处':'寻找薄边围成的圆环'}</small></span>${link(s.key,'观察水样')}</div>`;
    }).join(''):'<div>在 '+discovery.name('blue')+' 溅落，按 E 放车，停稳后按住 F 两秒采集海水，再收车回舱。</div>';
    const wall=bed?`<div><span>断层西壁 · 中层细砂<small>中层复查于模拟步 ${bed.tick}</small></span>${link('sand','观察细砂')}</div>`:
      `<div>${wallKnown()?
        '到断层西壁，给样本配上剖面，停稳后复查中层。':'到 ASTR-010，从层状沉积中寻找细砂。'}</div>`;
    return `<div class="microShelf"><h3>样本与来源</h3>${marine}${wall}
      <div><span>非生物参照<small>仪器内置 · 封装气泡</small></span>${link('control','观察气泡')}</div>
      <button id="microStrata">时间的痕迹 · 查看地层 ↗</button></div>`;
  }
  function comparison(file,water,bed){
    const current=water.find(s=>s.key===(file.solved?file.water:source))||water.find(s=>s.key===file.water)||water[0];
    source=current?.key;
    const rings=k=>file.observations.filter(o=>o.key===k&&o.shape==='ring').sort((a,b)=>a.particle-b.particle);
    const pair=rings(current?.key);
    const switcher=water.length>1&&!file.solved?`<select id="microWater" aria-label="比对水样">${water.map(s=>`<option value="${s.key}" ${current===s?'selected':''}>${s.site} · ${s.material}</option>`).join('')}</select>`:
      `<b>${current?current.site+' · '+current.material:'水样未带回'}</b>`;
    const target=file.observations.find(r=>r.key==='control');
    const trace=rings('sand').find(r=>r.particle===file.sandParticle);
    const top=[[sand,trace,'中层细砂'],[control,target,'气泡'],[current,pair[1],'另一颗水样微粒']].filter(([,r])=>r);
    return `<section class="microCompare" aria-label="并排比对">
      <div class="microToolbar">${switcher}<div><button data-pair="light"${pressed(!dark)}>明场</button>
        <button data-pair="dark"${pressed(dark)}>暗场</button>
        <button id="microMarks"${pressed(marked)}${disabled(!dark||!pair.length&&!file.sand)}>标出点群</button></div></div>
      <div class="microPlates">${plate(current,pair[0],'同份水样 · 一','待找到圆环')}
        ${plate(current,pair[1],'同份水样 · 二','待找到另一颗')}
        ${plate(sand,trace,'中层细砂',bed?'待找到压印':'待复查层位')}
        ${plate(control,target,'非生物参照','待观察气泡')}</div>
      <p>${marked&&dark?'金色短弧标出暗场下两组特征的位置。请与气泡的平滑边缘对照。':
        '同一倍率 · 只并排显示已记录的环形结构和参照。切换照明，看看哪些细节会一起出现。'}</p>
      ${stack(current,pair[0]?.particle,top)}
    </section>`;
  }
  function catalog(file){
    if(!file.observations.length)return '';
    const list=file.observations.map(r=>{
      const s=at(r.key);
      if(!s)return '';
      const label=particleName(s,r.particle);
      return `<div class="microEntry">${lens(s,r.particle,false)}${lens(s,r.particle,true)}
        <span>${s.site} · ${s.material}<b>${n(r.particle)}　${label}</b>
        <small>明场 / 暗场　·　模拟步 ${r.tick}</small></span>
        <button data-revisit="${r.key}" data-point="${r.particle}">回看</button></div>`;
    }).join('');
    return `<details id="microCatalog"><summary>全部复查记录 · ${file.observations.length} 处</summary>${list}</details>`;
  }
  function interpretation(file){
    if(file.solved)return `<section id="microConclusion" tabindex="-1"><h3>生命活动的可能性值得追查</h3>
      <p>同一水样里的两颗微粒各有两组亮点，三点靠近，另两点隔开。西壁细砂中的残弧也有相似的凹坑。平滑气泡能解释圆形轮廓，解释不了这些重复细节。</p>
      <p>压印可列为候选微化石。矿物生长和后期改变仍有可能造成相似形态。仅凭这些形态无法确认生命或同源。</p>
      <p>${research.strata.file.solved?'地层限定了沉积时间，压印形成于何时仍待查证。':'中层保留了水流的痕迹，年代需另查地层。'}如果取样深度不同，这种排列还会出现吗？</p>
      <button id="microIce">冰下世界 · 比较深度 ↗</button></section>`;
    return `<div class="microJudge"><h3>这些痕迹能说明什么？</h3>
      <div>${guesses.map(([id,text])=>`<button data-life="${id}"${pressed(id===hypothesis)}>${text}</button>`).join('')}</div>
      <button id="verifyMicro"${disabled(!hypothesis)}>核验判断</button>
      <p id="microFeedback" tabindex="-1" role="status">${feedback}</p></div>`;
  }
  function desk(){
    const file=book.file,bed=research.strata.file.readings.bed;
    const water=samples().filter(s=>s.id==='blue');
    const inside=research.has('B1')?
      `<div class="microGrid"><div>${comparison(file,water,bed)}${interpretation(file)}</div>
        <div>${shelf(file,water,bed)}${catalog(file)}</div></div>`:
      `<div class="microIntro"><h3>圆形轮廓从何而来？</h3><p>把旧水样放回显微仪，看看两种照明下，能不能找到反复出现的结构。气泡也有一圈亮边。</p>
      <p>${water.length?'样本架上的水样可以直接复查。':'可在 '+discovery.name('blue')+' 放出探测车，停稳后按住 F 两秒取水。'}${bed?'已留存中层细砂。':''}</p>
      <button id="microInstall">查看 B1 · 样本显微 ↗</button><button id="microStrata">查看地层 ↗</button></div>`;
    return `<div id="microDesk" data-count="${file.observations.length}" data-ready="${file.ready}" data-solved="${file.solved}">
      <header><h2>生命微光</h2><span>B1　/　显微比对</span><button id="microBack">科学档案</button></header>${inside}</div>`;
  }
  function render(tab){
    last=signature();
    return tab==='scope'?scope():desk();
  }
  function open(){
    if(book.file.solved)hypothesis='';
    feedback='';
    show('micro');
  }
  // The two lighting views belong to this particle on this specific slide.
  // Observation history is read-only unless the player presses Record.
  function pick(i){
    if(choice!==i)views=new Set();
    choice=i;views.add(mode);
  }
  function redraw(tab,focus,message){
    const stack=q('microStack')?.open&&[q('microTop').value,q('microAngle').value];
    const top=page.scrollTop,inner=q('labScopeControls')?.scrollTop,list=q('microCatalog')?.open;
    show(tab,message);
    if(stack&&q('microStack')&&q('microTop').options[stack[0]]){
      q('microStack').open=true;
      q('microTop').value=stack[0];q('microTop').onchange();
      q('microAngle').value=stack[1];q('microAngle').oninput();
    }
    if(list&&q('microCatalog'))q('microCatalog').open=true;
    if(inner&&q('labScopeControls'))q('labScopeControls').scrollTop=inner;
    page.scrollTop=top;
    const node=focus&&page.querySelector(focus);
    if(node&&!node.disabled)node.focus({preventScroll:true});
  }
  function bind(){
    bindStack(q('microStack'));
    if(q('labSpecimen'))q('labSpecimen').onchange=e=>slide(e.target.value,origin);
    if(q('microWater'))q('microWater').onchange=e=>{
      source=e.target.value;feedback='';marked=false;redraw('micro','#microWater');
    };
  }
  function handle(b){
    const {light,grain,slide:target,life,pair,revisit,point}=b.dataset;
    if(b.closest('#microStack'))return;
    if(b.id==='openMicro'||b.id==='toMicro')return open();
    if(b.id==='microBack')return show('archive');
    if(b.id==='microInstall')return install();
    if(b.id==='microStrata')return strata();
    if(b.id==='microIce')return ice();
    if(b.id==='labReturn')return back();
    if(target)return slide(target,'micro');
    if(revisit){
      slide(revisit,'micro');pick(Number(point));show('scope');return;
    }
    if(light||grain!=null){
      if(light){mode=light;if(choice!==null)views.add(mode)}
      if(grain!=null)pick(Number(grain));
      redraw('scope',light?'[data-light="'+light+'"]':'[data-grain="'+grain+'"]');
    }else if(b.id==='labRecord'){
      if(choice===null||views.size!==2)return;
      const result=book.observe(key,choice,state.tick,[...views]);
      redraw('scope',null,result.message+(result.points?'　+'+result.points+' TP':''));
      q('labObservation')?.setAttribute('tabindex','-1');
      q('labObservation')?.focus({preventScroll:true});
      changed();
    }else if(pair||b.id==='microMarks'){
      if(pair)dark=pair==='dark';
      else marked=!marked;
      if(!dark)marked=false;
      redraw('micro',pair?'[data-pair="'+pair+'"]':'#microMarks');
    }else if(life){
      hypothesis=life;feedback='';
      redraw('micro','[data-life="'+life+'"]');
    }else if(b.id==='verifyMicro'&&hypothesis){
      const result=book.verify(hypothesis,source);
      feedback=result.missing==='sand'&&!wallKnown()?'请先到 ASTR-010 复查沉积层，找一份细砂样本。':result.message;
      if(result.ok)hypothesis='';
      redraw('micro');
      const notice=q('microConclusion')??q('microFeedback');
      notice.focus({preventScroll:true});notice.scrollIntoView({block:'nearest'});
      changed();
    }
  }
  function back(){if(origin==='micro')open();else install()}
  function refresh(tab){
    if(last===signature())return false;
    const el=document.activeElement;
    const focus=el?.id&&page.contains(el)?'#'+el.id:null;
    feedback='';
    if(book.file.solved)hypothesis='';
    if(tab==='scope'){choice=null;views=new Set()}
    redraw(tab,focus);
    return true;
  }
  return {render,slide,handle,bind,open,back,refresh};
}
