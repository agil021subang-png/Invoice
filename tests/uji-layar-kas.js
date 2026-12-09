// Uji layar kas/ di browser (Playwright) terhadap tests/api-tiruan.py + Postgres lokal.
// Pakai: node tests/uji-layar-kas.js http://127.0.0.1:8787 <folder-screenshot>
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const SHOT = process.argv[3] || '.';
const ok = (c, m) => { if (!c) throw new Error('GAGAL: ' + m); console.log('ok  ' + m); };

async function login(page, email) {
  await page.goto(BASE + '/kas/');
  await page.fill('#lgUrl', BASE);
  await page.fill('#lgKey', 'anon');
  await page.fill('#lgEmail', email);
  await page.fill('#lgPass', 'rahasia');
  await page.click('#lgBtn');
  await page.waitForSelector('#t-hari.on');
}
const teks = (page, sel) => page.locator(sel).innerText();
async function tungguTeks(page, sel, isi) {
  await page.waitForFunction(([s, t]) => (document.querySelector(s) || {}).innerText?.includes(t), [sel, isi], { timeout: 8000 });
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ timezoneId: 'Asia/Jakarta', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });

  // Login gagal lalu berhasil
  await page.goto(BASE + '/kas/');
  ok(await page.locator('#t-atur.on').count() === 1, 'belum masuk → langsung ke Atur');
  await page.fill('#lgUrl', BASE); await page.fill('#lgKey', 'anon'); await page.fill('#lgEmail', 'admin@contoh'); await page.fill('#lgPass', 'salah');
  await page.click('#lgBtn'); await tungguTeks(page, '#toast', 'Email atau password salah');
  ok(true, 'password salah ditolak dengan pesan jelas');
  await login(page, 'admin@contoh');
  await tungguTeks(page, '#hdrSub', 'Agil · admin');
  ok(true, 'masuk sebagai admin');

  // Saldo awal satu layar (buku masih kosong, pembukuan mulai hari ini)
  await tungguTeks(page, '#hBanner', 'Saldo awal belum diisi');
  ok(await page.isDisabled('#bJual'), 'sebelum saldo awal, tombol jualan mati');
  await page.click('#hBanner [data-awal]');
  await page.waitForSelector('#ovAwal.on');
  const isi = { '1-102': '10000000', '1-103': '70000000', '1-101': '500000', '1-314': '2000000' };
  for (const [k, v] of Object.entries(isi)) await page.fill(`[data-aw="${k}"]`, v), await page.dispatchEvent(`[data-aw="${k}"]`, 'input');
  ok((await page.inputValue('[data-aw="1-103"]')) === '70.000.000', 'input saldo awal pakai titik ribuan');
  ok(await page.locator('#awIsi [data-aw="1-401"]').count() === 0, 'saldo awal tanpa stok / hutang (cukup uang + bon)');
  await page.click('#awTambah');
  await page.fill('#awBaru [data-awn]', 'Pak Ujang'); await page.fill('#awBaru [data-awv]', '300000'); await page.dispatchEvent('#awBaru [data-awv]', 'input');
  ok((await teks(page, '#awTot')).includes('Rp82.800.000'), 'modal Kiai otomatis = uang + bon (Rp82.800.000)');
  await page.screenshot({ path: SHOT + '/0-saldo-awal.png', fullPage: true });
  await page.click('#awSave'); await page.click('#awSave');
  await tungguTeks(page, '#toast', 'Pembukuan mulai hari ini');
  const hariIni = await page.evaluate(() => tglPanjang(today()));
  await tungguTeks(page, '#dTxt', hariIni);
  await tungguTeks(page, '#hKas', 'Rp10.000.000');
  ok(true, 'saldo awal tersimpan, mulai ' + hariIni + ', brankas Rp10.000.000');
  ok(await page.locator('#hBanner').innerText() === '', 'banner saldo awal hilang');

  // Jualan per sektor: Parfum ecer 1.000.000 + Altul grosir 500.000, 300.000 masuk ATM
  await page.click('#bJual'); await page.waitForSelector('#ovJual.on');
  await page.type('#jlIsi [data-jl="4-101"]', '1000000'); await page.type('#jlIsi [data-jl="4-112"]', '500000'); await page.type('#jlAtm', '300000');
  const jt = await teks(page, '#jlTot');
  ok(jt.includes('Rp1.500.000') && /brankas\s+Rp1\.200\.000/.test(jt), 'total jualan Rp1.500.000, tunai ke brankas Rp1.200.000');
  await page.screenshot({ path: SHOT + '/2-jualan.png' });
  await page.click('#jlSave');
  await page.waitForFunction(() => !document.querySelector('#hList .wait') && document.querySelector('#hList').innerText.includes('Rp1.500.000'), null, { timeout: 8000 });
  await tungguTeks(page, '#hKas', 'Rp11.200.000'); await tungguTeks(page, '#hKas', 'Rp70.300.000');
  ok(true, 'jualan tercatat: brankas Rp11.200.000, ATM Rp70.300.000');
  await tungguTeks(page, '#hStat', 'Rp1.500.000');
  ok(true, 'kartu ringkas: jualan hari ini Rp1.500.000');
  await tungguTeks(page, '#hKas .big', 'Rp82.000.000');
  ok(true, 'total uang besar di beranda Rp82.000.000');
  await page.waitForSelector('#hTren svg polyline');
  ok((await teks(page, '#hTren')).includes('Jualan 30 hari'), 'grafik garis jualan 30 hari tampil');
  await page.click('#bJual'); await page.type('#jlIsi [data-jl="4-101"]', '1000'); await page.type('#jlAtm', '5000'); await page.click('#jlSave');
  ok((await teks(page, '#jlErr')).includes('tidak boleh lebih'), 'uang ATM lebih dari jualan ditolak');
  await page.click('#ovJual [data-close]');

  // Pengeluaran: listrik dari brankas, barang modal wajib nama, bon orang baru dari dalem
  await page.click('#bPlus'); await page.waitForSelector('#ovPlus.on');
  await page.screenshot({ path: SHOT + '/7-menu-catat.png' });
  await page.click('#ovPlus [data-pl=bKeluar]'); await page.waitForSelector('#ovKeluar.on');
  ok(true, 'tombol + di tengah membuka menu catat → pengeluaran');
  await page.selectOption('#klJenis', 'biaya|6-102'); await page.type('#klN', '150000'); await page.fill('#klKet', 'Token listrik');
  ok((await page.inputValue('#klDari')) === '1-102', 'dibayar dari brankas (bawaan)');
  await page.screenshot({ path: SHOT + '/3-pengeluaran.png' });
  await page.click('#klSave');
  await tungguTeks(page, '#hList', 'Token listrik');
  await page.waitForFunction(() => !document.querySelector('#hList .wait'));
  await tungguTeks(page, '#hKas', 'Rp11.050.000');
  ok(true, 'listrik Rp150.000 tercatat, brankas jadi Rp11.050.000');
  // Penjaga dobel: nominal + jenis + akun sama dalam 3 hari → diingatkan dulu
  await page.click('#bKeluar'); await page.selectOption('#klJenis', 'biaya|6-102'); await page.type('#klN', '150000'); await page.fill('#klKet', 'Token listrik lagi');
  await page.click('#klSave'); await tungguTeks(page, '#klErr', 'Kayaknya sudah dicatat');
  ok((await teks(page, '#klErr')).includes('Token listrik') && await page.locator('#ovKeluar.on').isVisible(), 'dobel: diingatkan "Kayaknya sudah dicatat (No. …, Token listrik)", belum disimpan');
  await page.click('#klSave'); await tungguTeks(page, '#hList', 'Token listrik lagi');
  await page.waitForFunction(() => !document.querySelector('#hList .wait'));
  await tungguTeks(page, '#hKas', 'Rp10.900.000'); ok(true, 'tekan Simpan sekali lagi → tetap tersimpan');
  // Salah pencet → batalkan 1 ketukan (alasan sudah terisi)
  await page.click('#hList [data-j]:has-text("Token listrik lagi")'); await page.waitForSelector('#ovDet.on');
  ok((await page.inputValue('#dtAlasan')) === 'Salah pencet / dobel', 'batalkan: alasan sudah terisi otomatis');
  await page.click('#dtKorBtn'); await page.click('#dtKorBtn');
  await tungguTeks(page, '#hList', 'Batal No.'); await page.waitForFunction(() => !document.querySelector('#hList .wait'));
  await tungguTeks(page, '#hKas', 'Rp11.050.000'); ok(true, 'catatan dobel dibatalkan, brankas kembali Rp11.050.000');
  await page.click('#bKeluar'); await page.selectOption('#klJenis', 'barang_modal|1-501'); await page.type('#klN', '5000'); await page.click('#klSave');
  ok((await teks(page, '#klErr')).includes('Nama barang wajib'), 'barang modal tanpa nama ditolak');
  await page.selectOption('#klJenis', 'bon_keluar|*'); await page.selectOption('#klBon', '__baru');
  await page.fill('#klBonBaru', 'Mang Dedi'); await page.selectOption('#klDari', '1-101');
  await page.fill('#klN', ''); await page.type('#klN', '100000'); await page.fill('#klKet', ''); await page.click('#klSave');
  ok((await teks(page, '#klErr')).includes('Untuk apa wajib'), 'bon tanpa keterangan ditolak (keterangan wajib)');
  await page.fill('#klKet', 'beras'); await page.click('#klSave');
  await tungguTeks(page, '#hList', 'Bon Mang Dedi');
  await page.waitForFunction(() => !document.querySelector('#hList .wait'));
  await tungguTeks(page, '#hKas', 'Rp400.000');
  ok(true, 'bon orang baru (Mang Dedi) Rp100.000 dari dalem, dalem jadi Rp400.000');

  // Bon lama yang belum tercatat (sebelum hari ditutup)
  await page.click('nav [data-t=bon]'); await page.waitForSelector('#bBonLama:not([hidden])');
  await page.click('#bBonLama'); await page.waitForSelector('#ovBonLama.on');
  await page.fill('#blIsi [data-bln]', 'Ibu'); await page.fill('#blIsi [data-blv]', '500000'); await page.dispatchEvent('#blIsi [data-blv]', 'input');
  await page.click('#blTambah');
  await page.locator('#blIsi [data-bln]').nth(1).fill('Bu Siti'); await page.locator('#blIsi [data-blv]').nth(1).fill('200000'); await page.locator('#blIsi [data-blv]').nth(1).dispatchEvent('input');
  ok((await teks(page, '#blTot')).includes('Rp700.000'), 'total bon lama Rp700.000');
  await page.click('#blSave'); await page.click('#blSave');
  await tungguTeks(page, '#toast', 'Bon lama Rp700.000 tersimpan');
  await tungguTeks(page, '#bonIsi', 'Bon Bu Siti');
  ok((await teks(page, '#bonIsi')).includes('Rp2.500.000'), 'bon Ibu jadi Rp2.500.000, orang baru Bu Siti masuk');

  // Orang bon baru (saldo Rp0) lalu pisah bon Ibu ke Kak Hiba (sudah ada) + Kak Titi (baru)
  await page.click('#bBonBaru'); await page.fill('#bbNama', 'Ibu'); await page.click('#bbSave');
  ok((await teks(page, '#bbErr')).includes('sudah ada'), 'nama bon yang sudah ada ditolak');
  await page.fill('#bbNama', 'Kak Hiba'); await page.press('#bbNama', 'Enter');
  await tungguTeks(page, '#toast', 'Bon Kak Hiba ditambahkan'); await tungguTeks(page, '#bonIsi', 'Bon Kak Hiba');
  ok(true, 'orang bon baru Kak Hiba (Rp0)');
  await page.click('#bonIsi [data-a]:has-text("Bon Ibu")'); await page.waitForSelector('#ovRiw.on');
  await page.click('#rwActs [data-p=pisah]'); await page.waitForSelector('#ovPisah.on');
  ok((await page.locator('#psDari option:checked').innerText()).includes('Bon Ibu'), 'pisah dari riwayat: bon asal sudah terpilih');
  await page.fill('#psIsi [data-psn]', 'Kak Hiba'); await page.fill('#psIsi [data-psv]', '300000'); await page.dispatchEvent('#psIsi [data-psv]', 'input');
  await page.click('#psTambah');
  await page.locator('#psIsi [data-psn]').nth(1).fill('Kak Titi'); await page.locator('#psIsi [data-psv]').nth(1).fill('9000000'); await page.locator('#psIsi [data-psv]').nth(1).dispatchEvent('input');
  await page.click('#psSave');
  ok((await teks(page, '#psErr')).includes('Lebih besar dari saldo'), 'pisah lebih dari saldo ditolak');
  await page.locator('#psIsi [data-psv]').nth(1).fill('200000'); await page.locator('#psIsi [data-psv]').nth(1).dispatchEvent('input');
  ok(/Sisa di Bon Ibu\s+Rp2\.000\.000/.test(await teks(page, '#psTot')), 'sisa bon Ibu Rp2.000.000 terlihat sebelum simpan');
  await page.click('#psSave'); await page.click('#psSave');
  await tungguTeks(page, '#toast', 'Rp500.000 dipindah dari Bon Ibu');
  await tungguTeks(page, '#bonIsi', 'Bon Kak Titi');
  const bt = await teks(page, '#bonIsi');
  ok(/Bon Ibu\s+Rp2\.000\.000/.test(bt) && /Bon Kak Hiba\s+Rp300\.000/.test(bt) && /Bon Kak Titi\s+Rp200\.000/.test(bt), 'bon terpisah: Ibu Rp2.000.000, Kak Hiba Rp300.000, Kak Titi Rp200.000');
  await page.click('#bonIsi [data-a]:has-text("Bon Kak Titi")'); await tungguTeks(page, '#rwIsi', 'Pisah bon dari Bon Ibu');
  const [dl0] = await Promise.all([page.waitForEvent('download'), page.click('#rwCsv')]);
  const csv0 = require('fs').readFileSync(await dl0.path(), 'utf8');
  ok(dl0.suggestedFilename() === 'rincian-bon-kak-titi.csv' && csv0.includes('Pisah / pindah bon;Pisah bon dari Bon Ibu;200000;0;200000'), 'unduh rincian per bon (Kak Titi) ke Excel, dengan kolom sisa');
  ok(/sisa Rp200\.000/.test(await teks(page, '#rwIsi')) && /Sisa\s+Rp200\.000/.test(await teks(page, '#rwIsi')), 'rincian bon: saldo berjalan per catatan + sisa');
  await page.evaluate(() => { window.__wa = null; window.open = u => { window.__wa = u; return null } });
  await page.click('#rwWa');
  const wa0 = decodeURIComponent(await page.evaluate(() => window.__wa || ''));
  ok(wa0.includes('Rincian Bon Kak Titi') && wa0.includes('Pisah bon dari Bon Ibu') && wa0.includes('Sisa: Rp200.000'), 'kirim rincian bon lewat WA: tanggal, keterangan, sisa');
  await page.click('#ovRiw [data-close]');

  // Hutang supplier & piutang pelanggan (gabungan app Tagihan) di tab Bon
  await page.click('#bonSeg [data-v=hutang]');
  await tungguTeks(page, '#bonIsi', 'Total hutang ke supplier');
  ok((await teks(page, '#bPihakBaru')) === '+ Supplier baru' && !(await page.locator('#bBonLama').isVisible()), 'pilihan Hutang: tombol supplier baru, tanpa tombol bon lama');
  await page.click('#bPihakBaru'); await page.fill('#bbNama', 'Parfex'); await page.click('#bbSave');
  await tungguTeks(page, '#toast', 'Hutang Parfex ditambahkan'); await tungguTeks(page, '#bonIsi', 'Hutang Parfex');
  await page.click('#bonIsi [data-a]:has-text("Hutang Parfex")'); await page.waitForSelector('#ovRiw.on');
  ok((await teks(page, '#rwActs')).includes('+ Nota') && (await teks(page, '#rwActs')).includes('Bayar hutang'), 'riwayat supplier: tombol nota & bayar hutang');
  await page.click('#rwActs [data-p=nota]'); await page.waitForSelector('#ovNota.on');
  ok((await page.locator('#ntPihak option:checked').innerText()) === 'Parfex', 'nota baru: supplier sudah terpilih');
  ok((await page.inputValue('#ntJt')) === await page.evaluate(() => addD(today(), 14)), 'jatuh tempo bawaan 14 hari');
  await page.click('#ntSave'); ok((await teks(page, '#ntErr')).includes('No. nota wajib'), 'nota tanpa nomor ditolak');
  await page.fill('#ntNo', 'SMG.066879'); await page.click('#ntMode [data-v=rinci]');
  const rw = page.locator('#ntBaris .ntRow');
  await rw.nth(0).locator('[data-nn]').fill('Botol 30ml'); await rw.nth(0).locator('[data-nq]').fill('200'); await rw.nth(0).locator('[data-nh]').type('2500');
  await rw.nth(1).locator('[data-nn]').fill('Bibit melati'); await rw.nth(1).locator('[data-nq]').fill('1'); await rw.nth(1).locator('[data-nh]').type('1500000');
  ok((await teks(page, '#ntTot')).includes('Rp2.000.000'), 'rincian barang dijumlah otomatis: Rp2.000.000');
  await page.screenshot({ path: SHOT + '/4c-nota.png', fullPage: true });
  await page.click('#ntSave'); await tungguTeks(page, '#toast', 'Nota SMG.066879 Rp2.000.000 tersimpan');
  await page.waitForSelector('#ovRiw.on'); await tungguTeks(page, '#rwIsi', 'SMG.066879');
  ok(true, 'setelah simpan nota, balik ke riwayat supplier'); await page.click('#ovRiw [data-close]');
  await tungguTeks(page, '#bonIsi', '1 nota belum lunas');
  ok(/Hutang Parfex[\s\S]*1 nota belum lunas · jatuh tempo[\s\S]*Rp2\.000\.000/.test(await teks(page, '#bonIsi')), 'hutang Parfex Rp2.000.000, 1 nota belum lunas + jatuh tempo');
  await page.click('#bonIsi [data-a]:has-text("Hutang Parfex")'); await tungguTeks(page, '#rwIsi', 'SMG.066879');
  await page.click('#rwIsi [data-nota]'); await page.waitForSelector('#ovNotaDet.on');
  const nd = await teks(page, '#ndIsi');
  ok(nd.includes('Botol 30ml') && /200 × Rp2\.500/.test(nd) && /Sisa\s+Rp2\.000\.000/.test(nd), 'detail nota: rincian barang + sisa');
  await page.click('#ndActs [data-nd=bayar]'); await page.waitForSelector('#ovBayarNota.on');
  ok((await page.inputValue('#bnTot')) === '2.000.000', 'bayar dari nota: sisa terisi otomatis');
  await page.fill('#bnTot', ''); await page.type('#bnTot', '500000');
  ok((await page.inputValue('#bnList [data-bn]')) === '500.000', 'jumlah dibagi ke nota');
  await page.click('#bnSave'); await tungguTeks(page, '#toast', 'Pembayaran Rp500.000 tersimpan');
  await page.waitForSelector('#ovRiw.on'); await page.click('#ovRiw [data-close]');
  await tungguTeks(page, '#bonIsi', 'Rp1.500.000');
  await page.click('#bonIsi [data-a]:has-text("Hutang Parfex")'); await tungguTeks(page, '#rwIsi', 'dibayar Rp500.000');
  await page.click('#rwIsi [data-nota]'); await page.waitForSelector('#ovNotaDet.on');
  ok(/Cicilan\s+1×/i.test(await teks(page, '#ndIsi')) && /Sisa\s+Rp1\.500\.000/.test(await teks(page, '#ndIsi')), 'cicilan tercatat di nota, sisa Rp1.500.000');
  await page.click('#ovNotaDet [data-close]'); await page.click('#ovRiw [data-close]');
  await page.click('#bonSeg [data-v=piutang]'); await tungguTeks(page, '#bonIsi', 'Total piutang pelanggan');
  await page.click('#bPihakBaru'); ok((await teks(page, '#bbJudul')) === 'Pelanggan baru', 'pilihan Piutang: tambah pelanggan');
  await page.fill('#bbNama', 'Kia Parfum'); await page.press('#bbNama', 'Enter');
  await tungguTeks(page, '#bonIsi', 'Piutang Kia Parfum');
  await page.click('#bonIsi [data-a]:has-text("Piutang Kia Parfum")'); await page.waitForSelector('#ovRiw.on');
  ok((await teks(page, '#rwActs')).includes('Pelanggan bayar') && (await teks(page, '#rwActs')).includes('Tagih lewat WA'), 'riwayat pelanggan: nota, pelanggan bayar, tagih WA');
  await page.click('#rwActs [data-p=nota]'); await page.waitForSelector('#ovNota.on');
  await page.fill('#ntNo', 'J-01'); await page.type('#ntN', '700000'); await page.check('#ntLama');
  await page.click('#ntSave'); await tungguTeks(page, '#toast', 'Nota J-01 Rp700.000 tersimpan');
  await page.waitForSelector('#ovRiw.on'); await tungguTeks(page, '#rwIsi', 'J-01');
  await page.evaluate(() => { window.__wa = null; window.open = u => { window.__wa = u; return null } });
  await page.click('#rwActs [data-p=tagih]');
  const wa2 = decodeURIComponent(await page.evaluate(() => window.__wa || ''));
  ok(wa2.includes('Kia Parfum') && wa2.includes('Nota J-01') && wa2.includes('Total sisa: Rp700.000'), 'tagih piutang lewat WA: nota + total sisa');
  await page.click('#rwActs [data-p=bayarnota]'); await page.waitForSelector('#ovBayarNota.on');
  ok((await teks(page, '#bnKasLbl')) === 'Uang masuk ke', 'pelanggan bayar: uang masuk ke kas');
  await page.type('#bnTot', '500000'); await page.click('#bnSave'); await tungguTeks(page, '#toast', 'Pembayaran Rp500.000 tersimpan');
  await page.waitForSelector('#ovRiw.on'); await tungguTeks(page, '#rwIsi', 'Rp200.000');
  ok(/Nota belum lunas\s+Rp200\.000/i.test(await teks(page, '#rwIsi')), 'piutang Kia Parfum tinggal Rp200.000, riwayat terbuka lagi');
  await page.click('#ovRiw [data-close]'); await page.click('#bonSeg [data-v=bon]');
  await page.click('nav [data-t=hari]');
  await tungguTeks(page, '#hKas .big', 'Rp81.750.000');
  ok(true, 'bon lama tidak mengubah uang kas');

  // Offline: pengeluaran disimpan di HP, terkirim saat online
  await ctx.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.click('#bKeluar'); await page.selectOption('#klJenis', 'prive|3-201'); await page.type('#klN', '50000'); await page.click('#klSave');
  await tungguTeks(page, '#hList', 'Belum terkirim');
  await tungguTeks(page, '#netTxt', 'Offline · 1 belum terkirim');
  ok(true, 'offline: catatan disimpan di HP');
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForFunction(() => document.querySelector('#netTxt').innerText === 'Online', null, { timeout: 8000 });
  await page.waitForFunction(() => !document.querySelector('#hList .wait') && document.querySelector('#hList').innerText.includes('Rp50.000'), null, { timeout: 8000 });
  await tungguTeks(page, '#hKas', 'Rp11.000.000');
  ok(true, 'online lagi: setoran ndalem terkirim, brankas Rp11.000.000');

  // Hitung uang malam → selisih otomatis → hari ditutup otomatis
  await page.click('#bHitung');
  await page.waitForSelector('#hgIsi [data-a="1-101"] [data-f]');
  ok(await page.locator('#hgSesi').isHidden(), 'hitung uang hanya malam (tanpa pilihan sesi)');
  await page.waitForFunction(() => document.querySelector('#hgIsi').innerText.includes('buku Rp400.000'));
  await page.type('#hgIsi [data-a="1-102"] [data-f]', '10985000');
  ok((await teks(page, '#hgTot')).includes('Baru 1 dari 4'), 'belum semua diisi → belum ditutup');
  await page.type('#hgIsi [data-a="1-103"] [data-f]', '70300000');
  await page.type('#hgIsi [data-a="1-101"] [data-f]', '400000');
  await page.type('#hgIsi [data-a="1-104"] [data-f]', '0');
  ok((await teks(page, '#hgIsi [data-a="1-102"] [data-s]')).includes('Kurang Rp15.000'), 'selisih brankas kurang Rp15.000 terlihat sebelum simpan');
  ok((await teks(page, '#hgTot')).includes('Kurang Rp15.000') && (await teks(page, '#hgSave')) === 'Simpan & tutup hari', 'selisih total tampil, tombol jadi Simpan & tutup hari');
  await page.screenshot({ path: SHOT + '/4-hitung.png' });
  await page.click('#hgSave');
  ok((await teks(page, '#hgErr')).includes('wajib diisi'), 'selisih ≥ Rp10.000 tanpa keterangan ditolak');
  await page.fill('#hgIsi [data-a="1-102"] [data-k]', 'Kembalian salah');
  await page.click('#hgSave');
  await tungguTeks(page, '#toast', 'hari ditutup');
  await tungguTeks(page, '#dStat', 'Ditutup');
  await tungguTeks(page, '#hStat', '−Rp15.000');
  ok((await teks(page, '#hKas')).includes('selisih −Rp15.000'), 'hari ditutup otomatis, selisih −Rp15.000 di kartu & di brankas');
  ok(await page.isDisabled('#bJual') && await page.isDisabled('#bKeluar'), 'hari ditutup → tombol input mati');
  await page.screenshot({ path: SHOT + '/1-hari.png', fullPage: true });
  ok(!(await page.locator('#bWa').isHidden()), 'tombol kirim ringkasan WhatsApp tampil');
  const wa = await page.evaluate(() => teksWa());
  ok(wa.includes('Jualan: Rp1.500.000') && wa.includes('Selisih hitung uang: kurang Rp15.000') && wa.includes('Status: Ditutup'), 'teks ringkasan WhatsApp lengkap');

  // Koreksi catatan di hari yang sudah ditutup
  await page.locator('#hList [data-j]', { hasText: 'Saldo awal' }).click();
  ok(await page.locator('#dtKor').isHidden(), 'saldo awal tidak bisa dibatalkan dari layar');
  await page.click('#ovDet [data-close]');
  await page.locator('#hList [data-j]', { hasText: 'Token listrik' }).first().click();
  await page.waitForSelector('#dtKor:not([hidden])');
  ok((await teks(page, '#dtKorTgl')).includes(hariIni), 'koreksi diberi tanggal hari ini');
  await page.click('#ovDet [data-close]');

  // Margin perkiraan (admin utama)
  await page.click('nav [data-t=atur]');
  await page.waitForSelector('#mgCard:not([hidden]) #mg_parfum');
  await page.fill('#mg_parfum', '25,55'); await page.click('#mgBtn');
  ok((await teks(page, '#mgErr')).includes('maksimal 1 angka'), 'margin 2 angka di belakang koma ditolak');
  await page.fill('#mg_parfum', '25,5'); await page.fill('#mg_altul', '30'); await page.fill('#mg_quran', '');
  await page.click('#mgBtn'); await tungguTeks(page, '#toast', 'Margin disimpan');
  ok(true, 'margin Parfum 25,5% & Altul 30% disimpan, Al-Qur\'an kosong');

  // Rekap bulan ini
  await page.click('nav [data-t=rekap]');
  await tungguTeks(page, '#rkIsi', 'Ditutup lengkap');
  const rk = await teks(page, '#rkIsi');
  await page.waitForSelector('#rkGraf .donut svg circle');
  const gr = await teks(page, '#rkGraf');
  ok(gr.includes('Jualan per sektor') && /Parfum\s+67%/.test(gr) && /Altul\s+33%/.test(gr), 'donat jualan per sektor: Parfum 67%, Altul 33%');
  ok(gr.includes('Uang keluar') && gr.includes('Jualan vs belanja per minggu'), 'donat uang keluar & batang mingguan tampil');
  ok(/Ditutup lengkap\s+1 hari/.test(rk), 'rekap: 1 hari ditutup lengkap');
  ok(/Penjualan Parfum ecer\s+Rp1\.000\.000/.test(rk) && /Penjualan Altul grosir\s+Rp500\.000/.test(rk) && rk.includes('Rp1.500.000'), 'penjualan Rp1.500.000 per akun');
  ok(/Listrik\s+Rp150\.000/.test(rk), 'biaya listrik Rp150.000');
  ok(/Selisih kas harian[^\n]*\s+Rp15\.000/.test(rk), 'selisih kas harian Rp15.000');
  ok(/Parfum · margin 25,5%\s+Rp255\.000/.test(rk) && /Altul · margin 30%\s+Rp150\.000/.test(rk) && /Al-Qur'an · margin belum diisi\s+—/.test(rk), 'laba perkiraan = jualan × margin per sektor');
  await page.screenshot({ path: SHOT + '/6-rekap.png', fullPage: true });
  // Ketuk angka → rincian catatan (tanggal, keterangan, nominal) + kirim WA
  await page.click('#rkIsi tr[data-rf]:has-text("Listrik")'); await page.waitForSelector('#ovRinci.on');
  await tungguTeks(page, '#rcIsi', 'Token listrik');
  const rc = await teks(page, '#rcIsi');
  ok(/Total · \d+ catatan\s+Rp150\.000/.test(rc) && rc.includes('Kas brankas'), 'ketuk biaya Listrik → rincian: Token listrik Rp150.000 dari Kas brankas');
  await page.screenshot({ path: SHOT + '/6b-rincian.png' });
  await page.evaluate(() => { window.__wa = null; window.open = u => { window.__wa = u; return null } });
  await page.click('#rcWa');
  const wa1 = decodeURIComponent(await page.evaluate(() => window.__wa || ''));
  ok(wa1.includes('Listrik') && wa1.includes('Token listrik — Rp150.000') && wa1.includes('Total: Rp150.000'), 'kirim rincian pengeluaran lewat WA');
  await page.click('#ovRinci [data-close]');
  await page.click('#rkGraf .leg [data-rf]:has-text("Biaya toko")'); await tungguTeks(page, '#rcIsi', 'Token listrik');
  ok(true, 'ketuk "Biaya toko" di donat → rincian');
  await page.click('#ovRinci [data-close]');
  const bln = await page.evaluate(() => BLN);
  const [dl1] = await Promise.all([page.waitForEvent('download'), page.click('#rkCsvRekap')]);
  const csv1 = require('fs').readFileSync(await dl1.path(), 'utf8');
  ok(dl1.suggestedFilename() === 'rekap-kas-' + bln + '.csv' && csv1.charCodeAt(0) === 0xfeff && csv1.includes('Penjualan;Penjualan Parfum ecer;1000000;Rp'), 'unduh rekap CSV (Excel, titik koma, angka utuh)');
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#rkCsvBuku')]);
  const csv2 = require('fs').readFileSync(await dl2.path(), 'utf8').trim().split('\r\n');
  ok(csv2[0].includes('Tanggal;Sesi;No') && csv2.some(l => l.includes('Token listrik')), 'unduh buku harian CSV (' + (csv2.length - 1) + ' baris)');

  // Bon
  await page.click('nav [data-t=bon]');
  await tungguTeks(page, '#bonIsi', 'Bon Ibu');
  ok(/Bon Ibu\s+Rp2\.000\.000/.test(await teks(page, '#bonIsi')), 'saldo bon Ibu Rp2.000.000');
  ok((await teks(page, '#bonIsi')).includes('Bon Pak Ujang') && (await teks(page, '#bonIsi')).includes('Bon Mang Dedi'), 'orang baru dari saldo awal & pengeluaran muncul di Bon');
  await page.click('#bonIsi [data-a="1-320"]'); await tungguTeks(page, '#rwIsi', 'Saldo awal');
  ok(true, 'riwayat bon Pak Ujang terbuka');
  await page.click('#ovRiw [data-close]');
  await page.click('#bBonLama');
  await tungguTeks(page, '#toast', 'sudah ditutup');
  ok(await page.locator('#ovBonLama.on').count() === 0, 'hari sudah ditutup → bon lama tidak menahan, diminta isi besok');

  // Saldo
  await page.click('nav [data-t=rekap]'); await page.click('#t-rekap .lpseg [data-lp=saldo]');
  await tungguTeks(page, '#saldoIsi', 'Buku seimbang');
  ok(true, 'neraca: buku seimbang');
  ok((await teks(page, '#saldoIsi')).includes('stok lama tidak dicatat'), 'persediaan diberi keterangan bukan stok asli');
  await page.screenshot({ path: SHOT + '/4-saldo.png' });

  // Tidak ada angka singkatan (rb/jt/k)
  let semua = '';
  for (const t of ['hari', 'bon', 'rekap', 'atur']) { await page.click(`nav [data-t=${t}]`); semua += await page.locator('body').innerText(); }
  await page.click('nav [data-t=rekap]'); await page.click('#t-rekap .lpseg [data-lp=saldo]'); semua += await page.locator('body').innerText();
  ok(!/\d\s?(rb|ribu|jt|juta|k)\b/i.test(semua), 'tidak ada angka disingkat (rb/jt/k)');

  // Komputer: menu di kiri, beranda dua kolom, jendela di tengah, Esc menutup
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('nav [data-t=hari]'); await page.waitForTimeout(200);
  const nb = await page.locator('nav').boundingBox(), k1 = await page.locator('#t-hari .kol1').boundingBox(), k2 = await page.locator('#t-hari .kol2').boundingBox();
  ok(nb.x < 30 && nb.height >= 850 && nb.width < 100, 'komputer: menu jadi jalur ikon di kiri');
  ok(k2.x > k1.x + k1.width && Math.abs(k2.y - k1.y) < 5, 'komputer: beranda dua kolom (uang kiri, grafik kanan)');
  await page.click('#bPlus'); await page.waitForSelector('#ovPlus.on');
  const sb = await page.locator('#ovPlus .sheet').boundingBox();
  ok(sb.y > 20 && sb.x > nb.width && Math.abs(sb.x + sb.width / 2 - 720) < 150, 'komputer: jendela muncul di tengah layar');
  await page.keyboard.press('Escape'); await page.waitForSelector('#ovPlus.on', { state: 'detached' }).catch(() => {});
  ok(await page.locator('#ovPlus.on').count() === 0, 'komputer: Esc menutup jendela');
  await page.screenshot({ path: SHOT + '/8-komputer.png' });
  await page.click('nav [data-t=rekap]'); await page.waitForSelector('#rkGraf .donut');
  await page.screenshot({ path: SHOT + '/9-komputer-laporan.png' });
  await page.setViewportSize({ width: 390, height: 844 });

  // Kiai: hanya lihat
  const ctx2 = await browser.newContext({ timezoneId: 'Asia/Jakarta', viewport: { width: 390, height: 844 } });
  const p2 = await ctx2.newPage();
  p2.on('pageerror', e => errs.push('kiai: ' + e.message));
  await login(p2, 'kiai@contoh');
  await tungguTeks(p2, '#hdrSub', 'Kiai · kiai');
  ok(await p2.locator('#hActs').isHidden(), 'Kiai tidak melihat tombol catat/hitung/tutup');
  ok(await p2.locator('#bPlus').isHidden(), 'Kiai tidak melihat tombol + catat');
  await p2.click('nav [data-t=rekap]'); await p2.click('#t-rekap .lpseg [data-lp=saldo]'); await tungguTeks(p2, '#saldoIsi', 'Buku seimbang');
  ok(true, 'Kiai bisa melihat neraca');
  await p2.click('nav [data-t=rekap]');
  await tungguTeks(p2, '#rkIsi', 'Penjualan Parfum ecer');
  ok(true, 'Kiai bisa melihat rekap bulanan');
  await tungguTeks(p2, '#rkIsi', 'margin 25,5%');
  await p2.click('nav [data-t=atur]'); await tungguTeks(p2, '#mgIsi', '25,5%');
  ok(await p2.locator('#mgBtn').isHidden() && await p2.locator('#mg_parfum').count() === 0, 'Kiai hanya melihat margin, tidak bisa mengubah');

  ok(errs.length === 0, 'tidak ada error JavaScript' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await browser.close();
  console.log('SEMUA UJI LAYAR LULUS');
})().catch(e => { console.error(e.message); process.exit(1); });
