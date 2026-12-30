import {fieldSites,fieldSite} from './field-research.mjs';
import {groundDistance} from './field-guide.mjs';
import {systemAt} from './catalog.mjs';
import {iceDepths,iceProfile} from './ice-core.mjs';
import {section,view,citedSlides,references} from './ice-art.mjs';

const $=id=>document.getElementById(id);
const site=fieldSites.find(s=>s.key==='drift:4');
const disabled=on=>on?' disabled':'';
const pressed=on=>' aria-pressed="'+!!on+'"';
const find=(list,d)=>list.find(item=>item.depth===d);
const label=d=>d?d+' m 冰芯':'表面冰样';
const choices=[['surface','只是表面沾染'],['kin','三处结构必定同源'],['deposit','检验外来物质沉积'],['native','确认冰下原生生命']];

export function iceSummary(file){
  if(file.linked)return '重看冰芯与旧样本';
  if(file.solved)return '已定位 · 跨星比对';
  if(file.ready)return '核验异常层';
  return file.cores.length?'取样 '+file.cores.length+' · 双场 '+file.views.length:'寻找封在冰里的痕迹';
}
function route(state,car,known){
  if(car?.id==='drift'&&car.phase==='drive'&&known){
    const set=car.destination?.key===site.key;
    const distance=groundDistance('drift',car.normal,site.normal);
    return `<button id="iceBeacon"${pressed(set)}>${set?'取消指向':'指向层冰台'} · ${distance.toFixed(2)} u</button>`;
  }
  if(car)return '<small>收车后可规划落点</small>';
  if(state.landed&&state.landed!=='drift')return '<small>升空后可查看航路</small>';
  if(systemAt(state.position).id!=='home')return '<small>先返回本地星系</small>';
  return `<button id="icePlan">${known?'预览落点':'查看航路'} ↗</button>`;
}
function fieldNote(confirmed,entry,car,at,full){
  if(!confirmed)return '仍可回看旧记录。扫描 ASTR-009 或着陆后可选择落点。';
  if(full)return '同一孔位的五份样本已封存。'+(car?'收车后可在 B1 复查。':'比较各层的暗场，找出内圈和点群一起出现的位置。');
  if(car?.id!=='drift')return '在层冰台附近放车，靠近地标，停稳后从日志分层取样。';
  if(fieldSite(car.id,car.normal)?.key!==site.key)return '沿指针开到层冰台，或收车后用机动面板转场。';
  if(!at)return '等探测车完全停稳后再打开日志。';
  if(!entry.paired)return (!entry.sample?'按住采集两秒取得层状冰芯。':'')+
    (!entry.section?'测地形留下剖面。':'')+'配对后即可选层取样。';
  return '地标样本与剖面已配对。选择深度，分别取样。收车后可进 B1 复查。';
}
function cuts(file,depth){
  return iceDepths.map(d=>{
    const core=find(file.cores,d),record=find(file.views,d),pin=file.marked===d;
    return `<button data-depth-pick="${d}"${pressed(depth===d)}>
      <b>${pin?'<em aria-label="已标记">⚑</em>':''}${d?d+' m':'表面'}</b>
      <span>${core?core.temperature+'°':'未取'}</span>
      <span>${record?record.rings:'—'}</span>
      <strong>${record?record.groups:'—'}</strong></button>`;
  }).join('');
}
function compare(file,micro,slides,reason,choice){
  const missing=[!micro.water&&'同一水样的两颗环形微粒',!micro.sand&&'中层细砂的环状压印',!micro.control&&'封装气泡'].filter(Boolean);
  return `<div class="iceCross"><div class="iceLine"><h3>跨星比对</h3><button id="iceMicro"${disabled(reason)}>生命微光 ↗</button></div>
    <p>${missing.length?'B1 还缺'+missing.join('、')+'。可先在本孔判断层位。':'旧样本 · 暗场放大图。比较内缘与三点、两点的排列，留意气泡的边缘。'}${reason?' '+reason+'。':''}</p>
    <div class="iceRefs">${references(file,slides)}</div>
    ${!file.solved?'':file.linked?
      `<div id="iceHypothesis"><b>待检验 · 一次外来沉积？</b><p>冰中点群与水样的排列相似，细砂上也有对应的小坑。如果它们随物质迁徙到这里，同期沉积在别处的冰里也可能留下痕迹。</p>
        <p>可在别处取芯，对照沉积纹层，并排查取样污染和非生物成因。单孔不能确定年代、迁徙方向或生命同源。</p></div>`:
      `<h3>哪些解释值得追查？</h3><div class="iceIdeas">${choices.map(([id,text])=>
        `<button data-ice-theory="${id}"${pressed(id===choice)}>${text}</button>`).join('')}</div>
        <button id="icePropose">核对假说</button>`}
    </div>`;
}

