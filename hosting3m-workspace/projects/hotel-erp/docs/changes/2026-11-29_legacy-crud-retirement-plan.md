# Change record: plan and evidence for retiring the legacy CRUD engines (CRUD 1.0, v2/v3, v4)

Date: 2026-11-29. Branch: `docs/legacy-crud-retirement-plan`. Documentation only: no workflow, SQL, edge-rule or n8n change was made in this session. **Updated 2026-11-30:** section 11 records the early close of the v3 CRUD watch, the unpublish of the v3 Build Query engine and the status of every step.

## 1. Goal, scope and decisions already taken

Goal: record the plan and the evidence to retire the older generic CRUD engines (CRUD 1.0, CRUD-Delete, v2, v3/CRUD, v4/CRUD) safely, so that every live caller either has moved to a maintained path or is shown to be gone. A security review of these engines was carried out and is tracked privately; this record contains no findings.

Decisions (owner, 2026-11-29):
- **P5:** the `employee_credentials` exception is removed first from the edge rule "Fence legacy CRUD engines" (owner-run, reversible). **Already in place and verified on 2026-11-29; see section 8.**
- **P6:** the shared token-validation sub-workflow `v3/SW ValidaToken` is **never retired** (the v5 and v6 engines call it).
- News ingestion moves to a **dedicated workflow** with its own database credential and `ON CONFLICT (url)`, like the public `v6/news` workflow.
- The legacy contact webhooks can be retired **without migrating data**; the `customers` table stays.
- Engines are **deactivated, never deleted**, in this order: CRUD-Delete, v2/v3, v4, CRUD 1.0, with a clean week of watching between steps. (Exception recorded on 2026-11-30: the watch week of the v3 CRUD engine was closed early by owner decision; see section 11.)

Out of scope here: the v5/v6 engines, the public site workflows (`v6/contact`, `v6/news`, `v6/plans`, already independent of the legacy engines), and the open issue in section 6.

## 2. Step 0 evidence (owner-reported, 2026-11-29)

Source: edge analytics, last 30 days, filter: path contains `/crud/`, not `/crud/v5/`, not `/crud/v6/`.

