import {levels} from './audio.mjs';

const $=id=>document.getElementById(id);
const muteKey='astra:muted:1';

export function createSoundControls(sound,state,rover,ui) {
  const bar=$('listenStart'),button=$('sound');
  // A missing Web Audio implementation cannot be fixed by another tap.
  // Keep this local to the current browser, without saving a mute preference.
  if(!sound.available){
    const title=$('titleSound');
    title.disabled=button.disabled=$('mixToggle').disabled=true;
    button.textContent=title.querySelector('span').textContent='声音不可用';
    button.title=title.title='当前浏览器缺少游戏音频接口';
    $('hud').dataset.sound='false';
    bar.hidden=true;
    const label=()=>$('resume').textContent=$('opening').hidden?'继续飞行':'返回主菜单';
    sound.onChange=label;
    label();
    return {engage(){},toggle(){ui.tell(button.title)},closeMixer(){}};
  }
  let muted=false,dismissed=false,failed=false,chime=false;
  try { muted=localStorage.getItem(muteKey)==='1'; } catch { /* Session only. */ }
  function remember(value) {
    muted=value;
    try {
      if (muted) localStorage.setItem(muteKey,'1');
      else localStorage.removeItem(muteKey);
    } catch { /* Session only. */ }
  }
  const silent=()=>Object.values(sound.volumes).every(value=>value===0);
  function render() {
    // An intentional menu suspension is different from a blocked resume.
    const retry=failed || (sound.enabled && !sound.running && !sound.paused);
    const zero=silent();
    const on=sound.enabled && !retry;
    $('hud').dataset.sound=on;
    button.setAttribute('aria-pressed',String(on));
    button.textContent=retry?'重试开声':on?(zero?'音量为零':'声音 · 开'):muted?'已静音':'开启声音';
    $('restoreMix').hidden=!zero;
    const title=$('titleSound');
    title.setAttribute('aria-pressed',String(on && !zero));
    title.querySelector('span').textContent=zero?'恢复音量':retry?'重试开声':on?'声音已开':muted?'已静音':'开启声音';
    $('resume').textContent=!$('opening').hidden ? '返回主菜单' :
      on && !zero ? '继续飞行并恢复声音' : '继续飞行';
    bar.hidden=!retry && (on || dismissed);
    $('soundAction').textContent=zero?'恢复音量':retry?'重试开声':'开启声音';
    $('soundHint').textContent=zero?'三项音量均为零':retry?'请点按开启声音':muted?'已记住静音选择':'驾驶时自动开启';
    $('quietFlight').textContent=muted?'保持静音':'静音';
    if (chime && sound.running && !sound.paused) {
      chime=false;
      sound.check();
    }
  }
  sound.onChange=render;
  function enable(confirm) {
    failed=false;
    if (!sound.enabled) chime=confirm;
    try {
      sound.setEnabled(true,state,rover.state);
      if (muted) remember(false);
    } catch {
      failed=true;
      ui.tell('声音未启动，请点按重试');
    }
    render();
  }
  function mute() {
    remember(true);
    dismissed=true;
    failed=chime=false;
    sound.setEnabled(false);
    render();
    ui.tell('已静音　·　可在设置中开启');
  }
  function toggle() {
    if (sound.enabled && (sound.running || sound.paused)) return mute();
    if (silent()) {
      if (sound.paused) showMixer(true);
      else ui.tell('音量为零　·　请在设置中调节');
    }
    enable(!sound.paused);
  }
  function engage(event) {
    if (!event.isTrusted || sound.paused || sound.running) return;
    if (muted || silent()) {
      if (!dismissed) {
        dismissed=true;
        render();
        ui.tell(muted?'已静音　·　可在设置中开启':'音量为零　·　请在设置中调节');
      }
      return;
    }
    // Let real thrust and scan transients speak for themselves.
    enable(event.currentTarget===$('space') || event.currentTarget===$('hide') || event.code==='KeyH');
  }
  $('titleSound').onclick=()=>{
    if (!silent()) return toggle();
    restore();
    enable(true);
  };
  $('quietFlight').onclick=mute;
  button.onclick=toggle;
  $('enableFlightSound').onclick=()=>{
    if (silent()) restore();
    enable(true);
  };

  function showMixer(open) {
    $('mixToggle').setAttribute('aria-expanded',String(open));
    $('mixer').hidden = !open;
  }
  $('mixToggle').onclick = event=>{
    showMixer($('mixer').hidden);
    if (!$('mixer').hidden) {
      if (!event.detail) $('musicVolume').focus({preventScroll:true});
      $('resume').scrollIntoView({block:'nearest'});
    }
  };
  function restore() {
    for (const [name,level] of Object.entries(levels)) {
      const slider=$(name+'Volume');
      slider.value=Math.round(100*level);
      slider.oninput();
    }
  }
  $('restoreMix').onclick=()=>{
    restore();
    if (!sound.enabled && !muted) enable(false);
  };
  for (const channel of Object.keys(levels)) {
    const slider = $(channel+'Volume'), output = slider.nextElementSibling;
    slider.value = Math.round(sound.volumes[channel]*100);
    function showValue() {
      output.value = slider.value+'%';
      slider.setAttribute('aria-valuetext',output.value);
    }
    showValue();
    slider.oninput = ()=>{
      sound.setVolume(channel,slider.valueAsNumber/100);
      showValue();
      render();
    };
  }
  render();
  return {engage,toggle,closeMixer:()=>showMixer(false)};
}
