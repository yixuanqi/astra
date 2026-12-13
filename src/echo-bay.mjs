// Body-fixed survey frame for the lagoon on the morning terminator.
// The southern inlet lies along the standard descent from the launch site.
// Neither the ship nor the camera participates in the frame definition.
const R=10;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit=v=>{const len=Math.hypot(...v);return v.map(x=>x/len)};
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,v)=>{
  const t=Math.max(0,Math.min(1,(v-a)/(b-a)));
  return t*t*(3-2*t);
};
const inlet=unit([.36425,-.05691,.92956]);
export const bayRight=Object.freeze(unit([inlet[1],-inlet[0],0]));
const outward=cross(inlet,bayRight);
export const echoBayNormal=Object.freeze(inlet.map((n,i)=>n*Math.cos(.045)+outward[i]*Math.sin(.045)));
export const bayForward=Object.freeze(cross(echoBayNormal,bayRight));

export function bayNormal(x,y,out=[]) {
  const h=Math.sqrt(1-(x*x+y*y)/(R*R));
  for(let i=0;i<3;i++)out[i]=echoBayNormal[i]*h+(x*bayRight[i]+y*bayForward[i])/R;
  return out;
}

// All the locations use the same radius as the obstacles. The gaps between
// adjacent columns leave enough space for the return pilot's swept sphere.
// A single continuous overhead arch joins the two independent footings.
export const archCenter=Object.freeze(bayNormal(0,.65));
export const archSpan=.184;
const towers=[
  [-.422,-.729,.094],[-.676,-.496,.132],[-.793,-.184,.114],
  [-.757,.097,.098],[-.586,.366,.135],[-.378,.572,.075],
  [.429,.529,.103],[.655,.328,.123],[.789,.016,.097],
  [.716,-.298,.133],[.543,-.571,.092],[.317,-.728,.086],
  [.354,-.035,.061],[-.338,.056,.068],
];
export const bayReefs=Object.freeze([
  ...towers.map(([x,y,r],i)=>({normal:bayNormal(x,y),radius:r,kind:4,id:61001+i})),
  ...[-1,1].map((sign,i)=>({
    normal:archCenter.map((v,j)=>v*Math.sqrt(1-(archSpan/R)**2)+sign*bayRight[j]*archSpan/R),
    radius:.054,kind:2+i,id:61017,
  })),
].map(reef=>Object.freeze({...reef,normal:Object.freeze(reef.normal)})));

// Depth is in metres, speed in m/s. Positions use the game's navigation
// units. Open-water swells have no longitude seam or polar singularity.
export function bayReading(normal,out={}) {
  const x=R*dot(normal,bayRight),y=R*dot(normal,bayForward);
  const facing=Math.max(-1,Math.min(1,dot(normal,echoBayNormal)));
  const d=R*Math.acos(facing);
  const blend=1-smooth(.93,1.37,d);
  const p=R*normal[0],q=R*normal[1],z=R*normal[2];
  const tide=8.3*p+5.2*q-4.6*z+1.9*Math.sin(4.3*z+2.1*q);
  const hills=4.3*z-3.1*p+5.8*q+Math.sin(5.1*p);
  const openDepth=42+17*Math.sin(tide)+16*Math.cos(hills);
  const openFlow=.5+.47*Math.sin(tide+Math.sin(hills));
  const ledge=y-.067*Math.sin(x*8)-.035*Math.sin(x*18);
  const channel=y-.13-.058*Math.sin(8*x);
  const current=mix(openFlow,1-smooth(.014,.122,Math.abs(channel)),blend);
  const drop=smooth(.18,.38,ledge);
  const localDepth=12+38*drop+18*smooth(.6,.95,ledge)+1.8*Math.sin(14*x+8*y)+1.2*Math.cos(19*y);
  const depth=mix(openDepth,localDepth,blend);
  const flow=out.flow??(out.flow=[]);
  // Streamlines turn with the upwelling. Project onto the local tangent
  // plane, including at the rare antipodal alignment of the flow axis.
  const yaw=mix(.6*Math.cos(hills),.46*Math.cos(8*x)-.26*Math.sin(7*y),blend);
  for(let i=0;i<3;i++)flow[i]=bayRight[i]*Math.cos(yaw)+bayForward[i]*Math.sin(yaw);
  const radial=dot(flow,normal);
  for(let i=0;i<3;i++)flow[i]-=radial*normal[i];
  const length=Math.hypot(...flow);
  for(let i=0;i<3;i++)flow[i]=length>1e-9?flow[i]/length:echoBayNormal[i];
  out.depth=depth;
  out.current=current;
  out.speed=.31+1.76*current;
  out.distance=d;out.x=x;out.y=y;out.inBay=d<=1.08;
  out.label=!out.inBay?'外海':current>.55?'上涌流带':ledge>.74?'海沟口':
    Math.abs(x)<.24 && y>.54?'海蚀拱门':drop>.02 && drop<.98?'海床陡坎':drop>=.98?'水下岩架':'浅水泻湖';
  return out;
}
