// Build a self-contained itch.io ZIP from the same explicit runtime list as Pages.
// No publishing credentials, no globbing dist/ and no changes to the Pages build.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buffer} from 'node:stream/consumers';
import {fileURLToPath} from 'node:url';
import {yazl} from 'playwright-core/lib/zipBundle';
import {dist,publicFiles,installFiles,withoutInstallMetadata} from './build.mjs';
import {version,release} from '../src/version.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
assert.equal(JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version,version);
export const folder=join(root,'reports/trial');
export const archive='ASTRA-v'+version+'-itch.zip';
export const digest=data=>createHash('sha256').update(data).digest('hex');

export function trialFiles(){
  const files=new Map();
  for(const source of [...publicFiles].sort()){
    if(installFiles.has(source))continue;
    assert.match(source,/^(index\.html|listen\/index\.html|vendor\/(LICENSE|three\.module\.min\.js)|src\/[\w-]+\.(css|mjs)|music\/[\w-]+\.mp3)$/);
    // On a static game host, directory URLs can be forbidden. Use explicit
    // filenames and the widely mapped .js suffix for ES modules in this ZIP.
    const name=source.replace(/\.mjs$/,'.js');
    let data=readFileSync(join(dist,source));
    if(source==='index.html'||source.endsWith('.mjs')||source==='listen/index.html'){
      const code=data.toString('utf8')
        .replace(/(["']\.\.?\/[\w./-]+)\.mjs(?=["'])/g,'$1.js')
        .replace('href="./listen/"','href="./listen/index.html"')
        .replace('href="../"','href="../index.html"');
      data=Buffer.from(source==='index.html'?withoutInstallMetadata(code):code);
    }
    assert.ok(name.length<=240 && !files.has(name),name);
    assert.ok(data.length>0 && data.length<=200_000_000,name);
    files.set(name,data);
  }
  assert.ok(files.size<=1000 && files.has('index.html'));
  assert.ok(files.get('vendor/LICENSE').equals(readFileSync(join(root,'node_modules/three/LICENSE'))));
  assert.ok(files.get('index.html').includes('href="./listen/index.html"'));
  assert.ok(files.get('listen/index.html').includes('href="../index.html"'));
  return files;
}

async function compress(files){
  const zip=new yazl.ZipFile();
  const output=buffer(zip.outputStream);
  for(const [name,data] of files){
    // Fixed DOS timestamps, file order and modes, independent of checkout times.
    zip.addBuffer(data,name,{mtime:new Date(2000,0,1),forceDosTimestamp:true,mode:0o100644});
  }
  zip.end();
  return output;
}

// Keep the store copy and screenshots in a separate archive. Only captures
// supplied by this run may be included, never older files from reports/.
export async function packMedia(captures){
  const notes=readFileSync(join(root,'docs/45-trial.md'),'utf8');
  const copy=notes.match(/<!-- listing -->([\s\S]+?)<!-- \/listing -->/)?.[1].trim();
  assert.ok(copy?.includes(release),'Check the trial page version and release name');
  const files=new Map([['listing.md',Buffer.from(copy+'\n')]]);
  for(const [name,png] of captures)files.set(name,png);
  const name='ASTRA-v'+version+'-media.zip';
  const data=await compress(files);
  writeFileSync(join(folder,name),data);
  return {name,sha256:digest(data),entries:[...files.keys()]};
}

async function pack(tapTap){
  const files=trialFiles();
  const name=tapTap?'ASTRA-v'+version+'-taptap.zip':archive;
  if(tapTap){
    const html=files.get('index.html').toString('utf8').replace('<html ', '<html data-channel="taptap" ');
    assert.ok(html.includes('data-channel="taptap"'));
    files.set('index.html',Buffer.from(html));
  }
  const bytes=[...files.values()].reduce((sum,data)=>sum+data.length,0);
  assert.ok(bytes<=500_000_000);
  const web=await compress(files);
  const single=readFileSync(join(root,'offline/ASTRA.html'));
  assert.ok(single.includes(files.get('vendor/LICENSE')));
  const metadata={version,release,archive:name,entries:files.size,bytes,zipBytes:web.length,
    offlineBytes:single.length,sha256:{[name]:digest(web),'offline/ASTRA.html':digest(single)}};
  mkdirSync(folder,{recursive:true});
  writeFileSync(join(folder,name),web);
  writeFileSync(join(folder,tapTap?'taptap-manifest.json':'manifest.json'),JSON.stringify(metadata,null,2)+'\n');
  console.log('Built reports/trial/'+name,metadata);
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))await pack(process.argv.includes('--taptap'));
