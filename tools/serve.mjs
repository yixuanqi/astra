import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {extname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build, dist, publicFiles} from './build.mjs';

const types = {
  '.html':'text/html; charset=utf-8', '.mjs':'text/javascript; charset=utf-8',
  '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.webmanifest':'application/manifest+json', '.png':'image/png', '.mp3':'audio/mpeg'
};
const mounts = ['/PhotoGallery/astra/', '/astra/', '/'];

async function serve(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.writeHead(405, {Allow:'GET, HEAD'}).end();
  }
  const [path, query] = req.url.split(/\?(.*)/s, 2);
  const redirect = mounts.find(prefix => path + '/' === prefix);
  if (redirect) return res.writeHead(308, {Location:redirect + (query ? '?' + query : '')}).end();
  const mount = mounts.find(prefix => path.startsWith(prefix));
  const relative = mount && path.slice(mount.length);
  const file = relative==='listen/' ? 'listen/index.html' : relative || 'index.html';
  if (file === 'favicon.ico') return res.writeHead(204).end();
  if (!publicFiles.has(file)) return res.writeHead(404).end();
  try {
    const data = await readFile(join(dist, file));
    res.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'text/plain; charset=utf-8',
      'Content-Length': data.length,
      'Cache-Control':'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (err) {
    console.error(err.message);
    res.writeHead(500).end();
  }
}

export async function startServer(port = 0) {
  const server = createServer(serve);
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return {server, url:'http://127.0.0.1:' + server.address().port + '/'};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  build();
  const {url} = await startServer(Number(process.env.PORT ?? 4173));
  console.log('ASTRA ' + url);
}
