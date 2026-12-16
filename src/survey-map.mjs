import {eachFormation} from './landforms.mjs';
import {surfaceNormal,surfaceRegion,surfaceField,surfaceHeading} from './rover.mjs';
import {flightGalaxy as bodies,workshop} from './catalog.mjs';
import {bayReefs,bayReading,archCenter,bayForward,bayRight} from './echo-bay.mjs';
import {reliefHeight,reliefLimit,terrainKind} from './relief.mjs';
import {groundDistance} from './field-guide.mjs';
import {allFieldSites as fieldSites} from './field-research.mjs';

// The local chart projects onto the tangent plane, even at a pole. The full
// chart uses planet-fixed latitude and longitude and splits the wrap seam.
const colours={
  diamond:[[44,46,103],[79,116,170],[94,243,249],[218,222,255],[177,119,242]],
  gold:[[88,48,31],[183,122,42],[255,238,170],[241,162,68],[125,79,38]],
  kiln:[[83,54,56],[155,84,61],[51,41,53],[230,136,71],[246,202,126]],
  rime:[[51,75,116],[94,170,197],[22,83,128],[224,251,249],[131,212,232]],
  shoal:[[79,66,63],[115,102,91],[77,70,72],[201,168,126],[159,139,116]],
  dune:[[103,50,31],[201,92,51],[248,172,80],[122,57,52],[247,207,149]],
  caldera:[[48,30,47],[104,47,54],[199,56,29],[252,125,48],[99,95,115]],
  brine:[[15,63,77],[72,171,165],[91,215,186],[197,243,216],[26,99,107]],
  amber:[[110,53,28],[216,123,46],[251,179,69],[183,89,39],[250,230,170]],
  prism:[[46,30,83],[131,91,187],[131,184,243],[157,238,235],[70,60,142]],
  blue:[[13,38,83],[20,70,112],[22,112,146],[40,165,167],[188,212,167]],
  ochre:[[88,55,51],[199,110,58],[138,70,43],[227,149,89],[255,228,164],[178,96,81]],
  drift:[[32,58,95],[42,84,120],[91,140,170],[144,199,208],[220,238,244]]
};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const beach=[245,212,146],island=[129,172,92],summit=[155,134,88];
const iceCrack=[26,114,176],shelf=[185,234,248],cone=[126,61,47],bowl=[212,154,109],reef=[94,209,165];
// A full globe cannot resolve wheel-scale stripes. Use the broad field
// for sea colour and relief for ice/rock; preserve local mineral bands.
const palette={
  diamond:[[43,45,103],[95,126,212],[177,248,252]],
  gold:[[64,39,35],[184,115,48],[255,236,143]],
  kiln:[[43,31,49],[153,81,54],[248,184,98]],
  rime:[[18,58,110],[88,177,214],[212,252,255]],
  shoal:[[41,39,45],[137,116,102],[229,204,164]],
  dune:[[133,53,30],[234,140,62],[255,219,150]],
  caldera:[[43,25,39],[133,56,44],[245,133,61]],
  brine:[[12,66,79],[69,174,169],[203,252,228]],
  amber:[[129,59,23],[244,157,47],[255,229,149]],
  prism:[[42,27,104],[131,107,206],[157,248,239]],
  blue:[[9,32,74],[14,82,124],[29,157,173]],
  drift:[[19,55,96],[64,138,176],[213,241,250]],
  ochre:[[110,55,44],[185,91,56],[244,183,107]]
};
function globalInk(id,h,broad,out){
  const ramp=palette[workshop.profile(id)],x=Math.min(1,Math.max(0,id==='blue'?broad:h/reliefLimit(id)*.86+.14*broad))*2;
  const i=Math.min(1,Math.floor(x));
  for(let j=0;j<3;j++)out[j]=ramp[i][j]+(x-i)*(ramp[i+1][j]-ramp[i][j]);
  return out;
}
// The arch is 0.65 u from the bay origin. Reproject the axis here so
// the centre of the measured transit lands at the centre of the inset.
const archFrame={normal:archCenter,forward:surfaceHeading(archCenter,bayForward),right:bayRight};

