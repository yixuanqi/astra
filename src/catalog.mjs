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

export const sceneryQuality = {
  high:{raySteps:120, rayStride:.118, nebulaSamples:24, streaks:1050, midfield:6100, wispSamples:7, cloudLayers:6},
  low:{raySteps:78, rayStride:.188, nebulaSamples:12, streaks:660, midfield:3650, wispSamples:4, cloudLayers:4},
};
