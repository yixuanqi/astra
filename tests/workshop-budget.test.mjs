import test from 'node:test';
import assert from 'node:assert/strict';
import {legacyRewards} from '../src/workshop.mjs';
import {candidate,compareBudgets,renderBudget,replay} from '../tools/workshop-budget.mjs';

const report=compareBudgets(),{audit,cases}=report;
const [single,triple,returnHome,missed,reverse,rich,short,exact,diverted,interleaved]=cases;
const totals=r=>[r.earned,r.spent,r.balance];

test('production costs and first results, pair-only book and actual satellite earnings stay separate',()=>{
  assert.deepEqual([audit.tech.length,audit.cost,audit.first],[20,384,416]);
  assert.equal(new Set(audit.pairs.map(p=>p.key)).size,33);
  assert.ok(audit.pairs.every(p=>p.sample===0&&p.pair===12));
  assert.equal(audit.fieldPoints,396);
  assert.deepEqual(audit.satellites.map(s=>s.id).sort(),['kiln','rime','shoal']);
  for(const s of audit.satellites){
    assert.deepEqual([s.scan,s.land,...s.sites.map(p=>p.balance)],[4,8,29,46,63]);
    for(const p of s.sites){
      assert.deepEqual([p.sample,p.pair],[legacyRewards.sample,legacyRewards.pair]);
      assert.ok(audit.pairs.some(f=>f.key===p.key));
    }
  }
  assert.equal(audit.satellitePoints,189);
});

test('identical inputs show when purchases first become possible, including zero-paying evidence',()=>{
  assert.deepEqual(single.legacy.first,{N1:2,element:4,gravity:6});
  assert.deepEqual(single.candidate.first,{N1:2,element:9});
  assert.deepEqual(single.candidate.rows.map(r=>r.points),[4,8,0,0,0,0,0,0,8,-20,4]);
  assert.deepEqual(totals(single.legacy),[67,20,47]);
  assert.deepEqual(totals(single.candidate),[24,20,4]);
  assert.deepEqual(single.candidate.rows.at(-1).missing.find(m=>m.key==='gravity'),{key:'gravity',short:36,needs:null});
  assert.equal(triple.candidate.first.gravity,18);
  assert.deepEqual(totals(triple.legacy),[189+8,60,137]);
  assert.deepEqual(totals(triple.candidate),[60+8,60,8]);
});

test('nine unscanned existing targets fill the 36 TP gap even with different hypothetical scan rewards',()=>{
  assert.equal(new Set(audit.scans.map(s=>s.id)).size,9);
  assert.equal(audit.scanPoints,36);
  const r=returnHome.candidate;
  assert.equal(r.rows.find(row=>row.key==='install:gravity').reason,'差36 TP');
  assert.equal(r.rows.at(-3).balance,40);
  assert.deepEqual(totals(r),[20+36+8,60,4]);
  const oldScans=audit.scans.map(s=>['known',s.id]);
  const repeated=replay({events:[...oldScans,...oldScans]},{...candidate,scan:0},audit.scans);
  assert.deepEqual(totals(repeated),[36,0,36]);
});

test('neither a surplus nor one line of evidence bypasses the other prerequisite',()=>{
  assert.deepEqual(rich.candidate.rows.slice(0,4).map(r=>r.reason),['缺地标一的材料','尚未安装','缺地标二的测线','尚未安装']);
  assert.ok(rich.candidate.rows.slice(0,4).every(r=>r.balance===200));
  assert.deepEqual(rich.candidate.rows.at(-1).installed,['S1','element','gravity']);
  assert.equal(missed.candidate.rows.find(r=>r.key==='install:gravity').reason,'缺地标二的测线');
  assert.deepEqual(missed.candidate.rows.at(-1).installed,['gravity']);
  assert.equal(reverse.candidate.rows.find(r=>r.key==='experiment:1').reason,'缺地标三配对');
  assert.ok(reverse.candidate.first.gravity<reverse.candidate.first.element);
  assert.deepEqual(reverse.candidate.rows.at(-1).installed,['N1','gravity','element']);
  assert.deepEqual(totals(reverse.candidate),[28,60,8]);
});

test('payment is atomic at the boundary, only the actual first measurement pays',()=>{
  assert.equal(short.candidate.rows[0].reason,'差1 TP');
  assert.deepEqual(totals(short.candidate.rows[1]),[0,0,19]);
  assert.deepEqual(totals(short.candidate),[8,20,7]);
  assert.equal(exact.candidate.first.element,0);
  assert.deepEqual(totals(exact.candidate),[0,20,0]);
  assert.deepEqual(diverted.candidate.rows.map(r=>r.points),[-12,0,0,16,-20,4]);
});

test('interleaved page events and return visits share keys and never duplicate payouts or purchases',()=>{
  for(const policy of ['legacy','candidate']){
    const r=interleaved[policy];
    assert.deepEqual(totals(r),totals(triple[policy]));
    assert.ok(r.rows.filter(row=>row.page==='乙页').every(row=>row.points===0&&row.reason==='已记账'));
    assert.deepEqual(r.rows.at(-1).installed,['element','gravity']);
    for(const key of ['install:element','measure:element','install:gravity','measure:gravity']){
      assert.equal(r.rows.filter(row=>row.key===key&&row.points!==0).length,1);
    }
  }
});

test('both ledgers and offline tables cover every ordered action without negative balances',()=>{
  const html=renderBudget(report);
  for(const {route,legacy,candidate} of cases){
    assert.ok(html.includes(route.name));
    assert.deepEqual(legacy.rows.map(r=>r.key),candidate.rows.map(r=>r.key));
    for(const r of [legacy,candidate]){
      let balance=r.initial.balance,earned=0,spent=0;
      assert.equal(r.rows.length,route.events.length);
      for(const row of r.rows){
        balance+=row.points;
        earned+=Math.max(0,row.points);
        spent+=Math.max(0,-row.points);
        assert.deepEqual(totals(row),[earned,spent,balance]);
        assert.ok(balance>=0&&html.includes(row.key));
        assert.equal(new Set(row.installed).size,row.installed.length);
      }
    }
  }
  assert.doesNotMatch(html,/undefined|NaN|<script|localStorage|https?:\/\//i);
});

test('incomplete policies and forged scope keys are rejected',()=>{
  assert.throws(()=>replay(single.route,{...candidate,pair:-1}),/invalid workshop rewards/);
  for(const event of [['sample',1,4],['scan','kiln'],['measure','element',1],['experiment',2,3]]){
    assert.throws(()=>replay({events:[event]},candidate),/无效模拟事件/);
  }
});
