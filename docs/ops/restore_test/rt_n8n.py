#!/usr/bin/env python3
"""Helper for restore_test_n8n.sh: builds the read-only fingerprint SQL of an n8n database and classifies the differences.

The SQL returns METADATA ONLY: ids, types, timestamps, counts and md5 hashes computed inside PostgreSQL.
It never selects credentials_entity.data, user passwords/MFA secrets, execution data or webhook paths in clear.

  rt_n8n.py sql                                  -> SQL on stdout (BEGIN READ ONLY ... ROLLBACK)
  rt_n8n.py compare --restored F --prod F --cutoff-ms N   -> report on stdout, exit 1 when something is SUSPICIOUS
  rt_n8n.py summary --restored F                 -> counts of the restored side only (used with --skip-prod)

Line format of the fingerprint output:  KIND|key|created_ms|updated_ms|content...   (EXEC, MIG and VERSION use their own fields)
"""
import argparse
import sys


def ms(col):
    return f'(extract(epoch from {col}) * 1000)::bigint'


def row(kind, *exprs):
    """One output line; every expression is coalesced so a NULL cannot silently drop the row."""
    parts = [f"'{kind}'"] + [f"coalesce(({e})::text, '')" for e in exprs]
    return ' || \'|\' || '.join(parts)


def build_sql():
    q = []
    q.append("SELECT 'VERSION|' || version();")
    q.append("SELECT " + row('MIG', 'count(*)', "(SELECT name FROM migrations ORDER BY id DESC LIMIT 1)") + " FROM migrations;")
    q.append("SELECT " + row('WF', 'id', ms('"createdAt"'), ms('"updatedAt"'), 'active::int', '"isArchived"::int',
                             'md5(nodes::text)', 'md5(connections::text)', "replace(name, '|', '/')") + " FROM workflow_entity ORDER BY id;")
    # credentials: id, type and timestamps only. The encrypted data column is never selected, not even as a hash.
    q.append("SELECT " + row('CRED', 'id', ms('"createdAt"'), ms('"updatedAt"'), 'type') + " FROM credentials_entity ORDER BY id;")
    q.append("SELECT " + row('WH', "md5(\"method\" || ' ' || \"webhookPath\")", '0', '0', '"workflowId"') + " FROM webhook_entity ORDER BY 1;")
    q.append("SELECT " + row('USER', 'id', ms('"createdAt"'), ms('"updatedAt"'), '"roleSlug"', 'disabled::int', '"mfaEnabled"::int') + " FROM \"user\" ORDER BY id;")
    q.append("SELECT " + row('PROJECT', 'id', ms('"createdAt"'), ms('"updatedAt"'), 'type') + " FROM project ORDER BY id;")
    q.append("SELECT " + row('PKG', '"packageName"', ms('"createdAt"'), ms('"updatedAt"'), '"installedVersion"') + " FROM installed_packages ORDER BY 1;")
    q.append("SELECT " + row('EXEC', 'count(*)', 'max(id)', ms('max("startedAt")')) + " FROM execution_entity;")
    return "BEGIN READ ONLY;\n" + "\n".join(q) + "\nROLLBACK;\n"


ENTITY = ('WF', 'CRED', 'USER', 'PROJECT', 'PKG')
LABEL = {'WF': 'workflow', 'CRED': 'credential', 'USER': 'user', 'PROJECT': 'project', 'PKG': 'community package'}


def parse(path):
    d = {k: {} for k in ENTITY + ('WH',)}
    info = {}
    with open(path, encoding='utf-8') as fh:
        for line in fh:
            line = line.rstrip('\n')
            if not line:
                continue
            kind, _, rest = line.partition('|')
            if kind in d:
                f = rest.split('|', 3)
                if len(f) < 4:
                    continue
                d[kind][f[0]] = (int(f[1] or 0), int(f[2] or 0), f[3])
            elif kind in ('EXEC', 'MIG', 'VERSION'):
                info[kind] = rest
    return d, info


