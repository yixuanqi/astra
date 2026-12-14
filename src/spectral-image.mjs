import {bodies} from './catalog.mjs';
import {reliefHeight,terrainSites,lagoonCenter} from './relief.mjs';
import {periods} from './deep-space.mjs';

// The inset uses a fixed survey frame for band comparison. The adjacent
// trace, unlike this simulation, follows the ship's current time and range.
const size=160;
const tau=Math.PI*2;
const {sin,cos,sqrt,exp}=Math;
const clamp=x=>Math.max(0,Math.min(1,x));
const spot=(x,y,w)=>exp(-(x*x+y*y)/(w*w));
const palettes={
  blue:[[6,18,60],[7,94,150],[31,211,201],[244,231,159],[43,121,94],[198,221,166]],
  drift:[[4,17,51],[19,65,123],[49,141,202],[146,215,241],[246,250,255]],
  veil:[[4,9,30],[34,34,88],[125,71,153],[238,131,161],[255,233,210]],
  gloam:[[1,5,19],[29,26,61],[75,45,82],[153,75,95],[246,157,109],[255,238,198]],
  ir:[[15,8,42],[61,23,109],[155,35,105],[236,79,53],[255,184,69],[255,254,211]],
  radio:[[5,13,37],[41,36,113],[123,84,215],[69,187,242],[142,248,217],[247,254,255]],
};

function survey(id){
  const ocean=id==='blue';
  const center=ocean?lagoonCenter:terrainSites.find(t=>t.id===id&&t.kind===3).normal;
  const [x,y,z]=center,h=Math.hypot(x,z);
  const r=bodies.find(b=>b.id===id).radius;
  const east=[-z/h,0,x/h],north=[-x*y/h,h,-z*y/h];
  const extent=ocean?2.67:1.81,normal=[];
  const field=new Float32Array(size*size);
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const u=((i+.5)*2/size-1)*extent,v=(1-(j+.5)*2/size)*extent;
    const along=sqrt(r*r-u*u-v*v);
    for(let k=0;k<3;k++)normal[k]=(along*center[k]+u*east[k]+v*north[k])/r;
    field[j*size+i]=reliefHeight(id,normal);
  }
  return field;
}

// Fit the star and its measured companions together in one tangent plane.
// The same angular scale applies to every planet, even on close approaches.
function thermalField(scans){
  const sources=[[0,0],...scans.map(s=>[s.angle*cos(s.orientation),-s.angle*sin(s.orientation)])];
  const xs=sources.map(p=>p[0]),ys=sources.map(p=>p[1]);
  const left=Math.min(...xs),top=Math.min(...ys);
  const w=Math.max(...xs)-left,h=Math.max(...ys)-top;
  const px=scans.length===1 ? .94/scans[0].angle : 1.36/Math.max(w,h);
  return sources.map(([x,y])=>[(x-left-w/2)*px,(y-top-h/2)*px]);
}

