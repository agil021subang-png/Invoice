#!/usr/bin/env bash
# Uji keuangan-tahap1.sql di Postgres lokal kosong (bukan Supabase asli).
# Pakai: PGHOST=... PGPORT=... tests/jalankan.sh   (butuh psql & server Postgres 15+)
set -euo pipefail
cd "$(dirname "$0")/.."
DB=keuangan_uji_$$
createdb "$DB"
trap 'dropdb --if-exists "$DB"' EXIT
q() { psql -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
q -f tests/supabase-tiruan.sql
q -f keuangan-tahap1.sql
q -f keuangan-tahap1.sql          # dijalankan ulang harus aman
q -f tests/keuangan-tahap1.test.sql
# Database kedua: saldo awal satu layar di buku yang masih kosong
dropdb --if-exists "$DB"; createdb "$DB"
q -f tests/supabase-tiruan.sql
q -f keuangan-tahap1.sql
q -f tests/mulai-buku.test.sql
