import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';

export function launchBrowser({hardware = false} = {}) {
  // Select a native WebGL backend for local, full-suite runs without
  // changing any route, viewport, clock, assertion or CI default.
  if(process.env.ASTRA_RENDERER==='hardware')hardware=true;
  const executablePath = process.env.CHROME_BIN || (process.platform === 'win32' ?
    [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).map(dir => join(dir,'Google/Chrome/Application/chrome.exe')).find(existsSync)
    : undefined);
  return chromium.launch({headless:true, executablePath:executablePath || chromium.executablePath(),
    args:['--enable-webgl','--enable-precise-memory-info', ...(hardware ? ['--enable-gpu'] :
      ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])]});
}
