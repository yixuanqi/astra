import {workshop} from './catalog.mjs';
// Chart art stays in screen space. Precompute the dust field and small body
// portraits once, without touching the flight renderer or its frame clock.
const tau=2*Math.PI;
function random(seed) {
  return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
}
function layer(w,h) {
  const el=document.createElement('canvas');
  el.width=w;el.height=h;
  return el;
}
function glow(c,x,y,r,color) {
  const g=c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
  c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r);
}
// A fixed angular patch, never scaled by a hidden system's distance.
export function dustLane(c,[x,y],size,ir){
  c.save();c.translate(x,y);c.rotate(-.53);c.scale(size,size*.5);
  const upper=ir?'#ff93449c':'#cd667688',lower=ir?'#fa57697d':'#a082ec7a';
  for(let i=-7;i<=7;i++){
    const u=i/8,v=.14*Math.sin(i*.94)+.07*Math.sin(i*2.4),r=.76-.43*u*u;
    glow(c,u,v-r*.45,r,upper);
    glow(c,u,v+r*.45,r,lower);
  }
  for(let i=-12;i<=12;i++){
    const u=i/12,v=.14*Math.sin(u*7.52)+.07*Math.sin(u*19.2);
    glow(c,u,v,.52-.3*u*u,ir?'#431232a1':'#020815ee');
  }
  c.restore();
}
export function noiseField() {
  const seed=random(4919),table=Float32Array.from({length:65536},seed);
  const at=(x,y)=>table[((y&255)<<8)+(x&255)];
  return (x,y)=>{
    const i=Math.floor(x),j=Math.floor(y);
    let u=x-i,v=y-j;
    u*=u*(3-2*u);v*=v*(3-2*v);
    return (at(i,j)*(1-u)+at(i+1,j)*u)*(1-v)+(at(i,j+1)*(1-u)+at(i+1,j+1)*u)*v;
  };
}
export function starfield() {
  const field=layer(640,400),ctx=field.getContext('2d');
  const pixels=ctx.createImageData(field.width,field.height),n=noiseField();
  for(let y=0,k=0;y<400;y++)for(let x=0;x<640;x++){
    const a=x/110,b=y/91,w=n(a,b);
    const u=a+.8*n(b+30,a),v=b+.95*w;
    let cloud=0;
    for(let f=1;f<65;f*=2)cloud+=(n(u*f,v*f)-.43)/Math.sqrt(f);
    const d=b+.48*a-3.55+1.8*(w-.52)+cloud*.35;
    const energy=Math.exp(-d*d*1.35)*(.15+1.3*Math.max(0,cloud))*Math.min(1,Math.abs(d+.15)*3+.22);
    const tint=n(a+12,b),haze=5*n(a*1.8,b+5);
    pixels.data[k++]=4+haze+energy*(11+22*tint);
    pixels.data[k++]=11+haze*1.6+energy*(45-19*tint);
    pixels.data[k++]=24+haze*2+energy*(57+9*tint);
    pixels.data[k++]=255;
  }
  ctx.putImageData(pixels,0,0);
  const stars=random(381);
  const scatter=Array.from({length:3000},()=>[stars(),stars(),stars()**6,stars()]);
  return (c,w,h,dx,dy)=>{
    c.drawImage(field,0,0,w,h);
    const count=Math.min(scatter.length,Math.ceil(w*h/410));
    for(let i=0;i<count;i++){
      const [a,b,q,t]=scatter[i];
      const x=((w*a+dx*(1+q))%w+w)%w,y=((h*b+dy*(1+q))%h+h)%h;
      c.globalAlpha=.18+.68*t;
      c.fillStyle=t>.9?'#ffe3b7':'#bbdaf7';
      const size=.65+q*1.28;
      c.fillRect(x,y,size,size);
      if(q>.9){
        glow(c,x,y,6,'#88cfff80');
        if(t>.65){c.fillStyle='#d9eaffac';c.fillRect(x-3,y,7,.55);c.fillRect(x,y-3,.55,7);}
      }
    }
    c.globalAlpha=1;
  };
}

