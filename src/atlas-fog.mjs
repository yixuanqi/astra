import {noiseField} from './stellar-art.mjs';

// A cached dust sheet. Reveal only the surveyed corridors and the observer's
// neighbourhood. All cuts use the chart's own XZ projection, including breaks.
export function createFog(){
  const sheet=document.createElement('canvas'),mask=document.createElement('canvas');
  const w=sheet.width=mask.width=560,h=sheet.height=mask.height=360;
  const g=sheet.getContext('2d'),ctx=mask.getContext('2d');
  const image=g.createImageData(w,h),n=noiseField();
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++){
    const u=x/106,v=y/113,warp=n(u+13,v+6);
    const a=u+1.25*n(u,v+27),b=v+warp*.93;
    let eddy=0;
    for(let f=1;f<=64;f*=2)eddy+=(n(a*f,b*f)-.5)/f**.68;
    const d=(v-.32*u-.64+eddy*.77);
    const mist=Math.exp(-d*d*1.65)*(.58+.6*eddy);
    const rim=Math.exp(-Math.abs(d-.24)*7)*(.54+eddy);
    const blue=n(v+72,u+43);
    image.data[i++]=8+mist*(42-29*blue)+rim*14;
    image.data[i++]=16+mist*(32+51*blue)+rim*34;
    image.data[i++]=36+mist*(78+12*blue)+rim*45;
    image.data[i++]=135+mist*68+eddy*25;
  }
  g.putImageData(image,0,0);
  function reveal(p,r,X,Z){
    const x=X(p),z=Z(p);
    const light=ctx.createRadialGradient(x,z,0,x,z,r);
    light.addColorStop(0,'#000');light.addColorStop(.42,'#000e');light.addColorStop(1,'#0000');
    ctx.fillStyle=light;ctx.fillRect(x-r,z-r,2*r,2*r);
  }
  return (map,width,height,X,Z,scale,view,known)=>{
    ctx.clearRect(0,0,w,h);
    ctx.drawImage(sheet,0,0);
    ctx.save();ctx.scale(w/width,h/height);
    ctx.globalCompositeOperation='destination-out';
    const reach=Math.min(width,height);
    const r=Math.min(reach*1.6,Math.max(54,reach*.17,scale*430));
    ctx.lineCap=ctx.lineJoin='round';
    ctx.beginPath();
    let start=true;
    for(const p of view.trail){
      if(!p){start=true;continue;}
      if(start)ctx.moveTo(X(p),Z(p));else ctx.lineTo(X(p),Z(p));
      start=false;
    }
    ctx.strokeStyle='#0003';
    for(let j=1;j<=5;j++){ctx.lineWidth=r*j/5;ctx.stroke();}
    for(const b of known)reveal(b.position,r,X,Z);
    reveal(view.s.position,r*1.5,X,Z);
    ctx.restore();
    map.drawImage(mask,0,0,width,height);
  };
}

// Anonymous contacts share one optical signature. Looking at a signal is
// deliberately insufficient to infer the class of world behind it.
export function signal(c,x,y,r){
  c.save();c.translate(x,y);c.scale(r,r);
  const light=c.createRadialGradient(0,0,0,0,0,1.92);
  light.addColorStop(0,'#d5fbff');light.addColorStop(.16,'#9de3ffb3');
  light.addColorStop(.45,'#5abbf448');light.addColorStop(1,'#348ded00');
  c.fillStyle=light;c.fillRect(-2,-2,4,4);
  c.strokeStyle='#97dcff9c';c.lineWidth=1/r;c.setLineDash([.15,.24]);
  c.beginPath();c.arc(0,0,.96,0,2*Math.PI);c.stroke();c.setLineDash([]);
  c.fillStyle='#e8ffff';
  for(let i=0;i<4;i++){
    c.rotate(Math.PI/2);c.beginPath();c.moveTo(-.13,0);c.lineTo(0,i%2?.63:.45);
    c.lineTo(.13,0);c.fill();c.fillRect(-.045,1.04,.09,.21);
  }
  c.restore();
}