export function createIceDesk({research,discovery,state,rover,menu,enterLab,researchBlock}){
  const book=research.ice,button=$('bookIce'),root=$('iceDesk'),panel=$('panel');
  let depth=0,dark=false,seen=new Set(),origin,choice='',last;
  function confirmed(){
    const info=discovery.info('drift');
    return info.scanned||info.landed||state.landed==='drift';
  }
  function header(){
    button.setAttribute('aria-expanded',String(!root.hidden));
    button.innerHTML=root.hidden?'<b>冰下世界</b><span>'+iceSummary(book.file)+'</span><i aria-hidden="true">↗</i>':
      '<b>‹　观测日志</b><span>冰下世界</span>';
  }
  function render(focus){
    const file=book.file,micro=research.micro.file,car=rover.state,entry=research.field(site.key);
    const installed=research.has('B1'),known=confirmed(),reason=researchBlock();
    const slides=citedSlides(file,micro);
    const signature=JSON.stringify([file,slides,entry,known,discovery.info('drift').scanned,installed,reason,research.persistent]);
    if(focus===null&&signature===last)return;
    // A withdrawn slide can leave all categories present with a different
    // particle on display. Do not carry a pending choice to the new images.
    if(signature!==last)choice='';
    last=signature;
    const core=find(file.cores,depth),reading=find(file.views,depth);
    const usable=core&&installed&&!reason,visible=reading||usable;
    const next=JSON.stringify([depth,core,!!visible]);
    if(origin!==next){
      origin=next;seen.clear();dark=false;
    }
    if(visible)seen.add(dark?'dark':'light');
    const keys=list=>list.map(item=>item.depth).join(',');
    Object.assign(root.dataset,{depth,cores:keys(file.cores),views:keys(file.views),marked:file.marked??'',
      ready:file.ready,solved:file.solved,linked:file.linked});
    header();
    if(!known&&!entry.sample&&!entry.section){
      root.innerHTML=`<div class="iceIntro"><small>ASTR-009　/　冰层调查</small><h2>冰里藏着什么？</h2>
        <p>落到冰面上的东西，过了很久还会留在原地吗？</p><p>在本地星系扫描 ASTR-009 或尝试着陆。确认地表后，可从这里预览落点。</p>
        ${route(state,car,false)}</div>`;
      return;
    }
    const at=book.at(car),profile=reading||(usable?iceProfile(depth):null);
    const pinned=file.marked===depth;
    const note=!core?'未取样':!installed?'需要 B1 样本显微':!profile?reason:
      dark?profile.groups?`${profile.groups} 个环里还有一圈细边，亮点三颗挨着，另两颗隔开。`:'只有光滑单圈，未见成组亮点。':
      `看见 ${profile.rings} 个圆环。切到暗场查看内部。`;
    const canTake=at&&entry.paired&&!core;
    const old=$('iceOrigin')?.open&&focus!=='pick';
    root.innerHTML=`<div class="iceLine"><h2>层冰台 <small>${discovery.info('drift').scanned?'静夜流浪星 · ':''}ASTR-009</small></h2>
      ${route(state,car,known)}</div>
      <p class="iceRoute">${fieldNote(known,entry,car,at,file.cores.length===iceDepths.length)}${research.persistent?'':' · 仅本次保留'}</p>
      <div class="iceColumns">
        <div class="iceCard">
          <div class="iceLine"><h3>中心孔 · 约 16.8 m</h3><small>向下为深</small></div>
          <div class="iceLog">${section(file,depth)}
            <div class="iceCuts"><div><span>层位</span><span>冰温 °C</span><span>环</span><span>带点群</span></div>${cuts(file,depth)}</div></div>
          <div class="iceLine"><span>${depth?label(depth):'表面 · 0 m 对照'}</span>
            <button id="iceTake"${disabled(!canTake)}>${core?'已封存':depth?'取出冰芯':'复取表冰'}</button></div>
          <details id="iceOrigin"${old?' open':''}><summary>样本来源 · ${entry.paired?'地标已配对':'等待配对'}</summary>
            <p>区域冰样记录当地冰厚，地标的「层状冰芯」供资源研究。两者均无取样深度。此处单独复取表面冰样，并在中心孔选层取芯。</p>
            ${core?`<p>地标首样 · 模拟步 ${core.sample.tick}　取样 · ${core.tick}${reading?'　显微 · '+reading.tick:''}</p>
              <p>孔位法线 ${core.bore.map(x=>x.toFixed(3)).join(' / ')}<br>停车法线 ${core.normal.map(x=>x.toFixed(3)).join(' / ')}</p>`:''}
          </details>
        </div>
        <div class="iceCard">
          <div class="iceLine"><h3>B1 · ${label(depth)}</h3><small>${reading?'双场已归档':core?core.temperature+' °C':'等待样本'}</small></div>
          <div class="iceScope">${view(profile,dark)}
            <div><div class="iceLights">${['light','dark'].map((key,i)=>`<button data-ice-light="${key}"${disabled(!visible)}${pressed(dark===!!i)}>${i?'暗场':'明场'}</button>`).join('')}</div>
              <p>${note}</p>
              ${installed?'':`<button id="iceInstall"${disabled(reason)}>查看 B1 ↗</button>`}
              <button id="iceRead"${disabled(!usable||reading||seen.size!==2)}>${reading?'已记录':'记录双场'}</button>
            </div>
          </div>
          <p>哪一层的圆环同时有内圈和两组亮点？标出它，再对照表面与上下冰层。</p>
          <div class="iceLine"><button id="iceMark"${disabled(!reading||pinned)}>${pinned?'已标记':file.marked===null?'标记此层':'改标此层'}</button>
            <button id="iceVerify">核验${file.marked===null?'层位':' '+file.marked+' m'}</button></div>
        </div>
      </div>
      <p id="iceFeedback" role="status" tabindex="-1"></p>
      ${file.solved?`<div id="icePeak"><b>${file.marked} m · 点群集中层</b>
        <p>五处取样中，只有这一截出现带内圈和点群的结构。表面与上下邻层都未见。尚未取样的深度仍是空白，单凭形态不能证明生命。改标会撤回判断。</p></div>`:''}
      ${compare(file,micro,slides,reason,choice)}
      ${file.solved?'<button id="iceOriginNext" aria-haspopup="dialog">生命之源 · 比对两孔 ↗</button>':''}`;
    if(focus&&focus!=='pick')root.querySelector(focus)?.focus({preventScroll:true});
  }
  function open(){
    root.hidden=false;
    panel.classList.add('readingIce');
    panel.setAttribute('aria-label','冰下世界');
    origin=null;choice='';
    render();
    root.scrollTop=0;panel.scrollTop=0;
    button.focus({preventScroll:true});
  }
  function close(){
    if(root.hidden)return;
    root.hidden=true;root.replaceChildren();panel.classList.remove('readingIce');
    header();
    if(panel.dataset.section==='book')panel.setAttribute('aria-label','观测日志');
  }
  button.onclick=()=>{
    if(root.hidden)return open();
    close();menu('book');
    if(!$('bookTrail').hidden)$('bookTrail').focus({preventScroll:true});
    else button.focus();
  };
  root.onclick=e=>{
    const b=e.target.closest('button');
    if(!b||b.disabled)return;
    const {depthPick,iceLight,iceTheory}=b.dataset,car=rover.state;
    if(b.id==='icePlan')return menu('planner',{id:'drift',site:confirmed()?site.key:null});
    if(b.id==='iceMicro'||b.id==='iceInstall')return enterLab(b.id==='iceMicro'?'micro':'B1');
    if(b.id==='iceBeacon'){
      if(car?.id!=='drift'||car.phase!=='drive')return;
      car.destination=car.destination?.key===site.key?null:site;
      return render('#iceBeacon');
    }
    if(depthPick!==undefined){
      depth=Number(depthPick);render('pick');
      root.querySelector('[data-depth-pick="'+depth+'"]')?.focus({preventScroll:true});
      return;
    }
    if(iceLight){
      dark=iceLight==='dark';
      return render('[data-ice-light="'+iceLight+'"]');
    }
    if(iceTheory){
      choice=iceTheory;
      render('[data-ice-theory="'+choice+'"]');
      $('icePropose').scrollIntoView({block:'nearest'});
      return;
    }
    const result=b.id==='iceTake'?book.take(depth,car):
      b.id==='iceRead'&&!researchBlock()?book.inspect(depth,state.tick,[...seen]):
      b.id==='iceMark'?book.mark(depth):b.id==='iceVerify'?book.verify():
      b.id==='icePropose'?book.propose(choice):null;
    if(!result)return;
    render();
    const message=$('iceFeedback');
    if(!message)return;
    if(b.id==='icePropose')$('icePropose')?.after(message);
    message.textContent=result.message;
    if(b.id==='iceTake'||b.id==='iceRead')return;
    const target=result.ok&&(b.id==='iceVerify'?$('icePeak'):b.id==='icePropose'?$('iceHypothesis'):null)||message;
    target.tabIndex=-1;target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest'});
  };
  return {open,close,refresh(){if(root.hidden)header();else render(null)}};
}
