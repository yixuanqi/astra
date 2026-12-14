// The 121 heights are the pilot's first transect. Keep the interpretive
// outcrop below it separate: its vertical scale is stratigraphic, not relief.
const svg=(w,h,label,content,kind)=>`<svg viewBox="0 0 ${w} ${h}" class="${kind}" role="img" aria-label="${label}">${content}</svg>`;
const text=(x,y,t,anchor='start')=>`<text x="${x}" y="${y}" text-anchor="${anchor}">${t}</text>`;
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
export function transect(line){
  if(!line)return '';
  const {profile,high,low}=line;
  const path=profile.map((h,i)=>(i?'L':'M')+(20+i*3)+' '+(46-39*(h-low)/Math.max(high-low,.00001)).toFixed(2)).join('');
  return svg(400,70,'首测高程，车后至车前各 1.2 u',
    '<path d="M20 7H380M20 27H380M20 47H380M200 4V50" stroke="#59758c" stroke-dasharray="2 4"/>'+
    '<path fill="#86ede91f" stroke="none" d="'+path+'V48H20Z"/><path stroke="#94dedc" d="'+path+'"/>'+
    text(20,63,'−1.2 u')+text(200,63,'车下','middle')+text(380,63,'+1.2 u','end'),'rockProfile');
}

// Draw sedimentary contacts separately from the measured surface. Only
// resolved intervals reveal their grain fabric. Shapes double as hit targets.
const contacts=[
  'M0 12L46 14 72 9 134 13 163 11 202 15 241 10 296 12 331 9 400 16',
  'M0 53Q39 49 84 54Q129 59 170 58Q211 57 265 55Q319 53 400 51',
  'M0 88C39 92 62 79 103 105S177 156 234 145S296 98 337 103L400 94',
];
const rockShapes=[
  contacts[0]+'L400 51Q319 53 265 55Q211 57 170 58Q129 59 84 54Q39 49 0 53Z',
  contacts[1]+'L400 94L337 103C296 98 291 134 234 145C177 156 144 131 103 105C62 79 39 92 0 88Z',
  contacts[2]+'V201H0Z'
];
// Reuse the same paths in both adjacent fills to avoid seams.
const fills={cap:'#d29263',bed:'#a35937',base:'#59373e'};
function fabric(key){
  if(key==='cap')return repeat(9,i=>`<path stroke="${i%2?'#64343965':'#ffeea562'}" stroke-width="${i%3+1}"
    d="M0 ${16+i*5}q46 -4 78 0t80 1t90 1t90 -1t68 0"/>`)+
    repeat(137,i=>`<circle cx="${(i*79)%401}" cy="${12+(i*31)%47}" r="${i%3*.45+.4}" fill="#69333490"/>`);
  if(key==='base')return repeat(8,j=>repeat(20,i=>{
    const k=i*41+j*17;
    return `<path d="M-9 -2L-3 -8 6 -5 10 3 3 7 -6 6Z" transform="translate(${i*21+j%2*10},${87+j*16}) rotate(${k%77-35}) scale(${.5+k%5*.12})"
      fill="${['#794845','#985449','#b47052','#84505a'][k%4]}" stroke="#fcbf8260" stroke-width=".8"/>`;
  }))+ '<path d="M0 164L73 167 92 155 130 161 145 151 202 173 223 165 267 169 297 150 334 160 400 150" stroke="#352737" stroke-width="4"/>';
  return repeat(7,i=>`<path stroke="#ffcc8677" stroke-width="2" d="M0 ${55+i*5}Q82 ${51+i*6} 140 ${64+i*8}T300 ${62+i*6}T420 ${59+i*5}"/>`)+
    repeat(5,j=>repeat(20,i=>{
      const x=i*21+4+(j%2)*9,y=72+j*10+Math.cos(i*.68)*4;
      return `<ellipse cx="${x}" cy="${y}" rx="${2+j*1.6}" ry="${1+j*.6}" transform="rotate(-22 ${x} ${y})" fill="${i%2?'#e7a666':'#f3c78c'}" stroke="#62333a"/>`;
    }))+repeat(8,i=>`<ellipse cx="${130+21*i}" cy="${120+13*Math.sin(i*.44)}" rx="10" ry="4.2" transform="rotate(-19 ${130+21*i} ${120+13*Math.sin(i*.44)})" fill="#eeac78" stroke="#572e36"/>`);
}
const textures=Object.fromEntries(Object.keys(fills).map(id=>[id,fabric(id)]));
export function wall(readings,selected){
  const labels=['上','中','底'];
  const drawing=Object.keys(fills).map((id,i)=>{
    const known=!!readings[id],active=selected===id;
    const y=[33,71,169][i];
    return `<clipPath id="rock-${id}"><path d="${rockShapes[i]}"/></clipPath>
      <g clip-path="url(#rock-${id})" data-rock="${id}">
      <rect width="400" height="202" fill="${known?fills[id]:['#78544c','#5a4040','#39303a'][i]}"/>
      ${known?textures[id]:'<rect width="400" height="202" fill="url(#unreadRock)"/>'}
      <rect x="8" y="${y-12}" width="46" height="24" rx="6" fill="#101725df"/>
      ${text(31,y+5,labels[i]+'层','middle')}
      <path d="${rockShapes[i]}" stroke="${active?'#ffe4a8':'#ffc87980'}" stroke-width="${active?5:1.7}"/>
      </g>`;
  }).join('');
  return svg(400,202,'断层西壁分层示意图，斜线区域尚未读取',
    '<defs><pattern id="unreadRock" width="9" height="9" patternUnits="userSpaceOnUse"><path d="M0 9L9 0" stroke="#ffe3bf22"/></pattern></defs>'+drawing,'rockWall');
}

