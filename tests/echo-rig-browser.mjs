// S1 only. Two empty profiles (keyboard / touch) and one real v0.28.0
// export. Drive the game through its own controls, including the save desk.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {replay} from './voyage.mjs';
import {balance,pilot,show,stored,touch} from './workshop-pilot.mjs';

const installed='astra:research:1:installed',profile=id=>'astra:research:1:S1:'+id;
const fixture='tests/fixtures/v0280-profile.json';
const previous=JSON.parse(readFileSync(fixture,'utf8'));
const saved=v=>v.page.evaluate(()=>({...localStorage}));
const near=(actual,expected,tolerance=1e-7)=>assert.ok(Math.abs(actual-expected)<=tolerance,actual+' != '+expected);
const pressed=(v,selector)=>v.q(selector).getAttribute('aria-pressed');

function pose(s,phase,open,pulse=0){
  assert.equal(s.rigInstalled,String(phase!=='absent'));
  assert.equal(s.rigPhase,phase);
  near(+s.rigOpen,open,.00051);
  near(+s.rigPulse,pulse,.00051);
}
function parked(s,home){
  for(const k of ['landed','x','y','z','recoveries'])assert.equal(s[k],home[k],k);
  for(const k of ['vx','vy','vz','throttle','accel'])assert.equal(+s[k],0,k);
}

async function preview(v,bought){
  const {select,page,q,state,step,shot,report}=v;
  const label=bought?'installed':'preview';
  const before=await saved(v),tick=(await state()).tick;
  const wallet=await q('#labBalance').innerText();
  await select('#rigDoor');
  assert.ok(await q('#rigDesk[open]').isVisible());
  assert.ok(await q('#rigError').isHidden());
  assert.match(await q('#rigStatus').innerText(),bought?/已装配/:/预览/);
  assert.equal(await pressed(v,'#rigDemo'),'false');
  assert.equal(await pressed(v,'#rigBare'),'false');
  const canvas=async stage=>{
    const clip=await q('#rigCanvas').boundingBox();
    const {width,height}=page.viewportSize();
    (report.previews??=[]).push({label,stage,width,height,clip});
    assert.ok(clip.width>=150&&clip.height>=100&&clip.x>=0&&clip.y>=0&&
      clip.x+clip.width<=width+1&&clip.y+clip.height<=height+1,JSON.stringify(clip));
    await shot(label+'-'+stage);
    return page.screenshot({clip});
  };
  await select('[data-rig-angle=rear]');await step(6);
  const phase=()=>q('#rigDesk').getAttribute('data-phase');
  assert.equal(await phase(),'stowed');
  const folded=await canvas('folded');
  await select('#rigBare');
  assert.equal(await pressed(v,'#rigBare'),'true');
  assert.ok(await q('#rigDemo').isDisabled());
  assert.equal(await phase(),'absent');
  const bare=await canvas('original');
  assert.ok(!bare.equals(folded),'installation did not change the vehicle');
  await select('#rigBare');await select('#rigDemo');
  assert.equal(await phase(),v.touch?'measuring':'opening');
  await step(9);
  assert.equal(await phase(),'measuring');
  assert.equal(await pressed(v,'#rigDemo'),'true');
  assert.ok(!(await canvas('extended')).equals(folded),'no visible deployment');
  await select('[data-rig-angle=side]');await step(6);
  assert.equal(await pressed(v,'[data-rig-angle=side]'),'true');
  if(v.touch){
    if(!bought){
      await v.touch.rotate(640,320);
      await canvas('compact');
      await select('[data-rig-angle=rear]');
      await select('[data-rig-angle=side]');
    }
    await v.touch.rotate(bought?844:390,bought?390:844);
  }
  const side=await canvas('side');
  if(!v.touch){
    const b=await q('#rigCanvas').boundingBox();
    const x=b.x+b.width*.4,y=b.y+b.height/2;
    report.controls.push(['rotate-model',x,y,x+b.width*.15,y]);
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x+b.width*.15,y,{steps:4});await page.mouse.up();
    assert.equal(await pressed(v,'[data-rig-angle=side]'),'false');
    assert.ok(!(await page.screenshot({clip:b})).equals(side));
  }
  await select('#rigDemo');await step(7);
  assert.equal(await phase(),'stowed');
  if(!v.touch&&!bought)await v.press('Escape');
  else await select('#rigClose');
  assert.ok(await q('#rigDesk').isHidden());
  assert.ok(await q('#panel[data-section=research]').isVisible());
  assert.equal((await state()).tick,tick);
  assert.equal(await q('#labBalance').innerText(),wallet);
  assert.deepEqual(await saved(v),before,'preview wrote to the save');
}

