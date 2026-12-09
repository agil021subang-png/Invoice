// Uji app Tagihan (index.html di akar) sudah MANDIRI: tidak menghubungi KO AI / WA sama sekali.
//   node tests/uji-tagihan-mandiri.js http://127.0.0.1:8787
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const ok = (c, m) => { if (!c) throw new Error('GAGAL: ' + m); console.log('ok  ' + m); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ timezoneId: 'Asia/Jakarta', viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  // Perangkat lama yang dulu tersambung ke KO AI
  await ctx.addInitScript(() => { if (!sessionStorage.getItem('sudah')) { sessionStorage.setItem('sudah', '1'); localStorage.setItem('abw_tagihan_v1_abai', JSON.stringify({ url: 'https://ko-ai.contoh', tok: 'token-lama-1234567890123456' })); } });
  const page = await ctx.newPage(), errs = [], keluar = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('request', r => { const u = new URL(r.url()); if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !/cdnjs|jsdelivr/.test(u.hostname)) keluar.push(r.url()); });
  await page.goto(BASE + '/index.html');
  await page.waitForTimeout(7000);   // dulu: kirim ke KO AI 3 detik & tarik WA 5 detik setelah dibuka
  ok(keluar.length === 0, 'tidak ada permintaan ke KO AI / server luar ' + keluar.join(' '));
  ok(await page.evaluate(() => localStorage.getItem('abw_tagihan_v1_abai')) === null, 'token KO AI lama di perangkat ini dihapus');
  const html = await page.content();
  ok(!/Sambung ke KO AI|api\/tagihan|ocr\/nota|scanAI/.test(html), 'tidak ada menu / kode sambung KO AI, tarik WA, atau scan AI');
  ok(await page.evaluate(() => APP_VER.startsWith('6.0')), 'versi Tagihan 6.0');
  // Fitur utama tetap jalan: catat tagihan + scan offline terbuka
  ok(await page.locator('#t-home').count() === 1, 'beranda Tagihan tampil');
  const n0 = await page.evaluate(() => S.items.length);
  await page.evaluate(() => { S.items.push(normItem({ id: 'uji-1', dibuat: Date.now(), tipe: 'hutang', kat: 'bisnis', pihak: 'Supplier Uji', wa: '', tgl: today(), jt: defJt(today()), mode: 'nominal', baris: [{ nama: '', qty: 1, harga: 0 }], nominal: 125000, noInv: 'N-1', catatan: '', kategori: '', rincianTxt: '', bayar: [] })); save(); render(); });
  ok(await page.evaluate(() => S.items.length) === n0 + 1 && /Supplier Uji/.test(await page.content()), 'catat tagihan tetap jalan & tersimpan');
  await page.evaluate(() => openScan());
  ok(await page.locator('#ovScan.on, #ovScan.open, #ovScan:not([hidden])').count() >= 1 && await page.locator('#scanAI').count() === 0, 'scan nota (offline) terbuka, tanpa tombol AI');
  await page.waitForTimeout(1000);
  ok(keluar.length === 0, 'tetap tidak menghubungi KO AI');
  ok(errs.length === 0, 'tidak ada error JavaScript ' + errs.join(' | '));
  await browser.close();
  console.log('SEMUA UJI TAGIHAN MANDIRI LULUS');
})().catch(e => { console.error(e.message); process.exit(1); });
