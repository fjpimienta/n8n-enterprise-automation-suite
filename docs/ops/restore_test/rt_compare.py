#!/usr/bin/env python3
"""Helper of restore_test.sh: builds the (SELECT-only) fingerprint SQL and classifies the differences between the restored backup and production.

Subcommands (all output goes to stdout; nothing here talks to a database):
  probe-sql                       SQL that lists the columns of the compared tables
  schema-sql                      SQL that lists the schema catalog (tables, columns, indexes, triggers, functions, constraints, views)
  data-sql  --side-cols F --common F --company N --cutoff TS [--bounds F]
                                  SQL with per-row hashes of the historical rows, totals and the post-backup audit evidence
  compare   --restored F --prod F --cutoff TS --company N [--limit 15]
                                  classification report; exit 0 = no SUSPICIOUS item, 1 = at least one

Every SQL starts with BEGIN READ ONLY and ends with ROLLBACK. Only hashes, ids, counts and object names leave the database, never row contents.
"""
import argparse, hashlib, re, sys
from collections import defaultdict

TABLES = ['hotel_bookings', 'hotel_booking_payments', 'hotel_expenses', 'hotel_guests', 'hotel_audit_log', 'crud_models']
# Immutable by design: any change of a historical row is suspicious whatever the audit says.
APPEND_ONLY = {'hotel_booking_payments', 'hotel_audit_log'}
# Mutable rows that have an audit trigger (H013): a change after the backup must have an UPDATE entry in hotel_audit_log.
AUDITED = {'hotel_bookings', 'hotel_expenses'}
IDENT = re.compile(r'^[a-z_][a-z0-9_]*$')
TS = re.compile(r'^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|\+00(:00)?)?$')

HEAD = "BEGIN READ ONLY;\nSET LOCAL TIME ZONE 'UTC';\nSET LOCAL statement_timeout = '300s';\nSET LOCAL lock_timeout = '3s';\n"
TAIL = "ROLLBACK;\n"
IN_TABLES = ", ".join(f"'{t}'" for t in TABLES)


def read_cols(path):
    cols = defaultdict(list)
    for line in open(path, encoding='utf-8'):
        p = line.rstrip('\n').split('|')
        if len(p) >= 3 and p[0] == 'COL':
            cols[p[1]].append(p[2])
    return cols


def probe_sql():
    return (HEAD + "SELECT 'VERSION|' || version();\nSELECT 'COL|' || table_name || '|' || column_name FROM information_schema.columns "
            f"WHERE table_schema = 'public' AND table_name IN ({IN_TABLES}) ORDER BY table_name, ordinal_position;\n" + TAIL)


def schema_sql():
    pub = "n.nspname = 'public'"
    ws = "regexp_replace({0}, '\\s+', ' ', 'g')"
    return HEAD + f"""
SELECT 'SCHEMA|table|' || c.relname || '|' FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE {pub} AND c.relkind IN ('r', 'p');
SELECT 'SCHEMA|view|' || c.relname || '|' || {ws.format("pg_get_viewdef(c.oid)")} FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE {pub} AND c.relkind IN ('v', 'm');
SELECT 'SCHEMA|column|' || c.relname || '.' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull::text || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
 WHERE {pub} AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped;
SELECT 'SCHEMA|index|' || indexname || '|' || {ws.format("indexdef")} FROM pg_indexes WHERE schemaname = 'public';
SELECT 'SCHEMA|constraint|' || c.conrelid::regclass::text || '.' || c.conname || '|' || {ws.format("pg_get_constraintdef(c.oid)")} FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE {pub};
SELECT 'SCHEMA|trigger|' || c.relname || '.' || t.tgname || '|' || {ws.format("pg_get_triggerdef(t.oid)")} FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE {pub} AND NOT t.tgisinternal;
SELECT 'SCHEMA|function|' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')|' || md5(pg_get_functiondef(p.oid))
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE {pub} AND p.prokind IN ('f', 'p') AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e');
""" + TAIL


# Kinds whose definition is text deparsed by PostgreSQL: pg_dump/pg_restore re-parses it, so the same object can print differently.
# They are compared by (kind, key) first and by a normalized definition second.
DEPARSED = {'constraint', 'trigger', 'view', 'index', 'column'}
TEXT_TYPES = r'(?:text|character varying(?:\(\d+\))?|varchar(?:\(\d+\))?|bpchar|character(?:\(\d+\))?)'


