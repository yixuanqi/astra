import {copyFileSync, mkdirSync, readFileSync, rmSync, statSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {musicFiles} from '../src/music-score.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
export const dist = join(root, 'dist');

// Shared allow-list for the distributable and preview server. Never publish
// the archived HTML, repository metadata, test fixtures or browser reports.
const assets = new Map([
  ...musicFiles.map(path => [path, path]),
  ...['index.html', 'src/style.css', 'src/main.mjs', 'src/flight.mjs', 'src/recovery.mjs', 'src/environment.mjs', 'src/encounters.mjs', 'src/tuning.mjs', 'src/catalog.mjs',
    'src/world.mjs', 'src/orbit.mjs', 'src/navigation.mjs', 'src/surface.mjs', 'src/phenomena.mjs', 'src/camera.mjs', 'src/input.mjs', 'src/quality.mjs',
    'src/instruments.mjs', 'src/audio.mjs', 'src/foley.mjs', 'src/mechanical-motion.mjs', 'src/vehicle-motion.mjs', 'src/mechanics.mjs',
    'src/music-score.mjs', 'src/music-director.mjs', 'src/music.mjs', 'src/music-bank.mjs', 'src/journal.mjs', 'src/chart.mjs',
    'src/rover.mjs', 'src/rover-ui.mjs', 'src/survey-map.mjs', 'src/ground.mjs', 'src/bay.mjs', 'src/buggy.mjs', 'src/terrain.mjs', 'src/landforms.mjs',
    'src/rocket.mjs', 'src/sky.mjs'].map(path => [path, path]),
  ['vendor/three.module.min.js', 'node_modules/three/build/three.module.min.js'],
  ['vendor/LICENSE', 'node_modules/three/LICENSE'],
]);
export const publicFiles = new Set(assets.keys());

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
  for (const folder of ['src', 'vendor', 'music']) mkdirSync(join(dist, folder), {recursive:true});
  for (const [target, source] of assets) copyFileSync(join(root, source), join(dist, target));
  console.log('Built ' + assets.size + ' files in dist/');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) build();
