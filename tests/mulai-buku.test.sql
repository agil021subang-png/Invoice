-- Uji saldo awal satu layar (keuangan.mulai_buku) & tambah_bon di database kosong.
\set ON_ERROR_STOP on
set client_min_messages = warning;

create schema tes;
create function tes.gagal(p_sql text, p_pola text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
    set constraints all immediate;
  exception when others then
    if position(p_pola in sqlerrm) = 0 then
      raise exception 'SALAH PESAN. Diharapkan "%", dapat "%"', p_pola, sqlerrm;
    end if;
    raise notice 'ok gagal: %', sqlerrm;
    return;
  end;
  raise exception 'SEHARUSNYA GAGAL: %', p_sql;
end $$;
create function tes.sama(p_dapat anyelement, p_harap anyelement, p_ket text) returns void language plpgsql as $$
begin
  if p_dapat is distinct from p_harap then
    raise exception 'GAGAL %: dapat %, diharapkan %', p_ket, p_dapat, p_harap;
  end if;
end $$;
grant usage on schema tes to authenticated;
grant execute on all functions in schema tes to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@contoh'),
  ('00000000-0000-0000-0000-00000000000d', 'cadangan@contoh');
insert into keuangan.pengguna (user_id, nama, peran) values
  ('00000000-0000-0000-0000-00000000000a', 'Admin', 'admin'),
  ('00000000-0000-0000-0000-00000000000d', 'Cadangan', 'cadangan');
-- Sisa pengaturan lama (mis. tanggal mulai & masa input ulang dari rencana impor) ditimpa.
update keuangan.pengaturan set nilai = '"2026-10-20"' where kunci = 'tanggal_mulai';
update keuangan.pengaturan set nilai = '"2026-12-31"' where kunci = 'input_ulang_sampai';

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select tes.gagal($$select keuangan.mulai_buku(gen_random_uuid(), '{"1-102":1}', '[]')$$, 'hanya diisi admin utama');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select tes.gagal($$select keuangan.mulai_buku(gen_random_uuid(), '{}', '[]')$$, 'Isi minimal satu saldo');
select tes.gagal($$select keuangan.mulai_buku(gen_random_uuid(), '{"4-101":5}', '[]')$$, 'bukan akun kas');
select tes.gagal($$select keuangan.mulai_buku(gen_random_uuid(), '{"1-102":-5}', '[]')$$, 'tidak boleh minus');
select tes.gagal($$select keuangan.mulai_buku(gen_random_uuid(), '{"1-102":5}', '[{"nama":"  "  ,"nilai":1}]')$$, 'Nama bon wajib');
select tes.gagal($$select keuangan.mulai_buku(gen_random_uuid(), '{"1-102":5}', '[{"akun":"1-314","nilai":1},{"nama":"ibu","nilai":2}]')$$, 'diisi dua kali');
select tes.sama((select count(*) from keuangan.akun where golongan = 'bon')::int, 9, 'gagal → tidak ada akun bon baru');

select tes.sama(keuangan.mulai_buku('20000000-0000-0000-0000-000000000001',
  '{"1-101":500000,"1-102":10000000,"1-103":70000000,"1-104":0}',
  '[{"akun":"1-314","nilai":2000000},{"nama":"Pak Ujang","nilai":300000},{"nama":"Bon  Mang   Dedi","nilai":0}]')->>'modal',
  '82800000', 'modal = jumlah kas + bon');
select tes.sama(keuangan.mulai_buku('20000000-0000-0000-0000-000000000001', '{"1-102":1}', '[]')->>'status', 'sudah_ada', 'kirim ulang tidak dobel');
select tes.gagal($$select keuangan.mulai_buku(gen_random_uuid(), '{"1-102":1}', '[]')$$, 'sudah pernah diisi');

select tes.sama((select nilai #>> '{}' from keuangan.pengaturan where kunci = 'tanggal_mulai'),
  ((now() at time zone 'Asia/Jakarta')::date)::text, 'tanggal mulai = hari ini');
select tes.sama((select nilai #>> '{}' from keuangan.pengaturan where kunci = 'input_ulang_sampai'), null::text, 'masa input ulang dimatikan');
select tes.sama((select kode from keuangan.akun where nama = 'Bon Pak Ujang'), '1-320', 'orang baru dapat akun bon 1-320');
select tes.sama((select count(*) from keuangan.akun where nama ilike '%dedi%')::int, 0, 'bon bernilai 0 tidak membuat akun');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '1-320'), 300000::bigint, 'saldo bon Pak Ujang');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '3-101'), 82800000::bigint, 'modal Kiai');
select tes.sama((select count(*) from keuangan.jurnal_baris)::int, 6, 'kas nol tidak ikut dicatat');

