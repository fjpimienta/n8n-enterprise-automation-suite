# Dashboard database proposals

Files in this folder are **proposals**. Nothing here is applied by any workflow, CI job or build; each file is applied by hand, after the owner approves it and a backup has been taken. There is no development database; H001 targets the production database as an isolated test company. Files use the `H###_` prefix (hotel migrations belong to this project; migrations 094, 095 and 106 stay in the agro-erp project as history).

| Proposal | What | Status |
|---|---|---|
| `H001_hotel_test_tenant.sql` | Synthetic hotel test tenant (company, members, rooms, guests, bookings, tickets, inspections) | Applied in production and verified by the owner (owner-reported; the date is not recorded in this file). The test company is flagged as a QA tenant. Dry run, rehearsal, apply, rollback and tests passed in a throwaway local database. |
| `H001_tests.sql` | Tests for H001 (ends in ROLLBACK) | Passed in a throwaway local database. Follow-up: give it the same allowlist guard as `H002_tests.sql` |
| `H001_rollback.sql` | Soft deactivation of the test tenant (no DROP, no DELETE) | Passed in a throwaway local database |
| `H001_state_check.sql` | Read-only state and fingerprint check | Written for the H001 procedure |
| `H001_RUNBOOK.md` | Procedure for the production database (isolated test company, data only) | The procedure written for H001 (how it was executed is not recorded here) |
| `H002_id_company_constraints.sql` | Batch 1 of the `id_company` hardening of the hotel tables, additive only: `NOT NULL`, indexes, foreign keys (RESTRICT) and per-company unique constraints next to the global ones | **Applied in production on 2026-11-28 by the owner and verified (batch 1); the day of watching is pending.** Dry run, rehearsal, apply, tests, rollback and state check also passed in a throwaway PostgreSQL 15.4 container, and the full cycle was run on a restored copy first. |
| `H002_tests.sql` | Tests for H002 (disposable database only, ends in ROLLBACK) | Passed in throwaway containers; never run in production (by design) |
| `H002_rollback.sql` | Drops exactly what H002 created and restores nullability; never touches a row | Run on the restored copy and in throwaway containers; not run in production |
| `H002_state_check.sql` | Read-only: which of the four parts are applied | Used in production before and after the apply |
| `H002_RUNBOOK.md` | Procedure for the production database | Followed by the owner on 2026-11-28; corrected afterwards to match what was actually run |
| `H003_drop_global_guest_room_uniques.sql` | Batch 2, step 2: drops ONLY the three global unique constraints (`room_number`, `email`, `doc_id`) that H002 left next to the per-company ones | Applied in production on 2026-11-29 (owner-reported); see section 9 of `docs/changes/2026-11-29_id-company-batch2-prep.md`. Dry run, rehearsal, apply, tests, rollback and state check passed in throwaway PostgreSQL 15.4 containers. |
| `H003_tests.sql` | Tests for H003 (disposable database only, ends in ROLLBACK; allowlist setting `h003.sandbox`) | Passed in throwaway containers; never run in production (by design) |
| `H003_rollback.sql` | Recreates the three global constraints only if no duplicate exists; never deletes or merges a row | Passed in throwaway containers; not run in production |
| `H003_state_check.sql` | Read-only: whether the three global constraints exist | Written for H003 |
| `H003_RUNBOOK.md` | Procedure for H003 and the sequence of steps 1 and 2 as one unit, with a clock | Sequence executed on 2026-11-29 (owner-reported); see section 9 of `docs/changes/2026-11-29_id-company-batch2-prep.md` |
| `H004_drop_id_company_defaults.sql` | Batch 2, step 3: drops ONLY the `DEFAULT 1` of `id_company` on the seven hotel tables that still have it (an insert without `id_company` then fails with `23502` instead of landing in company 1). Hard preconditions: H002 and H003 applied | File only, not applied. Not before batch 2 is closed and the prerequisite checklist of `H004_RUNBOOK.md` is signed. Dry run, rehearsal, apply, tests, rollback and state check passed in throwaway PostgreSQL 15.4 containers. |
| `H004_tests.sql` | Tests for H004 (disposable database only, ends in ROLLBACK; allowlist setting `h004.sandbox`) | Passed in throwaway containers; never run in production (by design) |
| `H004_rollback.sql` | Restores `DEFAULT 1` on the seven columns; never touches a row | Passed in throwaway containers; not run in production |
| `H004_state_check.sql` | Read-only: how many of the seven defaults exist, and the H002/H003 prerequisites | Written for H004 |
| `H004_RUNBOOK.md` | Procedure for H004: prerequisite checklist, restored-copy rehearsal on the exact production image, clock, post-checks, day of watching | Pending approval of each step |
