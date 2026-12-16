import {frame,legacyRewards} from './workshop.mjs';

// The three low sites face their respective interstellar ports. The rim,
// ray, adjacent ice sheets and rubble saddle can all be reached by driving.
const kilnPort=[-12,44,-39],rimePort=[6,-49,-40],shoalPort=[23,62,-4];
const facing=(offset,radius)=>frame(offset.map(x=>-x),radius);
export const impact=facing(kilnPort,5),ejecta=impact.offset(2.6,0);
export const crack=facing(rimePort,4.5),suture=frame(crack.offset(2.26,.08),4.5),sheet=crack.offset(-2.33,-.26);
export const hollowDust=facing(shoalPort,3.2);
export const talus=frame(hollowDust.offset(-1.92,.12),3.2),saddle=frame(hollowDust.offset(2.11,.15),3.2);

const goldPort=[76,-20,-12];
export const goldPlain=facing(goldPort,4);
export const goldCanyon=frame(goldPlain.offset(2.15,.15),4);
export const goldDust=frame(goldPlain.offset(-2.15,-.16),4);

const diamondPort=[-5,60,54];
export const grove=facing(diamondPort,4);
export const mist=frame(grove.offset(2.15,.15),4);
export const steps=frame(grove.offset(-2.15,-.16),4);

