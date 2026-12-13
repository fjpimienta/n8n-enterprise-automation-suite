#!/usr/bin/env python3
"""Offline tests for rt_compare.py (no database, no docker): python3 -I test_rt_compare.py"""
import importlib.util, io, os, sys, tempfile, unittest, contextlib
spec = importlib.util.spec_from_file_location('rt', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'rt_compare.py'))
rt = importlib.util.module_from_spec(spec); spec.loader.exec_module(rt)

CHK_A = "CHECK ((status = ANY (ARRAY['a'::text, 'b'::text])))"
CHK_A_PROD = "CHECK (((status)::text = ANY ((ARRAY['a'::character varying, 'b'::character varying])::text[])))"
BASE = {
    'table': {'hotel_expenses': ''},
    'column': {'hotel_expenses.id': 'integer true nextval(x)', 'hotel_expenses.status': 'text false '},
    'constraint': {'hotel_expenses.chk_status': CHK_A, 'hotel_expenses.chk_amount': 'CHECK ((amount >= 0))'},
    'trigger': {'hotel_expenses.trg_audit': 'CREATE TRIGGER trg_audit AFTER UPDATE ON public.hotel_expenses FOR EACH ROW EXECUTE FUNCTION f()'},
    'view': {'vw_x': ' SELECT id FROM hotel_expenses'},
}

def dump(schema):
    lines = [f"SCHEMA|{k}|{key}|{d}" for k, m in schema.items() for key, d in m.items()]
    # one historical row per side so section (b)/(c) have something to print
    lines += ["ROW|hotel_expenses|1|abc", "HIST|hotel_expenses|1|x", "TOTAL|hotel_expenses|1|1|2026-01-01"]
    return "\n".join(lines) + "\n"

def run(restored, prod):
    with tempfile.TemporaryDirectory() as d:
        a, b = os.path.join(d, 'r'), os.path.join(d, 'p')
        open(a, 'w').write(dump(restored)); open(b, 'w').write(dump(prod))
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = rt.compare(a, b, '2026-12-13 09:00:00+00', '1', 15)
        return code, out.getvalue()

def clone(**changes):
    s = {k: dict(v) for k, v in BASE.items()}
    for path, val in changes.items():
        kind, key = path.split('__', 1)
        if val is None: s[kind].pop(key.replace('_dot_', '.'), None)
        else: s[kind][key.replace('_dot_', '.')] = val
    return s

class SchemaCompare(unittest.TestCase):
    def test_identical(self):
        code, out = run(BASE, clone())
        self.assertEqual(code, 0); self.assertIn('SUSPICIOUS 0', out)

    def test_deparse_only_difference_is_not_suspicious(self):
        code, out = run(BASE, clone(constraint__hotel_expenses_dot_chk_status=CHK_A_PROD))
        self.assertEqual(code, 0, out); self.assertIn('SUSPICIOUS 0', out); self.assertIn('equivalent after normalization', out)

    def test_dropped_constraint_is_suspicious(self):
        code, out = run(BASE, clone(constraint__hotel_expenses_dot_chk_amount=None))
        self.assertEqual(code, 1, out); self.assertIn('[SUSPICIOUS] schema constraint exists in the restore but NOT in production', out)

    def test_dropped_trigger_and_view_are_suspicious(self):
        for k, key in (('trigger', 'hotel_expenses.trg_audit'), ('view', 'vw_x')):
            s = {kk: dict(v) for kk, v in BASE.items()}; s[k].pop(key)
            code, out = run(BASE, s); self.assertEqual(code, 1, out)

    def test_changed_constraint_definition_is_suspicious(self):
        code, out = run(BASE, clone(constraint__hotel_expenses_dot_chk_amount='CHECK ((amount > 0))'))
        self.assertEqual(code, 1, out); self.assertIn('DIFFERENT definition', out)

    def test_changed_literal_in_array_is_suspicious(self):
        code, out = run(BASE, clone(constraint__hotel_expenses_dot_chk_status="CHECK ((status = ANY (ARRAY['a'::text, 'c'::text])))"))
        self.assertEqual(code, 1, out)

    def test_added_column_in_production_is_detected_but_not_suspicious(self):
        code, out = run(BASE, clone(column__hotel_expenses_dot_new_col='integer false '))
        self.assertEqual(code, 0, out)
        self.assertIn('[REVIEW] schema column exists only in production', out); self.assertIn('hotel_expenses.new_col', out)

    def test_column_missing_in_production_is_suspicious(self):
        code, out = run(clone(column__hotel_expenses_dot_new_col='integer false '), BASE)
        self.assertEqual(code, 1, out)

    def test_changed_column_type_is_suspicious(self):
        code, out = run(BASE, clone(column__hotel_expenses_dot_status='integer false '))
        self.assertEqual(code, 1, out)

if __name__ == '__main__':
    unittest.main(verbosity=2)
