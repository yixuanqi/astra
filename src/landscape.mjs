import {createDisplay} from './display.mjs';

const $=id=>document.getElementById(id);
const portrait=()=>innerHeight>innerWidth;

// The flight controls follow the viewport. A keyboard, a collapsing
// address bar or a split-pane resize must not count as a physical turn.
export function bindLandscape({release,canPause,pause,tell,tapTap=false}){
  const preference=tapTap?'astra-taptap-landscape-v1':'astra-device-landscape-v1';
  const mobile=matchMedia('(pointer:coarse)').matches;
  const root=document.documentElement, panel=$('screenOptions');
  const start=$('wideStart'), toggle=$('fullscreen'), enter=$('enterWide'), unlock=$('releaseWide');
  const orientation=screen.orientation;
  const display=createDisplay({onChange:render});
  const canLock=!!(orientation?.lock && orientation?.unlock);
  const canFull=!!(root.requestFullscreen||root.webkitRequestFullscreen)&&
    (document.fullscreenEnabled??document.webkitFullscreenEnabled)!==false;
  const apple=/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  let enabled=!tapTap,turned=false,launching=false,launched=false;
  try {
    const saved=localStorage.getItem(preference);
    if(saved==='on'||saved==='off')enabled=saved==='on';
  } catch {/* private window */}
  const topLevel=window.top===window.self;
  const directionHelp=()=>display.standalone || (!canFull && topLevel);
  const automatic=()=>mobile && topLevel &&
    (display.standalone ? canLock : canFull);

  function render(){
    const {pending,active,locked,standalone,notice}=display;
    const manual=apple?'从控制中心关闭「竖排方向锁定」，再横握手机。':
      '打开系统的「自动旋转」，再横握手机。';
    const auto=automatic();
    $('wideHint').hidden=!mobile||(!auto&&!portrait());
    start.hidden=!auto;
    start.setAttribute('aria-checked',enabled);
    const label=standalone?'启航时锁定横屏':'启航时尝试全屏';
    start.setAttribute('aria-label',label);
    $('wideLabel').textContent=auto?label:'横握手机，视野更宽';
    $('wideSub').textContent=auto&&enabled?(canLock?'优先横屏驾驶':'横握手机驾驶'):
      '竖屏也能查阅日志';
    toggle.textContent=active?'退出全屏':directionHelp()?'屏幕方向':'全屏';
    toggle.setAttribute('aria-pressed',active);
    toggle.disabled=pending&&!active;
    $('screenNotice').textContent=notice || (turned?'方向已切换，点继续后再操作。':'');
    $('displayState').textContent=locked?'已锁定横屏':portrait()?'横屏驾驶':'已在横屏';
    $('turnHelp').textContent=(locked?'打开日志或科研舱会解除横屏锁定。':
      mobile?(portrait()?manual:'横握时可用双手驾驶。'):'可使用全屏扩大驾驶视野。')+
      (mobile?'转屏时驾驶会暂停，日志可竖屏阅读。':'按 Esc 可退出全屏。');
    enter.disabled=pending||locked;
    enter.hidden=standalone||active ? !canLock||!mobile : !canFull;
    enter.textContent=locked?'横屏已锁定':pending?'正在切换…':standalone||active?'锁定横屏':mobile?'全屏横向':'进入全屏';
    unlock.hidden=!locked;
    $('screenResult').textContent=notice || (!standalone&&!canFull?'当前页面不支持全屏，可直接游玩。':'');
    if(launching && launched && !pending){
      launching=false;
      if(notice && canPause())tell(notice);
    }
  }
  start.onclick=()=>{
    if(start.hidden)return;
    enabled=!enabled;
    try {localStorage.setItem(preference,enabled?'on':'off')} catch {/* this page only */}
    if(!enabled)display.unlock();
    render();
  };
  function open(){
    release();
    render();
    panel.showModal();
    panel.scrollTop=0;
  }
  $('openScreen').onclick=open;
  $('closeScreen').onclick=()=>panel.close();
  toggle.onclick=()=>{
    release();
    if(display.active)display.exit();
    else if(directionHelp())open();
    else display.enter({landscape:mobile});
  };
  enter.onclick=()=>display.enter({landscape:mobile});
  unlock.onclick=()=>display.unlock();
  function close(){
    turned=false;
    if(panel.open)panel.close();
    display.clearNotice();
    render();
  }

  // During a portrait launch the OS may rotate after the first flight
  // frame. Allow this one handoff only until the player takes control.
  let initialTurnUntil=0;
  function takeControl(){initialTurnUntil=0}
  const direction=()=>window.orientation??orientation?.angle;
  let vertical=portrait(),angle=direction(),paintedVertical=vertical;
  function turn(){
    if(!mobile || !innerWidth || !innerHeight)return;
    const next=portrait(),rotation=direction();
    if(vertical===next && rotation===angle)return;
    const initial=initialTurnUntil>performance.now() && (display.pending||display.locked) &&
      (vertical||!next);
    if(vertical!==next)display.clearNotice();
    vertical=paintedVertical=next;
    angle=rotation;
    release();
    if(!initial&&canPause()&&!document.hidden){
      turned=true;
      pause();
    }
    render();
  }
  // Some Safari versions only fire the legacy event. The orientation API
  // may fire before resize. A second notification never resumes the pilot.
  function resize(){
    if(!mobile||!innerWidth||!innerHeight)return;
    const next=portrait();
    if(topLevel && next!==vertical &&
        (!screen.width||!screen.height||next===(screen.height>screen.width)))turn();
    // Older iOS can keep screen.width portrait even after a real turn.
    // Follow the viewport for layout without pausing for a soft keyboard.
    if(paintedVertical!==next){
      paintedVertical=next;
      display.clearNotice();
      render();
    }
  }
  const fullscreenEvents=['fullscreenchange','webkitfullscreenchange'];
  for(const name of fullscreenEvents)document.addEventListener(name,release);
  window.addEventListener('pointerdown',takeControl,true);
  window.addEventListener('keydown',takeControl,true);
  window.addEventListener('resize',resize);
  window.addEventListener('orientationchange',turn);
  orientation?.addEventListener?.('change',turn);
  render();
  return {
    prepare(){
      if(!automatic()||!enabled)return;
      initialTurnUntil=portrait()&&canLock ? performance.now()+5000 : 0;
      launching=true;
      display.enter();
    },
    launched(restored){launched=true;if(!restored)launching=false;render()},
    motion(on){$('wideHint').classList.toggle('still',!on);panel.classList.toggle('still',!on)},
    get open(){return panel.open},
    reading(){
      turned=false;
      if(panel.open)panel.close();
      display.unlock();
    },
    close,
    dispose(){
      window.removeEventListener('pointerdown',takeControl,true);
      window.removeEventListener('keydown',takeControl,true);
      window.removeEventListener('resize',resize);
      window.removeEventListener('orientationchange',turn);
      orientation?.removeEventListener?.('change',turn);
      for(const name of fullscreenEvents)document.removeEventListener(name,release);
      display.dispose();
    }
  };
}
