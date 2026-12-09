// Uji "✨ Tanya AI" + menu "Catat lainnya" di kas/ — KO AI ditiru server kecil (data contoh, bukan data toko).
// Pakai di buku KOSONG (reset database dulu), API tiruan jalan di BASE:
//   node tests/uji-tanya-ai.js http://127.0.0.1:8787 [folder-screenshot]
const http = require('http');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787', SHOT = process.argv[3] || '.';
const KO_PORT = 8794, KO = 'http://127.0.0.1:' + KO_PORT, TOKEN = 'token-aplikasi-uji-1234567890';
const ok = (c, m) => { if (!c) throw new Error('GAGAL: ' + m); console.log('ok  ' + m); };

const tanya = [];
let jawabStatus = 200;
const srv = http.createServer((req, res) => {
  const cors = { 'access-control-allow-origin': req.headers.origin || '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const body = JSON.parse(b || '{}');
    const kirim = (s, j) => { res.writeHead(s, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
    if (req.url === '/api/kas/nota-masuk') return kirim(200, []);
    if (req.url !== '/api/kas/tanya') return kirim(200, { ok: true, hari: 0 });
    tanya.push({ auth: req.headers.authorization, body });
    if (jawabStatus !== 200) return kirim(jawabStatus, { error: 'Too many questions this hour. Try again in a bit.' });
    if (tanya.length === 1) return kirim(200, { jawaban: 'Uang lo sekarang:\n\nTempat | Saldo\n---|---\nKas brankas | **Rp10.000.000**\n\nSumber: saldo akun 1-102.', otak: 'workers-ai', angka_tak_terverifikasi: [] });
    return kirim(200, { jawaban: 'Kira-kira Rp99.999.999.\n\n⚠️ Angka ini belum bisa dicek dari data Buku Kas: Rp99.999.999.', otak: 'workers-ai', angka_tak_terverifikasi: ['99999999'] });
  });
});
const tungguTeks = (page, sel, t, ms = 10000) => page.waitForFunction(([s, t]) => (document.querySelector(s) || {}).innerText?.includes(t), [sel, t], { timeout: ms });
async function masuk(browser, email) {
  const ctx = await browser.newContext({ timezoneId: 'Asia/Jakarta', viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(([url, tok]) => { if (!localStorage.getItem('abw_tagihan_v1_abai')) localStorage.setItem('abw_tagihan_v1_abai', JSON.stringify({ url, tok })); }, [KO, TOKEN]);
  const page = await ctx.newPage();
  await page.goto(BASE + '/kas/');
  await page.fill('#lgUrl', BASE); await page.fill('#lgKey', 'anon'); await page.fill('#lgEmail', email); await page.fill('#lgPass', 'rahasia');
  await page.click('#lgBtn'); await page.waitForSelector('#t-hari.on');
  return { ctx, page };
}

(async () => {
  await new Promise(r => srv.listen(KO_PORT, '127.0.0.1', r));
  const browser = await chromium.launch();
  const errs = [];
  const { ctx, page } = await masuk(browser, 'admin@contoh');
  page.on('pageerror', e => errs.push(e.message));
  await tungguTeks(page, '#hBanner', 'Saldo awal belum diisi');
  await page.click('#hBanner [data-awal]'); await page.waitForSelector('#ovAwal.on');
  await page.fill('[data-aw="1-102"]', '10000000'); await page.dispatchEvent('[data-aw="1-102"]', 'input');
  await page.click('#awSave'); await page.click('#awSave');
  await tungguTeks(page, '#toast', 'Pembukuan mulai hari ini');

  // 1) Catat lainnya: dikelompokkan, yang sering di atas
  await page.click('#bCatat'); await page.waitForSelector('#ovCatat.on');
  const grup = await page.$$eval('#cPilih .sec', xs => xs.map(x => x.textContent.trim()));
  ok(grup[0] === 'Sering dipakai' && grup.includes('Hutang / piutang') && grup[grup.length - 1] === 'Sudah ada tombolnya sendiri', 'Catat lainnya: dikelompokkan (Sering dipakai di atas)');
  ok((await page.$$eval('#cPilih [data-k]', xs => xs.map(x => x.dataset.k)))[0] === 'bon_bayar', 'tombol pertama: Bayar bon');
  await page.click('#cPilih [data-k="belanja_tempo"]'); await page.waitForSelector('#ovNota.on');
  ok(/belanja tempo/i.test(await page.innerText('#ntJudul')) && !(await page.isVisible('#ovCatat')), 'Belanja tempo hari ini → langsung form nota');
  await page.click('#ovNota [data-close]');
  await page.click('#bCatat'); await page.click('#cPilih [data-k="pindah_uang"]');
  ok(await page.isVisible('#cForm'), 'jenis biasa tetap ke form catat seperti dulu');
  await page.click('#ovCatat [data-close]');

  // 2) Tanya AI: tombol cuma untuk admin/cadangan yang tersambung KO AI
  ok(await page.isVisible('#bTanya'), 'admin: tombol ✨ Tanya AI tampil');
  await page.click('#bTanya'); await page.waitForSelector('#ovTanya.on');
  ok(await page.locator('#tyContoh [data-q]').count() >= 3, 'contoh pertanyaan tampil');
  await page.screenshot({ path: SHOT + '/tanya-0.png' });
  await page.fill('#tyQ', 'saldo uang gw berapa?'); await page.click('#tyKirim');
  await tungguTeks(page, '#tyChat', 'Sumber: saldo akun');
  const t1 = tanya[0];
  ok(t1.auth === 'Bearer ' + TOKEN && t1.body.pertanyaan === 'saldo uang gw berapa?', 'kirim ke /api/kas/tanya pakai token aplikasi');
  ok(typeof t1.body.konteks === 'string' && t1.body.konteks.includes('SALDO AKUN SEKARANG') && t1.body.konteks.includes('1-102 | Kas brankas | kas | 10000000'), 'data: saldo akun angka bulat (10000000)');
  ok(t1.body.konteks.includes('CATATAN (No.') && /\n\d+ \| \d{4}-\d\d-\d\d \| Saldo awal \|/.test(t1.body.konteks), 'data: catatan pakai No. + tanggal');
  ok(t1.body.konteks.length <= 60000 && !t1.body.konteks.includes('@contoh') && !t1.body.konteks.includes('rahasia'), 'data < 60.000 huruf, tanpa email / password');
  ok(Array.isArray(t1.body.riwayat) && t1.body.riwayat.length === 0, 'pertanyaan pertama: riwayat kosong');
  ok(await page.locator('#tyChat .tyA table.tbl').count() === 1 && (await page.innerText('#tyChat .tyA table')).includes('Rp10.000.000'), 'jawaban tabel tampil sebagai tabel');
  ok(await page.locator('#tyChat .tag.warn').count() === 0, 'angka terverifikasi → tanpa tanda "Perlu dicek"');

  // 3) Angka yang belum bisa dicek → tanda "Perlu dicek"; riwayat ikut terkirim
  await page.fill('#tyQ', 'prediksi jualan bulan depan?'); await page.press('#tyQ', 'Enter');
  await tungguTeks(page, '#tyChat', 'belum bisa dicek');
  ok(await page.locator('#tyChat .tag.warn').count() === 1, 'angka tak terverifikasi → tanda "Perlu dicek"');
  ok(tanya[1].body.riwayat.length === 2 && tanya[1].body.riwayat[0].role === 'user' && tanya[1].body.riwayat[1].role === 'assistant', 'pertanyaan lanjutan bawa riwayat obrolan');
  await page.screenshot({ path: SHOT + '/tanya-1.png' });

  // 4) Kuota habis → pesan jelas, pertanyaan dikembalikan ke kotak
  jawabStatus = 429;
  await page.fill('#tyQ', 'satu lagi'); await page.click('#tyKirim');
  await tungguTeks(page, '#tyErr', 'Kebanyakan pertanyaan');
  ok(await page.inputValue('#tyQ') === 'satu lagi' && (await page.locator('#tyChat .tyU').count()) === 2, 'kuota habis: pesan jelas, pertanyaan tidak hilang');
  jawabStatus = 200;

  // 5) Tanpa internet
  const n = tanya.length;
  await ctx.setOffline(true);
  await page.click('#tyKirim'); await tungguTeks(page, '#tyErr', 'butuh internet');
  ok(tanya.length === n, 'tanpa internet: tidak mengirim, pesan "butuh internet"');
  await ctx.setOffline(false);

  // 6) Obrolan baru
  await page.click('#tyBaru');
  ok(await page.locator('#tyChat > div').count() === 0 && await page.locator('#tyContoh [data-q]').count() >= 3, 'mulai obrolan baru: chat kosong lagi');

  // 7) Kiai tidak bisa Tanya AI (cuma pembukuan: admin & cadangan)
  const k = await masuk(browser, 'kiai@contoh'); await k.page.waitForTimeout(1000);
  ok(!(await k.page.isVisible('#bTanya')), 'Kiai: tombol Tanya AI tidak ada');

  // 8) Komputer: tombol di pojok kanan atas, jendela muat
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForSelector('#ovTanya.on');   // jendela masih terbuka dari langkah 6
  const sb = await page.locator('#ovTanya .sheet').boundingBox(), tb = await page.locator('#bTanya').boundingBox();
  ok(sb.y >= 0 && sb.y + sb.height <= 768 && tb.x > 1000, 'komputer: tombol di kanan atas, jendela Tanya AI muat di layar');
  await page.fill('#tyQ', 'saldo?'); await page.click('#tyKirim'); await tungguTeks(page, '#tyChat', 'Rp');
  await page.screenshot({ path: SHOT + '/tanya-komputer.png' });

  ok(errs.length === 0, 'tidak ada error JavaScript ' + errs.join(' | '));
  await browser.close(); srv.close();
  console.log('SEMUA UJI TANYA AI LULUS');
})().catch(e => { console.error(e.message); process.exit(1); });
