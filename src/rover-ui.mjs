import {workshop} from './catalog.mjs';
import {siteAt,terrainLabel,groundDistance} from './field-guide.mjs';
import {fieldSite,allFieldSites as fieldSites} from './field-research.mjs';
import {canyonHome,outcrop} from './rock.mjs';
import {roverConfig as cfg,surfaceRegion} from './rover.mjs';
import {flightConfig} from './tuning.mjs';
import {originRange,originMin,originMax} from './origin.mjs';
import {createSurfaceLab} from './surface-lab.mjs';
import {archCenter,echoBayNormal} from './echo-bay.mjs';
import {diveConfig,passageTarget} from './dive.mjs';

const $ = id=>document.getElementById(id);
const axis = n=>Math.max(-1,Math.min(1,n || 0));
const canDrive = phase=>phase==='drive' || phase==='return';

// Door and ramp overlap. Describe the moving part in the foreground,
// in reverse order on the way in, even when deployment was cancelled.
function bayStage(s) {
  if (s.phase==='recall') return '返回舱前';
  const out=s.phase==='deploy', t=s.transfer;
  if (t<cfg.travelStart) {
    if (out) return t<.17?'开启舱门':'展开坡道';
    return t>.17?'收起坡道':'关闭舱门';
  }
  if (t<cfg.travelEnd) return out?'驶出船舱':'倒车入舱';
  if (out) return t<.866?'收起坡道':'关闭舱门';
  return t>.866?'开启舱门':'展开坡道';
}

const coords = ({lat,lon})=>Math.abs(lat).toFixed(2)+'°'+(lat<0?'S':'N')+
  '  '+Math.abs(lon).toFixed(2)+'°'+(lon<0?'W':'E');
const text = (node,value)=>{ if (node.textContent!==value) node.textContent=value; };
const element = (tag,value)=>{
  const el=document.createElement(tag);
  el.textContent=value;
  return el;
};

