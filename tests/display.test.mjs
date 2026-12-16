import test from 'node:test';
import assert from 'node:assert/strict';
import {createDisplay} from '../src/display.mjs';

function deferred() {
  let resolve,reject;
  const promise=new Promise((yes,no)=>{resolve=yes;reject=no});
  return {promise,resolve,reject};
}

function phone({home=false,ios=false,wide=false,timeout}={}) {
  const doc=new EventTarget(),win=new EventTarget(),calls=[],states=[];
  win.navigator={standalone:ios};
  win.matchMedia=query=>({matches:home&&query==='(display-mode: standalone)'});
  win.innerWidth=wide?844:390;
  win.innerHeight=wide?390:844;
  const root=doc.documentElement={};
  const orientation={
    async lock(mode){calls.push(mode)},
    unlock(){calls.push('unlock')}
  };
  win.screen={orientation};
  doc.fullscreenElement=null;
  const toggle=on=>{
    doc.fullscreenElement=on?root:null;
    doc.dispatchEvent(new Event('fullscreenchange'));
  };
  root.requestFullscreen=async options=>{
    calls.push(options.navigationUI);
    toggle(true);
  };
  doc.exitFullscreen=async()=>{calls.push('exit');toggle(false)};
  const display=createDisplay({doc,win,timeout,onChange(){
    const {locked,active,pending,notice}=display;
    states.push({locked,active,pending,notice});
  }});
  return {doc,win,root,orientation,display,calls,states,toggle};
}

test('a single gesture enters fullscreen immediately and waits for the root before locking',async()=>{
  const {display,root,calls,toggle,states}=phone();
  const claim=deferred();
  root.requestFullscreen=()=>{calls.push('request');return claim.promise};
  assert.deepEqual(calls,[]);
  const first=display.enter();
  assert.deepEqual(calls,['request']);
  assert.equal(display.enter(),first);
  assert.ok(display.pending&&!display.active);
  toggle(true);
  claim.resolve();
  await first;
  assert.deepEqual(calls,['request','landscape']);
  assert.deepEqual(states.at(-1),{locked:true,active:true,pending:false,notice:''});
  const count=states.length;
  toggle(true);
  assert.equal(states.length,count,'duplicate events must not reset controls twice');
  await display.enter();
  await display.exit();
  assert.deepEqual(calls,['request','landscape','unlock','exit']);
  assert.deepEqual(states.at(-1),{locked:false,active:false,pending:false,notice:''});
});

test('manual fullscreen does not lock the screen and archive reading can retain fullscreen',async()=>{
  const {display,calls}=phone();
  await display.enter({landscape:false});
  assert.ok(display.active&&!display.locked);
  assert.deepEqual(calls,['hide']);
  await display.enter();
  display.unlock();
  assert.ok(display.active&&!display.locked);
  assert.deepEqual(calls,['hide','landscape','unlock']);
  await display.exit();
  assert.equal(display.active,false);
});

test('denied and unsupported fullscreen do not attempt a lock or prevent retry',async()=>{
  for(const denial of ['missing','policy','throw','reject','event']){
    const {doc,root,display,calls}=phone(),original=root.requestFullscreen;
    if(denial==='missing')delete root.requestFullscreen;
    if(denial==='policy')doc.fullscreenEnabled=false;
    if(denial==='throw')root.requestFullscreen=()=>{throw Error('restricted')};
    if(denial==='reject')root.requestFullscreen=()=>Promise.reject(new TypeError('denied'));
    if(denial==='event')root.requestFullscreen=()=>doc.dispatchEvent(new Event('fullscreenerror'));
    await display.enter();
    assert.match(display.notice,/无法全屏/);
    assert.match(display.notice,/横握/);
    assert.ok(!display.pending&&!display.active&&!display.locked);
    assert.deepEqual(calls,[]);
    doc.fullscreenEnabled=true;
    root.requestFullscreen=original;
    await display.enter();
    assert.ok(display.locked);
    assert.equal(display.notice,'');
    display.dispose();
  }
});

test('event-only WebKit fullscreen works without ScreenOrientation and without user-agent detection',async()=>{
  const {root,doc,display,calls,orientation}=phone();
  delete orientation.lock;
  delete root.requestFullscreen;
  delete doc.exitFullscreen;
  root.webkitRequestFullscreen=function(){calls.push(this===root&&arguments.length===0?'request':'wrong')};
  doc.webkitExitFullscreen=function(){calls.push(this===doc?'exit':'wrong')};
  const open=display.enter();
  assert.deepEqual(calls,['request']);
  assert.equal(display.pending,true);
  doc.webkitFullscreenElement=root;
  doc.dispatchEvent(new Event('webkitfullscreenchange'));
  await open;
  assert.ok(display.active&&!display.locked);
  assert.match(display.notice,/解除竖屏锁定/);
  const end=display.exit();
  doc.webkitFullscreenElement=null;
  doc.dispatchEvent(new Event('webkitfullscreenchange'));
  await end;
  assert.deepEqual(calls,['request','exit']);
  assert.ok(!display.active&&!display.pending);
});

