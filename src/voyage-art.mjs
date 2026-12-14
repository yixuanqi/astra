// Each plate is self-contained. The equipment rack and the selected study
// can both be visible, so none of the highlights use document-wide IDs.
const repeat=(n,draw)=>Array.from({length:n},(_,i)=>draw(i)).join('');
const mirror=half=>half+'<g transform="translate(320 0) scale(-1 1)">'+half+'</g>';
const glow='style="filter:drop-shadow(0 0 4px currentColor)"';
const frame=`<g opacity=".42" stroke-width=".8">
  <path d="M10 21V10h12m276 0h12v11M10 69v11h12m276 0h12V69M10 45h300M160 5v80" stroke-dasharray="14 3 2 3"/>
  <path d="${repeat(25,i=>'M'+(40+10*i)+' 8v'+(i%4?2:5))}"/>
  <path d="M31 76H289" stroke-dasharray="1 4"/>
</g>`;

function chamber(){
  // Side cutaway through the chamber. The exposed face of the injector
  // plate is foreshortened along the axis of the nozzle.
  const cells=[[0,0],[0,-12],[0,12],[-10,-6],[-10,6],[10,-6],[10,6]];
  return `<g stroke-width="1.25">
    <path d="M23 33h23l9 12-9 12H23M39 33l9 12-9 12M237 20h36m-15 50h32" opacity=".55"/>
    <path d="M193 36Q232 30 297 45Q235 60 193 54Z" fill="#ff8338" stroke="none" opacity=".24"/>
    <path d="M200 44h83m-78-7 42 3m-42 12 42-3" stroke="#fff2bd" ${glow}/>
    <path d="M145 25C178 35 169 26 209 21Q221 45 209 69C169 64 178 55 145 65Z" fill="#482737"/>
    <ellipse cx="208" cy="45" rx="6" ry="23" fill="#ffad56" ${glow}/>
    <path d="M157 31Q178 36 199 30M157 59Q178 54 199 60M163 45h38" stroke="#fc9556"/>
    <path d="M89 21h48l23 9Q171 45 160 60l-23 9H89Z" fill="#572f2c"/>
    <path d="M116 23h20l23 9-43-4" fill="#ffcc7f" opacity=".7"/>
    <path d="M105 60h27l26-5-23 12h-30Z" fill="#291d2e" stroke="none"/>
    ${repeat(4,i=>`<path d="M${117+i*7} 22q17 23 0 46" stroke-width="2.4"/>`)}
    <path d="M105 40h51l12 5-12 5h-51Z" fill="#fd943d" ${glow}/>
    <path d="M110 45h52" stroke="#ffedc5" stroke-width="2"/>
    <path d="M87 17h11a20 28 0 0 1 0 56H87Z" fill="#773930"/>
    <ellipse cx="87" cy="45" rx="21" ry="28" fill="#261d29"/>
    <g transform="translate(87 45) scale(.83 1.16)" ${glow}>
      ${cells.map(([x,y])=>`<path transform="translate(${x} ${y})" d="M-5.9 0-3-5.1H3L5.9 0 3 5.1H-3Z" fill="#bd5d24" fill-opacity=".35"/>`).join('')}
    </g>
  </g>`;
}

function brake(){
  return `<g stroke-width="1.2">
    <circle cx="160" cy="45" r="38" stroke-dasharray="1 4" opacity=".5"/>
    <circle cx="160" cy="45" r="30" fill="#103554"/>
    ${mirror(`<g>
      <path d="M29 29h30l16 16-16 16H29M52 36l9 9-9 9M23 45h18" opacity=".6"/>
      <path d="M76 39h16l13-17h12v46h-12L92 51H76Z" fill="#19445d"/>
      <path d="M80 45h42" stroke="#dcfdff" stroke-width="2" ${glow}/>
      ${repeat(4,i=>`<path d="M${95+6*i} ${30-3*i}v${30+6*i}" stroke-width="2"/>`)}
      <path d="M141 17A34 34 0 0 0 141 73L134 78Q96 45 134 12Z" fill="#286e91"/>
      <path d="M140 23A28 28 0 0 0 140 67" stroke-width="3" ${glow}/>
    </g>`)}
    <g transform="translate(160 45)" ${glow}>
      <path d="M0-33 15-14V14L0 33-15 14V-14Z" fill="#266ba4" stroke="#cbfaff"/>
      <path d="M0-33 6-9V10L0 33-7 10V-9Z" fill="#72deec"/>
      <path d="M0-33-7-9-15-14ZM6 10 15 14 0 33Z" fill="#e5ffff" stroke="none"/>
      <path d="M-15-14-7-9H6L15-14M-15 14-7 10H6L15 14M0-33V33" stroke="#e5ffff"/>
    </g>
  </g>`;
}

