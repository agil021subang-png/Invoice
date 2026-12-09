-- AB Wangi Keuangan — Tahap 1: bagan akun, jurnal berpasangan, buku kas harian,
-- bon internal, hitung uang (rekonsiliasi kas), tutup harian, peran & RLS, jejak audit.
-- Rujukan: dokumen Konsep PWA Keuangan revisi 4 (disimpan di luar repo karena repo publik).
--
-- Cara pasang (proyek Supabase yang sama dengan Tagihan):
--   1. Supabase → SQL Editor → tempel seluruh file ini → Run. Aman dijalankan ulang.
--   2. Supabase → Project Settings → API → Exposed schemas → tambahkan `keuangan`.
--   3. Daftarkan pengguna (ganti email):
--        insert into keuangan.pengguna (user_id, nama, peran)
--        select id, 'Agil', 'admin' from auth.users where email = '...';
--      Peran: admin | cadangan | kiai | kasir.
--   4. Saldo awal diisi admin utama dari aplikasi (Atur → Isi saldo awal): uang brankas, ATM, dalem,
--      laci, dan bon per orang. Tanggal mulai pembukuan otomatis = hari itu (fungsi mulai_buku).
--   5. Masa input ulang (input_ulang_sampai) bawaannya kosong. Isi hanya kalau perlu memasukkan hari-hari lama.
--
-- Aturan yang dijaga database (bukan cuma aplikasi):
--   - Catatan hanya masuk lewat fungsi catat / hitung_kas / tutup_hari.
--   - Jurnal wajib seimbang (debit = kredit) dan minimal 2 baris.
--   - Jurnal, baris, hitung uang, dan log tidak bisa diubah/dihapus; salah → koreksi.
--   - Hari yang sudah ditutup tidak menerima catatan baru.
-- Nominal dalam rupiah bulat (bigint).

create schema if not exists keuangan;

-- ───────────────────────── Tabel ─────────────────────────

create table if not exists keuangan.pengguna (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nama    text not null,
  peran   text not null check (peran in ('kasir','admin','cadangan','kiai')),
  aktif   boolean not null default true
);

create table if not exists keuangan.pengaturan (
  kunci text primary key,
  nilai jsonb,
  ket   text
);

create table if not exists keuangan.akun (
  kode         text primary key,
  nama         text not null,
  kelompok     text not null check (kelompok in ('aset','kewajiban','ekuitas','pendapatan','hpp','beban','lain','distribusi')),
  golongan     text not null,
  saldo_normal char(1) not null check (saldo_normal in ('D','K')),
  sektor       text check (sektor in ('parfum','altul','quran')),
  aktif        boolean not null default true
);

-- Jenis catatan yang dipilih pengguna. debit/kredit = golongan akun yang boleh dipakai di sisi itu.
create table if not exists keuangan.jenis (
  kode   text primary key,
  nama   text not null,
  debit  text[] not null,
  kredit text[] not null,
  manual boolean not null default true   -- false = hanya dibuat sistem
);

create table if not exists keuangan.hari_buku (
  tanggal      date primary key,
  sumber_jual  text check (sumber_jual in ('manual','kasir')),
  status       text not null default 'terbuka' check (status in ('terbuka','ditutup')),
  ditutup_oleh uuid references auth.users(id),
  ditutup_pada timestamptz
);
-- Cara hari ditutup: lengkap (hitung uang lengkap), tidak_lengkap (masa input ulang), libur (toko tutup / opname).
alter table keuangan.hari_buku add column if not exists kelengkapan text
  check (kelengkapan in ('lengkap','tidak_lengkap','libur'));
alter table keuangan.hari_buku add column if not exists catatan_tutup text;
alter table keuangan.hari_buku add column if not exists akun_tak_dihitung text[];

create table if not exists keuangan.jurnal (
  id           uuid primary key,                       -- dibuat di HP, aman untuk kirim ulang
  no           bigint generated always as identity unique,
  tanggal      date not null references keuangan.hari_buku(tanggal),
  sesi         text not null check (sesi in ('pagi','malam')),
  jenis        text not null references keuangan.jenis(kode),
  keterangan   text,
  koreksi_dari uuid references keuangan.jurnal(id),
  dibuat_oleh  uuid references auth.users(id) default auth.uid(),
  dibuat_pada  timestamptz not null default now()
);
create index if not exists jurnal_tanggal on keuangan.jurnal (tanggal, sesi);

create table if not exists keuangan.jurnal_baris (
  id        bigint generated always as identity primary key,
  jurnal_id uuid not null references keuangan.jurnal(id),
  akun      text not null references keuangan.akun(kode),
  debit     bigint not null default 0 check (debit  >= 0),
  kredit    bigint not null default 0 check (kredit >= 0),
  check ((debit > 0) <> (kredit > 0))
);
create index if not exists jurnal_baris_jurnal on keuangan.jurnal_baris (jurnal_id);
create index if not exists jurnal_baris_akun   on keuangan.jurnal_baris (akun);

-- Hitung uang fisik. Boleh dihitung ulang; yang berlaku hitungan terakhir.
create table if not exists keuangan.rekonsiliasi_kas (
  id             uuid primary key,
  tanggal        date not null references keuangan.hari_buku(tanggal),
  sesi           text not null check (sesi in ('pagi','malam')),
  akun           text not null references keuangan.akun(kode),
  saldo_buku     bigint not null,
  fisik          bigint not null check (fisik >= 0),
  selisih        bigint generated always as (fisik - saldo_buku) stored,
  keterangan     text,
  jurnal_selisih uuid references keuangan.jurnal(id),
  dibuat_oleh    uuid references auth.users(id) default auth.uid(),
  dibuat_pada    timestamptz not null default clock_timestamp()
);
create index if not exists rekon_hari on keuangan.rekonsiliasi_kas (tanggal, sesi, akun, dibuat_pada desc);

create table if not exists keuangan.audit_log (
  id         bigint generated always as identity primary key,
  tabel      text not null,
  aksi       text not null,
  data_lama  jsonb,
  data_baru  jsonb,
  oleh       uuid default auth.uid(),
  pada       timestamptz not null default now()
);

-- ───────────────────────── Data awal ─────────────────────────

insert into keuangan.pengaturan (kunci, nilai, ket) values
  ('tanggal_mulai',  'null',  'Tanggal saldo awal. Catatan sebelum tanggal ini ditolak.'),
  ('ambang_selisih', '10000', 'Selisih hitung uang (lebih/kurang) sebesar ini ke atas wajib diberi keterangan.'),
  ('input_ulang_sampai', 'null', 'Masa input ulang: sampai tanggal ini hari boleh ditutup tanpa hitung uang lengkap (ditandai data tidak lengkap), dan selisih hitung uang masuk akun 7-102.'),
  ('margin_perkiraan', '{"parfum":null,"altul":null,"quran":null}', 'Margin kotor per sektor (persen dari jualan) dari SHU terakhir. Dipakai untuk laba PERKIRAAN bulanan sampai ada opname. Diisi admin utama lewat aplikasi.')
on conflict (kunci) do nothing;

