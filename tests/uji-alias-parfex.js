// Uji 6.3: Parfex & PT. ADHITAMA MANDIRI jadi satu nama. Pakai: node tests/uji-alias-parfex.js  (data contoh, bukan data toko)
// Memakai DOM palsu yang sama dengan uji-tagihan-wa.js (dimuat ulang di sini).
const fs=require('fs'),path=require('path');
const src=fs.readFileSync(path.join(__dirname,'uji-tagihan-wa.js'),'utf8');
const harness=src.slice(0,src.indexOf('const h={ctx,store,timers}'));
const ok=(v,m)=>{if(!v)throw new Error('GAGAL: '+m);console.log('ok  '+m)};
const {ctx}=eval(harness+';({ctx})');
const c=ctx,X=c.__X;for(const n of ['normItem','canonName','gabungAlias','waKeItem'])c[n]=c.__F(n);
ok(c.canonName('PT. ADHITAMA MANDIRI')==='Parfex','nama "PT. ADHITAMA MANDIRI" jadi Parfex');
ok(c.canonName('parfex')==='Parfex'&&c.canonName('Toko Maju')==='Toko Maju','Parfex tetap Parfex, supplier lain nggak diubah');
X.S.items.push(c.normItem({id:'a1',tipe:'hutang',pihak:'PT. ADHITAMA MANDIRI',tgl:'2026-12-08',nominal:1000,noInv:'SMG.1'}));
X.S.items.push(c.normItem({id:'a2',tipe:'hutang',pihak:'Parfex',tgl:'2026-12-01',nominal:2000,noInv:'SMG.0'}));
X.S.items.push(c.normItem({id:'a3',tipe:'hutang',pihak:'Scentica',tgl:'2026-12-01',nominal:3000}));
const n=c.gabungAlias();
ok(n===1&&X.S.items.filter(i=>i.pihak==='Parfex').length===2,'nota lama Adhitama digabung ke Parfex (1 diubah)');
ok(X.S.items.find(i=>i.id==='a3').pihak==='Scentica','nota supplier lain tetap');
ok(c.gabungAlias()===0,'jalan ulang nggak ngubah apa-apa');
const w=c.waKeItem({id:'wa-1-0',jenis:'hutang',pihak:'P.T. Adhitama Mandiri',jumlah:5000,tanggal:'2026-12-14',no_nota:'SMG.2'},0);
ok(w.pihak==='Parfex','nota WA dari Adhitama langsung masuk sebagai Parfex');
console.log('SEMUA LULUS');