WF_FIELDS = ('active', 'archived', 'nodes', 'connections', 'name')


def what_changed(kind, r, p):
    out = []
    if r[0] != p[0]:
        out.append('createdAt')
    if r[1] != p[1]:
        out.append('updatedAt')
    if r[2] != p[2]:
        if kind == 'WF':
            a, b = r[2].split('|', 4), p[2].split('|', 4)
            out += [WF_FIELDS[i] for i in range(min(len(a), len(b), 5)) if a[i] != b[i]]
        else:
            out.append('content')
    return out or ['(none)']


def describe(kind, key, rec):
    if kind == 'WF':
        return f"{key} \"{rec[2].split('|', 4)[-1]}\""
    if kind == 'CRED':
        return f"{key} ({rec[2]})"
    return key


def counts(d):
    wf = d['WF']
    act = sum(1 for v in wf.values() if v[2].split('|', 4)[0] == '1')
    return {'workflows': len(wf), 'active': act, 'inactive': len(wf) - act, 'credentials': len(d['CRED']),
            'webhooks': len(d['WH']), 'users': len(d['USER']), 'projects': len(d['PROJECT']), 'packages': len(d['PKG'])}


def summary(path):
    d, info = parse(path)
    c = counts(d)
    print(f"  workflows   : {c['workflows']} (active {c['active']} / inactive {c['inactive']})")
    print(f"  credentials : {c['credentials']}   webhooks: {c['webhooks']}   users: {c['users']}   projects: {c['projects']}   community packages: {c['packages']}")
    ex = info.get('EXEC', '0|0|0').split('|')
    print(f"  executions  : {ex[0]} rows, max id {ex[1]}, latest start {fmt_ms(ex[2])}")
    print(f"  migrations  : {info.get('MIG', '?').replace('|', ' rows, latest ')}")


