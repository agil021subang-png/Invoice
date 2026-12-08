-- Uji keuangan-tahap1.sql. Jalankan lewat tests/jalankan.sh (Postgres lokal, bukan Supabase asli).
\set ON_ERROR_STOP on
set client_min_messages = warning;

create schema tes;
grant usage on schema tes to authenticated, anon;

-- Jalankan SQL, wajib gagal dengan pesan yang mengandung `pola`.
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
grant execute on all functions in schema tes to authenticated, anon;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@contoh'),
  ('00000000-0000-0000-0000-00000000000b', 'kiai@contoh'),
  ('00000000-0000-0000-0000-00000000000c', 'kasir@contoh');
insert into keuangan.pengguna (user_id, nama, peran) values
  ('00000000-0000-0000-0000-00000000000a', 'Admin', 'admin'),
  ('00000000-0000-0000-0000-00000000000b', 'Kiai',  'kiai'),
  ('00000000-0000-0000-0000-00000000000c', 'Kasir', 'kasir');

-- ── Sebagai admin ──
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';

select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-01', 'pagi', 'saldo_awal', null,
  '[{"akun":"1-101","debit":1},{"akun":"3-101","kredit":1}]')$$, 'Tanggal mulai pembukuan belum diisi');

reset role;
select tes.sama((select nilai #>> '{}' from keuangan.pengaturan where kunci = 'input_ulang_sampai'), '2026-12-31', 'bawaan masa input ulang 31 Desember 2026');
select tes.sama((select count(*) from keuangan.akun where golongan = 'kas' and aktif)::int, 4, 'kas: dalem, brankas, ATM, laci');
-- Uji di bawah dimulai di luar masa input ulang; masanya diatur lagi di bagian tutup khusus.
update keuangan.pengaturan set nilai = 'null' where kunci = 'input_ulang_sampai';
update keuangan.pengaturan set nilai = '"2026-12-01"' where kunci = 'tanggal_mulai';
set role authenticated;

-- Saldo awal
select keuangan.catat('10000000-0000-0000-0000-000000000001', '2026-12-01', 'pagi', 'saldo_awal', 'Dari Excel',
  '[{"akun":"1-101","debit":500000},{"akun":"1-102","debit":10000000},{"akun":"1-103","debit":70000000},
    {"akun":"1-314","debit":2000000},{"akun":"1-401","debit":100000000},
    {"akun":"2-101","kredit":30000000},{"akun":"3-101","kredit":152500000}]');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-02', 'pagi', 'saldo_awal', null,
  '[{"akun":"1-101","debit":1},{"akun":"3-101","kredit":1}]')$$, 'Saldo awal hanya boleh di tanggal mulai');

-- Penjualan manual pagi → sumber jual hari jadi manual
select keuangan.catat('10000000-0000-0000-0000-000000000002', '2026-12-01', 'pagi', 'jual_manual', null,
  '[{"akun":"1-101","debit":300000},{"akun":"4-101","kredit":300000}]');
select tes.sama((select sumber_jual from keuangan.hari_buku where tanggal = '2026-12-01'), 'manual', 'sumber jual');

-- Kirim ulang dari HP: tidak dobel
select tes.sama(keuangan.catat('10000000-0000-0000-0000-000000000002', '2026-12-01', 'pagi', 'jual_manual', null,
  '[{"akun":"4-101","kredit":300000},{"akun":"1-101","debit":300000}]')->>'status', 'sudah_ada', 'kirim ulang');
select tes.sama((select count(*) from keuangan.jurnal)::int, 2, 'jumlah jurnal setelah kirim ulang');
select tes.gagal($$select keuangan.catat('10000000-0000-0000-0000-000000000002', '2026-12-01', 'pagi', 'jual_manual', null,
  '[{"akun":"1-101","debit":999},{"akun":"4-101","kredit":999}]')$$, 'sudah dipakai catatan lain');

