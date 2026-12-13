// Vector plates for the cabin. All positions are instrument coordinates.
const paths={
  N1:'M4 20 15 4l-1 10-10 6Zm10-6 6 2-5-12M2 9a9 9 0 0 1 8-7m12 8a10 10 0 0 1-11 12',
  N2:'M3 20Q8 5 21 7M4 14Q9 2 18 2M17 4l4 3-3 4M19 17a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  S1:'M10 4h4l3 5H7l3-5Zm-3 9q5 5 10 0M4 16q8 9 16 0M12 9v3',
  M1:'M12 2 21 6v6q-1 7-9 10-8-3-9-10V6l9-4ZM6 12h3l2-4 3 8 1-4h3',
  V1:'M3 16q2-2 4 0t4 0 4 0 4 0l2 1M4 20q2-2 4 0t4 0 4 0 4 0M8 13l2-4h4l2 4M12 9V3M7 3q-2 2 0 4m10-4q2 2 0 4',
  B1:'m8 3 4-1 3 9-4 1-3-9Zm4 10 .6 2M5 16h10M15 7a7 7 0 0 1-1 14H5m0 0h15M6 17q0 3 5 4',
  P1:'M2 12h3l2-6 3 13 3-16 3 13 2-7 1 3h3',
  P2:'M7 5a9 9 0 1 1-4 11M2 10h2l2-5 3 10 2-5h2V6m0 4 4 4M12 1h3',
  V2:'M2 4q2-2 5 0t5 0 5 0 5 0M6 13h11q5 0 5 3t-5 3H6l-4 2v-9l4 2M9 13v-3h6v3M12 10V7h2M16 16h2M10 16h1',
};
export const glyph=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
const tau=Math.PI*2;
function polyline(count,fn){
  return Array.from({length:count},(_,i)=>fn(i/(count-1),i).map(v=>v.toFixed(2)).join(',')).join(' ');
}

export function hub(){
  return `<svg viewBox="-120 -120 240 240" class="labHub" aria-hidden="true">
    <defs>
      <radialGradient id="hubHalo"><stop stop-color="#3acde9" stop-opacity=".28"/><stop offset="1" stop-color="#18a6ff" stop-opacity="0"/></radialGradient>
      <linearGradient id="hubBody"><stop stop-color="#315e80"/><stop offset=".28" stop-color="#bcfaff"/><stop offset=".45" stop-color="#8cd0e4"/><stop offset="1" stop-color="#19334f"/></linearGradient>
      <radialGradient id="hubWindow" cx=".32" cy=".26"><stop stop-color="#fff"/><stop offset=".2" stop-color="#80eaff"/><stop offset="1" stop-color="#105985"/></radialGradient>
    </defs>
    <circle r="120" fill="url(#hubHalo)"/>
    <g stroke="currentColor" stroke-width=".8">
      <circle r="109" opacity=".3"/><circle r="89" stroke-dasharray="1 5" opacity=".45"/>
      <circle r="74" opacity=".4"/>
      <path d="M-120 0H120M0-120V120" stroke-dasharray="8 5" opacity=".24"/>
      <g class="labTicks">${Array.from({length:96},(_,i)=>'<path transform="rotate('+i*3.75+')" d="M0-103v'+(i%8?3:10)+'" opacity="'+(i%8?.42:1)+'"/>').join('')}</g>
      <path stroke-width="2.5" d="M-74 0a74 74 0 0 1 25-55M49 55A74 74 0 0 0 74 0"/>
    </g>
    <g transform="rotate(24) translate(0 -4)" stroke="#acf5ff" stroke-width="1.35">
      <path d="M-20 1Q-52 13-43 46Q-31 34-17 35M20 1Q52 13 43 46Q31 34 17 35" fill="#337497"/>
      <path d="M-12 34-17 47H17L12 34Z" fill="#173b57"/>
      <path d="M0-57C-29-41-36 5-17 34Q0 39 17 34C36 5 29-41 0-57Z" fill="url(#hubBody)"/>
      <path d="M-18-36Q0-27 18-36Q12-49 0-57Q-11-50-18-36Z" fill="#257c9d"/>
      <path d="M-24 17Q0 26 24 17M-21 24Q0 31 21 24" stroke="#235b79"/>
      <circle cy="-9" r="15" fill="#183d57"/><circle cy="-9" r="11" fill="url(#hubWindow)"/>
      <path d="M-12 51H12M-7 55H7" stroke="#ffd089" stroke-width="2"/>
    </g></svg>`;
}

