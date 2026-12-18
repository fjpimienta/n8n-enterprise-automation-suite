-- H012_reconciliation_entries.sql  (PROPOSAL: not applied anywhere)
-- Registers, in hotel_cash_movements, the entries that make the ledger reach the REAL balances at a cut-off day, with nothing hidden:
--   * ONE derived calibration transfer between the accounts (TRANSFER_CASH_TO_BANK, or TRANSFER_BANK_TO_CASH when the number comes out negative), and
--   * ONE ADJUSTMENT on BANK: the unexplained difference, in its own visible row.
-- Both rows are flagged derived = true and carry an explicit note (in Spanish, prefix 'H012'; the idempotency check matches note LIKE 'H012%', so rows written by earlier runs with the English text are still recognised). The numbers are COMPUTED here with the same rules as the app, never typed in by hand:
--   B0 / C0 = BANK / CASH balances at the end of :cutoff, accounting from 2026-01-01 with opening 0:
--     + payments (hotel_booking_payments, bookings not cancelled): cash -> CASH; transfer, credit_card -> BANK
--     - expenses (status APPROVED): Efectivo -> CASH; Transferencia, Tarjeta Corp -> BANK   (CAPEX and tanda payments reduce the balance too)
--     + capital rows: only "Cobro de Tanda..." is accepted (CASH); any other capital row aborts
--     + any ledger rows already registered up to the cut-off (real deposits/withdrawals the owner recorded first; OPENING and ADJUSTMENT by their account)
--   x = C0 - :cash   (cash that must have moved to the bank)         a = :bank - B0 - x   (unexplained difference, on BANK)
--   so that  B0 + x + a = :bank  and  C0 - x = :cash.   Variables: company, cutoff (YYYY-MM-DD), bank, cash (real balances). Optional: expect_transfer,
--   expect_adjustment (the numbers the owner computed in advance; the script aborts when the computed values differ).
-- It aborts when: a payment method or an expense method is unknown, a capital row is not the tanda, derived entries of this script already exist (idempotent: second
-- run says "already applied"), or the final balances do not equal the real ones to the cent. Only INSERTs into hotel_cash_movements.
-- Modes: (default) DRY RUN (prints B0, C0, x, a; writes nothing, no lock) | rehearse=true (ROLLBACK) | apply=true (COMMIT). ONE transaction, lock_timeout 5s.
-- Usage:  psql -X -v ON_ERROR_STOP=1 -v company=1 -v cutoff=2026-12-10 -v bank=<BANK_BALANCE> -v cash=<CASH_BALANCE> [-v expect_transfer=<T printed by a dry run without expect_*> -v expect_adjustment=<A printed by a dry run without expect_*>] \
--              [-v rehearse=true | -v apply=true] -f H012_reconciliation_entries.sql
\if :{?embedded}
\else
\set ON_ERROR_STOP on
\endif
\if :{?apply}
\else
\set apply false
\endif
\if :{?rehearse}
\else
\set rehearse false
\endif
\if :{?company}
\else
\set company ''
\endif
\if :{?cutoff}
\else
\set cutoff ''
\endif
\if :{?bank}
\else
\set bank ''
\endif
\if :{?cash}
\else
\set cash ''
\endif
\if :{?expect_transfer}
\else
\set expect_transfer ''
\endif
\if :{?expect_adjustment}
\else
\set expect_adjustment ''
\endif
\if :{?embedded}
\else
BEGIN;
\endif
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('h012.apply', :'apply', true) AS apply, set_config('h012.rehearse', :'rehearse', true) AS rehearse, set_config('h012.company', :'company', true) AS company,
       set_config('h012.cutoff', :'cutoff', true) AS cutoff, set_config('h012.bank', :'bank', true) AS bank, set_config('h012.cash', :'cash', true) AS cash,
       set_config('h012.expect_transfer', :'expect_transfer', true) AS et, set_config('h012.expect_adjustment', :'expect_adjustment', true) AS ea, set_config('h012.noop', 'false', true) AS noop;

