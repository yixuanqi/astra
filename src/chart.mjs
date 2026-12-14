import * as T from 'three';
import {flightConfig} from './tuning.mjs';
import {layoutId} from './catalog.mjs';
import {createAtlas} from './atlas.mjs';
import {profile} from './discovery.mjs';

const observationNames = {
  cloud:'穿过云层',aurora:'掠过极光',beam:'进入辐射束',dust:'穿过暗尘',ring:'穿越冰环',
  eclipse:'观测到双星相食',stream:'穿过物质流',belt:'进入碎石密集区',pressure:'下潜至高压层',
  tide:'感受到潮汐引力',skim:'贴近表面滑行',
};

function historicalChart(canvas,points) {
  const ctx=canvas.getContext('2d'), w=canvas.width, h=canvas.height;
  ctx.clearRect(0,0,w,h);
  let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
  for (const p of points) if (p) {
    x0=Math.min(p[0],x0); x1=Math.max(p[0],x1);
    z0=Math.min(p[2],z0); z1=Math.max(p[2],z1);
  }
  if (!Number.isFinite(x0)) return;
  const scale=.8*Math.min(w/Math.max(.1,x1-x0),h/Math.max(.1,z1-z0));
  ctx.strokeStyle='#8be9f2';ctx.lineWidth=3;ctx.fillStyle='#ffd388';ctx.beginPath();
  let drawing=false;
  for (const p of points) {
    if (!p) {drawing=false;continue;}
    const x=w/2+(p[0]-(x0+x1)/2)*scale, z=h/2+(p[2]-(z0+z1)/2)*scale;
    if (drawing) ctx.lineTo(x,z);
    else {ctx.moveTo(x,z);ctx.fillRect(x-4,z-4,8,8);}
    drawing=true;
  }
  ctx.stroke();
  ctx.font='22px sans-serif';ctx.fillText('俯视　−Z ↑　+X →　·　方点为航段起点',18,29);
}

export function createChart(bodies,journal,sim,select,discovery,flightLab,research,menu,rover) {
  const $ = id=>document.getElementById(id);
  const byId = new Map(bodies.map(b=>[b.id,b]));
  const samples = new Float32Array(97*3);
  const positions = new Float64Array(samples.length);
  const geo = new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(samples,3).setUsage(T.DynamicDrawUsage));
  const course = new T.Line(geo,new T.LineBasicMaterial({color:0xffce83,transparent:true,opacity:.68,depthWrite:false}));
  course.frustumCulled = false;
  let lastTick = -Infinity, recoveries = -1, count = 0;
  function plot(s) {
    if (s.tick===lastTick && s.recoveries===recoveries) return;
    lastTick = s.tick;
    recoveries = s.recoveries;
    // Preserve metre-scale detail when travelling far from the origin.
    count = sim.trajectory(positions);
    course.position.fromArray(s.position);
    for (let i=0;i<count*3;i++) samples[i] = positions[i]-s.position[i%3];
    geo.setDrawRange(0,count);
    geo.attributes.position.needsUpdate = true;
  }
  function forecast(s,visible) {
    course.visible = visible;
    if (visible && (s.tick-lastTick>=12 || s.recoveries!==recoveries)) plot(s);
  }
  function book(s) {
    $('tpTotal').textContent=discovery.points+' TP';
    const awards=$('tpHistory');
    awards.replaceChildren();
    for(const item of discovery.evidence.reverse()){
      if(!item.points) continue;
      const row=document.createElement('div'),title=document.createElement('span'),value=document.createElement('b');
      const reason=({land:'首次着陆',scan:'主动扫描',sample:item.site,observe:observationNames[item.kind]})[item.type];
      title.textContent=discovery.name(item.id)+' · '+reason;
      value.textContent='+'+item.points;
      row.append(title,value);awards.append(row);
    }
    $('storage').textContent = !journal.persistent || !discovery.persistent ? '存储不可用，记录仅在本次飞行保留。' :
      location.protocol==='file:' ? '离线文件的记录仅在浏览器允许本地存储时保留。' : '首次观测保存在这台设备上。';
    const history = journal.history, layouts = $('historyLayout');
    $('history').hidden = !history.length;
    layouts.hidden = history.length<2;
    layouts.replaceChildren();
    if (history.length) {
      history.forEach((h,i)=>layouts.add(new Option(h.layoutId,String(i))));
      layouts.onchange = ()=>historicalChart($('historicChart'),history[layouts.selectedIndex].points);
      layouts.onchange();
    }
    const events = $('observations'), observed = journal.observations;
    events.replaceChildren();
    if (observed.length) events.textContent = '沿途现象';
    for (const r of observed.reverse()) {
      const row = document.createElement('p');
      row.textContent = discovery.name(r.id)+' · '+(observationNames[r.kind] ?? r.kind)+
        '　T+'+(r.tick/flightConfig.stepHz).toFixed(1)+' s';
      events.append(row);
    }
    const entries = $('entries');
    entries.replaceChildren();
    const records = journal.records;
    if (!records.length) entries.textContent = '将船头朝向附近的天体，按住扫描，留下第一条记录。';
    for (const r of records.reverse()) {
      const item = byId.get(r.id);
      const row = document.createElement('article'), title = document.createElement('h2');
      const note = document.createElement('p'), pos = document.createElement('small');
      title.textContent = item.name + '　·　' + item.phenomenon;
      title.style.color = item.color;
      const p=profile(item);
      const brief=document.createElement('p');
      brief.className='bookAccess';
      brief.textContent=p.type+'　·　'+p.access+'　·　'+discovery.info(item.id).stage;
      note.textContent = item.note.replace('沧蓝星',discovery.name('blue'));
      pos.textContent = (r.layoutId===layoutId?'XYZ　':'旧布局历史坐标　')+
        r.position.map(n=>n.toFixed(2)).join('　')+'　·　T+'+(r.tick/flightConfig.stepHz).toFixed(1)+'s';
      row.append(title,brief,note,pos);
      entries.append(row);
    }
  }
  const atlas=createAtlas(bodies,discovery,select);
  function map(s,pin,predict,labBlock) {
    journal.flush();
    plot(s);
    const forecast=[];
    for(let i=0;i<count;i++) forecast.push(positions.slice(3*i,3*i+3));
    const hit=sim.forecastContact();
    if(hit) forecast.push(hit.position);
    atlas.open({s,pin,predict,forecast,trail:journal.trail,flightLab,research,menu,rover,labBlock});
  }
  return {course,forecast,book,map,observe:atlas.observe,close:atlas.close,dispose(){
    atlas.dispose();geo.dispose();course.material.dispose();
  }};
}
