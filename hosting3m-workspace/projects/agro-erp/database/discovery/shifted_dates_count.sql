-- shifted_dates_count.sql: READ ONLY. Counts the records whose date is later than the Mexico City day on which they were captured.
-- psql -X -v ON_ERROR_STOP=1 -f shifted_dates_count.sql
--
-- Until 2026-12-24 the web forms and register_ranch_expense took "today" in UTC, so from 18:00 in Mexico City they stored tomorrow
-- (docs/FECHAS_Y_ZONA_HORARIA.md). None of these events can happen after it is captured, so a later date is wrong without guessing:
--   shifted       the date is exactly one day later and the record was captured from 18:00 to 24:00: the known bug
--   other_future  any other date later than the capture day: a typing mistake or a planned event, not this bug
--   new_month     shifted records whose wrong date also falls in the next month (they change the monthly totals)
-- Not detectable: a wrong date that the user edited afterwards, and records without created_at (counted in no_created_at).
-- log_date and event_date: a value with a time is a UTC instant, converted as in fn_event_ts_cdmx (067); midnight is a calendar day.
-- Output: company ids and counts only. No animal, name, amount or e-mail. Voided events and expenses are left out.
\set ON_ERROR_STOP on
\pset null '-'
BEGIN READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL statement_timeout = '60s';

-- One SELECT per source, built only from the tables and columns that exist in this database.
WITH src(ord, source, tbl, tenant, day_col, extra) AS (VALUES
    ( 1, 'gastos',               'cattle_expenses',          't.tenant_id',  'expense_date',     'true'),
    ( 2, 'pesajes',              'cattle_weight_logs',       'l.tenant_id',  'log_date',         'true'),
    ( 3, 'salud',                'cattle_health_logs',       'l.tenant_id',  'event_date',       'true'),
    ( 4, 'nacimiento en ficha',  'cattle_livestock',         't.tenant_id',  'birth_date',       'true'),
    ( 5, 'partos',               'birth_events',             't.id_company', 'birth_date',       'true'),
    ( 6, 'destetes',             'weaning_events',           't.id_company', 'weaning_date',     'true'),
    ( 7, 'montas',               'cattle_breeding_events',   't.tenant_id',  'breeding_date',    'voids'),
    ( 8, 'desparasitaciones',    'cattle_deworming_events',  't.tenant_id',  'application_date', 'voids'),
    ( 9, 'castraciones',         'cattle_castration_events', 't.tenant_id',  'castration_date',  'voids'),
    (10, 'muertes',              'mortality_events',         't.id_company', 'death_date',       'true'),
    (11, 'gastos de palma',      'agri_expenses',            't.id_company', 'expense_date',     'NOT t.is_void')
), found AS (
    SELECT s.*, c.data_type
      FROM src s
      LEFT JOIN information_schema.columns c ON c.table_schema = 'public' AND c.table_name = s.tbl AND c.column_name = s.day_col
       AND EXISTS (SELECT 1 FROM information_schema.columns k WHERE k.table_schema = 'public' AND k.table_name = s.tbl AND k.column_name = 'created_at')
), parts AS (
    SELECT ord, CASE WHEN data_type IS NULL THEN format('SELECT %s, %L::text, NULL::integer, NULL::date, NULL::timestamp, true', ord, source || ' (no se pudo revisar)')
        ELSE format('SELECT %s, %L::text, %s::integer, %s, t.created_at::timestamptz AT TIME ZONE ''America/Mexico_City'', false FROM public.%I t%s WHERE t.%I IS NOT NULL AND %s',
            ord, source, tenant,
            CASE WHEN data_type = 'date' THEN format('t.%I', day_col)
                 ELSE format('CASE WHEN t.%1$I = date_trunc(''day'', t.%1$I) THEN t.%1$I::date ELSE (t.%1$I::timestamptz AT TIME ZONE ''America/Mexico_City'')::date END', day_col) END,
            tbl, CASE WHEN tenant LIKE 'l.%' THEN ' JOIN public.cattle_livestock l ON l.id = t.livestock_id' ELSE '' END, day_col,
            CASE WHEN extra = 'voids' THEN format('NOT EXISTS (SELECT 1 FROM public.event_voids v WHERE v.event_table = %L AND v.event_id = t.id AND v.tenant_id = t.tenant_id)', tbl) ELSE extra END)
        END AS q
      FROM found
    UNION ALL
    SELECT 12, $q$SELECT 12, 'compras'::text, t.tenant_id::integer, left(t.metadata ->> 'purchase_date', 10)::date, t.created_at::timestamptz AT TIME ZONE 'America/Mexico_City', false
        FROM public.cattle_livestock t WHERE CASE WHEN t.metadata ->> 'source' = 'COMPRA' THEN t.metadata ->> 'purchase_date' ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])' ELSE false END$q$
)
SELECT string_agg(q, E'\nUNION ALL\n' ORDER BY ord) AS all_rows,
       $c$day = captured::date + 1 AND captured::time >= '18:00'$c$ AS is_shifted
  FROM parts
\gset

\echo === 1. BY SOURCE AND COMPANY (only rows with something to review; the total is below)
SELECT source, company, count(*) AS records, count(*) FILTER (WHERE :is_shifted) AS shifted,
       count(*) FILTER (WHERE :is_shifted AND date_trunc('month', day) > date_trunc('month', captured)) AS new_month,
       count(*) FILTER (WHERE day > captured::date AND NOT (:is_shifted)) AS other_future,
       min(captured::date) FILTER (WHERE :is_shifted) AS first_capture, max(captured::date) FILTER (WHERE :is_shifted) AS last_capture
  FROM (:all_rows) x(ord, source, company, day, captured, missing) GROUP BY ord, source, company
HAVING count(*) FILTER (WHERE day > captured::date) > 0 ORDER BY ord, company;

\echo === 2. ALL SOURCES
SELECT source, count(*) FILTER (WHERE NOT missing) AS records, count(*) FILTER (WHERE :is_shifted) AS shifted,
       count(*) FILTER (WHERE day > captured::date AND NOT (:is_shifted)) AS other_future, count(*) FILTER (WHERE captured IS NULL AND NOT missing) AS no_created_at
  FROM (:all_rows) x(ord, source, company, day, captured, missing) GROUP BY ord, source ORDER BY ord;

\echo === 3. SHIFTED RECORDS BY MONTH OF CAPTURE
SELECT to_char(captured, 'YYYY-MM') AS month, source, count(*) AS shifted
  FROM (:all_rows) x(ord, source, company, day, captured, missing) WHERE :is_shifted GROUP BY 1, ord, source ORDER BY 1, ord;
\echo === END
ROLLBACK;