-- tambah_bon: nama sama → akun lama; cadangan boleh; nomor berikutnya 1-321
select tes.sama(keuangan.tambah_bon('pak ujang'), '1-320', 'nama sama (huruf beda) → akun sama');
select tes.sama(keuangan.tambah_bon('Bon Ibu'), '1-314', 'akun bawaan dipakai');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select tes.sama(keuangan.tambah_bon('Mang Dedi'), '1-321', 'cadangan bisa tambah orang bon');

-- Harian setelah mulai: jualan per sektor ke brankas + ATM dalam satu catatan
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select keuangan.catat(gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'malam', 'jual_manual', null,
  '[{"akun":"4-101","kredit":1000000},{"akun":"4-112","kredit":500000},{"akun":"1-102","debit":1200000},{"akun":"1-103","debit":300000}]');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '1-102'), 11200000::bigint, 'brankas + jualan tunai');
-- Bon lama yang belum tercatat: bon naik, modal naik
select keuangan.catat(gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi', 'bon_awal', null,
  '[{"akun":"1-321","debit":250000},{"akun":"3-101","kredit":250000}]');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '1-321'), 250000::bigint, 'bon lama Mang Dedi');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi', 'bon_awal', null,
  '[{"akun":"1-102","debit":1},{"akun":"3-101","kredit":1}]')$$, 'tidak boleh di sisi debit');
-- Pisah bon: sebagian bon Mang Dedi dipindah ke orang lain, uang & modal tidak berubah
select keuangan.tambah_bon('Kak Hiba');
select keuangan.catat(gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi', 'pindah_bon', 'pisah bon',
  format('[{"akun":"%s","debit":90000},{"akun":"1-321","kredit":90000}]', (select kode from keuangan.akun where nama = 'Bon Kak Hiba'))::jsonb);
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '1-321'), 160000::bigint, 'pisah bon: Mang Dedi berkurang');
select tes.sama((select s.saldo from keuangan.v_saldo_akun s join keuangan.akun a using (kode) where a.nama = 'Bon Kak Hiba'), 90000::bigint, 'pisah bon: Kak Hiba bertambah');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi', 'pindah_bon', null,
  '[{"akun":"1-321","debit":1},{"akun":"1-102","kredit":1}]')$$, 'tidak boleh di sisi kredit');
-- Tagihan: supplier & pelanggan, masing-masing satu akun
select tes.sama(keuangan.tambah_pihak('hutang', 'Parfex'), '2-102', 'supplier pertama 2-102');
select tes.sama(keuangan.tambah_pihak('hutang', 'hutang  parfex'), '2-102', 'nama supplier sama → akun lama');
select tes.sama(keuangan.tambah_pihak('piutang', 'Kia Parfum'), '1-701', 'pelanggan pertama 1-701');
select tes.gagal($$select keuangan.tambah_pihak('bon', 'X')$$, 'harus hutang atau piutang');
select keuangan.catat(gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi', 'hutang_awal', 'dari Tagihan',
  '[{"akun":"3-101","debit":2000000},{"akun":"2-102","kredit":2000000}]');
select keuangan.catat(gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi', 'piutang_awal', 'dari Tagihan',
  '[{"akun":"1-701","debit":700000},{"akun":"3-101","kredit":700000}]');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '2-102'), 2000000::bigint, 'hutang lama Parfex');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '1-701'), 700000::bigint, 'piutang lama Kia Parfum');
select keuangan.catat(gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi', 'bayar_hutang', null,
  '[{"akun":"2-102","debit":500000},{"akun":"1-103","kredit":500000}]');
select keuangan.catat(gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi', 'jual_tempo', 'nota 12',
  '[{"akun":"1-701","debit":300000},{"akun":"4-122","kredit":300000}]');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '2-102'), 1500000::bigint, 'bayar hutang mengurangi hutang Parfex');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '1-701'), 1000000::bigint, 'jualan tempo menambah piutang');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi', 'hutang_awal', null,
  '[{"akun":"1-102","debit":1},{"akun":"2-102","kredit":1}]')$$, 'tidak boleh di sisi debit');