-- Tolakan isi catatan
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-01', 'pagi', 'biaya', null,
  '[{"akun":"6-102","debit":100000},{"akun":"1-101","kredit":90000}]')$$, 'Tidak seimbang');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-01', 'pagi', 'biaya', null,
  '[{"akun":"6-102","debit":100000}]')$$, 'minimal 2 baris');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-01', 'pagi', 'biaya', null,
  '[{"akun":"1-401","debit":100000},{"akun":"1-101","kredit":100000}]')$$, 'tidak boleh di sisi debit');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-01', 'pagi', 'prive', null,
  '[{"akun":"6-199","debit":100000},{"akun":"1-101","kredit":100000}]')$$, 'tidak boleh di sisi debit');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-01', 'pagi', 'selisih_kas', null,
  '[{"akun":"1-101","debit":1},{"akun":"7-101","kredit":1}]')$$, 'hanya dibuat sistem');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-11-30', 'pagi', 'biaya', null,
  '[{"akun":"6-102","debit":1},{"akun":"1-101","kredit":1}]')$$, 'sebelum tanggal mulai');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2099-01-01', 'pagi', 'biaya', null,
  '[{"akun":"6-102","debit":1},{"akun":"1-101","kredit":1}]')$$, 'belum terjadi');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-01', 'pagi', 'biaya', null,
  '[{"akun":"9-999","debit":1},{"akun":"1-101","kredit":1}]')$$, 'tidak ada / tidak aktif');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-01', 'pagi', 'koreksi', null,
  '[{"akun":"6-102","debit":1},{"akun":"1-101","kredit":1}]', '10000000-0000-0000-0000-000000000002')$$, 'diberi alasan');

-- Malam: belanja, bon, pindah uang, setoran ndalem
select keuangan.catat(gen_random_uuid(), '2026-12-01', 'malam', 'belanja_barang', 'Parfex',
  '[{"akun":"1-401","debit":5000000},{"akun":"1-102","kredit":5000000}]');
select keuangan.catat(gen_random_uuid(), '2026-12-01', 'malam', 'bon_keluar', 'Bon Ibu',
  '[{"akun":"1-314","debit":200000},{"akun":"1-103","kredit":200000}]');
select keuangan.catat(gen_random_uuid(), '2026-12-01', 'malam', 'pindah_uang', 'Dalem ke brankas',
  '[{"akun":"1-102","debit":250000},{"akun":"1-101","kredit":250000}]');
select keuangan.catat(gen_random_uuid(), '2026-12-01', 'malam', 'prive', 'Setoran ndalem',
  '[{"akun":"3-201","debit":1000000},{"akun":"1-103","kredit":1000000}]');

select keuangan.catat(gen_random_uuid(), '2026-12-01', 'malam', 'belanja_tempo', 'Nota Parfex tempo 30 hari',
  '[{"akun":"1-401","debit":4000000},{"akun":"2-101","kredit":4000000}]');
select keuangan.catat(gen_random_uuid(), '2026-12-01', 'malam', 'bayar_hutang', 'Cicil Parfex',
  '[{"akun":"2-101","debit":3000000},{"akun":"1-103","kredit":3000000}]');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '2-101'), 31000000::bigint, 'saldo hutang');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-01', 'malam', 'bayar_hutang', null,
  '[{"akun":"1-401","debit":1},{"akun":"1-103","kredit":1}]')$$, 'tidak boleh di sisi debit');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '1-101'),  550000::bigint, 'saldo kas dalem');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '1-314'), 2200000::bigint, 'saldo bon Ibu');
reset role;
select tes.sama(keuangan.saldo('1-101', '2026-12-01', 'pagi'), 800000::bigint, 'saldo dalem akhir pagi');
set role authenticated;

select tes.sama((select saldo from keuangan.saldo_per('2026-12-01', 'pagi') where kode = '1-101'), 800000::bigint, 'saldo_per pagi');
select tes.sama((select saldo from keuangan.saldo_per('2026-12-01') where kode = '1-101'), 550000::bigint, 'saldo_per malam');
select tes.sama((select count(*) from keuangan.saldo_per('2026-12-01'))::int, (select count(*) from keuangan.akun)::int, 'saldo_per semua akun');

-- ── Kiai: bisa baca, tidak bisa mencatat ──
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select tes.sama((select count(*) from keuangan.v_saldo_akun where saldo <> 0)::int > 0, true, 'kiai bisa lihat saldo');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-01', 'malam', 'biaya', null,
  '[{"akun":"6-102","debit":1},{"akun":"1-101","kredit":1}]')$$, 'Tidak punya izin');

-- ── Kasir: tidak bisa lihat keuangan ──
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select tes.sama((select count(*) from keuangan.jurnal)::int, 0, 'kasir tidak lihat jurnal');
select tes.sama((select count(*) from keuangan.pengguna)::int, 1, 'kasir hanya lihat dirinya');
select tes.gagal($$select keuangan.tutup_hari('2026-12-01')$$, 'Tidak punya izin');
select tes.gagal($$select * from keuangan.saldo_per('2026-12-01')$$, 'Tidak punya izin');

