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
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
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

  // Saldo awal
  await page.click('nav [data-t=atur]');
  await page.waitForSelector('#awalCard:not([hidden])');
  await page.click('#awalBtn');
  const isi = { '1-101': '500000', '1-102': '10000000', '1-103': '70000000', '1-314': '2000000', '1-401': '1000000000', '2-101': '30000000' };
  for (const [k, v] of Object.entries(isi)) await page.fill(`[data-aw="${k}"]`, v), await page.dispatchEvent(`[data-aw="${k}"]`, 'input');
  ok((await page.inputValue('[data-aw="1-401"]')) === '1.000.000.000', 'input saldo awal pakai titik ribuan');
  ok((await teks(page, '#awTot')).includes('Rp1.052.500.000'), 'modal Kiai dihitung otomatis (aset − hutang)');
  await page.click('#awSave'); await page.click('#awSave');
  await page.waitForSelector('#t-hari.on');
  await tungguTeks(page, '#dTxt', 'Selasa, 20 Oktober 2026');
  await tungguTeks(page, '#hKas', 'Rp500.000');
  ok(true, 'saldo awal tersimpan, pindah ke 20 Oktober 2026, kas dalem Rp500.000');

  // Catat penjualan (pagi)
  await page.click('#bCatat');
  await page.click('#cSesi [data-v=pagi]');
  await page.click('[data-k=jual_manual]');
  await page.selectOption('#cK', '4-101'); await page.selectOption('#cD', '1-101');
  await page.type('#cN', '1000000');
  ok((await page.inputValue('#cN')) === '1.000.000' && (await teks(page, '#cNTxt')) === 'Rp1.000.000', 'nominal tampil lengkap Rp1.000.000');
  await page.screenshot({ path: SHOT + '/2-catat.png' });
  await page.click('#cSave');
  await page.waitForFunction(() => !document.querySelector('#hList .wait') && document.querySelector('#hList').innerText.includes('Rp1.000.000'), null, { timeout: 8000 });
  ok(true, 'penjualan terkirim dan muncul di daftar pagi');

  // Validasi form
  await page.click('#bCatat'); await page.click('[data-k=belanja_tempo]');
  await page.selectOption('#cD', '1-401'); await page.type('#cN', '5000');
  await page.click('#cSave');
  ok((await teks(page, '#cErr')).includes('wajib diisi'), 'belanja tempo tanpa nama supplier ditolak di HP');
  await page.click('#ovCatat [data-close]');

  // Biaya listrik (malam)
  await page.click('#bCatat'); await page.click('#cSesi [data-v=malam]'); await page.click('[data-k=biaya]');
  await page.selectOption('#cK', '1-101'); await page.selectOption('#cD', '6-102'); await page.type('#cN', '150000'); await page.fill('#cKet', 'Token listrik');
  await page.click('#cSave');
  await tungguTeks(page, '#hList', 'Token listrik');
  await page.waitForFunction(() => !document.querySelector('#hList .wait'));
  await tungguTeks(page, '#hKas', 'Rp1.350.000');
  ok(true, 'biaya listrik tercatat, kas dalem jadi Rp1.350.000');

  // Hitung uang malam
  await page.click('#bHitung');
  await page.click('#hgSesi [data-v=malam]');
  await page.waitForSelector('#hgIsi [data-a="1-101"] [data-f]');
  await page.waitForFunction(() => document.querySelector('#hgIsi').innerText.includes('buku Rp1.350.000'));
  await page.type('#hgIsi [data-a="1-101"] [data-f]', '1335000');
  await page.type('#hgIsi [data-a="1-102"] [data-f]', '10000000');
  await page.type('#hgIsi [data-a="1-103"] [data-f]', '70000000');
  ok((await teks(page, '#hgIsi [data-a="1-101"] [data-s]')).includes('Kurang Rp15.000'), 'selisih kurang Rp15.000 terlihat sebelum simpan');
  await page.screenshot({ path: SHOT + '/3-hitung.png' });
  await page.click('#hgSave');
  ok((await teks(page, '#hgErr')).includes('wajib diisi'), 'selisih ≥ Rp10.000 tanpa keterangan ditolak');
  await page.fill('#hgIsi [data-a="1-101"] [data-k]', 'Kembalian salah');
  await page.click('#hgSave');
  await page.waitForSelector('#ovHitung.on', { state: 'detached' });
  await tungguTeks(page, '#hKas', 'selisih −Rp15.000');
  ok((await teks(page, '#hKas')).includes('✓ cocok'), 'brankas & ATM cocok, dalem selisih −Rp15.000');

  // Tutup hari
  await page.click('#bTutup'); await page.click('#bTutup');
  await tungguTeks(page, '#dStat', 'Ditutup');
  ok(await page.isDisabled('#bCatat'), 'hari ditutup → tombol catat mati');
  await page.screenshot({ path: SHOT + '/1-hari.png', fullPage: true });

  // Koreksi catatan di hari yang sudah ditutup
  await page.locator('#hList [data-j]', { hasText: 'Saldo awal' }).click();
  ok(await page.locator('#dtKor').isHidden(), 'saldo awal tidak bisa dibatalkan dari layar');
  await page.click('#ovDet [data-close]');
  await page.locator('#hList [data-j]', { hasText: 'Penjualan' }).click();
  await page.waitForSelector('#dtKor:not([hidden])');
  ok((await teks(page, '#dtKorTgl')).includes('Senin, 7 Desember 2026'), 'koreksi hari tertutup diberi tanggal hari ini');
  await page.fill('#dtAlasan', 'Salah sektor'); await page.click('#dtKorBtn'); await page.click('#dtKorBtn');
  await tungguTeks(page, '#toast', 'Koreksi dibuat');
  await page.waitForFunction(() => !document.querySelector('#netTxt').innerText.includes('belum terkirim'), null, { timeout: 8000 });
  ok(true, 'koreksi terkirim');

  // Offline: catat di HP, terkirim saat online
  await page.click('#dNext'); await tungguTeks(page, '#dTxt', 'Rabu, 21 Oktober 2026');
  await page.waitForFunction(() => !document.querySelector('#bCatat').disabled);
  await ctx.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.click('#bCatat'); await page.click('#cSesi [data-v=pagi]'); await page.click('[data-k=jual_manual]');
  await page.selectOption('#cK', '4-111'); await page.selectOption('#cD', '1-101'); await page.type('#cN', '250000'); await page.click('#cSave');
  await tungguTeks(page, '#hList', 'Belum terkirim');
  await tungguTeks(page, '#netTxt', 'Offline · 1 belum terkirim');
  ok(true, 'offline: catatan disimpan di HP');
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForFunction(() => document.querySelector('#netTxt').innerText === 'Online', null, { timeout: 8000 });
  await page.waitForFunction(() => !document.querySelector('#hList .wait') && document.querySelector('#hList').innerText.includes('Rp250.000'), null, { timeout: 8000 });
  ok(true, 'online lagi: catatan terkirim otomatis');

  // Bon
  await page.click('nav [data-t=bon]');
  await tungguTeks(page, '#bonIsi', 'Bon Ibu');
  ok((await teks(page, '#bonIsi')).includes('Rp2.000.000'), 'saldo bon Ibu Rp2.000.000');
  await page.click('#bonIsi [data-a="1-314"]'); await tungguTeks(page, '#rwIsi', 'Saldo awal');
  ok(true, 'riwayat bon terbuka');
  await page.click('#ovRiw [data-close]');

  // Saldo
  await page.click('nav [data-t=saldo]');
  await tungguTeks(page, '#saldoIsi', 'Buku seimbang');
  ok(true, 'neraca: buku seimbang');
  await page.screenshot({ path: SHOT + '/4-saldo.png' });

  // Tidak ada angka singkatan (rb/jt/k)
  let semua = '';
  for (const t of ['hari', 'bon', 'saldo', 'atur']) { await page.click(`nav [data-t=${t}]`); semua += await page.locator('body').innerText(); }
  ok(!/\d\s?(rb|ribu|jt|juta|k)\b/i.test(semua), 'tidak ada angka disingkat (rb/jt/k)');

  // Kiai: hanya lihat
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p2 = await ctx2.newPage();
  p2.on('pageerror', e => errs.push('kiai: ' + e.message));
  await login(p2, 'kiai@contoh');
  await tungguTeks(p2, '#hdrSub', 'Kiai · kiai');
  ok(await p2.locator('#hActs').isHidden(), 'Kiai tidak melihat tombol catat/hitung/tutup');
  await p2.click('nav [data-t=saldo]'); await tungguTeks(p2, '#saldoIsi', 'Buku seimbang');
  ok(true, 'Kiai bisa melihat neraca');

  ok(errs.length === 0, 'tidak ada error JavaScript' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await browser.close();
  console.log('SEMUA UJI LAYAR LULUS');
})().catch(e => { console.error(e.message); process.exit(1); });
