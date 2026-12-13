-- hotel_kpis_check_v4.sql -- READ ONLY. Same rules as hotel-kpis.ts after the courtesy decision (owner, 2026-12-14), on top of v3's rules:
--   courtesy = a night booking with a readable total_amount = 0 (NULL is not a courtesy). It is a sold night (occupancy, RevPAR).
--   courtesy-only night = a sold (room, night) whose bookings are ALL courtesies; those nights leave the ADR denominator.
--   A night shared with a paying booking keeps counting in the ADR. ADR = night revenue / (sold - courtesy-only). Hourly rule untouched.
-- v3 rules:
--   hourly = 0 < total_amount < 400 (price only) | night = every other confirmed/checked_in/checked_out booking (0 = courtesy night)
--   sold nights = DISTINCT (room_id, night) of night stays | night revenue = sum of ALL night stays, total/1.18, prorated
--   double booking (quality) = two night stays on one (room, night) that overlap as instants (a.ci < b.co AND b.ci < a.co, both with co > ci)
--                              OR where at least one has a date-only check-in (00:00 UTC). Sequential stays are not flagged.
-- Usage: psql_prod -X -v ON_ERROR_STOP=1 -v month=2026-11 [-v company=1] -f hotel_kpis_check_v4.sql
\set ON_ERROR_STOP on
\if :{?company} \else \set company 1 \endif
BEGIN READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL lock_timeout = '3s';