// Small schematic survey plates. Project the texture onto the visible
// hemisphere so wind streaks and shorelines narrow near the limb.
function terrainPlate(c,id,r){
  id=workshop.profile(id);
  const el=layer(2*r,2*r),ctx=el.getContext('2d');
  const image=ctx.createImageData(2*r,2*r),noise=noiseField();
  const clamp=n=>Math.min(1,Math.max(0,n));
  const peak=(d,k)=>Math.exp(-Math.abs(d)*k);
  for(let j=0,i=0;j<2*r;j++)for(let k=0;k<2*r;k++,i+=4){
    const x=(k+.5)/r-1,y=(j+.5)/r-1;
    if(x*x+y*y>1)continue;
    const z=Math.sqrt(1-x*x-y*y),u=Math.atan2(x,z),v=Math.asin(y);
    const a=2.1*u+8,b=3.5*v+6;
    const w=noise(a,b),h=noise(2*a+3*w,2*b+w);
    const f=noise(6*a+w,6*b+h),grain=noise(23*a,23*b);
    const height=.55*w+.28*h+.13*f+.04*grain;
    let red,green,blue;
    if(id==='diamond'){
      // Three large facets split the stripe across the survey disc.
      const facet=clamp((Math.abs(u-.47*v+.03)-.25)*18);
      const t=v+.46*u+.04*(f-.5)-.104*facet;
      const haze=clamp((.34-Math.hypot(x-.46,y+.19))*5);
      const frost=peak(Math.abs(u+.22*v+.48)-.047,33);
      red=31+79*height+64*facet+64*haze+154*peak(t+.09,18)+105*frost;
      green=49+158*height-43*facet+115*haze+190*peak(t,18)+82*frost;
      blue=122+101*height+24*facet+71*haze+157*peak(t-.063,18)+72*frost;
    }else if(id==='gold'){
      // Faceted folds around a hexagonal mirror and its narrow solar image.
      const ax=Math.abs(x+.19),ay=Math.abs(y+.13);
      const hex=Math.max(ax,.5*ax+.866*ay),sheet=clamp(22*(.266-hex));
      const plane=clamp(12*(height-.45)),joint=peak(height-.48,53);
      const rift=peak(Math.abs(x-.38+.064*Math.sin(6*v))-.101,21);
      const light=peak(y+.14+.52*(x+.19)+.03*(f-.5),26);
      const spec=sheet*light+.65*peak(hex-.235,44)+.41*rift;
      const tone=(1-sheet)*(.21+.38*plane+.46*h-.17*joint)+sheet*(.81+.18*h);
      red=61+194*tone+150*spec;
      green=19+143*tone+137*spec;
      blue=9+42*tone+195*spec;
    }else if(id==='kiln'){
      // Melt glass, a broken rim and sixteen rays seen from the port.
      const d=Math.hypot(x+.19,y+.13)+.081*(h-.5)+.034*(grain-.5);
      const a=Math.atan2(y+.13,x+.19);
      const ray=(.5+.5*Math.cos(16*a+.35*Math.sin(10*d)))**3;
      const rim=peak(d-.255,22),fan=ray*clamp(9*(d-.25))*clamp(2.4*(.86-d));
      const basin=clamp(21*(d-.156)),shine=(rim+.85*fan)*(.64+.51*f);
      red=21+125*height*basin+69*basin+113*shine;
      green=19+61*height*basin+17*basin+157*shine;
      blue=33+21*height*basin+94*shine;
    }else if(id==='rime'){
      const gap=Math.abs(x+.24-.032*Math.sin(11*y)+.087*(f-.53)+.29*y);
      const crease=Math.abs(x-.25-.05*Math.sin(9*y)+.24*y);
      const trough=peak(gap,15),frost=peak(crease,6)+peak(gap-.11,43);
      const line=peak(height-.49,79);
      red=75+141*height-219*trough+114*frost;
      green=143+95*height-168*trough+69*frost;
      blue=185+90*height-61*trough+63*line;
    }else if(id==='shoal'){
      // Finer dark material in the trough between sunlit rocky slopes.
      const d=Math.hypot(x+.16,1.38*(y+.14))+.31*(h-.5);
      const blocks=clamp(2.4*(d-.16)),pebbles=(grain-.44)*(.24+.94*blocks);
      const strata=height+.10*Math.sin(9*u-5*v+4.*h)+pebbles*.61;
      const value=37+blocks*39+strata*169;
      red=value;green=value*.89;blue=value*.70;
    }else if(id==='dune'){
      const swirls=Math.sin(11*v+2.6*Math.sin(2*u-3*v)+7*height);
      const sand=clamp(.12+.72*height+.31*swirls+.08*grain);
      const crest=peak(swirls-.63,11)+peak(swirls+.6,9)*.4;
      red=155+112*sand+15*crest;green=65+135*sand+32*crest;blue=28+102*sand+47*crest;
    }else if(id==='caldera'){
      const d=Math.hypot(x+.22,(y+.18)*1.31)+.075*(h-.5)+.025*f;
      const vent=peak(d-.29,41)+peak(d-.41,32)*.36+peak(d-.11,50);
      const lava=peak(height-.49,100)*(.65+.68*f)+vent;
      const basalt=(d<.26?16:34)+42*h+14*grain;
      red=basalt+340*lava;green=basalt*.65+104*lava;blue=basalt*.7+16*lava;
    }else{
      const level=height+.11*Math.sin(2*u+3*v);
      const salt=clamp(6*(level-.40));
      const shore=peak(level-.46,105)+peak(level-.52,108)*.75;
      red=10+166*salt+104*shore;green=95+103*height+64*salt+65*shore;blue=124+89*height+40*salt+78*shore;
    }
    const light=.8+.35*z-.22*y-.15*x;
    image.data[i]=red*light;image.data[i+1]=green*light;image.data[i+2]=blue*light;image.data[i+3]=255;
  }
  ctx.putImageData(image,0,0);c.drawImage(el,-r,-r);
}