export function dating(r){
  // The game clock has a 100 Ma half-life. Do not infer an age from ticks.
  const n=36,curve=repeat(n+1,i=>(i?'L':'M')+(36+i*9)+' '+(142-124*Math.pow(.5,i/12)).toFixed(2));
  const x=36+1.08*r.age,y=142-124*r.fraction;
  return svg(400,175,'母体剩余比例与年龄曲线，光点标记实测值',
    repeat(4,i=>`<path d="M36 ${142-i*41}H360M${36+i*108} 16V142" stroke="#304759"/>`+
      text(36+i*108,163,i*100+(i===3?' Ma':''),'middle'))+
    '<path d="'+curve+'" stroke="#75dcd3" stroke-width="2.5"/>'+
    `<path d="M36 ${y}H${x}V142" stroke="#ffd88e" stroke-dasharray="4 4"/>
      <rect x="${x-1.08*r.error}" y="${y}" width="${2.16*r.error}" height="${142-y}" fill="#ffb36642"/>
      <circle cx="${x}" cy="${y}" r="5" fill="#ffce86"/>`+
      text(8,24,'1.0')+text(8,146,'0')+text(x,y-16,(100*r.fraction).toFixed(2)+'%','middle'),'rockClock');
}

// Both contacts remain visible in the final frame. The river cuts
// across the foundation, while the younger ash drapes over the fill.
export function landscape(epoch){
  const base='M0 76L38 72 55 75 82 72 109 77 ';
  const surface=base+'L146 79 167 76 203 81 249 75 299 76 345 69 400 74';
  const cut=base+'L136 95 154 111Q185 126 235 114L264 100 278 85 299 76 345 69 400 74';
  const ground=epoch===0?surface:cut;
  const sun=epoch===2?'#f8ba7e':'#ffe2ac';
  const palette=['#503342','#794330','#aa6341','#c8794e','#f1b274'];
  return svg(400,145,'按已核验的地层关系复原古地貌',
    '<defs><linearGradient id="rockSky" x2="0" y2="1"><stop stop-color="#252f50"/><stop offset="1" stop-color="#dc8c61"/></linearGradient>'+
    '<clipPath id="floorClip"><path d="'+ground+'V145H0Z"/></clipPath></defs>'+
    '<rect fill="url(#rockSky)" width="400" height="145"/>'+
    '<circle cx="92" cy="38" r="21" fill="'+sun+'" opacity=".16"/><circle cx="92" cy="38" r="15" fill="'+sun+'"/>'+
    '<path d="M0 50L21 55 48 43 84 62 112 55 160 73 218 58 234 65 292 43 310 51 338 45 390 67 400 64V121H0Z" fill="#764950"/>'+
    '<path d="M0 66L60 62 86 70 122 64 168 80 226 75 266 55 284 34 302 34 328 62 357 66 380 60 400 65V120H0Z" fill="#4f3545"/>'+
    '<path d="M239 74L266 55 284 34 293 34 274 57 271 55Z" fill="#ab6356"/>'+
    '<g clip-path="url(#floorClip)"><rect y="65" width="400" height="80" fill="#663c39"/>'+
    repeat(5,j=>repeat(22,i=>{
      const k=(i*89+j*13)%29;
      return `<path d="M-8 -3L1 -8 11 1 1 6 -5 3Z" transform="translate(${i*19+j%2*10},${76+j*16}) rotate(${k*13})" fill="${palette[k%4]}"/>`;
    }))+'<path d="M0 121L64 113 87 120 137 111 195 127 233 125 269 107 314 117 358 103 400 108" stroke="#2e2432" stroke-width="4"/></g>'+
    '<path d="'+ground+'" stroke="#df9566" stroke-width="2"/>'+
    (epoch===1?'<path d="M134 95H269L235 114Q185 126 154 111Z" fill="#5cb3c6"/><path d="M135 95H268M168 101H198M204 107H227" stroke="#cdfefa"/>':'')+
    (epoch===2?'<path d="M109 77L248 77 299 76 278 85 264 100 235 114Q185 126 154 111L136 95Z" fill="#c97946"/>'+
      repeat(3,j=>'<path d="M127 '+(83+j*4)+'Q191 '+(92+j*11)+' 273 '+(81+j*4)+'" stroke="#f2ad62" stroke-width="2"/>')+
      '<path d="'+surface+'" transform="translate(0 -4)" stroke="#ffd598" stroke-width="9"/>':''),
    'rockPast');
}
