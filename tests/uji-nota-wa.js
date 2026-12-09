// Uji "Nota dari WA" (A5) di kas/ — KO AI ditiru server kecil di sini (data contoh, bukan data toko).
// Pakai di buku KOSONG (reset database dulu), API tiruan jalan di BASE:
//   node tests/uji-nota-wa.js http://127.0.0.1:8787 [folder-screenshot]
const http = require('http');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', SHOT = process.argv[3] || '.';
const KO_PORT = 8793, KO = 'http://127.0.0.1:' + KO_PORT, TOKEN = 'token-aplikasi-uji-1234567890';
const ok = (c, m) => { if (!c) throw new Error('GAGAL: ' + m); console.log('ok  ' + m); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const hariIni = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const kemarin = new Date(Date.now() + 7 * 3600e3 - 864e5).toISOString().slice(0, 10);
const nota = [
  { id: 'wa-101-0', tipe: 'hutang', pihak: 'Parfex', no_nota: 'N-77', tgl: hariIni, jatuh_tempo: null, nominal: 250000, rincian: [{ nama: 'Botol 30ml', qty: 100, harga: 2500 }], catatan: '', foto: true },
  { id: 'wa-102-0', tipe: 'hutang', pihak: 'PARFEX ', no_nota: 'N-78', tgl: kemarin, jatuh_tempo: kemarin, nominal: 100000, rincian: [{ nama: 'Tutup', qty: 1, harga: 5000 }], catatan: 'kiriman susulan' },
  { id: 'wa-103-0', tipe: 'piutang', pihak: 'Toko Baru Jaya', no_nota: 'J-9', tgl: hariIni, jatuh_tempo: null, nominal: 90000, rincian: [], catatan: '' },
  { id: 'wa-104-0', tipe: 'hutang', pihak: 'Ngawur', no_nota: 'X-1', tgl: hariIni, jatuh_tempo: null, nominal: 5000, rincian: [], catatan: '', mungkin_dobel: 'wa-101-0', peringatan: ['Mirip nota yang sudah pernah masuk (wa-101-0). Cek dulu, jangan sampai dobel.'] },
  { id: 'wa-105-0', tipe: 'lunas', pihak: 'Parfex', no_nota: 'N-80', tgl: hariIni, jatuh_tempo: null, nominal: 150000, rincian: [{ nama: 'Botol', qty: 10, harga: 14000 }], catatan: '', peringatan: ['Jumlah baris 140000 ≠ total 150000'] },
  { id: 'wa-106-0', tipe: 'bayar_hutang', pihak: 'parfex', no_nota: '', tgl: hariIni, jatuh_tempo: null, nominal: 80000, rincian: [], catatan: '' },
  { id: 'wa-108-0', tipe: 'hutang', pihak: 'PT Parfex', no_nota: 'n-77', tgl: hariIni, jatuh_tempo: null, nominal: 250000, rincian: [], catatan: 'foto ulang' },
  { id: 'wa-107-0', tipe: 'bayar_piutang', pihak: 'Toko Baru Jaya', no_nota: '', tgl: hariIni, jatuh_tempo: null, nominal: 30000, rincian: [], catatan: 'bayar' },
];
const status = {}, log = [];
let gagalTerima = new Set();
const srv = http.createServer((req, res) => {
  const cors = { 'access-control-allow-origin': req.headers.origin || '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const body = JSON.parse(b || '{}'), u = new URL(req.url, KO);
    log.push({ path: u.pathname, auth: req.headers.authorization, body });
    const kirim = (s, j) => { res.writeHead(s, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
    if (req.headers.authorization !== 'Bearer ' + TOKEN) return kirim(401, { error: 'Invalid token' });
    if (u.pathname === '/api/kas/sync') return kirim(200, { ok: true, hari: (body.hari || []).length });
    if (u.pathname === '/api/kas/nota-masuk') return kirim(200, nota.filter(n => !status[n.id]).map(({ foto, ...n }) => n));
    if (u.pathname === '/api/kas/nota-masuk/foto') {
      const n = nota.find(x => x.id === u.searchParams.get('id'));
      if (!n || !n.foto) return kirim(404, { error: 'This note has no photo saved' });
      res.writeHead(200, { ...cors, 'content-type': 'image/png' }); return res.end(PNG);
    }
    if (u.pathname === '/api/kas/nota-masuk/terima') {
      if (gagalTerima.has(body.id)) { gagalTerima.delete(body.id); return kirim(500, { error: 'server sibuk' }); }
      const s = status[body.id];
      if (s && s.jurnal_id === body.jurnal_id) return kirim(200, { ok: true, sudah: true });
      if (s) return kirim(409, { error: 'already' });
      status[body.id] = { terima: true, jurnal_id: body.jurnal_id }; return kirim(200, { ok: true, sudah: false });
    }
    if (u.pathname === '/api/kas/nota-masuk/baca-ulang') {
      const n = nota.find(x => x.id === body.id); if (!n) return kirim(404, { error: 'Note not found' });
      if (n.id === 'wa-105-0') Object.assign(n, { nominal: 140000, peringatan: [] });
      return kirim(200, n);
    }
    if (u.pathname === '/api/kas/nota-masuk/tolak') { status[body.id] = { tolak: body.alasan }; return kirim(200, { ok: true, sudah: false }); }
    kirim(404, { error: 'not found' });
  });
});

const tungguTeks = (page, sel, t, ms = 10000) => page.waitForFunction(([s, t]) => (document.querySelector(s) || {}).innerText?.includes(t), [sel, t], { timeout: ms });

(async () => {
  await new Promise(r => srv.listen(KO_PORT, '127.0.0.1', r));
  const browser = await chromium.launch();
  const errs = [];
  const ctx = await browser.newContext({ timezoneId: 'Asia/Jakarta', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(([url, tok]) => { if (!localStorage.getItem('abw_tagihan_v1_abai')) localStorage.setItem('abw_tagihan_v1_abai', JSON.stringify({ url, tok })); }, [KO, TOKEN]);
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push(e.message));

  await page.goto(BASE + '/kas/');
  await page.fill('#lgUrl', BASE); await page.fill('#lgKey', 'anon'); await page.fill('#lgEmail', 'admin@contoh'); await page.fill('#lgPass', 'rahasia');
  await page.click('#lgBtn'); await page.waitForSelector('#t-hari.on');
  // Buku baru: saldo awal dulu
  await tungguTeks(page, '#hBanner', 'Saldo awal belum diisi');
  await page.click('#hBanner [data-awal]'); await page.waitForSelector('#ovAwal.on');
  await page.fill('[data-aw="1-102"]', '10000000'); await page.dispatchEvent('[data-aw="1-102"]', 'input');
  await page.click('#awSave'); await page.click('#awSave');
  await tungguTeks(page, '#toast', 'Pembukuan mulai hari ini');

  // 1) Beranda: pemberitahuan nota dari WA
  await page.evaluate(() => { WA.at = 0; muatWa(true); });
  await tungguTeks(page, '#hBanner', '8 nota dari WA menunggu dicatat');
  ok(log.some(l => l.path === '/api/kas/nota-masuk' && l.auth === 'Bearer ' + TOKEN), 'ambil antrean nota WA pakai token aplikasi');
  ok(true, 'beranda: "8 nota dari WA menunggu dicatat"');
  await page.click('#hBanner [data-wa]');
  await page.waitForSelector('#t-bon.on'); await tungguTeks(page, '#waIsi', 'N-77');
  ok(await page.locator('#waIsi [data-wa]').count() === 6, 'tab Bon → Hutang: 6 nota (tempo, lunas, bayar) dari WA');
  ok(/Belanja lunas/.test(await page.innerText('#waIsi')) && /Bayar ke supplier/.test(await page.innerText('#waIsi')) && /kemungkinan dobel/i.test(await page.innerText('#waIsi')), 'jenis & tanda "kemungkinan dobel" kelihatan di daftar');

  // 2) Nota pertama: foto + rincian → catat
  await page.click('#waIsi [data-wa="wa-101-0"]'); await page.waitForSelector('#ovWa.on');
  await page.waitForFunction(() => { const i = document.querySelector('#waFoto img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 });
  ok(true, 'foto nota dari KO AI tampil');
  const det = await page.innerText('#waDet');
  ok(/N-77/.test(det) && /Rp250\.000/.test(det) && /Botol 30ml/.test(det) && /baru/i.test(det), 'isi nota: no, total, rincian, supplier ditandai baru');
  await page.screenshot({ path: SHOT + '/wa-1-detail.png' });
  await page.click('#waCatat'); await page.waitForSelector('#ovNota.on');
  ok(await page.inputValue('#ntNo') === 'N-77' && await page.inputValue('#ntPihak') === '__baru' && await page.inputValue('#ntPihakBaru') === 'Parfex', 'form nota terisi: no + supplier baru "Parfex"');
  ok(/Rp250\.000/.test(await page.innerText('#ntTot')), 'rincian cocok → total Rp250.000');
  await page.click('#ntSave'); await tungguTeks(page, '#toast', 'N-77');
  await page.waitForFunction(() => !document.querySelector('#ovNota.on'));
  const t1 = await (async () => { for (let i = 0; i < 50; i++) { const x = log.find(l => l.path.endsWith('/terima') && l.body.id === 'wa-101-0'); if (x) return x; await page.waitForTimeout(200); } })();
  ok(t1 && /^[0-9a-f-]{36}$/.test(t1.body.jurnal_id), 'lapor ke KO AI: nota wa-101-0 diterima + jurnal_id');
  const n1 = await page.evaluate(() => muatSaldo().then(() => (C().nota || []).find(n => n.sumber === 'wa-101-0')));
  ok(n1 && n1.jurnal_id === t1.body.jurnal_id && Number(n1.nominal) === 250000 && n1.rincian.length === 1, 'nota tersimpan di buku dengan sumber WA, jurnal sama');

  // 3) Nota kedua: supplier sama (beda huruf besar/spasi) → cocok otomatis; rincian tidak pas → total saja; jatuh tempo lewat → hari ini
  await page.evaluate(() => { WA.at = 0; return muatWa(true); });
  await page.click('#waIsi [data-wa="wa-102-0"]'); await page.waitForSelector('#ovWa.on');
  await tungguTeks(page, '#waFoto', 'tidak ada fotonya');
  ok(/tidak sama dengan total/.test(await page.innerText('#waDet')), 'rincian tidak pas → diberi peringatan');
  await page.click('#waCatat'); await page.waitForSelector('#ovNota.on');
  const pk = await page.inputValue('#ntPihak');
  ok(pk && pk !== '__baru' && (await page.locator('#ntPihak option:checked').innerText()) === 'Parfex', 'supplier "PARFEX " dicocokkan ke Parfex yang sudah ada');
  ok(await page.inputValue('#ntJt') === hariIni && /Rp100\.000/.test(await page.innerText('#ntTot')), 'jatuh tempo lewat → hari ini; total saja Rp100.000');
  ok((await page.inputValue('#ntKet')).includes('Tgl nota'), 'tanggal nota asli ikut di catatan');
  gagalTerima.add('wa-102-0');   // sinyal putus saat lapor ke KO AI
  await page.click('#ntSave'); await tungguTeks(page, '#toast', 'N-78');
  await page.waitForFunction(() => !document.querySelector('#ovNota.on'));
  await page.waitForTimeout(800);
  ok(!(status['wa-102-0']), 'lapor gagal (server sibuk) → belum tercatat di KO AI');
  ok(!(await page.innerText('#waIsi')).includes('N-78'), 'tapi nota itu tidak muncul lagi di antrean (tidak bisa dobel)');
  await page.evaluate(() => { WA.at = 0; return muatWa(true); });
  await page.waitForTimeout(500);
  ok(status['wa-102-0'] && status['wa-102-0'].terima, 'dibuka lagi → laporan dikirim ulang otomatis');

  // 4) Nota mirip / dobel: peringatan merah, jenis bisa diganti, lalu tolak
  await page.click('#waIsi [data-wa="wa-104-0"]'); await page.waitForSelector('#ovWa.on');
  ok(/Mirip nota yang sudah pernah masuk \(wa-101-0\)/.test(await page.innerText('#waDet')) && await page.locator('#waDet .banner.red').count() === 1, 'nota mungkin dobel → satu peringatan merah');
  await page.selectOption('#waJenis', 'piutang');
  ok(/Jual tempo dari WA/.test(await page.innerText('#waJudul')) && /Pelanggan/.test(await page.innerText('#waDet')), 'jenis bisa diganti (hutang → jual tempo)');
  await page.selectOption('#waJenis', 'hutang');
  ok(await page.innerText('#waCatat') === 'Tolak (dobel)' && await page.innerText('#waTolak') === 'Tetap catat', 'kemungkinan dobel → tombol utama "Tolak (dobel)", "Tetap catat" jadi tombol kedua');
  page.once('dialog', d => d.accept('dobel, bukan nota toko'));
  await page.click('#waCatat'); await tungguTeks(page, '#toast', 'ditolak');
  ok(status['wa-104-0'] && status['wa-104-0'].tolak === 'dobel, bukan nota toko', 'tolak terkirim ke KO AI dengan alasan');

  // 4b) Belanja lunas: peringatan, baca ulang AI, catat lewat form pengeluaran
  await page.click('#waIsi [data-wa="wa-105-0"]'); await page.waitForSelector('#ovWa.on');
  ok(/Belanja lunas dari WA/.test(await page.innerText('#waJudul')) && /Jumlah baris 140000/.test(await page.innerText('#waDet')) && /Rp150\.000/.test(await page.innerText('#waDet')), 'belanja lunas: judul, peringatan AI, total');
  await page.click('#waBaca'); await tungguTeks(page, '#toast', 'Dibaca ulang');
  ok(log.some(l => l.path === '/api/kas/nota-masuk/baca-ulang' && l.body.id === 'wa-105-0'), 'tombol Baca ulang AI → KO AI');
  ok(/Rp140\.000/.test(await page.innerText('#waDet')) && !/Jumlah baris/.test(await page.innerText('#waDet')), 'hasil baca ulang langsung tampil (Rp140.000, peringatan hilang)');
  await page.click('#waCatat'); await page.waitForSelector('#ovKeluar.on');
  ok((await page.inputValue('#klJenis')).startsWith('belanja_barang|') && await page.inputValue('#klN') === '140.000' && (await page.inputValue('#klKet')).includes('N-80'), 'form pengeluaran terisi: belanja barang Rp140.000, ket nota N-80');
  await page.click('#klSave'); await tungguTeks(page, '#toast', '140.000');
  for (let i = 0; i < 50 && !status['wa-105-0']; i++) await page.waitForTimeout(200);
  ok(status['wa-105-0'] && /^[0-9a-f-]{36}$/.test(status['wa-105-0'].jurnal_id), 'belanja lunas dilapor ke KO AI dengan id jurnal');
  await page.waitForFunction(() => !ST.antre.length, null, { timeout: 10000 });
  const jl = await page.evaluate(id => muatHari(today()).then(() => (hariInfo().baris || []).filter(b => b.jurnal_id === id).map(b => [b.jenis, Number(b.debit), Number(b.kredit)])), status['wa-105-0'].jurnal_id);
  ok(jl.length === 2 && jl.some(b => b[0] === 'belanja_barang' && b[1] === 140000), 'belanja lunas masuk buku hari ini (Rp140.000)');

  // 4c) Bukti transfer ke supplier: pilih supplier otomatis, bayar nota yang belum lunas
  await page.evaluate(() => { WA.at = 0; return muatWa(true); });
  await page.click('#waIsi [data-wa="wa-106-0"]'); await page.waitForSelector('#ovWa.on');
  ok(!(await page.isHidden('#waPihakW')) && (await page.locator('#waPihak option:checked').innerText()).startsWith('Parfex'), 'bukti bayar: supplier "parfex" dipilih otomatis');
  await page.click('#waCatat'); await page.waitForSelector('#ovBayarNota.on');
  ok(await page.inputValue('#bnTot') === '80.000', 'form bayar nota terisi Rp80.000');
  await page.click('#bnSave'); await tungguTeks(page, '#toast', 'Pembayaran');
  for (let i = 0; i < 50 && !status['wa-106-0']; i++) await page.waitForTimeout(200);
  const byr = await page.evaluate(() => muatSaldo().then(() => (C().nota || []).filter(n => /^N-7/.test(n.no_nota)).reduce((a, n) => a + Number(n.terbayar), 0)));
  ok(status['wa-106-0'] && status['wa-106-0'].terima && byr === 80000, 'pembayaran Rp80.000 tercatat ke nota Parfex & dilapor');
  // 4d) Nota WA yang ternyata SUDAH ada di Buku Kas (N-77 Parfex Rp250.000): dicek ke buku, bukan cuma ke KO AI
  await page.click('#waIsi [data-wa="wa-108-0"]'); await page.waitForSelector('#ovWa.on');
  ok(/DOBEL dengan nota di Buku Kas: N-77/.test(await page.innerText('#waDet')) && await page.innerText('#waCatat') === 'Tolak (dobel)', 'nota "PT Parfex n-77" dicocokkan ke N-77 Parfex di buku → kemungkinan dobel');
  let tanya = '';
  page.once('dialog', d => { tanya = d.message(); d.dismiss(); });
  await page.click('#waTolak'); await page.waitForTimeout(300);
  ok(/KEMUNGKINAN DOBEL/.test(tanya) && await page.isVisible('#ovWa.on') && !(await page.isVisible('#ovNota.on')), '"Tetap catat" minta konfirmasi; dibatalkan → tidak dicatat');
  page.once('dialog', d => d.accept(d.defaultValue()));
  await page.click('#waCatat'); await tungguTeks(page, '#toast', 'ditolak');
  ok(status['wa-108-0'] && status['wa-108-0'].tolak === 'Dobel dengan nota di Buku Kas', 'ditolak sebagai dobel, alasan otomatis');
  ok(await page.locator('#waIsi [data-wa]').count() === 0, 'antrean hutang dari WA habis');

  // 5) Piutang: pelanggan baru
  await page.click('#bonSeg [data-v="piutang"]'); await tungguTeks(page, '#waIsi', 'J-9');
  await page.click('#waIsi [data-wa="wa-103-0"]'); await page.waitForSelector('#ovWa.on');
  await page.click('#waCatat'); await page.waitForSelector('#ovNota.on');
  ok(await page.inputValue('#ntPihakBaru') === 'Toko Baru Jaya' && /jualan tempo/i.test(await page.innerText('#ntJudul')), 'piutang → nota jualan tempo, pelanggan baru terisi');
  await page.click('#ntSave'); await tungguTeks(page, '#toast', 'J-9');
  for (let i = 0; i < 50 && !status['wa-103-0']; i++) await page.waitForTimeout(200);
  ok(status['wa-103-0'] && status['wa-103-0'].terima, 'piutang dari WA tercatat & dilapor');
  // Terima bayar pelanggan dari bukti transfer
  await page.evaluate(() => { WA.at = 0; return muatWa(true); });
  await page.click('#waIsi [data-wa="wa-107-0"]'); await page.waitForSelector('#ovWa.on');
  ok(/Terima bayar dari WA/.test(await page.innerText('#waJudul')) && !/Jatuh tempo/.test(await page.innerText('#waDet')), 'terima bayar: tanpa jatuh tempo');
  await page.click('#waCatat'); await page.waitForSelector('#ovBayarNota.on');
  await page.click('#bnSave'); await tungguTeks(page, '#toast', 'Pembayaran Rp30.000');
  for (let i = 0; i < 50 && !status['wa-107-0']; i++) await page.waitForTimeout(200);
  ok(status['wa-107-0'] && status['wa-107-0'].terima, 'pembayaran pelanggan Rp30.000 tercatat & dilapor');
  await page.screenshot({ path: SHOT + '/wa-2-piutang.png' });

  // 6) Kasir / Kiai tidak melihat antrean (cuma admin & cadangan yang mencatat)
  const ctx2 = await browser.newContext({ timezoneId: 'Asia/Jakarta', viewport: { width: 390, height: 844 } });
  await ctx2.addInitScript(([url, tok]) => localStorage.setItem('abw_tagihan_v1_abai', JSON.stringify({ url, tok })), [KO, TOKEN]);
  const p2 = await ctx2.newPage();
  await p2.goto(BASE + '/kas/');
  await p2.fill('#lgUrl', BASE); await p2.fill('#lgKey', 'anon'); await p2.fill('#lgEmail', 'kiai@contoh'); await p2.fill('#lgPass', 'rahasia');
  await p2.click('#lgBtn'); await p2.waitForSelector('#t-hari.on'); await p2.waitForTimeout(1500);
  ok(await p2.evaluate(() => !waBoleh() && !document.querySelector('#hBanner [data-wa]')), 'Kiai: tidak ada antrean nota WA');

  ok(errs.length === 0, 'tidak ada error JavaScript ' + errs.join(' | '));
  await browser.close(); srv.close();
  console.log('SEMUA UJI NOTA WA LULUS');
})().catch(e => { console.error(e.message); process.exit(1); });