def normalize_def(text):
    """Removes only deparse noise: whitespace, case, casts to text types and grouping parentheses ((x), ((ARRAY[...])::text[])).
    Parentheses of function calls and of CHECK/ANY(...) are kept. Operators, values, names and the order of the tokens are kept,
    so a changed literal, column or operator still shows as a difference (a regrouped AND/OR with the same token order does not)."""
    t = re.sub(r'\s+', ' ', text.strip().lower())
    t = re.sub(r'::' + TEXT_TYPES + r'(?:\[\])?', '', t)
    t = re.sub(r'\s*([(),\[\]])\s*', r'\1', t)
    out, stack = [], []
    for i, ch in enumerate(t):
        if ch == '(':
            prev = t[i - 1] if i else ''
            is_call = bool(prev) and (prev.isalnum() or prev in '_"')
            stack.append(is_call)
            if is_call: out.append(ch)
        elif ch == ')':
            if stack and stack.pop(): out.append(ch)
        else:
            out.append(ch)
    return re.sub(r'\s+', '', ''.join(out))


def data_sql(side_cols, common, company, cutoff, bounds):
    if not TS.match(cutoff):
        sys.exit(f"bad cutoff: {cutoff}")
    company = int(company)
    out = [HEAD]
    for t in TABLES:
        cols = side_cols.get(t, [])
        if not cols:
            out.append(f"-- {t}: not present on this side\n")
            continue
        if 'id' not in cols:
            out.append(f"-- {t}: no id column, skipped\n")
            continue
        keep = [c for c in cols if c in common.get(t, [])]
        extras = [c for c in cols if c not in keep]
        for c in cols:
            if not IDENT.match(c):
                sys.exit(f"unexpected column name {c!r} in {t}")
        row = "to_jsonb(x)" + (" - ARRAY[" + ", ".join(f"'{c}'" for c in extras) + "]::text[]" if extras else "")
        scope = [f"id_company = {company}"] if 'id_company' in cols else []
        hist = list(scope)
        if 'created_at' in cols:
            hist.append(f"created_at < '{cutoff}'::timestamptz")
        elif bounds and t in bounds:
            hist.append(f"id <= {int(bounds[t])}")
        w_hist = (" WHERE " + " AND ".join(hist)) if hist else ""
        w_scope = (" WHERE " + " AND ".join(scope)) if scope else ""
        maxc = "coalesce(max(created_at)::text, '')" if 'created_at' in cols else "''"
        out.append(f"-- {t}\n")
        out.append(f"SELECT 'HIST|{t}|' || count(*) || '|' || coalesce(md5(string_agg(id::text || ':' || h, ',' ORDER BY id)), '') "
                   f"FROM (SELECT id, md5(({row})::text) AS h FROM {t} x{w_hist}) s;\n")
        out.append(f"SELECT 'ROW|{t}|' || id || '|' || md5(({row})::text) FROM {t} x{w_hist} ORDER BY id;\n")
        out.append(f"SELECT 'TOTAL|{t}|' || count(*) || '|' || coalesce(max(id)::text, '') || '|' || {maxc} FROM {t} x{w_scope};\n")
    acols = side_cols.get('hotel_audit_log', [])
    if {'table_name', 'record_id', 'action', 'occurred_at', 'id_company'} <= set(acols):
        out.append("-- audit evidence of changes made after the cutoff (read on production; empty on the restore)\n")
        out.append(f"SELECT DISTINCT 'AUD|' || table_name || '|' || record_id || '|' || action FROM hotel_audit_log "
                   f"WHERE id_company = {company} AND occurred_at >= '{cutoff}'::timestamptz AND table_name IN ('hotel_bookings', 'hotel_expenses', 'hotel_booking_payments');\n")
    out.append(TAIL)
    return "".join(out)


def parse(path):
    d = {'SCHEMA': defaultdict(dict), 'ROW': defaultdict(dict), 'HIST': {}, 'TOTAL': {}, 'AUD': set()}
    for raw in open(path, encoding='utf-8', errors='replace'):
        line = raw.rstrip('\n')
        p = line.split('|')
        if p[0] == 'SCHEMA' and len(p) >= 4:
            d['SCHEMA'][p[1]][p[2]] = '|'.join(p[3:])
        elif p[0] == 'ROW' and len(p) == 4:
            d['ROW'][p[1]][p[2]] = p[3]
        elif p[0] == 'HIST' and len(p) == 4:
            d['HIST'][p[1]] = (int(p[2]), p[3])
        elif p[0] == 'TOTAL' and len(p) == 5:
            d['TOTAL'][p[1]] = (int(p[2]), p[3], p[4])
        elif p[0] == 'AUD' and len(p) == 4:
            d['AUD'].add((p[1], p[2], p[3]))
    return d


def md5_of(lines):
    return hashlib.md5("\n".join(sorted(lines)).encode()).hexdigest()