export const definitions=[
  {
    serial:'019',profile:'kiln',rewards:legacyRewards,
    body:{id:'kiln',name:'玄烬',signal:'琥珀色微光',type:'岩质卫星',system:'gx01',parent:'gx01a',kind:'rock',
      offset:kilnPort,axis:[.24,1,-.41],radius:5,mu:2.6,scanRange:39,color:'#ffad73',
      phenomenon:'环形洼地和放射纹',note:'弧形高地围住一片平滑洼地。沿浅色条纹向外走，观察熔融物和岩屑的位置。'},
    regions:[
      {kind:0,name:'岩壳基底',
        sample:'基岩碎片',detail:'岩屑的断口呈浅灰色。',
        guide:'测高基准位于这片岩层下方。'},
      {kind:1,name:'斑岩台地',
        sample:'斑晶碎粒',detail:'细粒基质里嵌着几颗棱角分明的亮晶。',
        guide:'旧岩面上的起伏与主坑外的放射纹方向不同。'},
      {kind:2,name:'熔镜洼',normal:impact.center,resource:'黑色玻璃',
        sample:'玻璃微珠',detail:'黑亮的小珠之间黏着薄片，在光下呈褐色。',
        guide:'洼地中央像一片发暗的镜面。横切低地，看两端的陡坡是否等高。'},
      {kind:3,name:'碎冠环',normal:impact.offset(-1.25,0),resource:'焊结角砾',
        sample:'焊结岩片',detail:'浅色碎块边缘有一圈玻璃质薄膜，几块碎片被黏在一起。',
        guide:'弧形坑缘在一侧出现缺口。沿环顶测量，再转向坑心比较高差。'},
      {kind:4,name:'星芒坡',normal:ejecta,resource:'浅色岩屑',
        sample:'棱角岩屑',detail:'浅色碎屑间只有零星暗色小珠。沿着放射纹向坑心复查。',
        guide:'明暗相间的纹路从坑缘向外散开。横穿它们可测到相邻条带的起伏。'}
    ]
  },
  {
    serial:'020',profile:'rime',rewards:legacyRewards,
    body:{id:'rime',name:'镜隙',signal:'冰蓝色微光',type:'冰卫星',system:'gx02',parent:'gx02a',kind:'rogue',
      offset:rimePort,axis:[-.37,1,.22],radius:4.5,mu:2,scanRange:38,color:'#94eaff',
      phenomenon:'冰裂谷与褶皱脊',note:'蓝色裂谷旁有一排明亮冰脊。对照谷底、脊顶和远处的平冰，寻找冰层受力的痕迹。'},
    regions:[
      {kind:0,name:'冰盖基底',
        sample:'冰尘',detail:'细小的冰粒黏在取样器上。',
        guide:'测高基准位于冰盖下方。'},
      {kind:1,name:'断片冰原',
        sample:'薄冰块',detail:'多边形冰板之间覆着一层细霜。',
        guide:'细纹横穿薄冰，顺着暗缝可以看到冰板边缘。'},
      {kind:2,name:'断蓝谷',normal:crack.center,resource:'裂壁霜晶',
        sample:'针霜',detail:'霜针沾在新鲜的蓝色断口上，冰中只有几道细纹。',
        guide:'谷底沿纵向微微弯曲。横切暗蓝的低处，可以同时测到两侧冰壁。'},
      {kind:3,name:'合拢脊',normal:suture.center,resource:'揉皱冰片',
        sample:'叠纹冰片',detail:'窄窄的灰线弯回冰层中，断面上能数出密集的条带。',
        guide:'横穿隆起的白脊，可以看到两级折坡。数一数这里和邻近平冰的纹层。'},
      {kind:4,name:'平光原',normal:sheet,resource:'透明层冰',
        sample:'透光冰屑',detail:'透过平直的冰片，能看到间距相近的浅色纹层。',
        guide:'平冰外围略高。这里的纹层几乎笔直，可以与裂谷和隆脊的冰样比较。'}
    ]
  },
  {
    serial:'021',profile:'shoal',rewards:legacyRewards,
    body:{id:'shoal',name:'砾舟',signal:'灰褐色微光',type:'碎石堆小天体',system:'gx03',parent:'gx03a',kind:'rock',
      offset:shoalPort,axis:[.61,1,.33],radius:3.2,mu:1,scanRange:32,color:'#d2b899',
      phenomenon:'双丘与低地积尘',note:'两座低丘之间散布大小不一的碎块。坡脚和低洼处的颗粒会一样粗吗？'},
    regions:[
      {kind:0,name:'碎岩基底',
        sample:'基岩粉',detail:'少量粉末夹在裸露岩块之间。',
        guide:'高度从参考球面起算。'},
      {kind:1,name:'粗砾地',
        sample:'杂色碎石',detail:'灰白与褐色的碎块紧挨在一起。',
        guide:'散布的碎块大小不一，经过车轮时能感觉到阻力变化。'},
      {kind:2,name:'聚砂坳',normal:hollowDust.center,resource:'暗色细粉',
        sample:'浮尘',detail:'黑色粉末均匀铺在洼底，轻触就会扬起。',
        guide:'低处积着薄薄的暗色粉末。向坡上行驶一段再取样，比较颗粒大小。'},
      {kind:3,name:'滚石岸',normal:talus.center,resource:'棱角砾',
        sample:'粗砾',detail:'筛网上留下缺角的粗粒，细末很少。',
        guide:'较大的棱角岩块露在高处，朝低地延伸的坡面有两级台阶。'},
      {kind:4,name:'双丘鞍',normal:saddle.center,resource:'混粒团块',
        sample:'混合砂',detail:'碎块大小不一，缝隙里塞着较细的颗粒。',
        guide:'两座碎石丘之间有一条窄鞍。朝两峰和垂直方向各测一次，比较剖面弯向。'}
    ]
  },
  {
    serial:'022',profile:'gold',rewards:{scan:4,land:8,sample:0,pair:0,experiment:8},
    body:{id:'gold',name:'金曜星',signal:'一闪即逝的金色反光',type:'金属光泽天体',system:'gx04',parent:'gx04a',kind:'rock',
      offset:goldPort,axis:[-.21,1,.32],radius:4,mu:5.4,scanRange:39,color:'#ffcb59',
      phenomenon:'狭长的金色高光',note:'转过一个角度，明亮的平原就隐入暗面。峡谷里还有细小的闪光，暗色的海面却由细粉堆成。'},
    regions:[
      {kind:0,name:'暗纹基底',sample:'乌色薄屑',detail:'片状断口里夹着细亮的线。',guide:'凹处反照微弱，露头上有连续亮纹。'},
      {kind:1,name:'褶皱高地',sample:'折叠薄片',detail:'薄片沿褶皱卷曲，两面反光不同。',guide:'沿着褶皱行驶，留意高光方向。'},
      {kind:2,name:'镜金原',normal:goldPlain.center,resource:'镜面薄片',sample:'平滑亮片',
        detail:'同一片样本，稍一倾斜就由明亮变暗。',guide:'横穿平原测量起伏，带回平滑的表层，用不同角度观察反光。'},
      {kind:3,name:'晶簇峡谷',normal:goldCanyon.center,resource:'多面晶块',sample:'断面晶粒',
        detail:'断面与外表都有金色光点，晶面方向各不相同。',guide:'沿断面采样，比较晶面与平原的亮纹。'},
      {kind:4,name:'金尘海',normal:goldDust.center,resource:'暗金细粉',sample:'暗色粉粒',
        detail:'粉粒摊开后发暗，压紧后隐约泛出金色。',guide:'对照车辙与周围细粉，试着沿垂直尘脊的方向取一条剖面。'}
    ]
  },
  {
    serial:'023',profile:'diamond',rewards:{scan:4,land:8,sample:0,pair:0,experiment:8},
    body:{id:'diamond',name:'钻石星',signal:'错开的蓝紫光带',type:'晶质天体',system:'gx05',parent:'gx05a',kind:'rock',
      offset:diamondPort,axis:[.96,1,.33],radius:4,mu:3.1,scanRange:39,color:'#99edff',
      phenomenon:'随视角错开的光带',note:'绕过高耸的棱柱，蓝紫亮纹错开了。山谷里只有朦胧白光，另一侧的崖壁却映出整齐的双线。'},
    regions:[
      {kind:0,name:'深色基底',sample:'深灰岩屑',detail:'断口深灰，边缘散着细小亮点。',guide:'沿着亮纹寻找露出地表的晶体。'},
      {kind:1,name:'晶脉高原',sample:'脉状晶粒',detail:'青紫的薄层沿着晶粒的一面延伸。',guide:'转动车头，对照暗色基岩与浅色脉纹。'},
      {kind:2,name:'棱镜林',normal:grove.center,resource:'透明长晶',sample:'透光棱柱',
        detail:'隔着棱柱看样本盒的刻线，线条在边缘错开了。',guide:'绕到柱林侧面，看彩色细线怎样穿过晶面。带回透光部分，转个角度再看。'},
      {kind:3,name:'雾晶谷',normal:mist.center,resource:'雾状晶砂',sample:'乳白碎晶',
        detail:'光点在细碎颗粒间散成一团，中心依稀可见。',guide:'从谷底横切两侧高坡。试试最亮的碎晶能否透出清晰的线条。'},
      {kind:4,name:'解理崖',normal:steps.center,resource:'层状晶板',sample:'平行薄片',
        detail:'薄片的两面几乎平行。刻线透过薄片后向一侧平移。',guide:'沿崖壁的平行条带找新鲜断面。换一个角度，比较薄片和棱柱内的光路。'}
    ]
  },
];
