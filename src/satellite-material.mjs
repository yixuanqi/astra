import {workshop} from './catalog.mjs';
// The same body-fixed chart is used by the analytic disc and the displaced
// ground. Directions are taken from the physical sites at mesh creation.
export const satelliteMaterial=id=>workshop.get(id)?.material??0;
export const satelliteLand=/* glsl */ `
  uniform int uSatellite;
  uniform vec3 uPrimary, uPrimaryColor, uSite2, uSite3, uSite4;

  vec2 localFrame(vec3 n, vec3 origin) {
    vec3 east=normalize(vec3(-origin.z,0.,origin.x));
    return uRadius*vec2(dot(n,east),dot(n,cross(east,origin)));
  }

  vec3 remoteSurface(vec3 p,vec3 n,vec3 face,vec4 region,float range,float limb){
    float px=max(length(dFdx(p)),length(dFdy(p)));
    float broad=filaments(n*4.6+1.7*field(n*8.));
    float detail=1.-smoothstep(.013,.079,px);
    float fine=mix(.5,filaments(17.*p),detail);
    float grains=1.-smoothstep(.001,.005,px);
    float dust=mix(.5,field(314.*p),grains);
    float fleck=smoothstep(.71,.93,dust);
    float h=length(p)-uRadius;
    float day=smoothstep(-.21,.23,dot(n,uSun));
    float steep=smoothstep(.004,.137,1.-dot(face,n));
    float diffuse=max(0.,dot(face,uSun));
    float glint=max(0.,dot(reflect(normalize(vRay),face),uSun));
    // Nightsides receive the gas giant's reflected light. A second, soft
    // directional term reveals local relief in shadow without a luminous sky.
    float bounce=.5*max(0.,dot(face,uPrimary));
    float edge=clamp(dot(face-n,normalize(vec3(.62,.38,-.71))),-.33,.35);
    vec3 light=vec3(.215+.22*day+.83*diffuse+.31*edge)+uPrimaryColor*bounce;
    vec3 c;

    if(uSatellite==1){
      // Sixteen rays radiate from the dark melt hollow. Use the same
      // azimuth, measured along east/north, as the raised ejecta ridges.
      float d=uRadius*length(n-uSite2);
      vec2 uv=localFrame(n,uSite2);
      float a=atan(uv.y,uv.x+.00001);
      float ray=.5+.5*cos(16.*a+.35*sin(2.*d));
      float flake=filaments(3.7*p+2.*broad);
      float crust=clamp(.42*broad+.46*flake+.16*fine,0.,1.);
      float fan=smoothstep(1.59,2.12,d)*(1.-smoothstep(2.8,3.7,d));
      float streak=pow(ray,4.)*(.63+.58*flake)*fan;
      float gap=smoothstep(.52,1.01,uv.y)*(1.-smoothstep(.24,.81,abs(uv.x-.19)));
      float rim=(1.-.81*gap)*(1.-smoothstep(.084,.39,abs(d-1.26+.15*(flake-.5))));
      float basin=1.-smoothstep(.61,.99,d+.18*(crust-.5));
      vec3 rock=mix(vec3(.042,.022,.035),vec3(.69,.188,.068),smoothstep(.29,.75,crust));
      vec3 rust=mix(vec3(.52,.156,.053),vec3(.98,.64,.31),crust);
      c=mix(rock,rust,clamp(.89*streak+rim*(.36+.47*flake)+.16*region.z,0.,1.));
      float crack=abs(fine-.503+.083*(dust-.5));
      float seam=(1.-smoothstep(.002,.033,crack))*detail;
      vec3 glass=mix(vec3(.014,.019,.037),vec3(.17,.102,.125),smoothstep(.28,.81,flake));
      glass+=vec3(.37,.147,.059)*seam;
      c=mix(c,glass,basin);
      c*=light*(.79+.37*fine+.44*(dust-.5)-.19*steep);
      c+=vec3(.82,.57,.48)*(.16*fleck+pow(glint,74.)*basin+.09*limb*basin);
    }else if(uSatellite==2){
      // Along-strike fissures travel north, with a second, buckled ice bank
      // beside them. The third site retains a low, translucent sheet.
      vec2 trough=localFrame(n,uSite2),bank=localFrame(n,uSite3);
      float valley=abs(trough.x-.10*sin(2.4*trough.y));
      float fold=abs(bank.x-.08*sin(3.2*bank.y));
      float inset=1.-smoothstep(.86,1.86,uRadius*length(n-uSite2));
      float ridge=1.-smoothstep(.79,1.69,uRadius*length(n-uSite3));
      float plain=1.-smoothstep(.53,1.58,uRadius*length(n-uSite4));
      float crack=(1.-smoothstep(.11,.42,valley))*inset;
      float lip=(1.-smoothstep(.18,.53,fold))*ridge;
      float joints=abs(filaments(4.3*p+1.6*broad)-.51+.064*(fine-.5));
      float jointsMix=(1.-smoothstep(.006,.042+px*.14,joints))*(1.-smoothstep(.048,.21,px));
      float vein=abs(fine+.053*(dust-.5)-.51);
      float split=(1.-smoothstep(.001,.017,vein))*detail;
      vec3 frost=mix(vec3(.077,.29,.59),vec3(.72,.94,.99),smoothstep(.26,.72,broad+.085*fine));
      vec3 blue=mix(vec3(.003,.015,.076),vec3(.012,.15,.39),fine);
      c=mix(frost,blue,clamp(.19*jointsMix+.43*steep+.98*crack,0.,1.));
      c=mix(c,vec3(.74,.93,1.),lip*(.86+.11*fine));
      c=mix(c,vec3(.061,.53,.66)*(.74+.38*broad),plain*.84);
      c*=light*(.77+.42*fine+.17*(dust-.5));
      float filigree=.56*split+.37*fleck+.17*jointsMix;
      c+=vec3(.46,.85,1.)*(filigree+.69*pow(glint,51.)+.1*pow(limb,3.));
      c+=vec3(.008,.042,.088)*crack;
    }else if(uSatellite==5){
      // The white deposit settles between the two banks. Parallel traces
      // follow the exact cleavage steps, even on the distant analytic disc.
      vec2 valley=localFrame(n,uSite3),shelf=localFrame(n,uSite4);
      float grove=1.-smoothstep(.8,1.48,uRadius*length(n-uSite2));
      float mist=1.-smoothstep(.79,1.49,uRadius*length(n-uSite3));
      float cliff=1.-smoothstep(.81,1.52,uRadius*length(n-uSite4));
      float across=shelf.x+.17*shelf.y;
      float rim=1.-smoothstep(.07,.18,abs(abs(across)-.54));
      float drift=abs(valley.x+.054*sin(5.*valley.y));
      float snow=mist*(1.-.72*smoothstep(.26,.98,drift));
      // Two families of facets, split into smaller angular planes. Use
      // object-fixed directions so the markings stay in place when moving.
      vec3 grid=vec3(dot(p,vec3(.47,.36,-.22)),dot(p,vec3(.29,-.48,.33)),dot(p,vec3(-.23,.29,.47)));
      // Bend and interrupt the repeated planes at fault lines.
      grid+=vec3(.12,-.08,.09)*(broad-.5)+vec3(.06,.12,-.05)*sin(3.4*grid.zyx);
      vec3 facet=abs(fract(grid)-.5);
      float ridge=max(facet.x,max(facet.y,facet.z));
      float plane=field(2.9*p+.25*broad);
      float chip=field(34.*p+fine*.3);
      float vein=1.-smoothstep(.012,.028+px*.23,abs(ridge-.444));
      float faceA=smoothstep(-.01,.01,facet.x-facet.z);
      float faceB=smoothstep(.46,.53,chip+.31*(fine-.5));
      vec3 rock=mix(vec3(.014,.016,.084),vec3(.135,.114,.465),.56*faceA+.37*broad);
      rock=mix(rock,vec3(.012,.32,.47),grove*(.63+.33*faceA));
      rock=mix(rock,vec3(.20,.060,.38),cliff*.68);
      rock*=.51+.48*plane+.25*smoothstep(.1,.4,facet.y)+.46*detail*(fine-.5);
      float cuts=abs(sin(across*143.+.42*fine));
      float striae=(1.-smoothstep(.05,.28,cuts))*(1.-smoothstep(.003,.013,px));
      rock+=vec3(.42,.45,.69)*cliff*(.48*rim+.35*striae);
      rock+=vec3(.07,.22,.38)*vein*(.08+.58*smoothstep(.29,.68,plane));
      // Small, intersecting fractures anchor the near field. Filter before
      // they become subpixel during the pull back to orbit.
      vec3 fissure=abs(fract(grid*vec3(9.,12.,16.)+.09*fine)-.5);
      float joint=max(fissure.x,max(fissure.y,fissure.z));
      float seam=(1.-smoothstep(.004,.023+px,abs(joint-.394)))*(1.-smoothstep(.001,.016,px));
      rock+=vec3(.10,.25,.41)*seam*(.07+.55*faceB+.24*plane);
      rock*=.84+.34*broad+.16*detail*(faceB-.5)+.27*(dust-.5)-.17*steep;
      c=mix(rock,vec3(.49,.52,.72)*(.69+.42*fine+.13*faceB*detail+.32*(dust-.5)),snow);
      c*=light;
      // Approximate internal strata at depth. An oblique view displaces
      // the trace along the transmitted ray. The rough valley diffuses it.
      vec3 ray=refract(normalize(vRay),face,1./2.42);
      float shift=dot(ray,vec3(-.67,.17,.72))/max(.36,-dot(ray,face));
      float trace=facet.x-facet.y+.067*shift;
      vec3 spectrum=1.-smoothstep(vec3(.002),vec3(.019+px*.22),abs(vec3(trace)-vec3(-.016,0.,.016)));
      c+=(1.-snow)*(.22+.78*day)*(.22*spectrum*(.16+.92*plane)+.25*fleck+vec3(.56,.84,1.)*(.18*limb+.67*pow(glint,82.)));
    }else if(uSatellite==4){
      // The mirror follows the actual hexagonal sill. Across it the grazing
      // image of the primary and the sharper sun move with the viewing ray.
      vec2 basin=abs(localFrame(n,uSite2)),cut=localFrame(n,uSite3),sea=localFrame(n,uSite4);
      float hex=max(basin.x,dot(basin,vec2(.5,.8660254)));
      float mirror=(1.-smoothstep(.43,1.02,hex))*smoothstep(.82,.95,dot(n,uSite2));
      float canyon=1.-smoothstep(.85,1.37,uRadius*length(n-uSite3));
      float powder=1.-smoothstep(.78,1.38,uRadius*length(n-uSite4));
      float wall=abs(cut.x+.056*sin(3.*cut.y));
      float fin=1.-smoothstep(.018,.125,abs(wall-.56));
      float roll=sea.x+.072*sin(4.*sea.y);
      float ripples=sin(94.*roll+4.*fine)*(1.-smoothstep(.009,.034,px));
      // Cut facets, then finer parallel scores. Fade the scores to their
      // mean as they shrink below a pixel instead of glittering in flight.
      float facet=field(3.6*p+1.3*broad);
      float fold=.5+.5*cos(8.*n.x-7.*n.z+1.8*sin(4.*n.y));
      float plate=smoothstep(.34,.68,facet+.20*(broad-.5)+.32*(fold-.5));
      float seam=(1.-smoothstep(.006,.041,abs(facet-.48)))*(1.-smoothstep(.04,.16,px));
      float score=(field(vec3(4.*p.x,15.*p.y,104.*p.z))-.5)*(1.-smoothstep(.002,.012,px));
      float polish=clamp(.27+.58*mirror+.25*canyon-.17*powder,0.,1.);
      vec3 alloy=mix(vec3(.101,.041,.009),vec3(.87,.45,.073),.12+.52*plate+.34*broad);
      alloy=mix(alloy,vec3(.38,.173,.034),mirror*(.89+.18*score));
      alloy*=1.-.36*seam*(1.-mirror)+canyon*(.62*fin-.26*steep);
      vec3 fines=mix(vec3(.045,.021,.008),vec3(.365,.156,.041),.67*broad+.33*fine);
      c=mix(alloy,fines*(.97+.095*ripples),powder);
      c*=light*(.91+(1.-mirror)*(.41*(fine-.5)+(.28+.54*powder)*(dust-.5))+.19*score*mirror);
      vec3 reflected=reflect(normalize(vRay),face);
      float sunImage=pow(glint,mix(16.,126.,polish*detail));
      // Fine grooves lengthen the reflected light across the grain.
      vec3 side=normalize(vec3(-uSite2.z,0.,uSite2.x));
      float streak=dot(reflected-uSun,side)+.043*score;
      float sheen=exp(-184.*streak*streak)*pow(glint,7.);
      float planetImage=max(0.,dot(reflected,uPrimary));
      float belt=sin(105.*reflected.y+2.*fine);
      float disc=smoothstep(.972,.995,planetImage)*(.91+.084*belt*detail);
      float horizon=pow(limb,3.);
      float metallic=polish*(.10+1.28*polish);
      c+=vec3(1.,.69,.29)*metallic*(.25*horizon+.65*sheen*day+.17*fleck);
      c+=vec3(1.,.86,.51)*metallic*(1.84*sunImage*day);
      c+=uPrimaryColor*vec3(1.,1.24,.98)*metallic*(.025+disc+.16*pow(planetImage,9.));
    }else{
      // Loose fines collect in the pocket. Broad, angular chips cover
      // the opposite shore, around two higher mounds flanking the saddle.
      float pocket=1.-smoothstep(.39,1.24,uRadius*length(n-uSite2));
      float shore=1.-smoothstep(.39,1.19,uRadius*length(n-uSite3));
      vec2 uv=localFrame(n,uSite4);
      float hills=length(vec2(abs(uv.x)-.87,uv.y));
      float crown=(1.-smoothstep(.08,.73,hills))*smoothstep(.44,.76,dot(n,uSite4));
      float chip=mix(.5,field(31.*p+filaments(4.*p)),detail);
      float flecks=smoothstep(.56,.79,chip)*detail;
      float matrix=clamp(.63*broad+.26*fine+.11*dust,0.,1.);
      float gravel=clamp(.39+.31*shore+.45*crown-.58*pocket+.23*(broad-.5),0.,1.);
      vec3 soot=mix(vec3(.041,.035,.044),vec3(.33,.245,.161),matrix);
      vec3 clast=mix(vec3(.19,.162,.097),vec3(.94,.81,.54),smoothstep(.25,.79,matrix+.3*flecks));
      c=mix(soot,clast,gravel);
      float beds=sin(94.*h+3.*fine+1.2*broad)*(1.-smoothstep(.025,.11,px));
      c*=light*(.97+.085*beds+.26*(dust-.5)+gravel*(.61*flecks+.58*(fine-.5)));
      c+=vec3(.55,.45,.28)*fleck*gravel*.39;
    }
    return compress(max(vec3(.001),c))*uDetail.x;
  }
`;