// Small illustrations of what each instrument measures. They are never
// substituted for the live sensor data in the flight or rover displays.
export function plate(k){
  let drawing='';
  const path=(d,attrs='')=>drawing+='<path d="'+d+'" '+attrs+'/>';
  const dot=(x,y,r,attrs='')=>drawing+='<circle cx="'+x+'" cy="'+y+'" r="'+r+'" '+attrs+'/>';
  const wave=(fn,attr='')=>drawing+='<polyline points="'+polyline(151,t=>[300*t,fn(t)])+'" '+attr+'/>';
  if(k==='S1'){
    const depth=t=>59+4*Math.cos(t*23)+2*Math.sin(t*61)+27/(1+Math.exp(-(t-.54)*72));
    for(let i=8;i>=0;i--)wave(x=>depth(x)+i*3.1,'opacity="'+(1-.099*i)+'" stroke-width=".7"');
    path('M0 18H300M130 12h40l-6 7h-28Z');
    for(let i=1;i<5;i++)path('M'+(150-12*i)+' '+(18+i*8)+'q'+12*i+' '+i*7+' '+24*i+' 0','opacity="'+(1-.16*i)+'"');
    path('M150 18v48','stroke-dasharray="2 4"');dot(150,depth(.5),3,'fill="#ffdb9a" stroke="none"');
  }else if(k==='V2'){
    for(let i=0;i<3;i++)wave(t=>8+i*4+2*Math.cos(t*32+i*.55),'opacity=".5"');
    for(let i=0;i<6;i++)wave(t=>47+39/(1+Math.exp(-(t-.29)*30))+6*Math.sin(13*t+i*.15)+4*i,'opacity=".56"');
    path('M148 90Q146 25 194 28T246 82H227Q224 44 196 45T166 92Z','fill="#10374c"');
    path('M11 27Q65 25 91 52T196 65L289 73','stroke-dasharray="4 5" stroke="#ffcd7a"');
    path('M104 53l10 4h16q13 0 13 7t-13 7h-16l-10 4ZM117 57v-6h11v6','fill="#083247"');
    dot(133,64,3,'fill="#e0fdff"'); dot(280,72,3,'fill="#ffcd7a"');
  }else if(k==='N1'){
    for(let i=0;i<4;i++)path('M18 '+(85+6*i)+'C100 '+(9+i*6)+' 192 '+(136+i*3)+' 284 12','opacity="'+(1-i*.22)+'"');
    for(const [x,y] of [[65,59],[199,65],[261,37]]){dot(x,y,3,'fill="#ffd18d"');dot(x,y,10,'opacity=".55"')}
    path('M147 63l-8-7 26 11-27 2Z','fill="currentColor"');
  }else if(k==='N2'){
    for(const r of [39,61,83])dot(156,2,r,'opacity=".3" stroke-dasharray="2 5"');
    dot(156,2,31,'fill="#14364e"');
    path('M106 7Q104 26 162 14T194 0','stroke="#ffda99" opacity=".7"');
    path('M18 15C120 54 153 113 281 24','stroke-width="2.2"');
    path('M18 15Q150 136 276 86','stroke-dasharray="5 5" stroke="#ffda99"');
    path('M270 26l11-2-5 11M266 82l10 4-8 6');
    dot(19,15,3,'fill="#f9ffff"');dot(156,65,3,'fill="#ffda99"');
  }else if(k==='M1'){
    for(let i=0;i<13;i++)path('M-5 '+(9+i*8)+'Q92 '+(8+i*8)+' 120 '+(22+i*5)+'T168 '+(22+i*5)+'T310 '+(8+i*8),'opacity=".6"');
    path('M154 7Q84 50 154 99L200 68V36Z','fill="#162d42"');path('M136 31Q115 52 136 76','stroke="#ffc781" stroke-width="3"');
  }else if(k==='P1'){
    for(let i=1;i<=4;i++)path('M'+(i*70-24)+' 12v90','opacity=".5" stroke-dasharray="3 4"');
    for(let i=0;i<3;i++)wave(t=>71+i*9+2*Math.sin(t*97)-Math.pow(.5+.5*Math.cos((t*300-46)*tau/70),36)*50,'opacity="'+(1-i*.32)+'"');
  }else if(k==='P2'){
    for(let i=0;i<2;i++){
      const c=i?'#ffd18d':'currentColor';
      wave(t=>42+i*48-Math.pow(.5+.5*Math.cos((t*300-37-i*18)*tau/74),23)*31,'stroke="'+c+'"');
      for(let j=0;j<4;j++){
        const x=37+i*18+j*74;
        path('M'+x+' 10v84','opacity=".3" stroke-dasharray="3 3" stroke="'+c+'"');
        dot(x,11+i*48,2,'fill="'+c+'"');
      }
    }
    path('M111 37v13h18v-4M126 48l3 2-3 2','stroke="#ffd18d"');
  }else if(k==='V1'){
    for(let i=-4;i<=5;i++)path('M-4 '+(51+i*10)+'Q95 '+(58+i*9)+' 130 '+(54+i*8)+'T300 '+(52+i*10),'opacity=".45"');
    path('M54 81Q173-4 243 41','stroke-dasharray="4 5" stroke="#ffda99"');
    for(const [x,y] of [[54,81],[150,36],[243,41]]){dot(x,y,8,'fill="#0e263a"');dot(x,y,2,'fill="currentColor"')}
  }else{
    for(let i=1;i<29;i++){
      const x=(i*113)%295,y=(i*i*47)%109,r=3+(i%7);
      dot(x,y,r,'opacity=".42"');dot(x+2,y-2,r*.42,'fill="currentColor" opacity=".27"');
    }
    dot(147,55,36);dot(147,55,32,'stroke-dasharray="1 3"');path('M101 55h20M175 55h20M147 10v20M147 80v20');
  }
  return '<svg class="labPlate" viewBox="0 0 300 110" aria-hidden="true">'+drawing+'</svg>';
}

