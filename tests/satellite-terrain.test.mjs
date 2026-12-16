import test from 'node:test';
import assert from 'node:assert/strict';
import {satellites,flightGalaxy,flightSystems} from '../src/catalog.mjs';
import {createFlightSession} from '../src/flight.mjs';
import {flightConfig} from '../src/tuning.mjs';
import {contactCeiling,contactRadius,firstContact} from '../src/recovery.mjs';
import {satelliteTerrainSites,reliefLimit,reliefHeight,reliefNormal,terrainKind} from '../src/relief.mjs';
import {createRover,roverConfig,surfaceNormal,surfaceRegion} from '../src/rover.mjs';
import {createFieldGuide,groundDistance,section} from '../src/field-guide.mjs';
import {satelliteFieldSites,fieldSite,pairReward,siteForecast,siteRadius} from '../src/field-research.mjs';
import {createSurfaceLab} from '../src/surface-lab.mjs';
import {createResearch} from '../src/research.mjs';
import {createDiscovery} from '../src/discovery.mjs';

const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
const along=(body,n,d)=>body.position.map((v,j)=>v+d*n[j]);
const controls=(car,seconds,input)=>{
  for(let i=0;i<Math.round(seconds*flightConfig.stepHz);i++)car.step(input);
};
function frame(n){
  const [x,y,z]=n,s=Math.hypot(x,z);
  return [[-z/s,0,x/s],[-x*y/s,s,-z*y/s]];
}
function openStore(){
  const db=new Map();
  return ()=>({getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)});
}
const metrics={kiln:'glass',rime:'bands',shoal:'median',gold:'specular',diamond:'haze'};

test('each workshop body has three distinct landmarks and deep samples',()=>{
  assert.deepEqual(satellites.map(b=>b.id),['kiln','rime','shoal','gold','diamond']);
  assert.equal(satelliteTerrainSites.length,15);
  assert.equal(satelliteFieldSites.length,15);
  assert.equal(new Set(satelliteFieldSites.map(s=>s.name)).size,15);
  assert.equal(new Set(satelliteFieldSites.map(s=>s.resource)).size,15);
});