-- Balances of one company at the end of a day (same rules as the app). Raises on anything it cannot classify.
CREATE OR REPLACE FUNCTION pg_temp.h012_balances(p_co integer, p_cutoff date, OUT bank numeric, OUT cash numeric) LANGUAGE plpgsql AS $f$
DECLARE n bigint;
BEGIN
    SELECT count(*) INTO n FROM public.hotel_expenses e WHERE e.id_company = p_co AND upper(btrim(e.status)) = 'APPROVED' AND e.expense_date::date BETWEEN date '2026-01-01' AND p_cutoff
       AND e.payment_method IS DISTINCT FROM 'Efectivo' AND e.payment_method IS DISTINCT FROM 'Transferencia' AND e.payment_method IS DISTINCT FROM 'Tarjeta Corp';
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % approved expense(s) have a payment method other than Efectivo/Transferencia/Tarjeta Corp. Nothing was changed.', n; END IF;
    SELECT count(*) INTO n FROM public.hotel_capital_injections c WHERE c.id_company = p_co AND c.injection_date BETWEEN date '2026-01-01' AND p_cutoff
       AND translate(lower(btrim(c.description)), 'áéíóú', 'aeiou') NOT LIKE 'cobro de tanda%';
    IF n <> 0 THEN RAISE EXCEPTION 'ABORT: % capital row(s) are not the tanda collection ("Cobro de Tanda..."). Classify them first. Nothing was changed.', n; END IF;

    SELECT coalesce(sum(x.m) FILTER (WHERE x.acc = 'BANK'), 0), coalesce(sum(x.m) FILTER (WHERE x.acc = 'CASH'), 0) INTO bank, cash FROM (
        SELECT CASE WHEN p.method = 'cash' THEN 'CASH' ELSE 'BANK' END AS acc, p.amount AS m
          FROM public.hotel_booking_payments p JOIN public.hotel_bookings b ON b.id = p.booking_id AND b.id_company = p.id_company
         WHERE p.id_company = p_co AND lower(btrim(coalesce(b.status, ''))) <> 'cancelled' AND p.paid_at BETWEEN date '2026-01-01' AND p_cutoff
        UNION ALL
        SELECT CASE WHEN e.payment_method = 'Efectivo' THEN 'CASH' ELSE 'BANK' END, -e.amount
          FROM public.hotel_expenses e WHERE e.id_company = p_co AND upper(btrim(e.status)) = 'APPROVED' AND e.expense_date::date BETWEEN date '2026-01-01' AND p_cutoff
        UNION ALL
        SELECT 'CASH', c.amount FROM public.hotel_capital_injections c WHERE c.id_company = p_co AND c.injection_date BETWEEN date '2026-01-01' AND p_cutoff
        UNION ALL
        SELECT m.account, m.amount FROM public.hotel_cash_movements m WHERE m.id_company = p_co AND m.movement_date >= date '2026-01-01' AND m.movement_date <= p_cutoff AND m.type IN ('OPENING', 'ADJUSTMENT')
        UNION ALL
        SELECT 'BANK', CASE m.type WHEN 'TRANSFER_CASH_TO_BANK' THEN m.amount ELSE -m.amount END FROM public.hotel_cash_movements m
         WHERE m.id_company = p_co AND m.movement_date >= date '2026-01-01' AND m.movement_date <= p_cutoff AND m.type IN ('TRANSFER_CASH_TO_BANK', 'TRANSFER_BANK_TO_CASH')
        UNION ALL
        SELECT 'CASH', CASE m.type WHEN 'TRANSFER_CASH_TO_BANK' THEN -m.amount ELSE m.amount END FROM public.hotel_cash_movements m
         WHERE m.id_company = p_co AND m.movement_date >= date '2026-01-01' AND m.movement_date <= p_cutoff AND m.type IN ('TRANSFER_CASH_TO_BANK', 'TRANSFER_BANK_TO_CASH')
    ) x;
END $f$;

DO $$
DECLARE
    v_apply    boolean := current_setting('h012.apply')::boolean;
    v_rehearse boolean := current_setting('h012.rehearse')::boolean;
    v_co       integer; v_cut date; v_bank numeric; v_cash numeric;
    b0 numeric; c0 numeric; x numeric; a numeric; b1 numeric; c1 numeric;
    v_et text := current_setting('h012.expect_transfer'); v_ea text := current_setting('h012.expect_adjustment');
    v_write boolean;
    fp0 text; fp1 text;
