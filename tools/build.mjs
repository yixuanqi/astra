import {copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {soundtrackFiles} from '../src/music-score.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
export const dist = join(root, 'dist');

// The installable web app needs a stable top-level URL. Keep these resources
// out of the self-contained document and the embedded trial package.
export const installFiles=new Set([
  'manifest.webmanifest','icons/astra-180.png','icons/astra-192.png',
  'icons/astra-512.png','icons/astra-maskable-512.png'
]);
export function withoutInstallMetadata(html){
  const result=html.replace(/  <!-- web-install -->[\s\S]*?<!-- \/web-install -->\r?\n/,'');
  if(result===html || result.includes('rel="manifest"'))throw Error('Expected web install metadata');
  return result;
}

// Shared allow-list for the distributable and preview server. Never publish
// the archived HTML, repository metadata, test fixtures or browser reports.
const assets = new Map([
  ...soundtrackFiles.map(path => [path, path]),
  ...Array.from(installFiles,path=>[path,path]),
  ...['index.html', 'src/version.mjs', 'src/welcome.css', 'src/welcome.mjs', 'src/backup.mjs', 'src/style.css', 'src/main.mjs', 'src/opening.mjs', 'src/flight.mjs', 'src/recovery.mjs', 'src/reentry.mjs', 'src/environment.mjs', 'src/encounters.mjs', 'src/tuning.mjs', 'src/catalog.mjs','src/workshop.mjs','src/satellite-data.mjs',
    'src/world.mjs', 'src/starlanes.mjs', 'src/orbit.mjs', 'src/navigation.mjs', 'src/surface.mjs', 'src/phenomena.mjs', 'src/camera.mjs', 'src/input.mjs', 'src/quality.mjs', 'src/perf-log.mjs', 'src/energy.mjs', 'src/energy.css',
    'src/display.mjs', 'src/landscape.mjs', 'src/landscape.css', 'src/install.mjs',
    'src/instruments.mjs', 'src/audio.mjs', 'src/audio-focus.mjs', 'src/lane-audio.mjs', 'src/surface-audio.mjs', 'src/sound-controls.mjs', 'src/foley.mjs', 'src/mechanical-motion.mjs', 'src/vehicle-motion.mjs', 'src/mechanics.mjs',
    'src/music-score.mjs', 'src/envelope.mjs', 'src/music-director.mjs', 'src/music.mjs', 'src/music-bank.mjs', 'src/journal.mjs', 'src/chart.mjs',
    'src/rover.mjs', 'src/rover-ui.mjs', 'src/survey-map.mjs', 'src/field-guide.mjs', 'src/ground.mjs', 'src/bay.mjs', 'src/buggy.mjs', 'src/echo-rig.mjs', 'src/echo-drive.mjs', 'src/rig-desk.mjs', 'src/rig.css', 'src/terrain.mjs', 'src/relief.mjs','src/cube-sphere.mjs', 'src/landforms.mjs',
    'src/rocket.mjs', 'src/sky.mjs', 'src/atlas.css', 'src/discovery-hud.css',
    'src/atlas.mjs', 'src/atlas-fog.mjs', 'src/stellar-art.mjs', 'src/discovery.mjs', 'src/research.mjs', 'src/field-research.mjs', 'src/laboratory.mjs',
    'src/micro.mjs','src/micro-desk.mjs','src/micro-art.mjs','src/micro.css',
    'src/satellite-material.mjs','src/satellite-science.mjs','src/satellite-desk.mjs','src/satellite.css',
    'src/ice-core.mjs','src/ice-desk.mjs','src/ice-trail.mjs','src/ice-art.mjs','src/ice.css','src/origin.mjs','src/origin-art.mjs','src/origin-desk.mjs','src/origin.css',
    'src/rift-hull.mjs','src/rift.mjs','src/rift-art.mjs','src/rift-study.mjs','src/rift-desk.mjs','src/rift.css',
    'src/diamond-science.mjs','src/diamond-desk.mjs',
    'src/gold-orbit.mjs','src/gold-science.mjs','src/gold-desk.mjs','src/gold.css',
    'src/ancient.mjs','src/ancient-evidence.mjs','src/ancient-desk.mjs','src/ancient.css',
    'src/strata.mjs','src/strata-desk.mjs','src/strata-art.mjs','src/strata.css',
    'src/remote-material.mjs','src/transit.mjs','src/routes.mjs','src/routes.css',
    'src/arrivals.mjs','src/survey.mjs',
    'src/galactic-seed.mjs','src/galactic-survey.mjs','src/galactic-desk.mjs','src/galactic.css',
    'src/outposts.mjs','src/outpost-model.mjs','src/outpost-desk.mjs','src/outpost.css',
    'src/voyage.mjs','src/voyage-lab.mjs','src/voyage-art.mjs','src/voyage.css',
    'src/cruise.mjs','src/cruise.css','src/deep-space.mjs','src/deep-lab.mjs','src/echo-case.mjs','src/deep-lab.css',
    'src/deep-atlas.mjs','src/deep-atlas.css','src/spectral-image.mjs',
    'src/lab-art.mjs', 'src/research.css', 'src/echo-bay.mjs', 'src/surface-lab.mjs', 'src/surface-lab.css',
    'src/dive.mjs','src/underwater.mjs','src/timing.mjs','src/rock.mjs','src/flyby.mjs','src/flyby-planner.mjs',
    'src/flight-lab.mjs','src/flight-lab.css'].map(path => [path, path]),
  ['vendor/three.module.min.js', 'node_modules/three/build/three.module.min.js'],
  ['vendor/LICENSE', 'node_modules/three/LICENSE'],
]);
const listeningPage='listen/index.html';
export const publicFiles = new Set([...assets.keys(),listeningPage]);

export function build() {
  for (const source of assets.values()) {
    if (!statSync(join(root, source)).size) throw new Error('Empty asset: ' + source);
  }
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const map = html.match(/<script\s+type=["']importmap["']\s*>([\s\S]*?)<\/script>/i);
  if (!map || JSON.parse(map[1]).imports?.three !== './vendor/three.module.min.js') {
    throw new Error('index.html must map three to ./vendor/three.module.min.js');
  }
  rmSync(dist, {force:true, recursive:true});
  for (const folder of ['src', 'vendor', 'music', 'listen', 'icons']) mkdirSync(join(dist, folder), {recursive:true});
  for (const [target, source] of assets) copyFileSync(join(root, source), join(dist, target));
  // The recordings belong only to the listening page. Embed them there
  // so chapter seeking works even on static hosts without byte ranges.
  let listening=readFileSync(join(root,listeningPage),'utf8');
  for (const name of ['machine','ocean','frozen']) {
    const audio=readFileSync(join(root,'listen',name+'.mp3')).toString('base64');
    listening=listening.replace('./'+name+'.mp3','data:audio/mpeg;base64,'+audio);
  }
  writeFileSync(join(dist,listeningPage),listening);
  console.log('Built ' + publicFiles.size + ' files in dist/');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) build();
