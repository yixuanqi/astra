import {beamAngles,beamPair,beamGap,hazeLimit,matchTolerance} from './diamond-science.mjs';

const deg=n=>n.toFixed(1)+'°';
const toggle=(key,value,text,on)=>`<button data-${key}="${value}" aria-pressed="${on}">${text}</button>`;

// A plane-parallel slice in the same medium on both sides. The emergent
// ray is parallel to the incident one, but displaced relative to the dash.
function path(angle,kind,reading){
  const rad=Math.PI/180,i=rad*angle,thickness=73;
  const source=[170-116*Math.sin(i),120-116*Math.cos(i)];
  const reflect=[340-source[0],source[1]];
  const x=reading?170+thickness*Math.tan(reading.inside*rad):170;
  const exit=[x+84*Math.sin(i),193+84*Math.cos(i)];
  const spread=reading?reading.scatter*.49:0;
  return `<svg id="crystalPath" data-angle="${angle}" data-facet-id="${kind}" viewBox="0 0 340 283" role="img"
    aria-label="入射 ${angle}°。${reading?'片内 '+deg(reading.inside)+'，散射 '+reading.scatter+'%。出射光平行错开。':'尚未测量'}">
    <defs>
      <linearGradient id="crystalPane" x2=".9" y2="1"><stop stop-color="#1e859c"/><stop offset=".46" stop-color="#325483"/><stop offset="1" stop-color="#6b61bc"/></linearGradient>
      <radialGradient id="beamHalo"><stop stop-color="white"/><stop offset=".25" stop-color="#bdfbff" stop-opacity=".67"/><stop offset="1" stop-color="#50edff" stop-opacity="0"/></radialGradient>
      <pattern id="ruler" width="10" height="6" patternUnits="userSpaceOnUse"><path d="M0 0V6" stroke="#b4efff" opacity=".55"/></pattern>
    </defs>
    <path d="M8 120H332L319 193H21Z" fill="url(#crystalPane)" fill-opacity=".64" stroke="#93d4fd"/>
    <path d="M8 120L87 151L114 120L135 193L87 151L21 193M263 120L249 160L319 193L332 120L249 160L204 193" fill="#d3edff" fill-opacity=".06" stroke="#b4eaff" stroke-opacity=".22"/>
    <path d="M10 120H330V126H10ZM21 186H319V192H21Z" fill="url(#ruler)"/>
    <path d="M170 8V246" stroke="#c5dafa" stroke-dasharray="3 5"/>
    <text x="163" y="261" text-anchor="end">法线</text>
    <path d="M${source}L170 120" stroke="#fff9c0" stroke-width="2.6"/>
    <circle cx="${source[0]}" cy="${source[1]}" r="18" fill="url(#beamHalo)"/>
    <circle cx="${source[0]}" cy="${source[1]}" r="5" fill="#ffeba2"/>
    <text x="10" y="21" fill="#ffedaf">入射 ${angle}°</text>
    ${reading?`<path d="M170 120L${reflect}" stroke="#f1b77e" stroke-width="1.4"/>
      <text x="330" y="21" text-anchor="end">反射</text>
      <path d="M170 120l${195*Math.sin(i)} ${195*Math.cos(i)}" stroke="#fff4c2" stroke-dasharray="6 4" opacity=".68"/>
      <path d="M170 120L${x-spread} 193H${x+spread}Z" fill="#cbfbff" opacity=".28"/>
      <path d="M170 120L${x} 193L${exit}" fill="none" stroke="#96faff" stroke-width="8" opacity=".19"/>
      <path d="M170 120L${x} 193L${exit}" fill="none" stroke="#bcffff" stroke-width="2.6"/>
      <circle cx="${x}" cy="193" r="${12+spread}" fill="url(#beamHalo)"/>
      <text x="28" y="162">片内 ${deg(reading.inside)}</text>
      <text x="10" y="223">散射 ${reading.scatter}%</text>`:
      '<text x="170" y="162" text-anchor="middle">选择入射角记录光路</text>'}
    <circle cx="170" cy="120" r="4" fill="white"/>
  </svg>`;
}

export function beamView(f,angle,facet){
  const row=f.beams[beamAngles.indexOf(angle)]?.readings[facet-2];
  return `<div class="beamScope">
    <small>平行薄片　/　${f.sites[facet-2].name}</small>
    ${path(angle,facet,row)}
    <div class="goldActions">${beamAngles.map((a,i)=>toggle('beam',a,a+'° · '+(f.beams[i]?'回看':'照明'),!!f.beams[i]&&a===angle)).join('')}</div>
    <div class="goldActions">${f.sites.map(s=>toggle('facet',s.kind,s.name,facet===s.kind)).join('')}</div>
    <p>${row?'实线穿过薄片，虚线是光直走时的方向。换样本，看看光束偏移了多少。':'将三处样本和剖面配对后，选择入射角，比较穿过薄片的光束。'}</p>
    </div>`;
}
export function beamTable(f,choice,facet,angle,gold){
  const pair=f.face?[f.face.first,f.face.last]:beamPair(f.beams);
  const measured=f.beams.filter(Boolean);
  return `<div class="beamTable">
    <small>自由实验　/　无需仪器</small><h3>哪处断面与棱镜林相似？</h3>
    <p>把光源转到两个相隔至少 ${beamGap}° 的位置。每档同时照亮三份样本。角度从法线量起。</p>
    <table id="diamondReadings"><thead><tr><th>片内角</th>${beamAngles.map(a=>`<th>${a}°</th>`).join('')}<th>散射</th></tr></thead>
      <tbody>${f.sites.map(({kind,name},i)=>`<tr class="${facet===kind?'viewing':''}"><td>${name}</td>${f.beams.map(b=>`<td>${b?deg(b.readings[i].inside):'—'}</td>`).join('')}
      <td>${measured.length?measured[0].readings[i].scatter+'%':'—'}</td></tr>`).join('')}</tbody></table>
    ${pair?`<p>核对 ${pair[0].angle}° 与 ${pair[1].angle}° 两列。两次片内角都与棱镜林相差不超过 ${matchTolerance}°，且散射不超过 ${hazeLimit}%，才算吻合。</p>`:
      `<p>${!f.ready?'还缺 '+f.sites.filter(s=>!s.paired).map(s=>s.name+(s.sample?'的剖面':s.section?'的样本':'的样本和剖面')).join('、')+'。':measured.length?'角度跨度还不够。再试 '+(measured[0].angle===65?20:65)+'°。':'三处已配对。先点一个角度照明。'}</p>`}
    ${f.solved?`<div id="diamondConclusion" class="goldFinding"><b>断面相似，雾谷例外</b>
      <p>解理崖与棱镜林的光束都向法线偏折，且集中在窄带内。雾晶谷的亮斑更宽，更多光被散开。</p>
      <p>两处都符合高折射晶体的表现。仅凭光路不能确定晶体成分，也不能推断整颗星的内部结构。</p></div>
      ${gold?.compared?`<p id="diamondReference">金曜星的镜面薄片在 15° 和 70° 的反光读数为 ${gold.angles.map(a=>a.readings[0]).join(' 和 ')}。那里测的是返回接收器的亮度，这里看的是穿入样本的方向。两者不能直接比大小。</p>`:''}`:
      `<div class="goldActions">${f.sites.slice(1).map(s=>toggle('face',s.kind,s.name,choice===s.kind)).join('')}
      <button id="diamondCompare" class="goldAction" ${choice?'':'disabled'}>核验断面</button></div>`}
  </div>`;
}