// Preserve one scale for the whole planet so two sections are comparable.
function showSections(area,guide,discovery){
  const entries=guide.entries.slice().reverse();
  if(!entries.length)return;
  const card=document.createElement('section'),head=document.createElement('label');
  card.className='geoCard';
  const select=document.createElement('select'),plot=document.createElement('canvas');
  const readout=document.createElement('p'),note=document.createElement('p');
  head.textContent='地貌剖面';
  select.id='sectionList';
  select.setAttribute('aria-label','选择已测剖面');
  head.append(select);
  plot.width=800;plot.height=242;
  plot.setAttribute('role','img');
  card.append(head,plot,readout,note);
  area.after(card);
  entries.forEach((e,i)=>select.add(new Option((entries.length-i)+'  '+e.title+' · '+discovery.name(e.id),i)));
  const c=plot.getContext('2d');
  select.onchange=()=>{
    const e=entries[select.selectedIndex],max=reliefLimit(e.id);
    const colour={diamond:'#99edff',gold:'#ffd36b',kiln:'#ffad73',rime:'#94eaff',shoal:'#d2b899',blue:'#66e7b7',drift:'#82dfff',ochre:'#ffad6d',amber:'#ffd481',prism:'#c8aaff',dune:'#f2bd66',caldera:'#ff805b',brine:'#88f3d2'}[workshop.profile(e.id)];
    const rise=value=>182-value/max*145;
    const ground=c.createLinearGradient(0,25,0,185);
    ground.addColorStop(0,colour+'bf');ground.addColorStop(1,colour+'22');
    c.clearRect(0,0,800,242);
    c.font='22px system-ui';c.fillStyle='#afc7d8';
    c.strokeStyle='#8de2ff2b';c.lineWidth=1;
    for(let i=0;i<=4;i++){
      c.beginPath();c.moveTo(40+i*180,30);c.lineTo(40+i*180,182);c.stroke();
      c.beginPath();c.moveTo(40,182-i*36);c.lineTo(760,182-i*36);c.stroke();
    }
    c.fillText('车后 1.2 u',40,222);
    c.fillText('车前 1.2 u',647,222);
    c.fillText(max.toFixed(2)+' u',40,25);
    c.beginPath();
    e.profile.forEach((h,i)=>c.lineTo(40+i*6,rise(h)));
    c.strokeStyle=colour;c.lineWidth=4;c.stroke();
    c.lineTo(760,182);c.lineTo(40,182);c.closePath();c.fillStyle=ground;c.fill();
    c.strokeStyle='#fff8';c.lineWidth=2;
    c.beginPath();c.moveTo(400,26);c.lineTo(400,185);c.stroke();
    c.fillStyle='#ffffff';c.beginPath();c.arc(400,rise(e.h),7,0,Math.PI*2);c.fill();
    c.textAlign='center';c.fillText(e.h.toFixed(3)+' u',400,222);c.textAlign='start';
    const {lat,lon}=surfaceRegion(e.id,e.normal);
    const position=Math.abs(lat).toFixed(2)+(lat<0?'°S':'°N')+' '+Math.abs(lon).toFixed(2)+(lon<0?'°W':'°E');
    readout.textContent=e.region+' · '+position+' · 高差 '+(e.high-e.low).toFixed(3)+' u';
    plot.setAttribute('aria-label',e.title+'，沿车头方向，车下海拔 '+e.h.toFixed(3)+' u，'+readout.textContent);
    note.textContent=e.detail+(!guide.persistent?' 本次测量仅保留在当前页面。':'');
  };
  select.onchange();
}