test('lock failure keeps fullscreen, with rotation guidance only in portrait',async()=>{
  for(const wide of [true,false]){
    const {display,orientation,calls}=phone({wide});
    orientation.lock=()=>{throw Error('no lock')};
    await display.enter();
    assert.ok(display.active&&!display.locked&&!display.pending);
    assert.match(display.notice,wide?/已横屏/:/横握手机/);
    display.clearNotice();
    assert.equal(display.notice,'');
    orientation.lock=()=>Promise.reject(Error('unsupported'));
    await display.enter();
    assert.equal(display.locked,false);
    await display.exit();
    assert.deepEqual(calls,['hide','exit']);
  }
});

test('installed web apps can lock without requesting fullscreen or forcing a fixed orientation',async()=>{
  for(const config of [{home:true},{ios:true}]){
    const {display,calls,win}=phone(config);
    assert.ok(display.standalone&&!display.active);
    const open=display.enter();
    assert.deepEqual(calls,['landscape']);
    await open;
    assert.ok(display.locked&&!display.active);
    win.dispatchEvent(new Event('pagehide'));
    assert.deepEqual(calls,['landscape','unlock']);
    assert.equal(display.locked,false);
    await display.enter();
    await display.exit();
    assert.deepEqual(calls,['landscape','unlock','landscape','unlock']);
  }
});

test('a pending fullscreen request respects a later exit or archive choice',async()=>{
  for(const action of ['exit','unlock']){
    const {display,root,toggle,calls}=phone();
    root.requestFullscreen=()=>{};
    const open=display.enter();
    const cancel=display[action]();
    toggle(true);
    await Promise.all([open,cancel]);
    assert.deepEqual(calls,action==='exit'?['exit']:[]);
    assert.equal(display.active,action==='unlock');
    assert.ok(!display.locked&&!display.pending);
  }
});

test('a late orientation grant after system exit cannot lock an ordinary page',async()=>{
  const {display,toggle,orientation,calls}=phone();
  const late=deferred();
  orientation.lock=()=>late.promise;
  const entered=display.enter();
  assert.ok(display.pending&&display.active);
  toggle(false);
  await entered;
  assert.deepEqual(calls,['hide','unlock']);
  late.resolve();
  await late.promise;
  assert.deepEqual(calls,['hide','unlock','unlock']);
  assert.ok(!display.active&&!display.locked&&!display.pending);
});

test('a cancelled lock must not release the next successful request',async()=>{
  const {display,orientation,calls}=phone({home:true});
  const late=deferred(),acquire=orientation.lock;
  orientation.lock=()=>late.promise;
  const first=display.enter();
  display.unlock();
  await first;
  orientation.lock=acquire;
  await display.enter();
  late.resolve();
  await late.promise;
  assert.deepEqual(calls,['unlock','landscape']);
  assert.ok(display.locked);
});

test('backgrounding releases the lock and cleanup removes display listeners',async()=>{
  const {display,doc,toggle,calls,states}=phone();
  await display.enter();
  doc.hidden=true;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.ok(!display.locked&&display.active);
  assert.deepEqual(calls,['hide','landscape','unlock']);
  display.dispose();
  const count=states.length;
  toggle(false);
  await display.enter();
  assert.equal(states.length,count);
  assert.equal(calls.length,3);
});

test('a failed exit still releases the lock and reports that fullscreen remains',async()=>{
  const {display,doc,calls}=phone();
  await display.enter();
  doc.exitFullscreen=()=>Promise.reject(new Error('denied'));
  await display.exit();
  assert.ok(display.active&&!display.locked&&!display.pending);
  assert.match(display.notice,/浏览器的退出全屏/);
  assert.deepEqual(calls,['hide','landscape','unlock']);
});

test('stalled APIs cannot indefinitely disable the display controls',async()=>{
  const {display,root,orientation,calls}=phone({timeout:5});
  const request=root.requestFullscreen;
  root.requestFullscreen=()=>{};
  await display.enter();
  assert.ok(!display.pending&&!display.active);
  assert.match(display.notice,/无法全屏/);
  root.requestFullscreen=request;
  orientation.lock=()=>new Promise(()=>{});
  await display.enter();
  assert.ok(display.active&&!display.pending&&!display.locked);
  assert.deepEqual(calls,['hide','unlock']);
});

test('a cancelled request granted during another pending lock is released if the retry fails',async()=>{
  const {display,orientation,calls}=phone({home:true});
  const late=deferred(),retry=deferred();
  orientation.lock=()=>late.promise;
  const first=display.enter();
  display.unlock();
  await first;
  orientation.lock=()=>retry.promise;
  const second=display.enter();
  late.resolve();
  await late.promise;
  assert.deepEqual(calls,['unlock']);
  retry.reject(new Error('denied'));
  await second;
  assert.deepEqual(calls,['unlock','unlock']);
  assert.ok(!display.locked&&!display.pending);
});

test('refuse a one-way lock if the host cannot release it for portrait reading',async()=>{
  const {display,orientation,calls}=phone();
  delete orientation.unlock;
  await display.enter();
  assert.deepEqual(calls,['hide']);
  assert.ok(display.active&&!display.locked);
  assert.match(display.notice,/横握手机/);
});
