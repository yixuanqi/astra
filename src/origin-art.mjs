import {originDepths} from './origin.mjs';
import {ring} from './micro-art.mjs';

const times=(n,make)=>Array.from({length:n},(_,i)=>make(i)).join('');
const sample=(views,d)=>views.find(r=>r.depth===d);
const noise=i=>Math.sin(i*77.139+41)*.5+.5;

// Only plot the cuts that actually exist. Gaps are unsampled ice. In the
// second registration the right column shifts by the measured band offset.
export function comparison(ice,file,align){
  const {bore}=file,byBand=align==='band'&&!!bore;
  const top=48,scale=11.4,y=d=>top+d*scale;
  const offset=byBand?bore.reference-bore.band:0;
  const shift=offset*scale;
  // Reserve 124 units per outer label for wider CJK fallback fonts. Keep
  // the scale and type size unchanged in both alignment modes.
  const width=468,left=164,right=width-left;
  function strip(x,depths,views,label,dy,band){
    const bandY=bore?y(band)+dy:0;
    const texture=times(46,i=>{
      const h=top+dy+noise(i+7)*174;
      return `<path d="M${x-25} ${h}l50 ${noise(i)*6-3}" stroke="#e2ffff" opacity="${.04+noise(i+1)*.18}"/>`;
    });
    const points=depths.map(d=>{
      const v=sample(views,d),h=y(d)+dy,first=x===left;
      const labelX=first?x-40:x+40;
      const desc=v?(v.groups?'点群 × '+v.groups:'无点群'):'未复查';
      return `<g transform="translate(0 ${h})" data-cut="${d}">
        <rect x="${x-26}" y="-9" width="52" height="18" rx="4" fill="${v?.groups?'#133d44':'#0c2134'}" stroke="${v?.groups?'#9cffe1':'#739bb0'}" stroke-dasharray="${v?'none':'3 3'}"/>
        ${!v?`<text x="${x}" y="5" text-anchor="middle" fill="#99b0c4">?</text>`:
          times(v.rings,j=>`<circle cx="${x+(j-(v.rings-1)*.5)*11}" cy="0" r="4" fill="none" stroke="#a9dade"/>${j<v.groups?`<circle cx="${x+(j-(v.rings-1)*.5)*11}" cy="0" r="2.3" fill="#93ffcc"/>`:''}`)}
        <text x="${labelX}" y="5" text-anchor="${first?'end':'start'}" fill="${v?.groups?'#98ffda':'#c4ddeb'}">${d} m · ${desc}</text>
      </g>`;
    }).join('');
    return `<text x="${x}" y="21" text-anchor="middle" fill="#d3edff" font-weight="600">${label}</text>
      <rect x="${x-26}" y="${top+dy-12}" width="52" height="198" rx="9" fill="url(#orCore)"/>${texture}
      ${bore?`<path d="M${x-32} ${bandY-5}h64m-64 5h64m-64 5h64" stroke="#ffca89" stroke-width="2"/>`:''}${points}`;
  }
  const a=bore?y(bore.reference):0,b=bore?y(bore.band)+shift:0;
  const match=bore?`<path d="M${left+26} ${a}H${right-26}" stroke="#6cbedc" stroke-dasharray="3 5"/>
    ${[-5,0,5].map((dy,i)=>`<path d="M${left+28} ${a+dy}L${right-28} ${b+dy}" stroke="#edb46c" stroke-width="${i===1?3:1}" opacity=".84"/>`).join('')}`:'';
  return `<svg class="orPlot" role="img" aria-label="两孔剖面，${byBand?'暗带':'冰面'}对齐" viewBox="0 0 ${width} ${250+shift}">
    <defs><linearGradient id="orCore"><stop stop-color="#417c9c"/><stop offset=".31" stop-color="#91cddd"/><stop offset=".75" stop-color="#397795"/><stop offset="1" stop-color="#285b7e"/></linearGradient></defs>
    ${match}
    ${strip(left,ice.views.map(r=>r.depth),ice.views,'中心孔',0,bore?.reference)}
    ${bore?strip(right,originDepths,file.views,'旁孔',shift,bore.band):
      `<path d="M${right} 44v175" stroke="#618599" stroke-dasharray="3 6"/><text x="${right}" y="21" text-anchor="middle" fill="#a9c4d7">旁孔待取</text>`}
  </svg>`;
}

