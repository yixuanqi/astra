import {version,releaseName,release as releaseLabel} from './version.mjs';
import {backupLimit} from './backup.mjs';
import {systemAt} from './catalog.mjs';

const $=id=>document.getElementById(id);
const label='ASTRA · 星海漫游 '+releaseLabel;
const seenKey='astra:guide:1';

// A suggestion, never an input owner. Only the player's explicit choice
// marks an object. Look up the nearest local body again when replaying.
export function createCoach({state,bodies,ui,discovery,menu,release,engage,clearDeep}) {
  const coach=$('coach'),action=$('coachTry'),touch=matchMedia('(pointer:coarse),(max-width:760px)');
  let step='',target;
  function show(next){
    step=coach.dataset.step=next;
    coach.hidden=!step;
    if (!step) return;
    const phone=touch.matches||document.documentElement.classList.contains('touchUI'), code=discovery.code(target);
    const tips={
      turn:['看向附近',phone?'左摇杆转向，也可轻点星空。':'方向键转向，也可点击星空。','对准 '+code],
      thrust:['试试滑行',phone?'轻按推进，松手后按制动停稳。':'轻按 W 推进，松开后按 X 制动。','试试扫描'],
      brake:['松手后仍会滑行',phone?'按住制动，留意速度表。':'按住 X 制动，留意速度表。','试试扫描'],
      scan:['听见星光',phone?'朝向天体，靠近后按住扫描。':'朝向天体，靠近后按住 F 扫描。', '打开星图'],
    };
    const [title,hint,button]=tips[step];
    $('coachTitle').textContent=title;
    $('coachTip').textContent=hint;
    action.textContent=button;
  }
  function begin(auto=false){
    try{
      if (auto && localStorage.getItem(seenKey)) return;
      localStorage.setItem(seenKey,'1');
    }catch{ /* Hints remain available without storage. */ }
    const here=systemAt(state.position).id;
    const distance=b=>Math.hypot(...b.position.map((n,i)=>n-state.position[i]));
    const nearby=bodies.filter(b=>(b.system??'home')===here).sort((a,b)=>distance(a)-distance(b));
    target=(nearby.find(b=>!discovery.info(b.id).scanned)??nearby[0]??bodies[0]).id;
    show(state.landed?'scan':'turn');
  }
  $('skipGuide').onclick=()=>{release();show('')};
  $('replayGuide').onclick=e=>{menu();engage(e);begin()};
  action.onclick=()=>{
    if (step==='turn'){
      clearDeep();
      ui.select(target);
      ui.point();
      show('thrust');
    } else if (step==='scan'){
      show('');
      menu('atlas');
    } else show('scan');
  };
  touch.addEventListener('change',()=>show(step));
  return {begin,update(command,scanned){
    if (!step) return;
    if (scanned || state.landed || command.maneuver) show('');
    else if (step!=='scan'&&(command.brake||command.slow||command.scan||state.sliding||(step==='brake' && Math.hypot(...state.velocity)<.5))) show('scan');
    else if ((step==='turn'||step==='thrust')&&command.throttle) show('brake');
    else if (step==='turn'&&(command.yaw||command.pitch||command.aim)) show('thrust');
  }};
}

