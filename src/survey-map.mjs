import {surfaceNormal,surfaceRegion,surfaceField} from './rover.mjs';
import {bodies} from './catalog.mjs';

// The local chart projects onto the tangent plane, even at a pole. The full
// chart uses planet-fixed latitude and longitude and splits the wrap seam.
const colours={
  blue:[[13,38,83],[20,70,112],[22,112,146],[40,165,167],[188,212,167]],
  drift:[[32,58,95],[42,84,120],[91,140,170],[144,199,208],[220,238,244]]
};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const size=2.4;

export function createSurveyMap(rover,discovery){
  const trail=[],max=1800;
  let current=null,interval=0;
  function record(s){
    if(!s){current=null;return;}
    if(current!==s){
      trail.length=0;current=s;interval=0;
    }
    if(s.distance<interval)return;
    interval=s.distance+.04;
    if(trail.length>=max)trail.shift();
    trail.push({normal:s.normal.slice(),lat:s.lat,lon:s.lon});
  }
  function show(){
    const host=document.getElementById('roverSamples');
    const active=rover.state, all=rover.samples;
    if(!active && !all.length)return;
    const home=active?surfaceRegion(active.id,active.home):null;
    if(home)home.normal=active.home;
    const area=document.createElement('div');
    area.className='surveyChart';
    const row=document.createElement('div');
    const map=document.createElement('canvas'), label=document.createElement('p');
    map.width=800;map.height=400;
    const ctx=map.getContext('2d'),choices=[];
    area.append(row,map,label);
    host.querySelector('p').after(area);
    const add=(name,id,local=false)=>{
      const btn=document.createElement('button');
      row.append(btn);btn.textContent=name;
      btn.onclick=()=>render(body,local,btn);
      const body=bodies.find(b=>b.id===id);
      choices.push(btn);
    };
    if(active)add('车旁',active.id,true);
    const ids=new Set([active?.id,...all.map(s=>s.id)]);
    for(const body of bodies) if(ids.has(body.id)) add(discovery.name(body.id)+'全图',body.id);
    function render(body,local,button){
      for(const btn of choices)btn.setAttribute('aria-pressed',String(button===btn));
      const driving=active?.id===body.id;
      const n=[],s={},width=240,height=120;
      const grid=document.createElement('canvas');
      grid.width=width;grid.height=height;
      const brush=grid.getContext('2d'),image=brush.createImageData(width,height);
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const u=(x+.5)/width-.5,v=.5-(y+.5)/height;
        if(local){
          const length=Math.hypot(u,v/2),a=size*length/body.radius;
          const k=length?Math.sin(a)/length:size/body.radius,c=Math.cos(a);
          for(let i=0;i<3;i++)n[i]=active.normal[i]*c+k*(u*active.right[i]+v*.5*active.forward[i]);
        }else surfaceNormal(body.id,v*180,u*360,n);
        surfaceField(body.id,n,s);
        const tint=colours[body.id][s.zone],k=(y*width+x)*4;
        for(let i=0;i<3;i++)image.data[k+i]=tint[i]*(.68+.28*s.local);
        image.data[k+3]=255;
      }
      brush.putImageData(image,0,0);ctx.drawImage(grid,0,0,800,400);
      ctx.strokeStyle='#c4f6ff3d';ctx.lineWidth=1;
      ctx.beginPath();
      for(let i=1;i<12;i++){
        ctx.moveTo(i*800/12,0);ctx.lineTo(i*800/12,400);
        if(i<6){ctx.moveTo(0,i*400/6);ctx.lineTo(800,i*400/6);}
      }
      ctx.stroke();
      function point(p){
        if(!local)return [400+p.lon*800/360,200-p.lat*400/180];
        const x=dot(active.right,p.normal),y=dot(active.forward,p.normal),r=Math.hypot(x,y);
        const k=Math.atan2(r,dot(active.normal,p.normal))*body.radius*800/size/Math.max(r,1e-12);
        return [400+k*x,200-k*y];
      }
      function pin(p,color,r,shape){
        const [x,y]=point(p);
        ctx.fillStyle=color;ctx.strokeStyle='#062039';ctx.lineWidth=3;
        ctx.beginPath();
        if(shape==='ship')ctx.rect(x-r,y-r,r*2,r*2);
        else if(shape==='vehicle'){
          ctx.moveTo(x,y-r);ctx.lineTo(x-r*.84,y+r);ctx.lineTo(x+r*.84,y+r);ctx.closePath();
        }else ctx.arc(x,y,r,0,2*Math.PI);
        ctx.fill();ctx.stroke();
      }
      if(driving){
        ctx.strokeStyle='#fff9d4';ctx.lineWidth=3;ctx.beginPath();
        let previous=null;
        for(const p of trail){
          const [x,y]=point(p);
          if(!previous || Math.hypot(x-previous[0],y-previous[1])>360)ctx.moveTo(x,y);
          else ctx.lineTo(x,y);
          previous=[x,y];
        }
        ctx.stroke();pin(home,'#ffb56f',11,'ship');
      }
      const samples=all.filter(p=>p.id===body.id);
      for(const p of samples)pin(p,'#8dffec',8);
      if(driving)pin(active,'#ffffff',13,'vehicle');
      const title=(local?'车头朝上 · 每格 0.2 u':'北向上 · 每格 30°');
      label.textContent=title+'　● 样本 '+samples.length+(driving?'　■ 火箭　▲ 探测车':'');
      map.setAttribute('aria-label',discovery.name(body.id)+'地貌示意。'+label.textContent);
    }
    choices[0].click();
  }
  return {record,show};
}
