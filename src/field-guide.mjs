import {flightGalaxy,workshop} from './catalog.mjs';
import {reliefHeight,terrainKind,allTerrainSites} from './relief.mjs';

// A section is identified by its position AND heading. Reconstruct it
// from that frame when reopening the book, never from a persisted label,
// browser pixel data, the current camera or its active mesh resolution.
const worlds=new Map(flightGalaxy.filter(b=>allTerrainSites.some(s=>s.id===b.id)).map(b=>[b.id,b]));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)&&Math.abs(Math.hypot(...p)-1)<1e-6;
const regions={
  ...Object.fromEntries(workshop.bodies.map(b=>[b.id,workshop.get(b.id).regions.map(z=>[z.name,z.guide])])),
  blue:[
    ['海面','水面是测高基准。水下的深度变化需要用回声测绘观察。'],
    ['潮间沙岸','车轮碾过松软的湿沙。向海一侧的剖面会贴着海平面延伸。'],
    ['岛屿高地','高地向海岸逐渐降低，陡岸上可看到裸露的基岩。'],
    ['珊瑚环礁','低矮的环状礁脊包围浅色潟湖。沿礁脊绕行，西侧有一处通海的缺口。'],
    ['海岬','细长的沙嘴伸入海中。横穿沙嘴测量，再与顺着岸线的剖面对比。']
  ],
  drift:[
    ['低冰谷','冰面低而平，松开动力后仍会滑行。'],
    ['冰原','冰原上薄雪覆盖较缓的波纹，明暗起伏勾勒出冰层的边缘。'],
    ['压力冰脊','受挤压的冰层隆起，冰脊两面坡度不同。沿脊线行驶更平缓。'],
    ['冰裂隙','深色冰面沿裂隙分叉。横坡抓地力较弱，可以在分支边缘制动观察。'],
    ['阶状冰台','冰台边缘有连续的陡坎，平台之间保留着高度差。']
  ],
  amber:[
    ['荒漠基底','此处以干燥岩面为测高基准。'],
    ['流沙带','顺风堆积的沙丘有长缓坡和短陡坡，转向后可比较两侧坡长。'],
    ['新月沙丘','细砂间的低地较平坦。驶出低地后，剖面上会出现成串不对称的峰。'],
    ['风蚀长壁','两层较硬的砂岩保留了阶状崖面。沿长壁北行，可以找到一处较低的鞍部。'],
    ['盐壳洼地','平坦的亮色盐壳沿洼地边缘逐渐抬升。横穿边缘能测到两层沉积阶地。']
  ],
  prism:[
    ['冰面基底','冰下岩面是测高基准。'],
    ['寒霜台','深浅交错的冰缝把霜台分成大小不同的晶块。'],
    ['弦光冰原','冰原中心平缓，车轮在光滑冰面上滑行较远。外围薄冰形成两道起伏。'],
    ['六棱晶脊','晶脊两侧有六面陡坡，顺棱与横切测得的坡长各不相同。'],
    ['冰井','冰井中央冰面下陷。沿不同方向测量井缘宽度，能看出不规则的六边形边界。']
  ],
  dune:[
    ['砂原基底','裸露的铁质砂岩构成测高基准。'],
    ['风纹沙原','长垄之间可见顺着盛行风延伸的低谷。'],
    ['长风沙垄','横穿主沙垄会遇到较矮的支脊。低洼处细砂容易使车轮下陷。'],
    ['风蚀洼地','洼地底部散落磨圆的碎砾。向西测量，可见迎风一侧的缺口。'],
    ['列岩走廊','长条岩脊成排分布。沿低谷前进，比较横向和纵向的坡度。']
  ],
  caldera:[
    ['熔岩基底','火山岩构成此处的测高基准。'],
    ['裂隙熔原','成片玄武岩之间有交错的熔流通道，通道中心海拔较低。'],
    ['熔脉平原','亮色裂隙切穿冷却的玻璃岩层。熔流两侧有缓慢抬升的岩堤。'],
    ['赤环火口','环状火口的东侧有一处熔流冲出的缺口。通过缺口能绕过陡坡。'],
    ['玄武柱台','成群的多边形柱台相接。沿台面转向再测，可以找到较低的台阶。']
  ],
  brine:[
    ['盐盆基底','基准面位于盐层下方。'],
    ['盐壳平原','浅色的盐滩之间，薄薄的硬壳覆盖着深色的卤水。'],
    ['碧盐浅滩','盐壳向北逐渐加厚，露出一道弯曲的旧岸线。湿滑的浅滩上要提早制动。'],
    ['潮痕阶地','湖水褪去后留下三道平行的阶坎。横穿旧岸线观察盐层的高度变化。'],
    ['雾心盐湖','低平的盐壳可以行车。壳下积存了浓卤，四周有两圈倾斜的堤岸。']
  ],
  ochre:[
    ['干谷底','谷底向两侧的岩壁延伸。沿谷底前进可以避开两侧陡坡。'],
    ['风蚀岩台','迎风侧岩面裸露，低处散布细碎岩屑。'],
    ['峡谷阶地','风化速度不同的岩层形成阶地。横切崖面能看到缓坡与陡壁交替。'],
    ['火山口','火山口内低外高，暗色熔流沿山腰流出。顺着流槽可找到两侧隆起的岩堤。'],
    ['撞击坑','盆地边缘有环形隆起。附近还有一组较浅的小坑，可比较不同坑缘的高度。']
  ]
};
export function terrainLabel(id,kind){
  return regions[id]?.[kind]?.[0]??'';
}
export function groundDistance(id,a,b){
  return 2*worlds.get(id).radius*Math.asin(Math.min(1,.5*Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])));
}
export function siteAt(id,n,limit=.28){
  let result=null;
  for(const site of allTerrainSites)if(site.id===id){
    const distance=groundDistance(id,site.normal,n);
    if(distance<limit){limit=distance;result=site;}
  }
  return result;
}
export function section(frame){
  if(!frame||!worlds.has(frame.id)||!unit(frame.normal)||!unit(frame.forward)||
    Math.abs(dot(frame.normal,frame.forward))>1e-6)return null;
  const {id}=frame,r=worlds.get(id).radius, normal=frame.normal.slice(),forward=frame.forward.slice();
  const profile=[],n=[];
  // Great circle through the probe, 1.2 u either side of the wheels.
  for(let i=-60;i<=60;i++){
    const a=.02*i/r,c=Math.cos(a),s=Math.sin(a);
    for(let j=0;j<3;j++)n[j]=normal[j]*c+forward[j]*s;
    profile.push(reliefHeight(id,n));
  }
  const h=profile[60],kind=terrainKind(id,normal,h);
  const [region,detail]=regions[id][kind];
  const title=siteAt(id,normal)?.name??region;
  const low=Math.min(...profile),high=Math.max(...profile);
  return {id,normal,forward,profile,kind,region,title,detail,h,low,high};
}

const key='astra:geosections:1',limit=36;
export function createFieldGuide(storage=()=>localStorage){
  let entries=[],persistent=true;
  try{
    const data=JSON.parse(storage().getItem(key)??'[]');
    if(Array.isArray(data))entries=data.slice(-limit).map(section).filter(Boolean);
  }catch{persistent=false;}
  function measure(s){
    if(s?.phase!=='drive'||s.dive)return null;
    const entry=section(s);
    if(!entry)return null;
    // A repeat observation updates the last copy of this cross section.
    // A perpendicular line at the same point remains a separate record.
    entries=entries.filter(e=>e.id!==s.id||groundDistance(s.id,e.normal,s.normal)>.012||
      dot(e.forward,s.forward)<.998);
    entries.push(entry);
    if(entries.length>limit)entries.shift();
    try{
      storage().setItem(key,JSON.stringify(entries.map(({id,normal,forward})=>({id,normal,forward}))));
      persistent=true;
    }catch{persistent=false;}
    return entry;
  }
  return {measure,get entries(){return entries;},get persistent(){return persistent;}};
}