WITH p AS (
  SELECT (CASE WHEN :'month' ~ '^\d{4}-(0[1-9]|1[0-2])$' THEN :'month' || '-01' ELSE 'invalid-month' END)::date AS ms
), pd AS (SELECT ms, (ms + INTERVAL '1 month' - INTERVAL '1 day')::date AS me, ((ms + INTERVAL '1 month')::date - ms) AS days FROM p),
rooms AS (SELECT count(*) AS n FROM hotel_rooms WHERE id_company = :company),   -- the screen counts every room row, active or not
bk AS (
  SELECT b.id, b.room_id, lower(btrim(COALESCE(b.status, ''))) AS status, COALESCE(b.total_amount, 0) AS total, (b.total_amount IS NOT NULL AND b.total_amount = 0) AS courtesy,
         -- the app first rewrites exact-midnight UTC values to 15:00Z (check_in) and 18:00Z (check_out); instants are compared after that
         CASE WHEN (b.check_in  AT TIME ZONE 'UTC')::time = TIME '00:00' THEN b.check_in  + INTERVAL '15 hours' ELSE b.check_in  END AS ci,
         CASE WHEN (b.check_out AT TIME ZONE 'UTC')::time = TIME '00:00' THEN b.check_out + INTERVAL '18 hours' ELSE b.check_out END AS co,
         ((b.check_in AT TIME ZONE 'UTC')::time = TIME '00:00') AS date_only_in
  FROM hotel_bookings b WHERE b.id_company = :company
), d AS (
  SELECT bk.*, (ci AT TIME ZONE 'America/Mexico_City')::date AS in_day,
         (co AT TIME ZONE 'America/Mexico_City')::date AS out_raw,
         (total > 0 AND total < 400) AS hourly
  FROM bk WHERE status IN ('confirmed', 'checked_in', 'checked_out') AND ci IS NOT NULL
), n AS (   -- night stays with the nights inside the month
  SELECT d.*, CASE WHEN out_raw IS NULL OR out_raw <= in_day THEN in_day + 1 ELSE out_raw END AS out_day FROM d WHERE NOT hourly
), nn AS (
  SELECT n.*, (out_day - in_day) AS nights_total, GREATEST(0, LEAST(out_day, pd.me + 1) - GREATEST(in_day, pd.ms)) AS inside FROM n CROSS JOIN pd
), nights AS (
  SELECT nn.id, nn.room_id, nn.ci, nn.co, nn.date_only_in, nn.courtesy, g::date AS night FROM nn CROSS JOIN pd,
         generate_series(GREATEST(nn.in_day, pd.ms), LEAST(nn.out_day, pd.me + 1) - 1, INTERVAL '1 day') g WHERE nn.inside > 0
), h AS (SELECT d.* FROM d CROSS JOIN pd WHERE hourly AND in_day BETWEEN pd.ms AND pd.me),
agg AS (
  SELECT (SELECT count(DISTINCT (COALESCE(room_id::text, 'b' || id::text), night)) FROM nights) AS sold_nights,
         (SELECT count(DISTINCT (COALESCE(room_id::text, 'b' || id::text), night)) FROM nights WHERE NOT courtesy) AS adr_nights,   -- nights with at least one paying booking
         (SELECT COALESCE(sum(total / 1.18 * inside / nights_total), 0) FROM nn WHERE inside > 0) AS night_net,
         (SELECT COALESCE(sum(total * inside / nights_total), 0) FROM nn WHERE inside > 0) AS night_gross,
         (SELECT count(*) FROM h) AS h_count, (SELECT COALESCE(sum(total / 1.18), 0) FROM h) AS h_net, (SELECT COALESCE(sum(total), 0) FROM h) AS h_gross,
         (SELECT count(*) FROM (SELECT room_id, night FROM nights WHERE room_id IS NOT NULL GROUP BY 1, 2 HAVING count(*) > 1) x) AS shared_nights,   -- old rule, for comparison
         (SELECT count(*) FROM (SELECT a.room_id, a.night FROM nights a JOIN nights b ON a.room_id = b.room_id AND a.night = b.night AND a.id < b.id
             WHERE a.date_only_in OR b.date_only_in OR (a.co > a.ci AND b.co > b.ci AND a.ci < b.co AND b.ci < a.co) GROUP BY 1, 2) y) AS dup_nights,
         (SELECT count(*) FROM nn WHERE inside > 0 AND co > ci AND co - ci < INTERVAL '5 minutes') AS short_stays,
         (SELECT count(*) FROM (SELECT id FROM nn WHERE inside > 0 AND co <= ci UNION ALL SELECT id FROM h WHERE co <= ci) y) AS inverted
), m AS (SELECT pd.*, rooms.n AS rooms, rooms.n * pd.days AS avail, agg.* FROM pd, rooms, agg)
SELECT k, v FROM (
  SELECT 10 AS o, 'month' AS k, ms || ' .. ' || me AS v FROM m
  UNION ALL SELECT 11, 'rooms (all rows of hotel_rooms) x days', rooms || ' x ' || days FROM m
  UNION ALL SELECT 20, 'room_nights_available', avail::text FROM m
  UNION ALL SELECT 21, 'room_nights_sold (distinct room+night, night stays)', sold_nights::text FROM m
  UNION ALL SELECT 23, 'courtesy_only_nights (sold nights made only of total_amount = 0 bookings)', (sold_nights - adr_nights)::text FROM m
  UNION ALL SELECT 24, 'adr_nights (sold - courtesy-only)', adr_nights::text FROM m
  UNION ALL SELECT 22, 'night_revenue_net (all night stays, /1.18, prorated)', round(night_net, 2)::text FROM m
  UNION ALL SELECT 30, 'occupancy %', round(100.0 * sold_nights / NULLIF(avail, 0), 2)::text FROM m
  UNION ALL SELECT 31, 'ADR (night revenue / adr_nights)', round(night_net / NULLIF(adr_nights, 0), 2)::text FROM m
  UNION ALL SELECT 33, '  for comparison: ADR with the old denominator (all sold nights)', round(night_net / NULLIF(sold_nights, 0), 2)::text FROM m
  UNION ALL SELECT 32, 'RevPAR', round(night_net / NULLIF(avail, 0), 2)::text FROM m
  UNION ALL SELECT 40, 'hourly_rentals', h_count::text FROM m
  UNION ALL SELECT 41, 'hourly_revenue_net', round(h_net, 2)::text FROM m
  UNION ALL SELECT 42, 'hourly_revenue_gross', round(h_gross, 2)::text FROM m
  UNION ALL SELECT 43, 'hourly_average_ticket_net', round(h_net / NULLIF(h_count, 0), 2)::text FROM m
  UNION ALL SELECT 44, 'hourly_rentals_per_room_per_day', round(h_count::numeric / NULLIF(avail, 0), 4)::text FROM m
  UNION ALL SELECT 50, 'total_revenue_net (nights + hourly)', round(night_net + h_net, 2)::text FROM m
  UNION ALL SELECT 51, 'total_revenue_gross (nights + hourly, total_amount)', round(night_gross + h_gross, 2)::text FROM m
  UNION ALL SELECT 60, 'quality: double bookings (overlapping times or date-only), room-nights', dup_nights::text FROM m
  UNION ALL SELECT 63, '  for comparison: room-nights shared by any 2+ night bookings (old rule)', shared_nights::text FROM m
  UNION ALL SELECT 61, 'quality: night stays shorter than 5 minutes', short_stays::text FROM m
  UNION ALL SELECT 62, 'quality: check-out not after check-in', inverted::text FROM m
) t ORDER BY o;
ROLLBACK;
