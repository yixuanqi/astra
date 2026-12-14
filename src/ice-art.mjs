import {iceDepths} from './ice-core.mjs';
import {lens,ring} from './micro-art.mjs';

const repeat=(n,draw)=>Array.from({length:n},(_,i)=>draw(i)).join('');
const frac=x=>x-Math.floor(x);
const noise=i=>frac(Math.sin(i*121.41+30.1)*721.16);

// A fixed section at the centre of the field site. Only the discrete
// cuts are observations. The intervening ice is deliberately unlabelled.
export function section(file,depth){
  const y=d=>57+11.5*d;
  const layers=repeat(17,i=>{
    const edge=k=>repeat(21,j=>{
      const x=10*(k?20-j:j);
      const a=(i+k)*11.5+57;
      return `L${x} ${(a+Math.min(i+k,1)*(3*Math.cos(x*.036+a*.026)+1.8*Math.sin(x*.074+a*.075))).toFixed(1)}`;
    });
    return `<path fill="${i%3?'#b0eeff':'#002342'}" opacity="${.05+.17*noise(i)}" d="M0 ${y(i)}${edge(0)}${edge(1)}Z"/>`;
  });
  const points=repeat(122,i=>`<circle cx="${(noise(i)*193).toFixed(1)}" cy="${(noise(i*79)*250).toFixed(1)}" r="${i%7?.58:1}" opacity="${i%5?.36:.88}"/>`);
  const marks=iceDepths.map(d=>{
    const saved=file.cores.some(c=>c.depth===d),selected=depth===d,pinned=file.marked===d;
    const ink=pinned?'#ffcc81':selected?'#fff':'#b3e6fa';
    return `<g transform="translate(0 ${y(d)})" fill="${ink}">
      ${selected?'<rect width="200" y="-10" height="20" fill="#81ffef" opacity=".23"/>':''}
      <path d="M68 0H115" stroke="${ink}" stroke-dasharray="3 3"/>
      <rect x="51" y="-8" width="17" height="16" rx="3" stroke="${ink}" fill="${saved?'#a7ffeb':'#102945'}"/>
      ${saved?'<path d="m55 0 3 3 6-7" stroke="#17405c" stroke-width="2" fill="none"/>':''}
      ${pinned?'<path d="M28 -8V8M29 -7H42L39 -3L42 1H29" stroke="#ffc574" fill="#ffc574"/>':''}
      <text x="121" y="5" font-size="14">${d?d+' m':'表冰'}</text></g>`;
  }).join('');
  return `<svg class="iceBore" viewBox="0 0 194 250" aria-label="层冰台中心孔，勾号表示已取样，旗帜表示已标记" role="img">
    <defs>
      <linearGradient id="boreIce" x2="0" y2="1">
        <stop stop-color="#61c0cf"/><stop offset=".16" stop-color="#207396"/><stop offset=".66" stop-color="#12446b"/><stop offset="1" stop-color="#0a2543"/>
      </linearGradient>
      <linearGradient id="boreSky" x2=".45" y2="1">
        <stop stop-color="#0d1c41"/><stop offset=".5" stop-color="#236c84"/><stop offset=".67" stop-color="#67dccc"/><stop offset="1" stop-color="#255685"/>
      </linearGradient>
    </defs>
    <rect width="194" height="59" fill="url(#boreSky)"/>
    <path fill="#95e0ec" d="M0 45 23 33 55 48 100 32 112 36 151 14 165 26 194 31V57H0Z"/>
    <path fill="#366587" d="M0 53 23 33 19 44 38 42 53 49 100 32 85 47 115 37 151 14 134 36 156 26 183 44 194 40V57H0Z"/>
    <path fill="#cdf9ff" d="M0 47L54 51 109 42 152 48 194 41V60H0Z"/>
    <path fill="#5895b7" d="M0 53L100 49 86 53 194 45V57H0Z"/>
    <rect y="57" width="194" height="193" fill="url(#boreIce)"/>${layers}
    <path fill="#00233a" opacity=".5" d="M0 59H194V250H0Z"/>
    <g fill="#e1fdff">${points}</g>
    <path d="M59 44V227" stroke="#09243c" stroke-width="11"/>
    <path d="M59 32V227" stroke="#95ecff" stroke-width="2"/>
    <path d="M43 52 58 26H61L76 52M49 43H70" stroke="#152e45" fill="none" stroke-width="3"/>
    <circle cx="59" cy="25" r="3" fill="#ffbe67"/>${marks}
  </svg>`;
}

// Use the same optical glyph as B1, at different orientations. Single
// rims persist in both fields. The inner rim and points need dark field.
export function view(profile,dark){
  if(!profile)return '<div id="iceView" aria-hidden="true"><span>＋</span></div>';
  const {rings,groups}=profile;
  const positions=[[65,61,11],[131,108,53],[69,140,155],[129,50,315]];
  const objects=repeat(rings,i=>{
    const [x,y,angle]=positions[i],match=dark&&i<groups;
    return `<g transform="translate(${x} ${y}) scale(.74) rotate(${angle}) translate(-50 -50)"${match?' data-group=""':''}>
      ${match?ring(i,true,false,false):'<circle cx="50" cy="50" r="34" stroke-width="2"/><path d="M24 36Q32 21 48 21" opacity=".7" stroke-width="3"/>'}</g>`;
  });
  const texture=repeat(75,i=>`<circle cx="${Math.floor(noise(i)*200)}" cy="${Math.floor(noise(i+75)*200)}" r="${i%4?.6:1.3}" fill="currentColor" stroke="none"/>`);
  return `<div id="iceView" data-mode="${dark?'dark':'light'}" data-rings="${rings}" ${dark?`data-groups="${groups}"`:''} aria-hidden="true">
    <svg viewBox="0 0 200 200"><g opacity=".35">${texture}
      <path d="M0 112L37 99 83 105 109 77 201 61M90 0 88 19 106 44 109 77M83 105 112 159 86 200M112 159 170 169 202 142"/></g>
      ${objects}<path d="M91 177h32m-32 -3v6m32 -6v6" stroke-width="2"/></svg></div>`;
}

export function citedSlides(file,micro){
  const {water,sandParticle}=file.linked?file:micro;
  return file.basis??micro.observations.filter(o=>o.key==='control'||
    o.shape==='ring'&&(o.key===water||o.key==='sand'&&o.particle===sandParticle));
}
export function references(file,rows){
  const label=o=>o.key==='control'?'封装气泡':(o.key==='sand'?'中层细砂':'水样 '+o.key.at(-1))+' · '+String(o.particle+1).padStart(2,'0');
  // Enlarge the first complete group in the marked slice only after
  // verification. Keep the rotation and the particle in the original view.
  const ice=file.solved?`<figure><span class="microLens iceInset" data-mode="dark">
    <svg viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(11 50 50)">${ring(0,true,false,false)}</g></svg></span>
    <figcaption>冰芯 · ${file.marked} m</figcaption></figure>`:'';
  return ice+rows.map(o=>`<figure>${lens({key:o.key,id:o.source.id},o.particle,true)}<figcaption>${label(o)}</figcaption></figure>`).join('');
}
