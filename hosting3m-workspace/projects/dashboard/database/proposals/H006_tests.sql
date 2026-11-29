-- H006_tests.sql: tests for the INSERT statement of workflows/03-rag-news-intelligence/v6/news-ingest.json and for H006_news_ingest_role.sql / H006_rollback.sql.
-- Run ONLY against a disposable database. It refuses to run unless the session carries an explicit sandbox setting (allowlist guard below), the same pattern as
-- H002_tests.sql to H005_tests.sql. Everything runs in ONE transaction and ends in ROLLBACK (the roles created here disappear with it). If news_articles does not
-- exist it creates a stand-in with the definition the owner reported (id serial, url varchar(2048) NOT NULL UNIQUE, title varchar(255) NOT NULL, source varchar(100),
-- image varchar(2048), published_at timestamptz, created_at timestamptz DEFAULT now(), is_active boolean DEFAULT true) INSIDE the transaction.
-- Needs a superuser (it creates roles and uses SET LOCAL ROLE). Run from this folder:
--   PGOPTIONS='-c h006.sandbox=yes' psql -X -v ON_ERROR_STOP=1 -f H006_tests.sql
-- Part A: the statement (quotes, commas, duplicates, existing url, empty list, over-length, invalid and future dates, NUL and lone surrogate).
-- Part B: which privileges "INSERT ... ON CONFLICT (url) DO NOTHING RETURNING url" really needs (measured, not assumed), and that the H006 role can do nothing else.
\set ON_ERROR_STOP on
\set embedded on
\set apply false
\set rehearse false
\set role news_ingest_test
BEGIN;

DO $$ BEGIN
    IF coalesce(current_setting('h006.sandbox', true), '') <> 'yes' THEN
        RAISE EXCEPTION 'REFUSING TO RUN: this session does not carry the explicit sandbox setting (h006.sandbox=yes). These tests are for a disposable database only.';
    END IF;
    RAISE NOTICE 'PASS T-1: the explicit sandbox setting is present';
END $$;

SELECT (to_regclass('public.news_articles') IS NULL) AS need_structure \gset
\if :need_structure
CREATE TABLE news_articles (id serial PRIMARY KEY, url varchar(2048) NOT NULL UNIQUE, title varchar(255) NOT NULL, source varchar(100), image varchar(2048),
                            published_at timestamptz, created_at timestamptz DEFAULT now(), is_active boolean DEFAULT true);
\endif
CREATE TABLE IF NOT EXISTS unrelated_table (id serial PRIMARY KEY, note text);
INSERT INTO unrelated_table (note) VALUES ('must stay unreachable for the news role');
INSERT INTO news_articles (url, title, source, published_at) VALUES ('https://example.invalid/existing', 'Existing article', 'RSS Feed', '2026-01-01T00:00:00Z');

