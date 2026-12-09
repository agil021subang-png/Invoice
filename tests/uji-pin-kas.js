// Uji kunci PIN di Buku Kas (C2). Butuh API tiruan jalan di BASE (buku boleh kosong / berisi).
//   node tests/uji-pin-kas.js http://127.0.0.1:8787
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const ok = (c, m) => { if (!c) throw new Error('GAGAL: ' + m); console.log('ok  ' + m); };
const tungguTeks = (page, sel, t, ms = 8000) => page.waitForFunction(([s, t]) => (document.querySelector(s) || {}).innerText?.includes(t), [sel, t], { timeout: ms });
const ketik = async (page, pin) => { for (const c of pin) { await page.click(`#lkPad [data-k="${c}"]`); await page.waitForTimeout(30); } };
const terkunci = page => page.evaluate(() => document.body.classList.contains('locked'));

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ timezoneId: 'Asia/Jakarta', viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(BASE + '/kas/');
  await page.fill('#lgUrl', BASE); await page.fill('#lgKey', 'anon'); await page.fill('#lgEmail', 'admin@contoh'); await page.fill('#lgPass', 'rahasia');
  await page.click('#lgBtn'); await page.waitForSelector('#t-hari.on');
  ok(!(await terkunci(page)), 'tanpa PIN: langsung terbuka');

  // Pasang PIN 4 angka
  await page.click('nav [data-t=atur]'); await page.waitForSelector('#lkCard');
  ok((await page.innerText('#lkStat')) === 'Tanpa PIN' && await page.isHidden('#lkOff'), 'Atur: status "Tanpa PIN"');
  await page.click('#lkSet'); ok(await terkunci(page), 'layar PIN muncul untuk pasang');
  await ketik(page, '12'); await page.click('#lkCancel');   // < 4 angka: tombolnya masih "Batal"
  ok(!(await terkunci(page)), 'Batal saat pasang → kembali tanpa PIN');
  await page.click('#lkSet'); await ketik(page, '1234'); ok((await page.innerText('#lkCancel')) === '✓ OK', 'setelah 4 angka tombol jadi ✓ OK');
  await page.click('#lkCancel'); await tungguTeks(page, '#lkTitle', 'Ulangi');
  await ketik(page, '1235'); await page.click('#lkCancel'); await tungguTeks(page, '#lkTitle', 'nggak sama');
  ok(true, 'PIN ulangan beda → diminta ulang dari awal');
  await ketik(page, '1234'); await page.click('#lkCancel'); await ketik(page, '1234'); await page.click('#lkCancel');
  await tungguTeks(page, '#toast', 'PIN terpasang');
  ok((await page.innerText('#lkStat')).includes('PIN aktif') && await page.evaluate(() => !localStorage.getItem('abw_kas_v1_lock').includes('1234')), 'PIN tersimpan sebagai hash, bukan angka asli');

  // Buka ulang app → terkunci, isi tidak terlihat
  await page.reload(); await page.waitForTimeout(500);
  ok(await terkunci(page) && await page.evaluate(() => getComputedStyle(document.querySelector('main')).visibility === 'hidden'), 'app dibuka lagi → terkunci, isi buku tersembunyi');
  await page.keyboard.press('Escape'); ok(await terkunci(page), 'Esc tidak membuka kunci');
  await ketik(page, '9999'); await tungguTeks(page, '#lkMsg', 'PIN salah'); ok(await terkunci(page), 'PIN salah → tetap terkunci');
  await page.waitForTimeout(400);
  await page.keyboard.type('1234'); await page.waitForFunction(() => !document.body.classList.contains('locked'));
  ok(true, 'PIN benar (pakai keyboard) → terbuka');

  // Ditinggal → terkunci lagi (kunci langsung)
  await page.click('nav [data-t=atur]'); await page.selectOption('#lkDelay', '0');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(50);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  ok(await terkunci(page), 'app ditinggal lalu dibuka → terkunci lagi');
  await ketik(page, '1234'); await page.waitForFunction(() => !document.body.classList.contains('locked'));

  // 5x salah → tunggu 30 detik
  await page.reload(); await page.waitForTimeout(400);
  for (let i = 0; i < 5; i++) { await ketik(page, '0000'); await page.waitForTimeout(420); }
  await ketik(page, '1'); await tungguTeks(page, '#lkMsg', 'Tunggu');
  ok(true, 'salah 5x → harus tunggu 30 detik');

  // Lupa PIN → password akun
  page.once('dialog', d => d.accept('salah'));
  await page.click('#lkForgot'); await tungguTeks(page, '#lkMsg', 'Password salah');
  ok(await terkunci(page), 'lupa PIN + password salah → tetap terkunci');
  page.once('dialog', d => d.accept('rahasia'));
  await page.click('#lkForgot'); await page.waitForFunction(() => !document.body.classList.contains('locked'));
  ok(await page.evaluate(() => !hasPin()), 'lupa PIN + password akun benar → PIN dihapus, terbuka');

  // Ganti & matikan PIN butuh PIN lama
  await page.click('nav [data-t=atur]');
  await page.click('#lkSet'); await ketik(page, '4321'); await page.click('#lkCancel'); await ketik(page, '4321'); await page.click('#lkCancel'); await tungguTeks(page, '#toast', 'PIN terpasang');
  await page.click('#lkOff'); await tungguTeks(page, '#lkTitle', 'PIN lama');
  await ketik(page, '1111'); await tungguTeks(page, '#lkMsg', 'PIN salah'); await page.waitForTimeout(400);
  await ketik(page, '4321'); await tungguTeks(page, '#toast', 'PIN dimatikan');
  ok(await page.evaluate(() => !hasPin()) && (await page.innerText('#lkStat')) === 'Tanpa PIN', 'matikan PIN butuh PIN lama');

  ok(errs.length === 0, 'tidak ada error JavaScript ' + errs.join(' | '));
  await browser.close();
  console.log('SEMUA UJI PIN LULUS');
})().catch(e => { console.error(e.message); process.exit(1); });
