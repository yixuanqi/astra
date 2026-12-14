import {generateSector as createSector} from './galactic-seed.mjs';

// The simulation, renderer, map and journal share these identifiers and centres.
// radius is the solid capture sphere. Diffuse structures have no such boundary.
const features = (orbit, surface, hazard) => Object.freeze({orbit, surface, hazard});
const types = Object.freeze({
  ocean:features(true,'water',null), rogue:features(true,'ice',null), rock:features(true,'rock',null),
  giant:features(true,null,'pressure'), lens:features(false,null,'capture'),
  pulsar:features(false,null,'thermal'), star:features(false,null,'thermal'),
  nebula:features(false,null,null), belt:features(false,null,null),
});
const impact = features(false,null,'impact');
const legacy = new Map([['blue','ocean'],['drift','rogue'],['rings','giant']]);

// Accept older scenario fixtures that only specified the planet identifier.
export function capability(body) {
  const key = body.kind ?? legacy.get(body.id);
  return Object.hasOwn(types,key) ? types[key] : impact;
}

export const layoutId='b1-01';
const anchors={
  blue:[-32,5,-82], hole:[94,21,-312], rings:[-645,177,-326],
  drift:[235,-471,284], pulse:[-644,179,885], dawn:[1150,331,520],
  ochre:[-1214,456,-1725],
};
const offsets={belt:[20,-6.5,10],veil:[-45,12,70],dusk:[24,4,-16]};
const descriptions = [
  {
    id:'blue', group:'blue', kind:'ocean', name:'沧蓝星', color:'#75d9ff',
    mu:6, radius:10, scanRange:43,
    phenomenon:'大气散射与风暴',
    note:'沿晨昏线滑行，观察云旋的阴影怎样掠过海面。太阳沉下去以后，高空仍有一线霞光。',
  },
  {
    id:'belt', group:'blue', kind:'belt', name:'倾斜碎星带', color:'#bebed2', parent:'blue',
    mu:0, radius:0, visualRadius:2.6, scanRange:76, audioRange:30,
    phenomenon:'轨道倾角与视差',
    note:'近处的岩块一闪而过，远处的星光几乎不动。转个方向，从侧面看这条环绕沧蓝星的薄带。',
  },
  {
    id:'hole', group:'hole', kind:'lens', name:'暮光黑洞', color:'#ffb778',
    mu:14, radius:5, scanRange:52,
    // Fixed world-space reference for the disk frame, independent of camera and translation.
    opticalRadius:2.5, diskBasis:[94,21,-312], diskTilt:.16, diskRoll:.12,
    phenomenon:'引力透镜与吸积盘',
    note:'暗影上方浮起一道金弧。黑洞弯折了光路，连吸积盘远侧的光也能绕到眼前。试着从盘面上方再看一次。',
  },
  {
    id:'rings', group:'rings', kind:'giant', name:'织环星', color:'#ffcc9e',
    mu:18, radius:9, scanRange:60,
    axis:[.28,1,-.09], rings:[1.27,2.36], lightFrom:'dawn',
    phenomenon:'环隙与行星本影',
    note:'宽阔的冰环里隔着几条深浅不同的缝。绕到背光面，星球投下的影子切断了整片环带。',
  },
  {
    id:'pulse', group:'pulse', kind:'pulsar', name:'弦音脉冲星', color:'#84e8ff',
    mu:22, radius:2.1, scanRange:46,
    axis:[-.33,1,.13], period:4.8, obliquity:.56, beamLength:31,
    phenomenon:'倾斜磁轴与周期脉冲',
    note:'两束辐射随自转扫过星云。磁轴和自转轴之间有个夹角，从合适的方向望去，星光便像灯塔一样明灭。',
  },
  {
    id:'veil', group:'pulse', kind:'nebula', name:'绯纱星云', color:'#f490c8',
    mu:0, radius:0, visualRadius:58, scanRange:85,
    phenomenon:'发射云与暗尘',
    note:'穿过暗尘，远处重叠的丝缕渐渐分开。云气稀薄，航行可以从任意一侧继续。',
  },
  {
    id:'dawn', group:'dawn', kind:'star', name:'双曦 · 绛', color:'#ff994d',
    mu:16, radius:7, scanRange:50, companion:'dusk',
    phenomenon:'近双星的物质转移',
    note:'红色星体的外层气体越过两星之间的引力鞍点，拖出一道弯曲的光带。侧飞时能看清它流向哪颗伴星。',
  },
  {
    id:'dusk', group:'dawn', kind:'star', name:'双曦 · 霜', color:'#86bdff',
    mu:21, radius:4.5, scanRange:48,
    phenomenon:'伴星与高温表面',
    note:'蓝白色伴星有着更高的表面温度。从两星之间掠过时，可以感受来自两个方向的引力。',
  },
  {
    id:'drift', group:'drift', kind:'rogue', name:'静夜流浪星', color:'#8dffd4',
    mu:4, radius:6.5, scanRange:41, axis:[.32,1,.24],
    phenomenon:'暗冰与极光',
    note:'在微弱的星光下，冰面几乎隐入夜空。绕向两极，幽绿色的极光正沿磁极周围的弧带流动。',
  },
  {
    id:'ochre', group:'ochre', kind:'rock', name:'赭岩星', color:'#ec9767',
    mu:5, radius:8, scanRange:45, axis:[.32,1,.24],
    phenomenon:'断层与浅色矿脉',
    note:'晨光照亮台地上的白色条纹。顺着峡谷看，裂口两侧的亮岩层似乎错开了一段。',
  },
];