-- helpers ---------------------------------------------------------------------------------------------------------------------------------
-- ins(p): THE statement of the workflow with the JSON text as $1 (the Postgres node sends one text value); returns OK:<rows given by RETURNING> or the SQLSTATE
CREATE FUNCTION pg_temp.ins(p text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE n bigint := 0; u text;
BEGIN
    FOR u IN EXECUTE 'INSERT INTO news_articles (url, title, source, image, published_at) SELECT r.url, r.title, r.source, NULLIF(r.image, ''''), r.published_at '
                  'FROM jsonb_to_recordset($1::jsonb) AS r(url text, title text, source text, image text, published_at timestamptz) '
                  'ON CONFLICT (url) DO NOTHING RETURNING url' USING p LOOP
        n := n + 1;
    END LOOP;
    RETURN 'OK:' || n;
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE;
END $f$;
-- as_role(role, q): runs q as that role (SET LOCAL ROLE) and returns OK:<rows> or the SQLSTATE
CREATE FUNCTION pg_temp.as_role(r text, q text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE n bigint; res text;
BEGIN
    EXECUTE format('SET LOCAL ROLE %I', r);
    BEGIN
        EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; res := 'OK:' || n;
    EXCEPTION WHEN OTHERS THEN res := SQLSTATE;
    END;
    RESET ROLE;
    RETURN res;
END $f$;
CREATE FUNCTION pg_temp.check(label text, got text, expected text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
    IF got IS DISTINCT FROM expected THEN RAISE EXCEPTION 'FAIL %: expected %, got %', label, expected, got; END IF;
    RAISE NOTICE 'PASS %: %', label, got;
END $f$;

-- PART A: the statement ---------------------------------------------------------------------------------------------------------------------
SELECT pg_temp.check('A1 normal batch of three inserted', pg_temp.ins('[{"url":"https://example.invalid/a","title":"A","source":"RSS Feed","image":"https://example.invalid/i.png","published_at":"2026-11-29T12:00:00.000Z"},{"url":"https://example.invalid/b","title":"B","source":"RSS Feed","image":"https://example.invalid/i.png","published_at":"2026-11-29T12:00:00.000Z"},{"url":"https://example.invalid/c","title":"C","source":"RSS Feed","image":"https://example.invalid/i.png","published_at":"2026-11-29T12:00:00.000Z"}]'), 'OK:3');
SELECT pg_temp.check('A2 the three rows are stored with published_at, is_active true and created_at set',
       (SELECT count(*)::text FROM news_articles WHERE url IN ('https://example.invalid/a','https://example.invalid/b','https://example.invalid/c') AND is_active AND created_at IS NOT NULL AND published_at = '2026-11-29T12:00:00Z'), '3');
-- quotes, commas, backslashes, unicode, SQL-looking text: stored exactly, nothing executed
SELECT pg_temp.check('A3 quotes, commas, backslash, unicode and SQL-looking text', pg_temp.ins($j$[{"url":"https://example.invalid/q?a=1,2&b='x'","title":"It's \"quoted\", with commas, a \\ backslash, ñ, 日本語 and '); DROP TABLE news_articles; --","source":"RSS Feed","image":"https://example.invalid/i.png, x","published_at":"2026-11-29T12:00:00.000Z"}]$j$::text), 'OK:1');
SELECT pg_temp.check('A3b the stored title equals the sent title byte for byte',
       (SELECT title FROM news_articles WHERE url = $u$https://example.invalid/q?a=1,2&b='x'$u$), $t$It's "quoted", with commas, a \ backslash, ñ, 日本語 and '); DROP TABLE news_articles; --$t$);
SELECT pg_temp.check('A3c the table still exists and holds the rows', (SELECT count(*)::text FROM news_articles), '5');
-- duplicates
SELECT pg_temp.check('A4 the same url twice in ONE batch: the first row wins, no error', pg_temp.ins('[{"url":"https://example.invalid/dup","title":"First","source":"RSS Feed","published_at":"2026-11-29T12:00:00Z"},{"url":"https://example.invalid/dup","title":"Second","source":"RSS Feed","published_at":"2026-11-29T12:00:00Z"}]'), 'OK:1');
SELECT pg_temp.check('A4b the stored title is the first one', (SELECT title FROM news_articles WHERE url = 'https://example.invalid/dup'), 'First');
SELECT pg_temp.check('A5 an url that already exists: 0 rows returned, no error', pg_temp.ins('[{"url":"https://example.invalid/existing","title":"Changed title","source":"RSS Feed","published_at":"2026-11-29T12:00:00Z"}]'), 'OK:0');
SELECT pg_temp.check('A5b the existing row is NOT modified', (SELECT title FROM news_articles WHERE url = 'https://example.invalid/existing'), 'Existing article');
SELECT pg_temp.check('A6 an empty list: 0 rows, no error', pg_temp.ins('[]'), 'OK:0');
-- the database refuses what the Code node must never send (so the Code node limits are required, not cosmetic)
SELECT pg_temp.check('A7 a title of 300 characters is refused by the database (22001)', pg_temp.ins(json_build_array(json_build_object('url','https://example.invalid/long-title','title',repeat('x',300),'source','RSS Feed','published_at','2026-11-29T12:00:00Z'))::text), '22001');
SELECT pg_temp.check('A7b a title of exactly 255 characters is accepted', pg_temp.ins(json_build_array(json_build_object('url','https://example.invalid/t255','title',repeat('x',255),'source','RSS Feed','published_at','2026-11-29T12:00:00Z'))::text), 'OK:1');
SELECT pg_temp.check('A7c a source of 101 characters is refused (22001)', pg_temp.ins(json_build_array(json_build_object('url','https://example.invalid/s101','title','T','source',repeat('s',101)))::text), '22001');
SELECT pg_temp.check('A7d a url of 2049 characters is refused (class 22)', substr(pg_temp.ins(json_build_array(json_build_object('url','https://example.invalid/'||repeat('u',2025),'title','T'))::text),1,2), '22');
SELECT pg_temp.check('A7e a url of exactly 2048 characters is accepted', pg_temp.ins(json_build_array(json_build_object('url','https://example.invalid/'||repeat('u',2024),'title','T'))::text), 'OK:1');
SELECT pg_temp.check('A7f an image of 2049 characters is refused (22001)', pg_temp.ins(json_build_array(json_build_object('url','https://example.invalid/i2049','title','T','image',repeat('i',2049)))::text), '22001');
SELECT pg_temp.check('A8 an invalid date is refused (22007)', pg_temp.ins('[{"url":"https://example.invalid/baddate","title":"T","published_at":"not a date"}]'), '22007');
SELECT pg_temp.check('A8b an empty-string date is refused (22007)', pg_temp.ins('[{"url":"https://example.invalid/emptydate","title":"T","published_at":""}]'), '22007');
SELECT pg_temp.check('A9 a future date is ACCEPTED by the database (the Code node must cap it at now)', pg_temp.ins('[{"url":"https://example.invalid/future","title":"T","published_at":"2999-01-01T00:00:00Z"}]'), 'OK:1');
SELECT pg_temp.check('A10 a null url is refused (23502)', pg_temp.ins('[{"url":null,"title":"T"}]'), '23502');
SELECT pg_temp.check('A10b a missing title is refused (23502)', pg_temp.ins('[{"url":"https://example.invalid/notitle"}]'), '23502');
SELECT pg_temp.check('A14 an empty-string image is stored as NULL (NULLIF)', pg_temp.ins('[{"url":"https://example.invalid/emptyimage","title":"T","source":"RSS Feed","image":""}]'), 'OK:1');
SELECT pg_temp.check('A14b the stored image is NULL, not an empty string', (SELECT (image IS NULL)::text FROM news_articles WHERE url = 'https://example.invalid/emptyimage'), 'true');
SELECT pg_temp.check('A14c a non-empty image is kept as sent', pg_temp.ins('[{"url":"https://example.invalid/withimage","title":"T","source":"RSS Feed","image":"https://example.invalid/i.png"}]'), 'OK:1');
SELECT pg_temp.check('A14d the non-empty image is stored unchanged', (SELECT image FROM news_articles WHERE url = 'https://example.invalid/withimage'), 'https://example.invalid/i.png');
SELECT pg_temp.check('A10c null source, image and published_at are accepted', pg_temp.ins('[{"url":"https://example.invalid/nulls","title":"T","source":null,"image":null,"published_at":null}]'), 'OK:1');
SELECT pg_temp.check('A11 a NUL character is refused by jsonb (class 22P)', substr(pg_temp.ins('[{"url":"https://example.invalid/nul","title":"a\u0000b"}]'),1,3), '22P');
SELECT pg_temp.check('A11b a lone surrogate is refused by jsonb (class 22P)', substr(pg_temp.ins('[{"url":"https://example.invalid/sur","title":"a\ud800b"}]'),1,3), '22P');
SELECT pg_temp.check('A12 text that is not JSON is refused (22P02)', pg_temp.ins('not json'), '22P02');
SELECT pg_temp.check('A12b a JSON object instead of an array is refused (22023)', pg_temp.ins('{"url":"https://example.invalid/obj","title":"T"}'), '22023');
SELECT pg_temp.check('A13 a failing batch is all or nothing (one good row and one bad row)', pg_temp.ins('[{"url":"https://example.invalid/good-before-bad","title":"T"},{"url":"https://example.invalid/bad","title":"T","published_at":"bad"}]'), '22007');
SELECT pg_temp.check('A13b the good row of the failed batch is absent', (SELECT count(*)::text FROM news_articles WHERE url = 'https://example.invalid/good-before-bad'), '0');

-- PART B: privileges -----------------------------------------------------------------------------------------------------------------------
-- Probe roles built by hand to MEASURE what the statement needs. NOLOGIN, no password; they disappear with the ROLLBACK.
CREATE ROLE h006_probe_ins NOLOGIN;
GRANT USAGE ON SCHEMA public TO h006_probe_ins;
GRANT INSERT ON news_articles TO h006_probe_ins;
GRANT USAGE ON SEQUENCE news_articles_id_seq TO h006_probe_ins;
CREATE ROLE h006_probe_col NOLOGIN;
GRANT USAGE ON SCHEMA public TO h006_probe_col;
GRANT INSERT ON news_articles TO h006_probe_col;
GRANT SELECT (url) ON news_articles TO h006_probe_col;
GRANT USAGE ON SEQUENCE news_articles_id_seq TO h006_probe_col;
CREATE ROLE h006_probe_noseq NOLOGIN;
GRANT USAGE ON SCHEMA public TO h006_probe_noseq;
GRANT INSERT, SELECT ON news_articles TO h006_probe_noseq;
SELECT pg_temp.as_role('h006_probe_ins', 'INSERT INTO news_articles (url, title) VALUES (''https://example.invalid/p1'', ''T'')') AS ins_only_plain \gset
SELECT pg_temp.as_role('h006_probe_ins', 'INSERT INTO news_articles (url, title) VALUES (''https://example.invalid/p2'', ''T'') ON CONFLICT DO NOTHING') AS ins_only_conflict_noinference \gset
SELECT pg_temp.as_role('h006_probe_ins', 'INSERT INTO news_articles (url, title) VALUES (''https://example.invalid/p3'', ''T'') ON CONFLICT (url) DO NOTHING') AS ins_only_conflict_target \gset
SELECT pg_temp.as_role('h006_probe_ins', 'INSERT INTO news_articles (url, title) VALUES (''https://example.invalid/p4'', ''T'') ON CONFLICT (url) DO NOTHING RETURNING url') AS ins_only_returning \gset
SELECT pg_temp.as_role('h006_probe_col', 'INSERT INTO news_articles (url, title) VALUES (''https://example.invalid/p5'', ''T'') ON CONFLICT (url) DO NOTHING RETURNING url') AS ins_selecturl_returning \gset
SELECT pg_temp.as_role('h006_probe_noseq', 'INSERT INTO news_articles (url, title) VALUES (''https://example.invalid/p6'', ''T'') ON CONFLICT (url) DO NOTHING RETURNING url') AS no_sequence \gset
\echo MEASURED  INSERT only, plain insert                        : :ins_only_plain
\echo MEASURED  INSERT only, ON CONFLICT DO NOTHING (no target)  : :ins_only_conflict_noinference
\echo MEASURED  INSERT only, ON CONFLICT (url) DO NOTHING        : :ins_only_conflict_target
\echo MEASURED  INSERT only, ... RETURNING url                   : :ins_only_returning
\echo MEASURED  INSERT + SELECT(url), ... RETURNING url          : :ins_selecturl_returning
\echo MEASURED  INSERT + SELECT, no USAGE on the sequence        : :no_sequence
SELECT pg_temp.check('B1 INSERT alone is enough for a plain insert', :'ins_only_plain', 'OK:1');
SELECT pg_temp.check('B2 ON CONFLICT (url) needs SELECT on url even without RETURNING: INSERT alone is refused (42501)', :'ins_only_conflict_target', '42501');
SELECT pg_temp.check('B2b ON CONFLICT DO NOTHING WITHOUT a conflict target needs INSERT only (not used by the workflow)', :'ins_only_conflict_noinference', 'OK:1');
SELECT pg_temp.check('B3 RETURNING url with INSERT alone is refused (42501)', :'ins_only_returning', '42501');
SELECT pg_temp.check('B4 INSERT plus SELECT on the url column alone is enough for ON CONFLICT (url) ... RETURNING url', :'ins_selecturl_returning', 'OK:1');
SELECT pg_temp.check('B5 without USAGE on the sequence the insert is refused (42501)', :'no_sequence', '42501');

-- The role of the script ---------------------------------------------------------------------------------------------------------------------
\set apply true
\i H006_news_ingest_role.sql
\set apply false
SELECT pg_temp.check('B6 the statement of the workflow works for the H006 role', pg_temp.as_role(:'role', 'INSERT INTO news_articles (url, title, source, image, published_at) SELECT r.url, r.title, r.source, NULLIF(r.image, ''''), r.published_at FROM jsonb_to_recordset(''[{"url":"https://example.invalid/role1","title":"T","source":"RSS Feed","image":null,"published_at":"2026-11-29T12:00:00Z"}]''::jsonb) AS r(url text, title text, source text, image text, published_at timestamptz) ON CONFLICT (url) DO NOTHING RETURNING url'), 'OK:1');
SELECT pg_temp.check('B6b a repeated url for the H006 role: 0 rows, no error', pg_temp.as_role(:'role', 'INSERT INTO news_articles (url, title) VALUES (''https://example.invalid/role1'', ''T'') ON CONFLICT (url) DO NOTHING RETURNING url'), 'OK:0');
SELECT pg_temp.check('B7 the H006 role cannot UPDATE news_articles (42501)', pg_temp.as_role(:'role', 'UPDATE news_articles SET title = ''x'''), '42501');
SELECT pg_temp.check('B7b the H006 role cannot DELETE from news_articles (42501)', pg_temp.as_role(:'role', 'DELETE FROM news_articles'), '42501');
SELECT pg_temp.check('B7c the H006 role cannot TRUNCATE news_articles (42501)', pg_temp.as_role(:'role', 'TRUNCATE news_articles'), '42501');
SELECT pg_temp.check('B8 the H006 role cannot read another table (42501)', pg_temp.as_role(:'role', 'SELECT * FROM unrelated_table'), '42501');
SELECT pg_temp.check('B8b the H006 role cannot write another table (42501)', pg_temp.as_role(:'role', 'INSERT INTO unrelated_table (note) VALUES (''x'')'), '42501');
SELECT pg_temp.check('B8c the H006 role cannot create a table in public (42501)', pg_temp.as_role(:'role', 'CREATE TABLE public.h006_escape (a int)'), '42501');
SELECT pg_temp.check('B8d the H006 role has no dangerous attribute, can log in and has no password',
       (SELECT (NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AND rolcanlogin AND rolpassword IS NULL)::text FROM pg_authid WHERE rolname = :'role'), 'true');