def fmt_ms(v):
    import datetime
    v = int(v or 0)
    if not v:
        return 'n/a'
    return datetime.datetime.fromtimestamp(v / 1000, datetime.timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')


def classify(rd, pd, ri, pi, cutoff):
    """Returns a list of (class, text). class is SUSPICIOUS, EXPECTED or INFO."""
    out = []
    for kind in ENTITY:
        R, P = rd[kind], pd[kind]
        for key in sorted(set(R) | set(P)):
            r, p = R.get(key), P.get(key)
            lab = LABEL[kind]
            if r and not p:
                out.append(('SUSPICIOUS', f"{lab} {describe(kind, key, r)} is in the backup but missing in production (deleted after the backup, or lost: deletions leave no timestamp to tell)"))
            elif p and not r:
                if p[0] > cutoff:
                    out.append(('EXPECTED', f"{lab} {describe(kind, key, p)} created after the backup"))
                else:
                    out.append(('SUSPICIOUS', f"{lab} {describe(kind, key, p)} existed before the backup (created {fmt_ms(p[0])}) but is not in it"))
            elif r != p:
                what = ', '.join(what_changed(kind, r, p))
                if p[1] > cutoff:
                    out.append(('EXPECTED', f"{lab} {describe(kind, key, p)} changed after the backup ({what}; updatedAt {fmt_ms(p[1])})"))
                else:
                    out.append(('SUSPICIOUS', f"{lab} {describe(kind, key, p)} differs ({what}) although its updatedAt {fmt_ms(p[1])} is NOT after the backup"))
    # webhooks follow their workflow: a difference is expected only when that workflow changed after the backup
    R, P = rd['WH'], pd['WH']
    for key in sorted(set(R) | set(P)):
        r, p = R.get(key), P.get(key)
        if r == p:
            continue
        wf = (p or r)[2]
        pw = pd['WF'].get(wf)
        after = bool(pw) and (pw[1] > cutoff or pw[0] > cutoff)
        side = 'only in the backup' if not p else 'only in production' if not r else 'registered to a different workflow'
        out.append(('EXPECTED' if after else 'SUSPICIOUS', f"webhook {key[:8]} (workflow {wf}) {side}" + (" (its workflow changed after the backup)" if after else "")))
    # executions are pruned and appended: only a regression is suspicious
    re_, pe = ri.get('EXEC', '0|0|0').split('|'), pi.get('EXEC', '0|0|0').split('|')
    rc, rmax, rlast = int(re_[0]), int(re_[1] or 0), int(re_[2] or 0)
    pc, pmax, plast = int(pe[0]), int(pe[1] or 0), int(pe[2] or 0)
    if pmax < rmax or plast < rlast:
        out.append(('SUSPICIOUS', f"executions went backwards: backup max id {rmax} / latest {fmt_ms(rlast)}, production max id {pmax} / latest {fmt_ms(plast)}"))
    else:
        out.append(('EXPECTED', f"executions: backup {rc} rows (max id {rmax}, latest {fmt_ms(rlast)}), production {pc} rows (max id {pmax}, latest {fmt_ms(plast)}); newer ids come from activity after the backup, fewer rows from pruning"))
    # schema migrations
    rm, pm = ri.get('MIG', '0|').split('|', 1), pi.get('MIG', '0|').split('|', 1)
    if int(pm[0]) < int(rm[0]):
        out.append(('SUSPICIOUS', f"production has FEWER migrations ({pm[0]}) than the backup ({rm[0]})"))
    elif int(pm[0]) > int(rm[0]):
        out.append(('EXPECTED', f"production has {int(pm[0]) - int(rm[0])} more migration(s) (n8n was upgraded after the backup); latest {pm[1]}"))
    elif rm[1] != pm[1]:
        out.append(('SUSPICIOUS', f"same number of migrations but different latest one ({rm[1]} vs {pm[1]})"))
    return out


def compare(restored, prod, cutoff):
    rd, ri = parse(restored)
    pd, pi = parse(prod)
    if not pd['WF']:
        print('production returned no workflows (wrong database?)', file=sys.stderr)
        return 4
    cr, cp = counts(rd), counts(pd)
    print("== n8n comparison (restored backup vs production, metadata and hashes only)")
    print(f"  cutoff (backup time minus margin): {fmt_ms(cutoff)}")
    print(f"  {'':12}{'backup':>10}{'production':>12}")
    for k in ('workflows', 'active', 'inactive', 'credentials', 'webhooks', 'users', 'projects', 'packages'):
        print(f"  {k:12}{cr[k]:>10}{cp[k]:>12}")
    res = classify(rd, pd, ri, pi, cutoff)
    bad = [t for c, t in res if c == 'SUSPICIOUS']
    exp = [t for c, t in res if c == 'EXPECTED']
    print(f"\n  SUSPICIOUS: {len(bad)}   EXPECTED: {len(exp)}")
    for t in bad:
        print(f"  SUSPICIOUS  {t}")
    for t in exp[:40]:
        print(f"  expected    {t}")
    if len(exp) > 40:
        print(f"  expected    ... and {len(exp) - 40} more")
    if not bad:
        print("  result: no workflow, credential, user, project, webhook or execution difference that predates the backup.")
    return 1 if bad else 0


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('sql')
    c = sub.add_parser('compare')
    c.add_argument('--restored', required=True)
    c.add_argument('--prod', required=True)
    c.add_argument('--cutoff-ms', required=True, type=int)
    s = sub.add_parser('summary')
    s.add_argument('--restored', required=True)
    a = ap.parse_args()
    if a.cmd == 'sql':
        sys.stdout.write(build_sql())
    elif a.cmd == 'summary':
        summary(a.restored)
    else:
        sys.exit(compare(a.restored, a.prod, a.cutoff_ms))


if __name__ == '__main__':
    main()
