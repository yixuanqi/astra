import * as THREE from 'three';
import {openBackup,needsRecovery,openBackupSession} from './backup.mjs';
import {createCoach,createDesks} from './welcome.mjs';
import {createOriginDesk} from './origin-desk.mjs';
import {createIceTrail} from './ice-trail.mjs';
import {createIceDesk} from './ice-desk.mjs';
import {createStrataDesk} from './strata-desk.mjs';
import {createOpening} from './opening.mjs';
import {createFlightSession} from './flight.mjs';
import {createRocket} from './rocket.mjs';
import {createRover} from './rover.mjs';
import {createRoverUI} from './rover-ui.mjs';
import {createFieldGuide} from './field-guide.mjs';
import {createSurveyMap} from './survey-map.mjs';
import {createEchoDrive} from './echo-drive.mjs';
import {createGroundStage} from './ground.mjs';
import {createWorld} from './world.mjs';
import {createSky} from './sky.mjs';

import {flightGalaxy as bodies,layoutId,systemAt} from './catalog.mjs';
import {flightConfig,recoveryConfig} from './tuning.mjs';
import {createQuality,createPacer} from './quality.mjs';
import {createEnergy,deviceMode} from './energy.mjs';
import {createCabin,createRig} from './camera.mjs';
import {createAudio} from './audio.mjs';
import {createSoundControls} from './sound-controls.mjs';
import {bindLandscape} from './landscape.mjs';
import {bindInstall} from './install.mjs';
import {createInput} from './input.mjs';
import {createJournal} from './journal.mjs';
import {createDiscovery} from './discovery.mjs';
import {outpostKey} from './outposts.mjs';
import {outpostAnchor} from './outpost-model.mjs';
import {createOutpostDesk} from './outpost-desk.mjs';
import {createResearch,admission,researchPrefix} from './research.mjs';
import {createReceiverAlerts} from './deep-space.mjs';
import {createOrbitRecorder} from './gold-orbit.mjs';
import {createLaboratory} from './laboratory.mjs';
import {createFlightLab} from './flight-lab.mjs';
import {createReentry} from './reentry.mjs';
import {createChart} from './chart.mjs';
import {createGalacticDesk} from './galactic-desk.mjs';
import {createRoutes} from './routes.mjs';
import {independentReward} from './survey.mjs';
import {createRiftStudy} from './rift-study.mjs';
import {createRiftDesk} from './rift-desk.mjs';
import {createNavigation} from './navigation.mjs';
import {instruments} from './instruments.mjs';

const $ = id => document.getElementById(id);
const canvas = $('space'), hud = $('hud'), panel = $('panel'), boot = $('boot');
const params = new URLSearchParams(location.search);
function reopenSave(){
  // A direct-flight shortcut must not fly from spawn and overwrite the
  // newly restored anchors before the pilot can choose Continue.
  if(params.get('start')==='flight'){
    const url=new URL(location.href);
    url.searchParams.delete('start');
    location.replace(url);
  }else location.reload();
}
const backupOptions={onReplace:reopenSave};
const backup=needsRecovery()?await openBackupSession(backupOptions):openBackup(backupOptions);
const discovery = createDiscovery(bodies,backup.storage);
const journal = createJournal(bodies,backup.storage,record=>discovery.observe(record));
journal.restoreEvidence(discovery.evidence);
let recorder=null;
const sim = createFlightSession({...flightConfig,bodies,layoutId,anchors:journal.anchors,records:journal.records,
  flybyEnabled:()=>recorder?.enabled()??false,
  onFlyby:sample=>recorder?.receive(sample),
});
const hole = {...bodies.find(b=>b.kind === 'lens'),lensing:params.get('lens') !== 'off'};
function fallback(message) {
  sim.setPaused(true);
  if (panel.open) panel.close();
  hud.hidden = $('studio').hidden = $('opening').hidden = true;
  boot.hidden = false;
  boot.textContent = message+'　观测记录 '+sim.snapshot().records.length+' 条';
  const reload = document.createElement('button');
  reload.textContent = '重新加载';
  reload.style.margin = '15px auto';
  reload.onclick = () => location.reload();
  boot.append(reload);
}