-- ── Tanpa login (anon) & akses langsung ke tabel ──
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select tes.gagal($$insert into keuangan.jurnal (id, tanggal, sesi, jenis) values (gen_random_uuid(), '2026-12-01', 'pagi', 'biaya')$$, 'permission denied');
select tes.gagal($$update keuangan.jurnal_baris set debit = 1$$, 'permission denied');
select tes.gagal($$select keuangan.saldo('1-101', '2026-12-01')$$, 'permission denied');
reset role;
set role anon;
select tes.gagal($$select * from keuangan.jurnal$$, 'permission denied');
reset role;
set role authenticated;

-- ── Hitung uang & tutup hari ──
select tes.gagal($$select keuangan.tutup_hari('2026-12-01')$$, 'Hitung uang malam Kas dalem belum diisi');
select tes.gagal($$select keuangan.hitung_kas(gen_random_uuid(), '2026-12-01', 'malam', '1-101', 535000)$$, 'wajib diberi keterangan');
select tes.sama((keuangan.hitung_kas('20000000-0000-0000-0000-000000000001', '2026-12-01', 'malam', '1-101', 535000, 'Kembalian salah')->>'selisih')::bigint,
  -15000::bigint, 'selisih dalem');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '1-101'), 535000::bigint, 'dalem = fisik setelah selisih');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '7-101'), 15000::bigint, 'akun selisih kas');
-- kirim ulang hitungan yang sama tidak dobel
select tes.sama(keuangan.hitung_kas('20000000-0000-0000-0000-000000000001', '2026-12-01', 'malam', '1-101', 535000, 'Kembalian salah')->>'status', 'sudah_ada', 'hitung kirim ulang');
-- selisih kecil di bawah ambang boleh tanpa keterangan
select keuangan.hitung_kas(gen_random_uuid(), '2026-12-01', 'malam', '1-102', 5255000);
select keuangan.hitung_kas(gen_random_uuid(), '2026-12-01', 'malam', '1-103', 65800000);
select keuangan.hitung_kas(gen_random_uuid(), '2026-12-01', 'malam', '1-104', 0);
select tes.gagal($$select keuangan.hitung_kas(gen_random_uuid(), '2026-12-01', 'malam', '1-401', 1)$$, 'bukan akun kas');

-- catatan setelah hitung → wajib hitung ulang
select keuangan.catat(gen_random_uuid(), '2026-12-01', 'malam', 'biaya', 'Listrik',
  '[{"akun":"6-102","debit":100000},{"akun":"1-101","kredit":100000}]');
select tes.gagal($$select keuangan.tutup_hari('2026-12-01')$$, 'setelah hitung uang; hitung ulang');
select keuangan.hitung_kas(gen_random_uuid(), '2026-12-01', 'malam', '1-101', 435000);

select tes.sama(keuangan.tutup_hari('2026-12-01')->>'status', 'ditutup', 'tutup hari');
select tes.gagal($$select keuangan.tutup_hari('2026-12-01')$$, 'sudah ditutup');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-01', 'malam', 'biaya', null,
  '[{"akun":"6-102","debit":1},{"akun":"1-101","kredit":1}]')$$, 'sudah ditutup');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-01', 'malam', 'jual_manual', null,
  '[{"akun":"1-101","debit":1},{"akun":"4-101","kredit":1}]')$$, 'sudah ditutup');
select tes.gagal($$select keuangan.hitung_kas(gen_random_uuid(), '2026-12-01', 'malam', '1-101', 1, 'x')$$, 'sudah ditutup');

-- Hari berikutnya: koreksi catatan hari yang sudah ditutup
select keuangan.catat(gen_random_uuid(), '2026-12-02', 'pagi', 'koreksi', 'Listrik ternyata 90 ribu',
  '[{"akun":"1-101","debit":10000},{"akun":"6-102","kredit":10000}]',
  (select jurnal_id from keuangan.v_buku_harian where keterangan = 'Listrik' limit 1));
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '6-102'), 90000::bigint, 'listrik setelah koreksi');

-- Urutan tutup: 3 Des tidak bisa ditutup sebelum 2 Des
select keuangan.catat(gen_random_uuid(), '2026-12-03', 'pagi', 'jual_manual', null,
  '[{"akun":"1-101","debit":50000},{"akun":"4-111","kredit":50000}]');
select tes.gagal($$select keuangan.tutup_hari('2026-12-03')$$, 'Tutup dulu tanggal 2026-12-02');