async function equip(v,tp){
  const {select,q}=v;
  if(v.touch){
    await select('#pause');
    assert.equal(await pressed(v,'#motionToggle'),'false');
    await select('#guideLab');
  }else await v.press('k');
  await select('[data-tech=S1]');
  assert.equal(+await q('#labBalance').innerText(),tp);
  await preview(v,false);
  await select('#labAction');await select('#labCancel');
  assert.equal(await stored(v,installed),null);
  assert.equal(+await q('#labBalance').innerText(),tp);
  await select('#labAction');await select('#labAction');
  await q('[data-tech=S1][data-owned=true]').waitFor({timeout:6000});
  assert.deepEqual(JSON.parse(await stored(v,installed)),['S1']);
  assert.equal(+await q('#labBalance').innerText(),tp-12);
  await preview(v,true);
  await select('#labExit');
  await balance(v,'S1 purchased',tp-12);
  pose(await v.state(),'stowed',0);
}

// Read every 100 ms, including a partially reversed stroke. The array
// travels over 66 ticks. Only real pings (one per 120 ticks) light it.
async function stroke(v){
  const {key,step,state,shot,report,press}=v;
  const rows=report.motion=[];
  const start=await state();
  let last=start,travel=0,on=false,ping;
  for(const n of [3,1,11,6,11]){
    on=!on;
    await key('g');
    if(on)ping=+last.roverTick;
    for(let frame=1;frame<=n;frame++){
      await step();
      const s=await state(),tick=+s.roverTick;
      assert.equal(tick- +last.roverTick,12);
      travel=Math.min(66,Math.max(0,travel+(on?12:-12)));
      const phase=on?travel===66?'measuring':'opening':travel?'closing':'stowed';
      const age=(tick-ping)%120;
      const pulse=on?Math.max(0,1-age/57.6)**2:0;
      rows.push({tick,phase:s.rigPhase,open:+s.rigOpen,pulse:+s.rigPulse,sonar:s.sonar});
      pose(s,phase,travel/66,pulse);
      assert.equal(s.sonar,on?'active':'off');
      assert.equal(+s.roverSpeed,0);
      assert.equal(s.roverDistance,start.roverDistance);
      assert.equal(await pressed(v,'#roverEcho'),String(on));
      last=s;
    }
    if(rows.length===3){
      await shot('mid-stroke');await press('Escape');await step(6);
      const hold=await shot('paused');
      for(const k of ['tick','roverTick','rigOpen','rigPulse'])assert.equal(hold[k],last[k]);
      assert.equal(hold.paused,'true');
      await key('Escape');await step();
      assert.equal((await state()).tick,last.tick);
    }
    if(rows.length===4)await shot('reversing');
    if(!on&&travel===0)await shot('folded-again');
  }
  assert.equal(await stored(v,profile('blue')),null);
  await balance(v,'stationary pulses',8);
  await shot('next-ping');
}

// The old blue-water reference is an actual S1 export. Match all 17 depth
// samples, endpoints and measurement delay, independent of pauses in the lab.
async function profileCheck(v,id,start,delay=311){
  const r=v.report.profile=JSON.parse(await stored(v,profile(id)));
  assert.equal(r.tech,'S1');assert.equal(r.id,id);
  assert.equal(r.tick- +start.tick,delay);
  assert.ok(r.distance>=.15&&Math.abs(r.to-r.from)>=(id==='blue'?9:3));
  const old=id==='blue'?previous.records[profile(id)]:{
    distance:.157883333333329,
    trace:[21.16949836,21.75926796,22.62855274,23.70306951,24.79458168,25.77397960,26.52833261]
  };
  near(r.distance,old.distance);
  near(r.from,old.trace[0]);near(r.to,old.trace.at(-1));
  assert.equal(r.trace.length,old.trace.length);
  for(let i=0;i<old.trace.length;i++)near(r.trace[i],old.trace[i]);
  if(id==='blue')for(const key of ['start','normal'])for(let i=0;i<3;i++)near(r[key][i],old[key][i]);
  const path=await v.q('#roverEcho .depthTrace path').getAttribute('d');
  assert.ok((path.match(/[ML]/g)??[]).length>=r.trace.length);
}

