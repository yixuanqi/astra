// Local analysis only. Accept anonymous performance exports, never backups.
// Summing intervals weights slow and fast windows correctly. Percentile
// values themselves cannot be averaged to obtain a longer-window P95.
import {readFileSync,statSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export function aggregate(samples){
  const sum=name=>samples.reduce((total,s)=>total+s[name],0);
  const activeMs=sum('activeMs'),stalls=sum('stalls'),intervals=sum('intervals'),over40=sum('over40');
  if(!activeMs||!intervals)throw Error('所选区间没有完整的飞行记录。');
  return {activeMs,stalls,perMinute:60000*stalls/activeMs,fps:1000*intervals/activeMs,
    intervals,over40,p95Within40:20*over40<=intervals,
    worstWindowP95:Math.max(...samples.map(s=>s.p95Ms))};
}

export function review(log,from=0,to=log?.activeMs){
  if(log?.format!=='astra-performance'||log.schema!==1||!Array.isArray(log.samples)||
      log.samples.length>900||!Number.isFinite(log.activeMs))throw Error('请使用「续航与性能」导出的 JSON。');
  if(!Number.isFinite(from)||!Number.isFinite(to)||from<0||to<=from||to>log.activeMs)
    throw Error('请在实际飞行时长内选择起止分钟。');
  const selected=[];
  let previous=null;
  for(const s of log.samples){
    if(!s||![s.atMs,s.activeMs,s.p95Ms].every(v=>Number.isFinite(v)&&v>=0)||
      ![s.intervals,s.stalls,s.over40].every(v=>Number.isSafeInteger(v)&&v>=0)||
      s.stalls>s.over40||s.over40>s.intervals||s.atMs>log.activeMs||
      (previous!==null && (s.atMs<=previous || Math.abs(s.atMs-s.activeMs-previous)>.005)))
      throw Error('报告存在缺失或无效的采样区间。');
    previous=s.atMs;
    if(s.intervals && s.atMs-s.activeMs>=from-.005 && s.atMs<=to)selected.push(s);
  }
  const stats=aggregate(selected);
  const unique=key=>[...new Set(selected.map(s=>s[key]))];
  const minmax=key=>{
    const values=selected.map(s=>s[key]).filter(Number.isFinite);
    return values.length?[Math.min(...values),Math.max(...values)]:null;
  };
  const first=selected[0],last=selected.at(-1);
  return {
    version:log.version,sampleWindows:selected.length,fromMs:first.atMs-first.activeMs,toMs:last.atMs,
    earlierWindowsDropped:log.sampleCount>log.samples.length,...stats,
    modes:unique('mode'),caps:unique('cap'),scenes:unique('scene'),scale:minmax('scale'),
    width:minmax('width'),height:minmax('height'),programs:minmax('programs'),textures:minmax('textures'),
    geometries:minmax('geometries'),heapBytes:minmax('heapBytes'),maxSaveMs:minmax('maxSaveMs')?.[1],
    maxTransitionMs:minmax('maxTransitionMs')?.[1]
  };
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try {
    const [file,from,to]=process.argv.slice(2);
    if(!file||!statSync(file).isFile()||statSync(file).size>4*1024*1024)
      throw Error('用法 npm run perf:review -- 报告.json [起始分钟] [结束分钟]，文件上限 4 MiB。');
    const result=review(JSON.parse(readFileSync(file,'utf8')),from===undefined?0:60000*Number(from),
      to===undefined?undefined:60000*Number(to));
    console.log(JSON.stringify(result,null,2));
  }catch(e){
    console.error(e instanceof SyntaxError?'报告不是完整 JSON。':e.message);
    process.exitCode=1;
  }
}