-- Hari yang jualannya dari kasir tidak bisa diisi manual
reset role;
insert into keuangan.hari_buku (tanggal, sumber_jual) values ('2026-12-04', 'kasir');
set role authenticated;
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-04', 'pagi', 'jual_manual', null,
  '[{"akun":"1-101","debit":1},{"akun":"4-101","kredit":1}]')$$, 'sudah dari kasir');

-- ── Penjaga di level database (bahkan untuk pemilik database) ──
reset role;
select tes.gagal($$update keuangan.jurnal set keterangan = 'ubah' where no = 1$$, 'tidak bisa diubah/dihapus');
select tes.gagal($$delete from keuangan.jurnal_baris$$, 'tidak bisa diubah/dihapus');
select tes.gagal($$delete from keuangan.rekonsiliasi_kas$$, 'tidak bisa diubah/dihapus');
select tes.gagal($$delete from keuangan.audit_log$$, 'tidak bisa diubah/dihapus');
select tes.gagal($$update keuangan.hari_buku set status = 'terbuka' where tanggal = '2026-12-01'$$, 'sudah ditutup');
select tes.gagal($$delete from keuangan.hari_buku where tanggal = '2026-12-03'$$, 'tidak bisa dihapus');
select tes.gagal($$insert into keuangan.jurnal_baris (jurnal_id, akun, debit) values ('10000000-0000-0000-0000-000000000002', '1-101', 1)$$, 'baris tidak bisa ditambah');
select tes.gagal($$insert into keuangan.jurnal (id, tanggal, sesi, jenis) values ('30000000-0000-0000-0000-000000000001', '2026-12-03', 'pagi', 'biaya');
                   insert into keuangan.jurnal_baris (jurnal_id, akun, debit) values ('30000000-0000-0000-0000-000000000001', '6-102', 5);
                   insert into keuangan.jurnal_baris (jurnal_id, akun, kredit) values ('30000000-0000-0000-0000-000000000001', '1-101', 4)$$, 'tidak seimbang');
select tes.gagal($$insert into keuangan.jurnal (id, tanggal, sesi, jenis) values ('30000000-0000-0000-0000-000000000002', '2026-12-03', 'pagi', 'biaya')$$, 'minimal 2 baris');

-- ── Tutup khusus & masa input ulang ──
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select tes.sama((select kelengkapan from keuangan.hari_buku where tanggal = '2026-12-01'), 'lengkap', 'tutup normal tercatat lengkap');
select tes.gagal($$select keuangan.tutup_khusus('2026-12-02', 'tidak_lengkap', 'x')$$, 'di luar masa input ulang (sampai belum diatur)');
select tes.gagal($$select keuangan.tutup_khusus('2026-12-02', 'libur', 'Opname')$$, 'ada catatan');
select tes.gagal($$select keuangan.tutup_khusus('2026-12-02', 'tidak_lengkap', '  ')$$, 'Alasan wajib');
select tes.gagal($$select keuangan.tutup_khusus('2026-12-02', 'tutup', 'x')$$, 'harus libur atau tidak_lengkap');

reset role;
update keuangan.pengaturan set nilai = '"2026-12-05"' where kunci = 'input_ulang_sampai';
set role authenticated;

-- Di masa input ulang, selisih hitung uang masuk 7-102, bukan 7-101
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '7-101'), 10000::bigint, '7-101 sebelum');
select keuangan.hitung_kas(gen_random_uuid(), '2026-12-02', 'malam', '1-102', 5275000, 'Ada setoran belum dicatat');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '7-102'), -20000::bigint, 'selisih masa input ulang di 7-102');
select tes.sama((select saldo from keuangan.v_saldo_akun where kode = '7-101'), 10000::bigint, '7-101 tidak berubah');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select tes.gagal($$select keuangan.tutup_khusus('2026-12-02', 'tidak_lengkap', 'x')$$, 'hanya admin utama');
select tes.gagal($$select keuangan.tutup_khusus('2026-12-02', 'libur', 'x')$$, 'Tidak punya izin');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';

select keuangan.tutup_khusus('2026-12-02', 'tidak_lengkap', 'Uang dalem & ATM tidak ada data');
select tes.sama((select kelengkapan || '|' || array_to_string(akun_tak_dihitung, ',') || '|' || catatan_tutup
                   from keuangan.hari_buku where tanggal = '2026-12-02'),
                'tidak_lengkap|1-101,1-103,1-104|Uang dalem & ATM tidak ada data', 'tanda data tidak lengkap & akun yang tidak dihitung');
