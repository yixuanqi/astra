import {flightGalaxy,systemAt} from './catalog.mjs';
import {fieldSite,fieldSites} from './field-research.mjs';
import {iceDepths} from './ice-core.mjs';

const $=id=>document.getElementById(id);
const drift=flightGalaxy.find(b=>b.id==='drift');
const table=fieldSites.find(s=>s.key==='drift:4');

// Only cite observations already made. The five depths are sampling options,
// not a prediction of what the microscope will reveal.
export function trailReading(file,micro,entry){
  if(file.linked)return '水样与冰芯里都记录过相似的微粒。它们随尘埃落下，还是另有来路？另一处钻孔能帮我们排查污染。';
  if(file.solved)return '冰芯的 '+file.marked+' m 层出现了成组亮点。用海水、细砂和对照样本检验这个相似之处，形状相似还不能证明同源。';
  if(file.views.length)return '已有 '+file.views.length+' 层的明暗场记录。把每一层的圆环和亮点与表面冰样对照，哪一层最不同？';
  if(file.cores.length)return '已封存 '+file.cores.length+' 份分层冰样。取齐五层后，用 B1 逐层复查。微粒只在表面，还是也埋在冰里？';
  if(entry.paired)return '冰芯和地形剖面指向了同一个取样点。趁探测车还在这里，从表面和深处各取一份冰样。';
  if(entry.sample)return '这块冰芯还缺少位置参照。回到层冰台测地形，给它配上一份剖面。';
  if(micro.water)return '海水留样里有两颗带双圈和成组亮点的微粒。若它们曾随尘埃落下，在远方的冰层里也能找到吗？';
  return '海水会把微粒带走，积冰却可能把它们一层层封住。若两地都落过同一场尘埃，冰下会留下什么？';
}

