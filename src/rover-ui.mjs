import {bodies} from './catalog.mjs';
import {roverConfig as cfg} from './rover.mjs';
import {flightConfig} from './tuning.mjs';

const $ = id=>document.getElementById(id);
const names = new Map(bodies.map(b=>[b.id,b.name]));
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

export function createRoverUI(rover,actions) {
  const hud=$('hud'), data=hud.dataset, controls={}, arrow=$('roverCompass').querySelector('path');
  const sample=$('roverScan'), progress=sample.querySelector('i');
  const bay=$('roverBay'), track=$('roverTrack'), dock=$('roverDock');
  const buttons={boost:['推进','前进'],cruise:['巡航','加速'],reverse:['减速','倒车']};
  const reading=$('roverReading').children;
  let grounded=false, active=false, lastKey, material, lastReading;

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
    } else if (code==='KeyY' && rover.state) {
      if (canDrive(rover.state.phase)) actions.recall();
    } else return false;
    return true;
  }
  $('deployRover').onclick=()=>{ if (!rover.state && grounded) actions.deploy(); };
  dock.onclick=()=>{ if (rover.state) actions.dock(); };
  $('roverRecall').onclick=()=>key('KeyY');
  $('roverLog').onclick=()=>actions.book();

  function mode(driving) {
    active=driving;
    release();
    hud.classList.toggle('roving',driving);
    $('panel').classList.toggle('roving',driving);
    $('roverPanel').hidden=$('roverHelp').hidden=!driving;
    $('stick').setAttribute('aria-label',driving?'拖动前进、倒车和转向':'拖动转向和俯仰');
    for (const [id,pair] of Object.entries(buttons)) text($(id),pair[Number(driving)]);
    text($('guide').querySelector('h1'),driving?'地表探索已暂停':'飞行已暂停');
    text($('guide').querySelector('small'),driving?'ASTRA　/　ROVER':'ASTRA　/　FLIGHT');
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
    if (!s) {
      if (data.roverSite) {
        for (const name of ['Site','Speed','Range','Distance','Bearing','Lat','Lon','Progress','Sampled','Tick','Material']) {
          delete data['rover'+name];
        }
      }
      return;
    }
    data.roverSite=s.site;
    data.roverSpeed=s.speed; data.roverRange=s.range; data.roverDistance=s.distance;
    data.roverBearing=s.bearing; data.roverLat=s.lat; data.roverLon=s.lon;
    data.roverProgress=s.progress; data.roverSampled=s.sampled;
    data.roverTick=s.tick; data.roverMaterial=s.material;
    if (!canDrive(phase)) {
      transfer(s);
      return;
    }
    text($('roverSite'),names.get(s.id)+' · '+s.site);
    if (lastReading!==s.reading) {
      lastReading=s.reading;
      const [temperature,property]=s.reading.split(' · ');
      text(reading[0],temperature);
      text(reading[1],property ?? '');
    }
    text($('roverCoords'),coords(s));
    text($('roverSpeed'),(s.speed<-.001?'倒车 ':'')+Math.abs(s.speed).toFixed(2)+' u/s');
    text($('roverDistance'),'行程 '+s.distance.toFixed(2)+' u');
    text($('roverLog').querySelector('span'),'样本　'+rover.samples.length);
    arrow.style.transform='rotate('+s.bearing+'deg)';
    text($('roverRange'),'距火箭 '+s.range.toFixed(2)+' u');
    const back=phase==='return';
    const angle=Math.round(Math.abs(s.bearing));
    const contact=s.contact && s.tick-s.contact.tick<flightConfig.stepHz;
    const hit=contact && (s.contact.kind<0?'火箭':s.contact.kind>1?'拱脚':
      s.water?(s.contact.kind?'珊瑚':'礁石'):(s.contact.kind?'晶体':'冰山'));
    text($('roverBearing'),back?(s.aligning?'对接中 · 可接管':s.avoiding?'返航中 · 绕行':'返航中 · 可接管'):
      hit?'接触'+hit:angle===180?'正后方':
      angle<2?'正前方':(s.bearing<0?'左转 ':'右转 ')+angle+'°');
    $('roverRecall').setAttribute('aria-pressed',String(back));
    const pct=Math.round(100*s.progress);
    const previous=s.sampled;
    if (s.sampleKey!==lastKey) {
      lastKey=s.sampleKey;
      material=lastKey && rover.samples.find(item=>item.key===lastKey)?.material;
    }
    text($('roverAction'),previous?(material || '此处')+'已采集':
      s.progress>0?'采集中 '+pct+'%':'按住采集 '+cfg.scanSeconds+' 秒');
    text($('roverSample'),previous?'移至 '+cfg.sampleSpacing.toFixed(2)+' u 外':s.site);
    progress.style.transform='scaleX('+(previous?0:s.progress)+')';
    sample.classList.toggle('collected',previous);
  }

  function book() {
    const panel=$('roverSamples'), records=rover.samples;
    $('entries').hidden=!!rover.state && !$('entries').childElementCount;
    panel.replaceChildren();
    panel.hidden=!records.length && !rover.state;
    if (panel.hidden) return;
    panel.append(element('h2','地表样本　'+records.length));
    panel.append(element('p',!rover.persistent?'存储不可用，样本仅在本次飞行保留。':
      !records.length?'按住采集 '+cfg.scanSeconds+' 秒，留下此处的第一份样本。':'保留最近 '+cfg.sampleLimit+' 份。展开查看采样地点与读数。'));
    for (let i=records.length-1;i>=0;i--) {
      const r=records[i], row=document.createElement('details');
      row.open=i===records.length-1;
      row.append(element('summary',r.material+'　·　'+names.get(r.id)+' / '+r.site),
        element('small',coords(r)),element('p',r.reading),element('p',r.detail));
      panel.append(row);
    }
  }
  return {update,book,read,release,key};
}