export function createSurveyMap(rover,discovery,research,guide){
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
    const resources=fieldSites.filter(s=>research.field(s.key).sample);
    if(!active && !all.length && !records.length && !guide.entries.length && !resources.length)return;
    const home=active?surfaceRegion(active.id,active.home):null;
    if(home)home.normal=active.home;
    const area=document.createElement('div');
    area.className='surveyChart';
    const row=document.createElement('div');
    const map=document.createElement('canvas'), label=document.createElement('p');
    map.width=800;map.height=400;
    const ctx=map.getContext('2d'),choices=[];
    const landmarks=document.createElement('div');
    landmarks.className='landmarkRow';
    area.append(row,map,label);
    host.querySelector('p').after(area);
    showSections(area,guide,discovery);
    area.after(landmarks);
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
    const ids=new Set([active?.id,...all.map(s=>s.id),...records.map(e=>e.id),...guide.entries.map(e=>e.id),...resources.map(s=>s.id)]);
    for(const body of bodies) if(ids.has(body.id)) add(discovery.name(body.id)+'全图',body.id);
    function render(body,local,button){
      for(const btn of choices)btn.setAttribute('aria-pressed',String(button===btn));
      const driving=active?.id===body.id,channel=local==='channel';
      const frame=channel?archFrame:active;
      const size=channel?1.2:2.4;
      const n=[],s={},mix=[],width=local?240:400,height=width/2;
      const grid=document.createElement('canvas');
      grid.width=width;grid.height=height;
      const brush=grid.getContext('2d'),image=brush.createImageData(width,height);
      const heights=new Float32Array(width*height);
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const u=(x+.5)/width-.5,v=.5-(y+.5)/height;
        if(local){
          const length=Math.hypot(u,v/2),a=size*length/body.radius;
          const k=length?Math.sin(a)/length:size/body.radius,c=Math.cos(a);
          for(let i=0;i<3;i++)n[i]=frame.normal[i]*c+k*(u*frame.right[i]+v*.5*frame.forward[i]);
        }else surfaceNormal(body.id,v*180,u*360,n);
        surfaceField(body.id,n,s);
        const tint=colours[workshop.profile(body.id)][s.zone],k=(y*width+x)*4;
        if(channel){
          const depth=bayReading(n,s).depth;
          const t=Math.min(1,depth/75),contour=depth%5<.45?25:0;
          image.data[k]=9+contour;
          image.data[k+1]=168-138*t+contour;
          image.data[k+2]=174-94*t+contour;
        }else{
          const remote=!!body.system;
          const h=remote?s.elevation:reliefHeight(body.id,n);
          heights[y*width+x]=h;
          const kind=remote?s.zone:terrainKind(body.id,n,h);
          const base=local?tint:globalInk(body.id,h,s.wide,mix);
          const ink=body.id==='blue' && h>0 ? (kind===3?reef:h<.025?beach:h<.20?island:summit) :
            body.id==='drift'?(kind===3?iceCrack:kind===4?shelf:base):
            body.id==='ochre'?(kind===3?cone:kind===4?bowl:base):
            remote&&kind>=3?tint:base;
          const texture=local?.68+.28*s.local:.88+.09*s.wide;
          for(let i=0;i<3;i++)image.data[k+i]=ink[i]*texture;
        }
        image.data[k+3]=255;
      }
      if(!channel) {
        // Hillshade uses neighbouring samples of the plotted relief. A
        // global longitude cell narrows towards a pole. Only wrap the
        // whole chart, never connect opposite edges of the local inset.
        const dy=local?size/width:Math.PI*body.radius/height;
        for(let y=0;y<height;y++){
          const dx=local?dy:dy*Math.sin(Math.PI*(y+.5)/height);
          for(let x=0;x<width;x++){
            const k=y*width+x,h=heights[k];
            if(!h)continue;
            const left=heights[x?k-1:local?k:k+width-1],right=heights[x+1<width?k+1:local?k:k-width+1];
            const above=heights[y?k-width:k],below=heights[y+1<height?k+width:k];
            const light=.98+.38*Math.tanh((right-left)/dx+(below-above)/dy)+h*.44;
            const contour=local && h>=.05 && (Math.floor(h*20)!==Math.floor(left*20) ||
              Math.floor(h*20)!==Math.floor(above*20)) ? 38 : 0;
            for(let i=k*4;i<k*4+3;i++)image.data[i]=image.data[i]*light+contour;
          }
        }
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
      if(local && (body.id==='ochre'||body.system)){
        eachFormation(body,active.normal,active.home,1.48,(x,y,z,radius,id,kind)=>{
          const colour=body.id==='prism'?(kind===6?'#443880':kind===1?'#f6dfff':'#688bcc'):
            kind===1?'#ffe6ab':kind===6?'#552f2c':'#965541';
          pin({normal:[x,y,z]},colour,radius*800/size);
        });
      }
      if(local && body.id==='blue') {
        for(const reef of bayReefs)pin(reef,'#376679',reef.radius*800/size);
      }
      const measured=records.filter(e=>e.id===body.id&&(!channel||e.tech==='V2'));
      const legend=[];
      if(!channel && body.id==='blue')legend.push('黄绿为海岛');
      if(local && !channel && heights.some(h=>h>=.05))legend.push('等高距 0.05 u');
      if(body.id==='ochre')legend.push(local?'深色为岩障 · 浅色为矿脉':'暗红为火山 · 浅褐为陨坑');
      if(body.id==='drift')legend.push('蓝色为谷地 · 亮白为高冰台');
      if(body.id==='dune')legend.push('褐色为洼地 · 浅黄为岩廊');
      if(body.id==='caldera')legend.push('亮橙为火口 · 灰紫为柱台');
      if(body.id==='brine')legend.push('深青为盐湖 · 浅绿为阶地');
      if(body.id==='amber')legend.push('赭红为长壁 · 浅黄为盐壳');
      if(body.id==='prism')legend.push('青色为晶脊 · 深紫为冰井');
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
        const name=echo?(body.id==='blue'?'海床':body.id==='brine'?'盐壳':body.kind==='rogue'?'冰层':['dune','amber'].includes(body.id)?'砂层':'岩层'):(body.id==='blue'?'洋流':'风速');
        legend.push(name+' '+e.from.toFixed(1)+' → '+e.to.toFixed(1)+(echo?' m':' m/s'));
      }
      const samples=all.filter(p=>p.id===body.id&&!channel);
      for(const p of samples)pin(p,'#8dffec',8);
      landmarks.replaceChildren();
      landmarks.hidden=channel;
      if(!channel){
        const heading=document.createElement('small');
        heading.textContent=driving?'地标 · 点选指向，再点取消':'地标 · 用机动面板选择落点';
        landmarks.append(heading);
        const sites=fieldSites.filter(t=>t.id===body.id);
        sites.forEach((site,i)=>{
          const [x,y]=point(site);
          const selected=driving&&active.destination===site;
          const ink=selected?'#fff6c5':'#ffc271';
          const button=document.createElement(driving?'button':'span');
          button.textContent=(i+1)+' '+site.name+(driving?' '+groundDistance(body.id,active.normal,site.normal).toFixed(1)+' u':'');
          const {sample,section,paired}=research.field(site.key);
          const progress=document.createElement('small');
          const station=research.outposts?.stations.find(p=>p.key===site.key);
          progress.textContent=site.resource+' · '+(station?'科研站 Lv.'+station.level:paired?'✓ 已配对':sample?'待测剖面':section?'待采集':'待调查');
          if(paired)progress.className='matched';
          button.append(progress);
          if(driving){
            button.setAttribute('aria-pressed',String(selected));
            button.onclick=()=>{
              active.destination=selected?null:site;
              render(body,local,choices.find(t=>t.getAttribute('aria-pressed')==='true'));
              landmarks.querySelectorAll('button')[i].focus({preventScroll:true});
            };
          }
          landmarks.append(button);
          if(x<0 || x>800 || y<0 || y>400)return;
          const dx=x>757?-26:26,dy=y<34?26:-26;
          cMarker(x,y,dx,dy,i+1,ink);
        });
        function cMarker(x,y,dx,dy,index,ink){
          ctx.strokeStyle=ink;ctx.lineWidth=3;
          ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+dx,y+dy);ctx.stroke();
          ctx.fillStyle='#0a192d';ctx.beginPath();ctx.arc(x+dx,y+dy,16,0,2*Math.PI);ctx.fill();ctx.stroke();
          ctx.font='bold 22px system-ui';ctx.textAlign='center';ctx.fillStyle=ink;
          ctx.fillText(String(index),x+dx,y+dy+8);
        }
      }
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
