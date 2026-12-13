// The receiver and the probe stay on the player's original buses. Only the
// background paths run through these two gains. Hold/release in audio time,
// including when a long frame, an open panel or a paused clock delays draw().
export function createSoundFocus(ctx,score,bed,levels) {
  const until={mechanical:0,environment:0};
  function apply() {
    const now=ctx.currentTime;
    const end=Math.max(until.mechanical,until.environment);
    const strength=Math.max(until.mechanical>now?levels.mechanical/.54:0,
      until.environment>now?levels.environment/.50:0);
    for(const node of [score,bed]){
      const p=node.gain;
      const value=p.value;
      p.cancelScheduledValues(now);
      p.setValueAtTime(value,now);
      if(end>now && strength>0) {
        p.setTargetAtTime(1-.37*Math.min(1,strength),now,.023);
        p.setTargetAtTime(1,end,.18);
      }else p.setTargetAtTime(1,now,.08);
    }
  }
  function hold(bus,duration) {
    if(!levels[bus])return;
    const end=ctx.currentTime+duration;
    if(end<=until[bus])return;
    until[bus]=end;
    apply();
  }
  function clear(bus) {
    if(!bus||bus==='mechanical')until.mechanical=0;
    if(!bus||bus==='environment')until.environment=0;
    apply();
  }
  return {
    hold,clear,
    get active(){return Math.max(until.mechanical,until.environment)>ctx.currentTime;},
    get gain(){return bed.gain.value;},
  };
}