function portrait(b) {
  const el=layer(256,256),c=el.getContext('2d'),rnd=random(b.seed??(321+b.id.length));
  c.translate(128,128);
  const col=b.color;
  glow(c,0,0,114,col+'45');
  function ring(front) {
    c.save();c.rotate(-.39);
    for(let i=0;i<54;i++){
      if(i===16||i===17||i===36)continue;
      c.beginPath();c.ellipse(0,0,63+i,15+i*.34,0,front?0:Math.PI,front?Math.PI:tau);
      c.lineWidth=i%7===0?2.5:1.1;
      c.strokeStyle=col;c.globalAlpha=.25+rnd()*.66;c.stroke();
    }
    c.restore();
  }
  if(b.kind==='belt'||b.kind==='nebula') {
    c.rotate(-.5);
    for(let i=0;i<215;i++){
      const a=tau*rnd(),s=.62+rnd()*.48,x=92*s*Math.cos(a),y=50*s*Math.sin(a);
      if(b.kind==='belt'){
        c.fillStyle=i%3?'#ad9f99':'#ffecdd';c.globalAlpha=.45+rnd()*.55;
        c.beginPath();c.arc(x,y,.8+4*rnd()**3,0,tau);c.fill();
      }else glow(c,x,y,12+rnd()*28,col+'26');
    }
    return el;
  }
  if(b.kind==='lens'){
    c.rotate(-.27);
    glow(c,0,0,123,'#ff9d4cff');
    c.fillStyle='#030612';c.beginPath();c.arc(0,0,55,0,tau);c.fill();
    for(let i=0;i<21;i++) {
      c.strokeStyle=i<5?'#fff5c7':'#ffad55';c.globalAlpha=1-i/21;
      c.beginPath();c.arc(0,0,54+i*.82,0,tau);c.stroke();
      c.beginPath();c.ellipse(0,1,76+i*2,6+i*.72,0,0,tau);c.stroke();
    }
    return el;
  }
  if(b.kind==='giant'&&b.ring!==false)ring(false);
  const bright=b.kind==='star'||b.kind==='pulsar';
  if(bright){
    glow(c,0,0,128,col+'cd');
    c.save();c.rotate(b.kind==='pulsar'?-.52:.11);
    for(let i=0;i<12;i++){
      c.rotate(tau/12);c.fillStyle=col+'a0';
      c.beginPath();c.moveTo(-5,0);c.lineTo(0,(i%3?76:120));c.lineTo(5,0);c.fill();
    }
    c.restore();
  }
  const r=b.kind==='giant'?51:b.kind==='pulsar'?39:65;
  c.save();
  c.rotate(-.36);
  c.beginPath();c.arc(0,0,r,0,tau);c.clip();
  const base=c.createRadialGradient(-22,-37,3,0,0,r+3);
  base.addColorStop(0,'#fcffff');base.addColorStop(.27,col);
  base.addColorStop(1,bright?col:b.generated?'#142139':b.kind==='giant'?'#c37038':b.kind==='ocean'?'#1d5dae':b.kind==='rock'?'#a54525':'#328c91');
  c.fillStyle=base;c.fillRect(-r,-r,r*2,r*2);
  for(let i=0;i<95;i++){
    const y=r*(rnd()*2-1),x=b.kind==='giant'?-75:rnd()*160-93;
    c.strokeStyle=i%3?'#fff':'#133366';c.lineWidth=1+6*rnd();
    c.globalAlpha=bright?.07:.08+.28*rnd();
    c.beginPath();c.moveTo(x,y);
    if(b.kind==='giant')c.quadraticCurveTo(0,y+18,75,y);
    else c.bezierCurveTo(x+22,y+8,x+28,y-11,x+49,y+rnd()*13);
    c.stroke();
  }
  c.globalAlpha=1;
  if((b.system==='gloam'||b.satellite)&&!bright){
    terrainPlate(c,b.id,r);
  }else if(b.id==='amber'){
    // Aeolian crests and a pale salt pan on the leeward side.
    for(let i=-5;i<=6;i++){
      const y=i*10;
      c.beginPath();c.moveTo(-70,y);
      c.bezierCurveTo(-42,y-21,6,y+19,66,y-16);
      c.strokeStyle='#9b4f1baa';c.lineWidth=3;c.stroke();
      c.translate(0,-1.8);c.strokeStyle='#fff2ce';c.lineWidth=1;c.stroke();c.translate(0,1.8);
    }
    c.fillStyle='#fff1bfd4';c.beginPath();c.ellipse(9,19,23,9,-.35,0,tau);c.fill();
  }else if(b.id==='prism'){
    for(let j=0;j<32;j++){
      const x=rnd()*120-60,y=rnd()*130-65;
      c.fillStyle=j%2?'#87f3ff70':'#965eda8f';
      c.strokeStyle='#d4edffba';c.lineWidth=.8;
      c.beginPath();c.moveTo(x-19,y+17);c.lineTo(x+4,y-17);
      c.lineTo(x+13,y-9);c.lineTo(x-3,y+10);c.closePath();c.fill();c.stroke();
    }
  }else if(b.kind==='rock'){
    // A terraced canyon and offset gypsum seams.
    for(const [dy,width,color] of [[-2,15,'#b25a32'],[0,7,'#77362a'],[6,2,'#ffe6bc']]){
      c.beginPath(); c.moveTo(-67,12+dy);
      c.bezierCurveTo(-43,5+dy,-28,35+dy,4,4+dy);
      c.bezierCurveTo(15,-9+dy,47,1+dy,69,-26+dy);
      c.lineWidth=width;c.strokeStyle=color;c.stroke();
    }
  }
  if(!bright){
    const dusk=c.createRadialGradient(-50,-48,18,-34,-46,111);
    dusk.addColorStop(0,'#00163200');dusk.addColorStop(.48,'#01173833');
    dusk.addColorStop(.79,'#02122ee6');dusk.addColorStop(1,'#02091bf8');
    c.fillStyle=dusk;c.fillRect(-r,-r,2*r,2*r);
  }
  c.beginPath();c.arc(0,0,r-1,0,tau);c.lineWidth=2.6;c.strokeStyle=col+'a8';c.stroke();
  c.restore();
  if(b.kind==='giant'&&b.ring!==false)ring(true);
  return el;
}
export function chartArt(){
  const images=new Map();
  return (c,b,x,y,r)=>{
    if(!images.has(b.id))images.set(b.id,portrait(b));
    const extent=r*(b.kind==='giant'?2.55:2);
    c.drawImage(images.get(b.id),x-extent,y-extent,2*extent,2*extent);
  };
}