function render(ctx,id,band,field,scans){
  const img=ctx.createImageData(size,size),data=img.data;
  const colors=palettes[band==='visible'?id:band];
  const sources=scans.length?thermalField(scans):[];
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const x=(i+.5)*2/size-1,y=(j+.5)*2/size-1,k=j*size+i;
    const cloud=sin(7*x+3*sin(3*y))+cos(13*y+3*sin(8*x))+sin(26*x-11*y+sin(18*y))*.45;
    const noise=sin(k*73.17+cos(i*9.5)*8)*cos(j*17.09+i*13.6);
    let value;
    if(id==='gloam'){
      // A filament of absorbing dust in visible light. Before the S4
      // reduction only the broad infrared glow of the dust is resolved.
      const lane=y+.56*x+.08*sin(x*6)+.035*cloud+.017*noise;
      const glow=spot(x*.42,lane,.71)*(.68+.10*cloud+.07*sin(lane*27+cloud));
      const dust=spot(x*.1,lane,.18)+.31*spot(x*.2,lane-.24,.05);
      if(band==='visible')value=(glow+(noise>.957?1:0))*(1-.97*dust);
      else if(band==='radio')value=.43*glow+.25*dust+.07*sin(43*lane)+.14*noise;
      else if(!sources.length)value=.48*glow+.32*dust+.18*spot(x,y,.42);
      else{
        value=.08+.23*glow+.12*dust;
        for(let index=0;index<sources.length;index++){
          const dx=x-sources[index][0],dy=y-sources[index][1];
          if(index===0)value+=1.2*spot(dx,dy,.1)+.5*spot(dx,dy,.22)+
            .33*(spot(.17*dx,dy,.04)+spot(dx,.17*dy,.04));
          else value+=.75*spot(dx,dy,.062)+.20*spot(dx,dy,.125);
        }
      }
    }else if(sources.length){
      const [[sx,sy],[px,py]]=sources;
      const a=x-sx,b=y-sy,c=x-px,d=y-py;
      const star=spot(a,b,.15)+.55*spot(a,b,.32)+.17*spot(a,b,.58);
      const spike=.27*(spot(a*.22,b,.055)+spot(a,b*.22,.055));
      const planet=(id==='cinder'?.88:.67)*spot(c,d,.105)+.32*spot(c,d,.22);
      value=.115+star+spike+planet+.024*cloud;
    }else if(id==='veil'){
      const d=y+.42*x-.08*cloud;
      const gas=spot(x*.32,d,.54)*(.76+.12*cloud);
      const dust=spot(x*.1,d+.04,.115);
      const stars=noise>.967?1:0;
      if(band==='visible')value=(gas+stars)*(1-.94*dust);
      if(band==='ir')value=.32*gas+.16*dust+spot(x+.5,y-.2,.17)+.89*spot(x-.38,y+.17,.22);
      if(band==='radio')value=.77*gas+.1*cloud+.09*sin(42*d);
    }else{
      const ocean=id==='blue',h=field[k];
      const shade=(i?field[k-1]-h:0)+(j?field[k-size]-h:0);
      if(band==='visible'){
        const water=.19+.19*spot(x,1.2*y,.74)+.03*cloud;
        value=ocean?(h>0?.58+1.35*h:water):.045+3.15*h;
        value+=4.7*shade;
      }else if(band==='ir'){
        const peak=ocean?spot(x+.2,y-.15,.32):spot(x+.36,y-.57,.19)+.86*spot(x-.32,y-.6,.16);
        value=(ocean?.46-h*1.9:.38-h)+.64*peak+.043*cloud;
      }else{
        // Ring separation is proportional to the measured repeat period.
        const phase=tau*(4.7*Math.hypot(x+.22,y-.1)/periods[id]+h*1.63+.03*cloud);
        value=.26+1.25*h+.33*cos(phase)+.12*noise+2.7*Math.abs(shade);
      }
    }
    const level=clamp(value+.034*noise-.055*(x*x+y*y))*(colors.length-1);
    const a=Math.min(colors.length-2,Math.floor(level)),t=level-a;
    for(let n=0;n<3;n++)data[4*k+n]=colors[a][n]*(1-t)+colors[a+1][n]*t;
    data[4*k+3]=255;
  }
  return img;
}

export function createSpectralImage(canvas){
  const fields=new Map(),frames=new Map();
  let last;
  return (id,band,records=[])=>{
    const scans=band.id==='ir'?records:[];
    canvas.hidden=!scans.length&&!Object.hasOwn(palettes,id);
    if(canvas.hidden)return;
    const key=id+':'+band.id+':'+scans.map(s=>s.angle+'/'+s.orientation).join(',');
    if(key===last)return;
    if((id==='blue'||id==='drift')&&!fields.has(id))fields.set(id,survey(id));
    const ctx=canvas.getContext('2d');
    if(!frames.has(key))frames.set(key,render(ctx,id,band.id,fields.get(id),scans));
    canvas.width=canvas.height=size;
    ctx.putImageData(frames.get(key),0,0);
    canvas.setAttribute('aria-label',scans.length?'S4 红外热像，恒星与行星角距 '+
      scans.map(s=>s.angle.toFixed(2)+'°').join('、'):band.name+'模拟图');
    last=key;
  };
}
