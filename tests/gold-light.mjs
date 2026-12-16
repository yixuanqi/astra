import assert from 'node:assert/strict';
import {runLightTest} from './optical-light.mjs';

await runLightTest({
  target:'gold',
  verifyShot({mode,kind},data,name){
    if(mode==='tracks')assert.ok(kind===4?data.deltaGreen>10:data.deltaGreen<-2,name);
    else if(mode!=='touch')assert.ok(data.warmth>24,name);
  },
  verifyTier(tier,shot){
    assert.ok(shot(2,'glint').luma>shot(2,'reverse').luma+10,'sun reflection responds to viewing angle');
    assert.ok(shot(2,'glint').luma>shot(4,'glint').luma+30,'powder remains darker than the mirror');
    assert.ok(shot(2,'glint').luma>shot(3,'glint').luma+10,'cut facets reflect less than the mirror');
    assert.ok(shot(3,'glint').luma>shot(4,'glint').luma+12,'cut facets reflect more than powder');
    assert.ok(shot(3,'profile').contrast>12,'faceted rim remains visible');
    assert.ok(shot(2,'orbit').luma>shot(2,'crescent').luma+28,'backlit disc remains legible and darker');
  }
});
