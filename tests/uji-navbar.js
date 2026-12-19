// Uji 6.4: bar menu bawah yang "nyangkut" di tengah layar dikembalikan ke dasar layar oleh penjaga.
// Pakai: node tests/uji-navbar.js (butuh playwright + server statis: python3 -m http.server 8099 dari folder repo). Data kosong.
// Catatan: ini cuma menguji logika penjaga di Chromium (nyangkut ditiru lewat style inline); bug aslinya di iOS tidak bisa ditiru di sini.
const {chromium,devices}=require('playwright');
(async()=>{const b=await chromium.launch();const c=await b.newContext({...devices['iPhone 13']});const p=await c.newPage();const errs=[];
p.on('pageerror',e=>errs.push(e.message));
await p.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:8099')?r.continue():r.abort());
await p.goto('http://127.0.0.1:8099/index.html');await p.waitForTimeout(1200);
const gap=()=>p.evaluate(()=>Math.round(innerHeight-document.querySelector('nav').getBoundingClientRect().bottom));
const ok=(v,m)=>{if(!v){console.log('GAGAL: '+m);process.exitCode=1}else console.log('ok  '+m)};
ok(Math.abs(await gap())<=1,'nav di dasar layar saat normal');
await p.evaluate(()=>{document.querySelector('nav').style.bottom='284px'});
ok(Math.abs(await gap())>200,'nyangkut ditiru: nav naik ±284px');
await p.waitForTimeout(1800);
ok(Math.abs(await gap())<=1,'penjaga mengembalikan nav ke dasar layar sendiri');
await p.evaluate(()=>{const i=document.createElement('input');i.id='tmpIn';document.body.appendChild(i);i.focus();document.querySelector('nav').style.bottom='284px'});
await p.waitForTimeout(1800);
ok(Math.abs(await gap())>200,'saat kolom isian aktif (keyboard), penjaga nggak ikut campur');
ok(!errs.length,'tanpa error JS'+(errs.length?': '+errs[0]:''));
await b.close()})();