BEGIN
    IF v_apply AND v_rehearse THEN RAISE EXCEPTION 'ABORT: apply=true and rehearse=true cannot be combined.'; END IF;
    IF current_setting('h012.company') !~ '^[0-9]+$' OR current_setting('h012.cutoff') !~ '^\d{4}-\d{2}-\d{2}$'
       OR current_setting('h012.bank') !~ '^-?[0-9]+(\.[0-9]{1,2})?$' OR current_setting('h012.cash') !~ '^-?[0-9]+(\.[0-9]{1,2})?$' THEN
        RAISE EXCEPTION 'ABORT: -v company, cutoff (YYYY-MM-DD), bank and cash (numbers with up to 2 decimals) are required. Nothing was changed.';
    END IF;
    v_co := current_setting('h012.company')::integer; v_cut := current_setting('h012.cutoff')::date;
    v_bank := current_setting('h012.bank')::numeric; v_cash := current_setting('h012.cash')::numeric;
    v_write := v_apply OR v_rehearse;
    IF to_regclass('public.hotel_cash_movements') IS NULL OR to_regclass('public.hotel_booking_payments') IS NULL THEN RAISE EXCEPTION 'ABORT: H010 (and H011) must be applied first. Nothing was changed.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.companys WHERE id_company = v_co) THEN RAISE EXCEPTION 'ABORT: company % does not exist. Nothing was changed.', v_co; END IF;
    IF v_write THEN LOCK TABLE public.hotel_cash_movements IN SHARE ROW EXCLUSIVE MODE; END IF;

    IF EXISTS (SELECT 1 FROM public.hotel_cash_movements WHERE id_company = v_co AND derived AND note LIKE 'H012%') THEN
        PERFORM set_config('h012.noop', 'true', true);
        RAISE NOTICE 'H012: already applied (derived entries exist for company %). Nothing was changed.', v_co;
        RETURN;
    END IF;

    SELECT md5(coalesce(string_agg(m::text, '#' ORDER BY m::text), '')) INTO fp0 FROM public.hotel_cash_movements m WHERE m.id_company <> v_co;
    SELECT s.bank, s.cash INTO b0, c0 FROM pg_temp.h012_balances(v_co, v_cut) s;
    x := round(c0 - v_cash, 2);
    a := round(v_bank - b0 - x, 2);
    RAISE NOTICE 'H012 company % at end of %: BANK computed % (real %), CASH computed % (real %), TOTAL computed % (real %).', v_co, v_cut, b0, v_bank, c0, v_cash, b0 + c0, v_bank + v_cash;
    RAISE NOTICE 'H012 derived entries: calibration transfer % (positive = cash to bank), reconciliation adjustment % on BANK.', x, a;
    IF v_et <> '' AND x <> v_et::numeric THEN RAISE EXCEPTION 'ABORT: computed transfer % differs from the expected %. Nothing was changed.', x, v_et; END IF;
    IF v_ea <> '' AND a <> v_ea::numeric THEN RAISE EXCEPTION 'ABORT: computed adjustment % differs from the expected %. Nothing was changed.', a, v_ea; END IF;
    IF NOT v_write THEN RAISE NOTICE 'H012 dry run: nothing written. No lock was taken.'; RETURN; END IF;

    IF x > 0 THEN
        INSERT INTO public.hotel_cash_movements (id_company, movement_date, type, account, amount, derived, note)
        VALUES (v_co, v_cut, 'TRANSFER_CASH_TO_BANK', NULL, x, true, 'H012 DERIVADO: traspaso de calibración de efectivo a banco para que el libro llegue a los saldos reales al ' || v_cut || '. No es un depósito registrado.');
    ELSIF x < 0 THEN
        INSERT INTO public.hotel_cash_movements (id_company, movement_date, type, account, amount, derived, note)
        VALUES (v_co, v_cut, 'TRANSFER_BANK_TO_CASH', NULL, -x, true, 'H012 DERIVADO: traspaso de calibración de banco a efectivo para que el libro llegue a los saldos reales al ' || v_cut || '. No es un retiro registrado.');
    END IF;
    IF a <> 0 THEN
        INSERT INTO public.hotel_cash_movements (id_company, movement_date, type, account, amount, derived, note)
        VALUES (v_co, v_cut, 'ADJUSTMENT', 'BANK', a, true, 'H012 DERIVADO: diferencia sin explicar entre el saldo calculado y el real al ' || v_cut || ' (se muestra aparte, nunca oculta).');
    END IF;

    SELECT s.bank, s.cash INTO b1, c1 FROM pg_temp.h012_balances(v_co, v_cut) s;
    IF b1 <> v_bank OR c1 <> v_cash THEN RAISE EXCEPTION 'ABORT: after the entries BANK=% CASH=% but the real balances are % / %. Nothing was changed.', b1, c1, v_bank, v_cash; END IF;
    SELECT md5(coalesce(string_agg(m::text, '#' ORDER BY m::text), '')) INTO fp1 FROM public.hotel_cash_movements m WHERE m.id_company <> v_co;
    IF fp1 IS DISTINCT FROM fp0 THEN RAISE EXCEPTION 'ABORT: ledger rows of another company changed. Nothing was changed.'; END IF;
    RAISE NOTICE 'H012: entries written; the ledger now gives BANK % and CASH % at the end of %.', b1, c1, v_cut;
END $$;

-- @@FINALIZE
\if :{?embedded}
\else
SELECT coalesce(current_setting('h012.noop', true), '') = 'true' AS h012_noop \gset
\if :h012_noop
ROLLBACK;
\echo 'H012: already applied, nothing changed'
\elif :apply
COMMIT;
\echo '*** H012 COMMITTED ***'
\elif :rehearse
ROLLBACK;
\echo '*** H012 REHEARSAL: the full path ran and was rolled back ***'
\else
ROLLBACK;
\echo '*** H012 DRY RUN: rolled back, nothing changed ***'
\endif
\endif
