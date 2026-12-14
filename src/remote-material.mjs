// The displaced mesh and the underlying sphere share this material. Sample
// in body coordinates, including on the night side and across cube edges.
export const gloamMaterial=id=>id==='dune'?1:id==='caldera'?2:id==='brine'?3:0;

export const remoteLand=/* glsl */ `
  uniform int uGloam;
  vec3 remoteSurface(vec3 p,vec3 n,vec3 face,vec4 region,float range,float limb) {
    float px=max(length(dFdx(p)),length(dFdy(p)));
    float h=length(p)-uRadius;
    float grade=smoothstep(.007,.14,1.-dot(face,n));
    float daylight=smoothstep(-.29,.34,dot(n,uSun));
    float diffuse=max(0.,dot(face,uSun));
    float halfLight=clamp(dot(face,uSun)-dot(n,uSun),-.37,.37);
    float nearField=1.-smoothstep(.013,.064,px);
    float tint=filaments(n*5.3+field(n*9.9)*1.3);
    float shape=mix(.5,filaments(p*.95+2.6*tint),1.-smoothstep(.12,.59,px));
    float fine=mix(.5,filaments(19.*p),nearField);
    float dust=mix(.5,field(385.*p),1.-smoothstep(.0008,.0029,px));
    float specular=max(0.,dot(reflect(normalize(vRay),face),uSun));
    float glints=smoothstep(.73,.95,dust);
    float grain=.91+.18*fine+.29*(dust-.5);
    float fresnel=pow(limb,3.);
    vec3 haze,c;
    if(uGloam==1){
      // Eroded iron-rich outcrops standing above aeolian streaks. Reuse
      // the large relief phase at orbital distances and track the crests.
      float phase=dot(n,vec3(19.,-7.,4.))+.68*sin(8.*n.y-4.*n.z);
      float lee=sin(phase+.29*cos(phase));
      float stripe=dot(p,vec3(1.,-.36,.22))+.07*shape+.026*fine;
      float veins=sin(35.*stripe+3.*shape)*(1.-smoothstep(.031,.12,px));
      float sandwaves=sin(308.*stripe+3.5*fine)*(1.-smoothstep(.001,.009,px));
      float pigment=clamp(.55*shape+.45*tint+.26*lee+.094*veins+.081*sandwaves,0.,1.);
      vec3 sand=mix(vec3(.29,.033,.031),vec3(1.,.45,.20),pigment);
      float band=.5+.5*sin(71.*h+3.3*fine+.45*veins);
      vec3 ledge=mix(vec3(.105,.031,.065),vec3(.72,.218,.111),band*.58+.42*shape);
      sand=mix(sand,vec3(.77,.264,.171),region.z*.69);
      c=mix(sand,ledge,max(grade,region.w*.86));
      c*=grain*(vec3(.23,.16,.21)+daylight*vec3(.31,.24,.23)+
        vec3(.89,.73,.53)*diffuse+.33*halfLight);
      c+=vec3(1.,.54,.27)*(glints*.19*daylight+.51*fresnel);
      haze=mix(vec3(.151,.044,.103),vec3(.91,.369,.198),daylight);
    }else if(uGloam==2){
      // The two flows stay registered to the actual channels of the
      // collision field. Fine branching fades before reaching pixel size.
      float a=sin(dot(n,vec3(9.,14.,-11.))+.96*sin(8.*n.x+3.*n.z));
      float b=cos(dot(n,vec3(7.,5.,16.))+sin(8.*n.y));
      float fault=min(abs(a),abs(b));
      float vein=abs(fault+.068*(fine-.5));
      float hot=1.-smoothstep(.012,.055+.12*px,vein);
      float rim=1.-smoothstep(.016,.19+.25*px,fault);
      // Fissures in cooled glass have a narrow incandescent centre, a
      // wider red fringe and an irregular crust. Fade each at its own
      // footprint so distant planes do not shimmer or turn uniformly red.
      float crack=abs(fine-.51);
      float thread=(1.-smoothstep(.004,.025,crack))*(1.-smoothstep(.002,.014,px));
      float core=(1.-smoothstep(.001,.008,crack))*(1.-smoothstep(.0006,.004,px));
      float bank=(1.-smoothstep(.011,.074,crack))*nearField;
      float heat=(.25+.75*smoothstep(.30,.63,shape+.17*(dust-.5)))*(1.-.85*region.w);
      float ring=region.z*(1.-smoothstep(.09,.23,h));
      float glow=max(.84*ring,(hot+.22*rim)*(.5+.5*shape))*(1.-region.w);
      glow+=heat*(.47*thread+.43*core)+thread*(.37*rim+.16*ring);
      vec3 ash=mix(vec3(.035,.026,.052),vec3(.221,.157,.196),shape+.23*fine);
      c=ash*grain*(.41+.34*daylight+.97*diffuse+.27*halfLight);
      c+=vec3(.138,.079,.121)*max(region.w,grade)+vec3(.58,.39,.65)*.48*pow(specular,42.);
      c+=vec3(.23,.016,.004)*bank*heat;
      c+=vec3(1.,.072,.005)*(.63*rim+.36*ring+2.4*glow);
      c+=vec3(1.,.50,.096)*glow*glow*1.87;
      c+=vec3(.96,.183,.067)*fresnel*(.067+.36*daylight);
      haze=mix(vec3(.104,.012,.037),vec3(.42,.141,.192),daylight);
    }else if(uGloam==3){
      // Blue pools beneath thin translucent crust. The three terraces
      // catch chalk-white deposits and thin glints at grazing incidence.
      float pool=1.-smoothstep(.03,.16,h);
      float level=mix(1.-smoothstep(.32,.63,tint),pool,1.-smoothstep(17.,31.,range/uRadius));
      float frostLine=abs(fine+.28*shape+.09*(dust-.5)-.64);
      float salt=1.-smoothstep(.004,.035+.33*px,frostLine);
      vec3 brine=mix(vec3(.008,.145,.196),vec3(.033,.61,.54),shape+.17*dust);
      vec3 chalk=mix(vec3(.178,.518,.516),vec3(.80,.97,.839),clamp(tint+.41*grade+.16*salt,0.,1.));
      c=mix(chalk,brine,max(level,.92*region.w));
      c+=vec3(.51,.89,.84)*salt*nearField*(.3+.28*region.z);
      c*=grain*(vec3(.13,.24,.31)+.39*daylight+.71*diffuse+.32*halfLight);
      c+=vec3(.51,1.,.93)*(.48*fresnel+.92*pow(specular,75.)+.38*glints);
      c+=vec3(.006,.143,.154)*level;
      haze=mix(vec3(.024,.136,.17),vec3(.49,.86,.76),daylight);
    }else if(uRock){
      // Slip faces run transverse to a fixed wind direction. Successively
      // remove unresolved frequency bands before their crests alias.
      float flow=dot(p,vec3(.76,.35,-.55))+shape*.37+.20*sin(2.1*p.z+1.7*p.y);
      float dunes=sin(flow*12.+2.8*tint);
      float sands=.6*tint+.4*shape+.1*dunes*(1.-smoothstep(.10,.24,px));
      float ripple=sin(282.*flow+7.4*fine)*smoothstep(.27,.68,shape+.10);
      ripple*=1.-smoothstep(.001,.009,px);
      float layer=sin(114.*h+3.1*fine+shape*6.);
      vec3 strata=mix(vec3(.26,.052,.034),vec3(.80,.28,.062),.45+.35*layer+.20*fine);
      vec3 dune=mix(vec3(.45,.111,.029),vec3(1.,.61,.18),smoothstep(.22,.84,sands));
      dune+=vec3(.074,.041,.017)*(ripple+sin(flow*73.+fine)*nearField);
      c=mix(dune,strata,.67*max(grade,region.z));
      float crust=max(region.w,smoothstep(.64,.79,.64*tint+.36*shape)*(1.-grade));
      float cracks=1.-smoothstep(.0,.029+.39*px,abs(fine-.51));
      vec3 salt=mix(vec3(.51,.50,.37),vec3(.96,.91,.74),shape+.22*dust);
      salt*=1.-.36*cracks*nearField;
      c=mix(c,salt,crust*(1.-.64*grade));
      c*=grain*(vec3(.106,.067,.091)+daylight*vec3(.35,.29,.28)
        +vec3(.89,.73,.56)*diffuse+.28*halfLight);
      c+=vec3(.96,.61,.22)*glints*(.04+.23*diffuse);
      c+=vec3(1.,.78,.45)*pow(specular,88.)*crust*.48;
      c+=vec3(1.,.37,.09)*fresnel*(.057+.49*daylight);
      haze=mix(vec3(.117,.031,.07),vec3(1.,.49,.159),daylight);
    }else{
      // Dark, fractured glass in the basins. Raised ribs catch lavender
      // light on the windward side and scatter cyan along their edges.
      float seam=abs(.65*tint+.35*shape+.046*(fine-.5)-.45);
      float lead=(1.-smoothstep(.002,.028+.08*px,seam))*(1.-smoothstep(.12,.36,px));
      float speck=1.-smoothstep(.003,.035+.23*px,abs(fine+.03*dust-.52));
      float well=region.w*(1.-smoothstep(.075,.22,h));
      float light=smoothstep(.21,.76,shape*.47+tint*.53+.21*h);
      vec3 ice=mix(vec3(.022,.012,.113),vec3(.21,.076,.46),light);
      vec3 rind=mix(vec3(.116,.38,.71),vec3(.69,.82,.98),fine);
      ice=mix(ice,rind,.73*max(grade,smoothstep(.18,.36,h))+.13*region.y);
      ice=mix(ice,vec3(.026,.061,.189),well);
      c=ice*grain*(.21+.40*daylight+.76*diffuse+.36*halfLight);
      vec3 radiance=mix(vec3(.16,.94,.89),vec3(.66,.14,1.),smoothstep(.41,.55,tint));
      c+=radiance*((.15+.41*light)*lead+.078*speck*nearField+.20*well);
      c+=vec3(.20,.73,.91)*(region.z*.41*grade+(.16+.41*daylight)*fresnel);
      c+=vec3(.51,.86,1.)*(.36*glints+.75*pow(specular,96.));
      haze=mix(vec3(.04,.053,.19),vec3(.38,.27,.72),daylight);
    }
    float air=(1.-exp(-.61*range))*(1.-smoothstep(3.,15.,range))*(.2+.53*limb);
    if(uGloam==1||uGloam==3)air=min(.87,air*1.22);
    return compress(mix(max(c,vec3(.001)),haze,air))*uDetail.x;
  }
`;