const grains=[[32,28],[66,26],[23,54],[51,50],[75,59],[44,78]];
export function grain(sample,i) {
  const ice=sample.id==='drift';
  const shape=(i+Number(sample.key.split(':').at(-1)))%3;
  if(sample.id==='ochre'){
    const label=['棱角碎屑','平行薄层','柱状晶粒'][shape];
    const outline=['M6 29 14 10 33 5 48 23 36 46 13 40Z',
      'M4 28 12 15 43 11 49 32 36 42 8 39Z','M15 13 23 4 36 8 40 40 31 50 17 41Z'][shape];
    const facets=['M14 10 21 24 33 5M21 24 36 46M6 29 21 24 48 23',
      'M9 22 30 21 45 16M5 28 30 26 46 22M7 34 32 32 48 28',
      'M15 13 25 19 36 8M25 19 29 39 40 40M17 41 29 39 31 50'][shape];
    return {x:grains[i][0],y:grains[i][1],label,
      svg:'<svg viewBox="0 0 54 54" aria-hidden="true" style="transform:rotate('+(31*i+7)+'deg)">'+
        '<path d="'+outline+'" fill="currentColor" fill-opacity=".27"/><path d="'+facets+'"/></svg>'};
  }
  const n=ice?[6,12,8][shape]:[36,14,5][shape];
  const radius=j=>ice?13+(shape===1?j%2*11:2):16+Math.cos(j*2.6)*3;
  const body=polyline(n+1,(_,j)=>[27+radius(j%n)*Math.cos(j*tau/n),27+radius(j%n)*Math.sin(j*tau/n)*(shape===1?.6:1)]);
  return {x:grains[i][0],y:grains[i][1],label:(ice?['六角晶片','放射状晶簇','多面冰晶']:['环形颗粒','梭形薄片','棱状晶粒'])[shape],
    svg:'<svg viewBox="0 0 54 54" aria-hidden="true" style="transform:rotate('+(31*i+7)+'deg)"><polygon points="'+body+'" fill="currentColor" fill-opacity=".18"/><circle cx="24" cy="28" r="4"/><path d="M16 20l8-6 9 3M29 39l6-4"/></svg>'};
}

// Orthographic view of the actual samples in the flyby plane. Project onto
// the chord and its perpendicular through periapsis, preserving both axes'
// scale. This also works for nearly vertical flights in the XZ map.
export function arcProfile(r,width,height){
  const sub=(a,b)=>a.map((v,i)=>v-b[i]);
  const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
  const unit=v=>v.map(x=>x/Math.hypot(...v));
  const start=r.entry.position, chord=sub(r.exit.position,start), close=sub(r.peri.position,start);
  if(Math.hypot(...chord)<1e-8)return null;
  const x=unit(chord), bend=close.map((v,i)=>v-x[i]*dot(close,x));
  if(Math.hypot(...bend)<1e-8)return null;
  const y=unit(bend),project=p=>[dot(p,x),dot(p,y)];
  const points=r.trace.map(p=>project(sub(p,start))),peri=project(close);
  if(points.length<3)return null;
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  const scale=Math.min((width-12)/(x1-x0),(height-12)/(y1-y0));
  const screen=([a,b])=>[(width+(2*a-x0-x1)*scale)/2,(height+(2*b-y0-y1)*scale)/2];
  return {points:points.map(screen),peri:screen(peri)};
}