// Construct from local offsets every time, never translate an expanded catalog.
export function expandLayout() {
  return descriptions.map(body=>{
    const position=anchors[body.group].map((value,i)=>value+(offsets[body.id]?.[i] ?? 0));
    return {...body,position};
  });
}
export const bodies=expandLayout();

// Keep the original B1 frame and indices. Each port is an empty approach
// point. Multiple planets can share a port, with a default target on arrival.
export const gloamPlanets=Object.freeze(['dune','caldera','brine']);
export const systems=Object.freeze([
  {id:'home',name:'本地星系',position:[0,0,0],planet:'blue',color:'#69e6db'},
  {id:'cinder',name:'烬红星系',position:[-3048,580,-3369],planet:'amber',color:'#ffb36f'},
  {id:'frost',name:'霜白星系',position:[2767,414,3450],planet:'prism',color:'#b8acff'},
  {id:'gloam',name:'暮尘星系',position:[4910,-740,-3470],planet:'dune',planets:gloamPlanets,color:'#ff9986'}
].map(s=>Object.freeze({...s,position:Object.freeze(s.position),planets:s.planets??Object.freeze([s.planet])})));
export const galaxy=[...bodies,
  {id:'cinder',system:'cinder',group:'cinder',kind:'star',name:'烬红星',position:[-2900,640,-3450],
    mu:17,radius:8,scanRange:56,color:'#ff8b51',phenomenon:'长波热辐射',
    note:'星光映在珀沙星的盐层上。从不同角度望去，沙丘的长影时隐时现。'},
  {id:'amber',system:'cinder',group:'cinder',kind:'rock',name:'珀沙星',position:[-3091,588,-3441],
    mu:5,radius:8,scanRange:45,color:'#ffc275',axis:[.18,1,-.26],lightFrom:'cinder',
    phenomenon:'风蚀地貌与盐晶沉积',note:'从琥珀色沙丘越过风蚀长壁，在低处寻找一片发亮的盐地。'},
  {id:'frost',system:'frost',group:'frost',kind:'star',name:'霜白星',position:[2600,450,3540],
    mu:20,radius:6.2,scanRange:54,color:'#9ecbff',phenomenon:'蓝白连续光谱',
    note:'冰原把短波星光反射回太空。逆光看去，冰脊的轮廓最清楚。'},
  {id:'prism',system:'frost',group:'frost',kind:'rogue',name:'晶潮星',position:[2808,423,3525],
    mu:4,radius:6.5,scanRange:41,color:'#b8a4ff',axis:[.32,1,.24],lightFrom:'frost',
    phenomenon:'六棱晶脊与深冰井',note:'冰原背后升起成排晶脊。减速越过脊线，在深井边缘测出冰面落差。'},
  {id:'gloam',system:'gloam',group:'gloam',kind:'star',name:'暮尘星',position:[4890,-569,-3457],
    mu:19,radius:7.4,scanRange:54,color:'#ffae89',phenomenon:'暗尘消光与红外再辐射',
    note:'尘埃吸收星光，转而发出红外辐射。穿过暗带，可以看清三颗行星彼此分离的轮廓。'},
  {id:'dune',system:'gloam',group:'gloam',kind:'rock',name:'岚砂星',position:[4910,-755,-3551],
    mu:5,radius:8,scanRange:45,color:'#e7a153',axis:[-.28,1,.11],lightFrom:'gloam',
    phenomenon:'沙暴与风蚀岩廊',note:'强风把富铁的沙粒吹过洼地，露出平行的岩脊。顺着沙垄驶入岩廊，观察风磨留下的条纹。'},
  {id:'caldera',system:'gloam',group:'gloam',kind:'rock',name:'焰脊星',position:[4989,-740,-3452],
    mu:5,radius:8,scanRange:45,color:'#fa7050',axis:[.31,1,.12],lightFrom:'gloam',
    phenomenon:'环形火口与柱状节理',note:'火山熔流冷却成漆黑的玻璃。跨过火口边缘，对比多孔浮岩和柱台上的致密岩层。'},
  {id:'brine',system:'gloam',group:'gloam',kind:'rogue',name:'雾海星',position:[4845,-751,-3425],
    mu:4,radius:6.5,scanRange:41,color:'#71e4ca',axis:[-.13,1,-.31],lightFrom:'gloam',
    phenomenon:'盐雾与退水阶地',note:'淡青色盐壳下仍有卤水。沿着一层层旧岸线驶向盐湖，在低地采集高浓度卤浆。'}
];
// Keep the authored catalogue and its ordering for historical layouts,
// instruments and surface surveys. The flight solver also sees the outer arms.
export function generateSector(seed){return createSector(seed,systems,galaxy)}
export const sector=generateSector();
export const flightSystems=Object.freeze([...systems,...sector.systems]);
// Keep the seeded 54-object catalogue byte-for-byte reproducible. These
// authored stops occupy fixed positions in the same inertial frame as their
// primaries. Their parent field expresses a relationship, not orbital motion.
export const satellites=Object.freeze([
  {id:'kiln',name:'玄烬',signal:'琥珀色微光',type:'岩质卫星',system:'gx01',parent:'gx01a',kind:'rock',
    position:[7026,791,-1535],axis:[.24,1,-.41],radius:5,mu:2.6,scanRange:39,color:'#ffad73',
    phenomenon:'环形洼地和放射纹',note:'弧形高地围住一片平滑洼地。沿浅色条纹向外走，观察熔融物和岩屑的位置。'},
  {id:'rime',name:'镜隙',signal:'冰蓝色微光',type:'冰卫星',system:'gx02',parent:'gx02a',kind:'rogue',
    position:[-782,-1500,7100],axis:[-.37,1,.22],radius:4.5,mu:2,scanRange:38,color:'#94eaff',
    phenomenon:'冰裂谷与褶皱脊',note:'蓝色裂谷旁有一排明亮冰脊。对照谷底、脊顶和远处的平冰，寻找冰层受力的痕迹。'},
  {id:'shoal',name:'砾舟',signal:'灰褐色微光',type:'碎石堆小天体',system:'gx03',parent:'gx03a',kind:'rock',
    position:[-5572,-566,-4346],axis:[.61,1,.33],radius:3.2,mu:1,scanRange:32,color:'#d2b899',
    phenomenon:'双丘与低地积尘',note:'两座低丘之间散布大小不一的碎块。坡脚和低洼处的颗粒会一样粗吗？'}
].map(b=>Object.freeze({...b,satellite:true,group:b.id,lightFrom:b.system,
  axis:Object.freeze(b.axis),position:Object.freeze(b.position)})));
export const flightGalaxy=Object.freeze([...galaxy,...sector.bodies,...satellites]);
export const localTargets=s=>s.planets.concat(satellites.filter(b=>b.system===s.id).map(b=>b.id));
export function systemAt(point){
  for(let i=1;i<flightSystems.length;i++){
    const p=flightSystems[i].position;
    if(Math.abs(point[0]-p[0])<=600&&Math.hypot(point[0]-p[0],point[1]-p[1],point[2]-p[2])<=600)return flightSystems[i];
  }
  return systems[0];
}

export const sceneryQuality = {
  high:{raySteps:120, rayStride:.118, nebulaSamples:24, streaks:1050, midfield:6100, wispSamples:7, cloudLayers:6},
  low:{raySteps:78, rayStride:.188, nebulaSamples:12, streaks:660, midfield:3650, wispSamples:4, cloudLayers:4},
};
