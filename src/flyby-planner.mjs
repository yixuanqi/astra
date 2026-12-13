// Project the two actual coast segments onto a common encounter plane.
// Both axes come from the incoming 3D flight, independent of the cockpit view.
const $=id=>document.getElementById(id);
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
const unit=v=>v.map(x=>x/Math.hypot(...v));
const colors=['#9df4ef','#ffd48c'];
const tag=arc=>arc.maneuver.height<4?'A':'B';

function plot(canvas,planet,arcs,active) {
  const c=canvas.getContext('2d'),{width:w,height:h}=canvas;
  c.clearRect(0,0,w,h);
  if(!arcs.length)return [];
  const first=arcs[0],along=unit(first.entry.velocity);
  const radial=sub(first.entry.position,planet.position);
  const vertical=unit(radial.map((x,j)=>x-along[j]*dot(radial,along)));
  const plane=p=>{
    const v=sub(p,planet.position);
    return [dot(v,along),dot(v,vertical)];
  };
  const pad=planet.radius*1.08;
  const xy=[[-pad,-pad],[pad,pad],...arcs.flatMap(a=>a.trace.map(plane))];
  const xs=xy.map(p=>p[0]),ys=xy.map(p=>p[1]);
  const dx=Math.max(...xs)-Math.min(...xs),dy=Math.max(...ys)-Math.min(...ys);
  const scale=Math.min((w-110)/dx,(h-36)/dy);
  const cx=(w-dx*scale)/2-Math.min(...xs)*scale,cy=(h-dy*scale)/2-Math.min(...ys)*scale;
  const project=p=>{const [x,y]=plane(p);return [cx+x*scale,cy+y*scale]};
  const circle=(x,y,r)=>{c.beginPath();c.arc(x,y,r,0,Math.PI*2)};
  const r=planet.radius*scale;
  c.save();
  c.lineWidth=1;c.strokeStyle='#89bdd33b';
  for(let i=1;i<=4;i++){circle(cx,cy,r*i);c.stroke()}
  const light=c.createRadialGradient(cx-.42*r,cy-.4*r,0,cx,cy,r);
  light.addColorStop(0,'#f7dab0');light.addColorStop(.71,'#a8714b');light.addColorStop(1,'#413543');
  circle(cx,cy,r);c.fillStyle=light;c.fill();
  c.beginPath();c.ellipse(cx,cy,1.7*r,r*.25,-.22,0,Math.PI*2);
  c.strokeStyle='#f6ce926e';c.lineWidth=6;c.stroke();
  const paths=arcs.map(a=>a.trace.map(project));
  for(const i of arcs.map((_,k)=>k).sort((a,b)=>(a===active)-(b===active))){
    const arc=arcs[i],pts=paths[i],id=tag(arc),color=colors[id==='A'?0:1];
    c.globalAlpha=i===active?1:.74;
    c.strokeStyle=c.fillStyle=color;c.lineWidth=i===active?5:3;
    c.setLineDash(id==='A'?[]:[12,7]);c.beginPath();
    pts.forEach(([x,y],k)=>k?c.lineTo(x,y):c.moveTo(x,y));c.stroke();c.setLineDash([]);
    circle(...project(arc.peri.position),6);c.fill();
    const [x,y]=pts.at(-1),[u,v]=pts.at(-2),angle=Math.atan2(y-v,x-u);
    c.save();c.translate(x,y);c.rotate(angle);c.beginPath();
    c.moveTo(9,0);c.lineTo(-10,-8);c.lineTo(-10,8);c.fill();c.restore();
    c.font='bold 26px sans-serif';c.textBaseline='middle';c.fillText(id,x+13,y);
  }
  c.restore();
  return paths;
}

export function createFlybyPlanner(sim,planet,launch) {
  const toggle=$('flybyToggle'),panel=$('flybyPanel'),choices=$('flybyChoices'),canvas=$('flybyChart');
  const start=$('flybyStart'),tip=$('flybyTip');
  let arcs=[],paths=[],selected=-1,goal,mode,revision=0;
  function choose(i){
    selected=i;
    const arc=arcs[i];
    for(const [k,el] of Array.from(choices.children).entries())el.setAttribute('aria-pressed',String(i===k));
    paths=plot(canvas,planet,arcs,i);
    start.disabled=mode==='manual'||!arc;
    if(!arc)return;
    const detail='修正 '+arc.approach.toFixed(1)+' s　滑行 '+arc.time.toFixed(1)+' s';
    tip.textContent=mode==='manual'?'手动模式仅预览，切换引导后可点火。':detail+'　·　按住点火，入射后自动停推';
    start.textContent='准备掠行 · '+tag(arc);
  }
  async function show(visible){
    const request=++revision;
    panel.hidden=!visible;
    toggle.setAttribute('aria-expanded',String(visible));
    toggle.textContent=visible?'返回轨道与着陆':'比较掠行路线';
    $('planner').classList.toggle('comparing',visible);
    arcs=[];paths=[];selected=-1;
    choices.replaceChildren();
    canvas.hidden=start.hidden=start.disabled=true;
    panel.setAttribute('aria-busy',String(visible));
    if(!visible)return;
    $('flybyGoal').textContent=goal?'出口参照　'+goal.name:'掠行预览　·　未指定出口方向';
    tip.textContent='正在计算入射和离场轨迹…';
    const cancelled=()=>request!==revision;
    let result;
    try {
      result=await sim.flybyOptionsAsync(goal?.position,{cancelled});
    } finally {
      if(!cancelled())panel.setAttribute('aria-busy','false');
    }
    if(cancelled())return;
    if(!result){tip.textContent='船况已变化，请重新选线';return}
    arcs=result.arcs;
    canvas.hidden=!arcs.length;
    for(const [i,arc] of arcs.entries()){
      const button=document.createElement('button');
      const id=tag(arc);button.dataset.arc=id;
      const title=document.createElement('strong'),info=document.createElement('span');
      title.textContent=id+'  '+(id==='A'?'低掠':'高掠')+'　'+arc.turn.toFixed(1)+'°';
      info.textContent='近点 '+arc.height.toFixed(2)+' u'+(arc.error==null?'':' · 偏离 '+arc.error.toFixed(1)+'°');
      button.append(title,info);button.onclick=()=>choose(i);choices.append(button);
    }
    start.hidden=!arcs.length;
    tip.textContent=result.reason||'';
    choose(0);
  }
  toggle.onclick=()=>show(panel.hidden);
  canvas.onclick=e=>{
    const box=canvas.getBoundingClientRect();
    const x=(e.clientX-box.left)*canvas.width/box.width,y=(e.clientY-box.top)*canvas.height/box.height;
    let best=Infinity,index=selected;
    paths.forEach((points,i)=>{
      for(const [u,v] of points){const dist=Math.hypot(x-u,y-v);if(dist<best){best=dist;index=i}}
    });
    if(best<65)choose(index);
  };
  start.onclick=()=>{if(!start.disabled&&arcs[selected])launch(arcs[selected])};
  return {
    reset(enabled,reference,pilot){
      const same=enabled&&!toggle.hidden&&!panel.hidden;
      mode=pilot;goal=reference;toggle.hidden=!enabled;
      if(!same)show(false);else if(arcs.length)choose(selected);
    },
    close(){show(false)},
  };
}
