// One address space for flight, observation and the galaxy chart. Stable
// indices are assigned by distance tier first, then by arm. Never seed
// generation with the current time, the selected route or save progress.
const tau=2*Math.PI;
const starNames='栖霞 蒹葭 望舒 照野 霁川 鹤羽 闻笛 澄江 朔风 流萤 素问 寒舟'.split(' ');
const planetNames='青羽 烟岚 锦鳞 鸣沙 沧浪 绛雪 千帆 碧落 夜汐 薄暮 流霜 远山 晴岚 鹤影 云梭 白露 朱砂 碎玉 倦鸟 紫藤 苍苔 落英 海月 鱼鳞'.split(' ');
const classes=[
  ['M',2900,3600,'#ff896a','暗红'],['K',3900,5100,'#ffb067','橙黄'],
  ['G',5300,5900,'#ffe3a0','淡金'],['F',6100,7350,'#fff4e8','暖白'],
  ['A',7800,9600,'#c6deff','冷白'],['B',10800,16200,'#8dc0ff','蓝白']
];
const clouds=[
  ['#79cfcd','青绿','高空薄云'],['#ea9b66','赭橙','赤道云墙'],
  ['#b8a3ed','淡紫','极地雾霭'],['#8eafff','靛蓝','高纬云带'],
  ['#f6ca75','琥珀','层状风暴'],['#ee9da5','蔷红','热带涡旋']
];

// Integer-only state changes, with a separate stream per system. Adding a
// detail to a planet cannot move any of the ports or change their names.
function random(seed){
  return ()=>{
    seed=(seed+0x6d2b79f5)>>>0;
    let x=Math.imul(seed^(seed>>>15),seed|1);
    x^=x+Math.imul(x^(x>>>7),x|61);
    return ((x^(x>>>14))>>>0)/4294967296;
  };
}
function shuffle(items,rng){
  const copy=items.slice();
  for(let i=copy.length-1;i>0;i--){
    const j=Math.floor(rng()*(i+1));
    [copy[i],copy[j]]=[copy[j],copy[i]];
  }
  return copy;
}
const gap=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
function clearance(p,a,b){
  const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2];
  const u=p[0]-a[0],v=p[1]-a[1],w=p[2]-a[2];
  const t=Math.min(1,Math.max(0,(x*u+y*v+z*w)/(x*x+y*y+z*z)));
  return Math.hypot(u-t*x,v-t*y,w-t*z);
}

// Each leg must miss both the 600 u discovery sphere of every unrelated
// system and the solids in the original chart. The pilot reserves 6 u on
// each side of the flight line. Keep extra space for initial velocity.
function ports(rng,core,solids){
  const points=core.map(s=>s.position),lanes=[];
  for(const [i,a] of points.entries())for(const b of points.slice(0,i))lanes.push([a,b]);
  for(let i=0;i<12;i++){
    const tier=Math.floor(i/3),arm=i%3;
    for(let trial=0;;trial++){
      if(trial===1024)throw new RangeError('No open approach for spiral arm '+arm);
      // Dense historical charts may need a steeper descent into a port.
      const broad=trial>=64;
      const spread=broad ? .86 : .5;
      const angle=-.4+arm*tau/3+tier*.58+spread*(rng()-.5);
      const radius=7220+tier*2260+380*(rng()-.5);
      const height=broad ? Math.min(5600,Math.sqrt(14490**2-radius**2)) : 2350;
      const p=[Math.round(radius*Math.cos(angle)),Math.round(2*height*(rng()-.5)),Math.round(radius*Math.sin(angle))];
      if(lanes.some(([a,b])=>clearance(p,a,b)<640))continue;
      if(points.some(a=>points.some(b=>b!==a&&b!==core[0]?.position&&clearance(b,a,p)<640)||
        solids.some(b=>b.radius>0&&clearance(b.position,a,p)<b.radius+11)))continue;
      for(const a of points)lanes.push([a,p]);
      points.push(p);
      break;
    }
  }
  return {positions:points.slice(core.length),lanes};
}

