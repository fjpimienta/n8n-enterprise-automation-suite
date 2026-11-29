# Runbook: the guest upsert of the public booking engine conflicts per company (batch 2, step 1)

> ⛔ **PROPOSAL, NOT PUBLISHED.** The file `v4_public_booking_engine.json` in this folder carries the change, but **it reaches `main` only after it was imported into n8n and verified** (root `CLAUDE.md`, "Runbook de despliegue de workflows en n8n 2.x"). **Nothing is done before the owner finishes the day of watching of batch 1 (H002).** This is step 1 of two: step 2 (dropping the three global unique constraints) is `database/proposals/H003_*` of the dashboard project, and **both are run back to back** as one unit: see section 8 of `hosting3m-workspace/projects/dashboard/database/proposals/H003_RUNBOOK.md`.
> **ORDER RULE:** this workflow JSON is merged into `develop` **only on the day of the sequence, just before `T-30`** (the moment the sequence of that runbook starts to touch the workflow), and **no release of `develop` to `main` may happen before step 8 of part 2 below is verified live**. If a release is needed earlier for anything else, this JSON change must not be in `develop`. The database set (H003 files and runbook) is a separate pull request that can merge earlier.
> Placeholders: `<BOOKING_WEBHOOK_URL>`, `<TEST_COMPANY_A>`, `<QA_COMPANY>`, `<TEST_ROOM_TYPE>`, `<DOWNLOADED_JSON>`, `<MAIN_COMPANY>`, `<DB_USER>`, `<DB_NAME>`. The shell variable `CONT` is the one defined in section 3 of `H003_RUNBOOK.md` (the restored copy first, production only for the real run). Never write a real host, tenant id, credential or webhook id in a file of the repository.

## 1. The change (one node, one clause)

Node `Upsert Guest & Book` of the workflow `v4/Public Booking Engine (B2C)`. **Only** the conflict target of the guest insert changes; every other node, parameter and connection stays identical.

```diff
-  ... VALUES ($1::text, NULLIF($2::text, ''), $3::text, $8::int) ON CONFLICT (email) DO UPDATE SET email = hotel_guests.email RETURNING id ) ...
+  ... VALUES ($1::text, NULLIF($2::text, ''), $3::text, $8::int) ON CONFLICT (id_company, email) DO UPDATE SET email = hotel_guests.email RETURNING id ) ...
```

| Item | Value |
|---|---|
| md5 of the node's query text, live today (and `main` before this change) | `bcf4a9e5e21ec0c0dfe41842c97852ed` (477 characters) |
| md5 of the node's query text **after** this change | `e855db5f45873023613762d9955ff2e5` (489 characters) |
| Other nodes compared with the live instance (all identical to the repo) | `Check Availability SQL` `dc8e9d5fb868483df33e03387fec9c59`; `Get Specific Room SQL` `962cfb993f7a37fe6a9d3c10c7ead62b`; `Validate Email Format` `dc019d6c24d0daaa177b4099b479eb37` |
| Needs | the per-company unique constraint `(id_company, email)` on `hotel_guests` (created by H002; the conflict target is inferred from it) |