function start() {
  const pointer=matchMedia('(pointer:coarse)');
  const coarse=pointer.matches;
  const tapTap=document.documentElement.dataset.channel==='taptap' ||
    ((coarse || navigator.maxTouchPoints>0) &&
      (params.get('channel')==='taptap' || /taptap/i.test(navigator.userAgent)));
  const mobile=tapTap||coarse;
  const syncTouch=()=>document.documentElement.classList.toggle('touchUI',tapTap||pointer.matches);
  syncTouch();
  pointer.addEventListener('change',syncTouch);
  if(tapTap)document.documentElement.dataset.channel='taptap';
  function guidePage(page){
    $('guide').dataset.page=page;
    for(const button of $('pocketTabs').children)
      button.setAttribute('aria-pressed',String(button.dataset.page===page));
    panel.scrollTop=0;
  }
  if(tapTap){
    $('pocketTabs').hidden=false;
    for(const button of $('pocketTabs').children)button.onclick=()=>guidePage(button.dataset.page);
  }
  const antialias = params.get('quality') !== 'low' && (!mobile || params.get('pace')!=='eco');
  const context = canvas.getContext('webgl2',{alpha:false,antialias,powerPreference:coarse?'default':'high-performance'});
  if (!context) return fallback('请在支持 WebGL 2 的浏览器中启用硬件加速。');
  const metrics = params.has('metrics');
  const renderer = new THREE.WebGLRenderer({canvas,context});
  renderer.autoClear = false;
  renderer.info.autoReset = false;
  const world = createWorld(bodies), sky = createSky(), rig = createRig(bodies,mobile), cabin = createCabin();
  const quality = createQuality(context,renderer,rig,params.get('quality'),params.get('pace'),deviceMode());
  const pacer=createPacer();
  const energy=createEnergy(quality,()=>{resizePending=true; sync();});
  let lastDraw=null, lastScene='', saveCost=0, draws=0;
  function suspendDraws(){
    energy.log.pause();
    pacer.reset();
    lastDraw=null; lastScene=''; saveCost=0;
  }
  const sound = createAudio(bodies,mobile), ui = instruments(bodies,rig,discovery);
  const ship = new THREE.Scene();
  const rocket = createRocket();
  const key = new THREE.DirectionalLight(0xffead6, 1.9);
  key.position.set(5,6,-1);
  const rim = new THREE.DirectionalLight(0x80caff, 2.5);
  rim.position.set(-4,1,-3);
  const ambient = new THREE.HemisphereLight(0xf7fbff,0x939ec6,1.25);
  ship.add(rocket.root, key, rim, ambient);

  const prefs = {motion:!matchMedia('(prefers-reduced-motion: reduce)').matches,predict:false};
  let last = 0, paused = false, photo = false, withShip = true, lost = false, disposed = false;
  let clean = false, dirty = true, resizePending = false,scanHeld=false;
  const state = sim.snapshot();
  const reentry=createReentry(bodies);
  const riftStudy=createRiftStudy(backup.storage);
  function syncEvidence(event) {
    if(riftStudy.refresh(event.key))rift.refresh();
    if (event.key!==null && !event.key?.startsWith('astra:discovery:1:') && !event.key?.startsWith(researchPrefix) &&
        !event.key?.startsWith('astra:arrivals:1:') && event.key!==outpostKey) return;
    dirty=true;
    if(event.key!==outpostKey){
      journal.restoreEvidence(discovery.evidence);
      sim.mergeScans(journal.records);
      sim.snapshot(state);
    }
    if(!research.deep.fix && ui.pin==='signal')ui.select(null);
    navigation.refreshEcho();
    if(!panel.open)return;
    originDesk.refresh();
    if(panel.dataset.section==='book') showBook();
    if(panel.dataset.section==='research') lab.refresh();
    if(panel.dataset.section==='routes') routes.refresh();
    if(panel.dataset.section==='galactic') galaxyDesk.refresh();
    if(panel.dataset.section==='outposts') desk.refresh();
    if(panel.dataset.section==='guide') updateDoor('guide');
  }
  const echoDrive=createEchoDrive();
  const echoPose=vehicle=>echoDrive.sample(vehicle,research.has('S1'),prefs.motion);
  const ground = createGroundStage(bodies,rocket,ship,renderer);
  // Restore legacy specimens before replaying purchases that need a sample.
  const rover = createRover(bodies,backup.storage,{
    has:k=>research.has(k),complete:(k,record)=>research.complete(k,record),
    field:key=>research.field(key),collectField:s=>research.collectField(s)
  });
  discovery.importLegacy({records:journal.records,observations:journal.observations,samples:rover.samples});
  const guide = createFieldGuide(backup.storage);
  const research = createResearch(discovery,backup.storage,window,undefined,{
    sections:guide.entries,samples:rover.samples,persistent:guide.persistent&&rover.persistent
  });
  const originDesk=createOriginDesk({research,discovery,state,rover,menu,enterLab,researchBlock});
  const ice=createIceDesk({research,discovery,state,rover,menu,enterLab,researchBlock});
  const strata=createStrataDesk({research,discovery,state,rover,menu});
  const network=research.outposts;
  network.connect(state,()=>rover.state,outpostAnchor);
  ground.setOutposts(network);
  const desk=createOutpostDesk(network);
  const signalAlerts=createReceiverAlerts(research.deep,ui.tell,mobile);
  recorder={
    enabled:()=>research.has('N2'),
    receive(sample){
      flightLab.noteInterruption('');
      const points=research.complete('N2',sample);
      if(points)ui.tell('偏转曲线已归档　＋'+points+' TP');
    },
  };
  // Run after both discovery and research have merged the storage event.
  window.addEventListener('storage',syncEvidence);
  const survey = createSurveyMap(rover,discovery,research,guide);
  const flightLab=createFlightLab({storage:backup.storage,bodies,discovery,research,state,journal,ui,sound});
  const parked = Object.freeze({throttle:0,strafe:0,lift:0,scan:false});
  let pendingSlide=null;
  function openSlide(key){
    const reason=researchBlock();
    if(reason)return ui.tell(reason);
    if(!discovery.evidence.some(e=>e.type==='sample'&&e.key===key))return ui.tell('留样已更新，请重新打开日志');
    menu('research',{slide:key});
  }
  const roverUI = createRoverUI(rover,{deploy,recall,dock,tell:ui.tell,
    book:target=>menu('book',target),
    inspect:item=>menu('specimen',item),
    scope(key){
      menu();
      if(!rover.state)return openSlide(key);
      if(dock())pendingSlide=key;
    }
  },discovery,research,guide);
  const chart = createChart(bodies,journal,sim,id=>{
    research.deep.select('');
    ui.select(id);
    menu();
    ui.tell(id ? discovery.name(id)+'　已标记方向' : '已取消标记');
  },discovery,flightLab,research,menu,rover);
  const navigation = createNavigation(bodies,state,ui,menu,discovery,sim,research,flightLab);
  const rift=createRiftDesk({state,study:riftStudy,navigation,menu});
  const galaxyDesk=createGalacticDesk({state,research,discovery,navigation,menu});
  $('starGalaxy').onclick=()=>menu('galactic');
  const routes=createRoutes(bodies,state,discovery,navigation,menu,research);
  $('starRoutes').onclick=$('routeDoor').onclick=()=>menu('routes');
  $('deepTravel').onclick=()=>menu('routes',$('deepTravel').dataset.system);
  const orbitLog=createOrbitRecorder();
  const lab = createLaboratory(research,discovery,state,menu,sync,()=>{
    const deep=research.deep;
    const id=deep.target==='signal'?'':'signal';
    if(!deep.fix||!deep.select(id)){
      if(ui.pin==='signal')ui.select(null);
      sync();return;
    }
    ui.select(id||null);
    sync();
  },sound,orbitLog,()=>prefs.motion,originDesk);
  world.scene.add(chart.course,navigation.ring);

  const audioUI=createSoundControls(sound,state,rover,ui);
  bindInstall();
  const landscape=bindLandscape({tapTap,
    release,
    canPause:()=>!paused&&!photo&&!lost&&!opening?.active,
    pause:()=>menu('guide'),
    tell:text=>ui.tell(text)
  });
  const opening=params.get('start')==='flight' ? null : createOpening({tapTap,
    renderer,world,sky,ship,rocket,rig,hole,bodies,quality,key,rim,ambient,
    audioUI,prefs,discovery,anchor:journal.anchors.length ? sim.recentSafe() : null,menu,launch,prepareDisplay:landscape.prepare,
  });
  const trail=createIceTrail({state,rover,research,discovery,navigation,menu,ui,dock,deploy,
    title:()=>!!opening?.active});
  const coach=createCoach({state,bodies,ui,discovery,menu,release,engage:audioUI.engage,clearDeep:()=>research.deep.select('')});
  const desks=createDesks({backup,reopenSave,flush:saveProgress,
    persistent:()=>journal.persistent&&research.persistent&&guide.persistent&&rover.persistent&&flightLab.waypoints.persistent&&riftStudy.persistent,
    summary:()=>'扫描 '+journal.records.length+' · 样本 '+rover.samples.length+' · 设备 '+research.installed.length+
      ' · 前哨 '+network.stations.length+' · 余额 '+research.balance+' TP',
    settings:()=>[quality.tier==='high'?'精细':'流畅',prefs.motion?'镜头动态开':'镜头动态关',
      document.fullscreenElement?'全屏':'窗口',location.protocol==='file:'?'离线单页':'网页'].join(' · ')
  });
  function launch(fromSave) {
    release();
    last=0;
    suspendDraws();
    sim.setPaused(false);
    if(!fromSave&&!journal.anchors.length&&!discovery.evidence.length&&!rover.samples.length&&
      !research.installed.length&&!guide.entries.length) coach.begin(true);
    let restored=true;
    if (fromSave) {
      restored=sim.recoverRecent();
      sim.snapshot(state);
      resetFlight();
      if (!restored) ui.tell('航迹暂不可用　·　已从起点出发');
      if (prefs.motion) canvas.animate([{opacity:0},{opacity:1}],{duration:480,easing:'ease-out'});
    }
    landscape.launched(restored);
    sync();
    draw(0);
  }

  function release() {
    scanHeld=false;
    input.release();
    roverUI.release();
  }
  function deploy() {
    if (paused || photo || lost || !rover.deploy(state)) return;
    release();
    navigation.stop(false);
    ui.tell('');
    if (rig.cockpit) rig.changeView();
    rig.center();
    clean = false;
    roverUI.update(state);
    sync();
  }
  function recall() {
    if (!rover.state || lost || paused || photo) return;
    release();
    rig.recenter();
    ui.tell('');
    rover.recall();
  }
  function dock() {
    if (lost || paused || photo || !rover.dock()) return;
    release();
    ui.tell('');
    rig.recenter();
    roverUI.update(state);
    return true;
  }
  function finishDock() {
    release();
    ground.reset();
    roverUI.update(state);
    rig.center();
    clean = false;
    sync();
    if(pendingSlide){
      const key=pendingSlide;
      pendingSlide=null;
      return openSlide(key);
    }
    if(trail.tracking)return ui.tell(state.landed==='drift'?'已回舱 · 可选择层冰台转场':'已回舱 · 按住升空，再点冰层航路');
    const remote=state.landed==='amber'||state.landed==='prism';
    ui.tell(remote&&[2,3,4].some(kind=>research.voyage.stock(state.landed+':'+kind)==='raw')?
      '已回舱　·　打开科研舱 → 星际科研，精炼部件':
      research.balance>=12?'已回舱　·　设置中打开科研舱':'探测车已回舱　·　可再次升空');
  }

  function sync() {
    const pressed = (id,value)=>$(id).setAttribute('aria-pressed',String(value));
    for (const [key,value] of Object.entries(prefs)) {
      pressed(key==='motion'?'motionToggle':key,value);
      hud.dataset[key] = value;
    }
    pressed('nav',ui.all);
    pressed('view',rig.cockpit);
    pressed('shipToggle',withShip);
    pressed('auto',quality.adaptive);
    energy.sync();
    landscape.motion(prefs.motion);
    hud.dataset.quality = quality.tier;
    $('detail').textContent = '画质 · '+(quality.tier==='high'?'精细':'流畅');
    hud.dataset.paused = paused || photo;
    hud.hidden = clean || photo || lost || !!opening?.active;
    $('studio').hidden = !photo || lost;
    dirty = true;
  }
  let savedRevision=-1, lastFlush=-Infinity, warnedStorage=false, interrupted=-1;
  function saveProgress() {
    if (opening?.active) return;
    const began=performance.now();
    if (savedRevision!==state.safeRevision) {
      journal.saveAnchors(sim.safeAnchors());
      savedRevision=state.safeRevision;
    }
    lastFlush=state.tick;
    journal.flush();
    network.flush();
    if(!paused && !photo && !lost) saveCost+=performance.now()-began;
  }
  function freeze() {
    suspendDraws();
    release();
    command = input.read(navigation.mode,state.inputEpoch);
    last = 0;
    sound.pause(paused || photo || lost);
    sim.setPaused(paused || photo || lost || !!opening?.active);
    if (paused || photo || lost) {
      ui.syncMotion(state,command);
      saveProgress();
    }
    sync();
  }
  function closePanel() {
    if(panel.dataset.section==='research')lab.close();
    if(panel.dataset.section==='planner')navigation.show(null);
    landscape.close();
    panel.close();
    $('instructions').open = false;
    $('energy').open = false;
    audioUI.closeMixer();
    document.activeElement?.blur();
  }
  function researchBlock(){
    return admission(state,!!rover.state,navigation.safeBody,()=>sim.forecastContact());
  }
  function updateDoor(at){
    const door=$(at+'Lab'),hint=$(at+'LabHint');
    const reason=opening?.active?'':researchBlock();
    door.hidden=!!opening?.active;
    door.disabled=!!reason;
    door.title=reason||'打开科研舱';
    hint.hidden=!reason;
    hint.textContent=reason;
    $('guideTP').textContent=research.balance+' TP';
  }
  function showBook(){
    strata.refresh();
    ice.refresh();
    chart.book(state);
    roverUI.book();
    trail.log();
    survey.show();
    lab.summary();
    updateDoor('book');
    $('logGold').disabled=$('logAncient').disabled=$('logMicro').disabled=$('logCase').disabled=$('bookLab').disabled;
  }
  function enterLab(target){
    const reason=researchBlock();
    if(reason){ui.tell(reason);return}
    menu('research',target==='metals'||target==='diamond'||target==='gold'||target==='ancient'||target==='echo'||target==='micro'||target==='B1'?target:undefined);
  }
  function menu(section,target) {
    originDesk.close();
    if ((section==='planner'||section==='routes') && rover.state) return;
    if (section!=='atlas' && panel.open && panel.dataset.section==='atlas') {
      chart.close();
      if(research.deep.target)ui.select(research.deep.target);
      else if(ui.pin&&!bodies.some(b=>b.id===ui.pin))ui.select(null);
    }
    if (section!=='book'||target==='ice') strata.close();
    if (section!=='book'||target==='strata') ice.close();
    if (section && section!=='research' && panel.dataset.section==='research') lab.close();
    if(section)pendingSlide=null;
    if(section && section!=='guide') landscape.reading();
    paused = !!section;
    photo = false;
    if (paused) clean = false;
    freeze();
    if (!paused) {
      closePanel();
      return;
    }
    panel.classList.toggle('fromTitle',!!opening?.active);
    $('guide').querySelector('h1').textContent=opening?.active?'飞行设置':'飞行已暂停';
    $('close').setAttribute('aria-label',opening?.active?'返回主菜单':'继续飞行');
    panel.dataset.section = section;
    $('sampleReturn').hidden=section!=='specimen';
    for (const name of ['specimen','trail','book','guide','atlas','planner','research','routes','outposts','galactic','riftDesk']) $(name).hidden = name !== section;
    navigation.show(section,target);
    if(section==='riftDesk')rift.open();
    if(section==='galactic')galaxyDesk.open(target);
    if(section==='routes')routes.open(target);
    if(section==='outposts')desk.open(target??(network.here||undefined));
    if (section==='guide') {
      if(tapTap)guidePage(opening?.active?'media':'flight');
      $('replayGuide').hidden=!!opening?.active||!!rover.state||navigation.active;
      ui.safe(sim.recentSafe());updateDoor('guide');energy.render();
    }
    if (section === 'book') showBook();
    if (section === 'specimen'){
      ui.tell('');
      roverUI.inspect(target);
      trail.sample(target);
      $('close').setAttribute('aria-label','返回驾驶');
    }
    if (section === 'trail') trail.open(target);
    if (section === 'research') lab.open(target);
    panel.setAttribute('aria-label',$(section).querySelector('h1').textContent);
    if (!panel.open) panel.showModal();
    else $('close').focus({preventScroll:true});
    if (section === 'atlas'){
      $('starRoutes').hidden=!!rover.state;
      const reason=researchBlock();
      chart.map(state,ui.pin,prefs.predict,reason);
      $('skyCase').disabled=!!reason;
      $('skyCase').title=reason||'在科学档案中比对记录';
      if(target?.echo)chart.observe(target.echo);
      if(target==='cinder'||target==='frost'||target==='gloam'){
        $('deepSky').click();
        document.querySelector('[data-sky="'+target+'"]')?.click();
      }
    }
    panel.scrollTop = 0;
    if(section==='book'&&target==='samples')$('roverSamples').scrollIntoView({block:'start'});
    if(section==='book'&&target==='strata')strata.open();
    if(section==='book'&&target==='ice')ice.open();
  }
  function studio() {
    // Go from the paused menu to photography without resuming flight or sound.
    if (paused) {
      closePanel();
      paused = false;
    }
    photo = !photo;
    if (!photo) rig.center();
    freeze();
  }
  function hide() {
    clean = !clean;
    if (paused) menu();
    release();
    sync();
  }
  function center() { input.clearAim(); navigation.follow(); rig.center(); dirty = true; }
  function view() {
    if (rover.state) return;
    rig.changeView();
    if (paused) menu();
    else sync();
  }
  function recover() {
    if (paused || photo) menu();
    sim.recover();
    sim.snapshot(state);
    resetFlight();
    journal.sample(state);
  }
  function resumeSafe() {
    if (!sim.recoverRecent()) {
      ui.safe(sim.recentSafe());
      return;
    }
    sim.snapshot(state);
    menu();
    resetFlight();
    journal.sample(state);
  }
  function resetFlight(transition=false) {
    release();
    rover.reset();
    if (!transition) reentry.reset();
    if (reentry.phase!=='retreat') ground.reset();
    roverUI.update(state);
    if(reentry.phase==='retreat'){
      input.clearAim();navigation.follow();rig.recenter();
    }else center();
    navigation.stop(false);
    ui.recovered(state);
  }
  function zoom(value) { rig.magnify(value); dirty = true; }
  function markers() { research.deep.select('');ui.markers(); sync(); }
  function prediction() { prefs.predict = !prefs.predict; sync(); }
  function handleKey(code) {
    if (lost || opening?.active || landscape.open || desks.active || $('rigDesk').open || $('originDesk').open) return false;
    if (!photo && (code==='Digit3'||code==='Numpad3')) {
      menu(paused&&panel.dataset.section==='riftDesk'?null:'riftDesk');
      return true;
    }
    if (!photo && (code==='Digit2'||code==='Numpad2')) {
      menu(paused&&panel.dataset.section==='galactic'?null:'galactic');
      return true;
    }
    if (!photo && (code==='Digit1'||code==='Numpad1')) {
      menu(paused&&panel.dataset.section==='outposts'?null:'outposts');
      return true;
    }
    if (!photo && code==='KeyK') {
      if(paused && panel.dataset.section==='research')menu();
      else enterLab();
      return true;
    }
    if (paused && panel.dataset.section==='research') {
      if(code==='Escape'){if(!lab.back())menu();return true}
      return false;
    }
    const tools = !paused || panel.dataset.section==='guide';
    if (code === 'Escape') { if (photo) studio(); else menu(paused?null:'guide'); }
    else if (code === 'KeyR') recover();
    else if (code === 'KeyP' && tools) studio();
    else if (code === 'KeyC' && !paused) center();
    else if (photo) return false;
    else if (code==='KeyU' && !paused) audioUI.toggle();
    else if (!paused && roverUI.key(code)) return true;
    else if (!paused && !rover.state && flightLab.key(code)) return true;
    else if (rover.state && ['KeyO','KeyB','KeyJ','KeyV','KeyN','KeyT'].includes(code)) return true;
    else if(code==='KeyY'&&!rover.state)menu(paused&&panel.dataset.section==='routes'?null:'routes');
    else if (code === 'KeyO') menu(tools?'planner':null);
    else if (code === 'KeyJ' && !paused) navigation.stop();
    else if (code === 'KeyL') menu(tools?'book':null);
    else if (code === 'KeyM') menu(tools?'atlas':null);
    else if (code === 'KeyH' && tools) hide();
    else if (code === 'KeyV' && tools) view();
    else if (paused) return false;
    else if (code === 'KeyB') ui.point();
    else if (code === 'KeyN') markers();
    else if (code === 'KeyT') prediction();
    else return false;
    return true;
  }
  const input = createInput(canvas,$('stick'),{
    rover:()=>!!rover.state, grounded:()=>!!state.landed,
    rig,clean:()=>clean,override:navigation.takeover,aimed:navigation.detach,
    key:handleKey,engage:audioUI.engage,zoom,look(x,y){rig.look(x,y); dirty = true;},doubleTap(){if (clean && !photo) hide(); else center();},
  },()=>lost || paused || opening?.active?'paused':photo?'photo':'fly');
  ui.onPoint = input.point;
  canvas.ondblclick = ()=>{if (clean && !photo) hide();};
  $('guideOutposts').onclick=$('bookOutposts').onclick=()=>menu('outposts');
  $('log').onclick = ()=>menu('book');
  $('guideLab').onclick=$('bookLab').onclick=enterLab;
  $('logGold').onclick=()=>enterLab('metals');
  $('logAncient').onclick=()=>enterLab('ancient');
  $('logMicro').onclick=()=>enterLab('micro');
  $('skyCase').onclick=$('logCase').onclick=()=>enterLab('echo');
  $('map').onclick = ()=>menu('atlas');
  $('pause').onclick = ()=>menu('guide');
  $('sampleReturn').onclick = $('resume').onclick = $('close').onclick = ()=>menu();
  panel.oncancel = e=>{e.preventDefault();menu();};
  $('view').onclick = view;
  $('hide').onclick = event=>{hide();audioUI.engage(event);};
  $('return').onclick = recover;
  $('safeReturn').onclick = resumeSafe;
  $('center').onclick = center;
  $('nav').onclick = markers;
  $('predict').onclick = prediction;
  $('detail').onclick = ()=>{quality.cycle();resizePending=true;sync();};
  $('auto').onclick = ()=>{quality.toggle();resizePending=true;sync();};
  $('motionToggle').onclick = ()=>{prefs.motion = !prefs.motion;sync();};
  $('photo').onclick = $('leave').onclick = studio;
  $('shipToggle').onclick = ()=>{withShip = !withShip;sync();};
  $('zoomOut').onclick = ()=>zoom(1.22);
  $('zoomIn').onclick = ()=>zoom(1/1.22);
  $('shutter').onclick = ()=>{
    // Capture immediately after drawing, without a persistent WebGL backbuffer.
    draw(0);
    canvas.toBlob(blob=>{
      if (!blob) { $('shutter').textContent = '保存失败'; return; }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'ASTRA-'+Date.now()+'.png';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),10000);
    });
  };
  window.addEventListener('pointerup',e=>{
    if (!paused && e.target instanceof HTMLButtonElement) e.target.blur();
  });
  // Resizing a WebGL drawing buffer clears it. Do it in the frame that
  // repaints, so a late resize event cannot present a blank canvas.
  window.addEventListener('resize',()=>{resizePending = dirty = true;});
  document.addEventListener('visibilitychange',()=>{
    last = 0;
    suspendDraws();
    release();
    if (opening?.active) sound.pause(document.hidden || paused || lost);
    else if (document.hidden && !paused && !lost) menu('guide');
  });
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();
    lost = true;
    desks.close();
    originDesk.close();
    freeze();
    fallback('图形连接中断，已暂停。恢复后可继续驾驶。');
  });
  canvas.addEventListener('webglcontextrestored',()=>{
    lost = false;
    ground.contextRestored();
    renderer.info.autoReset = false;
    boot.hidden = true;
    quality.resize();
    if (opening?.active) {
      $('opening').hidden=false;
      paused=false;
      freeze();
      return;
    }
    menu('guide');
    draw(0);
    ui.tell('图形已恢复　·　航迹已保留');
  });

  let command = input.read(navigation.mode,state.inputEpoch);
  const commandAtTick = (_,s)=>{orbitLog.observe(s);return navigation.control(s,command)};
  function simulate(dt) {
    reentry.remember(state);
    const firstTick=state.tick,priorBalance=research.balance;
    command = input.read(navigation.mode,state.inputEpoch);
    const count = state.records.length, recoveries = state.recoveries;
    const previousLanding=state.landed, previousFocus=state.focusId;
    if (command.yaw || command.pitch || command.roll || command.aim || command.brake ||
        command.throttle || command.burn || command.lift || command.strafe) {
      interrupted=state.eventSeq;
    }
    if (rover.state) {
      // Keep the parked capsule, journal and sky running on the same clock.
      // Even a held scan or accelerator must never drive both vehicles.
      const controls=roverUI.read(command);
      const start=state.tick, seq=rover.state.sampleSeq, phase=rover.state.phase;
      const previousField=rover.state.fieldSample;
      sim.advance(dt);
      const end=sim.snapshot(state).tick;
      for(let i=start;i<end && rover.state;i++){
        const vehicle=rover.step(controls);
        ground.step(vehicle);
        roverUI.step(vehicle);
        echoPose(vehicle);
        survey.record(vehicle);
      }
      if(pendingSlide&&rover.state?.phase==='drive'&&!rover.state.dive?.returning)pendingSlide=null;
      if(!rover.state) {
        finishDock();
        if(paused)return;
      }
      else if(phase!==rover.state.phase && (phase==='deploy' || rover.state.phase==='dock')) release();
      else if(rover.state.sampleSeq!==seq||rover.state.fieldSample!==previousField) {
        const sample=rover.state.sampleSeq!==seq?rover.samples.at(-1):null;
        const core=rover.state.fieldSample!==previousField?rover.state.fieldSample:null;
        const gain=(sample?discovery.sample(sample):0)+(core?.points??0);
        const item=roverUI.collected(sample,core?.site);
        const title=[sample?.material,core?.site.resource].filter(Boolean).join('、');
        const note=sample?.detail??(core.paired?'已配对地标剖面':'可在此测量剖面');
        const saved=rover.persistent&&research.persistent;
        ui.tell('已采集 '+title+(gain?'  +'+gain+' TP':'')+(saved?'':' · 仅本次保留'),6000);
        const message=$('message'),view=document.createElement('button');
        view.id='viewFreshSample';
        const action=document.createElement('span');
        action.textContent=sample?.id==='blue'?'查看样本与线索 ›':'查看样本 ›';
        view.append(note,action);
        view.onclick=()=>menu('specimen',item);
        message.append(view);
      }
    } else {
      navigation.prepare(command);
      sim.advance(dt,commandAtTick);
      sim.snapshot(state);
      coach.update(command,state.records.length>count);
    }
    if(command.scan&&!scanHeld&&!rover.state&&!state.focusId&&!previousFocus&&
       !state.landed&&!state.sliding&&!reentry.phase&&recoveries===state.recoveries&&state.records.length===count){
      rift.measureInFlight(ui.tell);
    }
    scanHeld=command.scan;
    const deliveries=network.step(state.tick-firstTick);
    if(deliveries)ui.tell('跨星系补给已送达'+(deliveries>1?' × '+deliveries:'')+'　·　查看前哨');
    if (state.recoveryFailed) {
      lost=true;
      freeze();
      fallback('找不到安全位置。请重新加载，从初始航迹出发。');
      return;
    }
    const priorSurvey=research.sky.points;
    const arrival=routes.sample();
    if(arrival&&research.sky.points>priorSurvey)
      ui.tell('独立发现 · '+research.sky.label(arrival)+'　+'+independentReward+' TP');
    if (state.focusId && (previousFocus!==state.focusId || !discovery.info(state.focusId).seen)) discovery.see(state.focusId);
    // Loaded and rescued ground anchors are not new touchdowns.
    if (state.landed && state.landed!==previousLanding && recoveries===state.recoveries) {
      navigation.finishLanding();
      ui.landed(state.landed,discovery.land(state.landed,state));
    }
    if (state.records.length>count) {
      journal.save(state.records);
      for (const record of state.records.slice(count)) {
        const found=bodies.find(b=>b.id===record.id);
        const gain=discovery.scan({...record,layoutId});
        ui.scanned(found,gain,journal.persistent && discovery.persistent);
      }
    }
    if (recoveries !== state.recoveries) {
      reentry.begin(state,prefs.motion);
      resetFlight(true);
      command = input.read(navigation.mode,state.inputEpoch);
    }
    if(!state.transit&&!rover.state&&!state.landed&&!state.warning&&recoveries===state.recoveries&&
      !command.scan&&state.records.length===count)signalAlerts(state);
    journal.sample(state);
    if(!rover.state && !state.landed && !state.warning && recoveries===state.recoveries &&
       priorBalance<12 && research.balance>=12 && !research.installed.length)ui.tell('可研究首件设备　·　设置里的科研舱');
    if (state.tick-lastFlush>=flightConfig.stepHz*10 ||
        (state.landed && savedRevision!==state.safeRevision)) saveProgress();
    if (!warnedStorage && (backup.message || !journal.persistent || !research.persistent)) {
      warnedStorage=true;
      ui.tell(backup.message||'本地存储不可用　·　记录仅在本次飞行保留');
    }
  }
  function draw(dt) {
    dirty = false;
    // A compositor can change CSS pixel bounds one frame before delivering
    // resize. Never stretch the last portrait projection into a new viewport.
    if (resizePending || rig.camera.aspect!==innerWidth/innerHeight) {
      quality.resize(); resizePending = false;
    }
    state.time = state.tick/flightConfig.stepHz;
    // Tie carrier loss to simulation time so pausing, photography and
    // resuming don't consume the transition in the background.
    const age = state.contact?.kind==='capture' ? (state.tick-state.contact.tick)/flightConfig.stepHz : Infinity;
    const pose=reentry.pose(state,interrupted===state.eventSeq||photo||!!rover.state||command.scan);
    if (pose.retreatOpacity!==undefined) {
      canvas.style.opacity=pose.retreatOpacity;
    } else if (rover.state?.fade>0) {
      canvas.style.opacity = 1-rover.state.fade;
    } else if (age<.5 && interrupted!==state.eventSeq && prefs.motion && !photo) {
      canvas.style.opacity = .04+.96*THREE.MathUtils.smoothstep(age,.09,.5);
    } else if (canvas.style.opacity) canvas.style.opacity = '';
    const nose = rig.update(pose,dt,prefs.motion,photo);
    pose.gear = navigation.gear(pose.position);
    const echo=echoPose(rover.state);
    ground.update(pose,rig,rover.state,quality.tier,prefs.motion,photo,!photo || withShip,echo);
    const data=hud.dataset;
    if(data.rigPhase!==echo.phase){
      data.rigInstalled=String(echo.installed);
      data.rigPhase=echo.phase;
    }
    if(data.rigOpen!==echo.open.toFixed(3))data.rigOpen=echo.open.toFixed(3);
    if(data.rigPulse!==echo.pulse.toFixed(3))data.rigPulse=echo.pulse.toFixed(3);
    if (!ground.shared) rocket.root.position.y = prefs.motion && !state.landed ? .034*(1-pose.gear)*Math.sin(state.time*1.9):0;
    pose.scan = !rover.state && command.scan;
    // Only fade axial thrust at the speed ceiling. Turning, braking and
    // powered transfers still need their own full manoeuvring cues.
    const speed=Math.hypot(...state.velocity);
    const limit=state.cruise ? flightConfig.cruiseSpeed : flightConfig.maxSpeed;
    const axial=state.forward.reduce((v,x,i)=>v+x*state.velocity[i],0);
    const hold=mobile && !state.transit && !state.piloting && !state.approachId && state.throttle>0
      ? THREE.MathUtils.smoothstep(speed,limit*.93,limit*.997)*
        THREE.MathUtils.smoothstep(axial/Math.max(speed,.01),.90,.995) : 0;
    const load=1-.91*hold;
    rocket.update(state.time,pose,load);
    const medium=state.environment;
    const shade=1-.76*medium.dust-.55*medium.eclipse;
    key.intensity=1.9*shade;
    rim.intensity=2.5*shade+2.4*medium.aurora+4*medium.beam;
    rim.color.setRGB(.216+1.8*medium.heat+medium.pressure,
      .59+.4*medium.aurora-.28*medium.heat,1-.8*medium.heat-.55*medium.pressure);
    world.update(state.time,pose,quality.tier,prefs.motion && !photo,rig.camera);
    navigation.draw(!photo && !clean,prefs.predict);
    chart.forecast(state,prefs.predict && !photo && !clean && !state.landed);
    renderer.info.reset();
    renderer.clear();
    if(!ground.submerged){
      sky.render(renderer,rig.camera,state.time,hole,quality.tier,pose,prefs.motion);
      renderer.render(world.scene,rig.camera);
    }
    if (ground.active) renderer.render(ground.scene,rig.camera);
    if (!ground.shared) {
      renderer.clearDepth();
      if (photo) {
        if (withShip) renderer.render(ship,rig.chase);
      } else if (rig.cockpit) cabin.render(renderer,rig,pose);
      else renderer.render(ship,rig.chase);
    }
    if (!photo) {
      ui.update(state,rover.state?parked:command,nose,reentry.phase,hold);
      ui.riftMarker(!clean&&!rover.state?navigation.riftTarget:null);
      roverUI.update(state,command);
      trail.update();
    }
    flightLab.update(!rover.state && !photo && !clean && !paused && !lost && !opening?.active);
    if (!photo) sound.update(state,rig.camera,rover.state,flightLab.listening,load);
    if (hud.dataset.tp!==String(research.balance)) hud.dataset.tp=research.balance;
    if (metrics) {
      hud.dataset.outposts=network.stations.length;
      hud.dataset.freighters=network.shipments.length;
      const here=network.stations.length&&network.here;
      hud.dataset.station=here&&network.stations.some(p=>p.key===here)?here:'';
      hud.dataset.system=systemAt(state.position).id;
      hud.dataset.deepFix=!!research.deep.fix;
      hud.dataset.deepSolved=research.deep.solved;
      hud.dataset.deepVisit=research.deep.visited;
      hud.dataset.groundedView=ground.shared;
      hud.dataset.layout=layoutId;
      hud.dataset.flyby=state.flybyPhase||'';
      hud.dataset.flybyFailure=state.flybyFailure||'';
      hud.dataset.recording=!!state.flybyRecording;
      hud.dataset.deflection=research.latestFlyby?.turn??'';
      hud.dataset.crossings=JSON.stringify(state.fields);
      hud.dataset.attitude=rig.camera.quaternion.toArray().join(',');
      hud.dataset.epoch=state.inputEpoch;
      hud.dataset.engineLoad=load;
      hud.dataset.accel=Math.hypot(...state.engine);
      hud.dataset.events=state.eventSeq;
      hud.dataset.eye=rig.camera.position.toArray().join(',');
      hud.dataset.groundWeight=pose.groundWeight??0;
      hud.dataset.reentry=reentry.phase;
      hud.dataset.samples=state.safeSamples;
      hud.dataset.saved=journal.anchors.length;
      hud.dataset.auto=quality.adaptive;
      hud.dataset.materials=renderer.info.programs?.reduce((n,p)=>n+p.usedTimes,0);
      hud.dataset.eventSlots=Number(!!state.contact);
      hud.dataset.candidateSlots=recoveryConfig.historySeconds*recoveryConfig.sampleHz;
      hud.dataset.audioNodes=sound.nodes ?? 0;
      Object.assign(hud.dataset,sound.metrics);
      hud.dataset.fov=rig.camera.fov;
      hud.dataset.programs = renderer.info.programs.length;
      hud.dataset.geometries = renderer.info.memory.geometries;
      hud.dataset.textures = renderer.info.memory.textures;
      hud.dataset.calls = renderer.info.render.calls;
    }
  }
  function observeDraw(now,start) {
    // The near-disk performance route can be outside active scan range.
    // Identify that workload without changing discovery or pinning a target.
    const p=state.position, h=hole.position;
    const nearDisk=(p[0]-h[0])**2+(p[1]-h[1])**2+(p[2]-h[2])**2<70**2;
    const scene=ground.submerged?'submerged':rover.state?'rover':state.landed?'surface':
      state.transit?'transit':reentry.phase?'retreat':ground.active?'landing':
      nearDisk?'disk':state.focusId?'approach':'space';
    const transition=lastScene && scene!==lastScene ? performance.now()-start : 0;
    lastScene=scene;
    energy.log.frame(now,scene,saveCost,transition);
    saveCost=0;
    if (energy.log.due) {
      const info=renderer.info;
      energy.log.sample({
        body:scene==='disk'?hole.id:state.landed||state.focusId||'',tick:state.tick,stepHz:flightConfig.stepHz,
        width:canvas.width,height:canvas.height,dpr:devicePixelRatio,
        mode:quality.mode,quality:quality.tier,cap:quality.cap,target:quality.target,
        adaptive:quality.adaptive,scale:quality.scale,
        calls:info.render.calls,triangles:info.render.triangles,
        geometries:info.memory.geometries,textures:info.memory.textures,programs:info.programs.length,
        audioNodes:sound.nodes??0,heapBytes:performance.memory?.usedJSHeapSize??null
      });
    }
    if(metrics) hud.dataset.draws=draws;
  }

  function frame(now) {
    if (disposed) return;
    requestAnimationFrame(frame);
    if (lost || document.hidden) return;
    if (opening?.active) {
      // A queued RAF timestamp can predate shader warm-up by seconds.
      now=performance.now();
      const elapsed=last ? Math.max(0,now-last) : 0;
      // Limit the unhurried menu to 30 fps. Don't feed that intentional
      // pacing to the adaptive resolution governor.
      if (opening.resting && !dirty && !resizePending && elapsed<32 && last) return;
      last=now;
      if (paused && !dirty && !resizePending) return;
      if (resizePending) {quality.resize();resizePending=false;}
      if (!paused && !opening.resting) quality.sample(elapsed);
      opening.draw(paused?0:elapsed/1000,state,dirty);
      dirty=false;
      if (opening.active && !paused) {
        sound.preview(opening.introId);
        if (metrics) Object.assign(hud.dataset,sound.metrics);
      }
      return;
    }
    if (photo || paused) { if (dirty) draw(0); return; }
    const ms = last ? Math.max(0,now-last) : 0;
    last = now;
    // Continue sampling controls and advancing 120 Hz physics even when
    // skipping a WebGL frame. A held control must not gain or lose ticks.
    simulate(Math.min(flightConfig.frameLimit,ms/1000));
    if (lost || paused || photo || !pacer.due(now,quality.cap)) return;
    const elapsed=lastDraw===null?0:now-lastDraw;
    lastDraw=now;
    const start=performance.now();
    const cap=quality.cap;
    quality.sample(elapsed);
    if (cap!==quality.cap) {pacer.reset();pacer.due(now,quality.cap);}
    draw(Math.min(flightConfig.frameLimit,elapsed/1000));
    draws++;
    observeDraw(now,start);
  }
  window.addEventListener('pagehide',e=>{
    saveProgress();
    if (e.persisted) return;
    disposed = true;
    landscape.dispose();
    window.removeEventListener('storage',syncEvidence);
    backup.dispose();
    discovery.dispose();
    originDesk.close();lab.close();flightLab.dispose();research.dispose();
    chart.course.removeFromParent();
    navigation.dispose(); chart.dispose(); cabin.dispose(); ground.dispose(); rocket.dispose(); sky.dispose(); world.dispose();
    opening?.dispose();
    sound.dispose(); renderer.dispose();
  });
  quality.resize();
  const warmup=performance.now();
  if (opening) {
    sim.setPaused(true);
    // Submit the first frame under the loader. Cold shader compilation
    // must not consume the opening's sunrise.
    opening.draw(0,state);
  } else {
    // Direct launch has no title scene. Compile its first view under the
    // loader too, before starting the display clock and sampling controls.
    draw(0);
  }
  const readyAt=performance.now();
  energy.startup(readyAt-warmup);
  sync();
  requestAnimationFrame(now=>{
    if (!lost) boot.hidden=true;
    // rAF may already have been queued before the initial shader links.
    frame(Math.max(now,readyAt));
  });
}
try { start(); } catch (err) {
  console.error(err);
  fallback('星域初始化失败，请检查浏览器的 WebGL 2 支持。');
}