function fieldConsole(rover,research,tell){
  const lab=createSurfaceLab(research,tell),panel=document.createElement('div');
  panel.id='surfaceLab';
  panel.innerHTML=`
    <div id="bayNeedle">
      <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15"/>
        <path d="M16 5 23 24 16 20 9 24Z" fill="currentColor" stroke="none"/></svg>
      <span></span>
    </div>
    <button id="roverEcho" aria-label="回声测绘" title="开启或关闭回声测绘 (G)" aria-pressed="false">
      <svg class="toolIcon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12Q12 23 21 12M6 9Q12 17 18 9M9 6Q12 10 15 6M3 21 10 19 15 21 21 19"/></svg>
      <span>回声测绘</span><kbd>G</kbd>
      <svg class="depthTrace" viewBox="0 0 100 15" preserveAspectRatio="none" aria-hidden="true"><path/></svg>
    </button>
    <button id="roverBeacon" aria-label="漂流信标" title="投放或收回信标 (I)" aria-pressed="false">
      <svg class="toolIcon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20 Q8 17 12 20 T20 20M8 16 11 7H13L16 16ZM7 4Q12 0 17 4"/><circle cx="12" cy="5" r="1"/></svg>
      <svg class="flowArrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21V3M5 11 12 3 19 11"/></svg>
      <span>漂流信标</span><kbd>I</kbd><small></small>
    </button>
    <div id="trim" hidden>
      <button id="shallower" aria-label="减小目标深度" title="减小目标深度 ([)">↑<kbd>[</kbd></button>
      <div><small>目标深度</small><b></b></div>
      <button id="deeper" aria-label="增大目标深度" title="增大目标深度 (])">↓<kbd>]</kbd></button>
    </div>
    <button id="diveMode" hidden title="下潜或上浮 (V)">
      <svg class="toolIcon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 6q2-2 5 0t5 0 5 0 5 0M12 9v11m-6-6 6 6 6-6"/></svg>
      <span>下潜</span><kbd>V</kbd>
    </button>`;
  $('roverPanel').append(panel);
  const data=$('hud').dataset, echo=$('roverEcho'), buoy=$('roverBeacon'), needle=$('bayNeedle');
  const echoName=echo.querySelector('span'), trace=echo.querySelector('.depthTrace path');
  const buoyName=buoy.querySelector('span'),flow=buoy.querySelector('.flowArrow'),baseline=buoy.querySelector('small');
  const direction=needle.querySelector('svg'), target=needle.querySelector('span');
  const diveMode=$('diveMode'),trim=$('trim'),depthTarget=trim.querySelector('b');
  const depth=document.createElement('div');
  depth.id='depthGauge';depth.hidden=true;
  depth.innerHTML='<div><i></i><b></b></div><span></span>';
  $('roverReading').after(depth);
  const diveHelp=element('p','浅水潜航　海面点「下潜」，再按一次上浮。用「调浅」和「调深」以 6 m 为一档调整压载目标。近底自动控深，限深 '+diveConfig.limit+' m。可紧急上浮，返航和回舱前会先脱离岩拱。沿指针穿过水下拱洞，测量两侧的海床深度。');
  $('roverHelp').append(diveHelp);
  const help=element('p','已装设备可切换回声测绘，投放或收回信标。横穿流带、冰脊或岩层，至少行驶 0.15 u。信标箭头表示流向、风向或尘粒漂移方向，上方显示车旁读数，下方保留投放时的读数。返航时自动收起设备。');
  $('roverHelp').append(help);
  $('roverHelp').append(element('p','海拔以星球基准面为零，纵坡沿车头方向测量。陡坡会自动降速，横坡可侧滑，按制动刹停。上岸前请先上浮，海水采样、浮标与下潜仅在海面可用。'));
  const bearing=(s,to)=>{
    const dot=a=>a[0]*to[0]+a[1]*to[1]+a[2]*to[2];
    return 'rotate('+Math.atan2(dot(s.right),dot(s.forward))+'rad)';
  };
  function key(code){
    const action={KeyV:'toggle',BracketLeft:'shallower',BracketRight:'deeper',KeyJ:'surface'}[code];
    if(action&&rover.state?.water&&research.has('V2')){
      if(rover.dive(action)){
        const d=rover.state.dive;
        if(d)tell(d.emergency?'紧急上浮':d.target===0?'正在上浮':code==='KeyV'?'已收起浮筒　·　前往水下岩拱':'目标深度 '+d.target+' m');
      }
      return true;
    }
    if(rover.state?.dive)return code==='KeyG'||code==='KeyI';
    if(code!=='KeyG' && code!=='KeyI')return false;
    return lab.toggle(rover.state,code==='KeyG'?'S1':'V1');
  }
  echo.onclick=()=>key('KeyG');buoy.onclick=()=>key('KeyI');
  diveMode.onclick=()=>key(rover.state?.dive?.target===0?'KeyJ':'KeyV');
  $('shallower').onclick=()=>key('BracketLeft');$('deeper').onclick=()=>key('BracketRight');
  let plotted;
  function update(s){
    const d=s?.dive;
    data.dive=d?'active':'off';
    data.diveDepth=d?.depth??0;data.diveTarget=d?.target??0;
    data.passage=d?.progress??0;data.diveBlocked=d?.blocked??'';
    depth.hidden=trim.hidden=!d;
    diveMode.hidden=diveHelp.hidden=!(s?.water&&research.has('V2'));
    panel.hidden=s?.phase!=='drive';
    if(panel.hidden){
      data.sonar=data.drifter='off';
      plotted=null;
      return;
    }
    const ashore=s.id==='blue'&&!s.water;
    echo.hidden=ashore||!!d||!research?.has('S1'); buoy.hidden=ashore||!!d||!research?.has('V1');
    help.hidden=echo.hidden && buoy.hidden;
    needle.hidden=!s.destination && !s.water && s.id!=='ochre';
    panel.classList.toggle('submersible',!diveMode.hidden);
    diveMode.setAttribute('aria-pressed',String(!!d));
    text(diveMode.querySelector('span'),!d?'下潜':d.target?'上浮':d.emergency?'上浮中':'急浮');
    text(diveMode.querySelector('kbd'),d?.target===0?'J':'V');
    if(d){
      const busy=!d.target;
      $('shallower').disabled=$('deeper').disabled=busy;
      diveMode.disabled=d.emergency;
      const destination=d.done?s.home:passageTarget(s);
      direction.style.transform=bearing(s,destination);
      text(target,['入口','岩拱','出口','火箭'][d.progress]);
      text(depthTarget,d.target+' m');
      depth.querySelector('i').style.width=(100*d.depth/diveConfig.limit)+'%';
      depth.querySelector('b').style.left=(100*d.target/diveConfig.limit)+'%';
      const status=d.returning?'脱离后返航':d.emergency?'紧急上浮':d.target===0?'正在上浮':
        d.blocked==='coast'?'抵达岸边　上浮后登岸':
        d.blocked==='arch'?(d.depth<=3.5?'驶离岩架再下潜':'拱顶遮挡　调深至 24 m'):d.blocked==='bottom'?'海床限深　沿坡前行':
        d.done?'已记录浅海通道':d.inArch?'穿越中　保持航向':['接近洞口','对准岩拱','驶向对岸'][d.progress];
      text(depth.querySelector('span'),status);
    }else if(s.destination){
      const distance=groundDistance(s.id,s.normal,s.destination.normal);
      direction.style.transform=bearing(s,s.destination.normal);
      text(target,distance<.1?'已抵达':s.destination.name+' '+distance.toFixed(1)+' u');
      diveMode.disabled=false;
    }else if(s.water){
      diveMode.disabled=false;
      // Point at a visible landmark, never at a hidden rock shelf or sample.
      const near=!!s.feature;
      direction.style.transform=bearing(s,near?archCenter:echoBayNormal);
      text(target,near?'海蚀拱门':'弧形礁群');
    }else if(s.id==='ochre'){
      direction.style.transform=bearing(s,s.canyon?outcrop:canyonHome);
      text(target,s.canyon?'浅色断层':'峡谷入口');
    }
    const {sonar,beacon}=s;
    data.sonar=!sonar?'off':sonar.done?'done':'active';
    data.drifter=!beacon?'off':beacon.done?'done':'active';
    echo.setAttribute('aria-pressed',String(!!sonar));
    buoy.setAttribute('aria-pressed',String(!!beacon));
    if(sonar){
      const last=sonar.trace.at(-1);
      if(last!==plotted){
        plotted=last;
        text(echoName,(s.water?'深 ':'厚 ')+last.value.toFixed(1)+' m');
        const points=sonar.trace.slice(-25);
        const y=p=>Math.min(14,1+p.value*(s.water ? .17 : .32)).toFixed(1);
        const path=points.map((p,i)=>(i?'L':'M')+(100-4*(points.length-i))+' '+y(p)).join('');
        trace.setAttribute('d',path+'H100');
      }
    }else text(echoName,'回声测绘');
    if(beacon){
      flow.style.transform=bearing(s,beacon.flow);
      text(buoyName,(beacon.localSpeed??beacon.initial).toFixed(1)+' m/s');
      text(baseline,'投放 '+beacon.initial.toFixed(1));
    }else text(buoyName,s.water?'投放浮标':workshop.get(s.id)?'布设尘标':'布设风标');
  }
  return {key,update,step:lab.step};
}

