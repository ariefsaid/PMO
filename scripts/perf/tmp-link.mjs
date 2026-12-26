// One shared slow link (165 ms, 1,012,500 B/s down) in front of the app servers AND Supabase, so the service
// worker and the page compete for the same bandwidth. CDP throttling does not reach the worker.
// usage: node slow-link.mjs listen:target [listen:target ...]
import net from 'node:net';
const RATE=1_012_500, LAT=165; let free=0;
for (const pair of process.argv.slice(2)) { const [l,t]=pair.split(':').map(Number);
  net.createServer(c=>{ const s=net.connect(t,'127.0.0.1'); c.setNoDelay(); s.setNoDelay();
    c.on('data',d=>s.write(d)); 
    const q=[]; const pump=()=>{ while(q.length&&q[0][0]<=Date.now()){ const [,d]=q.shift(); if(c.destroyed) return; d?c.write(d):c.end(); } if(q.length) setTimeout(pump,Math.max(1,q[0][0]-Date.now())); };
    const put=(at,d)=>{ q.push([at,d]); if(q.length===1) setTimeout(pump,Math.max(1,at-Date.now())); }; // one ordered queue per connection
    s.on('data',d=>{ s.pause(); const now=Date.now(); free=Math.max(free,now)+d.length/RATE*1000; put(free+LAT,d); setTimeout(()=>s.resume(),Math.max(0,free-now)); });
    s.on('end',()=>put(Math.max(free,Date.now())+LAT,null)); c.on('end',()=>s.end());
    for(const [a,b] of [[c,s],[s,c]]) a.on('error',()=>b.destroy()); c.on('close',()=>s.destroy());
  }).listen(l,'127.0.0.1',()=>console.log('slow',l,'->',t)); }
