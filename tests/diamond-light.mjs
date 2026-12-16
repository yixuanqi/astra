import assert from 'node:assert/strict';
import {runLightTest} from './optical-light.mjs';

await runLightTest({
  target:'diamond',
  verifyShot({mode},data,name){
    if(['left','right','cross'].includes(mode)){
      assert.ok(data.formations>0&&data.formations<256,name);
      assert.ok(data.warmth<-10,name);
      assert.ok(data.contrast>8,name);
    }
  },
  verifyTier(tier,shot){
    assert.ok(shot(2,'orbit').luma>shot(2,'crescent').luma+28,'sunlit side is brighter');
    for(const side of ['left','right','cross']){
      assert.ok(shot(2,side).changed>1000,'rays bend inside the pillars');
      assert.ok(shot(4,side).changed>1000,'rays bend in the cleavage planes');
      assert.ok(shot(3,side).changed<shot(2,side).changed/2,'hazy grains diffuse the bands');
    }
  }
});