def compare(restored, prod, cutoff, company, limit):
    r, p = parse(restored), parse(prod)
    items = []  # (level, text)
    add = lambda level, text: items.append((level, text))
    sample = lambda ids: ", ".join(sorted(ids, key=lambda s: (len(s), s))[:limit]) + (" ..." if len(ids) > limit else "")

    print("== (a) schema fingerprint (public schema, company-independent; names exact, definitions normalized)")
    kinds = sorted(set(r['SCHEMA']) | set(p['SCHEMA']))
    fp = lambda dd, norm: md5_of([f"{k}|{kk}|{normalize_def(v) if norm and k in DEPARSED else v}" for k, m in dd['SCHEMA'].items() for kk, v in m.items()])
    for k in kinds:
        a, b = r['SCHEMA'].get(k, {}), p['SCHEMA'].get(k, {})
        only_r, only_p = set(a) - set(b), set(b) - set(a)
        both = set(a) & set(b)
        raw_diff = {x for x in both if a[x] != b[x]}
        real = {x for x in raw_diff if normalize_def(a[x]) != normalize_def(b[x])} if k in DEPARSED else raw_diff
        deparse_only = raw_diff - real
        status = 'OK' if not (only_r or only_p or raw_diff) else ('DIFFERENT' if (only_r or only_p or real) else 'OK (deparse-only differences)')
        print(f"  {k:<11} restored {len(a):>4}   prod {len(b):>4}   same name+definition {len(both) - len(raw_diff):>4}   deparse-only {len(deparse_only):>3}   changed {len(real):>3}   only restore {len(only_r):>3}   only prod {len(only_p):>3}   {status}")
        for x in sorted(only_r)[:limit]:
            add('SUSPICIOUS', f"schema {k} exists in the restore but NOT in production (dropped since the backup): {x}")
        for x in sorted(only_p)[:limit]:
            add('REVIEW', f"schema {k} exists only in production (added after the backup, e.g. a migration): {x}")
        for x in sorted(real)[:limit]:
            add('SUSPICIOUS', f"schema {k} {x} has a DIFFERENT definition (not just deparse formatting). restore: {a[x][:170]} || prod: {b[x][:170]}")
        if deparse_only:
            add('EXPECTED', f"schema {k}: {len(deparse_only)} definition(s) print differently but are equivalent after normalization (pg_restore re-parse): {', '.join(sorted(deparse_only)[:5])}{' ...' if len(deparse_only) > 5 else ''}")
        for lbl, n in (('SUSPICIOUS', len(only_r) - limit), ('REVIEW', len(only_p) - limit), ('SUSPICIOUS', len(real) - limit)):
            if n > 0: add(lbl, f"schema {k}: {n} more differences not listed")
    print(f"  overall raw        restored {fp(r, False)}   prod {fp(p, False)}   {'IDENTICAL' if fp(r, False) == fp(p, False) else 'DIFFERENT'}")
    print(f"  overall normalized restored {fp(r, True)}   prod {fp(p, True)}   {'IDENTICAL' if fp(r, True) == fp(p, True) else 'DIFFERENT'}")

    print(f"\n== (b) historical rows (company {company}, created_at < {cutoff}; tables without created_at: id <= restored max id)")
    print(f"  {'table':<24} {'restored':>9} {'prod':>9} {'identical':>10} {'changed':>8} {'only restore':>13} {'only prod':>10}")
    for t in TABLES:
        rr, pp = r['ROW'].get(t, {}), p['ROW'].get(t, {})
        if t not in r['HIST'] or t not in p['HIST']:
            add('REVIEW', f"{t}: not compared (missing on {'restore' if t not in r['HIST'] else 'production'})")
            continue
        both = set(rr) & set(pp)
        changed = {i for i in both if rr[i] != pp[i]}
        only_r, only_p = set(rr) - set(pp), set(pp) - set(rr)
        print(f"  {t:<24} {len(rr):>9} {len(pp):>9} {len(both) - len(changed):>10} {len(changed):>8} {len(only_r):>13} {len(only_p):>10}")
        if changed:
            if t in APPEND_ONLY:
                add('SUSPICIOUS', f"{t}: {len(changed)} historical row(s) CHANGED but this table is append-only: ids {sample(changed)}")
            elif t in AUDITED:
                with_aud = {i for i in changed if (t, i, 'UPDATE') in p['AUD']}
                without = changed - with_aud
                if with_aud: add('EXPECTED', f"{t}: {len(with_aud)} historical row(s) changed after the backup, each with an UPDATE entry in hotel_audit_log: ids {sample(with_aud)}")
                if without: add('SUSPICIOUS', f"{t}: {len(without)} historical row(s) changed with NO audit entry after the backup: ids {sample(without)}")
            else:
                add('REVIEW', f"{t}: {len(changed)} historical row(s) differ and the table has no audit trigger, so the change can not be proven legitimate: ids {sample(changed)}")
        if only_r:
            gone = {i for i in only_r if (t, i, 'DELETE') in p['AUD']}
            rest = only_r - gone
            if gone: add('EXPECTED', f"{t}: {len(gone)} row(s) deleted after the backup with a DELETE audit entry: ids {sample(gone)}")
            if rest: add('SUSPICIOUS', f"{t}: {len(rest)} historical row(s) are in the backup but MISSING in production: ids {sample(rest)}")
        if only_p:
            add('SUSPICIOUS', f"{t}: {len(only_p)} row(s) older than the backup exist in production but are MISSING from the backup: ids {sample(only_p)}")

    print(f"\n== (c) totals, max id and last created_at (company {company})")
    print(f"  {'table':<24} {'rows restore':>12} {'rows prod':>10} {'max id restore':>15} {'max id prod':>12}   last created_at restore -> prod")
    for t in TABLES:
        if t not in r['TOTAL'] or t not in p['TOTAL']:
            continue
        (cr, mr, lr), (cp, mp, lp) = r['TOTAL'][t], p['TOTAL'][t]
        print(f"  {t:<24} {cr:>12} {cp:>10} {mr:>15} {mp:>12}   {lr or '-'} -> {lp or '-'}")
        if mr and mp and int(mr) > int(mp):
            add('SUSPICIOUS', f"{t}: restore max id {mr} is HIGHER than production {mp} (rows removed or sequence rolled back)")
        if lr and lp and lr > lp:
            add('SUSPICIOUS', f"{t}: restore last created_at {lr} is LATER than production {lp}")
        if cp < cr:
            add('REVIEW', f"{t}: production has FEWER rows ({cp}) than the backup ({cr}); see the missing-row items above")
        elif cp > cr:
            add('EXPECTED', f"{t}: {cp - cr} more row(s) in production than in the backup (created after it)")
        if mr and mp and int(mp) > int(mr):
            add('EXPECTED', f"{t}: production max id {mp} > backup max id {mr} (new rows after the backup)")

    print("\n== classification")
    order = {'SUSPICIOUS': 0, 'REVIEW': 1, 'EXPECTED': 2}
    for level, text in sorted(items, key=lambda x: order[x[0]]):
        print(f"  [{level}] {text}")
    n = {k: sum(1 for l, _ in items if l == k) for k in order}
    print(f"\n  SUSPICIOUS {n['SUSPICIOUS']}   REVIEW {n['REVIEW']}   EXPECTED {n['EXPECTED']}")
    return 1 if n['SUSPICIOUS'] else 0


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('probe-sql'); sub.add_parser('schema-sql')
    d = sub.add_parser('data-sql'); d.add_argument('--side-cols', required=True); d.add_argument('--common', required=True)
    d.add_argument('--company', required=True); d.add_argument('--cutoff', required=True); d.add_argument('--bounds')
    c = sub.add_parser('compare'); c.add_argument('--restored', required=True); c.add_argument('--prod', required=True)
    c.add_argument('--cutoff', required=True); c.add_argument('--company', required=True); c.add_argument('--limit', type=int, default=15)
    sub.add_parser('common-cols').add_argument('files', nargs=2)
    sub.add_parser('bounds').add_argument('file')
    a = ap.parse_args()
    if a.cmd == 'probe-sql': print(probe_sql(), end='')
    elif a.cmd == 'schema-sql': print(schema_sql(), end='')
    elif a.cmd == 'common-cols':
        x, y = read_cols(a.files[0]), read_cols(a.files[1])
        for t in TABLES:
            for col in x.get(t, []):
                if col in y.get(t, []): print(f"COL|{t}|{col}")
    elif a.cmd == 'bounds':  # max id per table of the restore, to bound the tables without created_at on the production side
        for line in open(a.file, encoding='utf-8'):
            q = line.rstrip('\n').split('|')
            if q[0] == 'TOTAL' and len(q) == 5 and q[3]: print(f"{q[1]}={q[3]}")
    elif a.cmd == 'data-sql':
        bounds = {}
        if a.bounds:
            for line in open(a.bounds, encoding='utf-8'):
                if '=' in line: k, v = line.strip().split('=', 1); bounds[k] = v
        print(data_sql(read_cols(a.side_cols), read_cols(a.common), a.company, a.cutoff, bounds), end='')
    elif a.cmd == 'compare':
        sys.exit(compare(a.restored, a.prod, a.cutoff, a.company, a.limit))