insert into keuangan.akun (kode, nama, kelompok, golongan, saldo_normal, sektor) values
  ('1-101','Kas dalem',                       'aset','kas','D',null),
  ('1-102','Kas brankas',                     'aset','kas','D',null),
  ('1-103','Bank (ATM)',                      'aset','kas','D',null),
  ('1-104','Kas laci',                        'aset','kas','D',null),
  ('1-201','Shopee haj_parfum',               'aset','shopee','D',null),
  ('1-202','Shopee ab_wangi',                 'aset','shopee','D',null),
  ('1-203','Shopee maktabah.buq',             'aset','shopee','D',null),
  ('1-301','Piutang pelanggan',               'aset','piutang','D',null),
  ('1-311','Bon dalem',                       'aset','bon','D',null),
  ('1-312','Bon Albarokah Cellular',          'aset','bon','D',null),
  ('1-313','Bon crew',                        'aset','bon','D',null),
  ('1-314','Bon Ibu',                         'aset','bon','D',null),
  ('1-315','Bon Bapak',                       'aset','bon','D',null),
  ('1-316','Bon Athfal',                      'aset','bon','D',null),
  ('1-317','Bon pondok putra',                'aset','bon','D',null),
  ('1-318','Bon pondok putri',                'aset','bon','D',null),
  ('1-319','Bon lain-lain',                   'aset','bon','D',null),
  ('1-401','Persediaan Parfum',               'aset','persediaan','D','parfum'),
  ('1-402','Persediaan Altul',                'aset','persediaan','D','altul'),
  ('1-403','Persediaan Al-Qur''an',           'aset','persediaan','D','quran'),
  ('1-501','Peralatan toko',                  'aset','aset_tetap','D',null),
  ('1-502','Renovasi',                        'aset','aset_tetap','D',null),
  ('1-509','Akumulasi penyusutan',            'aset','akum_susut','K',null),
  ('1-601','Zakat dibayar di muka',           'aset','zakat_muka','D',null),
  ('2-101','Hutang supplier',                 'kewajiban','hutang','K',null),
  ('2-201','Hutang zakat',                    'kewajiban','hutang_zakat','K',null),
  ('3-101','Modal Kiai',                      'ekuitas','modal','K',null),
  ('3-201','Prive (setoran & hasil ndalem)',  'ekuitas','prive','D',null),
  ('3-301','Laba ditahan',                    'ekuitas','laba_ditahan','K',null),
  ('3-302','Laba tahun berjalan',             'ekuitas','laba_berjalan','K',null),
  ('4-101','Penjualan Parfum ecer',           'pendapatan','penjualan','K','parfum'),
  ('4-102','Penjualan Parfum grosir',         'pendapatan','penjualan','K','parfum'),
  ('4-103','Penjualan Parfum Shopee',         'pendapatan','penjualan','K','parfum'),
  ('4-111','Penjualan Altul ecer',            'pendapatan','penjualan','K','altul'),
  ('4-112','Penjualan Altul grosir',          'pendapatan','penjualan','K','altul'),
  ('4-113','Penjualan Altul Shopee',          'pendapatan','penjualan','K','altul'),
  ('4-121','Penjualan Al-Qur''an ecer',       'pendapatan','penjualan','K','quran'),
  ('4-122','Penjualan Al-Qur''an grosir',     'pendapatan','penjualan','K','quran'),
  ('4-123','Penjualan Al-Qur''an Shopee',     'pendapatan','penjualan','K','quran'),
  ('5-101','HPP Parfum',                      'hpp','hpp','D','parfum'),
  ('5-102','HPP Altul',                       'hpp','hpp','D','altul'),
  ('5-103','HPP Al-Qur''an',                  'hpp','hpp','D','quran'),
  ('5-201','Barang rusak (BS)',               'hpp','bs','D',null),
  ('5-301','Selisih opname',                  'hpp','selisih_opname','D',null),
  ('6-101','Sewa / kost',                     'beban','beban','D',null),
  ('6-102','Listrik',                         'beban','beban','D',null),
  ('6-103','Transport & bensin',              'beban','beban','D',null),
  ('6-104','Biaya bank (trx)',                'beban','beban','D',null),
  ('6-105','Potongan Shopee',                 'beban','beban','D',null),
  ('6-106','Gaji & THR crew',                 'beban','beban','D',null),
  ('6-107','Mas Manhaj',                      'beban','beban','D',null),
  ('6-108','Penyusutan',                      'beban','susut','D',null),
  ('6-199','Beban lain-lain',                 'beban','beban','D',null),
  ('7-101','Selisih kas',                     'lain','selisih_kas','D',null),
  ('7-102','Selisih masa data tidak lengkap', 'lain','selisih_kas','D',null),
  ('7-201','Penghapusan piutang',             'lain','hapus_piutang','D',null),
  ('8-101','Zakat',                           'distribusi','zakat','D',null)
on conflict (kode) do nothing;

insert into keuangan.jenis (kode, nama, debit, kredit, manual) values
  ('saldo_awal',     'Saldo awal',                  '{kas,shopee,piutang,bon,persediaan,aset_tetap,zakat_muka,prive}',
                                                    '{modal,laba_ditahan,laba_berjalan,hutang,hutang_zakat,akum_susut}', true),
  ('jual_manual',    'Penjualan (input manual)',    '{kas,shopee,piutang,bon}', '{penjualan}',       true),
  ('belanja_barang', 'Belanja barang (tunai)',      '{persediaan}',             '{kas}',             true),
  ('belanja_tempo',  'Belanja barang (tempo)',      '{persediaan}',             '{hutang}',          true),
  ('bayar_hutang',   'Bayar hutang supplier',       '{hutang}',                 '{kas}',             true),
  ('biaya',          'Biaya toko',                  '{beban}',                  '{kas,shopee}',      true),
  ('prive',          'Setoran / hasil ndalem',      '{prive}',                  '{kas}',             true),
  ('modal_masuk',    'Modal masuk dari Kiai',       '{kas}',                    '{modal}',           true),
  ('zakat',          'Bayar zakat',                 '{zakat}',                  '{kas}',             true),
  ('barang_modal',   'Beli barang modal',           '{aset_tetap}',             '{kas}',             true),
  ('pindah_uang',    'Pindah uang',                 '{kas}',                    '{kas,shopee}',      true),
  ('bon_keluar',     'Bon keluar',                  '{bon}',                    '{kas}',             true),
  ('bon_bayar',      'Bayar bon',                   '{kas}',                    '{bon}',             true),
  ('bayar_piutang',  'Pelanggan bayar piutang',     '{kas}',                    '{piutang}',         true),
  ('barang_rusak',   'Barang rusak / BS',           '{bs}',                     '{persediaan}',      true),
  ('selisih_kas',    'Selisih hitung uang',         '{kas,selisih_kas}',        '{kas,selisih_kas}', false),
  ('koreksi',        'Koreksi',                     '{*}',                      '{*}',               true),
  ('bon_awal',       'Bon lama (belum tercatat)',   '{bon}',                    '{modal}',           true),
  ('pindah_bon',     'Pisah / pindah bon',          '{bon}',                    '{bon}',             true),
  -- Tagihan (gabungan app Tagihan): hutang per supplier & piutang per pelanggan
  ('hutang_awal',    'Hutang lama (dari Tagihan)',  '{modal}',                  '{hutang}',          true),
  ('piutang_awal',   'Piutang lama (dari Tagihan)', '{piutang}',                '{modal}',           true),
  ('jual_tempo',     'Jualan tempo (piutang)',      '{piutang}',                '{penjualan}',       true)
on conflict (kode) do nothing;
-- Bayar zakat boleh melunasi Hutang zakat (zakat SHU yang sudah dicadangkan di neraca saldo awal).
update keuangan.jenis set debit = '{zakat,hutang_zakat}' where kode = 'zakat' and debit <> '{zakat,hutang_zakat}';

-- ───────────────────────── Fungsi bantu ─────────────────────────

create or replace function keuangan.peran_saya() returns text
language sql stable security definer set search_path = '' as $$
  select peran from keuangan.pengguna where user_id = auth.uid() and aktif
$$;

create or replace function keuangan.wajib_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(keuangan.peran_saya(), '') not in ('admin','cadangan') then
    raise exception 'Tidak punya izin: hanya admin keuangan';
  end if;
end $$;

-- Saldo akun sampai akhir sesi tertentu (pagi < malam), mengikuti saldo normalnya.
create or replace function keuangan.saldo(p_akun text, p_tanggal date, p_sesi text default 'malam') returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case a.saldo_normal when 'D' then b.debit - b.kredit else b.kredit - b.debit end), 0)::bigint
  from keuangan.jurnal_baris b
  join keuangan.jurnal j on j.id = b.jurnal_id
  join keuangan.akun a   on a.kode = b.akun
  where b.akun = p_akun
    and (j.tanggal < p_tanggal or (j.tanggal = p_tanggal and (j.sesi = 'pagi' or p_sesi = 'malam')))
$$;