-- Ringkasan harian untuk grafik
select tes.sama((select parfum from keuangan.ringkasan_harian((now() at time zone 'Asia/Jakarta')::date, (now() at time zone 'Asia/Jakarta')::date)), 1000000::bigint, 'ringkasan: jualan parfum');
select tes.sama((select altul from keuangan.ringkasan_harian((now() at time zone 'Asia/Jakarta')::date, (now() at time zone 'Asia/Jakarta')::date)), 500000::bigint, 'ringkasan: jualan altul');
select tes.sama((select count(*) from keuangan.ringkasan_harian((now() at time zone 'Asia/Jakarta')::date - 6, (now() at time zone 'Asia/Jakarta')::date))::int, 7, 'ringkasan: satu baris per hari');
-- Nota hutang/piutang + cicilan (pengganti app Tagihan)
select keuangan.catat_nota('10000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000001', (now() at time zone 'Asia/Jakarta')::date, 'pagi',
  'belanja_tempo', '2-102', '1-401', 'INV-77', (now() at time zone 'Asia/Jakarta')::date + 14, 1000000,
  '[{"nama":"Botol 30ml","qty":200,"harga":2500},{"nama":"Bibit melati","qty":1,"harga":500000}]', 'kiriman pagi');
select tes.sama((select status from keuangan.v_nota where no_nota = 'INV-77'), 'belum_lunas', 'nota baru: belum lunas');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '2-102'), 2500000::bigint, 'nota belanja tempo menambah hutang Parfex');
select tes.sama((keuangan.catat_nota('10000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000001', (now() at time zone 'Asia/Jakarta')::date, 'pagi',
  'belanja_tempo', '2-102', '1-401', 'INV-77', null, 1000000))->>'status', 'sudah_ada', 'kirim ulang nota → tidak dobel');
select tes.gagal($$select keuangan.catat_nota(gen_random_uuid(), gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi',
  'belanja_tempo', '2-102', '1-401', 'X', null, 900000, '[{"nama":"A","qty":1,"harga":800000}]')$$, 'Total rincian tidak sama');
select tes.gagal($$select keuangan.catat_nota(gen_random_uuid(), gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi',
  'belanja_tempo', '2-102', '1-401', '  ', null, 1000)$$, 'No. nota wajib');
select tes.gagal($$select keuangan.catat_nota(gen_random_uuid(), gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi',
  'jual_tempo', '2-102', '4-122', 'X1', null, 1000)$$, 'tidak cocok');
select tes.gagal($$select keuangan.catat_nota(gen_random_uuid(), gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi',
  'belanja_tempo', '2-101', '1-401', 'X2', null, 1000)$$, 'bukan akun umum');
select tes.gagal($$select keuangan.catat_nota(gen_random_uuid(), gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi',
  'belanja_tempo', '2-102', '1-401', 'X3', (now() at time zone 'Asia/Jakarta')::date - 1, 1000)$$, 'Jatuh tempo tidak boleh sebelum');
-- Nota lama dari Tagihan (sumber unik) + terlambat
select keuangan.catat_nota('10000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000002', (now() at time zone 'Asia/Jakarta')::date, 'pagi',
  'piutang_awal', '1-701', null, 'T-5', (now() at time zone 'Asia/Jakarta')::date, 400000, '[]', null, 'tagihan:abc');
select tes.gagal($$select keuangan.catat_nota(gen_random_uuid(), gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi',
  'piutang_awal', '1-701', null, 'T-5', null, 400000, '[]', null, 'tagihan:abc')$$, 'sudah pernah dicatat');
select tes.sama((select status from keuangan.v_nota where no_nota = 'T-5'), 'segera', 'jatuh tempo hari ini → segera');
-- Cicilan
select keuangan.bayar_nota('30000000-0000-0000-0000-000000000001', (now() at time zone 'Asia/Jakarta')::date, 'pagi', '1-103',
  '[{"nota":"10000000-0000-0000-0000-000000000001","jumlah":400000}]', 'cicilan 1');
