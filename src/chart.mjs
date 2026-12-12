import * as T from 'three';
import {flightConfig} from './tuning.mjs';

export function createChart(bodies,journal,sim,select) {
  const $ = id=>document.getElementById(id);
  const byId = new Map(bodies.map(b=>[b.id,b]));
  const samples = new Float32Array(97*3);
  const geo = new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(samples,3).setUsage(T.DynamicDrawUsage));
  const course = new T.Line(geo,new T.LineBasicMaterial({color:0xffce83,transparent:true,opacity:.68,depthWrite:false}));
  course.frustumCulled = false;
  let lastTick = -Infinity;
  function forecast(s,visible) {
    course.visible = visible;
    if (!visible || s.tick-lastTick < 12) return;
    lastTick = s.tick;
    geo.setDrawRange(0,sim.trajectory(samples));
    geo.attributes.position.needsUpdate = true;
  }
  function book(s) {
    $('storage').textContent = journal.persistent ? '首次观测保存在这台设备上。' : '存储不可用，记录仅在本次飞行保留。';
    const entries = $('entries');
    entries.replaceChildren();
    if (!s.records.length) entries.textContent = '将船头朝向附近的天体，按住扫描，留下第一条记录。';
    for (const r of s.records.slice().reverse()) {
      const item = byId.get(r.id);
      const row = document.createElement('article'), title = document.createElement('h2');
      const note = document.createElement('p'), pos = document.createElement('small');
      title.textContent = item.name + '　·　' + item.phenomenon;
      title.style.color = item.color;
      note.textContent = item.note;
      pos.textContent = 'XYZ　'+r.position.map(n=>n.toFixed(2)).join('　')+'　·　T+'+(r.tick/flightConfig.stepHz).toFixed(1)+'s';
      row.append(title,note,pos);
      entries.append(row);
    }
  }
  function map(s,pin,predict) {
    journal.flush();
    const canvas = $('chart'), ctx = canvas.getContext('2d');
    const radius = Math.max(245,Math.abs(s.position[0]),Math.abs(s.position[2]))*1.16;
    const scale = 198/radius;
    const x = p=>310+p[0]*scale, y = p=>210+p[2]*scale;
    ctx.setTransform(2,0,0,2,0,0);
    ctx.clearRect(0,0,620,420);
    ctx.strokeStyle = '#89d7ff30';
    ctx.lineWidth = 1;
    for(let i=1;i<=5;i++){
      ctx.beginPath(); ctx.arc(310,210,i*40,0,Math.PI*2); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(310,0); ctx.lineTo(310,420); ctx.moveTo(0,210); ctx.lineTo(620,210); ctx.stroke();
    ctx.fillStyle = '#9cb2ca';
    ctx.font = '15px monospace';
    ctx.fillText('−Z  ↑',16,28);
    ctx.fillText('X →',16,402);
    ctx.fillText(Math.round(40/scale)+' u / 格',510,402);
    function draw(points,color) {
      let pen = false;
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
      for(const p of points) {
        if(!p) { pen = false; continue; }
        if(pen) ctx.lineTo(x(p),y(p)); else ctx.moveTo(x(p),y(p));
        pen = true;
      }
      ctx.stroke();
    }
    draw(journal.trail,'#8be9f2b3');
    if(predict) {
      const n = sim.trajectory(samples);
      ctx.setLineDash([6,5]);
      draw(Array.from({length:n},(_,i)=>samples.subarray(3*i,3*i+3)),'#ffca7c');
      ctx.setLineDash([]);
      lastTick = -Infinity;
    }
    const choices = $('objects');
    choices.replaceChildren();
    const position = new T.Vector3().fromArray(s.position);
    const labels = [];
    for (const body of bodies) {
      const p = body.position, a = x(p), b = y(p);
      const marked = pin === body.id;
      const distance = new T.Vector3().fromArray(p).distanceTo(position);
      ctx.fillStyle = body.color;
      ctx.beginPath(); ctx.arc(a,b,Math.max(3.5,body.radius*scale),0,Math.PI*2); ctx.fill();
      if(marked) {
        ctx.strokeStyle = body.color;
        ctx.beginPath(); ctx.arc(a,b,13,0,Math.PI*2); ctx.stroke();
      }
      // Place text in free lanes, connecting the label to its projected centre.
      let left = a<310 ? a-116 : a+17, top = b+5;
      while(labels.some(([u,v])=>Math.abs(u-left)<110 && Math.abs(v-top)<21)) top+=22;
      labels.push([left,top]);
      ctx.strokeStyle = body.color+'99'; ctx.lineWidth = 1;
      ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(left+(a<310?96:0),top-6);ctx.stroke();
      ctx.font = '16px sans-serif'; ctx.fillText(body.name,left,top);
      const button = document.createElement('button');
      button.style.color = body.color;
      button.setAttribute('aria-pressed',String(marked));
      const name = document.createElement('span'), gap = document.createElement('small');
      name.textContent = (marked?'◆ ':'')+body.name;
      gap.textContent = Math.round(distance)+' u　ΔY '+Math.round(p[1]-s.position[1]);
      button.append(name,gap);
      button.onclick = ()=>select(marked?null:body.id);
      choices.append(button);
    }
    ctx.save();ctx.translate(x(s.position),y(s.position));ctx.rotate(Math.atan2(s.forward[0],-s.forward[2]));
    ctx.fillStyle = 'white';ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(7,8);ctx.lineTo(0,4);ctx.lineTo(-7,8);
    ctx.closePath();ctx.fill();ctx.restore();
    $('legend').textContent = '俯视 XZ　·　白色船首　·　青色航迹'+(predict?'　·　金色虚线为滑行预测':'');
  }
  return {course,forecast,book,map,dispose(){geo.dispose();course.material.dispose();}};
}
