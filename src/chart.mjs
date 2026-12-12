import * as T from 'three';
import {flightConfig} from './tuning.mjs';

export function createChart(bodies,journal,sim,select) {
  const $ = id=>document.getElementById(id);
  const byId = new Map(bodies.map(b=>[b.id,b]));
  const samples = new Float32Array(97*3);
  const positions = new Float64Array(samples.length);
  const geo = new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(samples,3).setUsage(T.DynamicDrawUsage));
  const course = new T.Line(geo,new T.LineBasicMaterial({color:0xffce83,transparent:true,opacity:.68,depthWrite:false}));
  course.frustumCulled = false;
  let lastTick = -Infinity, recoveries = -1;
  function forecast(s,visible) {
    course.visible = visible;
    if (!visible || (s.tick-lastTick < 12 && s.recoveries===recoveries)) return;
    lastTick = s.tick;
    recoveries = s.recoveries;
    // Preserve metre-scale detail when travelling far from the origin.
    const count = sim.trajectory(positions);
    course.position.fromArray(s.position);
    for (let i=0;i<count*3;i++) samples[i] = positions[i]-s.position[i%3];
    geo.setDrawRange(0,count);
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
  const canvas = $('chart'), ctx = canvas.getContext('2d');
  const groups = new Map(), hits = [];
  for (const b of bodies) {
    if (!groups.has(b.group)) groups.set(b.group,[]);
    groups.get(b.group).push(b);
  }
  const groupName = members => members.map(b=>b.name).join(' / ');
  for (const [key,members] of groups) $('mapGroup').add(new Option(groupName(members),key));

  let view;
  const distance = (p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
  function map(s,pin,predict) {
    journal.flush();
    const nearest = bodies.reduce((a,b)=>distance(a.position,s.position)<=distance(b.position,s.position)?a:b);
    const group = (byId.get(pin) ?? nearest).group;
    const forecast = [];
    if (predict) {
      const n = sim.trajectory(positions);
      for (let i=0;i<n;i++) forecast.push(positions.subarray(3*i,3*i+3));
    }
    view = {s,pin,predict,forecast,group};
    focus(null);
  }
  function mark(b) { select(b.id===view.pin ? null : b.id); }
  function focus(group) {
    if (group) view.group = group;
    view.local = !!group;
    $('mapGroup').value = group ?? '';
    $('globalMap').setAttribute('aria-pressed',String(!group));
    $('localMap').setAttribute('aria-pressed',String(!!group));
    const choices = $('objects');
    choices.replaceChildren();
    const {s,pin,predict} = view;
    for (const b of group ? groups.get(group) : bodies) {
      const button = document.createElement('button');
      button.dataset.body = b.id;
      button.style.color = b.color;
      button.setAttribute('aria-pressed',String(pin===b.id));
      const name = document.createElement('span'), gap = document.createElement('small');
      name.textContent = (pin===b.id?'◆ ':'')+b.name;
      const dy = Math.round(b.position[1]-s.position[1]);
      gap.textContent = Math.round(distance(b.position,s.position))+' u　ΔY '+(dy>0?'+':'')+dy;
      button.append(name,gap);
      button.onclick = ()=>mark(b);
      choices.append(button);
    }
    canvas.dataset.mode = group ? 'local' : 'global';
    canvas.dataset.group = group ?? '';
    $('legend').textContent = '白箭 · 船首　青线 · 航迹'+(predict?'　金线 · 预测':'')+(group?'　虚圈 · 扫描范围':'');
    $('chartHint').textContent = (group?'点图上天体或下方名称标记。':'点图放大天体组，点名称标记。')+
      '再选可取消。ΔY 为相对高度。';
    paint();
  }
  $('globalMap').onclick = ()=>focus(null);
  $('localMap').onclick = ()=>focus(view.group);
  $('mapGroup').onchange = e=>focus(e.target.value || null);
  canvas.onclick = e=>{
    const rect = canvas.getBoundingClientRect(), x = e.clientX-rect.left, y = e.clientY-rect.top;
    const hit = hits.find(h=>Math.abs(x-h.cx)<h.w/2 && Math.abs(y-h.cy)<15) ??
      hits.filter(h=>Math.hypot(x-h.x,y-h.y)<=Math.max(h.r,18))
        .sort((a,b)=>Math.hypot(x-a.x,y-a.y)-Math.hypot(x-b.x,y-b.y))[0];
    if (hit) view.local ? mark(hit.body) : focus(hit.body.group);
  };

  function paint() {
    const {width:w,height:h} = canvas.getBoundingClientRect();
    if (!view || !w || !h) return; // A hidden dialog has not been laid out yet.
    const {s,pin,group,local,forecast} = view;
    const members = local ? groups.get(group) : [...groups.keys()].map(key=>byId.get(key));
    canvas.width = Math.round(2*w);
    canvas.height = Math.round(2*h);
    ctx.setTransform(2,0,0,2,0,0);
    hits.length = 0;
    const xBounds = [], zBounds = [];
    for (const b of members) {
      const r = local ? b.scanRange : b.radius;
      xBounds.push(b.position[0]-r,b.position[0]+r);
      zBounds.push(b.position[2]-r,b.position[2]+r);
    }
    if (!local) { xBounds.push(s.position[0]); zBounds.push(s.position[2]); }
    const x0 = Math.min(...xBounds), x1 = Math.max(...xBounds);
    const z0 = Math.min(...zBounds), z1 = Math.max(...zBounds);
    const inset = local ? 18 : 38;
    const scale = Math.max(.00001,Math.min((w-2*inset)/(x1-x0),(h-2*inset)/(z1-z0)));
    const X = p=>w/2+(p[0]-(x0+x1)/2)*scale, Z = p=>h/2+(p[2]-(z0+z1)/2)*scale;
    const tau = 2*Math.PI;
    const circle = (x,y,r,color,width=1)=>{
      ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke();
    };
    const goal = 48/scale, power = 10**Math.floor(Math.log10(goal));
    const unit = power*[1,2,5,10].find(k=>k*power>=goal), size = unit*scale;
    ctx.strokeStyle = '#89d7ff25';
    ctx.beginPath();
    for (let x=w/2%size;x<w;x+=size) {ctx.moveTo(x,0);ctx.lineTo(x,h);}
    for (let y=h/2%size;y<h;y+=size) {ctx.moveTo(0,y);ctx.lineTo(w,y);}
    ctx.stroke();
    ctx.font = '11px monospace';ctx.fillStyle = '#a3bbce';
    ctx.fillText('−Z ↑   +X →',12,18);
    ctx.fillText(unit+' u / 格',12,h-10);
    function path(points,color) {
      let pen = false;
      ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.beginPath();
      for (const p of points) {
        if (!p) {pen=false;continue;}
        if (pen) ctx.lineTo(X(p),Z(p)); else ctx.moveTo(X(p),Z(p));
        pen = true;
      }
      ctx.stroke();
    }
    path(journal.trail,'#8be9f2b3');
    ctx.setLineDash([5,4]);path(forecast,'#ffca7c');ctx.setLineDash([]);

    const sx = X(s.position), sy = Z(s.position);
    const off = Math.abs(sx-w/2)>w/2-12 || Math.abs(sy-h/2)>h/2-12;
    if (off) {
      ctx.fillStyle='#b7cce1';ctx.textAlign='right';ctx.fillText('飞船在图外',w-12,h-10);
    }
    const labels = members.map(b=>{
      const x = X(b.position), y = Z(b.position), color = b.color;
      const marked = local ? b.id===pin : b.group===byId.get(pin)?.group;
      const r = Math.max(4,scale*b.radius);
      if (local) {
        ctx.setLineDash([4,5]);circle(x,y,b.scanRange*scale,color+'6e');ctx.setLineDash([]);
        if (b.kind==='belt') {
          const parent = byId.get(b.parent).position;
          const radial = new T.Vector3(...b.position).sub(new T.Vector3(...parent));
          const side = new T.Vector3(.15,1,.35).cross(radial).setLength(radial.length());
          ctx.beginPath();
          for (let i=0;i<=100;i++) {
            const a = tau*i/100, c = Math.cos(a)*scale, d = Math.sin(a)*scale;
            ctx.lineTo(X(parent)+c*radial.x+d*side.x,Z(parent)+c*radial.z+d*side.z);
          }
          ctx.lineWidth=3;ctx.strokeStyle=color+'72';ctx.stroke();
        }
        if (b.rings) {
          const n = new T.Vector3(...b.axis).normalize();
          const angle = Math.atan2(n.x,-n.z);
          for (const factor of b.rings) {
            const radius = factor*b.radius*scale;
            ctx.beginPath();ctx.ellipse(x,y,radius,radius*Math.abs(n.y),angle,0,tau);
            ctx.strokeStyle = color+'a0';ctx.stroke();
          }
        }
        if (b.kind==='nebula') {
          circle(x,y,b.visualRadius*scale,color+'55');
          ctx.fillStyle = color+'28';ctx.fill();
        }
      }
      if (marked) circle(x,y,r+5,'#ffd388',1.5);
      const gradient = ctx.createRadialGradient(x-r*.33,y-r*.44,0,x,y,r);
      gradient.addColorStop(0,color);
      gradient.addColorStop(1,b.kind==='lens'?'#01040d':color+'50');
      circle(x,y,r,color);ctx.fillStyle = gradient;ctx.fill();
      const name = local ? b.name : groupName(groups.get(b.group));
      return {body:b,x,y,r,name};
    });
    // Label lanes stay in screen pixels even when the ship leaves the cluster.
    ctx.font = (w<450?11:13)+'px sans-serif';
    ctx.textAlign='center';ctx.textBaseline='middle';
    for (const label of labels) {
      const {body,x,y,r,name} = label;
      const width = ctx.measureText(name).width+16;
      const side = x>w/2 ? -1 : 1;
      let cx,cy;
      outer: for (let step=0;step<24;step++) {
        const dx = side*(step%2?-1:1);
        cx = T.MathUtils.clamp(x+dx*(r+width/2+10),width/2+3,w-width/2-3);
        cy = T.MathUtils.clamp(y+(step%4<2?-1:1)*Math.ceil(Math.floor(step/2)/2)*25,28,h-28);
        if (Math.abs(sx-cx)<width/2+12 && Math.abs(sy-cy)<22) continue;
        if (labels.some(l=>Math.abs(l.x-cx)<width/2+l.r && Math.abs(l.y-cy)<12+l.r)) continue;
        if (!hits.some(p=>Math.abs(p.cx-cx)<(p.w+width)/2 && Math.abs(p.cy-cy)<23)) break outer;
      }
      hits.push({...label,cx,cy,w:width});
      ctx.strokeStyle = body.color+'99';
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(cx,cy);ctx.stroke();
      ctx.fillStyle='#081728ec';
      ctx.beginPath();ctx.roundRect(cx-width/2,cy-10,width,20,6);ctx.fill();
      ctx.fillStyle = body.color;ctx.fillText(name,cx,cy);
    }
    if (!off) {
      ctx.save();ctx.translate(sx,sy);ctx.rotate(Math.atan2(s.forward[0],-s.forward[2]));
      ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(7,8);ctx.lineTo(0,4);ctx.lineTo(-7,8);
      ctx.closePath();ctx.lineWidth=2;ctx.strokeStyle='#10283d';ctx.stroke();ctx.fillStyle='#fff';ctx.fill();ctx.restore();
    }
  }
  const observer = new ResizeObserver(paint);
  observer.observe(canvas);
  return {course,forecast,book,map,dispose(){observer.disconnect();geo.dispose();course.material.dispose();}};
}