export function createRoverUI(rover,actions,discovery,research,guide) {
  const instruments=fieldConsole(rover,research,actions.tell);
  const hud=$('hud'), data=hud.dataset, controls={}, arrow=$('roverCompass').querySelector('path');
  const sample=$('roverScan'), progress=sample.querySelector('i');
  const measure=$('readTerrain');
  const bay=$('roverBay'), track=$('roverTrack'), dock=$('roverDock');
  const buttons={boost:['推进','前进'],cruise:['巡航','加速'],reverse:['减速','倒车']};
  const reading=$('roverReading').children;
  const relief=element('div','');
  relief.id='roverRelief';
  $('roverReading').after(relief);
  const ground=element('div','');
  ground.id='groundType';
  relief.before(ground);
  $('roverHelp').append(element('p','在同一地标采集并测量后，在前哨部署科研站。点「测地形」记录车头方向的剖面。在日志中对比剖面、查看地标或设置车头指引。回舱后在机动中可转场到另一处地貌。'));
  $('roverHelp').append(element('p','在地标附近按住「采集」两秒采集当地资源，测地形，先做哪项都可以。两份记录来自同一地标时，回舱后在科研舱查看地貌研究。安装设备后，在这颗星球的任一地标再点「测地形」实测。'));
  measure.onclick=()=>key('KeyN');
  let grounded=false, active=false, lastKey, material, lastReading, lastSurvey;
  const resourceCount=()=>fieldSites.reduce((n,site)=>n+Number(!!research?.field?.(site.key).sample),0);

  function release() {
    controls.drive=controls.turn=0;
    controls.scan=controls.brake=controls.boost=false;
  }
  function read(command) {
    const phase=rover.state?.phase;
    // Deployment ignores motion but needs the held inputs on its final
    // tick to disarm them until released. Docking never accepts controls.
    if (canDrive(phase) || phase==='deploy') {
      controls.drive=axis(command.drive);
      controls.turn=axis(command.turn);
      controls.brake=!!command.brake;
      controls.boost=!!command.boost;
      controls.scan=!!command.scan;
    } else release();
    return controls;
  }
  function key(code) {
    if (code==='KeyE' && (rover.state || grounded)) {
      if (rover.state) actions.dock();
      else actions.deploy();
    } else if(code==='KeyN' && rover.state) {
      const entry=guide.measure(rover.state);
      if(entry) {
        lastSurvey=research?.surveyField?.(entry,rover.state.tick);
        if(lastSurvey) {
          const {site,paired,points,reading}=lastSurvey;
          const next=!paired?'按住采集 '+site.resource:
            site.id==='diamond'?'已配对 · 回舱后打开科研舱 → 科学档案 → 晶光之境':site.id==='gold'?'已配对 · 回舱后打开科研舱 → 科学档案 → 物质与引力':
            !research.outposts?.stations.some(p=>p.key===site.key)?'在前哨建站':
            research.voyage?.stock(site.key)==='raw'?'回舱后打开科研舱 → 星际科研':'回舱后在科研舱查看科学档案';
          const message=paired&&site.id==='ochre'?(reading||site.name+' 已配对')+' · 在日志中复查岩层':
            paired&&site.key==='drift:4'?'层冰台已配对 · 停稳在日志中分层取芯':
            reading||site.name+' 已测 · '+next;
          actions.tell(message+(points?'　+'+points+' TP':''));
        } else actions.tell(entry.title+' · 高差 '+(entry.high-entry.low).toFixed(3)+' u　在日志中查看剖面');
      }
      else if(rover.state.dive)actions.tell('请上浮后测量地表');
    } else if (code==='KeyY' && rover.state) {
      if (canDrive(rover.state.phase)) actions.recall();
    } else return instruments.key(code);
    return true;
  }
  $('deployRover').onclick=()=>{ if (!rover.state && grounded) actions.deploy(); };
  dock.onclick=()=>{ if (rover.state) actions.dock(); };
  $('roverRecall').onclick=()=>key('KeyY');
  const touchPilot=matchMedia('(pointer:coarse)');
  let latest=null;
  function collected(record,site){
    latest={record,site,fieldRecord:site&&research.field(site.key).sample};
    return latest;
  }
  $('roverLog').onclick=()=>{
    // Keep the dedicated geological tools reachable during their field work.
    if($('roverLog').dataset.field==='true')return actions.book($('roverLog').dataset.ice==='true'?'ice':undefined);
    const item=latest??{record:rover.samples.at(-1)};
    if(item.record||item.site)actions.inspect(item);
    else actions.book();
  };
  function inspect({record,site,fieldRecord}){
    const field=site&&research.field(site.key);
    const saved=fieldRecord??field?.sample;
    const r=record??{id:site.id,...surfaceRegion(site.id,saved.normal)};
    const water=r.id==='blue'&&!!record;
    const ice=r.id==='drift';
    const label=record?r.material:site.resource;
    text($('sampleKind'),record?'区域样本  /  '+(water?'水体':ice?'冰原':'地表'):'地标资源');
    text($('sampleTitle'),label);
    text($('sampleLocation'),discovery.name(r.id)+'  ·  '+(record?r.site:site.name));
    text($('sampleCoords'),coords(r));
    text($('sampleObservation'),record?r.detail:field.paired?'这份资源已和同一地标的剖面配对。':'在这里测量地形，就能将这份资源与剖面配对。');
    text($('sampleReading'),record?r.reading:'地标资源 · '+site.resource);
    $('sampleExtra').hidden=!(record&&site);
    if(record&&site)text($('sampleExtra'),'同时取得 '+site.resource+' · '+(field.paired?'已配对':'可在此测量剖面'));
    // B1 stores one reference per zone. Never pass a rover coordinate key to it.
    const slide=record&&discovery.evidence.find(e=>e.type==='sample'&&e.id===r.id&&e.site===r.site);
    const same=slide&&slide.normal.every((x,i)=>x===r.normal[i]);
    const scope=$('sampleScope');
    scope.hidden=!slide;
    if(slide){
      const installed=research.has('B1');
      text(scope,(rover.state?'回舱':'')+(installed?'显微观察':'了解显微镜 B1'));
      scope.onclick=()=>actions.scope(slide.key);
    }
    const question=({
      深层水样:'深处的水和表层水含有相同的微粒吗？',
      上涌冷水:'被水流带上来的微粒，形状有什么共同点？',
      表层海水:'换到冷流带，水温和盐度会怎样变化？',
      荧光微粒:'发光的微粒，有没有重复出现的轮廓？',
      海盐晶粒:'盐晶之间，还藏着哪些形状的微粒？',
      融冰水:'冰下的水和远处的海水，哪一份更咸？'
    })[label]??(ice?'换个取样点，冰的纹理会一样吗？':'附近的颗粒也有相同的形状吗？');
    text($('sampleQuestion'),!record?'查看日志中的地标记录，了解配对进度。':
      (slide&&!same?'显微镜使用同区域的首次留样。':'')+question);
    text($('sampleArchive'),record?'全部样本':'查看日志');
    $('sampleArchive').onclick=()=>actions.book('samples');
    const grains=$('sampleGrains');
    grains.replaceChildren();
    $('specimen').style.setProperty('--fluid',water?'#53deec':ice?'#adcaff':'#f2b578');
    for(let i=0;i<22;i++){
      const grain=document.createElementNS('http://www.w3.org/2000/svg','circle');
      grain.setAttribute('cx',55+((i*17+Math.abs(r.lon))%39));
      grain.setAttribute('cy',(water?80:114)+((i*13+Math.abs(r.lat))%(water?52:19)));
      grain.setAttribute('r',water?.8+i%3*.4:1.5+i%4);
      grain.setAttribute('fill',i%3?'currentColor':'#fff');
      grains.append(grain);
    }
  }

  function mode(driving) {
    active=driving;
    // A tap can focus a rover button after pointerup. Hiding it during a
    // skipped draw must not consume the first Space press back on the ship.
    if(!driving && $('roverPanel').contains(document.activeElement)) document.activeElement.blur();
    release();
    hud.classList.toggle('roving',driving);
    $('panel').classList.toggle('roving',driving);
    $('roverPanel').hidden=$('roverHelp').hidden=!driving;
    $('stick').setAttribute('aria-label',driving?'拖动前进、倒车和转向':'拖动转向和俯仰');
    for (const [id,pair] of Object.entries(buttons)) text($(id),pair[Number(driving)]);
    text($('guide').querySelector('h1'),driving?'地表探索已暂停':'飞行已暂停');
    text($('guide').querySelector('small'),driving?'ASTRA　/　地表设置':'ASTRA　/　飞行设置');
    text($('shipToggle'),driving?'载具':'火箭');
  }

  function phaseChanged(phase) {
    const busy=!!phase && !canDrive(phase), out=phase==='deploy';
    const label=busy?(out?'收回':'跳过'):'快速回舱';
    hud.classList.toggle('transferring',busy);
    bay.hidden=!busy;
    text(dock.firstElementChild,label);
    dock.title=(busy?(out?'收回探测车':'跳过回舱动画'):label)+' (E)';
    if (busy) text($('roverTrip'),out?'下放探测车':'探测车回舱');
    const resume=busy?(out?'继续下放':'继续回舱'):phase?'继续驾驶':'继续飞行';
    text($('resume'),resume);
    $('close').setAttribute('aria-label',resume);
  }

  function transfer(s) {
    // Fast recall includes the fade. Its end and the start of docking
    // share a progress value, with no wall-clock timers during a pause.
    const recall=s.recallProgress ?? 0;
    const fade=s.phase==='recall' || recall>0 ? cfg.fadeSeconds : 0;
    const ratio=s.phase==='deploy' ? s.transfer :
      (fade*recall + cfg.transferSeconds*(1-s.transfer))/(fade+cfg.transferSeconds);
    text($('roverStage'),bayStage(s));
    track.firstElementChild.style.transform='scaleX('+ratio+')';
    track.setAttribute('aria-valuenow',String(Math.round(100*ratio)));
  }

  function update(state) {
    const s=rover.state;
    grounded=!!state.landed;
    if(s||active)instruments.update(s);
    if (!!s!==active) mode(!!s);
    // A held launch contact must stay captured until the actual pointerup.
    $('surfaceActions').hidden=active || (!grounded && !$('surfaceLaunch').classList.contains('pressed'));
    $('deployRover').hidden=!grounded || active;
    data.roverSamples=rover.samples.length;
    data.rover=s?.id ?? '';
    const phase=s?.phase ?? '';
    if (data.roverPhase!==phase) phaseChanged(phase);
    data.roverPhase=phase;
    data.roverTransfer=s?.transfer ?? 0;
    data.roverDeployment=s?.deployment ?? 0;
    data.roverFade=s?.fade ?? 0;
    data.roverRecallProgress=s?.recallProgress ?? 0;
    data.roverAligning=!!s?.aligning;
    data.sections=guide.entries.length;
    const field=phase==='drive'&&!s.dive&&research?.field?fieldSite(s.id,s.normal):null;
    const status=field&&research.field(field.key);
    if(!field||field.key!==lastSurvey?.site.key)lastSurvey=null;
    data.fieldSite=field?.key??'';
    data.fieldSampled=!!status?.sample;
    data.fieldPaired=!!status?.paired;
    data.fieldReading=lastSurvey?.reading??'';
    if (!s) {
      delete data.landmark;
      delete data.terrainHint;
      if (data.roverSite) {
        for (const name of ['Site','Speed','Range','Distance','Bearing','Lat','Lon','Progress','Sampled','Tick','Material','Elevation','Grade','Slope','Slip','Water','Terrain']) {
          delete data['rover'+name];
        }
      }
      return;
    }
    data.roverSite=s.site;
    data.roverTerrain=s.terrainKind;
    data.terrainHint=s.tractionHint;
    data.landmark=s.destination?.name??'';
    data.roverSpeed=s.speed; data.roverRange=s.range; data.roverDistance=s.distance;
    data.roverBearing=s.bearing; data.roverLat=s.lat; data.roverLon=s.lon;
    data.roverProgress=s.progress; data.roverSampled=s.sampled;
    data.roverTick=s.tick; data.roverMaterial=s.material;
    data.roverElevation=s.elevation;data.roverGrade=s.grade;data.roverSlope=s.slope;data.roverSlip=s.slip;data.roverWater=s.water;
    if (!canDrive(phase)) {
      transfer(s);
      return;
    }
    const device=field?.code&&research.has(field.code)?field.code:'';
    measure.hidden=!!s.dive||phase!=='drive';
    const measureLabel=device?device+' 实测':'测地形';
    if(measure.firstChild.nodeValue!==measureLabel+' ') {
      measure.firstChild.nodeValue=measureLabel+' ';
      measure.setAttribute('aria-label',device?device+' 实测并记录剖面':'记录地貌剖面');
      measure.title=(device?device+' 实测并记录剖面':'沿车头方向测量地形剖面')+' (N)';
    }
    const site=field??siteAt(s.id,s.normal);
    ground.hidden=!!s.dive;
    // A recorded prediction changes only the readout, never the controls
    // or the normal used by the rover and the field sampler.
    const trial=field?.key==='drift:4'&&research.origin.file;
    const pendingBore=trial?.plan&&!trial.bore;
    const distance=pendingBore?originRange(s):null;
    const boreHint=pendingBore&&(research.origin.at(s)?'已停稳 · 日志取旁孔':
      '距孔 '+distance.toFixed(3)+' u · '+(distance<originMin?'向外':distance>originMax?'靠近':'制动'));
    text(ground,boreHint?boreHint:lastSurvey?.reading?device+' 上次 · '+lastSurvey.reading.split(' · ')[0]:
      terrainLabel(s.id,s.terrainKind)+(s.tractionHint?' · '+s.tractionHint:''));
    relief.hidden=s.elevation<=0;
    if(!relief.hidden) {
      const slope=Math.round(s.grade);
      text(relief,'海拔 '+s.elevation.toFixed(3)+' u · 纵坡 '+(slope>0?'+':'')+slope+'°');
    }
    if(s.dive){
      const d=s.dive;
      lastReading=null;
      text($('roverSite'),'潜深 '+d.depth.toFixed(1)+' m');
      text(reading[0],'海床 '+d.bottom.toFixed(1)+' m');
      text(reading[1],d.pressure.toFixed(2)+' MPa');
    }else text($('roverSite'),s.feature || discovery.name(s.id)+' · '+(site?.name??s.site));
    if (!s.dive && lastReading!==s.reading) {
      lastReading=s.reading;
      const [temperature,property]=s.reading.split(' · ');
      text(reading[0],temperature);
      text(reading[1],property ?? '');
    }
    text($('roverCoords'),coords(s));
    text($('roverSpeed'),(s.speed<-.001?'倒车 ':'')+Math.abs(s.speed).toFixed(2)+' u/s');
    text($('roverDistance'),'行程 '+s.distance.toFixed(2)+' u');
    $('roverLog').dataset.ice=String(!!(!pendingBore&&status?.paired&&field.key==='drift:4'));
    $('roverLog').dataset.field=String(!!(pendingBore||status?.paired&&(field.id==='ochre'||field.key==='drift:4')));
    text($('roverLog').querySelector('span'),pendingBore?'日志 · 旁孔':field?.id==='ochre'&&status.paired?'样本 · 地层':
      field?.key==='drift:4'&&status.paired?'样本 · 取芯':'样本　'+(rover.samples.length+resourceCount()));
    arrow.style.transform='rotate('+s.bearing+'deg)';
    text($('roverRange'),'距火箭 '+s.range.toFixed(2)+' u');
    const back=phase==='return';
    const angle=Math.round(Math.abs(s.bearing));
    const contact=s.contact && s.tick-s.contact.tick<flightConfig.stepHz;
    const hit=contact && (s.contact.kind<0?'火箭':workshop.profile(s.id)==='diamond'?'晶柱':workshop.profile(s.id)==='gold'?'晶簇':workshop.profile(s.id)==='kiln'?'角砾岩':workshop.profile(s.id)==='rime'?'冰棱':workshop.profile(s.id)==='shoal'?'碎石':s.id==='dune'?
      (s.contact.kind===6?'风蚀岩柱':'砂砾'):s.id==='caldera'?
      (s.contact.kind===6?'玄武岩柱':'火山岩'):s.id==='brine'?
      (s.contact.kind===6?'盐柱':'盐晶'):s.id==='prism'?
      (s.contact.kind===6?'晶柱':s.contact.kind===1?'碎晶':'冰块'):s.id==='amber'?
      (s.contact.kind===6?'风蚀柱':s.contact.kind===1?'盐晶':'砂岩'):s.id==='ochre'?
      (s.contact.kind===6?'岩壁':s.contact.kind===1?'晶簇':'砾石'):s.contact.kind===4?'礁脊':s.contact.kind>1?'拱脚':
      s.id==='blue'?(s.contact.kind?'珊瑚':'礁石'):(s.contact.kind?'晶体':'冰山'));
    text($('roverBearing'),back?(s.aligning?'对接中 · 可接管':s.avoiding?'返航中 · 绕行':'返航中 · 可接管'):
      hit?'接触'+hit:Math.abs(s.slip)>.012?(s.slip<0?'向左侧滑':'向右侧滑'):
      s.grade*(s.speed<0?-1:1)>=cfg.steepGrade?'陡坡 · 低速':angle===180?'正后方':
      angle<2?'正前方':(s.bearing<0?'左转 ':'右转 ')+angle+'°');
    $('roverRecall').setAttribute('aria-pressed',String(back));
    const pct=Math.round(100*s.progress);
    const ashore=s.id==='blue'&&!s.water;
    const pending=field&&!status.sample;
    const previous=!pending&&(s.sampled||ashore&&!!field);
    if (s.sampleKey!==lastKey) {
      lastKey=s.sampleKey;
      material=lastKey && rover.samples.find(item=>item.key===lastKey)?.material;
    }
    sample.setAttribute('aria-disabled',String(ashore&&!pending));
    const hint=pending?field.resource:!status?.paired?'测地形':device?'点「测地形」实测 '+device:
      field?.id==='diamond'?'回舱后打开科研舱 · 晶光之境':field?.id==='gold'?'回舱后打开科研舱 · 物质与引力':field?.code?'回舱后在科研舱研究':research.voyage?.stock(field?.key)==='raw'?'回舱后在科研舱精炼':'已配对 · 在日志中回看';
    const action=ashore&&!field?'驶回海面':previous?(field?.resource||material||'此处')+'已采集':
      s.progress>0?'采集中 '+pct+'%':'按住采集 '+cfg.scanSeconds+' 秒';
    const touchHint=pending?hint:!status?.paired?'测地形配对':device?'测地形 · '+device:'日志查看配对';
    const note=field&&(pending||previous)?(touchPilot.matches?touchHint:hint):ashore?'采集水样':previous?'移至 '+cfg.sampleSpacing.toFixed(2)+' u 外':s.site;
    text($('roverAction'),action);
    text($('roverSample'),note);
    sample.setAttribute('aria-label',action+'，'+note);
    progress.style.transform='scaleX('+(previous?0:s.progress)+')';
    sample.classList.toggle('collected',previous);
  }

  function book() {
    const panel=$('roverSamples'), records=rover.samples, resources=resourceCount();
    $('entries').hidden=!!rover.state && !$('entries').childElementCount;
    panel.replaceChildren();
    panel.hidden=!resources && !guide.entries.length && !records.length && !rover.state && !research?.evidence.some(e=>['S1','V1','V2'].includes(e.tech));
    if (panel.hidden) return;
    panel.append(element('h2','区域样本 '+records.length+'　·　地标资源 '+resources));
    panel.append(element('p',!rover.persistent||!research.persistent?'存储不可用，新样本可能仅在本次飞行保留。':
      data.fieldSite||resources?'在同一地标按住采集两秒，再测地形记录剖面。回舱可查看科学档案。':
      rover.state?.id==='blue'&&!rover.state.water?'测地形可记录剖面。靠近地标可采集资源，驶回海面后可采水。':
      !records.length?'按住采集 '+cfg.scanSeconds+' 秒，留下此处的第一份样本。':'保留最近 '+cfg.sampleLimit+' 份。展开查看采样地点与读数。'));
    for (let i=records.length-1;i>=0;i--) {
      const r=records[i], row=document.createElement('details');
      row.open=i===records.length-1;
      row.append(element('summary',r.material+'　·　'+discovery.name(r.id)+' / '+r.site),
        element('small',coords(r)),element('p',r.reading),element('p',r.detail));
      const view=element('button','查看样本');
      view.onclick=()=>actions.inspect({record:r});
      row.append(view);
      panel.append(row);
    }
  }
  return {update,book,inspect,collected,read,release,key,step:instruments.step};
}
