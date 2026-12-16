// Package an existing build without starting a server or modifying dist/.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, posix} from 'node:path';
import {soundtrackFiles} from '../src/music-score.mjs';
import {dist, publicFiles, withoutInstallMetadata} from './build.mjs';

function read(path) {
  const file = posix.normalize(path);
  if (!publicFiles.has(file)) throw new Error('Unexpected asset in offline build: ' + path);
  return readFileSync(join(dist, file), 'utf8');
}
const asModule = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const html = withoutInstallMetadata(read('index.html'));
const styles = /<link rel="stylesheet" href="([^"]+)">/g;
const map = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
const entry = html.match(/<script type="module" src="([^"]+)"><\/script>/);
if (!html.match(styles) || !map || !entry) throw new Error('Expected stylesheet, import map and entry module in dist/index.html');

const {imports} = JSON.parse(map[1]);
const license = read(posix.join(posix.dirname(imports.three), 'LICENSE'));
for (const [name, path] of Object.entries(imports)) imports[name] = asModule(read(path));

// A data URL has no parent directory. Give each local static import a stable
// bare name, keeping one module instance even when several files import it.
function inlineModule(path) {
  return read(path).replace(/\b(?:from|import)\s*(['"])(\.\.?\/[^'"]+)\1/g, (statement, quote, relative) => {
    const file = posix.join(posix.dirname(path), relative);
    const key = 'astra/' + file;
    if (!Object.hasOwn(imports, key)) {
      imports[key] = null; // Reserve before visiting to handle cycles.
      imports[key] = asModule(inlineModule(file));
    }
    return statement.replace(relative, key);
  });
}
const main = inlineModule(entry[1]).replace(/<\/script/gi, '<\\/script');
// Inert data blocks keep audio out of import maps and JavaScript parsing.
// Decode only the selected cue, using the same path keys as the web build.
const music = soundtrackFiles.map(path => {
  if (!publicFiles.has(path)) throw new Error('Unexpected music asset '+path);
  const data = readFileSync(join(dist,path)).toString('base64');
  return '<script type="application/octet-stream" id="'+path+'">'+data+'</script>';
}).join('\n');
const packed = html
  .replace(/<a id="listenLink"[^>]*>[^<]*<\/a>/, '')
  .replace(styles, (_,path) => '<style>\n' + read(path) + '\n</style>')
  .replace(map[0], () => '<!-- Three.js\n' + license + '\n-->\n<script type="importmap">' +
    JSON.stringify({imports}) + '</script>')
  .replace(entry[0], () => music + '\n<script type="module">\n' + main + '\n</script>');
const folder = new URL('../offline/', import.meta.url);
mkdirSync(folder, {recursive:true});
writeFileSync(new URL('ASTRA.html', folder), packed);
console.log('Built offline/ASTRA.html (' + Buffer.byteLength(packed) + ' bytes)');