// Draw on a shell around the empty berth. Disjoint lines of sight let the
// crew approach any planet directly. Lighting is evaluated at the planet.
function place(rng,berth,range,local,lanes){
  for(let attempt=0;attempt<256;attempt++){
    const angle=rng()*tau,y=rng()*2-1,r=Math.sqrt(1-y*y);
    const p=[r*Math.cos(angle),y,r*Math.sin(angle)].map((x,i)=>berth[i]+Math.round(range*x));
    if(lanes.some(([a,b])=>clearance(p,a,b)<23))continue;
    if(local.some(b=>gap(p,b)<92||clearance(b,berth,p)<38||clearance(p,berth,b)<38))continue;
    if(local.length){
      const sun=local[0],light=gap(sun,p),eye=gap(berth,p);
      const phase=(light**2+eye**2-gap(sun,berth)**2)/(2*light*eye);
      if(phase<0||phase>.93)continue;
    }
    local.push(p);
    return p;
  }
  throw new RangeError('No clear planetary orbit at '+berth);
}

export function generateSector(seed=0x41535452,core=[],solids=[]){
  if(!Number.isInteger(seed)||seed<0||seed>0xffffffff)throw new RangeError('Expected uint32 seed');
  const {positions,lanes}=ports(random(seed),core,solids);
  const rng=random(seed^0x6071d315);
  const names=shuffle(starNames,rng),worlds=shuffle(planetNames,rng);
  const spectra=shuffle([...classes,...classes],rng);
  const counts=[2,...shuffle([1,1,1,1,2,2,2,3,3,3,3],rng)];
  const systems=[],bodies=[];
  for(const [index,position] of positions.entries()){
    const id='gx'+String(index+1).padStart(2,'0'),arm=index%3;
    const key=Math.floor(rng()*4294967296),roll=random(key),orbit=random(key^0xb79f6241);
    const [spectral,lo,hi,color,tone]=spectra[index];
    const temperature=lo+10*Math.floor(roll()*(hi-lo)/10);
    const base={system:id,group:id,generated:true};
    const local=[],star=place(orbit,position,184,local,lanes);
    bodies.push({...base,id,name:names[index]+'星',kind:'star',position:star,seed:key,
      spectral,temperature,color,mu:16+Math.floor(7*roll()),radius:6+Math.floor(26*roll())/10,scanRange:54,
      phenomenon:spectral+' 型恒星 · '+temperature+' K',
      note:'恒星发出'+tone+'色的光。沿行星的晨昏线飞行，可以看到这种颜色落在高层云顶上。'});
    const planets=[],palette=shuffle(clouds,roll);
    for(let j=0;j<counts[index];j++){
      const planet=id+'abc'[j],ring=index===0&&j===0||roll()<.46;
      const [paint,hue,pattern]=palette[j],radius=7+Math.floor(31*roll())/10;
      planets.push(planet);
      bodies.push({...base,id:planet,name:worlds.pop()+'星',kind:'giant',color:paint,lightFrom:id,
        position:place(orbit,position,[52,115,161][j],local,lanes),
        seed:Math.floor(roll()*4294967296),axis:[roll()-.5,1,roll()-.5],ring,
        ...(ring?{rings:[1.27,2.36]}:{}),mu:Math.round(radius*1.9),radius,scanRange:60,
        phenomenon:hue+'云带与'+(ring?'行星环':pattern),
        note:hue+'色的云层横过这颗气态巨行星。'+(ring?'沿环面升高，观察环隙和背光侧的阴影。':'绕行到高纬度，观察'+pattern+'在晨昏线附近的轮廓。')});
    }
    systems.push({id,name:names[index]+'星系',position,color,planet:planets[0],planets,
      generated:true,index,arm,seed:key,spectral,temperature});
  }
  return {seed,systems,bodies};
}
