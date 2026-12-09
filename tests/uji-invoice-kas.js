// Uji info toko + PDF invoice / rekap tagihan di Buku Kas (C3). Buku KOSONG (reset dulu), API tiruan di BASE.
// Library PDF (jsPDF, autotable, pdf.js) diambil dari node_modules lokal, bukan CDN:
//   PDFLIB=/folder/berisi/node_modules node tests/uji-invoice-kas.js http://127.0.0.1:8787 [folder-screenshot]
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', SHOT = process.argv[3] || '.';
const NM = path.join(process.env.PDFLIB || '.', 'node_modules');
const pdfjs = require(path.join(NM, 'pdfjs-dist/legacy/build/pdf.js'));
const ok = (c, m) => { if (!c) throw new Error('GAGAL: ' + m); console.log('ok  ' + m); };
const tungguTeks = (page, sel, t, ms = 10000) => page.waitForFunction(([s, t]) => (document.querySelector(s) || {}).innerText?.includes(t), [sel, t], { timeout: ms });
const CDN = {
  'jspdf/2.5.1/jspdf.umd.min.js': 'jspdf/dist/jspdf.umd.min.js',
  'jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js': 'jspdf-autotable/dist/jspdf.plugin.autotable.min.js',
  'pdf.js/3.11.174/pdf.min.js': 'pdfjs-dist/build/pdf.min.js',
  'pdf.js/3.11.174/pdf.worker.min.js': 'pdfjs-dist/build/pdf.worker.min.js',
};
async function teksPdf(file) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise; let t = '';
  for (let i = 1; i <= doc.numPages; i++) t += (await (await doc.getPage(i)).getTextContent()).items.map(x => x.str).join(' ') + '\n';
  return t.replace(/\s+/g, ' ');
}
async function unduh(page, pilih) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click(pilih)]);
  const f = path.join(SHOT, dl.suggestedFilename()); await dl.saveAs(f); return f;
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ timezoneId: 'Asia/Jakarta', viewport: { width: 390, height: 844 }, acceptDownloads: true });
  await ctx.route('https://cdnjs.cloudflare.com/ajax/libs/**', r => {
    const k = Object.keys(CDN).find(k => r.request().url().endsWith(k));
    return k ? r.fulfill({ path: path.join(NM, CDN[k]), contentType: 'application/javascript' }) : r.abort();
  });
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE + '/kas/');
  await page.fill('#lgUrl', BASE); await page.fill('#lgKey', 'anon'); await page.fill('#lgEmail', 'admin@contoh'); await page.fill('#lgPass', 'rahasia');
  await page.click('#lgBtn'); await page.waitForSelector('#t-hari.on');
  await tungguTeks(page, '#hBanner', 'Saldo awal belum diisi');
  await page.click('#hBanner [data-awal]'); await page.waitForSelector('#ovAwal.on');
  await page.fill('[data-aw="1-102"]', '10000000'); await page.dispatchEvent('[data-aw="1-102"]', 'input');
  await page.click('#awSave'); await page.click('#awSave'); await tungguTeks(page, '#toast', 'Pembukuan mulai hari ini');

  // 1) Info toko di Atur (disimpan di server)
  await page.click('nav [data-t=atur]'); await page.waitForSelector('#tkCard:not([hidden])');
  await page.fill('#tkNama', 'Toko Contoh Wangi'); await page.fill('#tkAlamat', 'Jl. Contoh No. 1');
  await page.fill('#tkWa', '0812-0000-0000'); await page.fill('#tkBayar', 'BSI 1234567 a.n. Contoh');
  await page.fill('#tkSyarat', 'Barang yang sudah dibeli tidak dapat dikembalikan.');
  const png = path.join(SHOT, 'logo-uji.png');
  const logo = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 200; const x = c.getContext('2d');
    x.fillStyle = '#0f3d3e'; x.fillRect(0, 0, 200, 200); x.fillStyle = '#e0a43b'; x.beginPath(); x.arc(100, 100, 70, 0, 7); x.fill(); return c.toDataURL('image/png').split(',')[1]; });
  fs.writeFileSync(png, Buffer.from(logo, 'base64'));
  await page.setInputFiles('#tkLogoFile', png); await page.waitForSelector('#tkLogoV img');
  await page.click('#tkSave'); await tungguTeks(page, '#toast', 'Info toko disimpan');
  await page.click('#muatBtn'); await tungguTeks(page, '#toast', 'Data dimuat ulang');
  const tk = await page.evaluate(() => C().peng.info_toko);
  ok(tk && tk.nama === 'Toko Contoh Wangi' && tk.bayar.startsWith('BSI') && /^data:image\/png;base64,/.test(tk.logo) && !('ttd' in tk), 'info toko + logo tersimpan di server (dimuat ulang tetap ada)');
  await page.screenshot({ path: SHOT + '/invoice-0-toko.png', fullPage: true });

  // 2) Nota piutang dengan rincian + cicilan (lewat fungsi server, sama seperti form nota)
  const nid = await page.evaluate(async () => {
    const kode = await rpc('tambah_pihak', { p_jenis: 'piutang', p_nama: 'Kia Parfum' }); await muatMaster();
    const id = uuid();
    await rpc('catat_nota', { p_id: id, p_jurnal_id: uuid(), p_tanggal: today(), p_sesi: 'pagi', p_jenis_jurnal: 'jual_tempo', p_akun: kode, p_lawan: '4-101', p_no_nota: 'J-01', p_jatuh_tempo: addD(today(), 14), p_nominal: 750000, p_rincian: [{ nama: 'Botol 30ml', qty: 100, harga: 2500 }, { nama: 'Bibit parfum', qty: 1, harga: 500000 }], p_catatan: 'kirim Senin' });
    await rpc('bayar_nota', { p_jurnal_id: uuid(), p_tanggal: today(), p_sesi: 'pagi', p_kas: '1-102', p_alokasi: [{ nota: id, jumlah: 200000 }] });
    await muatSaldo(); return id;
  });
  await page.click('nav [data-t=bon]'); await page.evaluate(id => bukaNotaDet(id), nid); await page.waitForSelector('#ovNotaDet.on');
  ok(await page.locator('#ndActs [data-nd="pdf"]').count() === 1, 'detail nota piutang: tombol Invoice (PDF / gambar)');
  await page.click('#ndActs [data-nd="pdf"]'); await page.waitForSelector('#ovFmt.on');
  const f1 = await unduh(page, '#fmtPdf');
  ok(/^Invoice J-01 Kia Parfum\.pdf$/.test(path.basename(f1)), 'PDF invoice diunduh: ' + path.basename(f1));
  const t1 = await teksPdf(f1);
  ok(/Invoice/.test(t1) && /J-01/.test(t1) && /Toko Contoh Wangi/.test(t1) && /Kia Parfum/.test(t1), 'isi invoice: nomor, nama toko, pelanggan');
  ok(/Botol 30ml/.test(t1) && /Rp250\.000/.test(t1) && /Bibit parfum/.test(t1), 'isi invoice: rincian barang');
  ok(/Total Rp750\.000/.test(t1) && /Total terbayar Rp200\.000/.test(t1) && /Sisa tagihan Rp550\.000/.test(t1) && /Dibayar sebagian/.test(t1), 'isi invoice: total, terbayar, sisa, status');
  ok(/BSI 1234567/.test(t1) && /tidak dapat dikembalikan/.test(t1) && /Riwayat pembayaran/.test(t1), 'isi invoice: pembayaran ke, syarat, riwayat bayar');
  ok(await page.evaluate(() => new Promise(r => { const i = setInterval(() => { if (/sudah disalin|diunduh/.test(document.querySelector('#toast').textContent)) { clearInterval(i); r(true) } }, 100); setTimeout(() => r(false), 3000) })), 'pesan sudah diunduh');

  // Gambar (untuk WA)
  await page.click('#ndActs [data-nd="pdf"]'); await page.waitForSelector('#ovFmt.on');
  const f2 = await unduh(page, '#fmtImg');
  const jpg = fs.readFileSync(f2);
  ok(/\.jpg$/.test(f2) && jpg[0] === 0xFF && jpg[1] === 0xD8 && jpg.length > 20000, 'invoice sebagai gambar JPG (' + Math.round(jpg.length / 1024) + ' KB)');
  fs.copyFileSync(f2, SHOT + '/invoice-1-gambar.jpg');
  await page.click('#ovNotaDet [data-close]');

  // 3) Rekap tagihan per pelanggan dari riwayat
  await page.evaluate(() => { WA.at = Date.now(); });
  await page.click('#bonSeg [data-v="piutang"]'); await page.click('#bonIsi [data-a]');
  await page.waitForSelector('#ovRiw.on'); await page.click('#rwActs [data-p="rekappdf"]'); await page.waitForSelector('#ovFmt.on');
  const f3 = await unduh(page, '#fmtPdf'); const t3 = await teksPdf(f3);
  ok(/REKAP TAGIHAN/.test(t3) && /Kia Parfum/.test(t3) && /J-01/.test(t3) && /TOTAL Rp550\.000/.test(t3) && /Mohon pembayaran sebesar Rp550\.000 untuk 1 nota/.test(t3), 'rekap tagihan PDF: nota belum lunas + total sisa');
  ok(/BSI 1234567/.test(t3), 'rekap tagihan: info pembayaran');

  // 4) Batal pilih format → tidak ada apa-apa
  await page.click('#rwActs [data-p="rekappdf"]'); await page.waitForSelector('#ovFmt.on'); await page.click('#ovFmt [data-close]');
  await page.waitForTimeout(500); ok(!(await page.isVisible('#ovFmt')), 'tutup pilihan format → batal');

  // 5) Isian ngawur ditolak server
  await page.click('#ovRiw [data-close]'); await page.click('nav [data-t=atur]');
  await page.fill('#tkNama', 'x'.repeat(80)); await page.evaluate(() => { document.querySelector('#tkNama').removeAttribute('maxlength'); document.querySelector('#tkNama').value += 'xx'; });
  await page.click('#tkSave'); await tungguTeks(page, '#tkErr', 'terlalu panjang');
  ok(true, 'nama toko terlalu panjang → ditolak dengan pesan jelas');

  // 6) Kiai tidak melihat kartu info toko
  const k = await browser.newContext({ timezoneId: 'Asia/Jakarta' }), kp = await k.newPage();
  await kp.goto(BASE + '/kas/'); await kp.fill('#lgUrl', BASE); await kp.fill('#lgKey', 'anon'); await kp.fill('#lgEmail', 'kiai@contoh'); await kp.fill('#lgPass', 'rahasia');
  await kp.click('#lgBtn'); await kp.waitForSelector('#t-hari.on'); await kp.click('nav [data-t=atur]'); await kp.waitForTimeout(500);
  ok(await kp.isHidden('#tkCard'), 'Kiai: kartu info toko tidak tampil');

  [f1, f2, f3, png].forEach(f => { try { if (!f.endsWith('.jpg')) fs.unlinkSync(f) } catch (e) {} });
  ok(errs.length === 0, 'tidak ada error JavaScript ' + errs.join(' | '));
  await browser.close();
  console.log('SEMUA UJI INVOICE LULUS');
})().catch(e => { console.error(e.message); process.exit(1); });