select keuangan.tutup_khusus('2026-12-03', 'tidak_lengkap', 'Belum dihitung');
select tes.sama((select cardinality(akun_tak_dihitung) from keuangan.hari_buku where tanggal = '2026-12-03'), 4, 'semua akun kas tidak dihitung');
select keuangan.tutup_khusus('2026-12-04', 'libur', 'Opname');
select tes.gagal($$select keuangan.catat(gen_random_uuid(), '2026-12-04', 'pagi', 'biaya', null,
  '[{"akun":"6-102","debit":1},{"akun":"1-101","kredit":1}]')$$, 'sudah ditutup');
-- hari tanpa catatan pun tidak boleh dilewati
select tes.gagal($$select keuangan.tutup_khusus('2026-12-06', 'libur', 'Libur')$$, 'Tutup dulu tanggal 2026-12-05');
select keuangan.tutup_khusus('2026-12-05', 'libur', 'Libur');
select tes.gagal($$select keuangan.tutup_khusus('2026-12-06', 'tidak_lengkap', 'x')$$, 'di luar masa input ulang');
select tes.gagal($$select keuangan.tutup_khusus('2026-12-07', 'libur', 'Libur')$$, 'Tutup dulu tanggal 2026-12-06');
select tes.sama((select count(*) from keuangan.hari_buku where status = 'ditutup')::int, 5, 'jumlah hari ditutup');

-- Mutasi periode (rekap bulanan), tanpa saldo awal
select tes.sama((select sum(kredit) from keuangan.mutasi_periode('2026-12-01', '2026-12-31') where kode = '4-101')::bigint, 300000::bigint, 'mutasi penjualan parfum ecer');
select tes.sama((select sum(debit) from keuangan.mutasi_periode('2026-12-01', '2026-12-31') where kode = '1-401')::bigint, 9000000::bigint, 'mutasi persediaan tanpa saldo awal');
select tes.sama((select debit from keuangan.mutasi_periode('2026-12-01', '2026-12-31') where kode = '1-401' and jenis = 'belanja_tempo'), 4000000::bigint, 'mutasi dipisah per jenis');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select tes.gagal($$select * from keuangan.mutasi_periode('2026-12-01', '2026-12-31')$$, 'Tidak punya izin');
select tes.gagal($$select keuangan.tutup_khusus('2026-12-06', 'libur', 'x')$$, 'Tidak punya izin');

-- Margin perkiraan: hanya admin utama, kasir tidak bisa membaca
select tes.gagal($$select keuangan.atur_margin(25, 30, 20)$$, 'hanya diatur admin utama');
select tes.sama((select count(*) from keuangan.pengaturan where kunci = 'margin_perkiraan')::int, 0, 'kasir tidak bisa membaca margin');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select tes.gagal($$select keuangan.atur_margin(25, 30, 20)$$, 'hanya diatur admin utama');
select tes.sama((select nilai->>'parfum' from keuangan.pengaturan where kunci = 'margin_perkiraan'), null::text, 'margin bawaan kosong');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select tes.gagal($$select keuangan.atur_margin(100, 30, 20)$$, 'di bawah 100 persen');
select tes.gagal($$select keuangan.atur_margin(25, -1, 20)$$, 'di bawah 100 persen');
select tes.gagal($$select keuangan.atur_margin(25.55, 30, 20)$$, '1 angka di belakang koma');
select keuangan.atur_margin(25.5, 30, null);
select tes.sama((select nilai::text from keuangan.pengaturan where kunci = 'margin_perkiraan'), '{"altul": 30, "quran": null, "parfum": 25.5}', 'margin tersimpan');
reset role;
select tes.sama((select count(*) from keuangan.audit_log where tabel = 'pengaturan' and data_baru->>'kunci' = 'margin_perkiraan')::int, 1, 'perubahan margin tercatat di audit');

-- Bayar zakat boleh melunasi hutang zakat
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select tes.sama((select debit from keuangan.jenis where kode = 'zakat'), '{zakat,hutang_zakat}'::text[], 'zakat boleh melunasi hutang zakat');
reset role;

-- ── Kontrol akhir ──
select tes.sama((select selisih from keuangan.v_cek_buku), 0::bigint, 'buku seimbang');
select tes.sama((select count(*) from keuangan.audit_log where tabel = 'hari_buku' and aksi = 'UPDATE')::int > 0, true, 'audit tutup hari');

\echo 'SEMUA UJI LULUS'
