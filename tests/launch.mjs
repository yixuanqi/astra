import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';

// In virtual-clock replays, fast-forward can enqueue a long burst of WebGL
// work before the compositor catches up. Drain it in short batches before
// a screenshot or navigation. Never use this on a performance route.
export async function stepRenderedFrames(page,count) {
  for(let i=1;i<=count;i++) {
    await page.clock.fastForward(100);
    if(i%8===0 || i===count)await page.locator('#space').evaluate(canvas=>{
      const gl=canvas.getContext('webgl2');
      if(!gl || gl.isContextLost())throw Error('WebGL unavailable during replay');
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
      const error=gl.getError();
      if(error!==gl.NO_ERROR)throw Error('WebGL readback error '+error);
    });
  }
}

export function launchBrowser(options) {
  return chromium.launch(browserOptions(options));
}

export function browserOptions({hardware = false} = {}) {
  // Select a native WebGL backend for local, full-suite runs without
  // changing any route, viewport, clock, assertion or CI default.
  if(process.env.ASTRA_RENDERER==='hardware')hardware=true;
  const executablePath = process.env.CHROME_BIN || (process.platform === 'win32' ?
    [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).map(dir => join(dir,'Google/Chrome/Application/chrome.exe')).find(existsSync)
    : undefined);
  return {headless:true, executablePath:executablePath || chromium.executablePath(),
    args:['--enable-webgl','--enable-precise-memory-info', ...(hardware ? ['--enable-gpu'] :
      ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])]};
}