function core(){
  const star=(x,tint)=>`<g transform="translate(${x} 45)" style="color:${tint}" stroke="currentColor">
    <circle r="20" stroke-dasharray="2 4" opacity=".7"/><circle r="14" opacity=".6"/>
    <circle r="9" fill="currentColor" ${glow}/>
    <path d="M-15 0-3-2 0-14 3-2 15 0 3 2 0 14-3 2Z" fill="white" stroke="none"/>
  </g>`;
  return `<g stroke-width="1.2">
    <ellipse cx="160" cy="45" rx="126" ry="27" opacity=".35" stroke-dasharray="4 4"/>
    ${mirror(`<path d="M20 45H45M89 45H120M85 35H101L114 22H139M85 55H101L114 68H139M108 38H131M108 52H131"/>
      <circle cx="108" cy="38" r="1.6" fill="currentColor"/><circle cx="108" cy="52" r="1.6" fill="currentColor"/>`)}
    ${star(67,'#ffca82')+star(253,'#82e7ff')}
    <g transform="translate(160 45)">
      ${repeat(4,i=>`<path transform="rotate(${i*90})" d="M-10-36v9m5-9v9m5-9v9m5-9v9m5-9v9" stroke-width="2"/>`)}
      <path d="M-14-28H14L28-14V14L14 28H-14L-28 14V-14Z" fill="#2a2152"/>
      <path d="M-12-24H12L24-12V12L12 24H-12L-24 12V-12Z" fill="#4b3080"/>
      <g ${glow}>
        <ellipse rx="21" ry="8" transform="rotate(45)" stroke="#ffca82"/>
        <ellipse rx="21" ry="8" transform="rotate(-45)" stroke="#82e7ff"/>
        <path d="M0-10 8 0 0 10-8 0Z" fill="#fffbff"/>
      </g>
    </g>
  </g>`;
}

export function voyagePlate(tech){
  const color={A4:'#ffc074',C4:'#7fe4ff',N4:'#d1acff'}[tech];
  const draw={A4:chamber,C4:brake,N4:core}[tech];
  return `<svg class="voyagePlate" viewBox="0 0 320 90" aria-hidden="true"
    style="display:block;width:100%;height:auto;fill:none;color:${color};stroke:currentColor;stroke-linejoin:round;stroke-linecap:round">
    ${frame}${draw()}</svg>`;
}

const escapeLabel=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

// Both sections are centred on the wheels and sampled over the same
// 2.4 u arc. Use a single elevation domain, including any negative values.
export function comparisonPlot(lines){
  const min=Math.min(...lines.map(l=>l.section.low)),max=Math.max(...lines.map(l=>l.section.high));
  const scale=Math.max(.002,max-min),mid=(max+min)/2;
  const y=h=>(58-(h-mid)*60/scale).toFixed(2);
  const curves=lines.map(({label,section:{profile,low,high}},i)=>{
    const color=i?'#82e7ff':'#ffca82',x=6+i*157;
    const points=profile.map((h,j)=>(50+250*j/(profile.length-1)).toFixed(2)+','+y(h)).join(' ');
    const dash=i?'stroke-dasharray="5 3"':'';
    return `<g stroke="${color}" stroke-width="1.8">
      <path d="M${x} 12h15" ${dash}/>
      <text x="${x+21}" y="16" fill="${color}" stroke="none">${escapeLabel(label)} · Δ${(high-low).toFixed(3)} u</text>
      <polyline points="${points}" ${dash}/>
      <circle cx="175" cy="${y(profile[(profile.length-1)/2])}" r="${i?2.2:4.4}" fill="${i?color:'#07182f'}" stroke-width="1.2"/>
    </g>`;
  }).join('');
  return `<svg class="comparisonPlot" viewBox="0 0 320 132" role="img" aria-label="两条同尺度地形剖面，纵轴为高度，圆点为车下位置"
    style="display:block;width:100%;height:auto;font-size:12px;letter-spacing:0;fill:none;stroke:none;stroke-linecap:round;stroke-linejoin:round">
    <path d="M50 28H300M50 58H300M50 88H300M50 28V88M175 28V88M300 28V88" stroke="#49647e" stroke-dasharray="3 4" stroke-width="1"/>
    <g fill="#b7cbdf" text-anchor="end">
      ${[mid+scale/2,mid,mid-scale/2].map(h=>`<text x="44" y="${y(h)}" dy="4">${h.toFixed(3)}</text>`).join('')}
    </g>
    <g fill="#b7cbdf" text-anchor="middle">
      <text x="50" y="107">−1.2 u</text><text x="175" y="107">车下</text><text x="300" y="107">+1.2 u</text>
      <text x="175" y="126">高度 (u)　·　Δ 为剖面高差</text>
    </g>${curves}</svg>`;
}
