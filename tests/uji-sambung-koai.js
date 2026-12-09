// Uji "Sambung ke KO AI" di kas/ (Playwright) — KO AI ditiru server kecil di sini, jadi tidak butuh KO AI asli.
// Yang dicatat di `masuk` cuma kiriman /api/kas/sync (ambil antrean nota WA diuji di uji-nota-wa.js).
// Pakai (setelah uji-layar-kas.js jalan, supaya buku sudah berisi):
//   node tests/uji-sambung-koai.js http://127.0.0.1:8787
const http = require('http');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const KO_PORT = 8792, KO = 'http://127.0.0.1:' + KO_PORT, TOKEN = 'token-aplikasi-uji-1234567890';
const ok = (c, m) => { if (!c) throw new Error('GAGAL: ' + m); console.log('ok  ' + m); };

const masuk = [];
let jawab = 200;
const srv = http.createServer((req, res) => {
  const cors = { 'access-control-allow-origin': req.headers.origin || '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'POST,OPTIONS' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    const body = JSON.parse(b || '{}');
    if (req.url === '/api/kas/sync') masuk.push({ path: req.url, auth: req.headers.authorization, body });
    res.writeHead(jawab, { ...cors, 'content-type': 'application/json' });
    res.end(JSON.stringify(jawab === 200 ? { ok: true, hari: (body.hari || []).length } : { error: 'Invalid token' }));
  });
});

async function login(page, email) {
  await page.goto(BASE + '/kas/');
  await page.fill('#lgUrl', BASE); await page.fill('#lgKey', 'anon'); await page.fill('#lgEmail', email); await page.fill('#lgPass', 'rahasia');
  await page.click('#lgBtn'); await page.waitForSelector('#t-hari.on');
}
const tunggu = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await new Promise(r => setTimeout(r, 200)); } return false; };

(async () => {
  await new Promise(r => srv.listen(KO_PORT, '127.0.0.1', r));
  const browser = await chromium.launch();
  const errs = [];

  // 1) Admin: sambungan Tagihan di HP yang sama → Buku Kas langsung ikut tersambung & mengirim sendiri
  const ctx = await browser.newContext({ timezoneId: 'Asia/Jakarta', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(([url, tok]) => { if (!localStorage.getItem('abw_tagihan_v1_abai')) localStorage.setItem('abw_tagihan_v1_abai', JSON.stringify({ url, tok })); }, [KO, TOKEN]);
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push(e.message));
  await login(page, 'admin@contoh');
  ok(await tunggu(() => masuk.length > 0), 'admin: terkirim otomatis ke KO AI tanpa isi apa-apa (ikut sambungan Tagihan)');
  const k = masuk[0];
  ok(k.path === '/api/kas/sync' && k.auth === 'Bearer ' + TOKEN, 'alamat /api/kas/sync + token aplikasi');
  ok(Array.isArray(k.body.akun) && k.body.akun.some(a => a.kode === '1-104' && a.golongan === 'kas'), 'kirim daftar akun + saldo (termasuk Kas laci)');
  ok(Array.isArray(k.body.hari) && k.body.hari.length > 0 && k.body.hari.every(h => /^\d{4}-\d\d-\d\d$/.test(h.tanggal)), 'kirim daftar hari + status');
  ok(Array.isArray(k.body.baris) && k.body.baris.length > 0 && k.body.baris.every(b => b.tanggal && b.jenis && b.akun), 'kirim baris jurnal ringkas (tanggal + jenis + akun)');
  const hariSet = new Set(k.body.hari.map(h => h.tanggal));
  ok(k.body.baris.every(b => hariSet.has(b.tanggal)), 'setiap tanggal baris ada di daftar hari');
  ok(!JSON.stringify(k.body).includes('rahasia') && !JSON.stringify(k.body).includes('@contoh'), 'tidak ikut mengirim password / email');
  await page.click('[data-tab="atur"]').catch(() => page.evaluate(() => goTab('atur')));
  await page.waitForFunction(() => /Terkirim/.test(document.querySelector('#koStat')?.textContent || ''));
  ok(await page.locator('#koCard').isVisible(), 'kartu Sambung ke KO AI tampil untuk admin, status ✓ Terkirim');
  await page.screenshot({ path: (process.argv[3] || '.') + '/sambung-koai.png' });

  // 2) Tidak berubah → tidak kirim ulang saat app dibuka lagi
  const n = masuk.length;
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await new Promise(r => setTimeout(r, 5000));
  ok(masuk.length === n, 'data sama & baru dikirim → tidak dikirim ulang');

  // 3) Token salah → pesan jelas
  jawab = 401;
  await page.fill('#koTok', 'token-salah-tapi-cukup-panjang-123');
  await page.click('#koSave');
  await page.waitForFunction(() => /Token salah/.test(document.querySelector('#koStat')?.textContent || ''));
  ok(true, 'token salah → "Token salah" tampil');
  jawab = 200;

  // 4) Putuskan → tidak mengirim lagi, dan tidak tersambung ulang otomatis dari Tagihan
  await page.click('#koOff');
  const n2 = masuk.length;
  await page.reload(); await page.waitForSelector('#t-hari.on'); await new Promise(r => setTimeout(r, 5000));
  ok(masuk.length === n2, 'setelah diputus tidak mengirim lagi (walau Tagihan masih tersambung)');
  await ctx.close();

  // 5) Kiai: boleh membaca ringkasan → boleh mengirim. 6) Kasir (kalau ada di data uji): tidak mengirim
  const ctx2 = await browser.newContext({ timezoneId: 'Asia/Jakarta', viewport: { width: 390, height: 844 } });
  await ctx2.addInitScript(([url, tok]) => localStorage.setItem('abw_kas_v1_koai', JSON.stringify({ url, tok })), [KO, TOKEN]);
  const p2 = await ctx2.newPage(); p2.on('pageerror', e => errs.push(e.message));
  const n3 = masuk.length;
  await login(p2, 'kiai@contoh');
  ok(await tunggu(() => masuk.length > n3), 'Kiai juga mengirim (boleh membaca ringkasan)');
  await ctx2.close();

  ok(errs.length === 0, 'tidak ada error JavaScript ' + (errs.join(' | ')));
  await browser.close(); srv.close();
  console.log('SEMUA UJI SAMBUNG KO AI LULUS');
})().catch(e => { console.error(e.message); process.exit(1); });