export function createDesks({backup,reopenSave,flush,persistent,summary,settings}){
  document.title=label;
  for (const el of document.querySelectorAll('[data-version]')) el.textContent='v'+version+' · '+releaseName;
  const save=$('saveDesk'),feedback=$('feedbackDesk'),file=$('importFile');
  const preview=$('savePreview'),notice=$('saveNotice');
  let request=0;
  function cancel(message=''){
    request++;
    backup.cancel();
    file.value='';
    preview.hidden=true;
    $('saveSummary').textContent='';
    notice.textContent=message;
  }
  $('openSave').onclick=()=>{
    cancel(backup.message);
    save.showModal();
    save.scrollTop=0;
  };
  $('closeSave').onclick=()=>save.close();
  save.onclose=()=>cancel();
  $('exportSave').onclick=()=>{
    try{
      flush();
      if(!backup.available||!persistent())throw Error(backup.message||'部分进度仅在本页保留，无法完整导出。');
      const text=backup.exportFile();
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([text],{type:'application/json'}));
      link.download='ASTRA-v'+version+'-'+Date.now()+'.json';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      notice.textContent='已请求下载。请在下载列表确认文件已保存。';
    }catch(e){notice.textContent=e.message}
  };
  $('chooseSave').onclick=()=>{cancel();file.click()};
  file.onchange=async()=>{
    const f=file.files[0];
    if(!f)return;
    cancel('正在校验…');
    const token=request;
    try{
      if(f.size>backupLimit)throw Error('文件超过 2 MiB，请选择 ASTRA 备份。');
      const text=await f.text();
      if(token!==request||!save.open)return;
      const s=backup.preview(text);
      notice.textContent='';
      $('saveSummary').textContent='v'+s.version+'　'+new Date(s.createdAt).toLocaleString()+
        '\n安全点 '+s.anchors+' · 扫描 '+s.scans+' · 样本 '+s.samples+' · 余额 '+s.balance+' TP'+
        (s.skippedAnchors?'\n注意 · 星域变化使 '+s.skippedAnchors+' 个旧安全点不再安全。确认导入会跳过这些点。':'')+
        '\n设备 '+s.installed+' · 科研记录 '+s.measurements+' · 前哨 '+s.stations+' · 在途 '+s.shipments+
        (s.strataReadings?'\n地层记录 '+s.strataReadings+' · '+(s.strataSolved?'已核验形成历史':'尚未核验形成历史'):'')+
        (s.microReadings?'\n显微复查 '+s.microReadings+' · '+(s.microSolved?'已核验生命线索':'尚未核验生命线索'):'')+
        (s.iceCores?'\n冰下取样 '+s.iceCores+' · 显微复查 '+s.iceViews+
          (s.iceMarked!==null?' · 已标记 '+s.iceMarked+' m':'')+
          (s.iceSolved?' · 已核验深度':'')+(s.iceLinked?' · 已比对旧样':''):'')+
        (s.ancientPlan||s.ancientPrior?'\n远古回声'+(s.ancientPrior?' · 预测前观测':'')+
          (s.ancientPlan?' · 已预测':'')+(s.ancientSample?' · 已复测':'')+(s.ancientSolved?' · 已核验':''):'')+
        (s.originPlan?'\n生命之源 · 已预测'+(s.originBore?' · 旁孔已封存 · 双场 '+s.originViews+'/3':'')+
          (s.originSolved?' · 已核验':''):'')+
        (s.sightings?'\n断弦裂隙 · '+s.sightings+' 处实测视线':'')+
        (s.diamondAngles||s.diamondOrbits?'\n晶光之境 · 折射 '+s.diamondAngles+' 档 · 轨道 '+s.diamondOrbits+' 档'+(s.diamondSolved?' · 已核验':''):'')+
        (s.goldCompared||s.goldOrbits?'\n黄金世界'+(s.goldCompared?' · 已比较反光':'')+
          ' · 轨道 '+s.goldOrbits+' 档'+(s.goldSolved?' · 已核验':''):'')+
        (s.shoalOrbits?'\n砾舟 · 参照轨道 '+s.shoalOrbits+' 档':'');
      preview.hidden=false;
      $('cancelImport').focus({preventScroll:true});
      preview.scrollIntoView({block:'nearest'});
    }catch(e){
      if(token===request)cancel((e.name==='Error'?e.message:'无法读取这份备份。')+' 当前进度未变。');
    }
  };
  $('cancelImport').onclick=()=>{cancel('已取消，当前进度未变。');$('chooseSave').focus()};
  $('confirmImport').onclick=async()=>{
    const token=request;
    $('confirmImport').disabled=true;
    try{
      await backup.confirm();
      reopenSave();
    }catch(e){
      if(token===request){cancel(e.message);notice.scrollIntoView({block:'nearest'})}
    }finally{$('confirmImport').disabled=false}
  };

  const entry=$('feedbackInput'),device=$('includeDevice'),log=$('includeLog');
  const output=$('feedbackPreview'),status=$('feedbackNotice');
  function refresh(){
    const lines=[label,entry.value.trim()||'操作步骤：\n预期结果：\n实际情况：'];
    if(device.checked)lines.push(navigator.userAgent,innerWidth+' × '+innerHeight+
      ' · DPR '+devicePixelRatio+' · '+settings());
    if(log.checked)lines.push(summary());
    output.value=lines.join('\n');
    status.textContent='';
  }
  function clearFeedback(){
    device.checked=log.checked=false;
    entry.value=output.value=status.textContent='';
  }
  function closeFeedback(){
    clearFeedback();
    feedback.close();
  }
  $('openFeedback').onclick=()=>{
    clearFeedback();
    refresh();
    feedback.showModal();
    feedback.scrollTop=0;
  };
  for(const input of [entry,device,log])input.oninput=refresh;
  $('closeFeedback').onclick=closeFeedback;
  // Native close events can arrive after the next dialog has opened.
  feedback.onclose=()=>{if(!feedback.open)clearFeedback()};
  $('copyFeedback').onclick=async()=>{
    const text=output.value;
    try{
      await navigator.clipboard.writeText(text);
      if(output.value===text)status.textContent='已复制，可自行粘贴分享。';
    }catch{
      if(!feedback.open||output.value!==text)return;
      output.focus();output.select();
      status.textContent='浏览器限制剪贴板，请复制上方已选文字。';
    }
    status.scrollIntoView({block:'nearest'});
  };
  return {get active(){return save.open||feedback.open},close(){save.close();closeFeedback()}};
}
