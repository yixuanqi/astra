import {eachFormation} from './landforms.mjs';
import {surfaceNormal,surfaceRegion,surfaceField,surfaceHeading} from './rover.mjs';
import {bodies} from './catalog.mjs';
import {bayReefs,bayReading,archCenter,bayForward,bayRight} from './echo-bay.mjs';

// The local chart projects onto the tangent plane, even at a pole. The full
// chart uses planet-fixed latitude and longitude and splits the wrap seam.
const colours={
  blue:[[13,38,83],[20,70,112],[22,112,146],[40,165,167],[188,212,167]],
  ochre:[[88,55,51],[199,110,58],[138,70,43],[227,149,89],[255,228,164],[178,96,81]],
  drift:[[32,58,95],[42,84,120],[91,140,170],[144,199,208],[220,238,244]]
};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
// The arch is 0.65 u from the bay origin. Reproject the axis here so
// the centre of the measured transit lands at the centre of the inset.
const archFrame={normal:archCenter,forward:surfaceHeading(archCenter,bayForward),right:bayRight};

export function createSurveyMap(rover,discovery,research){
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
    const records=(research?.evidence??[]).filter(e=>['S1','V1','V2'].includes(e.tech));
    if(!active && !all.length && !records.length)return;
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
      btn.onclick=()=>{
        render(body,local,btn);
        if(local==='channel')area.scrollIntoView({block:'nearest'});
      };
      const body=bodies.find(b=>b.id===id);
      choices.push(btn);
    };
    if(active)add('车旁',active.id,true);
    if(records.some(r=>r.tech==='V2'))add('浅海通道','blue','channel');
    const ids=new Set([active?.id,...all.map(s=>s.id),...records.map(e=>e.id)]);
    for(const body of bodies) if(ids.has(body.id)) add(discovery.name(body.id)+'全图',body.id);
    function render(body,local,button){
      for(const btn of choices)btn.setAttribute('aria-pressed',String(button===btn));
      const driving=active?.id===body.id,channel=local==='channel';
      const frame=channel?archFrame:active;
      const size=channel?1.2:2.4;
      const n=[],s={},width=240,height=120;
      const grid=document.createElement('canvas');
      grid.width=width;grid.height=height;
      const brush=grid.getContext('2d'),image=brush.createImageData(width,height);
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const u=(x+.5)/width-.5,v=.5-(y+.5)/height;
        if(local){
          const length=Math.hypot(u,v/2),a=size*length/body.radius;
          const k=length?Math.sin(a)/length:size/body.radius,c=Math.cos(a);
          for(let i=0;i<3;i++)n[i]=frame.normal[i]*c+k*(u*frame.right[i]+v*.5*frame.forward[i]);
        }else surfaceNormal(body.id,v*180,u*360,n);
        surfaceField(body.id,n,s);
        const tint=colours[body.id][s.zone],k=(y*width+x)*4;
        if(channel){
          const depth=bayReading(n,s).depth;
          const t=Math.min(1,depth/75),contour=depth%5<.45?25:0;
          image.data[k]=9+contour;
          image.data[k+1]=168-138*t+contour;
          image.data[k+2]=174-94*t+contour;
        }else for(let i=0;i<3;i++)image.data[k+i]=tint[i]*(.68+.28*s.local);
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
        if(!local){
          const {lat,lon}=p.lon==null?surfaceRegion(body.id,p.normal):p;
          return [400+lon*800/360,200-lat*400/180];
        }
        const x=dot(frame.right,p.normal),y=dot(frame.forward,p.normal),r=Math.hypot(x,y);
        const k=Math.atan2(r,dot(frame.normal,p.normal))*body.radius*800/size/Math.max(r,1e-12);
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
      function line(points,color,width){
        ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();
        let previous=null;
        for(const p of points){
          const [x,y]=point(p);
          if(!previous || Math.hypot(x-previous[0],y-previous[1])>360)ctx.moveTo(x,y);
          else ctx.lineTo(x,y);
          previous=[x,y];
        }
        ctx.stroke();
      }
      if(local && body.id==='ochre'){
        eachFormation(body,active.normal,active.home,1.48,(x,y,z,radius,id,kind)=>{
          pin({normal:[x,y,z]},kind===1?'#ffe6ab':kind===6?'#552f2c':'#965541',radius*800/size);
        });
      }
      if(local && body.id==='blue') {
        for(const reef of bayReefs)pin(reef,'#376679',reef.radius*800/size);
      }
      const measured=records.filter(e=>e.id===body.id&&(!channel||e.tech==='V2'));
      const legend=[];
      if(body.id==='ochre')legend.push(local?'深色为岩障 · 浅色为矿脉':'浅色为矿脉');
      if(driving&&!channel){
        line(trail,'#fff9d4',3);
        pin(home,'#ffb56f',11,'ship');
        if(active.sonar)line(active.sonar.trace,'#8cecfc',5);
        if(active.beacon){
          const b=active.beacon;
          line([{normal:b.origin},b],'#ffbe72',3);
          pin(b,'#ffbe72',10);
          legend.push(active.water?'● 浮标':'● 风标');
        }
      }
      for(const e of measured){
        if(e.tech==='V2'){
          const track=[{normal:e.start},{normal:e.through},e];
          line(track,'#073345',10);line(track,'#9dfbd8',5);
          for(const p of track)pin(p,'#9dfbd8',7);
          legend.push('浅海通道　穿洞 '+e.depth.toFixed(1)+' m　深差 '+Math.abs(e.from-e.to).toFixed(1)+' m');
          continue;
        }
        const echo=e.tech==='S1',color=echo?'#93edff':'#ffcc78';
        const a={normal:e.start};
        ctx.setLineDash([6,4]);line([a,e],color,4);ctx.setLineDash([]);
        pin(a,color,6);pin(e,color,6);
        const name=echo?(body.id==='blue'?'海床':body.id==='ochre'?'岩层':'冰层'):(body.id==='blue'?'洋流':'风速');
        legend.push(name+' '+e.from.toFixed(1)+' → '+e.to.toFixed(1)+(echo?' m':' m/s'));
      }
      const samples=all.filter(p=>p.id===body.id&&!channel);
      for(const p of samples)pin(p,'#8dffec',8);
      if(driving&&!channel)pin(active,'#ffffff',13,'vehicle');
      const title=channel?'深色为深水 · 每格 0.1 u · 等深线 5 m':(local?'车头朝上 · 每格 0.2 u':'北向上 · 每格 30°');
      label.textContent=title+(channel?'':'　● 样本 '+samples.length)+(driving&&!channel?'　■ 火箭　▲ 探测车':'')+
        (legend.length?'　'+legend.join('　'):'');
      map.setAttribute('aria-label',discovery.name(body.id)+'地貌示意。'+label.textContent);
    }
    if(choices.length)choices[0].click();
  }
  return {record,show};
}