SELECT pg_temp.check('B8e the H006 role has a statement_timeout of its own', (SELECT count(*)::text FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole WHERE r.rolname = :'role' AND s.setconfig @> ARRAY['statement_timeout=30s']), '1');
-- idempotency and rollback
SELECT md5(string_agg(x::text, '#' ORDER BY x::text)) AS fp_before FROM news_articles x \gset
\set apply true
\i H006_news_ingest_role.sql
\set apply false
SELECT pg_temp.check('B9 a second apply is a no-op on the data', (SELECT md5(string_agg(x::text, '#' ORDER BY x::text)) FROM news_articles x), :'fp_before');
-- state check (embedded: it opens and ends no transaction)
\i H006_state_check.sql
SELECT pg_temp.check('B9b state check: the role is exactly "applied"', :'state', 'applied');
GRANT SELECT ON unrelated_table TO :"role";
\i H006_state_check.sql
SELECT pg_temp.check('B9c state check: an extra plain SELECT on another table is "unexpected"', :'state', 'unexpected');
REVOKE SELECT ON unrelated_table FROM :"role";
GRANT SELECT (note) ON unrelated_table TO :"role";
\i H006_state_check.sql
SELECT pg_temp.check('B9d state check: a column privilege on another table is "unexpected"', :'state', 'unexpected');
REVOKE SELECT (note) ON unrelated_table FROM :"role";
GRANT USAGE ON SEQUENCE unrelated_table_id_seq TO :"role";
\i H006_state_check.sql
SELECT pg_temp.check('B9e state check: a privilege on another sequence is "unexpected"', :'state', 'unexpected');
REVOKE USAGE ON SEQUENCE unrelated_table_id_seq FROM :"role";
\i H006_state_check.sql
SELECT pg_temp.check('B9f state check: back to "applied" after the revokes', :'state', 'applied');
REVOKE INSERT ON news_articles FROM :"role";
\i H006_state_check.sql
SELECT pg_temp.check('B9g state check: a missing privilege is "partial"', :'state', 'partial');
GRANT INSERT ON news_articles TO :"role";
\set apply true
\i H006_rollback.sql
\set apply false
SELECT pg_temp.check('B10 the rollback drops the role', (SELECT count(*)::text FROM pg_roles WHERE rolname = :'role'), '0');
SELECT pg_temp.check('B10b the rollback leaves the rows alone', (SELECT md5(string_agg(x::text, '#' ORDER BY x::text)) FROM news_articles x), :'fp_before');
\set apply true
\i H006_rollback.sql
\set apply false
SELECT pg_temp.check('B10c a second rollback is a no-op', (SELECT count(*)::text FROM pg_roles WHERE rolname = :'role'), '0');
\echo '*** H006 TESTS FINISHED (everything above PASSED; nothing is kept) ***'
ROLLBACK;