select tes.sama((select sisa from keuangan.v_nota where no_nota = 'INV-77'), 600000::bigint, 'cicilan 1: sisa nota Rp600.000');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '2-102'), 2100000::bigint, 'cicilan mengurangi hutang Parfex');
select tes.sama((keuangan.bayar_nota('30000000-0000-0000-0000-000000000001', (now() at time zone 'Asia/Jakarta')::date, 'pagi', '1-103',
  '[{"nota":"10000000-0000-0000-0000-000000000001","jumlah":400000}]'))->>'status', 'sudah_ada', 'kirim ulang cicilan → tidak dobel');
select tes.gagal($$select keuangan.bayar_nota(gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi', '1-103',
  '[{"nota":"10000000-0000-0000-0000-000000000001","jumlah":600001}]')$$, 'melebihi sisanya');
select tes.gagal($$select keuangan.bayar_nota(gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi', '1-103',
  '[{"nota":"10000000-0000-0000-0000-000000000001","jumlah":1},{"nota":"10000000-0000-0000-0000-000000000002","jumlah":1}]')$$, 'hanya untuk satu');
select tes.gagal($$select keuangan.bayar_nota(gen_random_uuid(), (now() at time zone 'Asia/Jakarta')::date, 'pagi', '2-102',
  '[{"nota":"10000000-0000-0000-0000-000000000001","jumlah":1}]')$$, 'kas mana');
select keuangan.bayar_nota('30000000-0000-0000-0000-000000000002', (now() at time zone 'Asia/Jakarta')::date, 'malam', '1-102',
  '[{"nota":"10000000-0000-0000-0000-000000000002","jumlah":400000}]');
select tes.sama((select status from keuangan.v_nota where no_nota = 'T-5'), 'lunas', 'piutang lunas');
select tes.sama((select jsonb_array_length(cicilan) from keuangan.v_nota where no_nota = 'INV-77'), 1, 'riwayat cicilan per nota');
select tes.gagal($$update keuangan.nota set nominal = 1 where no_nota = 'INV-77'$$, 'permission denied');
-- Info toko (C3): admin & cadangan simpan, isian dicek
select tes.sama((keuangan.atur_toko('{"nama":"  Albarokah Wangi ","alamat":"Jl. Contoh 1","wa":"0812","bayar":"BSI 123","ttd":"","syarat":null}'))->>'nama', 'Albarokah Wangi', 'info toko tersimpan (spasi dirapikan)');
select tes.sama((select nilai ? 'ttd' from keuangan.pengaturan where kunci = 'info_toko'), false, 'isian kosong tidak disimpan');
select tes.sama((keuangan.atur_toko('{"nama":"AB","logo":"data:image/png;base64,iVBORw0KGgo="}'))->>'logo', 'data:image/png;base64,iVBORw0KGgo=', 'logo PNG kecil diterima');
select tes.sama((select nilai->>'alamat' from keuangan.pengaturan where kunci = 'info_toko'), null, 'simpan ulang = ganti semua isian');
select tes.gagal($$select keuangan.atur_toko('{"logo":"data:text/html;base64,PHNjcmlwdD4="}')$$, 'Logo harus gambar');
select tes.gagal($$select keuangan.atur_toko(jsonb_build_object('logo', 'data:image/png;base64,' || repeat('A', 300000)))$$, 'Logo harus gambar');
select tes.gagal($$select keuangan.atur_toko(jsonb_build_object('nama', repeat('x', 81)))$$, 'terlalu panjang');
select tes.gagal($$select keuangan.atur_toko('{"harga_jual":"rahasia"}')$$, 'tidak dikenal');
select tes.gagal($$select keuangan.atur_toko('{"nama":123}')$$, 'harus teks');
select tes.gagal($$select keuangan.atur_toko('[1]')$$, 'tidak sah');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
select tes.gagal($$select keuangan.atur_toko('{"nama":"X"}')$$, 'Tidak punya izin');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select tes.gagal($$update keuangan.pengaturan set nilai = '{}' where kunci = 'info_toko'$$, 'permission denied');
reset role;
select tes.sama((select selisih from keuangan.v_cek_buku), 0::bigint, 'buku seimbang');
select tes.gagal($$update keuangan.nota set nominal = 1 where no_nota = 'INV-77'$$, 'tidak bisa diubah');
select tes.gagal($$delete from keuangan.nota_bayar$$, 'tidak bisa diubah');
\echo 'SEMUA UJI MULAI BUKU LULUS'
