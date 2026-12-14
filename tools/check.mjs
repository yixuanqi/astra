// Offline preflight. No package install, network access or execution of reference HTML.
import {readdirSync,readFileSync,statSync,mkdtempSync,rmdirSync,unlinkSync,writeFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {version} from '../src/version.mjs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../',import.meta.url));
const here=p=>resolve(root,p);
const read=p=>readFileSync(here(p),'utf8');
const stage=process.argv[2]||'prep';
const needs=p=>{if(!existsSync(here(p))) throw Object.assign(new Error('missing '+p),{pending:true})};
function prep(){
  assert(Number(process.versions.node.split('.')[0])>=20,'Node.js >=20 is required for the check tools');
  const locked=JSON.parse(read('sources.lock.json'));
  const expect=['references/gravity-lens.html','references/rocket-warp.html','references/star-courier.html'];
  assert.deepEqual(locked.map(s=>s.file),expect,'source list mismatch');
  for (const s of locked) {
    assert.match(s.commit,/^[a-f0-9]{40}$/);
    const src=readFileSync(here(s.file));
    const blob=createHash('sha1').update('blob '+src.length+'\0').update(src).digest('hex');
    assert.equal(blob,s.blob,s.file+' Git blob mismatch (check line endings)');
    for(const marker of s.markers)assert(src.includes(marker),'missing '+marker);
    console.log('OK',s.file,src.length+' bytes',blob);
  }
  for(const path of ['README.md','AGENTS.md',...readdirSync(here('docs')).filter(n=>n.endsWith('.md')).map(n=>'docs/'+n),'tools/flight-contract.mjs']){
    assert(statSync(here(path)).size>180,'empty or missing '+path);
    if(!path.endsWith('.md'))continue;
    const pages=read(path);
    assert(!pages.includes('\uFFFD'),'invalid UTF-8 '+path);
    for(const [,link] of pages.matchAll(/\]\(([^)]+)\)/g)){
      if(link.includes('://')||link.startsWith('#'))continue;
      assert(existsSync(resolve(here(path),'..',link.split('#')[0])),'bad local link in '+path+' -> '+link);
    }
  }
  for (const folder of ['src','tests','tools']) {
    for(const file of readdirSync(here(folder)).filter(n=>n.endsWith('.mjs'))) {
      const result=spawnSync(process.execPath,['--check',here(folder+'/'+file)],{encoding:'utf8'});
      assert.equal(result.status,0,result.stderr || ('syntax error in '+file));
    }
  }
  const pkg=JSON.parse(read('package.json')),lock=JSON.parse(read('package-lock.json'));
  assert.equal(pkg.version,version);
  assert.equal(pkg.version,lock.version);
  assert.equal(pkg.version,lock.packages[''].version);
  const tmp=mkdtempSync(join(root,'.astra-probe-'));
  const file=join(tmp,'probe');
  try{
    writeFileSync(file,'ok',{flag:'wx'});
    assert.equal(readFileSync(file,'utf8'),'ok');
  }finally{
    if(existsSync(file))unlinkSync(file);
    rmdirSync(tmp);
  }
  console.log('PASS PREP | Node '+process.versions.node+' | 3 source blobs, docs, local links, write access');
}
function web(){
  needs('package.json');
  const pkg=JSON.parse(read('package.json'));
  for(const script of ['build','test:browser']) {
    if(!pkg.scripts?.[script])throw Object.assign(new Error('missing npm script '+script),{pending:true});
  }
  for(const script of ['build','test:browser']) {
    const npmCLI=process.env.npm_execpath;
    const result=npmCLI
      ? spawnSync(process.execPath,[npmCLI,'run',script],{cwd:root,stdio:'inherit'})
      : process.platform==='win32'
        ? spawnSync('cmd.exe',['/d','/c','npm.cmd','run',script],{cwd:root,stdio:'inherit'})
        : spawnSync('npm',['run',script],{cwd:root,stdio:'inherit'});
    if(result.error)throw result.error;
    assert.equal(result.status,0,'npm run '+script+' failed');
    if(script==='build')assert(statSync(here('dist/index.html')).size>0,'empty dist/index.html');
  }
  console.log('PASS WEB COMMANDS | inspect screenshots and manual checklist separately');
}
try{
  assert(['prep','flight','web'].includes(stage),'usage: node tools/check.mjs [prep|flight|web]');
  prep();
  if(stage!=='prep'){
    needs('tests/flight-adapter.mjs');
    const {verifyFlight}=await import('./flight-contract.mjs');
    const {createFlightSession}=await import(new URL('../tests/flight-adapter.mjs',import.meta.url));
    verifyFlight(createFlightSession);
    console.log('PASS FLIGHT | numerical contract only');
  }
  if(stage==='web')web();
  if(stage==='prep')console.log('NOT RUN | flight and web. This does not verify a playable game.');
} catch(e){
  console.error(e.pending?'PENDING '+stage.toUpperCase():'FAIL '+stage.toUpperCase(),e.message);
  process.exitCode=e.pending?2:1;
}
