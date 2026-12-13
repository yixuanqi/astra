import assert from 'node:assert/strict';
import test from 'node:test';
import {createSoundFocus} from '../src/audio-focus.mjs';

function rig() {
  const ctx={currentTime:3},levels={mechanical:.54,environment:.50,music:.84};
  function channel() {
    const events=[];
    return {events,gain:{
      value:1,
      cancelScheduledValues(t){while(events.at(-1)?.at>=t)events.pop();},
      setValueAtTime(value,at){events.push({value,at});},
      setTargetAtTime(value,at,tau){events.push({value,at,tau});},
    }};
  }
  const score=channel(),bed=channel();
  const focus=createSoundFocus(ctx,score,bed,levels);
  return {ctx,levels,score,bed,focus};
}

test('real audio time releases both background paths, even without a new frame',()=>{
  const {ctx,levels,score,bed,focus}=rig();
  focus.hold('environment',.4);
  assert.deepEqual(score.events,bed.events);
  assert.deepEqual(score.events.slice(-2),[
    {value:.63,at:3,tau:.023},{value:1,at:3.4,tau:.18},
  ]);
  assert.equal(focus.active,true);
  ctx.currentTime+=.05;
  focus.hold('mechanical',.7);
  assert.equal(bed.events.at(-1).at,3.75);
  ctx.currentTime=3.5;
  assert.equal(focus.active,true);
  ctx.currentTime=3.76;
  assert.equal(focus.active,false);
  assert.deepEqual(levels,{mechanical:.54,environment:.5,music:.84});
});

test('silent instruments cannot suppress other sounds; cancelling one keeps an audible return',()=>{
  const {ctx,levels,score,focus}=rig();
  levels.mechanical=0;
  focus.hold('mechanical',.7);
  assert.equal(focus.active,false);
  assert.equal(score.events.length,0);
  levels.mechanical=.27;
  focus.hold('mechanical',.5);
  assert.equal(score.events.at(-2).value,.815);
  focus.hold('environment',.7);
  ctx.currentTime=3.2;
  levels.environment=0;
  focus.clear('environment');
  assert.equal(score.events.at(-1).at,3.5);
  assert.equal(score.events.at(-2).value,.815);
  focus.clear();
  assert.equal(focus.active,false);
  assert.equal(score.events.at(-1).at,3.2);
  assert.equal(score.events.at(-1).value,1);
});