-- Tanggal harus di antara tanggal mulai dan hari ini (WIB); hari dibuat kalau belum ada.
create or replace function keuangan.siapkan_hari(p_tanggal date) returns void
language plpgsql security definer set search_path = '' as $$
declare v_mulai date;
begin
  select (nilai #>> '{}')::date into v_mulai from keuangan.pengaturan where kunci = 'tanggal_mulai';
  if v_mulai is null then
    raise exception 'Tanggal mulai pembukuan belum diisi (pengaturan tanggal_mulai)';
  end if;
  if p_tanggal is null or p_tanggal < v_mulai then
    raise exception 'Tanggal % sebelum tanggal mulai pembukuan %', p_tanggal, v_mulai;
  end if;
  if p_tanggal > (now() at time zone 'Asia/Jakarta')::date then
    raise exception 'Tanggal % belum terjadi', p_tanggal;
  end if;
  insert into keuangan.hari_buku (tanggal) values (p_tanggal) on conflict do nothing;
end $$;

-- ───────────────────────── Fungsi utama (dipanggil aplikasi) ─────────────────────────

-- Catat satu kejadian. p_baris = [{"akun":"1-101","debit":300000}, {"akun":"4-101","kredit":300000}]
-- Kirim ulang dengan id & isi yang sama → {"status":"sudah_ada"}, tidak dobel.
create or replace function keuangan.catat(
  p_id uuid, p_tanggal date, p_sesi text, p_jenis text, p_keterangan text,
  p_baris jsonb, p_koreksi_dari uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_jenis keuangan.jenis;
  v_ada   keuangan.jurnal;
  v_akun  keuangan.akun;
  v_b     jsonb;
  v_d     bigint;
  v_k     bigint;
  v_no    bigint;
  v_baru  jsonb;
begin
  perform keuangan.wajib_admin();

  if p_id is null then raise exception 'id wajib diisi'; end if;
  if p_baris is null or jsonb_typeof(p_baris) <> 'array' then raise exception 'baris harus berupa daftar'; end if;

  select jsonb_agg(jsonb_build_object('akun', x->>'akun',
                                      'debit',  coalesce((x->>'debit')::bigint, 0),
                                      'kredit', coalesce((x->>'kredit')::bigint, 0))
                   order by x->>'akun', coalesce((x->>'debit')::bigint, 0), coalesce((x->>'kredit')::bigint, 0))
    into v_baru from jsonb_array_elements(p_baris) x;

  -- Kirim ulang dari HP
  select * into v_ada from keuangan.jurnal where id = p_id;
  if found then
    if v_ada.tanggal = p_tanggal and v_ada.sesi = p_sesi and v_ada.jenis = p_jenis
       and v_baru = (select jsonb_agg(jsonb_build_object('akun', akun, 'debit', debit, 'kredit', kredit)
                                      order by akun, debit, kredit)
                     from keuangan.jurnal_baris where jurnal_id = p_id) then
      return jsonb_build_object('id', p_id, 'no', v_ada.no, 'status', 'sudah_ada');
    end if;
    raise exception 'id % sudah dipakai catatan lain', p_id;
  end if;

  select * into v_jenis from keuangan.jenis where kode = p_jenis;
  if not found then raise exception 'Jenis % tidak dikenal', p_jenis; end if;
  if not v_jenis.manual then raise exception 'Jenis % hanya dibuat sistem', p_jenis; end if;

  if p_jenis = 'koreksi' then
    if p_koreksi_dari is null or coalesce(btrim(p_keterangan), '') = '' then
      raise exception 'Koreksi wajib menunjuk catatan asal dan diberi alasan';
    end if;
    if not exists (select 1 from keuangan.jurnal where id = p_koreksi_dari) then
      raise exception 'Catatan asal % tidak ada', p_koreksi_dari;
    end if;
  elsif p_koreksi_dari is not null then
    raise exception 'koreksi_dari hanya untuk jenis koreksi';
  end if;

  perform keuangan.siapkan_hari(p_tanggal);

  if p_jenis = 'saldo_awal' and p_tanggal <> (select (nilai #>> '{}')::date from keuangan.pengaturan where kunci = 'tanggal_mulai') then
    raise exception 'Saldo awal hanya boleh di tanggal mulai pembukuan';
  end if;

  if p_jenis = 'jual_manual' then
    update keuangan.hari_buku set sumber_jual = 'manual' where tanggal = p_tanggal and sumber_jual is null;
    if (select sumber_jual from keuangan.hari_buku where tanggal = p_tanggal) <> 'manual' then
      raise exception 'Jualan tanggal % sudah dari kasir; tidak bisa input manual', p_tanggal;
    end if;
  end if;

  insert into keuangan.jurnal (id, tanggal, sesi, jenis, keterangan, koreksi_dari)
  values (p_id, p_tanggal, p_sesi, p_jenis, nullif(btrim(p_keterangan), ''), p_koreksi_dari)
  returning no into v_no;

  for v_b in select * from jsonb_array_elements(v_baru) loop
    select * into v_akun from keuangan.akun where kode = v_b->>'akun';
    if not found or not v_akun.aktif then
      raise exception 'Akun % tidak ada / tidak aktif', v_b->>'akun';
    end if;
    v_d := (v_b->>'debit')::bigint;
    v_k := (v_b->>'kredit')::bigint;
    if v_d > 0 and not ('*' = any(v_jenis.debit) or v_akun.golongan = any(v_jenis.debit)) then
      raise exception '% tidak boleh di sisi debit untuk %', v_akun.nama, v_jenis.nama;
    end if;
    if v_k > 0 and not ('*' = any(v_jenis.kredit) or v_akun.golongan = any(v_jenis.kredit)) then
      raise exception '% tidak boleh di sisi kredit untuk %', v_akun.nama, v_jenis.nama;
    end if;
    insert into keuangan.jurnal_baris (jurnal_id, akun, debit, kredit) values (p_id, v_akun.kode, v_d, v_k);
  end loop;

  -- Seimbang & minimal 2 baris dicek juga oleh trigger saat commit; dicek di sini supaya pesannya jelas.
  select sum(debit), sum(kredit) into v_d, v_k from keuangan.jurnal_baris where jurnal_id = p_id;
  if (select count(*) from keuangan.jurnal_baris where jurnal_id = p_id) < 2 then
    raise exception 'Catatan minimal 2 baris (dari & ke)';
  end if;
  if v_d <> v_k then
    raise exception 'Tidak seimbang: debit % ≠ kredit %', v_d, v_k;
  end if;

  return jsonb_build_object('id', p_id, 'no', v_no, 'status', 'baru');
end $$;

-- Hitung uang fisik satu akun kas. Selisih dibukukan ke akun Selisih kas supaya buku = fisik.
create or replace function keuangan.hitung_kas(
  p_id uuid, p_tanggal date, p_sesi text, p_akun text, p_fisik bigint, p_keterangan text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ada    keuangan.rekonsiliasi_kas;
  v_buku   bigint;
  v_sel    bigint;
  v_ambang bigint;
  v_jid    uuid;
  v_nama   text;
begin
  perform keuangan.wajib_admin();

  select * into v_ada from keuangan.rekonsiliasi_kas where id = p_id;
  if found then
    if v_ada.tanggal = p_tanggal and v_ada.sesi = p_sesi and v_ada.akun = p_akun and v_ada.fisik = p_fisik then
      return jsonb_build_object('id', p_id, 'selisih', v_ada.selisih, 'status', 'sudah_ada');
    end if;
    raise exception 'id % sudah dipakai hitungan lain', p_id;
  end if;

  select nama into v_nama from keuangan.akun where kode = p_akun and golongan = 'kas' and aktif;
  if not found then raise exception 'Akun % bukan akun kas', p_akun; end if;
  if p_sesi not in ('pagi','malam') then raise exception 'Sesi harus pagi atau malam'; end if;
  if p_fisik is null or p_fisik < 0 then raise exception 'Uang fisik tidak boleh kosong/minus'; end if;

  perform keuangan.siapkan_hari(p_tanggal);
  if (select status from keuangan.hari_buku where tanggal = p_tanggal) = 'ditutup' then
    raise exception 'Tanggal % sudah ditutup', p_tanggal;
  end if;

  v_buku := keuangan.saldo(p_akun, p_tanggal, p_sesi);
  v_sel  := p_fisik - v_buku;
  select (nilai #>> '{}')::bigint into v_ambang from keuangan.pengaturan where kunci = 'ambang_selisih';

  if abs(v_sel) >= coalesce(v_ambang, 0) and coalesce(btrim(p_keterangan), '') = '' then
    raise exception 'Selisih % Rp% wajib diberi keterangan', v_nama, v_sel;
  end if;

  if v_sel <> 0 then
    v_jid := gen_random_uuid();
    insert into keuangan.jurnal (id, tanggal, sesi, jenis, keterangan)
    values (v_jid, p_tanggal, p_sesi, 'selisih_kas',
            'Selisih hitung ' || v_nama || coalesce(': ' || nullif(btrim(p_keterangan), ''), ''));
    -- Masa input ulang: selisih dipisah ke 7-102 supaya tidak tercampur selisih kas harian biasa.
    insert into keuangan.jurnal_baris (jurnal_id, akun, debit, kredit) values
      (v_jid, p_akun, greatest(v_sel, 0), greatest(-v_sel, 0)),
      (v_jid, case when p_tanggal <= keuangan.batas_input_ulang() then '7-102' else '7-101' end,
              greatest(-v_sel, 0), greatest(v_sel, 0));
  end if;

  insert into keuangan.rekonsiliasi_kas (id, tanggal, sesi, akun, saldo_buku, fisik, keterangan, jurnal_selisih)
  values (p_id, p_tanggal, p_sesi, p_akun, v_buku, p_fisik, nullif(btrim(p_keterangan), ''), v_jid);

  return jsonb_build_object('id', p_id, 'saldo_buku', v_buku, 'fisik', p_fisik, 'selisih', v_sel, 'status', 'baru');
end $$;

-- Semua hari dari tanggal mulai sampai sehari sebelum p_tanggal harus sudah ditutup
-- (termasuk hari tanpa catatan: ditutup sebagai libur), supaya tidak ada hari yang terlewat.
create or replace function keuangan.cek_urut_tutup(p_tanggal date) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_mulai date; v_kosong date;
begin
  select (nilai #>> '{}')::date into v_mulai from keuangan.pengaturan where kunci = 'tanggal_mulai';
  select min(d::date) into v_kosong
    from generate_series(v_mulai::timestamp, (p_tanggal - 1)::timestamp, interval '1 day') d
   where not exists (select 1 from keuangan.hari_buku h where h.tanggal = d::date and h.status = 'ditutup');
  if v_kosong is not null then raise exception 'Tutup dulu tanggal %', v_kosong; end if;
end $$;

create or replace function keuangan.batas_input_ulang() returns date
language sql stable security definer set search_path = '' as $$
  select (nilai #>> '{}')::date from keuangan.pengaturan where kunci = 'input_ulang_sampai'
$$;

-- Hasil cek hitung uang malam per akun kas: daftar akun yang belum dihitung.
-- Error kalau ada akun yang sudah dihitung tapi ada catatan sesudahnya.
create or replace function keuangan.cek_hitungan(p_tanggal date) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare v_akun record; v_fisik bigint; v_tak text[] := '{}';
begin
  for v_akun in select kode, nama from keuangan.akun where golongan = 'kas' and aktif order by kode loop
    select fisik into v_fisik from keuangan.rekonsiliasi_kas
     where tanggal = p_tanggal and sesi = 'malam' and akun = v_akun.kode
     order by dibuat_pada desc limit 1;
    if not found then
      v_tak := v_tak || v_akun.kode;
    elsif keuangan.saldo(v_akun.kode, p_tanggal, 'malam') <> v_fisik then
      raise exception 'Ada catatan % setelah hitung uang; hitung ulang', v_akun.nama;
    end if;
  end loop;
  return v_tak;
end $$;

-- Tutup hari normal. Syarat: hari-hari sebelumnya sudah ditutup, semua akun kas sudah dihitung
-- sesi malam, dan tidak ada catatan baru setelah hitungan terakhir.
create or replace function keuangan.tutup_hari(p_tanggal date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_tak    text[];
begin
  perform keuangan.wajib_admin();

  select status into v_status from keuangan.hari_buku where tanggal = p_tanggal for update;
  if not found then raise exception 'Belum ada catatan tanggal %', p_tanggal; end if;
  if v_status = 'ditutup' then raise exception 'Tanggal % sudah ditutup', p_tanggal; end if;

  perform keuangan.cek_urut_tutup(p_tanggal);

  v_tak := keuangan.cek_hitungan(p_tanggal);
  if cardinality(v_tak) > 0 then
    raise exception 'Hitung uang malam % belum diisi', (select nama from keuangan.akun where kode = v_tak[1]);
  end if;

  update keuangan.hari_buku
     set status = 'ditutup', kelengkapan = 'lengkap', ditutup_oleh = auth.uid(), ditutup_pada = now()
   where tanggal = p_tanggal;

  return jsonb_build_object('tanggal', p_tanggal, 'status', 'ditutup', 'kelengkapan', 'lengkap');
end $$;

-- Tutup khusus:
--   'libur'         toko tutup / opname. Tidak boleh ada catatan di hari itu. Admin & cadangan, kapan saja.
--   'tidak_lengkap' masa input ulang (tanggal ≤ pengaturan input_ulang_sampai). Hitung uang boleh tidak
--                   lengkap; akun yang tidak dihitung dicatat. Hanya admin utama. Alasan wajib.
create or replace function keuangan.tutup_khusus(p_tanggal date, p_jenis text, p_alasan text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_batas  date;
  v_tak    text[] := '{}';
begin
  if p_jenis = 'libur' then
    perform keuangan.wajib_admin();
  elsif p_jenis = 'tidak_lengkap' then
    if coalesce(keuangan.peran_saya(), '') <> 'admin' then
      raise exception 'Tidak punya izin: tutup data tidak lengkap hanya admin utama';
    end if;
  else
    raise exception 'Jenis tutup harus libur atau tidak_lengkap';
  end if;
  if coalesce(btrim(p_alasan), '') = '' then raise exception 'Alasan wajib diisi'; end if;

  perform keuangan.siapkan_hari(p_tanggal);
  select status into v_status from keuangan.hari_buku where tanggal = p_tanggal for update;
  if v_status = 'ditutup' then raise exception 'Tanggal % sudah ditutup', p_tanggal; end if;

  perform keuangan.cek_urut_tutup(p_tanggal);

  if p_jenis = 'libur' then
    if exists (select 1 from keuangan.jurnal where tanggal = p_tanggal) then
      raise exception 'Tanggal % ada catatan; tidak bisa ditutup sebagai libur', p_tanggal;
    end if;
  else
    v_batas := keuangan.batas_input_ulang();
    if v_batas is null or p_tanggal > v_batas then
      raise exception 'Tanggal % di luar masa input ulang (sampai %)', p_tanggal, coalesce(v_batas::text, 'belum diatur');
    end if;
    v_tak := keuangan.cek_hitungan(p_tanggal);
  end if;

  update keuangan.hari_buku
     set status = 'ditutup', kelengkapan = p_jenis, catatan_tutup = btrim(p_alasan),
         akun_tak_dihitung = case when p_jenis = 'tidak_lengkap' then v_tak end,
         ditutup_oleh = auth.uid(), ditutup_pada = now()
   where tanggal = p_tanggal;

  return jsonb_build_object('tanggal', p_tanggal, 'status', 'ditutup', 'kelengkapan', p_jenis, 'akun_tak_dihitung', v_tak);
end $$;

-- Jumlah debit & kredit per akun & jenis catatan dalam periode (tanpa saldo awal) — untuk rekap bulanan.
drop function if exists keuangan.mutasi_periode(date, date);
create function keuangan.mutasi_periode(p_dari date, p_sampai date)
returns table (kode text, jenis text, debit bigint, kredit bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if coalesce(keuangan.peran_saya(), '') not in ('admin','cadangan','kiai') then
    raise exception 'Tidak punya izin';
  end if;
  return query
    select b.akun, j.jenis, sum(b.debit)::bigint, sum(b.kredit)::bigint
      from keuangan.jurnal_baris b
      join keuangan.jurnal j on j.id = b.jurnal_id
     where j.tanggal between p_dari and p_sampai and j.jenis <> 'saldo_awal'
     group by b.akun, j.jenis
     order by b.akun, j.jenis;
end $$;

-- Saldo semua akun sampai akhir sesi tertentu (untuk layar hitung uang & buku harian).
create or replace function keuangan.saldo_per(p_tanggal date, p_sesi text default 'malam')
returns table (kode text, saldo bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if coalesce(keuangan.peran_saya(), '') not in ('admin','cadangan','kiai') then
    raise exception 'Tidak punya izin';
  end if;
  return query
    select a.kode,
           coalesce(sum(case a.saldo_normal when 'D' then x.debit - x.kredit else x.kredit - x.debit end), 0)::bigint
    from keuangan.akun a
    left join (select b.akun, b.debit, b.kredit
                 from keuangan.jurnal_baris b
                 join keuangan.jurnal j on j.id = b.jurnal_id
                where j.tanggal < p_tanggal
                   or (j.tanggal = p_tanggal and (j.sesi = 'pagi' or p_sesi = 'malam'))) x
           on x.akun = a.kode
    group by a.kode
    order by a.kode;
end $$;

-- ───────────────────────── Trigger penjaga ─────────────────────────

create or replace function keuangan.tolak_ubah() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Data % tidak bisa diubah/dihapus. Pakai koreksi.', tg_table_name;
end $$;

drop trigger if exists tolak_ubah on keuangan.jurnal;
create trigger tolak_ubah before update or delete on keuangan.jurnal
  for each row execute function keuangan.tolak_ubah();
drop trigger if exists tolak_ubah on keuangan.jurnal_baris;
create trigger tolak_ubah before update or delete on keuangan.jurnal_baris
  for each row execute function keuangan.tolak_ubah();
drop trigger if exists tolak_ubah on keuangan.rekonsiliasi_kas;
create trigger tolak_ubah before update or delete on keuangan.rekonsiliasi_kas
  for each row execute function keuangan.tolak_ubah();
drop trigger if exists tolak_ubah on keuangan.audit_log;
create trigger tolak_ubah before update or delete on keuangan.audit_log
  for each row execute function keuangan.tolak_ubah();

-- Jurnal baru hanya ke hari yang masih terbuka.
create or replace function keuangan.jaga_jurnal() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select status from keuangan.hari_buku where tanggal = new.tanggal) <> 'terbuka' then
    raise exception 'Tanggal % sudah ditutup; pakai koreksi di hari berjalan', new.tanggal;
  end if;
  return new;
end $$;
drop trigger if exists jaga_jurnal on keuangan.jurnal;
create trigger jaga_jurnal before insert on keuangan.jurnal
  for each row execute function keuangan.jaga_jurnal();

-- Baris hanya boleh ditambahkan ke jurnal yang dibuat di transaksi yang sama.
create or replace function keuangan.jaga_baris() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from keuangan.jurnal
                  where id = new.jurnal_id and dibuat_pada = now()) then   -- now() = waktu mulai transaksi
    raise exception 'Jurnal % sudah tersimpan; baris tidak bisa ditambah. Pakai koreksi.', new.jurnal_id;
  end if;
  return new;
end $$;
drop trigger if exists jaga_baris on keuangan.jurnal_baris;
create trigger jaga_baris before insert on keuangan.jurnal_baris
  for each row execute function keuangan.jaga_baris();

-- Saat commit: tiap jurnal minimal 2 baris dan seimbang.
create or replace function keuangan.cek_seimbang() returns trigger
language plpgsql set search_path = '' as $$
declare v_id uuid; v_d bigint; v_k bigint; v_n int;
begin
  if tg_table_name = 'jurnal' then v_id := new.id; else v_id := new.jurnal_id; end if;
  select coalesce(sum(debit), 0), coalesce(sum(kredit), 0), count(*) into v_d, v_k, v_n
    from keuangan.jurnal_baris where jurnal_id = v_id;
  if v_n < 2 then raise exception 'Jurnal % minimal 2 baris', v_id; end if;
  if v_d <> v_k then raise exception 'Jurnal % tidak seimbang: debit % ≠ kredit %', v_id, v_d, v_k; end if;
  return null;
end $$;
drop trigger if exists cek_seimbang on keuangan.jurnal;
create constraint trigger cek_seimbang after insert on keuangan.jurnal
  deferrable initially deferred for each row execute function keuangan.cek_seimbang();
drop trigger if exists cek_seimbang on keuangan.jurnal_baris;
create constraint trigger cek_seimbang after insert on keuangan.jurnal_baris
  deferrable initially deferred for each row execute function keuangan.cek_seimbang();

-- Hari yang ditutup tidak bisa dibuka lagi; sumber jualan tidak bisa diganti.
create or replace function keuangan.jaga_hari() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Hari buku tidak bisa dihapus'; end if;
  if old.status = 'ditutup' then raise exception 'Tanggal % sudah ditutup', old.tanggal; end if;
  if old.sumber_jual is not null and new.sumber_jual is distinct from old.sumber_jual then
    raise exception 'Sumber jualan tanggal % sudah %', old.tanggal, old.sumber_jual;
  end if;
  return new;
end $$;
drop trigger if exists jaga_hari on keuangan.hari_buku;
create trigger jaga_hari before update or delete on keuangan.hari_buku
  for each row execute function keuangan.jaga_hari();

-- Jejak audit untuk tabel yang boleh berubah.
create or replace function keuangan.catat_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into keuangan.audit_log (tabel, aksi, data_lama, data_baru)
  values (tg_table_name, tg_op,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end $$;
do $$
declare t text;
begin
  foreach t in array array['pengguna','pengaturan','akun','jenis','hari_buku'] loop
    execute format('drop trigger if exists audit on keuangan.%I', t);
    execute format('create trigger audit after insert or update or delete on keuangan.%I
                    for each row execute function keuangan.catat_audit()', t);
  end loop;
end $$;

-- Margin kotor per sektor (persen dari jualan) untuk laba PERKIRAAN bulanan. Hanya admin utama.
-- null = belum diisi. Perubahan tercatat di audit_log lewat trigger tabel pengaturan.
create or replace function keuangan.atur_margin(p_parfum numeric, p_altul numeric, p_quran numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if coalesce(keuangan.peran_saya(), '') <> 'admin' then
    raise exception 'Tidak punya izin: margin perkiraan hanya diatur admin utama';
  end if;
  if exists (select 1 from unnest(array[p_parfum, p_altul, p_quran]) x where x is not null and (x < 0 or x >= 100 or x <> round(x, 1))) then
    raise exception 'Margin harus 0 sampai di bawah 100 persen, maksimal 1 angka di belakang koma';
  end if;
  v := jsonb_build_object('parfum', p_parfum, 'altul', p_altul, 'quran', p_quran);
  insert into keuangan.pengaturan (kunci, nilai) values ('margin_perkiraan', v)
  on conflict (kunci) do update set nilai = excluded.nilai;
  return v;
end $$;

-- Info toko untuk invoice & rekap tagihan PDF (pengganti menu "Toko" di app Tagihan).
-- Disimpan di pengaturan.kunci = 'info_toko' (tidak ada tabel baru). Diubah admin & cadangan; dibaca admin/cadangan/Kiai.
create or replace function keuangan.atur_toko(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb := '{}'::jsonb; k text;
  batas constant jsonb := '{"nama":80,"alamat":200,"wa":30,"bayar":300,"ttd":80,"syarat":500}';
begin
  perform keuangan.wajib_admin();
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Info toko tidak sah'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('nama','alamat','wa','bayar','ttd','syarat','logo') then raise exception 'Isian info toko tidak dikenal: %', k; end if;
    if jsonb_typeof(p->k) not in ('string','null') then raise exception 'Isian % harus teks', k; end if;
  end loop;
  for k in select jsonb_object_keys(batas) loop
    if nullif(btrim(p->>k), '') is not null then
      if length(btrim(p->>k)) > (batas->>k)::int then raise exception 'Isian % terlalu panjang (maksimal % huruf)', k, batas->>k; end if;
      v := v || jsonb_build_object(k, btrim(p->>k));
    end if;
  end loop;
  if nullif(p->>'logo', '') is not null then
    if length(p->>'logo') > 300000 or (p->>'logo') !~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$' then
      raise exception 'Logo harus gambar PNG / JPG kecil (maksimal sekitar 200 KB)';
    end if;
    v := v || jsonb_build_object('logo', p->>'logo');
  end if;
  insert into keuangan.pengaturan (kunci, nilai, ket)
  values ('info_toko', v, 'Info toko untuk invoice & rekap tagihan PDF. Diisi lewat aplikasi (Atur).')
  on conflict (kunci) do update set nilai = excluded.nilai;
  return v;
end $$;

-- Tambah akun bon untuk orang baru (admin & cadangan). Nama sudah ada → akun lama dipakai.
-- Nama akun diawali "Bon ". Kode 1-320 sampai 1-399.
create or replace function keuangan.tambah_bon(p_nama text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_nama text; v_kode text; v_no int;
begin
  perform keuangan.wajib_admin();
  v_nama := regexp_replace(btrim(coalesce(p_nama, '')), '\s+', ' ', 'g');
  v_nama := regexp_replace(v_nama, '^bon\s+', '', 'i');
  if v_nama = '' then raise exception 'Nama bon wajib diisi'; end if;
  if length(v_nama) > 60 then raise exception 'Nama bon terlalu panjang (maksimal 60 huruf)'; end if;
  v_nama := 'Bon ' || v_nama;
  perform pg_advisory_xact_lock(hashtext('keuangan.tambah_bon'));
  select kode into v_kode from keuangan.akun where golongan = 'bon' and lower(nama) = lower(v_nama);
  if found then
    update keuangan.akun set aktif = true where kode = v_kode and not aktif;
    return v_kode;
  end if;
  select greatest(319, coalesce(max(substr(kode, 3)::int), 0)) + 1 into v_no
    from keuangan.akun where kode ~ '^1-3[0-9][0-9]$';
  if v_no > 399 then raise exception 'Akun bon sudah penuh (maksimal 1-399)'; end if;
  v_kode := '1-' || v_no;
  insert into keuangan.akun (kode, nama, kelompok, golongan, saldo_normal) values (v_kode, v_nama, 'aset', 'bon', 'D');
  return v_kode;
end $$;

-- Tambah supplier (hutang, akun 2-102..2-199) atau pelanggan (piutang, akun 1-701..1-799).
-- Satu nama = satu akun; nama yang sudah ada → akun lama.
create or replace function keuangan.tambah_pihak(p_jenis text, p_nama text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_nama text; v_kode text; v_no int; v_awal text; v_min int; v_max int;
begin
  perform keuangan.wajib_admin();
  if p_jenis not in ('hutang','piutang') then raise exception 'Jenis harus hutang atau piutang'; end if;
  v_nama := regexp_replace(btrim(coalesce(p_nama, '')), '\s+', ' ', 'g');
  v_nama := regexp_replace(v_nama, '^(hutang|piutang)\s+', '', 'i');
  if v_nama = '' then raise exception 'Nama wajib diisi'; end if;
  if length(v_nama) > 60 then raise exception 'Nama terlalu panjang (maksimal 60 huruf)'; end if;
  if p_jenis = 'hutang' then v_nama := 'Hutang ' || v_nama; v_awal := '2-1'; v_min := 102; v_max := 199;
  else v_nama := 'Piutang ' || v_nama; v_awal := '1-7'; v_min := 701; v_max := 799; end if;
  perform pg_advisory_xact_lock(hashtext('keuangan.tambah_pihak'));
  select kode into v_kode from keuangan.akun where golongan = p_jenis and lower(nama) = lower(v_nama);
  if found then
    update keuangan.akun set aktif = true where kode = v_kode and not aktif;
    return v_kode;
  end if;
  select greatest(v_min - 1, coalesce(max(substr(kode, 3)::int), 0)) + 1 into v_no
    from keuangan.akun where kode ~ ('^' || v_awal || '[0-9][0-9]$');
  if v_no > v_max then raise exception 'Akun % sudah penuh', p_jenis; end if;
  v_kode := substr(v_awal, 1, 2) || v_no;
  if p_jenis = 'hutang' then
    insert into keuangan.akun (kode, nama, kelompok, golongan, saldo_normal) values (v_kode, v_nama, 'kewajiban', 'hutang', 'K');
  else
    insert into keuangan.akun (kode, nama, kelompok, golongan, saldo_normal) values (v_kode, v_nama, 'aset', 'piutang', 'D');
  end if;
  return v_kode;
end $$;

-- Mulai pakai aplikasi: saldo awal satu layar. Hanya admin utama, hanya sekali, hanya kalau buku masih kosong.
-- Tanggal mulai pembukuan = hari ini (WIB). p_kas = {"1-102": 10000000, ...} (hanya akun kas),
-- p_bon = [{"nama": "Ibu", "nilai": 2000000} atau {"akun": "1-314", "nilai": 2000000}].
-- Modal Kiai = jumlah semua saldo. Kirim ulang dengan id sama → {"status":"sudah_ada"}.
create or replace function keuangan.mulai_buku(p_id uuid, p_kas jsonb, p_bon jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_tgl   date := (now() at time zone 'Asia/Jakarta')::date;
  v_baris jsonb := '[]';
  v_total bigint := 0;
  v_x     record;
  v_n     bigint;
  v_kode  text;
  v_hasil jsonb;
begin
  if coalesce(keuangan.peran_saya(), '') <> 'admin' then
    raise exception 'Tidak punya izin: saldo awal hanya diisi admin utama';
  end if;
  if p_id is null then raise exception 'id wajib diisi'; end if;
  if exists (select 1 from keuangan.jurnal where id = p_id and jenis = 'saldo_awal') then
    return jsonb_build_object('id', p_id, 'status', 'sudah_ada',
      'tanggal', (select tanggal from keuangan.jurnal where id = p_id));
  end if;
  if exists (select 1 from keuangan.jurnal) then
    raise exception 'Saldo awal sudah pernah diisi / buku sudah berjalan';
  end if;
  if exists (select 1 from keuangan.hari_buku where status = 'ditutup') then
    raise exception 'Sudah ada hari yang ditutup; saldo awal tidak bisa diisi ulang';
  end if;
  if jsonb_typeof(coalesce(p_kas, '{}')) <> 'object' or jsonb_typeof(coalesce(p_bon, '[]')) <> 'array' then
    raise exception 'Format saldo awal salah';
  end if;

  for v_x in select key, value from jsonb_each(coalesce(p_kas, '{}')) loop
    if not exists (select 1 from keuangan.akun where kode = v_x.key and golongan = 'kas' and aktif) then
      raise exception 'Akun % bukan akun kas', v_x.key;
    end if;
    v_n := (v_x.value #>> '{}')::bigint;
    if v_n < 0 then raise exception 'Saldo tidak boleh minus'; end if;
    if v_n > 0 then
      v_baris := v_baris || jsonb_build_array(jsonb_build_object('akun', v_x.key, 'debit', v_n));
      v_total := v_total + v_n;
    end if;
  end loop;

  for v_x in select value as b from jsonb_array_elements(coalesce(p_bon, '[]')) loop
    v_n := coalesce((v_x.b->>'nilai')::bigint, 0);
    if v_n < 0 then raise exception 'Saldo bon tidak boleh minus'; end if;
    if v_n = 0 then continue; end if;
    if v_x.b ? 'akun' then
      v_kode := v_x.b->>'akun';
      if not exists (select 1 from keuangan.akun where kode = v_kode and golongan = 'bon' and aktif) then
        raise exception 'Akun % bukan akun bon', v_kode;
      end if;
    else
      v_kode := keuangan.tambah_bon(v_x.b->>'nama');
    end if;
    if v_baris @> jsonb_build_array(jsonb_build_object('akun', v_kode)) then
      raise exception 'Bon % diisi dua kali', (select nama from keuangan.akun where kode = v_kode);
    end if;
    v_baris := v_baris || jsonb_build_array(jsonb_build_object('akun', v_kode, 'debit', v_n));
    v_total := v_total + v_n;
  end loop;

  if v_total <= 0 then raise exception 'Isi minimal satu saldo'; end if;
  v_baris := v_baris || jsonb_build_array(jsonb_build_object('akun', '3-101', 'kredit', v_total));

  update keuangan.pengaturan set nilai = to_jsonb(v_tgl::text) where kunci = 'tanggal_mulai';
  update keuangan.pengaturan set nilai = 'null' where kunci = 'input_ulang_sampai' and nilai <> 'null';
  v_hasil := keuangan.catat(p_id, v_tgl, 'pagi', 'saldo_awal', 'Saldo awal mulai pakai aplikasi', v_baris, null);
  return v_hasil || jsonb_build_object('tanggal', v_tgl, 'modal', v_total);
end $$;

-- Ringkasan per hari untuk grafik: jualan per sektor, belanja barang, biaya toko (bersih, termasuk koreksi).
create or replace function keuangan.ringkasan_harian(p_dari date, p_sampai date)
returns table (tanggal date, parfum bigint, altul bigint, quran bigint, belanja bigint, biaya bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if coalesce(keuangan.peran_saya(), '') not in ('admin','cadangan','kiai') then
    raise exception 'Tidak punya izin';
  end if;
  if p_sampai - p_dari > 400 then raise exception 'Rentang maksimal 400 hari'; end if;
  return query
    select d::date,
      coalesce(sum(b.kredit - b.debit) filter (where a.golongan = 'penjualan' and a.sektor = 'parfum'), 0)::bigint,
      coalesce(sum(b.kredit - b.debit) filter (where a.golongan = 'penjualan' and a.sektor = 'altul'), 0)::bigint,
      coalesce(sum(b.kredit - b.debit) filter (where a.golongan = 'penjualan' and a.sektor = 'quran'), 0)::bigint,
      coalesce(sum(b.debit - b.kredit) filter (where a.golongan = 'persediaan' and j.jenis in ('belanja_barang','belanja_tempo','koreksi')), 0)::bigint,
      coalesce(sum(b.debit - b.kredit) filter (where a.kelompok = 'beban'), 0)::bigint
    from generate_series(p_dari::timestamp, p_sampai::timestamp, interval '1 day') d
    left join keuangan.jurnal j on j.tanggal = d::date and j.jenis <> 'saldo_awal'
    left join keuangan.jurnal_baris b on b.jurnal_id = j.id
    left join keuangan.akun a on a.kode = b.akun
    group by d order by d;
end $$;

-- ───────────────────────── Tampilan untuk aplikasi ─────────────────────────

create or replace view keuangan.v_saldo_akun with (security_invoker = true) as
select a.kode, a.nama, a.kelompok, a.golongan, a.sektor,
       coalesce(sum(case a.saldo_normal when 'D' then b.debit - b.kredit else b.kredit - b.debit end), 0)::bigint as saldo
from keuangan.akun a
left join keuangan.jurnal_baris b on b.akun = a.kode
group by a.kode;

create or replace view keuangan.v_buku_harian with (security_invoker = true) as
select j.tanggal, j.sesi, j.no, j.id as jurnal_id, j.jenis, js.nama as jenis_nama, j.keterangan,
       j.koreksi_dari, b.akun, a.nama as akun_nama, b.debit, b.kredit, j.dibuat_oleh, j.dibuat_pada
from keuangan.jurnal j
join keuangan.jenis js        on js.kode = j.jenis
join keuangan.jurnal_baris b  on b.jurnal_id = j.id
join keuangan.akun a          on a.kode = b.akun;

-- Kontrol: total debit seluruh buku harus sama dengan total kredit (selisih harus 0).
create or replace view keuangan.v_cek_buku with (security_invoker = true) as
select coalesce(sum(debit), 0)::bigint as total_debit,
       coalesce(sum(kredit), 0)::bigint as total_kredit,
       coalesce(sum(debit) - sum(kredit), 0)::bigint as selisih
from keuangan.jurnal_baris;

-- ───────────────────────── Nota hutang / piutang (pengganti app Tagihan) ─────────────────────────
-- Satu nota = satu jurnal (belanja_tempo / jual_tempo / hutang_awal / piutang_awal) ke akun pihak.
-- Cicilan = jurnal bayar_hutang / bayar_piutang yang dialokasikan ke nota (nota_bayar).
-- Sisa nota = nominal − cicilan. Nota & cicilan tidak bisa diubah/dihapus (salah → koreksi).

create table if not exists keuangan.nota (
  id          uuid primary key,
  jenis       text not null check (jenis in ('hutang','piutang')),
  akun        text not null references keuangan.akun(kode),
  no_nota     text not null check (length(btrim(no_nota)) between 1 and 60),
  tanggal     date not null,
  jatuh_tempo date check (jatuh_tempo is null or jatuh_tempo >= tanggal),
  nominal     bigint not null check (nominal > 0),
  rincian     jsonb not null default '[]'::jsonb check (jsonb_typeof(rincian) = 'array'),
  catatan     text check (catatan is null or length(catatan) <= 300),
  sumber      text not null default 'manual' check (length(sumber) <= 80),
  jurnal_id   uuid not null unique references keuangan.jurnal(id),
  dibuat_oleh uuid default auth.uid(),
  dibuat_pada timestamptz not null default now()
);
create index if not exists nota_akun on keuangan.nota (akun, tanggal);
create unique index if not exists nota_sumber on keuangan.nota (sumber) where sumber <> 'manual';

create table if not exists keuangan.nota_bayar (
  nota_id     uuid not null references keuangan.nota(id),
  jurnal_id   uuid not null references keuangan.jurnal(id),
  jumlah      bigint not null check (jumlah > 0),
  dibuat_pada timestamptz not null default now(),
  primary key (nota_id, jurnal_id)
);

drop trigger if exists tolak_ubah on keuangan.nota;
create trigger tolak_ubah before update or delete on keuangan.nota
  for each row execute function keuangan.tolak_ubah();
drop trigger if exists tolak_ubah on keuangan.nota_bayar;
create trigger tolak_ubah before update or delete on keuangan.nota_bayar
  for each row execute function keuangan.tolak_ubah();

-- Catat nota baru. p_jenis_jurnal: belanja_tempo | jual_tempo | hutang_awal | piutang_awal.
-- p_lawan: akun persediaan (belanja_tempo) / penjualan (jual_tempo); diabaikan untuk *_awal (pakai Modal Kiai 3-101).
-- p_rincian: [{"nama":"Botol 30ml","qty":10,"harga":2500}] — boleh kosong. Kirim ulang id sama → sudah_ada.
create or replace function keuangan.catat_nota(
  p_id uuid, p_jurnal_id uuid, p_tanggal date, p_sesi text, p_jenis_jurnal text,
  p_akun text, p_lawan text, p_no_nota text, p_jatuh_tempo date, p_nominal bigint,
  p_rincian jsonb default '[]'::jsonb, p_catatan text default null, p_sumber text default 'manual'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_akun keuangan.akun; v_jenis text; v_baris jsonb; v_r jsonb; v_ada keuangan.nota; v_ket text;
begin
  perform keuangan.wajib_admin();
  if p_id is null or p_jurnal_id is null then raise exception 'id wajib diisi'; end if;

  select * into v_ada from keuangan.nota where id = p_id;
  if found then
    if v_ada.jurnal_id = p_jurnal_id and v_ada.nominal = p_nominal and v_ada.akun = p_akun then
      return jsonb_build_object('id', p_id, 'status', 'sudah_ada');
    end if;
    raise exception 'id nota % sudah dipakai nota lain', p_id;
  end if;
  if coalesce(p_sumber, 'manual') <> 'manual' and exists (select 1 from keuangan.nota where sumber = p_sumber) then
    raise exception 'Nota dari % sudah pernah dicatat', p_sumber;
  end if;

  select * into v_akun from keuangan.akun where kode = p_akun;
  if not found or v_akun.golongan not in ('hutang','piutang') then raise exception 'Pilih supplier / pelanggan'; end if;
  if p_akun in ('2-101','1-301') then raise exception 'Pilih nama supplier / pelanggan, bukan akun umum'; end if;
  v_jenis := v_akun.golongan;
  if coalesce(btrim(p_no_nota), '') = '' then raise exception 'No. nota wajib diisi'; end if;
  if p_nominal is null or p_nominal <= 0 then raise exception 'Nominal harus lebih dari 0'; end if;
  if p_jatuh_tempo < p_tanggal then raise exception 'Jatuh tempo tidak boleh sebelum tanggal nota'; end if;

  -- Rincian: kalau diisi, totalnya harus sama dengan nominal
  if p_rincian is null or jsonb_typeof(p_rincian) <> 'array' then raise exception 'Rincian harus berupa daftar'; end if;
  if jsonb_array_length(p_rincian) > 200 then raise exception 'Rincian terlalu banyak (maks. 200 baris)'; end if;
  for v_r in select * from jsonb_array_elements(p_rincian) loop
    if coalesce(btrim(v_r->>'nama'), '') = '' or coalesce((v_r->>'qty')::numeric, 0) <= 0 or coalesce((v_r->>'harga')::numeric, -1) < 0 then
      raise exception 'Rincian barang tidak lengkap (nama, jumlah, harga)';
    end if;
  end loop;
  if jsonb_array_length(p_rincian) > 0 and
     (select round(sum((x->>'qty')::numeric * (x->>'harga')::numeric)) from jsonb_array_elements(p_rincian) x) <> p_nominal then
    raise exception 'Total rincian tidak sama dengan nominal nota';
  end if;

  v_ket := 'Nota ' || btrim(p_no_nota) || coalesce(' · ' || nullif(btrim(p_catatan), ''), '');
  if p_jenis_jurnal = 'belanja_tempo' and v_jenis = 'hutang' then
    v_baris := jsonb_build_array(jsonb_build_object('akun', p_lawan, 'debit', p_nominal), jsonb_build_object('akun', p_akun, 'kredit', p_nominal));
  elsif p_jenis_jurnal = 'hutang_awal' and v_jenis = 'hutang' then
    v_baris := jsonb_build_array(jsonb_build_object('akun', '3-101', 'debit', p_nominal), jsonb_build_object('akun', p_akun, 'kredit', p_nominal));
  elsif p_jenis_jurnal = 'jual_tempo' and v_jenis = 'piutang' then
    v_baris := jsonb_build_array(jsonb_build_object('akun', p_akun, 'debit', p_nominal), jsonb_build_object('akun', p_lawan, 'kredit', p_nominal));
  elsif p_jenis_jurnal = 'piutang_awal' and v_jenis = 'piutang' then
    v_baris := jsonb_build_array(jsonb_build_object('akun', p_akun, 'debit', p_nominal), jsonb_build_object('akun', '3-101', 'kredit', p_nominal));
  else
    raise exception 'Jenis % tidak cocok untuk %', p_jenis_jurnal, v_akun.nama;
  end if;

  perform keuangan.catat(p_jurnal_id, p_tanggal, p_sesi, p_jenis_jurnal, v_ket, v_baris, null);
  insert into keuangan.nota (id, jenis, akun, no_nota, tanggal, jatuh_tempo, nominal, rincian, catatan, sumber, jurnal_id)
  values (p_id, v_jenis, p_akun, btrim(p_no_nota), p_tanggal, p_jatuh_tempo, p_nominal, p_rincian,
          nullif(btrim(p_catatan), ''), coalesce(nullif(btrim(p_sumber), ''), 'manual'), p_jurnal_id);
  return jsonb_build_object('id', p_id, 'status', 'ok');
end $$;

-- Bayar (cicil) satu atau beberapa nota milik satu pihak sekaligus.
-- p_alokasi: [{"nota":"<uuid>","jumlah":500000}, ...]; p_kas: akun kas/bank yang dipakai.
create or replace function keuangan.bayar_nota(
  p_jurnal_id uuid, p_tanggal date, p_sesi text, p_kas text, p_alokasi jsonb, p_keterangan text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_a jsonb; v_nota keuangan.nota; v_akun text; v_jenis text; v_tot bigint := 0; v_sisa bigint; v_n bigint; v_no text := '';
begin
  perform keuangan.wajib_admin();
  if p_jurnal_id is null then raise exception 'id wajib diisi'; end if;
  if exists (select 1 from keuangan.nota_bayar where jurnal_id = p_jurnal_id) then
    return jsonb_build_object('id', p_jurnal_id, 'status', 'sudah_ada');
  end if;
  if p_alokasi is null or jsonb_typeof(p_alokasi) <> 'array' or jsonb_array_length(p_alokasi) = 0 then
    raise exception 'Pilih nota yang dibayar';
  end if;
  if (select golongan from keuangan.akun where kode = p_kas) is distinct from 'kas' then raise exception 'Pilih dibayar dari / masuk ke kas mana'; end if;

  for v_a in select * from jsonb_array_elements(p_alokasi) loop
    select * into v_nota from keuangan.nota where id = (v_a->>'nota')::uuid for update;
    if not found then raise exception 'Nota tidak ditemukan'; end if;
    if v_akun is null then v_akun := v_nota.akun; v_jenis := v_nota.jenis;
    elsif v_akun <> v_nota.akun then raise exception 'Satu pembayaran hanya untuk satu supplier / pelanggan'; end if;
    v_n := (v_a->>'jumlah')::bigint;
    if v_n is null or v_n <= 0 then raise exception 'Jumlah bayar harus lebih dari 0'; end if;
    v_sisa := v_nota.nominal - coalesce((select sum(jumlah) from keuangan.nota_bayar where nota_id = v_nota.id), 0);
    if v_n > v_sisa then raise exception 'Bayar nota % melebihi sisanya (%)', v_nota.no_nota, v_sisa; end if;
    v_tot := v_tot + v_n;
    v_no := v_no || case when v_no = '' then '' else ', ' end || v_nota.no_nota;
  end loop;

  perform keuangan.catat(p_jurnal_id, p_tanggal, p_sesi,
    case v_jenis when 'hutang' then 'bayar_hutang' else 'bayar_piutang' end,
    'Bayar nota ' || v_no || coalesce(' · ' || nullif(btrim(p_keterangan), ''), ''),
    case v_jenis when 'hutang'
      then jsonb_build_array(jsonb_build_object('akun', v_akun, 'debit', v_tot), jsonb_build_object('akun', p_kas, 'kredit', v_tot))
      else jsonb_build_array(jsonb_build_object('akun', p_kas, 'debit', v_tot), jsonb_build_object('akun', v_akun, 'kredit', v_tot)) end,
    null);
  insert into keuangan.nota_bayar (nota_id, jurnal_id, jumlah)
  select (x->>'nota')::uuid, p_jurnal_id, (x->>'jumlah')::bigint from jsonb_array_elements(p_alokasi) x;
  return jsonb_build_object('id', p_jurnal_id, 'status', 'ok', 'total', v_tot);
end $$;

-- Daftar nota + terbayar + sisa + status jatuh tempo (WIB).
create or replace view keuangan.v_nota with (security_invoker = true) as
select n.id, n.jenis, n.akun, a.nama as pihak, n.no_nota, n.tanggal, n.jatuh_tempo, n.nominal, n.rincian, n.catatan, n.sumber, n.jurnal_id,
       coalesce(b.terbayar, 0)::bigint as terbayar,
       (n.nominal - coalesce(b.terbayar, 0))::bigint as sisa,
       coalesce(b.cicilan, '[]'::jsonb) as cicilan,
       case when n.nominal - coalesce(b.terbayar, 0) <= 0 then 'lunas'
            when n.jatuh_tempo is null then 'belum_lunas'
            when n.jatuh_tempo < (now() at time zone 'Asia/Jakarta')::date then 'terlambat'
            when n.jatuh_tempo <= (now() at time zone 'Asia/Jakarta')::date + 7 then 'segera'
            else 'belum_lunas' end as status
from keuangan.nota n
join keuangan.akun a on a.kode = n.akun
left join lateral (
  select sum(nb.jumlah) as terbayar,
         jsonb_agg(jsonb_build_object('tanggal', j.tanggal, 'no', j.no, 'jumlah', nb.jumlah) order by j.tanggal, j.no) as cicilan
  from keuangan.nota_bayar nb join keuangan.jurnal j on j.id = nb.jurnal_id
  where nb.nota_id = n.id) b on true;

-- ───────────────────────── Hak akses (RLS) ─────────────────────────

do $$
declare t text;
begin
  foreach t in array array['pengguna','pengaturan','akun','jenis','hari_buku','jurnal','jurnal_baris','rekonsiliasi_kas','audit_log','nota','nota_bayar'] loop
    execute format('alter table keuangan.%I enable row level security', t);
    execute format('drop policy if exists baca on keuangan.%I', t);
    if t = 'pengguna' then
      execute 'create policy baca on keuangan.pengguna for select to authenticated
               using (user_id = auth.uid() or keuangan.peran_saya() in (''admin'',''cadangan'',''kiai''))';
    else
      execute format('create policy baca on keuangan.%I for select to authenticated
                      using (keuangan.peran_saya() in (''admin'',''cadangan'',''kiai''))', t);
    end if;
  end loop;
end $$;

revoke all on all tables    in schema keuangan from public, anon, authenticated;
revoke all on all functions in schema keuangan from public, anon, authenticated;
grant usage  on schema keuangan to authenticated;
grant select on all tables in schema keuangan to authenticated;   -- isi disaring RLS
grant execute on function keuangan.peran_saya()                                         to authenticated;
grant execute on function keuangan.catat(uuid, date, text, text, text, jsonb, uuid)      to authenticated;
grant execute on function keuangan.hitung_kas(uuid, date, text, text, bigint, text)     to authenticated;
grant execute on function keuangan.tutup_hari(date)                                     to authenticated;
grant execute on function keuangan.saldo_per(date, text)                               to authenticated;
grant execute on function keuangan.tutup_khusus(date, text, text)                      to authenticated;
grant execute on function keuangan.mutasi_periode(date, date)                          to authenticated;
grant execute on function keuangan.atur_margin(numeric, numeric, numeric)              to authenticated;
grant execute on function keuangan.atur_toko(jsonb)                                    to authenticated;
grant execute on function keuangan.tambah_bon(text)                                    to authenticated;
grant execute on function keuangan.tambah_pihak(text, text)                            to authenticated;
grant execute on function keuangan.catat_nota(uuid, uuid, date, text, text, text, text, text, date, bigint, jsonb, text, text) to authenticated;
grant execute on function keuangan.bayar_nota(uuid, date, text, text, jsonb, text)     to authenticated;
grant execute on function keuangan.mulai_buku(uuid, jsonb, jsonb)                      to authenticated;
grant execute on function keuangan.ringkasan_harian(date, date)                         to authenticated;
