import {bodies} from './catalog.mjs';
import {roverConfig as cfg} from './rover.mjs';
import {flightConfig} from './tuning.mjs';

const $ = id=>document.getElementById(id);
const names = new Map(bodies.map(b=>[b.id,b.name]));
const axis = n=>Math.max(-1,Math.min(1,n || 0));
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
  const buttons={boost:['推进','前进'],cruise:['巡航','加速'],reverse:['减速','倒车']};
  const reading=$('roverReading').children;
  let grounded=false, active=false, lastKey, material, lastReading;

  function release() {
    controls.drive=controls.turn=0;
    controls.scan=controls.brake=controls.boost=false;
  }
  function read(command) {
    if (rover.state) {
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
      if (rover.state) actions.reset();
      else actions.deploy();
    } else if (code==='KeyY' && rover.state) actions.recall();
    else return false;
    return true;
  }
  $('deployRover').onclick=()=>key('KeyE');
  $('roverDock').onclick=()=>{ if (rover.state) actions.reset(); };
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
    text($('resume'),driving?'继续驾驶':'继续飞行');
    text($('shipToggle'),driving?'载具':'火箭');
    $('close').setAttribute('aria-label',driving?'继续驾驶':'继续飞行');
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
    data.roverPhase=s?.phase ?? '';
    if (!s) {
      if (data.roverSite) {
        for (const name of ['Site','Speed','Range','Distance','Bearing','Lat','Lon','Progress','Sampled','Tick','Deployment','Material']) {
          delete data['rover'+name];
        }
      }
      return;
    }
    data.roverSite=s.site;
    data.roverSpeed=s.speed; data.roverRange=s.range; data.roverDistance=s.distance;
    data.roverBearing=s.bearing; data.roverLat=s.lat; data.roverLon=s.lon;
    data.roverProgress=s.progress; data.roverSampled=s.sampled;
    data.roverTick=s.tick; data.roverDeployment=s.deployment; data.roverMaterial=s.material;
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
    const back=s.phase==='return', deploying=s.phase==='deploy';
    const angle=Math.round(Math.abs(s.bearing));
    const contact=s.contact && s.tick-s.contact.tick<flightConfig.stepHz;
    const hit=contact && (s.contact.kind<0?'火箭':s.contact.kind>1?'拱脚':
      s.water?(s.contact.kind?'珊瑚':'礁石'):(s.contact.kind?'晶体':'冰山'));
    text($('roverBearing'),back?(s.avoiding?'返航中 · 绕行':'返航中 · 可接管'):
      hit?'接触'+hit:deploying?'正在下放':angle===180?'正后方':
      angle<2?'正前方':(s.bearing<0?'左转 ':'右转 ')+angle+'°');
    $('roverRecall').setAttribute('aria-pressed',String(back));
    const pct=Math.round(100*(deploying?s.deployment:s.progress));
    const previous=s.sampled && !deploying;
    if (s.sampleKey!==lastKey) {
      lastKey=s.sampleKey;
      material=lastKey && rover.samples.find(item=>item.key===lastKey)?.material;
    }
    text($('roverAction'),deploying?'展开 '+pct+'%':previous?(material || '此处')+'已采集':
      s.progress>0?'采集中 '+pct+'%':'按住采集 '+cfg.scanSeconds+' 秒');
    text($('roverSample'),previous?'移至 '+cfg.sampleSpacing.toFixed(2)+' u 外':s.site);
    progress.style.transform='scaleX('+(deploying?s.deployment:previous?0:s.progress)+')';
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