// Compare the moving vehicle with the same 26-frame burn and six-frame
// brake recorded on the unmodified v0.28.0 single page.
async function coast(v){
  const {state,until,key,page,plan,down,up,step,press,shot,q,click}=v;
  v.select=click;
  const url=new URL(page.url());url.searchParams.set('quality','high');
  await page.goto(url.href);await step(2);
  assert.equal((await state()).quality,'high');await balance(v,'empty',0);
  assert.equal(await stored(v,installed),null);
  await plan('blue','land');await down('g');
  await until(s=>s.landed==='blue',150,4);await up('g');await step(4);await press('j');
  const home=await shot('land');
  assert.equal(home.contact,'land');await balance(v,'cloud and landing',16);
  await step(13,'f');await step(2);await balance(v,'scan',20);
  await key('e');await until(s=>s.roverPhase==='drive',60,2);await step(3);
  const original=await shot('uninstalled');
  pose(original,'absent',0);assert.ok(await q('#roverEcho').isHidden());
  await key('g');await step(3);
  const off=await state();pose(off,'absent',0);assert.equal(off.sonar,'off');
  await key('e');await until(s=>!s.rover,120,2);await step(2);
  await page.setViewportSize({width:1280,height:800});
  await equip(v,20);
  await key('e');await until(s=>s.roverPhase==='drive',60,2);await step(3);
  const car=await shot('folded');pose(car,'stowed',0);
  assert.equal(car.roverWater,'true');
  for(const k of ['roverDistance','roverRange','roverLat','roverLon','roverSpeed','roverTick'])assert.equal(car[k],original[k]);
  await stroke(v);
  await down('f');await step(11);
  const sample=await shot('sampling');
  assert.ok(+sample.roverProgress>.4&& +sample.roverProgress<.7);
  assert.equal(sample.rigPhase,'measuring');
  await step(12);await up('f');await step(2);
  const start=await state();
  assert.equal(+start.roverSamples,1);await balance(v,'sample',13);
  await down('w');await step(25);
  assert.equal((await state()).sonar,'active');assert.equal(await stored(v,profile('blue')),null);
  await step();await up('w');
  const end=await shot('profile');
  assert.equal(end.sonar,'done');assert.equal(end.rigPhase,'measuring');
  near(+end.roverSpeed,.23);near(+end.roverDistance,.6259791667);
  near(+end.roverLat,-9.2872127662);near(+end.roverLon,25.5206051406);
  await profileCheck(v,'blue',start);
  await step(6,'x');
  const stopped=await shot('brake');parked(stopped,home);
  assert.equal(+stopped.roverSpeed,0);
  near(+stopped.roverDistance,.6470625);near(+stopped.roverRange,.646527955);
  await balance(v,'first profile',29);
  await press('p');await click('#shipToggle');await shot('camera-hidden');
  await click('#shipToggle');
  const photo=await shot('camera-visible');
  for(const k of ['tick','roverTick','rigPhase','rigOpen','rigPulse'])assert.equal(photo[k],stopped[k],k);
  await press('p');
  await press('y');
  const recall=await shot('return');
  assert.equal(recall.roverPhase,'return');assert.equal(recall.sonar,'off');
  assert.equal(recall.rigPhase,'closing');
  await step(5);pose(await state(),'stowed',0);
  await until(s=>!s.rover,150,2);
  const docked=await shot('recovered');parked(docked,home);pose(docked,'stowed',0);
  await press('k');await click('[data-tab=archive]');
  assert.match(await q('#labPage').innerText(),/回波剖面/);
  assert.equal(await q('.labProfile').count(),1);
  await shot('archive');await page.reload();await step(3);
  pose(await state(),'stowed',0);await balance(v,'reload',29);
  assert.deepEqual(JSON.parse(await stored(v,profile('blue'))),v.report.profile);
}

