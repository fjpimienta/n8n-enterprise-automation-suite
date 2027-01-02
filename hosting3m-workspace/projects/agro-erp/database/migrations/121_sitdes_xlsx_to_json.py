#!/usr/bin/env python3
"""121_sitdes_xlsx_to_json.py -- turn a SITDES monthly production workbook into the import payload of
fn_sitdes_import_month (migration 121).

The workbook is CLIENT DATA: never commit it nor the JSON this script writes. Keep both outside the repository.

    python3 -I 121_sitdes_xlsx_to_json.py <workbook.xlsx> <out.json> --bdp <m3/h> [--year 2026 --month 6]
        [--plant-name ... --plant-location ... --front-name ...] [--batch xlsx-2026-06-p1]

Then review the JSON (front/plant names, capacities, mix) and load it with 121_sitdes_import.sql.

Sources (layout of the June 2026 workbook; see the stage 1 analysis):
  * PRODUCCION PTA2            daily trips per truck (E:I), daily targets (K trips, M m3), product % (R, T, V),
                               kWh meter (W, X), notes (Y); truck capacities H9:I13; working days D14;
                               monthly targets K51 (trips) and M51 (m3).
  * REPORTES DE TIEMPO PLANTA 1  scheduled hours (G) and downtime hours per category (J:P plant stops,
                               R:AB no feed). Operated hours (H) are NOT imported: the views compute them.
  * Descripcion de paros       free-text downtime description per day (B), attached to that day's events.
Rows outside the requested month (the workbook's row 31 is July 1st) are skipped.

Payload format (all codes must exist in the company catalogs seeded by 121_sitdes_company_seed.sql, except front,
plants, shift, trucks and equipment, which the import creates when missing):
  {"batch", "front": {code, name}, "plant": {code, name, location, bdp_m3h, is_operating},
   "other_plants": [...], "shift": {code, name, nominal_hours}, "equipment": [{code, name, type}],
   "trucks": [{code, name, brand, capacity_m3, valid_from}], "mix": {valid_from, products: {CODE: pct}},
   "monthly_target": {year, month, working_days, target_m3, target_trips},
   "days": [{date, scheduled_hours, target_m3, target_trips, notes, trips: {CODE: n}, mix: {CODE: pct},
             downtime: [{category, hours}], downtime_text, energy: {kwh_start, kwh_end} | null}]}
"""
import argparse
import datetime as dt
import json
import sys

import openpyxl

PROD_SHEET = 'PRODUCCION PTA2'
TIME_SHEET = 'REPORTES DE TIEMPO PLANTA 1'
DESC_SHEET = 'Descripción de paros'

# Truck columns in PROD_SHEET (header row 19). The monthly summary labels in J9:J13 are crossed; the daily columns
# are not, so the column defines the truck.
TRUCK_COLUMNS = {'E': 'VOLVO', 'F': 'CAT_725', 'G': 'KENWORTH_WHITE', 'H': 'KENWORTH_BLUE', 'I': 'STERLING'}
TRUCKS = {  # code -> (name, brand, label of its capacity in H9:H13)
    'VOLVO': ('Volvo', 'Volvo', 'volvo'),
    'CAT_725': ('CAT-725', 'Caterpillar', 'cat-725'),
    'KENWORTH_WHITE': ('Kenworth blanco', 'Kenworth', 'kenworth blan'),
    'KENWORTH_BLUE': ('Kenworth azul', 'Kenworth', 'kenworth azul'),
    'STERLING': ('Sterling', 'Sterling', 'sterling'),
}
MIX_COLUMNS = {'R': 'GRAVA_3_4', 'T': 'POLVO', 'V': 'DESPOLVE'}
DOWNTIME_COLUMNS = {  # TIME_SHEET column -> downtime category code (121 seed)
    'J': 'INSPECTION', 'K': 'MECHANICAL', 'L': 'SCREENS', 'M': 'ELECTRICAL', 'N': 'CONVEYORS',
    'O': 'PRODUCTION', 'P': 'SCHEDULED_MAINT',
    'R': 'HAUL_TRUCKS', 'S': 'LOADING_EQUIP', 'T': 'NO_RAW_MATERIAL', 'U': 'RAIN', 'V': 'CFE',
    'W': 'BLASTING', 'X': 'PRIMARY_JAM', 'Y': 'DIESEL', 'Z': 'STAFF_MEETING', 'AA': 'ACCESS_CLOSED',
    'AB': 'REHANDLING',
}
EQUIPMENT = [  # plant equipment (stage 1 analysis); editable later through the gateway
    ('PRIMARY', 'Primaria (muela)', 'Trituradora'), ('IMPACTOR', 'Impactador', 'Trituradora'),
    ('SCREEN', 'Criba', 'Criba'), ('FEEDER', 'Alimentador', 'Alimentador'),
    ('BT1', 'BT1', 'Banda'), ('BT2', 'BT2', 'Banda'), ('BT3', 'BT3', 'Banda'),
    ('BT4', 'BT4', 'Banda'), ('BT5', 'BT5', 'Banda'), ('BT6', 'BT6', 'Banda'),
    ('EXCAVATOR', 'Excavadora', 'Carga'),
]


def num(v):
    if v is None or v == '' or isinstance(v, str):
        return 0.0
    return float(v)