// A field locator. Angle follows the rover frame. Up always means forward.
// The bore stays at the centre. Clamp the rover to the outer rim when far away.
export function locator(car,normal,range,min,max){
  const r=300;
  let marker='';
  if(car?.id==='drift'&&range!==null){
    const dot=v=>v.reduce((sum,n,i)=>sum+n*normal[i],0);
    const angle=Math.atan2(dot(car.right),dot(car.forward));
    const d=Math.min(range*r,101);
    const x=128-d*Math.sin(angle),y=120+d*Math.cos(angle);
    marker=`<path d="M128 120L${x} ${y}" stroke="#ffda92" stroke-dasharray="2 4"/>
      <g transform="translate(${x} ${y})"><path d="M0-10 7 8 0 5-7 8Z" fill="#ffdb8c" stroke="#241e1e"/></g>`;
  }
  return `<svg class="orLocator" viewBox="0 0 256 240" role="img" aria-label="以中心孔为圆心，绿色环带为可取芯区，箭头为车辆，车头朝上">
    <circle cx="128" cy="120" r="103" fill="#0c2434"/>
    <g fill="none" stroke="#99ecff" opacity=".19">
      ${times(5,i=>`<circle cx="128" cy="120" r="${(i+1)*20}"/>`)}
      ${times(16,i=>`<path d="M128 18v102" transform="rotate(${i*22.5} 128 120)"/>`)}
    </g>
    <circle cx="128" cy="120" r="${r*(max+min)/2}" stroke="#5feac1" opacity=".23" stroke-width="${r*(max-min)}" fill="none"/>
    ${[min,max].map(n=>`<circle cx="128" cy="120" r="${n*r}" stroke="#7bbeb5" fill="none" stroke-dasharray="4 3"/>`).join('')}
    <path stroke="#daffff" d="M119 120h18m-9-9v18"/><circle cx="128" cy="120" r="4" fill="#deffff"/>
    ${marker}<text x="128" y="12" text-anchor="middle" fill="#aed5e9" font-size="12">车头方向</text></svg>`;
}

// Separate coordinates for the companion core, retaining B1's inner-ring
// glyph. The bright field cannot distinguish a grouped ring from a plain one.
export function lens(profile,dark,depth){
  if(!profile)return '<div class="orLens" aria-label="待复查"><span>＋</span></div>';
  const shapes=[[55,78,24],[139,127,87],[77,155,207],[128,49,321]];
  const grains=times(profile.rings,i=>{
    const [x,y,angle]=shapes[i],group=dark&&i<profile.groups;
    return `<g transform="translate(${x} ${y}) scale(.82) rotate(${angle+depth*3}) translate(-50 -50)"${group?' data-group=""':''}>
      ${group?ring(i,true,false,false):'<circle cx="50" cy="50" r="34" stroke-width="2.2"/><path d="M30 28Q40 19 53 20" stroke-width="3" opacity=".64"/>'}</g>`;
  });
  return `<div class="orLens" data-mode="${dark?'dark':'light'}"><svg viewBox="0 0 200 200" aria-hidden="true" fill="none" stroke="currentColor">
    <g opacity=".32">${times(105,i=>`<circle cx="${Math.round(noise(i+depth)*200)}" cy="${Math.round(noise(i*7+8)*200)}" r="${i%3?.5:1}"/>`)}
      <path d="M0 55L75 28 95 38 89 103 101 131 150 168 204 163M95 38L163 0M89 103L158 70 211 72M101 131L56 112 0 119M150 168L148 200"/></g>
    ${grains}<path d="M94 183h32m-32-3v6m32-6v6" stroke-width="2"/>
    </svg></div>`;
}

// An uncalibrated teaching sketch. A wavy bed and a level datum can pass
// through the same point in one core without meeting in the second.
export function sketch(){
  const veins=times(21,i=>{
    const y=47+i*5.5;
    return `<path d="M8 ${y} Q86 ${y-8} 165 ${y+16}T392 ${y+9}" stroke="#a0f9ff" opacity="${.08+noise(i)*.23}"/>`;
  });
  return `<svg class="orSketch" viewBox="0 0 400 212" role="img" aria-label="概念示意，同一深度与弯曲沉积层在另一处可以分开">
    <defs><linearGradient id="orIce" x2="0" y2="1">
      <stop stop-color="#69cbda" stop-opacity=".64"/><stop offset="1" stop-color="#0c263e"/>
    </linearGradient></defs>
    <path d="M8 39L60 36 76 29 94 38 203 36 248 32 269 37 299 37 314 24 348 36 392 39V190H8Z" fill="url(#orIce)"/>
    <path d="M8 40L66 36 76 29 94 38 160 36H391" stroke="#acf3fc" opacity=".8"/>
    ${veins}
    <path d="M8 88Q86 80 165 104T392 97" stroke="#ffc788" stroke-width="4"/>
    <path d="M8 90H392" stroke="#baffeb" stroke-dasharray="4 5"/>
    <g fill="#081b2c78" stroke="#a7dbea"><rect x="66" y="18" width="14" height="150" rx="6"/>
      <rect x="249" y="18" width="14" height="150" rx="6"/></g>
    <g fill="#ffcc8a"><circle cx="73" cy="90" r="5"/><circle cx="256" cy="115" r="5"/></g>
    <circle cx="256" cy="90" r="5" fill="#a2ffe3"/>
    <text x="305" y="81" fill="#a2ffe3">同一埋深</text><text x="305" y="136" fill="#ffcc8a">同一层位</text>
  </svg>`;
}