async function ice(v){
  const {page,q,report,step,state,until,shot}=v;
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  await page.emulateMedia({reducedMotion:'reduce'});
  const url=new URL(page.url());url.searchParams.set('quality','low');
  await page.goto(url.href);await step(2);
  const input=v.touch=await touch(v),tap=v.select=input.tap;
  const cdp=await page.context().newCDPSession(page);
  async function hold(selector,check,limit){
    const point=await q(selector).evaluate(el=>{
      const rect=el.getBoundingClientRect(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
      const style=getComputedStyle(document.documentElement);
      const edge=k=>parseFloat(style.getPropertyValue('--safe-'+k));
      return {x,y,hit:el.contains(document.elementFromPoint(x,y)),
        safe:rect.left>=edge('left')-.5&&rect.right<=innerWidth-edge('right')+.5&&
          rect.top>=edge('top')-.5&&rect.bottom<=innerHeight-edge('bottom')+.5,
        w:rect.width,h:rect.height};
    });
    report.controls.push(['hold',selector,point]);
    assert.ok(point.hit&&point.safe&&point.w>=32&&point.h>=32,selector+' unreachable '+JSON.stringify(point));
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y,id:1}]});
    try{await until(check,limit,4)}
    finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}
    await step(2);
  }
  await input.rotate(844,390);await balance(v,'empty',0);
  assert.equal((await state()).quality,'low');
  await tap('#pause');await tap('#plan');await tap('#destinations [data-id=drift]');
  await tap('#modes [data-mode=explore]');await tap('#landStart');
  await until(s=>s.landed==='drift',430,4);await step(3);
  const home=await shot('land');await balance(v,'landing',8);
  await hold('#scan',s=>s.discoveries.includes('drift'),20);
  await balance(v,'scan',12);await equip(v,12);
  await tap('#deployRover');await until(s=>s.roverPhase==='drive',60,2);await step(3);
  pose(await shot('folded'),'stowed',0);
  await tap('#roverEcho');pose(await state(),'measuring',1);
  await step(13);pose(await shot('ice-measurement'),'measuring',1);
  await input.rotate(390,844);await tap('#roverEcho');pose(await shot('portrait-off'),'stowed',0);
  await tap('#roverEcho');
  const start=await shot('portrait-on');pose(start,'measuring',1);
  await hold('#boost',s=>s.sonar==='done',36);
  const end=await shot('ice-profile');pose(end,'measuring',1);
  near(+end.roverDistance,.3283208333);
  await balance(v,'first profile',16);await profileCheck(v,'drift',start,125);
  await hold('#brake',s=>+s.roverSpeed===0,16);
  const stopped=await shot('brake');parked(stopped,home);
  near(+stopped.roverDistance,.3459958333);
  near(+stopped.roverLat,30.5036807985);near(+stopped.roverLon,-130.9782511834);
  await tap('#roverDock');
  const recall=await shot('quick-recall');
  assert.equal(recall.sonar,'off');pose(recall,'stowed',0);
  await until(s=>!s.rover,120,2);
  const docked=await shot('recovered');parked(docked,home);pose(docked,'stowed',0);
  await balance(v,'docked',16);await cdp.detach();await input.end();
}

async function legacy(v){
  const {q,page,press,click,shot,state,key,step,until}=v;
  await show(v,960,600);
  await press('Escape');await click('#openSave');
  const empty=await saved(v);
  await q('#importFile').setInputFiles(fixture);
  await q('#savePreview').waitFor();
  assert.match(await q('#saveSummary').innerText(),/v0\.28\.0[\s\S]*余额 29 TP/);
  await shot('old-save');
  assert.deepEqual(await saved(v),empty);
  await Promise.all([page.waitForEvent('load'),v.hit('#confirmImport')]);
  await step(3);
  if(await q('#opening[data-stage=intro]').isVisible())await press('Escape');
  await click('#continueFlight');await until(s=>s.landed==='blue',30);
  const home=await shot('continued');assert.equal(home.landed,'blue');
  pose(home,'stowed',0);await balance(v,'restored',29,1);
  assert.deepEqual(JSON.parse(await stored(v,installed)),['S1']);
  await key('e');await until(s=>s.roverPhase==='drive',60,2);
  const car=await shot('restored-car');pose(car,'stowed',0);
  assert.equal(car.sonar,'off');
  await key('g');await step(3);assert.equal((await state()).rigPhase,'opening');
  await step(27,'w');await step(4,'x');
  const end=await shot('repeated');
  assert.equal(end.sonar,'done');assert.equal(end.rigPhase,'measuring');
  await balance(v,'repeat profile',29,1);
  assert.deepEqual(JSON.parse(await stored(v,profile('blue'))),previous.records[profile('blue')]);
  await press('e');
  const returning=await shot('retract');
  assert.equal(returning.sonar,'off');assert.equal(returning.rigPhase,'closing');
  await until(s=>!s.rover,130,2);
  pose(await state(),'stowed',0);
}

await replay('echo-rig',{
  web:v=>coast(pilot(v)),
  offline:v=>ice(pilot(v)),
  legacy:v=>legacy(pilot(v))
});