**Semantics.** Same company and same e-mail: the statement returns the existing guest of that company and the booking is attached to it (the guest's name and phone are not modified). Another company: a guest of its own is created (this needs step 2; see the hazard below). A `NULL` e-mail never conflicts (the workflow rejects an invalid e-mail before this node, so it cannot reach it). The engine never writes `doc_id`. `RETURNING id` is always the guest of **this** company, because the only matching unique index is `(id_company, email)`. The no-op `DO UPDATE` takes a row lock and writes a new version of the existing row; it changes no value.

**Hazard that this change alone does not remove.** While the **global** unique constraint on `email` still exists, an e-mail that already exists in **another** company is rejected by that global constraint (`duplicate key value violates unique constraint "hotel_guests_email_unique"`): the booking is not created and the visitor sees "received" with an empty 200 (the form treats any 2xx as success). Today the same case silently attaches the booking to the other company's guest. That is why step 2 follows within minutes.

## 2. PART 1: the REAL-NODE TEST on an INACTIVE copy (mandatory, before anything is published)

A parameterised query is only tested by running the node with real data (root `CLAUDE.md`): the `queryReplacement` array reaches the driver with JavaScript types and a plain `PREPARE` does not see them.

**Set-up (in the n8n editor):**
1. **Duplicate** the live workflow. Name the copy clearly (for example `ZZ-TEST copy of v4/Public Booking Engine`) and make sure it is **inactive**. **Never publish the copy.** It is run only with "Listen for test event" (the test webhook URL).
2. **Disable every node that has an effect outside the database.** From the repo export (17 nodes: 2 webhook, 1 set, 4 if, 3 postgres, 1 code, 5 respond, 1 e-mail) the list is:

   | Node | Type | Effect | In the copy |
   |---|---|---|---|
   | `Send Email` | e-mail (SMTP credential) | **sends a real e-mail** to the address of the request | **DISABLE it** (the only node with an effect outside the database) |
   | `Webhook Availability`, `Webhook Capture Lead` | webhook triggers | accept inbound requests | Leave; the copy is inactive, so only the test URL listens |
   | `Respond Availability`, `Respond Bad Request`, `Respond Sold Out`, `Respond Email Bounce`, `Respond Success` | respond to webhook | answer the caller of the test request only | Leave |
   | `Check Availability SQL`, `Get Specific Room SQL`, `Upsert Guest & Book` | postgres (the **production database** credential) | read, read, **write** | Leave, but see the write rules below |
   | `Site Config`, `Is Lead Request?`, `Validate Email Format`, `Is Email Valid?`, `Is Room Free?`, `Did Email Fail?` | set, if, code | no outside effect | Leave |

   The workflow contains **no HTTP request, messaging or other-system node** (checked from the repo JSON). A disabled node passes its input through, so after disabling `Send Email` the flow continues to the next node. If a future version of this workflow adds any node with an outside effect, it must be added to this table and disabled in the copy.
3. In the copy, open `Site Config` and set `id_company` to **`<TEST_COMPANY_A>`**, the hotel test tenant that has rooms. **The engine ALWAYS runs as `<TEST_COMPANY_A>` in every case; never change it, never use the main company.** Paste the new `Upsert Guest & Book` query from this repository's file into the copy's node.
4. `<TEST_ROOM_TYPE>` must be a room type with free rooms in `<TEST_COMPANY_A>` for the dates used.

**The seed (case C9 needs an e-mail that already exists in ANOTHER company).** C9/C10 need a guest that belongs to a company other than `<TEST_COMPANY_A>`. For that, **one new tenant is created for this purpose and nobody else's tenant is used**: the QA tenant does **not exist yet**, and every existing tenant other than `<TEST_COMPANY_A>` belongs to a real client, so none of them may hold test data. The new tenant is labelled `[TEST] QA Seed`, is created inactive, has no rooms and no users, and its id is `<QA_COMPANY>` for the rest of this runbook. Both statements below are **committed writes, labelled, never deleted**, run **once** by the owner.

**Order (all four steps are mandatory, in this order):**
- **(a)** run the guard, the tenant statement and the seed guest statement **on the restored copy first** (`CONT` set to the copy, section 3 of `H003_RUNBOOK.md`). The id the copy returns is only for the copy; production returns its own id.
- **(b)** on the copy, run the read-only trigger check (block 3). **If it returns any row, STOP and ask**: a trigger on `companys` could create extra rows in production, and nothing is run there until the owner has read it. Also read the column defaults of `companys` (`\d companys`) and confirm that no default fills anything other than the columns shown.
- **(c)** only then, in production: run the guard (block 1) and, only if the count is `0`, the tenant statement (block 2). Write down the returned `id_company`: that is `<QA_COMPANY>`.
- **(d)** run the seed guest statement (block 4) with that `<QA_COMPANY>`.

**Block 1: the read-only guard (run first, on every target).** The count must be `0` before the tenant is created and `1` afterwards. **If it is already `1`, do NOT insert again: reuse its id** (the second query shows it). If it is more than `1`, stop and ask. The tenant statement has no protection of its own against a second run (that `company_name` is unique is **not verified** in production), so this guard is what prevents a duplicate tenant.

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -v ON_ERROR_STOP=1 <<'SQL'
SELECT count(*) FROM companys WHERE company_name = '[TEST] QA Seed';
SELECT id_company, company_name, relation_type, is_active FROM companys WHERE company_name = '[TEST] QA Seed';
SQL
```

**Block 2: create the QA tenant (only if the guard returned `0`).** The returned id is `<QA_COMPANY>`. Run the guard again afterwards: it must now return `1`.

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO companys (company_name, relation_type, is_active) VALUES ('[TEST] QA Seed', 'Pruebas', false) RETURNING id_company;
SQL
```

**Block 3: read-only check for triggers on `companys` (run on the copy before production).** Internal constraint triggers are excluded; any returned row means STOP AND ASK.

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -v ON_ERROR_STOP=1 <<'SQL'
SELECT tgname, tgenabled, pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid = 'companys'::regclass AND NOT tgisinternal;
SQL
```

**Block 4: the seed guest, with the id returned by block 2.** Check first, read-only, that the e-mail does not already exist (`SELECT id, id_company FROM hotel_guests WHERE email = 'b2-c9@example.invalid';` must return no row). Running the seed twice fails with a unique violation, which is the correct answer. A failure of the column list on the copy is a runbook fix, not a production problem.

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO hotel_guests (full_name, email, id_company) VALUES ('[TEST-B2] Seed guest of the QA tenant', 'b2-c9@example.invalid', <QA_COMPANY>) RETURNING id, id_company, full_name, email;
SQL
```

**Which writes go where:** every write of the engine in this test goes to **`<TEST_COMPANY_A>`** (bookings and guests); the only other writes are the creation of the new QA tenant and the seed guest above, in **`<QA_COMPANY>`**. **Nothing is written in the main company. No row is ever deleted from production**: the synthetic rows stay and are recognisable by their labels (below); if they must be hidden later, that is done by a reviewed soft step in the test tenant, never by a delete. Read-only check that nothing leaked to the main company: no booking with the label exists for it (`SELECT count(*) FROM hotel_bookings WHERE id_company = <MAIN_COMPANY> AND notes LIKE 'Web Lead: [TEST-B2]%';` must be `0`).

**Labels:** every guest name starts with `[TEST-B2]`; every e-mail is `b2-<case>@example.invalid`; the `guests` field starts with `[TEST-B2]` so the booking note is `Web Lead: [TEST-B2] ...`. Read-only check after each case:

```sql
SELECT g.id AS guest_id, g.id_company AS guest_company, g.full_name, g.phone, g.email, b.id AS booking_id, b.id_company AS booking_company, b.notes
FROM hotel_bookings b JOIN hotel_guests g ON g.id = b.guest_id
WHERE b.notes LIKE 'Web Lead: [TEST-B2]%' ORDER BY b.id;
SELECT id, id_company, full_name, email FROM hotel_guests WHERE email = 'b2-c9@example.invalid' ORDER BY id;   -- the seeded guest must never change
```

**Request body** (what the form sends): `name`, `phone`, `email`, `checkin`, `checkout`, `guests`, `room_type` (`<TEST_ROOM_TYPE>`). Use future dates inside the free window of the test rooms.

**Phases.** Phase 1 = before step 2 (the three global constraints still exist): run in the test tenant the day before the sequence. Phase 2 = after step 2 (they are dropped): **run only in the sandbox before the sequence (mark it "not run in production")**, and in the test tenant at **`T+12`** of the sequence (`H003_RUNBOOK.md`, section 8), which is the real verification of the live behaviour after both steps.

| # | Input (changes only) | Expected, phase 1 (before step 2) | Expected, phase 2 (after step 2) |
|---|---|---|---|
| C1 | `name=[TEST-B2] Ana`, `phone=555 0100`, `email=b2-c1@example.invalid` | Success. One guest in A, one `pending` booking in A, both company A | Same |
| C2 | Same e-mail as C1, again, `name=[TEST-B2] Ana Second` | Success. **Still one guest** with the first name `[TEST-B2] Ana` (not renamed); a second booking attached to that guest | Same |
| C3 | `name=[TEST-B2] Pérez, José` and `phone=+52 1, 555 0101` (commas), `email=b2-c3@example.invalid` | Success. Name and phone stored **exactly** as sent, commas included | Same |
| C4 | `name=[TEST-B2] O'Brien "Test"` (single and double quotes), `phone=` (empty), `email=b2-c4@example.invalid` | Success. Name stored exactly; **phone is NULL** (not an empty string) | Same |
| C5 | `name=[TEST-B2] x'); SELECT 1; --` (SQL-looking text), `email=b2-c5@example.invalid` | Success. The text is stored as a plain value; nothing else runs | Same |
| C6 | `email=B2-C1@example.invalid` (same address as C1 in other letter case) | Success. A **second** guest in A (e-mail comparison is case-sensitive, as before) | Same |
| C7 | `email=not-an-email` | Clean HTTP 400 from `Validate Email Format`; **no row** in either table | Same |
| C8 | `guests=2` and `phone=5550102` (digits as text) | Success. Values stored as text | Same |
| C9 | `email=b2-c9@example.invalid` (the seeded e-mail, which **already exists in `<QA_COMPANY>`**), engine as A | **Fails**: the node errors with `duplicate key value violates unique constraint "hotel_guests_email_unique"`; no booking, no new guest; the seeded guest is unchanged | **Success**: A gets **its own guest** (a different `guest_id`, `guest_company = A`); the booking is in A; the seeded guest of `<QA_COMPANY>` is untouched (same id, same name, same company) |
| C10 | The same e-mail as C9 again, engine as A | (not applicable before step 2) | Success. Returns **A's guest from C9** (no new guest), a **second booking** in A; still **one guest of A** with that e-mail |

**Pass criteria:** every row of the table behaves as expected in its phase; in every successful case `guest_company = booking_company = <TEST_COMPANY_A>`; the seeded guest never changes; no row appears in the main company; no execution error other than the expected one of C9 phase 1.

## 3. PART 2: import into production (root `CLAUDE.md`, n8n 2.x procedure; the change reaches `main` only after step 8)

Never use `n8n import:workflow` (it deactivates the workflow and changes its `versionId`).

1. **Preconditions:** this change is merged into `develop` (**only on the day of the sequence, just before `T-30`**, with CI green); no release of `develop` to `main` is planned before step 8 is verified; Part 1 phase 1 passed; the sequence of `H003_RUNBOOK.md` section 8 is open (backup and the restored-copy cycle done, dry run and rehearsal of H003 done).
2. **Backup:** open the live workflow, **⋯ → Download**, and keep the file outside the repository with permissions `600`. This is the rollback.
3. **Comparison with `main`:** compare the download with `workflows/08-public-booking-engine/v4/v4_public_booking_engine.json` of `origin/main` by node name, `parameters` and `connections` (the snippet of the root `CLAUDE.md`); expected result `No differences.` Also compute the md5 of the node with the snippet of step 7: `Upsert Guest & Book` must be `bcf4a9e5e21ec0c0dfe41842c97852ed`. If anything differs, stop and resolve it first.
4. **Comparison with `develop`:** repeat against `origin/develop`; the only node with changed `parameters` must be `Upsert Guest & Book`, with no change of connections. Confirm that `credentials` of every node, `webhookId`, every `typeVersion` and the workflow `settings` are equal (node `id`s change on import and mean nothing).
5. **Import:** **⋯ → Import from file…**, choose the JSON of `develop`, **Save**, then **Publish** (this version keeps the previous published version until you publish).
6. **State after import:** the workflow name and its published state did not change.
7. **Publication check, and the PROOF of what is published.** **Download the workflow again** (⋯ → Download) and compute the md5 of the `Upsert Guest & Book` query text **from that downloaded file**; it must be `e855db5f45873023613762d9955ff2e5`. The downloaded file is what proves what is **published**; the comparison with the JSON of `develop` (same snippet as step 3) must also print `No differences.` The editor can leave a saved version unpublished (it happened once); this download is what catches it. `<DOWNLOADED_JSON>` is the path of the downloaded file.

   (a) With Python (works on the downloaded file; accepts an object or a one-element list):

```bash
python3 -I - "<DOWNLOADED_JSON>" <<'PY'
import json, hashlib, sys
d = json.load(open(sys.argv[1]))
d = d[0] if isinstance(d, list) else d
n = next(n for n in d['nodes'] if n['name'] == 'Upsert Guest & Book')
print(hashlib.md5(n['parameters']['query'].encode('utf-8')).hexdigest())
PY
```

   (a') The same with `jq` (`-j` prints without a trailing newline, which would change the hash):

```bash
jq -j '(if type == "array" then .[0] else . end) | .nodes[] | select(.name == "Upsert Guest & Book") | .parameters.query' "<DOWNLOADED_JSON>" | md5sum
```

   (b) **Optional, supporting only:** the same hash from the n8n database. With n8n 2.x publishing, the database row can hold a **saved draft** rather than the published version, so a match here does **not** prove what is published, and a mismatch is not by itself a failure; **(a) is the proof**.

```bash
echo ">>> TARGET=$CONT"
docker exec -i "$CONT" psql -X -U <DB_USER> -d <DB_NAME> -At <<'SQL'
SELECT md5(n->'parameters'->>'query') FROM workflow_entity w, jsonb_array_elements(w.nodes::jsonb) n WHERE w.name = 'v4/Public Booking Engine (B2C)' AND n->>'name' = 'Upsert Guest & Book';
SQL
```

8. **Verification of the live node:** the hash of step 7 (a) is `e855db5f45873023613762d9955ff2e5`, and the other three compared nodes keep their hashes (`dc8e9d5f…`, `962cfb99…`, `dc019d6c…`).
9. **Behaviour verification without writing:** send a request with an **invalid e-mail** to `<BOOKING_WEBHOOK_URL>`: it must answer a clean HTTP 400 JSON (`Validate Email Format` rejects it before any write). The public form is not enabled, so there is no organic traffic to observe; the test of Part 1 is what proves the statement, and phase 2 of it runs at `T+12` of the sequence. Open the latest execution and check the path.
10. **Rollback:** import the backup of step 2, **Save**, **Publish**, and verify (step 7 (a)) that its hash is `bcf4a9e5e21ec0c0dfe41842c97852ed`. This is valid while step 2 has **not** been applied; if step 2 was applied, recreate the global constraint first (`H003_rollback.sql`) or keep the new statement (the per-company constraint remains).
11. **Release:** only after steps 1 to 9 are verified, publish `develop` to `main` with `gh pr merge N --merge` and confirm `git diff --stat origin/main origin/develop` prints nothing.

## 4. What to watch the next day
The combined list (after both steps) is in section 9 of `H003_RUNBOOK.md`.

## 5. Not covered
- Other versions of the engine and the other workflows (untouched on purpose).
- A real execution against production data: the public form is not enabled; the test of Part 1 uses test tenants only.