export function createIceTrail({state,rover,research,discovery,navigation,menu,ui,dock,deploy,title}){
  const guide=$('trailGuide');
  let tracking=false;
  const water=()=>[...rover.samples].reverse().find(r=>r.id==='blue') ??
    discovery.evidence.find(e=>e.type==='sample'&&e.id==='blue');
  const confirmed=()=>state.landed==='drift'||discovery.info('drift').landed||discovery.info('drift').scanned;
  function atTable(){
    if(state.landed!=='drift')return false;
    const v=drift.position.map((x,i)=>state.position[i]-x),length=Math.hypot(...v);
    return fieldSite('drift',v.map(x=>x/length))===table;
  }
  function route(){
    if(rover.state||systemAt(state.position).id!=='home'||state.landed&&state.landed!=='drift')return;
    menu('planner',{id:'drift',site:confirmed()?table.key:null,trail:true});
  }
  function step(){
    const car=rover.state;
    if(car?.id==='drift'&&fieldSite(car.id,car.normal)===table)return 'field';
    if(car)return 'dock';
    if(systemAt(state.position).id!=='home')return 'away';
    if(!state.landed)return 'plan';
    if(state.landed!=='drift')return 'lift';
    return atTable()?'deploy':'transfer';
  }
  function open(record){
    const file=research.ice.file,entry=research.field(table.key);
    // The frozen link cites a specific first slide, possibly from an older water sample.
    const cited=file.water&&discovery.evidence.find(e=>e.type==='sample'&&e.key===file.water);
    const source=cited||(record?.id==='blue'?record:water());
    if(!source)return;
    $('trailSource').textContent=discovery.name('blue')+' · '+source.material;
    $('trailWater').textContent=(cited?'比对留样 · ':'')+source.reading;
    $('trailTarget').textContent=discovery.name('drift')+(confirmed()?' · 层冰台':' · 冰层候选');
    $('trailLayers').hidden=!confirmed()&&!file.cores.length;
    $('trailUnknown').hidden=!$('trailLayers').hidden;
    $('trailLayers').replaceChildren(...iceDepths.map(depth=>{
      const cell=document.createElement('span');
      const read=file.views.some(v=>v.depth===depth),taken=file.cores.some(c=>c.depth===depth);
      cell.textContent=depth+' m';
      cell.dataset.status=read?'已观察':taken?'已取样':'待取样';
      return cell;
    }));
    $('trailFinding').textContent=trailReading(file,research.micro.file,entry);
    const stage=title()||file.solved||file.cores.length===iceDepths.length?'review':step();
    const [label,tip]={
      dock:['回舱并追踪冰层',state.landed==='drift'?'回舱后选择层冰台转场。':'收车后按住升空，再点「冰层航路」。不会自动起飞。'],
      away:['查看星际航线','先返回本地星系，再打开日志里的冰海线索。'],
      lift:['追踪冰层 · 返回驾驶','按住升空，离开地表后点「冰层航路」。'],
      plan:['预览冰层航路',confirmed()?'已选层冰台。确认后再降落。':'可先扫描，也可尝试降落，确认地表后再转场。'],
      transfer:['预览层冰台转场','前往层冰台后放车，停稳再采集。'],
      deploy:['放车调查','停稳后按住采集两秒，再测地形。打开「冰下世界」分层取样。'],
      field:['打开分层取样','采集和测地形可按任意顺序完成。'],
      review:[file.linked?'重看跨星比对':'查看冰层研究',title()?'开始探索后可从日志继续追踪。':'在冰下世界复查取样记录和显微证据。']
    }[stage];
    const action=$('trailAction');
    action.textContent=label;
    action.disabled=stage==='dock'&&rover.state.phase!=='drive';
    $('trailTip').textContent=tip;
    $('trailIce').hidden=stage==='review'||stage==='field';
    $('trailStop').textContent=tracking?'停止追踪':'稍后再看';
    action.onclick=()=>{
      if(stage==='review'||stage==='field')return menu('book','ice');
      if(stage==='away')return menu('routes');
      tracking=true;
      if(stage==='plan'||stage==='transfer')return route();
      menu();
      if(stage==='dock')dock();
      else if(stage==='deploy')deploy();
      else ui.tell(tip);
    };
  }
  $('trailIce').onclick=()=>menu('book','ice');
  $('trailStop').onclick=()=>{tracking=false;menu(title()?'book':null)};
  $('bookTrail').onclick=()=>menu('trail');
  guide.onclick=()=>{
    if(!state.landed||state.landed==='drift'&&!atTable())route();
    else menu('trail');
  };
  let last='';
  function update(){
    if(tracking&&rover.state?.id==='drift'&&rover.state.phase==='drive'&&fieldSite('drift',rover.state.normal)===table){
      tracking=false;
      ui.tell('层冰台 · 按住采集，再测地形，停稳后点取芯',5000);
    }
    if(!tracking||rover.state||state.warning||navigation.active&&!state.landed||systemAt(state.position).id!=='home'){
      guide.hidden=true;
      return;
    }
    // The ship cannot move on its support. Recompute the field only on touchdown.
    const key=state.landed||'flight';
    if(key!==last){
      last=key;
      guide.textContent=key==='flight'?'冰层航路 ›':key!=='drift'?'冰层 · 先升空':atTable()?'层冰台调查 ›':'转场层冰台 ›';
    }
    guide.hidden=false;
  }
  function log(){
    $('bookTrail').hidden=!water();
    $('bookTrail').textContent='冰海线索 · '+(research.ice.file.linked?'重看跨星比对':'从海水追到冰层')+'  ›';
  }
  function sample({record,site}){
    const button=$('sampleTrail'),id=record?.id??site?.id;
    button.hidden=!(id==='blue'&&record||id==='drift'&&water());
    if(button.hidden)return;
    const linked=research.ice.file.linked;
    const first=$('sampleQuestion').textContent.startsWith('显微镜使用同区域')?'显微镜使用同区域的首次留样。':'';
    $('sampleQuestion').textContent=first+(linked?'两地的微粒形态相似，怎样排除偶然？':
      id==='blue'?'这瓶水里的微粒，会不会也封在远方的冰层里？':'这里的冰层会留下那瓶海水里也有的微粒吗？');
    button.textContent=linked?'重看冰海比对 ›':'冰海线索 · '+discovery.name('drift')+'  ›';
    button.onclick=()=>menu('trail',record);
  }
  return {sample,log,open,update,get tracking(){return tracking;}};
}