def as_date(v):
    if isinstance(v, dt.datetime):
        return v.date()
    if isinstance(v, dt.date):
        return v
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('workbook')
    ap.add_argument('out')
    ap.add_argument('--year', type=int, default=2026)
    ap.add_argument('--month', type=int, default=6)
    ap.add_argument('--batch', default=None)
    ap.add_argument('--plant-code', default='P1')
    ap.add_argument('--plant-name', default='Planta 1')
    ap.add_argument('--plant-location', default=None)
    ap.add_argument('--bdp', type=float, required=True, help='best demonstrated production of the plant, m3/h')
    ap.add_argument('--front-code', default='F1')
    ap.add_argument('--front-name', default='Frente 1 (por confirmar)')
    a = ap.parse_args()
    batch = a.batch or f'xlsx-{a.year:04d}-{a.month:02d}-{a.plant_code.lower()}'
    first = dt.date(a.year, a.month, 1)

    wb = openpyxl.load_workbook(a.workbook, data_only=True, read_only=False)
    ps, ts, ds = wb[PROD_SHEET], wb[TIME_SHEET], wb[DESC_SHEET]

    # truck capacities H9:I13
    caps = {}
    for r in range(9, 14):
        label = str(ps[f'H{r}'].value or '').strip().lower()
        for code, (_, _, lab) in TRUCKS.items():
            if label == lab:
                caps[code] = num(ps[f'I{r}'].value)
    missing = [c for c in TRUCKS if c not in caps]
    if missing:
        sys.exit(f'capacity not found for {missing}')

    # time sheet by date
    times = {}
    for r in range(7, ts.max_row + 1):
        d = as_date(ts[f'B{r}'].value)
        if d is None:
            continue
        times[d] = {
            'scheduled': num(ts[f'G{r}'].value),
            'downtime': [{'category': cat, 'hours': round(num(ts[f'{col}{r}'].value), 2)}
                         for col, cat in DOWNTIME_COLUMNS.items() if num(ts[f'{col}{r}'].value) > 0],
        }
    descs = {}
    for r in range(3, ds.max_row + 1):
        d = as_date(ds[f'A{r}'].value)
        if d is not None and ds[f'B{r}'].value:
            descs[d] = ' '.join(str(ds[f'B{r}'].value).split())

    days, mix0 = [], None
    for r in range(20, 60):
        d = as_date(ps[f'D{r}'].value)
        if d is None or d.year != a.year or d.month != a.month:
            continue
        mix = {code: round(num(ps[f'{col}{r}'].value) * 100, 2) for col, code in MIX_COLUMNS.items()}
        mix0 = mix0 or mix
        kw1, kw2 = ps[f'W{r}'].value, ps[f'X{r}'].value
        t = times.get(d, {'scheduled': 0.0, 'downtime': []})
        notes = ps[f'Y{r}'].value
        days.append({
            'date': d.isoformat(),
            'scheduled_hours': t['scheduled'],
            'target_m3': num(ps[f'M{r}'].value),
            'target_trips': int(num(ps[f'K{r}'].value)),
            'notes': ' '.join(str(notes).split()) if notes else None,
            'trips': {code: int(num(ps[f'{col}{r}'].value)) for col, code in TRUCK_COLUMNS.items()
                      if num(ps[f'{col}{r}'].value) > 0},
            'mix': mix,
            'downtime': t['downtime'],
            'downtime_text': descs.get(d),
            'energy': ({'kwh_start': num(kw1), 'kwh_end': num(kw2)}
                       if isinstance(kw1, (int, float)) and isinstance(kw2, (int, float)) else None),
        })
    if not days:
        sys.exit('no rows for the requested month')

    payload = {
        'batch': batch,
        'source_file': a.workbook.rsplit('/', 1)[-1],
        'front': {'code': a.front_code, 'name': a.front_name},
        'plant': {'code': a.plant_code, 'name': a.plant_name, 'location': a.plant_location,
                  'bdp_m3h': a.bdp, 'is_operating': True},
        'other_plants': [{'code': 'P2', 'name': 'Planta 2', 'location': None, 'bdp_m3h': None,
                          'is_operating': False}],
        'shift': {'code': 'T1', 'name': '1er turno', 'nominal_hours': 10},
        'equipment': [{'code': c, 'name': n, 'type': t, 'sort_order': (i + 1) * 10}
                      for i, (c, n, t) in enumerate(EQUIPMENT)],
        'trucks': [{'code': c, 'name': n, 'brand': b, 'capacity_m3': caps[c], 'valid_from': first.isoformat(),
                    'sort_order': (i + 1) * 10} for i, (c, (n, b, _)) in enumerate(TRUCKS.items())],
        'mix': {'valid_from': first.isoformat(), 'products': mix0},
        'monthly_target': {'year': a.year, 'month': a.month, 'working_days': int(num(ps['D14'].value)),
                           'target_m3': num(ps['M51'].value), 'target_trips': int(num(ps['K51'].value))},
        'days': days,
    }
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
    trips = sum(sum(d['trips'].values()) for d in days)
    print(f'{len(days)} days, {trips} trips, '
          f'{sum(len(d["downtime"]) for d in days)} downtime events, '
          f'{sum(1 for d in days if d["energy"])} energy readings -> {a.out}')


if __name__ == '__main__':
    main()
