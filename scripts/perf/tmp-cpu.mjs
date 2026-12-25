// throw-away: which parts of the app use the processor before the heading shows (readable build)
import { createRequire } from 'node:module'; import fs from 'node:fs';
const { chromium } = createRequire(process.cwd()+'/pmo-portal/package.json')('@playwright/test');
const port=process.argv[2], all=JSON.parse(fs.readFileSync(process.env.PAGES_FILE)), V={viewport:{width:1440,height:900},ignoreHTTPSErrors:true};
const b=await chromium.launch({args:['--ignore-certificate-errors']}); let c=await b.newContext(V),q=await c.newPage();
await q.goto(`https://127.0.0.1:${port}/login`); await q.locator('input[type=email]').fill('admin@acme.test'); await q.locator('input[type=password]').fill('Passw0rd!dev'); await q.locator('button[type=submit]').click(); await q.waitForURL(u=>!String(u).includes('login'),{timeout:60000}); await q.waitForTimeout(2500); const st=await c.storageState(); await c.close();
for(const pg of process.argv.slice(3)){ c=await b.newContext({...V,storageState:st}); q=await c.newPage(); const s=await c.newCDPSession(q); await s.send('Emulation.setCPUThrottlingRate',{rate:4}); await s.send('Performance.enable'); await s.send('Profiler.enable'); await s.send('Profiler.setSamplingInterval',{interval:250});
 await s.send('Profiler.start'); await q.goto(`https://127.0.0.1:${port}${all[pg]}`,{waitUntil:'commit'}); await q.waitForFunction(()=>document.querySelector('main h1'),null,{timeout:45000}); const h=await q.evaluate(()=>performance.now()); const m=Object.fromEntries((await s.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));
 const {profile:p}=await s.send('Profiler.stop'); await c.close(); fs.writeFileSync(`${process.env.HOME}/tmp/filesab/${pg}.cpuprofile`,JSON.stringify(p));
 const N=new Map(p.nodes.map(n=>[n.id,n])),par=new Map(); for(const n of p.nodes) for(const k of n.children??[]) par.set(k,n.id); const S={},T={},F={};
 p.samples.forEach((id,i)=>{ const ms=p.timeDeltas[i]/1000,f=N.get(id).callFrame,file=f.url.split('/').pop().replace(/-[\w-]{8}\.js.*/,''); if(f.functionName==='(idle)')return; F[file||f.functionName]=(F[file||f.functionName]??0)+ms; const k=f.functionName+' '+file; S[k]=(S[k]??0)+ms; const seen=new Set(); for(let y=id;y;y=par.get(y)){const g=N.get(y).callFrame,n=g.functionName+' '+g.url.split('/').pop().replace(/-[\w-]{8}\.js.*/,''); if(!seen.has(n)){seen.add(n);T[n]=(T[n]??0)+ms;}} });
 const top=(o,n,re)=>Object.entries(o).filter(([k])=>!re||re.test(k)).sort((x,y)=>y[1]-x[1]).slice(0,n).map(([k,v])=>'  '+String(Math.round(v)).padStart(5)+' '+k).join('\n');
 console.log(`\n#### ${pg} heading ${Math.round(h)} ms`, Object.fromEntries(['TaskDuration','ScriptDuration','RecalcStyleDuration','LayoutDuration','V8CompileDuration','LayoutCount','RecalcStyleCount'].map(k=>[k,k.endsWith('Count')?m[k]:Math.round((m[k]??0)*1000)])));
 console.log('BY FILE\n'+top(F,16)); console.log('SELF\n'+top(S,30)); console.log('PARTS\n'+top(T,75,/^(use[A-Z]|[A-Z][a-z]\w+ |on|create|init|apply|\w+ (app|index|route|Companies|ProjectDetail))/));
}
await b.close();
