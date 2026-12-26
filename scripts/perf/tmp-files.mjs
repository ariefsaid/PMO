// First visit per page: new browser profile, saved sign-in, CPU 4x, shared slow link. Arms alternate order each round.
// env: ARMS=name:port,... N=rounds PAGES=a,b OUT=file.json SHOT=1
import { createRequire } from 'node:module'; import fs from 'node:fs';
const { chromium } = createRequire(process.cwd()+'/pmo-portal/package.json')('@playwright/test');
const arms=process.env.ARMS.split(',').map(a=>a.split(':')); const N=+(process.env.N??8);
const pid='d89f6efa-5031-4808-92f7-12ad52b468d9'; const all=JSON.parse(fs.readFileSync(process.env.PAGES_FILE));
const want=(process.env.PAGES??Object.keys(all).join(',')).split(',');
const probe=()=>{ const s=window.__p={ready:null,first:null,row:null,busyWhat:{},h1:null,lcp:0,long:0};
  try{ new PerformanceObserver(l=>{for(const e of l.getEntries()) s.lcp=e.startTime}).observe({type:'largest-contentful-paint',buffered:true}); new PerformanceObserver(l=>{for(const e of l.getEntries()) s.long+=e.duration}).observe({type:'longtask',buffered:true}); }catch{}
  const vis=e=>{const r=e.getBoundingClientRect(); return r.width>0&&r.height>0&&r.top<innerHeight};
  const tick=()=>{ const m=document.querySelector('main'); const h=m&&[...m.querySelectorAll('h1')].some(e=>e.textContent.trim());
    if(h&&s.h1===null) s.h1=performance.now();
    const busy=!h||[...m.querySelectorAll('[aria-busy="true"],.animate-pulse,[data-slot="skeleton"],[data-first-content="pending"]')].some(vis);
    if(s.row===null&&m&&[...m.querySelectorAll('table tbody tr td')].some(e=>vis(e)&&/\w{2,}/.test(e.textContent)&&!e.querySelector('.animate-pulse,[data-slot="skeleton"]'))) s.row=performance.now(); if(!busy&&s.first===null) s.first=performance.now(); if(h&&busy) for(const e of m.querySelectorAll('[aria-busy="true"],.animate-pulse,[data-slot="skeleton"],[data-first-content="pending"]')) if(vis(e)){const k=(e.closest('[id],[aria-label],section')?.id||'')+'|'+(e.closest('[aria-label]')?.getAttribute('aria-label')||'')+'|'+String(e.className).slice(0,60); s.busyWhat[k]=Math.round(performance.now());} if(busy) s.ready=null; else if(s.ready===null) s.ready=performance.now(); };
  setInterval(tick,50); };
const b=await chromium.launch({args:['--ignore-certificate-errors']}); const st={}; const V={viewport:{width:1440,height:900},ignoreHTTPSErrors:true};
for(const [n,p] of arms){ const c=await b.newContext(V),q=await c.newPage(); await q.goto(`https://127.0.0.1:${p}/login`); await q.locator('input[type=email]').fill('admin@acme.test'); await q.locator('input[type=password]').fill('Passw0rd!dev'); await q.locator('button[type=submit]').click(); await q.waitForURL(u=>!String(u).includes('login'),{timeout:60000}); await q.waitForTimeout(3000); st[n]=await c.storageState(); await c.close(); }
const med=a=>{a=[...a].sort((x,y)=>x-y); return Math.round((a[(a.length-1)>>1]+a[a.length>>1])/2)}; const raw=[];
for(const pg of want){ for(let i=0;i<N;i++){ const o=arms.map((_,k)=>arms[(k+i)%arms.length]); for(const [n,p] of o){
  const c=await b.newContext({...V,storageState:st[n]}),q=await c.newPage(); await q.addInitScript(probe); if(['procurement','issues','companies'].includes(pg)) await q.addInitScript(()=>{window.__needRow=true}); const s=await c.newCDPSession(q); await s.send('Emulation.setCPUThrottlingRate',{rate:4});
  const rq=[],slow=[]; c.on('requestfinished',r=>{const x=r.timing(); if(x.responseEnd>900) slow.push([Math.round(x.responseEnd),r.serviceWorker()?'sw':'pg',new URL(r.url()).pathname.split('/').pop()])}); const t=Date.now(); c.on('request',r=>{const u=new URL(r.url()); rq.push([Date.now()-t,r.serviceWorker()?'sw':'pg',u.pathname.split('/').slice(-2).join('/')])});
  await q.goto(`https://127.0.0.1:${p}${all[pg]}`,{waitUntil:'commit'});
  let ok=true; try{ await q.waitForFunction(()=>window.__p.ready!==null&&(!window.__needRow||window.__p.row!==null)&&performance.now()-window.__p.ready>400,null,{timeout:45000,polling:100}); }catch{ ok=false; }
  const r=await q.evaluate(()=>window.__p); if(process.env.SHOT&&i===0) await q.screenshot({path:`${process.env.SHOT}/${pg}-${n}.png`});
  const js=rq.filter(x=>x[2].endsWith('.js')&&x[0]<r.ready); raw.push({pg,arm:n,i,ok,...r,pgjs:js.filter(x=>x[1]==='pg').length,swjs:js.filter(x=>x[1]==='sw').length,rq,slow}); await c.close(); } }
  for(const [n] of arms){ const R=raw.filter(x=>x.pg===pg&&x.arm===n), g=R.filter(x=>x.ok); console.log(pg.padEnd(12),n.padEnd(6),'row',g.some(x=>x.row)?med(g.map(x=>x.row??99999)):'-','first',g.length?med(g.map(x=>x.first)):'-','settled',g.length?med(g.map(x=>x.ready)):'-','h1',g.length?med(g.map(x=>x.h1)):'-','lcp',g.length?med(g.map(x=>x.lcp)):'-','long',g.length?med(g.map(x=>x.long)):'-','pgjs',g.length?med(g.map(x=>x.pgjs)):'-','swjs',g.length?med(g.map(x=>x.swjs)):'-','failed',R.length-g.length); }
  for(const [n] of arms.slice(1)){ const base=arms[0][0]; const d=[]; for(let i=0;i<N;i++){const a=raw.find(x=>x.pg===pg&&x.arm===base&&x.i===i),z=raw.find(x=>x.pg===pg&&x.arm===n&&x.i===i); if(a?.ok&&z?.ok)d.push((z.row??z.first)-(a.row??a.first))} console.log('  ',n,'minus',base,d.length?med(d):'-','faster in',d.filter(x=>x<0).length,'of',d.length); }
  if(process.env.OUT) fs.writeFileSync(process.env.OUT,JSON.stringify(raw)); }
await b.close();