- **70 requests:** 10 blocked (all the owner's own probe path from the H002 work), 60 served by the origin; **0 blocked from the VPS since the fence was enabled**.
- **Served paths:** `v3/news_articles` 30, `v4/customers` 10, `v3/users` 10, `v4/zz_h002_probe` 10 (owner's probe). **Zero requests to `employee_credentials` in 30 days.**
- **Sources:** `<VPS_PUBLIC_IP>` 40 requests (n8n calling its own public hostname, so internal callers **do** pass through the edge when they use the public hostname); `<OWNER_HOME_IPV6>` 20 requests (the owner's own tests). Host: the n8n hostname only. Peaks on Nov 17-21 and a final interval on Nov 28-29.
- **Static search of the live workflow nodes (owner-reported):**
  - no workflow references `crud/v3/users`;
  - `crud/v3/news_articles` is referenced only by `v3/news`, `v3/OmniChannel` and `v4/OmniChannel` (all inactive; `v4/OmniChannel` last updated 2026-11-25);
  - `/crud/v4/customers` is referenced by `Mayo Contact` (active, allowed by the fence) and `v4/Contact` (inactive).

Repository evidence (checked in this session by reading the exports): no frontend application calls the legacy engines in production. The public site calls only the dedicated `v6/contact`, `v6/news` and `v6/plans` workflows; the hotel and agro applications use v5 and v6; the legacy `pista-hielo` application and a local-development URL in the dashboard are the only other references (neither is a production caller).

## 3. Evidence limits (not verified)

- n8n keeps executions only since 2026-11-22, so the callers of the Nov 17-21 traffic are **not identified**. The origin of the 10 `v3/users` requests is **not confirmed**.
- Edge analytics are sampled and cannot see callers that use an internal address (those never reach the edge). Paths are case-sensitive.
- The repository exports and the live workflows differ in at least one place (the repo's `v4/news` export calls the v3 route, the owner reports the v4 engine); the live nodes were **not exported** for this record.
- Not verified: whether any `v2/v3/v4/OmniChannel` version is active (the owner's static search shows them inactive); who reads the `customers` table; the live model-registry rows for `customers` and `news_articles`; the nodes of CRUD-Delete and of its helper workflows, which have no export in the repository; third-party or mobile clients.

## 4. Step plan

Legend: **Owner** = done by the owner in n8n, Plesk or the edge dashboard; **Claude Code** = a repository file or document prepared for review.

| Step | Action | Who | Reversibility | Success check |
|---|---|---|---|---|
| 1 | Remove the `employee_credentials` exception from the fence rule | Owner | Re-add the exception | Zero requests to that path in edge analytics (already 0 in 30 days); no new error executions; Security Events show only expected blocks |
| 2 | Move the system callers: build the dedicated news ingestion workflow (own credential, parameterised SQL, `ON CONFLICT (url)`); same for OmniChannel only if it turns out to be needed | Claude Code prepares the workflow JSON and runbook under the n8n 2.x procedure; Owner imports and publishes | Re-activate the old workflow; the new one is deactivated | Compare queries show the same new rows from both paths for a short overlap; no duplicate `url` rows; no error executions |
| 3 | Deactivate (never delete), one engine at a time: CRUD-Delete, v2/v3, v4, CRUD 1.0, with a clean week between steps | Owner | Re-activate the workflow in the editor | After each step, a week with no error executions, no blocked or 404 requests from known callers, and the contact and news data still arriving |
| 4 | Tighten the fence: after all engines are inactive and a clean week of Security Events, remove the remaining exceptions so every `/crud/` path except v5/v6 is blocked; keep the rule afterwards | Owner | Re-add the exceptions | Security Events clean for a week; no legitimate caller blocked |
| 5 | Remove the model auto-registration chain from v6 | Claude Code prepares a **separate** change with its tests; Owner deploys under the n8n runbook | Re-import the backup of the previous version | agro-erp smoke tests pass; model registry unchanged after a call to an unknown table |
| 6 | Repository hygiene: banners on the legacy READMEs and exports ("retired, inactive, fenced"), fix the example calls in the legacy docs, change record | Claude Code | Revert the pull request | Documents match the live state; no export is deleted |

What to watch during every step: n8n error executions of the affected callers, edge Security Events, and the contact and news data. Before step 2, the owner provides sanitised exports of the live `Mayo Contact`, `v4/news` and (if active) `v4/OmniChannel` workflows, and the live model-registry rows for the affected models, so the repository can be aligned with what runs. The status of each step, with dates, is in section 11.

Tenant context: every legacy caller found either hardcodes a company or sends none. For `news_articles` and `customers` the tenant model is **not verified**; if it stays ambiguous when step 2 is designed, the design stops and asks.

## 5. What the legacy engines provide that the maintained engines do not

- Insert de-duplication by `url` (CRUD 1.0 only): v5 and v6 conflict on the primary key, so the dedicated news workflow carries its own `ON CONFLICT (url)`.
- A smart upsert key (`doc_id` or `email`) in v3/v4: no maintained caller needs it; since H003 it would fail anyway on the hotel tables.
- Query operators, ordering and soft delete exist in v5 and v6.
- CRUD-Delete: the repository export of its helper (v2 `Build Query`) does not implement a real delete; the live helper nodes are **not verified**.

## 6. Separate open issue (not part of this plan)

News ingestion has inserted nothing since 2026-01-31 (owner-reported). The cause is **not verified** and must be investigated separately; it must not be mixed with the retirement steps above. **Update:** a probable cause was found on 2026-11-29; see section 9 (the finding also affects Step 2 of this plan).

## 7. Files, rollback, gaps

- Files: this record only (`hosting3m-workspace/projects/hotel-erp/docs/changes/2026-11-29_legacy-crud-retirement-plan.md`). The proposals `README.md` lists only database proposal files, not change records, so it was **not touched**. DB changes: none. n8n workflows and MCP tools: none. Frontend, build configurations, environment files, PWA files: none. Live systems: none.
- Rollback of this change: revert the pull request.
- Objects in the live system but not in the repository: the live `Mayo Contact` workflow, CRUD-Delete and its helpers, the model-registry rows (identified from owner-reported results; not re-checked here).
- Mismatches with ARCHITECTURE.md, CLAUDE.md and schema docs: not checked beyond keyword reads; a full read was **not done**.
- Policy check: documentation only; no UI, service worker, manifest, money, tax or invoicing file changed; no SQL.

## 8. Corrections and execution log (owner-reported, 2026-11-29, later the same day)

- **P5 / Step 1 were already in place and verified:** the live fence expression has no `employee_credentials` exception. A request to that path is blocked at the edge (403), and a control path that the fence allows reaches n8n (404).
- **CRUD 1.0, CRUD-Delete and the legacy contact webhook "Contact Hosting3m" were not live:** their `active` flag was stale (no active version, no registered webhooks). **Method:** in n8n 2.x use `activeVersionId` and the `webhook_entity` table, not the `active` column.
- **Live legacy endpoints on 2026-11-29:** v3/CRUD, v4/CRUD and the "Mayo Contact" webhook. v3/Build Query and v4/Build Query are sub-workflows (sole callers: v3/CRUD and v4/CRUD respectively). **Correction (see section 9):** v4/news is a live caller of the v4 CRUD route for `news_articles` (its Insert and Check Article Exists nodes); it only looked independent because its schedule path is broken and never reaches them. An earlier version of this record said the opposite; that was wrong.
- **Origin of the `news_articles` traffic identified:** v4/OmniChannel (scheduled daily around midday UTC from Nov 23 to Nov 25, every scheduled run ended in error, plus two manual runs on Nov 25; inactive since). n8n calls its own public hostname, so internal callers do pass through the edge. **Origin of the 10 `v3/users` requests: still not confirmed** (before the n8n execution retention). This corrects the "not identified" wording of section 3 for the news traffic only.
- **Step 2 is NOT empty (corrected, see section 9):** the Insert call of v4/news must be moved to a dedicated news workflow (own credential, parameterised SQL, `ON CONFLICT (url)`) before v4/CRUD can be unpublished. An earlier version of this record said Step 2 had no live callers to move; that was wrong.
- **Step 3 progress:** v3/CRUD was unpublished on 2026-11-29 (owner-run; verified: no active version, no webhooks, v5 and v6 engines unchanged). Week of watching until 2026-12-06 (n8n error executions, edge Security Events, contact and news data). v3/Build Query stays published until the week closes. Rollback: republish v3/CRUD. **Update 2026-11-30: the watch week was closed early and v3/Build Query was unpublished the same day; see section 11.**
- Not recorded: the exact time of the unpublish; whether anything posts to "Mayo Contact" (zero executions since the n8n retention starts, not verified beyond that).
- **Dedicated news ingestion applied (owner-run, later the same day):** the database role of `H006_*` was applied in production (dry run, rehearsal and apply; state check `applied`), the workflow `v6/news-ingest` was imported and published, and its first manual run (directly on the production credential) inserted 10 rows with real article dates and titles without markup. Details and deviations: `2026-11-29_news-ingest-prep.md` (section "Applied") and `workflows/03-rag-news-intelligence/v6/NEWS_INGEST_RUNBOOK.md`.
- The legacy `v4/news` was **not** touched (still published, still not producing rows).

## 9. News ingestion finding (owner-reported, 2026-11-29)

**Facts.** The workflow `v4/news` is published. Schedule path: a trigger at 6 AM and 2 PM local time (12:00 and 20:00 UTC) → Set User → Genera Token → Image Generated → Url Generated (eight public RSS feeds) → RSS Read → SplitInBatches (batch size 20) → Filter News (topic filter) → Config Data → Insert → back to SplitInBatches. Webhook path: Webhook Noticias → Verify Token → If → Check Article Exists → Validate Article Check → respond. The Insert and Check Article Exists nodes call the v4 CRUD route for `news_articles` through the public n8n hostname (the edge fence allows paths ending in `/news_articles`).

**Probable root cause.** SplitInBatches is node version 3 (n8n 2.29.0) but is wired with the old semantics: only output 0 ("done") is connected, to Filter News; output 1 ("loop") is connected to nothing. Filter News therefore never runs, and every scheduled run ends with status success after RSS Read and SplitInBatches. Other workflows wire the node correctly (one uses output 1; the v1 news workflow uses node version 1). **When the wiring broke is not verified** (an n8n upgrade changing the node version is a possibility, not verified).

**Second defect, found later the same day (verified on n8n 2.29.0 in a throwaway container).** The `RSS Read` node (version 1) reads only the **first** input item, so the legacy flow could only ever read **one** feed, even when its loop was wired correctly. This may also explain feeds that looked empty: the others were never requested.

**Evidence.** In the last six scheduled runs the stored executions contain Url Generated, Image Generated, RSS Read and SplitInBatches but never Filter News, Config Data or Insert, and no article links of any source. The feeds are reachable from the server and from the n8n container with identical results: six of the eight return items; two return none (one site answers 200 with a page that has no feed items; one search feed is valid but empty).

**Consequences.**
- The zero executions of v4/CRUD in the last week are explained by this bug, **not** by v4/news being independent of v4/CRUD.
- v4/CRUD cannot be unpublished before the Insert call of v4/news is moved, so Step 2 stays in the plan: the dedicated news workflow is still required.
- The schedule path has no duplicate check (Check Article Exists exists only on the webhook path). How v4/CRUD handles a repeated URL is **not verified**.
- Rewiring v4/news now would reactivate ingestion through a legacy engine, so it was **not** done.

**Decision (owner).** Document today; build the dedicated news workflow when the owner is back; do not rewire v4/news.

**Pending / not verified:** the repeated-URL behaviour of v4/CRUD; when the wiring broke; whether the feeds that looked empty return items when each is requested (the per-feed counts of the new workflow will show it). The dedicated workflow now exists (section 10).

## 10. Dedicated news workflow: links and the effect on Step 2

- Change record: `2026-11-29_news-ingest-prep.md` (including its section "Applied"). Runbook: `workflows/03-rag-news-intelligence/v6/NEWS_INGEST_RUNBOOK.md`. Database files: `database/proposals/H006_*`.
- **Step 2 now depends on one clean week of the new workflow** (owner-reported start: the first scheduled runs of 2026-11-30; not yet verified). A clean week means: no error execution of the new workflow, a run summary on every scheduled run, new rows each day, and no error from the Global Error Handler for it.
- After that week, in this order, each step deactivating and never deleting, with its own watching: unpublish `v4/news`, then `v4/CRUD` and `v4/Build Query` (as in Step 3). Rollback of each step: publish the workflow again. The earliest date for the first of these steps is 2026-12-07 (owner-reported start of the clean week: 2026-11-30); see section 11 for the status.
- Not verified yet: the scheduled runs, the per-feed counts of the run summary, and the comparison of the downloaded workflow with the repository JSON.

## 11. Execution log of 2026-11-30 and status of the steps (owner-reported)

- **The watch week of the v3 CRUD engine was closed early (owner decision, 2026-11-30): it is not used.** Evidence: since it was unpublished (2026-11-29) no execution of the OmniChannel workflows or of any other v3 workflow ran, apart from the three v3 authentication workflows, and there were no n8n error executions. **Caveat kept:** a call to an unpublished engine is blocked at the edge by the "Fence legacy CRUD engines" rule and leaves no trace in n8n, so only the edge security events could show a caller; **they have not been reviewed yet**. Reversible: publish the engine again.
- **The v3 Build Query engine was unpublished on 2026-11-30** (never deleted; rollback: publish it again). **Verified that no live workflow calls it:** the only live workflow that references a Build Query engine is the v4 CRUD engine, which calls the v4 Build Query. Verified by active version (not by the `active` flag): the v3 CRUD and v3 Build Query engines have none; the v4 CRUD, v4 Build Query, v4 news and the new v6 news ingestion workflows are still live.
- **The three v3 authentication workflows stay live on purpose** (dashboard login and token validation); they are not part of this retirement (decision P6).

| Step | Status | Date |
|---|---|---|
| 1. Remove the `employee_credentials` exception | **Done**, verified | 2026-11-29 |
| 2. Move the system callers (dedicated news ingestion) | **Done** (workflow and database role applied); its **clean week is in progress** | applied 2026-11-29; clean week started 2026-11-30 |
| 3. CRUD 1.0, CRUD-Delete | **Nothing to do**: not live | verified 2026-11-29 |
| 3. v3 CRUD | **Done**: unpublished; watch closed early | unpublished 2026-11-29; closed 2026-11-30 |
| 3. v3 Build Query | **Done**: unpublished, no live caller | 2026-11-30 |
| 3. v4 news | **Scheduled**, only after one clean week of the new news workflow | not before 2026-12-07 |
| 3. v4 CRUD and v4 Build Query | **Scheduled**, after v4 news, each with its own watching, verified by active version, never deleted | after v4 news |
| 3. "Mayo Contact" (legacy contact webhook on the v4 engine) | **Pending decision** | open |
| 4. Tighten the edge fence | **Pending**: after all engines are inactive and a clean week of security events | after step 3 |
| 5. Remove the model auto-registration from v6 | **Pending**: separate change, after the legacy engines are retired | open |
| 6. Repository hygiene | **Pending**: banners, corrected examples; this record is updated as steps close | open |

Next steps, from 2026-12-07 and only after one clean week of the new v6 news ingestion workflow: unpublish v4 news, then v4 CRUD and v4 Build Query, verifying by active version and never deleting; then tighten the edge fence (step 4). The edge security events of the whole period are reviewed before step 4.

## 12. Status read on 2026-12-29 (owner-run, read-only query by active version)

- **The remaining steps have not been executed.** `v4/news`, `v4/CRUD`, `v4/Build Query` and `v4/Normalize` are still published, although they could be unpublished from 2026-12-07.
- The replacement works: `v6/news-ingest` ran the same day with no error executions. `v4/news` also ran the same day, on its schedule.
- `v4/CRUD`, `v4/Build Query` and `v4/Normalize` have no executions in the retained history. `Mayo Contact` is published and has none either; it calls `v4/CRUD`, so it stops working when that engine is unpublished.
- The v3 engines, CRUD 1.0 and CRUD-Delete are not published. The v3 authentication workflows are, on purpose (decision P6).
- Order that remains: `v4/news`, then `Mayo Contact` (owner decision) and `v4/CRUD`, then `v4/Build Query` and `v4/Normalize`; then step 4. Unpublish only, never delete.

**Owner decisions (2026-12-29, later the same day):**
- `v4/news` was **unpublished** (reported by the owner). It is kept, not deleted; rollback: publish it again.
- `Mayo Contact` **stays**: another project uses it. It calls `v4/CRUD`, which uses `v4/Build Query` and `v4/Normalize`, so those three stay published too and must not be unpublished.
- What is left of the retirement depends on moving that form to its own workflow, like `v6/contact`. Until then the exception for its path stays in the edge fence (step 4).
