// Uji tab Laporan → Analisa (C5): tren bulanan, umur hutang/piutang, per supplier/pelanggan, unduh CSV.
// Buku KOSONG (reset dulu), API tiruan di BASE. Data contoh, bukan data toko.
//   node tests/uji-analisa-kas.js http://127.0.0.1:8787 [folder-screenshot]
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', SHOT = process.argv[3] || '.';
const ok = (c, m) => { if (!c) throw new Error('GAGAL: ' + m); console.log('ok  ' + m); };
const tungguTeks = (page, sel, t, ms = 10000) => page.waitForFunction(([s, t]) => (document.querySelector(s) || {}).innerText?.includes(t), [sel, t], { timeout: ms });

async function masuk(page, email) {
  await page.goto(BASE + '/kas/');
  await page.fill('#lgUrl', BASE); await page.fill('#lgKey', 'anon'); await page.fill('#lgEmail', email); await page.fill('#lgPass', 'rahasia');
  await page.click('#lgBtn'); await page.waitForSelector('#t-hari.on');
}

(async () => {
  const browser = await chromium.launch(), errs = [];
  const ctx = await browser.newContext({ timezoneId: 'Asia/Jakarta', viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
  await masuk(page, 'admin@contoh');
  await tungguTeks(page, '#hBanner', 'Saldo awal belum diisi');
  await page.click('#hBanner [data-awal]'); await page.waitForSelector('#ovAwal.on');
  await page.fill('[data-aw="1-102"]', '10000000'); await page.dispatchEvent('[data-aw="1-102"]', 'input');
  await page.click('#awSave'); await page.click('#awSave'); await tungguTeks(page, '#toast', 'Pembukuan mulai hari ini');

  // Data contoh lewat fungsi server (sama seperti form di aplikasi)
  await page.evaluate(async () => {
    const ak = () => C().akun || [], P = ak().find(a => a.golongan === 'persediaan' && a.sektor === 'parfum').kode;
    const J = ak().find(a => a.golongan === 'penjualan' && a.sektor === 'parfum').kode, B = ak().find(a => a.kelompok === 'beban').kode;
    const parfex = await rpc('tambah_pihak', { p_jenis: 'hutang', p_nama: 'Parfex' }), botol = await rpc('tambah_pihak', { p_jenis: 'hutang', p_nama: 'Botolindo' });
    const kia = await rpc('tambah_pihak', { p_jenis: 'piutang', p_nama: 'Kia Parfum' }); await muatMaster();
    const nota = (akun, jenis, lawan, no, n, jt) => { const id = uuid(); return rpc('catat_nota', { p_id: id, p_jurnal_id: uuid(), p_tanggal: today(), p_sesi: 'pagi', p_jenis_jurnal: jenis, p_akun: akun, p_lawan: lawan, p_no_nota: no, p_jatuh_tempo: jt, p_nominal: n, p_rincian: [], p_catatan: null }).then(() => id); };
    const h1 = await nota(parfex, 'belanja_tempo', P, 'H-1', 500000, addD(today(), 10));
    await nota(parfex, 'belanja_tempo', P, 'H-2', 300000, null);
    await nota(botol, 'belanja_tempo', P, 'H-3', 200000, addD(today(), 40));
    await nota(kia, 'jual_tempo', J, 'J-1', 750000, addD(today(), 5));
    await rpc('bayar_nota', { p_jurnal_id: uuid(), p_tanggal: today(), p_sesi: 'pagi', p_kas: '1-102', p_alokasi: [{ nota: h1, jumlah: 100000 }] });
    const catat = (jenis, baris, ket) => rpc('catat', { p_id: uuid(), p_tanggal: today(), p_sesi: 'pagi', p_jenis: jenis, p_keterangan: ket, p_baris: baris, p_koreksi_dari: null });
    await catat('jual_manual', [{ akun: J, kredit: 1000000 }, { akun: '1-102', debit: 1000000 }], null);
    await catat('biaya', [{ akun: B, debit: 50000 }, { akun: '1-102', kredit: 50000 }], 'lakban');
    await catat('belanja_tempo', [{ akun: P, debit: 50000 }, { akun: botol, kredit: 50000 }], 'hutang lama tanpa nota');
  });

  // 1) Hari ini
  await page.click('nav [data-t=rekap]'); await page.click('#t-rekap .lpseg [data-lp=analisa]');
  await page.waitForSelector('#t-analisa.on'); await tungguTeks(page, '#anTren', 'Jualan');
  const tren = await page.innerText('#anTren');
  ok(/Rp1\.750\.000/.test(tren) && /Rp1\.050\.000/.test(tren) && /Rp50\.000/.test(tren) && /berjalan/.test(tren), 'tren bulan ini: jualan Rp1.750.000, belanja Rp1.050.000, biaya Rp50.000');
  await tungguTeks(page, '#anUmur', 'Rp950.000');
  const umur = await page.innerText('#anUmur');
  ok(/Belum jatuh tempo/.test(umur) && /Saldo tanpa nota/.test(umur) && !/lebih dari 60 hari/.test(umur), 'umur hutang hari ini: total Rp950.000, belum ada yang telat');
  const ph = await page.locator('#anPihak [data-an]').allInnerTexts();
  ok(ph.length === 2 && /Parfex/.test(ph[0]) && /Rp700\.000/.test(ph[0]) && /2 nota/.test(ph[0]) && /Rp800\.000/.test(ph[0]) && /dibayar Rp100\.000/.test(ph[0]), 'per supplier: Parfex di atas, 2 nota, total Rp800.000, dibayar Rp100.000, sisa Rp700.000');
  ok(/Botolindo/.test(ph[1]) && /Rp250\.000/.test(ph[1]), 'Botolindo sisa Rp250.000 (termasuk hutang tanpa nota)');
  await page.click('#anSeg [data-v=piutang]'); await tungguTeks(page, '#anPihak', 'Kia Parfum');
  ok(/Rp750\.000/.test(await page.innerText('#anPihak')) && /piutang pelanggan/i.test(await page.innerText('#anUmur')), 'piutang: Kia Parfum Rp750.000');
  await page.click('#anPihak [data-an]'); await page.waitForSelector('#ovRiw.on');
  ok(/Kia Parfum/.test(await page.innerText('#rwTitle')), 'ketuk pelanggan → riwayat lengkap');
  await page.click('#ovRiw [data-close]');
  await page.click('#anSeg [data-v=hutang]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#anCsv')]);
  const f = path.join(SHOT, dl.suggestedFilename()); await dl.saveAs(f); const csv = fs.readFileSync(f, 'utf8');
  ok(/^analisa-hutang-\d{4}-\d\d-\d\d\.csv$/.test(path.basename(f)) && /Parfex;2;800000;100000;700000/.test(csv) && /Saldo tanpa nota;50000/.test(csv), 'unduh CSV: tren, umur, per supplier');
  fs.unlinkSync(f);
  await page.screenshot({ path: SHOT + '/analisa-1-hari-ini.png', fullPage: true });

  // 2) 75 hari lagi (jam browser dimajukan): nota lewat jatuh tempo masuk kelompok umur yang benar
  const ctx2 = await browser.newContext({ timezoneId: 'Asia/Jakarta', viewport: { width: 390, height: 844 } });
  const p2 = await ctx2.newPage(); p2.on('pageerror', e => errs.push(e.message));
  await p2.clock.install({ time: new Date(Date.now() + 75 * 864e5) });
  await masuk(p2, 'admin@contoh');
  await p2.click('nav [data-t=rekap]'); await p2.click('#t-rekap .lpseg [data-lp=analisa]');
  await tungguTeks(p2, '#anUmur', 'lebih dari 60 hari', 15000);
  const u2 = await p2.innerText('#anUmur');
  ok(/Rp700\.000 sudah lewat jatuh tempo \(atau umurnya, kalau tanpa jatuh tempo\) lebih dari 60 hari/.test(u2), 'H-1 (lewat 65 hari) + H-2 tanpa jatuh tempo (umur 75 hari) = Rp700.000 lewat > 60 hari');
  ok(/Lewat \/ umur 31–60 hari/.test(u2) && /Rp200\.000/.test(u2), 'H-3 (lewat 35 hari) = Rp200.000 di 31–60 hari');
  const ph2 = await p2.locator('#anPihak [data-an]').allInnerTexts();
  ok(/lewat > 60 hari/.test(ph2[0]) && /lewat 31–60 hari/.test(ph2[1]), 'tanda telat per supplier');
  ok(await p2.locator('#anTren svg').count() >= 1, 'tren beberapa bulan → grafik batang muncul');
  await p2.screenshot({ path: SHOT + '/analisa-2-75hari.png', fullPage: true });

  // 3) Kiai boleh lihat (baca saja)
  const ctx3 = await browser.newContext({ timezoneId: 'Asia/Jakarta', viewport: { width: 390, height: 844 } });
  const p3 = await ctx3.newPage(); p3.on('pageerror', e => errs.push(e.message));
  await masuk(p3, 'kiai@contoh');
  await p3.click('nav [data-t=rekap]'); await p3.click('#t-rekap .lpseg [data-lp=analisa]');
  await tungguTeks(p3, '#anPihak', 'Parfex');
  ok(true, 'Kiai bisa melihat analisa');

  ok(errs.length === 0, 'tidak ada error JavaScript ' + errs.join(' | '));
  await browser.close();
  console.log('SEMUA UJI ANALISA LULUS');
})().catch(e => { console.error(e.message); process.exit(1); });