for(const body of satellites){
  const {id,radius}=body,port=flightSystems.find(s=>s.id===body.system);
  const sites=satelliteFieldSites.filter(s=>s.id===id);
  const flight=options=>createFlightSession({...flightConfig,bodies:flightGalaxy,
    position:port.position.slice(),velocity:[0,0,0],...options});
  test(id+' collision, height, map projection and slope agree across the whole world',t=>{
    let peak=0,minimum=Infinity,steepest=1;
    for(let i=0;i<16384;i++){
      const y=(i+.5)/8192-1,r=Math.sqrt(1-y*y),a=i*2.399963229728653;
      const n=[r*Math.cos(a),y,r*Math.sin(a)],h=reliefHeight(id,n),up=reliefNormal(id,n);
      peak=Math.max(peak,h);minimum=Math.min(minimum,h);
      steepest=Math.min(steepest,dot(n,up));
      assert.ok(h>0&&h<=reliefLimit(id));
      assert.ok(Math.abs(dot(up,up)-1)<1e-10);
      assert.ok(Math.abs(contactRadius(body,n)-contactRadius(body)-h)<1e-12);
      assert.ok(contactRadius(body,n)<=contactCeiling(body));
      if(i%97===0){
        const point=surfaceRegion(id,n),hit={};
        assert.equal(point.zone,terrainKind(id,n));
        assert.equal(point.water,false);
        assert.ok(dot(surfaceNormal(id,point.lat,point.lon),n)>1-1e-12);
        const a=contactCeiling(body)+1,b=contactRadius(body);
        assert.equal(firstContact(along(body,n,a),along(body,n,b),flightGalaxy,null,hit),body);
        assert.ok(Math.abs(a-hit.fraction*(a-b)-contactRadius(body,n))<1e-8);
      }
    }
    t.diagnostic(JSON.stringify({minimum,peak,steepest:Math.acos(steepest)*180/Math.PI}));
    assert.ok(peak-minimum>.32);
    assert.ok(steepest>.5&&steepest<.91);
  });

  test(id+' changes profile when crossing the formation and preserves the evidence order off-centre',()=>{
    assert.deepEqual(sites.map(s=>s.kind),[2,3,4]);
    const extrema=sites.map(site=>{
      const [east,north]=frame(site.normal),n=site.normal;
      assert.ok(siteForecast(site).maxSlope<5);
      let bottom=Infinity,top=0,low=Infinity,high=0;
      // The core and the survey can be made on opposite sides of the same
      // footprint. Check their ranges independently, including near its edge.
      for(let k=0;k<=5;k++)for(let j=0;j<48;j++){
        const angle=(siteRadius-1e-7)*k/(radius*5),phi=j*Math.PI/24;
        const p=n.map((x,i)=>Math.cos(angle)*x+Math.sin(angle)*(east[i]*Math.cos(phi)+north[i]*Math.sin(phi)));
        const point=surfaceRegion(id,p),value=point[metrics[id]];
        assert.equal(point.zone,site.kind);
        assert.equal(fieldSite(id,p),site);
        assert.ok(Number.isFinite(value));
        assert.notEqual(point.material,site.resource);
        bottom=Math.min(bottom,point.elevation);top=Math.max(top,point.elevation);
        low=Math.min(low,value);high=Math.max(high,value);
      }
      return {bottom,top,low,high};
    });
    const [low,high,middle]=extrema;
    if(id==='diamond')assert.ok(middle.bottom>low.top&&low.bottom>high.top);
    else assert.ok(high.bottom>middle.top&&middle.bottom>low.top);
    if(id==='kiln'||id==='gold')assert.ok(low.low>high.high&&high.low>middle.high);
    else assert.ok(high.low>middle.high&&middle.low>low.high);
    const normal=sites[id==='kiln'||id==='gold'?1:id==='rime'?0:2].normal;
    const [across,along]=frame(normal).map(forward=>section({id,normal,forward}));
    assert.ok(across.profile.some((v,i)=>Math.abs(v-along.profile[i])>.10));
    if(id==='shoal'){
      // A saddle arches up towards both mounds and down across their neck.
      assert.ok(across.profile[16]>across.h+.1&&across.profile[104]>across.h+.1);
      assert.ok(along.profile[16]<along.h-.1&&along.profile[104]<along.h-.1);
    }
  });

  function land(sim,site){
    const prev=sim.snapshot(),goal={kind:'land',id,site:site.normal,height:4,direction:1};
    if(prev.landed)goal.from=prev.position.slice();
    sim.advance(30,()=>({mode:'guided',burn:true,maneuver:goal}));
    const s=sim.snapshot();
    assert.equal(s.recoveries,0,site.key);
    assert.equal(s.landed,id);
    assert.equal(s.contact.kind,'land');
    const vec=s.position.map((v,i)=>v-body.position[i]),r=Math.hypot(...vec),n=vec.map(x=>x/r);
    assert.ok(groundDistance(id,n,site.normal)<.002);
    assert.ok(Math.abs(contactRadius(body,n)-r)<1e-7);
    return s;
  }
  test(id+' supports all six directed transfers and landed rescue',()=>{
    const sim=flight();
    for(const i of [0,1,0,2,1,2,0]){
      const site=sites[i];
      land(sim,site);
      const anchor=sim.safeAnchors().find(a=>a.kind==='landed'&&a.bodyId===id&&groundDistance(id,a.normal,site.normal)<.002);
      assert.ok(anchor);
      const restored=flight({anchors:[anchor]});
      assert.ok(restored.recoverRecent());
      assert.equal(restored.snapshot().landed,id);
      assert.ok(Math.hypot(...restored.snapshot().position.map((v,j)=>v-anchor.position[j]))<1e-10);
    }
  });

  for(const surveyFirst of [false,true]){
    test(id+' field work '+(surveyFirst?'section then sample':'sample then section')+' persists and never pays twice',async()=>{
      const storage=openStore(),guide=createFieldGuide(storage),d=createDiscovery(flightGalaxy,storage);
      const lab=createResearch(d,storage),records=[];
      const optical=id==='gold'||id==='diamond',pair=optical?0:pairReward;
      if(optical&&surveyFirst){
        // Optical field pairs give no TP. Use earlier exploration to fund
        // both instruments without changing their price or reward.
        assert.equal(d.land('blue'),8);
        assert.equal(d.land('ochre'),8);
      }
      for(const site of sites){
        const ship=land(flight(),site),car=createRover(flightGalaxy,storage,lab);
        d.land(id,ship);
        assert.ok(car.deploy(ship));
        controls(car,roverConfig.transferSeconds);
        const s=car.state;
        assert.equal(s.phase,'drive');
        assert.equal(s.terrainKind,site.kind);
        assert.equal(fieldSite(id,s.normal),site);
        assert.ok(s.tractionHint&&s.reading.length);
        const survey=()=>{
          const entry=guide.measure(s);
          assert.equal(entry.title,site.name);
          assert.equal(entry.profile.length,121);
          assert.ok(entry.high-entry.low>.1);
          return lab.surveyField(entry,s.tick);
        };
        if(surveyFirst)assert.equal(survey().points,0);
        controls(car,1,{scan:true});
        car.step();
        assert.equal(lab.field(site.key).sample,null);
        controls(car,roverConfig.scanSeconds,{scan:true});
        const sample=car.samples.at(-1);
        assert.equal(d.sample(sample),optical?0:5);
        assert.equal(d.info(id).samples,records.length+1);
        records.push(sample);
        assert.notEqual(sample.material,site.resource);
        assert.equal(s.fieldSample.site,site);
        assert.equal(s.fieldSample.points,surveyFirst?pair:0);
        assert.equal(survey().points,surveyFirst?0:pair);
        assert.equal(survey().points,0);
        if(surveyFirst){
          if(site.kind===2){
            assert.ok(await lab.install('S1'));
            assert.ok(await lab.install('V1'));
          }
          const tools=createSurfaceLab(lab);
          assert.ok(tools.toggle(s,'S1')&&tools.toggle(s,'V1'));
          for(let i=0;i<4*flightConfig.stepHz;i++){
            car.step({drive:1,boost:true});tools.step(s);
          }
          assert.ok(s.sonar.done&&s.beacon.done,site.key);
          assert.ok(s.range>.35,site.key);
        }else{
          controls(car,2,{drive:1,boost:true});
          assert.ok(s.range>.15,site.key);
        }
        assert.ok(car.recall());
        controls(car,30);
        assert.equal(car.state,null);
      }
      const restored=createResearch(createDiscovery(flightGalaxy,storage),storage);
      assert.equal(restored.fieldPoints,3*pair);
      assert.ok(sites.every(site=>restored.field(site.key).paired));
      assert.equal(restored.balance,lab.balance);
      assert.deepEqual(restored.evidence.map(s=>s.tech).sort(),surveyFirst?['S1','V1']:[]);
      assert.deepEqual(createFieldGuide(storage).entries,guide.entries);
      assert.deepEqual(createRover(flightGalaxy,storage).samples,records);
    });
  }
}
