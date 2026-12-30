// Uji 6.5: CSP aktif tanpa merusak app + anti-bingkai. Butuh: python3 -m http.server 8099 (folder repo) & 8098 (folder tests/bingkai)
const {chromium}=require('playwright');const fs=require('fs');
let bad=0;const ok=(c,m)=>{console.log((c?'ok  ':'GAGAL ')+m);if(!c)bad++};
(async()=>{
 fs.mkdirSync(__dirname+'/bingkai',{recursive:true});
 fs.writeFileSync(__dirname+'/bingkai/index.html','<iframe id=f src="http://localhost:8099/index.html" width=400 height=700></iframe>');
 const b=await chromium.launch();
 // 1. halaman normal
 const c=await b.newContext({viewport:{width:390,height:844}});const p=await c.newPage();
 const viol=[],errs=[];
 await p.addInitScript(()=>{window.__v=[];document.addEventListener('securitypolicyviolation',e=>window.__v.push(e.violatedDirective+' '+e.blockedURI))});
 p.on('pageerror',e=>errs.push(e.message));
 await p.goto('http://localhost:8099/index.html');await p.waitForTimeout(1500);
 ok(await p.evaluate(()=>getComputedStyle(document.documentElement).display)!=='none','halaman normal tampil');
 ok(await p.evaluate(()=>!document.getElementById('antiBingkai')),'penutup anti-bingkai dilepas');
 ok(await p.evaluate(()=>!!document.querySelector('nav')),'nav ada');
 ok(errs.length===0,'tanpa error JS '+errs.join('|'));
 const v=await p.evaluate(()=>window.__v);ok(v.length===0,'tanpa pelanggaran CSP '+JSON.stringify(v));
 // 2. CSP benar-benar memblokir: skrip dari host lain & koneksi ke host lain
 const r=await p.evaluate(async()=>{let o={};try{await fetch('https://example.com/x');o.fetch='lolos'}catch(e){o.fetch='diblokir'}
  await new Promise(res=>{const s=document.createElement('script');s.src='https://evil.example.com/a.js';s.onerror=res;s.onload=res;document.head.appendChild(s);setTimeout(res,1500)});
  o.v=window.__v.map(x=>x.split(' ')[0]);return o});
 ok(r.fetch==='diblokir','fetch ke host asing diblokir');ok(r.v.includes('script-src-elem')||r.v.includes('script-src'),'skrip dari host asing diblokir');
 // 3. dibingkai dari origin lain
 const c2=await b.newContext();const q=await c2.newPage();
 await q.goto('http://localhost:8098/index.html');await q.waitForTimeout(2000);
 const url=q.frames().map(f=>f.url());
 const fr=q.frames().find(f=>f!==q.mainFrame());
 let tampil=null;try{tampil=fr?await fr.evaluate(()=>getComputedStyle(document.documentElement).display):null}catch(e){}
 console.log('  frames:',url.join(' , '),'| display di dalam bingkai:',tampil,'| halaman induk sekarang:',q.url());
 ok(tampil!=='block'||q.url().includes('8099'),'dalam bingkai: tersembunyi atau halaman lompat keluar');
 await b.close();process.exit(bad?1:0)})();