export const remoteSky=/* glsl */ `
  uniform float uWeatherTime;
  uniform int uGloam;
  vec4 remoteAtmosphere(vec3 ray,vec3 up,float day,float height,float local){
    float h=max(0.,dot(ray,up));
    float sun=max(0.,dot(ray,uSun));
    float horizon=exp(-4.3*h);
    float rim=exp(-52.*height);
    vec3 halo,air;
    float opacity;
    if(uGloam==1){
      halo=mix(vec3(.77,.108,.068),vec3(1.,.482,.207),rim);
      vec3 gust=vec3(ray.x*4.,ray.y*7.,ray.z*4.)+vec3(.073,.012,.022)*uWeatherTime;
      float wind=filaments(gust);
      float curl=filaments(gust*4.7+2.8*wind);
      float storm=smoothstep(.18,.42,wind+.21*curl-h);
      float bank=smoothstep(.27,.78,curl+.17*wind)*storm;
      air=mix(vec3(.112,.043,.179),vec3(.409,.107,.157),day);
      air=mix(air,vec3(.96,.33,.10)*(.37+.63*day),.61*horizon+.39*storm);
      air+=vec3(1.,.48,.22)*(.43*bank+(.27+.51*day)*pow(sun,19.));
      opacity=.49+.42*storm+.057*bank;
    }else if(uGloam==2){
      halo=mix(vec3(.58,.046,.162),vec3(1.,.207,.05),rim);
      vec3 plume=ray*vec3(9.,3.,9.)+vec3(.011,-.047,.012)*uWeatherTime;
      float ash=filaments(plume+field(plume*.75));
      float smoke=smoothstep(.28,.73,ash)*exp(-1.5*h);
      air=mix(vec3(.067,.019,.102),vec3(.46,.047,.055),horizon);
      air+=vec3(.93,.124,.033)*horizon*(.53+.61*ash);
      air+=vec3(.79,.293,.161)*(.64*pow(sun,22.)+.21*day);
      air=mix(air,vec3(.138,.082,.131),.71*smoke);
      opacity=.34+.31*horizon+.30*smoke;
    }else if(uGloam==3){
      halo=mix(vec3(.035,.328,.44),vec3(.42,1.,.82),rim);
      vec3 fog=ray*vec3(5.,12.,5.)+.017*uWeatherTime;
      float sea=filaments(fog+field(fog*.72));
      float mist=exp(-3.6*h)*(.54+.46*smoothstep(.28,.65,sea));
      air=mix(vec3(.011,.088,.168),vec3(.046,.271,.313),day);
      air=mix(air,vec3(.39,.81,.72),mist);
      air+=vec3(.53,.97,.76)*(.32*pow(sun,26.)+.22*sea*mist);
      opacity=.39+.54*mist;
    }else if(uRock){
      halo=mix(vec3(1.,.139,.037),vec3(1.,.715,.23),rim);
      vec3 dust=ray*vec3(8.,13.,8.)+vec3(.021,0.,.004)*uWeatherTime;
      float wind=filaments(dust+.47*field(dust*.47));
      float shelf=exp(-36.*abs(h-.099-.073*(wind-.5)));
      vec3 sunset=mix(vec3(.103,.023,.12),vec3(.93,.192,.034),horizon);
      vec3 daySky=mix(vec3(.069,.108,.29),vec3(1.,.532,.173),horizon);
      air=mix(sunset,daySky,day);
      air+=vec3(1.,.44,.14)*(.69*pow(sun,24.)+.31*wind*horizon+.27*shelf);
      opacity=.55+.33*horizon+.067*wind;
    }else{
      halo=mix(vec3(.48,.112,1.),vec3(.19,.95,1.),rim);
      // Intersect a fixed atmospheric shell to preserve curtain parallax.
      float r=uRadius+.69;
      float a=dot(uEye,ray);
      float t=sqrt(max(0.,a*a-dot(uEye,uEye)+r*r))-a;
      vec3 q=normalize(uEye+ray*max(.001,t));
      float phase=dot(q,uAxis)*19.+.7*sin(3.4*q.x+.12*uWeatherTime);
      float silk=filaments(q*7.+.013*uWeatherTime);
      float threads=filaments(q*103.+.071*uWeatherTime);
      float band=abs(sin(phase+.74*(silk-.5)));
      float folds=exp(-4.*band)*(.22+1.2*threads);
      air=mix(vec3(.033,.012,.132),vec3(.36,.19,.66),horizon);
      air+=mix(vec3(.062,.72,.88),vec3(.67,.16,.98),band)*folds;
      air+=vec3(.36,.72,1.)*.47*pow(sun,34.);
      opacity=.23+.39*horizon+.33*folds;
    }
    return vec4(mix(halo,compress(air),local),opacity*local);
  }
`;
