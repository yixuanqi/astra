import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publicFiles,installFiles,withoutInstallMetadata} from '../tools/build.mjs';

const asset=path=>readFileSync(new URL('../'+path,import.meta.url));
const html=asset('index.html').toString();
const manifest=JSON.parse(asset('manifest.webmanifest'));

test('installation stays in the game directory, including under a nested Pages path',()=>{
  assert.match(html,/<link rel="manifest" href="\.\/manifest\.webmanifest">/);
  assert.equal(manifest.short_name,'ASTRA');
  assert.equal(manifest.display,'standalone');
  assert.equal(manifest.orientation,'any');
  for(const path of ['/','/astra/','/PhotoGallery/astra/']){
    const base='https://example.com'+path;
    const url=new URL('./manifest.webmanifest',base+'index.html?start=flight&metrics=1');
    const launch=new URL(manifest.start_url,url);
    assert.equal(launch.href,base);
    assert.equal(new URL(manifest.scope,url).href,base);
    // Explicit relative IDs resolve at the origin root. Without one the
    // identity follows start_url and cannot claim a sibling app's scope.
    const id=manifest.id==null?launch:new URL(manifest.id,launch.origin);
    assert.equal(id.href,base);
    for(const icon of manifest.icons)assert.ok(new URL(icon.src,url).href.startsWith(base+'icons/'));
  }
});

test('both launcher sizes, the Android maskable icon and the Apple home icon ship as opaque square PNGs',()=>{
  assert.match(html,/<meta name="apple-mobile-web-app-capable" content="yes">/);
  assert.match(html,/<link rel="apple-touch-icon" sizes="180x180" href="\.\/icons\/astra-180\.png">/);
  const assets=new Map([['icons/astra-180.png',180]]);
  for(const [size,purpose] of [[192,'any'],[512,'any'],[512,'maskable']]){
    const entry=manifest.icons.find(i=>i.sizes===size+'x'+size && i.purpose===purpose);
    assert.equal(entry?.type,'image/png');
    assets.set(entry.src.replace(/^\.\//,''),size);
  }
  assert.equal(assets.size,4);
  for(const [path,size] of assets){
    const png=asset(path);
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(png.toString('ascii',12,16),'IHDR');
    assert.equal(png.readUInt32BE(16),size);
    assert.equal(png.readUInt32BE(20),size);
    assert.equal(png[25],2,'RGB without alpha');
  }
  assert.deepEqual(installFiles,new Set(['manifest.webmanifest',...assets.keys()]));
  for(const file of installFiles)assert.ok(publicFiles.has(file),file);
  assert.ok(publicFiles.has('src/install.mjs'));
});

test('portable and embedded builds remove the installation links without touching viewport or game entry',()=>{
  for(const source of [html,html.replace(/\r?\n/g,'\r\n')]){
    const packed=withoutInstallMetadata(source);
    assert.doesNotMatch(packed,/web-install|rel="manifest"|apple-touch-icon|mobile-web-app|\.webmanifest|\.\/icons\//);
    assert.match(packed,/viewport-fit=cover/);
    assert.match(packed,/src="\.\/src\/main\.mjs"/);
  }
});
