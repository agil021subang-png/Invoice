#!/usr/bin/env python3
"""Peniru kecil Supabase (auth + PostgREST) di atas Postgres lokal — HANYA untuk uji layar kas/.
Login: password apa saja kecuali 'salah'. Token = id user. Semua query jalan sebagai peran
`authenticated` dengan request.jwt.claim.sub = id user, jadi RLS & izin SQL asli ikut teruji.

Pakai: python3 tests/api-tiruan.py <port> <psql-args...>
"""
import json, os, re, subprocess, sys, urllib.parse
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

PORT = int(sys.argv[1])
PSQL = ['psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1'] + sys.argv[2:]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IDENT = re.compile(r'^[a-z_][a-z0-9_]*$')


def lit(v):
    if v is None:
        return 'NULL'
    if isinstance(v, bool):
        return 'true' if v else 'false'
    if isinstance(v, (int, float)):
        return repr(v)
    if isinstance(v, (dict, list)):
        v = json.dumps(v)
    return "'" + str(v).replace("'", "''") + "'"


def ident(s):
    if not IDENT.match(s):
        raise ValueError('nama tidak sah: ' + s)
    return '"' + s + '"'


def sql(q, uid=None):
    pre = ''
    if uid:
        pre = "begin; set local role authenticated; select set_config('request.jwt.claim.sub', %s, true);\n" % lit(uid)
    p = subprocess.run(PSQL, input=pre + q + (';\ncommit;' if uid else ';'), capture_output=True, text=True)
    if p.returncode != 0:
        m = re.search(r'ERROR:\s+(.*)', p.stderr)
        raise RuntimeError(m.group(1) if m else p.stderr.strip())
    lines = [l for l in p.stdout.splitlines() if l.strip()]
    return lines[-1] if lines else ''


OPS = {'eq': '=', 'neq': '<>', 'gt': '>', 'gte': '>=', 'lt': '<', 'lte': '<='}


class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_message(self, *a):
        pass

    def kirim(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def uid(self):
        a = self.headers.get('Authorization', '')
        return a[7:] if a.startswith('Bearer ') else None

    def galat(self, e):
        m = str(e)
        self.kirim(403 if 'permission denied' in m else 400, {'message': m, 'code': 'P0001'})

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        if not u.path.startswith('/rest/v1/'):
            return super().do_GET()
        try:
            rel = ident(u.path[len('/rest/v1/'):])
            q = urllib.parse.parse_qsl(u.query, keep_blank_values=True)
            cols, where, order, limit = '*', [], '', ''
            for k, v in q:
                if k == 'select':
                    cols = '*' if v == '*' else ','.join(ident(c) for c in v.split(','))
                elif k == 'order':
                    order = ' order by ' + ','.join(ident(p.split('.')[0]) + (' desc' if p.endswith('.desc') else ' asc') for p in v.split(','))
                elif k == 'limit':
                    limit = ' limit %d' % int(v) + limit
                elif k == 'offset':
                    limit = limit + ' offset %d' % int(v)
                else:
                    op, val = v.split('.', 1)
                    where.append('%s %s %s' % (ident(k), OPS[op], lit(val)))
            w = (' where ' + ' and '.join(where)) if where else ''
            r = sql("select coalesce(json_agg(t), '[]')::jsonb::text from (select %s from keuangan.%s%s%s%s) t" % (cols, rel, w, order, limit), self.uid())
            self.kirim(200, json.loads(r))
        except Exception as e:
            self.galat(e)

    def do_POST(self):
        u = urllib.parse.urlsplit(self.path)
        n = int(self.headers.get('Content-Length') or 0)
        body = json.loads(self.rfile.read(n) or b'{}')
        try:
            if u.path == '/auth/v1/token':
                gt = dict(urllib.parse.parse_qsl(u.query)).get('grant_type')
                if gt == 'password':
                    if body.get('password') == 'salah':
                        return self.kirim(400, {'error_description': 'Invalid login credentials'})
                    uid = sql('select id from auth.users where email = %s' % lit(body.get('email')))
                    if not uid:
                        return self.kirim(400, {'error_description': 'Invalid login credentials'})
                else:
                    uid = body.get('refresh_token', '')[2:]
                return self.kirim(200, {'access_token': uid, 'refresh_token': 'r:' + uid, 'expires_in': 3600, 'user': {'id': uid}})
            if u.path.startswith('/rest/v1/rpc/'):
                fn = ident(u.path[len('/rest/v1/rpc/'):])
                args = ', '.join('%s => %s' % (ident(k), lit(v)) for k, v in body.items())
                st = sql("select proretset from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'keuangan' and proname = %s" % lit(fn[1:-1]))
                if st == 't':
                    r = sql("select coalesce(json_agg(t), '[]')::jsonb::text from keuangan.%s(%s) t" % (fn, args), self.uid())
                else:
                    r = sql('select to_jsonb(keuangan.%s(%s))::text' % (fn, args), self.uid())
                return self.kirim(200, json.loads(r) if r else None)
            self.kirim(404, {'message': 'tidak ada'})
        except Exception as e:
            self.galat(e)


ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
