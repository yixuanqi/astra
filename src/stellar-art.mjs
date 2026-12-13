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
function noiseField() {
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

function portrait(b) {
  const el=layer(256,256),c=el.getContext('2d'),rnd=random(321+b.id.length);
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
  if(b.kind==='giant')ring(false);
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
  base.addColorStop(1,bright?col:b.kind==='giant'?'#c37038':b.kind==='ocean'?'#1d5dae':b.kind==='rock'?'#a54525':'#328c91');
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
  if(b.kind==='rock'){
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
  if(b.kind==='giant')ring(true);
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
