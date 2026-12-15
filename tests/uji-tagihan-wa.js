// Uji logika nota WhatsApp di Tagihan 6.1 tanpa browser: skrip index.html dijalankan di Node dengan DOM palsu, KO AI ditiru.
// Pakai: node tests/uji-tagihan-wa.js   (dari folder repo). Data contoh, bukan data toko.
// --- DOM palsu ---
const fs=require('fs'),vm=require('vm');
const src=fs.readFileSync(require('path').join(__dirname,'..','index.html'),'utf8');
const code=[...src.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n;\n');
function fake(){const f=function(){return P};const P=new Proxy(f,{get(t,k){if(k===Symbol.toPrimitive)return()=>'';if(k==='then')return undefined;if(k==='length')return 0;if(k===Symbol.iterator)return function*(){};if(k in t&&typeof k==='symbol')return t[k];return t[k]!==undefined&&k!=='prototype'?t[k]:P},set(t,k,v){t[k]=v;return true},apply(){return P},construct(){return P}});return P}
const store={};
const localStorage={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const timers=[];
const ctx={console,localStorage,structuredClone,URL,Blob:fake(),Date,Math,JSON,Intl,Promise,
  setTimeout:(f,ms)=>{timers.push(f);return timers.length},clearTimeout(){},setInterval(){return 0},clearInterval(){},
  navigator:{onLine:true,userAgent:'node',serviceWorker:fake(),clipboard:fake(),share:undefined},location:{protocol:'file:',host:'x',hostname:'x',reload(){},href:'http://x/',search:'',hash:'',origin:'http://x',pathname:'/'},
  document:fake(),history:fake(),screen:fake(),matchMedia:()=>({matches:false,addEventListener(){},addListener(){}}),requestAnimationFrame(){},
  fetch:async()=>{throw new Error('net')},alert(){},confirm:()=>true,prompt:()=>null,addEventListener(){},removeEventListener(){},
  indexedDB:fake(),caches:fake(),crypto:require('crypto').webcrypto,TextEncoder,TextDecoder,atob,btoa,performance,innerWidth:390,innerHeight:844,devicePixelRatio:2,
  getComputedStyle:()=>fake(),Image:fake(),FileReader:fake(),FormData:fake(),Notification:undefined,ResizeObserver:fake(),MutationObserver:fake(),IntersectionObserver:fake()};
ctx.window=ctx;ctx.self=ctx;ctx.globalThis=ctx;
vm.createContext(ctx);
vm.runInContext(code+'\n;globalThis.__F=n=>eval(n);globalThis.__X={get S(){return S},set S(v){S=v},AB:()=>AB,setAB:v=>{AB=v}};',ctx,{filename:'index.html'});

const h={ctx,store,timers};const c=h.ctx,X=c.__X;
const ok=(v,m)=>{if(!v)throw new Error('GAGAL: '+m);console.log('ok  '+m)};
const hari=d=>new Date(Date.now()+7*3600e3+d*864e5).toISOString().slice(0,10);
const R=(o)=>Object.assign({tipe:'kas',jatuh_tempo:'',no_nota:'',keterangan:'',rincian:[],peringatan:[],terbaca:true,foto:false,dari:'agil'},o);
const nota=[
 R({id:'wa-101-0',jenis:'hutang',pihak:'Toko Maju',jumlah:200000,tanggal:hari(0),no_nota:'B-7',rincian:[{nama:'Botol 30ml',qty:100,harga:2000}],foto:true}),
 R({id:'wa-102-0',jenis:'lunas',pihak:'CV Sinar',jumlah:150000,tanggal:hari(-2),no_nota:'S-1',foto:true}),
 R({id:'wa-103-0',jenis:'piutang',pihak:'Bu Rina',jumlah:90000,tanggal:hari(0),dari:'teman',foto:true}),
 R({id:'wa-104-0',jenis:'hutang',pihak:'toko maju',jumlah:500000,tanggal:hari(-11),no_nota:'A-100'}),
 R({id:'wa-105-0',jenis:'bayar_hutang',pihak:'TOKO MAJU',jumlah:800000,tanggal:hari(-1),keterangan:'transfer BCA',foto:true}),
 R({id:'wa-106-0',jenis:'hutang',pihak:'UD Wangi',jumlah:100000,tanggal:hari(0),no_nota:'W-3',rincian:[{nama:'Bibit A',qty:1,harga:50000}],peringatan:['Tanggal di nota kurang jelas']}),
 R({id:'wa-107-0',jenis:'hutang',pihak:'',jumlah:0,tanggal:'',terbaca:false,foto:true}),
 R({id:'wa-108-0',jenis:'bayar_piutang',pihak:'Bu Rina',jumlah:90000,tanggal:hari(0)}),
];
const log={masuk:0,terima:[],auth:new Set(),foto:[]};
c.fetch=async(url,o={})=>{log.auth.add((o.headers||{}).authorization);const u=new URL(url);
  const J=(b,s=200)=>({ok:s<300,status:s,json:async()=>b,blob:async()=>new Blob()});
  if(u.pathname==='/api/tagihan/masuk'){log.masuk++;return J({items:nota})}
  if(u.pathname==='/api/tagihan/masuk/terima'){log.terima.push(JSON.parse(o.body).ids);return J({ok:true})}
  if(u.pathname==='/api/tagihan/foto'){log.foto.push(u.searchParams.get('id'));return J({},u.searchParams.get('id')==='wa-404-0'?404:200)}
  return J({ok:true,diterima:0})};
c.URL={createObjectURL:()=>'blob:uji',revokeObjectURL(){}};
const toasts=[];c.toast=(m)=>toasts.push(m);
X.setAB({url:'https://ko.contoh',tok:'token-aplikasi-uji-1234567890'});
for(const n of ['total','sisa','today','normItem','trfSaran','trfBayar','waKeItem','waFotoBuka','abTarik'])c[n]=c.__F(n);const S=()=>X.S, it=id=>{const x=S().items.find(o=>o.id===id);return x&&Object.assign({},x,{total:c.total(x),sisa:c.sisa(x)})};
(async()=>{
 S().items.push(c.normItem({id:'lama-1',tipe:'hutang',pihak:'Toko Maju',tgl:hari(-11),jt:hari(-11),nominal:500000,noInv:'A-100'}));
 S().items.push(c.normItem({id:'lama-2',tipe:'hutang',pihak:'Toko Maju',tgl:hari(-6),jt:hari(-6),nominal:300000,noInv:'A-101'}));
 S().items.push(c.normItem({id:'lama-3',tipe:'piutang',pihak:'Bu Rina',tgl:hari(-20),jt:hari(-5),nominal:250000,noInv:'INV-9'}));
 await c.abTarik();
 ok(log.terima.length===1&&log.terima[0].length===nota.length,'semua nota ditarik lalu ditandai diterima di KO AI');
 ok([...log.auth].every(a=>a==='Bearer token-aplikasi-uji-1234567890'),'semua panggilan pakai token aplikasi');
 ok(toasts.some(t=>/2 bukti transfer/.test(t)&&/6 nota/.test(t)&&/perlu dicek/.test(t)),'pemberitahuan: '+toasts[toasts.length-1]);
 const a=it('wa-101-0');ok(a&&a.mode==='rinci'&&a.baris[0].nama==='Botol 30ml'&&a.baris[0].qty===100&&a.total===200000,'hutang + rincian barang jadi baris nota (200rb)');
 ok(a.noInv==='B-7'&&a.waFoto==='wa-101-0'&&/dari WhatsApp/.test(a.catatan)&&a.jt>a.tgl&&!a.waCek,'no. nota, foto, catatan, jatuh tempo otomatis, tanpa tanda cek');
 const b=it('wa-102-0');ok(b&&b.total===150000&&b.sisa===150000&&!b.bayar.length&&/SUDAH DIBAYAR/.test(b.waCek),'nota "lunas" dari scan TIDAK otomatis lunas, cuma ditandai (aturan 5.7)');
 const cc=it('wa-103-0');ok(cc&&cc.tipe==='piutang'&&/kiriman teman/.test(cc.catatan)&&cc.noInv,'piutang kiriman teman tercatat + no. invoice');
 const d=it('wa-104-0');ok(d&&/DOBEL/.test(d.waCek)&&/A-100/.test(d.waCek),'nota sama dengan A-100 ditandai mungkin dobel');
 const e=it('wa-106-0');ok(e&&e.mode==='nominal'&&e.total===100000&&/Bibit A/.test(e.rincianTxt)&&/beda dengan total/.test(e.waCek)&&/kurang jelas/.test(e.waCek),'rincian beda: total nota dipakai, barang di catatan, tanda cek + peringatan AI');
 const g=it('wa-107-0');ok(g&&/belum bisa baca/.test(g.waCek)&&g.pihak,'foto tak terbaca ditandai cek');
 ok(!it('wa-105-0')&&!it('wa-108-0')&&S().cfg.waTrf.length===2,'bukti transfer tidak jadi nota, masuk daftar transfer');
 const t1=S().cfg.waTrf.find(t=>t.id==='wa-105-0');const sg=c.trfSaran(t1);
 ok(/Lunasi 2 nota/.test(sg[0].lbl)&&sg[0].ids.join()==='lama-1,lama-2'&&sg[0].s>=60,'saran teratas: lunasi 2 nota tertua Toko Maju (pas 800rb)');
 ok(!sg.slice(0,1).some(s=>s.ids.includes('wa-101-0')),'nota baru Toko Maju tidak disarankan duluan');
 const t2=S().cfg.waTrf.find(t=>t.id==='wa-108-0');const sg2=c.trfSaran(t2);
 ok(sg2[0].ids[0]==='wa-103-0'&&/pas dengan sisa/.test(sg2[0].why.join()),'uang masuk Bu Rina 90rb → nota piutang 90rb (bukan INV-9 250rb)');
 c.trfBayar('wa-105-0',sg[0].ids);
 const l1=it('lama-1'),l2=it('lama-2');ok(l1.sisa===0&&l2.sisa===0&&l1.bayar[0].grp&&l1.bayar[0].grp===l2.bayar[0].grp,'dua nota lunas, satu grup pembayaran');
 ok(it('wa-101-0').sisa===200000&&S().cfg.waTrf.length===1,'nota lain tidak ikut, bukti transfer itu hilang dari daftar');
 S().cfg.waTrf.push({id:'wa-201-0',tipe:'hutang',pihak:'UD Wangi',jumlah:130000,tgl:c.today(),foto:false,ket:'',dari:'agil',masuk:Date.now()});
 c.trfBayar('wa-201-0',['wa-106-0']);
 ok(it('wa-106-0').sisa===0&&S().cfg.waTrf.find(t=>t.id==='wa-201-0').jumlah===30000,'transfer lebih besar: nota lunas, sisa 30rb tetap menunggu dicocokkan');
 c.trfBayar('wa-201-0',['wa-106-0']);ok(toasts[toasts.length-1]==='Nota itu sudah lunas','nota yang sudah lunas tidak dibayar dobel');
 await c.waFotoBuka('wa-101-0');ok(log.foto.includes('wa-101-0'),'foto nota asli diminta ke KO AI pakai id nota');
 await c.waFotoBuka('wa-404-0');ok(/nggak ada/.test(toasts[toasts.length-1]),'foto yang sudah tidak ada → pesan jelas');
 const n0=S().items.length;await c.abTarik();
 ok(log.terima.length===2&&S().items.length===n0&&!S().cfg.waTrf.some(t=>t.id==='wa-105-0'),'tarik ulang: tidak dobel, transfer yang sudah dipakai tidak muncul lagi');
 S().tomb=S().tomb||{};S().items=S().items.filter(i=>i.id!=='wa-103-0');S().tomb['wa-103-0']=Date.now();await c.abTarik();
 ok(!it('wa-103-0'),'nota yang sudah dihapus tidak dimunculkan lagi');
 const dup=c.waKeItem(R({id:'wa-301-0',jenis:'hutang',pihak:'Toko Maju',jumlah:300000,tanggal:hari(-5)}),0);
 ok(/DOBEL/.test(dup.waCek),'nominal & supplier sama dalam 3 hari → ditandai dobel walau tanpa no. nota');
 const nd=c.waKeItem(R({id:'wa-302-0',jenis:'hutang',pihak:'Toko Maju',jumlah:300000,tanggal:hari(+10)}),0);
 ok(!/DOBEL/.test(nd.waCek),'beda jauh tanggalnya → tidak ditandai dobel');
 const sv=JSON.parse(h.store['abw_tagihan_v1']);ok(Array.isArray(sv.cfg.waTrf)&&sv.items.some(i=>i.id==='wa-101-0'&&i.waFoto),'tersimpan di HP (waTrf & tanda foto ikut)');
 console.log('SEMUA LULUS');
})().catch(e=>{console.error(e.stack||e.message);process.exit(1)});
setTimeout(()=>{try{X.S.cfg.waTrf.push({id:'wa-401-0',tipe:'hutang',pihak:'Toko Maju',jumlah:200000,tgl:c.today(),foto:true,ket:'',dari:'teman',masuk:Date.now()});
 c.__F('render')();c.__F('drawTrf')();c.__F('drawTrfList')();c.__F('openDet')('wa-104-0');c.__F('openDet')('wa-101-0');console.log('ok  tampilan (daftar, bukti transfer, detail nota) jalan tanpa error')}catch(e){console.error('GAGAL tampilan: '+e.stack);process.exit(1)}},500);
