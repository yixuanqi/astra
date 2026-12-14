import {grain,grainPosition} from './lab-art.mjs';
import {microShape} from './micro.mjs';

// Reuse the original six positions, grain order and labels. The enlarged
// pair and the slide are drawn from the same particle, with a common scale.
// An empty water plate still has a sea-coloured mount, including when
// the active specimen was withdrawn in another tab.
const isMarine=s=>!s||s.id==='blue'||s.key==='control';
export function particleName(s,i){
  if(s.key==='control')return '封装气泡';
  if(s.key==='sand')return ['环状压印','片状砂屑','棱角晶粒'][i%3];
  return grain(s,i).label;
}
export function features(s,i){
  const shape=microShape(s.key,i);
  if(s.key==='control')return ['圆形透亮，外缘有一弧反光。','单圈光滑，里面没有亮点。'];
  if((s.id==='blue'||s.key==='sand')&&shape==='ring')
    return s.key==='sand'?['砂面上压着一道断续的环。','残弧内侧有两组小坑，三处密排，另两处分开。']:
      ['薄边围成一圈，内部略有阴影。','环内还有一圈细边，三点密排，隔一段又有两点。'];
  const name=particleName(s,i);
  if(s.key==='sand'||isMarine(s))return shape==='flake'?
    ['薄片中段较宽，两端尖。','边缘发亮，平行的细纹穿过薄片。']:
    ['直边围出多个晶面。','棱角反光，亮线在中心交汇。'];
  return [name+'的轮廓。',name+'的边缘更清晰。'];
}
const point=(a,r)=>[50+r*Math.cos(a),50+r*Math.sin(a)].map(v=>v.toFixed(2));
const dot=(x,y,r,opacity=1)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" opacity="${opacity}" stroke="none"/>`;
export function ring(i,dark,sand,marked){
  const arc=(r,from,to)=>{
    const points=[];
    for(let j=from;j<=to;j++){
      const a=j*Math.PI/48,rough=1.1*Math.sin(a*5+i)+.55*Math.sin(11*a)+.48*Math.sin(27*a+i);
      points.push(point(a,r+rough*(sand?1.8:1)).join(','));
    }
    return `<polyline points="${points.join(' ')}"/>`;
  };
  const outline=r=>sand?arc(r,0,26)+arc(r,32,73)+arc(r,79,96):arc(r,0,96);
  const marks=[-2.4,-2,-1.59,.3,.78].map((a,j)=>{
    const [x,y]=point(a,19+Math.sin(i+j)*1.5);
    return `<circle cx="${x}" cy="${y}" r="3" stroke-width="1.2"/>`+dot(x,y,1.75,dark?.92:.54);
  }).join('');
  return `<circle cx="50" cy="50" r="32" fill="currentColor" fill-opacity=".09" stroke="none"/>
    <g stroke-width="${sand?3:2.1}">${outline(34)}</g>
    <g opacity="${dark?.88:.32}" stroke-width="1.2">${outline(29)}</g>
    <g opacity="${dark?1:.21}">${marks}</g>`+
    (marked?'<path d="M18 25Q30 10 50 10M88 61Q86 72 78 78" stroke="#ffcc78" stroke-width="3" stroke-linecap="round"/>':'');
}
function body(s,i,dark,marked){
  if(s.key==='control')return `<circle cx="50" cy="50" r="34" stroke-width="2.2" fill="currentColor" fill-opacity=".04"/>
    <path d="M25 38Q29 26 43 23" stroke-width="5" opacity="${dark?.3:.72}"/>`;
  const shape=microShape(s.key,i);
  if(shape==='ring')return ring(i,dark,s.key==='sand',marked);
  const [path,cuts]=shape==='flake'?['M9 50 Q35 12 91 50 Q52 89 9 50Z','M25 44Q41 39 72 46M30 51L78 52M36 58L67 58']:
    ['M16 29L49 13L86 42L68 78L29 81L14 58Z','M16 29L48 45L86 42M48 45L29 81M48 45L49 13M48 45L68 78'];
  return `<path d="${path}" stroke-width="2.4" fill="currentColor" fill-opacity=".18"/><path d="${cuts}" opacity="${dark?1:.5}"/>`;
}
function art(s,i,dark,marked=false){
  const angle=s.key==='control'?0:i*31+7;
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(${angle} 50 50)">${body(s,i,dark,marked)}</g></svg>`;
}
export function particle(s,i,dark){
  if(s.key==='control')return {x:50,y:50,svg:art(s,i,dark)};
  if(s.key==='sand'||s.id==='blue')return {...grainPosition(i),svg:art(s,i,dark)};
  return grain(s,i);
}
export function lens(s,i,dark,marked=false){
  const svg=i==null?'':isMarine(s)||s.key==='sand'?art(s,i,dark,marked):grain(s,i).svg;
  return `<span class="microLens" data-material="${isMarine(s)?'sea':'stone'}" data-mode="${dark?'dark':'light'}">
    ${svg||'<i aria-hidden="true">·</i>'}</span>`;
}

