"""Unit tests for rt_n8n.py (run: python3 -I test_rt_n8n.py)."""
import io
import os
import re
import sys
import tempfile
import unittest
from contextlib import redirect_stdout

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rt_n8n  # noqa: E402

CUT = 1_000_000


def wf(i, name, created=100, updated=200, active=1, nodes='n1', conns='c1', archived=0):
    return f"WF|{i}|{created}|{updated}|{active}|{archived}|{nodes}|{conns}|{name}"


def run(restored, prod, rex='EXEC|10|50|900', pex='EXEC|10|50|900', rmig='MIG|5|M5', pmig='MIG|5|M5'):
    with tempfile.TemporaryDirectory() as d:
        paths = []
        for name, lines, ex, mig in (('r', restored, rex, rmig), ('p', prod, pex, pmig)):
            p = os.path.join(d, name)
            with open(p, 'w') as fh:
                fh.write('\n'.join(lines + [ex, mig]) + '\n')
            paths.append(p)
        buf = io.StringIO()
        with redirect_stdout(buf):
            rc = rt_n8n.compare(paths[0], paths[1], CUT)
        return rc, buf.getvalue()


class Sql(unittest.TestCase):
    def test_is_read_only_and_never_selects_secrets(self):
        sql = rt_n8n.build_sql()
        self.assertTrue(sql.startswith('BEGIN READ ONLY;'))
        self.assertTrue(sql.rstrip().endswith('ROLLBACK;'))
        self.assertNotRegex(sql, r'"?data"?\s*[,)]|\bdata\b')
        self.assertNotIn('credentials_entity.data', sql)
        self.assertNotIn('execution_data', sql)
        self.assertNotIn('"password"', sql)
        # the webhook path only appears inside md5()
        self.assertEqual(sql.count('webhookPath'), 1)
        self.assertIn('md5("method"', sql)


class Compare(unittest.TestCase):
    base = [wf('a', 'One'), wf('b', 'Two', active=0), 'CRED|c1|100|200|smtp', 'WH|abcdef12|0|0|a', 'USER|u1|1|2|global:owner|0|0', 'PROJECT|p1|1|2|personal']

    def test_identical(self):
        rc, out = run(self.base, list(self.base))
        self.assertEqual(rc, 0)
        self.assertIn('SUSPICIOUS: 0', out)

    def test_changed_after_backup_is_expected(self):
        prod = [wf('a', 'One', updated=CUT + 5, nodes='n2'), self.base[1]] + self.base[2:]
        rc, out = run(self.base, prod)
        self.assertEqual(rc, 0)
        self.assertIn('changed after the backup (updatedAt, nodes', out)

    def test_changed_before_backup_is_suspicious(self):
        prod = [wf('a', 'One', nodes='n2'), self.base[1]] + self.base[2:]   # same updatedAt, other nodes hash
        rc, out = run(self.base, prod)
        self.assertEqual(rc, 1)
        self.assertIn('SUSPICIOUS  workflow a "One" differs (nodes)', out)

    def test_missing_workflow_is_suspicious_new_one_is_expected(self):
        rc, out = run(self.base, [self.base[0]] + self.base[2:] + [wf('z', 'New', created=CUT + 1, updated=CUT + 1)])
        self.assertEqual(rc, 1)
        self.assertIn('workflow b "Two" is in the backup but missing in production', out)
        self.assertIn('workflow z "New" created after the backup', out)

    def test_old_workflow_absent_from_backup_is_suspicious(self):
        rc, out = run(self.base, self.base + [wf('old', 'Old', created=5, updated=6)])
        self.assertEqual(rc, 1)
        self.assertIn('existed before the backup', out)

    def test_credential_removed_or_retyped(self):
        prod = [x for x in self.base if not x.startswith('CRED')] + [f'CRED|c9|{CUT + 1}|{CUT + 1}|oauth']
        rc, out = run(self.base, prod)
        self.assertEqual(rc, 1)
        self.assertIn('credential c1 (smtp) is in the backup but missing', out)
        self.assertIn('credential c9 (oauth) created after the backup', out)

    def test_webhook_difference_follows_its_workflow(self):
        prod = [wf('a', 'One', updated=CUT + 1)] + self.base[1:3] + ['WH|99999999|0|0|a'] + self.base[4:]
        rc, out = run(self.base, prod)
        self.assertEqual(rc, 0)
        prod2 = list(self.base[:3]) + ['WH|99999999|0|0|a'] + self.base[4:]
        rc2, out2 = run(self.base, prod2)
        self.assertEqual(rc2, 1)

    def test_executions_regression_and_migrations(self):
        rc, _ = run(self.base, list(self.base), pex='EXEC|3|40|800')
        self.assertEqual(rc, 1)
        rc, out = run(self.base, list(self.base), pex='EXEC|3|90|2000', pmig='MIG|6|M6')
        self.assertEqual(rc, 0)
        self.assertIn('1 more migration', out)
        rc, _ = run(self.base, list(self.base), pmig='MIG|4|M4')
        self.assertEqual(rc, 1)

    def test_empty_production_is_an_error(self):
        rc, _ = run(self.base, [])
        self.assertEqual(rc, 4)

    def test_credential_ciphertext_hash_never_part_of_the_record(self):
        # a changed credential is detected by updatedAt/type only; there is no content field to hash
        prod = [x if not x.startswith('CRED') else f'CRED|c1|100|{CUT + 9}|smtp' for x in self.base]
        rc, out = run(self.base, prod)
        self.assertEqual(rc, 0)
        self.assertIn('credential c1 (smtp) changed after the backup (updatedAt', out)


if __name__ == '__main__':
    unittest.main(verbosity=1)