// Rotate the upper image without stretching it. The two plates keep their
// actual acquisition angles. A bubble has no point correspondence.
export function stack(water,i,entries){
  if(i==null||!entries.length)return '';
  const option=entries.map(([s,r,label],j)=>'<option value="'+j+'">'+label+' · '+String(r.particle+1).padStart(2,'0')+'</option>');
  const layers=entries.map(([s,r],j)=>{
    const angle=s===water||s.key==='sand'?(i-r.particle)*31:'';
    return '<span data-overlay="'+j+'" data-angle="'+angle+'"'+(j?' hidden':'')+'>'+art(s,r.particle,true)+'</span>';
  });
  return `<details id="microStack"><summary>叠片比对 · 转动暗场图</summary>
    <div class="microOverlay"><div class="microTray" aria-label="两张暗场图叠放" role="img">
    ${art(water,i,true)}${layers.join('')}</div>
    <div class="microRotate"><label>下片 · 水样 ${String(i+1).padStart(2,'0')}　<span>上片</span>
      <select id="microTop" aria-label="选择上片">${option.join('')}</select></label>
      <label>旋转上片　<output id="microDegrees" for="microAngle">0°</output>
        <input id="microAngle" type="range" min="-180" max="180" value="0" step="1"></label>
      <div class="labActions"><button id="microAlign">按点群对齐</button><button id="microZero">复位</button></div>
      <p id="microMatch" role="status"></p>
    </div></div></details>`;
}
export function bindStack(root){
  if(!root)return;
  const q=id=>root.querySelector('#'+id);
  const top=q('microTop'),angle=q('microAngle'),layers=[...root.querySelectorAll('[data-overlay]')];
  const active=()=>layers[+top.value];
  function update(){
    const deg=+angle.value,el=active();
    el.style.transform='rotate('+deg+'deg)';
    q('microDegrees').textContent=deg+'°';
    const empty=el.dataset.angle==='';
    q('microAlign').disabled=empty;
    q('microMatch').textContent=empty?'气泡只有光滑外圈，找不到两组可对齐的点。':
      Math.cos((deg-Number(el.dataset.angle))*Math.PI/180)>Math.cos(5*Math.PI/180)?
      '两组点的位置接近重合，外缘仍有差别。形态可以比较，来源还不能确定。':
      '转动上片，看两组点能否同时落到一起。';
  }
  root.ontoggle=()=>{
    if(root.open&&document.activeElement===root.querySelector('summary'))root.scrollIntoView({block:'nearest'});
  };
  angle.oninput=update;
  top.onchange=()=>{
    for(const layer of layers)layer.hidden=layer!==active();
    angle.value=0;update();
  };
  q('microAlign').onclick=()=>{
    angle.value=(+active().dataset.angle+540)%360-180;update();
  };
  q('microZero').onclick=()=>{angle.value=0;update()};
  update();
}
