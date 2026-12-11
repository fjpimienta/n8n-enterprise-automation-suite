# feat: USB RFID ear-tag reader (V8-BT2, Web Serial) for the AI chat and electronic_rfid fields

## Summary

Adds support for the V8-BT2 USB reader (CP2102 bridge, 9600 8N1) that outputs FDX-B / ISO 11784 frames such as `UFDXB 900 255004141903*42FB\r`, which decode to the 15-digit number `900255004141903`.

- New shared library `ui-rfid-scanner`: Web Serial reader service, frame parser, `libRfidInput` directive and a 15-digit validator. It has no tenant logic.
- `ui-chat`: optional reader through `CHAT_SCANNER_TOKEN`, a status line with a "Conectar lector" button, and scan-to-draft. A scan fills the chat input and is **never sent automatically**.
- `agro-erp`: the host binds the scanner to the chat. The three `electronic_rfid` inputs of the cattle modal accept scans and require exactly 15 digits.
- Phase 0 study: `hosting3m-workspace/projects/agro-erp/docs/rfid-feasibility.md` (sources, options, decisions, physical test checklist).

Frontend only. No database migration, no n8n workflow change, no change to the Meta-CRUD gateways, auth interceptors or fiscal calculations.

### Tenant isolation

- The scanned number is plain text. It never carries or selects a company.
- The chat sends it through the existing authenticated request. The request contract is unchanged (a test pins the keys `chatInput`, `sessionId`, `tenant_id`). The tenant is still decided by the existing session and the n8n workflow, which validates it against `user_companies`.
- The `electronic_rfid` fields save through the existing flows, which are already scoped by the authenticated tenant (`tenant_id` in `cattle_livestock`).

## Commits

| Commit | Description |
|---|---|
| `45f7566a` | docs(agro-erp): add RFID reader feasibility study (phase 0) |
| `3b13d756` | feat(ui-rfid-scanner): add Web Serial reader library for FDX-B ear tags |
| `ce4d098a` | feat(ui-chat): add optional RFID reader status and scan-to-draft via CHAT_SCANNER_TOKEN |
| `a5077ef9` | feat(agro-erp): wire the RFID reader into the chat and electronic_rfid fields |
| `3c019d17` | docs(agro-erp): record RFID reader decisions and changelog |
| `c37adb0f` | fix(ui-chat): refresh the draft immediately after an RFID scan |
| `932f380e` | fix(agro-erp): validate electronic_rfid only when modified |
| `b181ff90` | fix(ui-chat): improve contrast of the RFID reader status and connect button |
| `8c2a07a2` | fix(agro-erp): show a fixed message for duplicate chips in the cattle modal |

Behavior worth reviewing:

- **Edit form (`932f380e`)**: `electronic_rfid` is validated only when the field is dirty and differs from the stored value. An unchanged stored value that is not 15 digits no longer blocks saving; it shows a non-blocking warning. The create and panel flows still require 15 digits.
- **Duplicate chip (`8c2a07a2`)**: on the legacy create and edit saves, any error containing "duplicate key" or "unique constraint" now shows the fixed message "Ese identificador ya está registrado. Revisa el número o consulta a un administrador." with no gateway text or constraint name, and the raw error is not logged for that case. Other errors are unchanged. The panel flow already handled duplicates in the stored procedure.
- **Chat draft (`c37adb0f`)**: the draft is now a signal bound with `[value]`/`(input)` instead of `ngModel`, because `agro-erp` is zoneless and a change made outside a template event was only rendered after the next DOM event (a blur).

## Verified

Automated (local, from this branch):

| Check | Result |
|---|---|
| `ui-rfid-scanner` unit tests | 35 passed |
| `ui-chat` unit tests | 45 passed |
| `agro-erp` unit tests | 1622 passed (118 files), after the duplicate-chip commit |
| `ng build agro-erp` (after the last three fixes) | passes |
| `ng build dashboard`, `ng build hotel-website` (production, run one at a time, final run on HEAD `b181ff90`) | both pass |
| `agro-erp` suite, 18 runs (6 + 3 loaded, on this branch and on the base `7df32329`) | 0 failures |

Final run on HEAD `b181ff90`: logs `~/flaky-logs/final-test-*.log` and `final-build-*.log` (earlier runs in the same folder). The service tests use a fake serial port.

Manual, in Chrome on 2026-12-10 (local environment):

- The reader status line shows the check icon and has readable contrast.
- A scanned number appears immediately in the chat input and the input keeps focus.
- A message with the scanned number was sent through the chat.

Real reader, 2026-12-10: a real V8-BT2 on Linux Mint with Chrome 159 (desktop, local environment) connects, reads, and fills the chat draft.

Static: the workspace has no ESLint configuration, so lint coverage is the strict TypeScript build plus Prettier on the new library.

## NOT verified

- **Real reader on Android.** Web Serial on Chrome for Android needs Chrome 148+, Android 17 and a device configured to expose wired serial ports. Nothing documents the CP2102 on that path. Needs a physical phone test (checklist: section 6 of the feasibility doc). Fallback if no port appears: a WebUSB CP210x transport.
- **Installed PWA.** Permission persistence (`getPorts()` without a dialog after reload), reconnect after unplugging, and screen lock were not tested.
- **Production and installed PWA.** The real reader was only tried on desktop in the local environment (see Verified). It was not tried against the production domain or in an installed PWA.
- **WhatsApp flow.** Not implemented here. A web page cannot write into a user's WhatsApp conversation. The only zero-backend route is a `wa.me/<number>?text=<tag>` link (one tap per scan), and it was not tried against the WhatsApp agent.
- **iOS / Safari / Firefox.** Web Serial is not available there; not tested.
- **Production `Permissions-Policy` header.** Not checked on the real domain. A restrictive header for `serial` would block the reader.
- **AI reply to a scanned tag.** Not verified against the local backend. In the local environment the chat answered with a connection error: the n8n workflow behind `POST /webhook/ai` was not registered, and n8n had lost its PostgreSQL connection ("terminating connection due to administrator command"). That error is on the n8n side, not in the RFID code. The chat request contract is unchanged by this branch (covered by an existing test). Re-verify once the workflow is active.
- **One unreproduced flaky run.** One `ng test agro-erp` run showed 5 failures in 4 files, and the next run passed 1608/1608. The failing log was not kept, so the tests are unknown. 18 later runs (9 on this branch, 9 on the base; 3 of each under load) had 0 failures. Not reproduced, no code changed. If it reappears, capture the full output with `tee`.
- **5 pre-existing `dashboard` test failures** (4 files). They come from a missing `AUTH_ENV_CONFIG` provider in template specs and fail identically on the base commit `7df32329`. They are not caused by this branch and were left alone.
- **Prettier.** `prettier --check` fails on the three cattle-modal files (`.ts`, `.html`, `.spec.ts`) on both the base commit and this branch, so the warnings pre-date this change. Nothing was reformatted, to keep the diff small.

## Browser support limits

- Supported: Chrome and Edge on desktop (Web Serial, secure context required: HTTPS or localhost).
- Chrome for Android: unverified (see above).
- Firefox, Safari and iOS browsers: no Web Serial. The chat shows "Lector RFID no disponible en este navegador (usa Chrome o Edge)." and everything else works as before.
- The first connection needs a user gesture (the "Conectar lector" button). Later visits reuse the granted reader with `getPorts()`.
- The legacy xdotool reader and this library must not run at the same time.

---

# Pre-deploy checklist

Source: root `CLAUDE.md` ("Despliegue" and "Production Safety"). Rules for the whole checklist: **report only, never modify data**; no `DROP`, `TRUNCATE`, cascading `DELETE`, force-push or `rm -rf` against production or the VPS; never paste real secrets or tokens (use `****`); every query is scoped by `id_company`, and if the tenant is ambiguous, stop and ask.

## 0. Deploy model for this change

- This PR is frontend-only. It has no database or n8n dependency, so the "NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2" runbook box does not apply. State that explicitly in the PR comment.
- `main` is auto-deployed by the hosting panel for `agro-erp` (also `dashboard` and `hotel-website`), so merging to `main` deploys. Do not merge until sections 1 to 3 of the checklist below are done; section 4 runs after the deploy.
- The merge to `main` is the owner's decision. Nothing is deployed from this branch.

## 1. Backup (before merging)

- [ ] Take a database backup of production and keep it outside the repo (`chmod 600`). Confirm it is restorable.
- [ ] Keep the currently deployed frontend build or its commit hash noted for rollback.

## 2. Read-only data check (owner runs it; report only)

The edit form now validates `electronic_rfid` only when it is changed, and the three inputs require 15 digits when edited. Find stored values that are not 15 digits, per tenant.

Run in a `READ ONLY` transaction with a role that cannot write. `cattle_livestock` uses `tenant_id` in production (confirmed 2026-12-10). The local clone and production schemas differ, so confirm table and column names against production before every run (versioned schemas have drifted before):

```sql
BEGIN READ ONLY;
SELECT tenant_id,
       count(*) FILTER (WHERE electronic_rfid IS NOT NULL AND electronic_rfid <> '') AS with_chip,
       count(*) FILTER (WHERE electronic_rfid IS NOT NULL AND electronic_rfid <> ''
                          AND electronic_rfid !~ '^[0-9]{15}$')                       AS not_15_digits
FROM cattle_livestock
GROUP BY tenant_id
ORDER BY tenant_id;
ROLLBACK;
```

- [ ] Review the counts per `tenant_id`. For the detail, list `tenant_id`, the row id and the value, never across tenants without the grouping, and do not paste real chip numbers in shared channels.
- [ ] Look for bit-reversed values (for example `475252807970817` instead of `900255004141903`). Report them to the owner. **Do not correct them.** Any correction needs a backup, a dry-run and the owner's approval, and goes through the Meta-CRUD gateway.
- [ ] Expected effect on users: animals with a stored non-15-digit chip can still be saved, with the warning. Only a changed value is validated.

**Production data check, 2026-12-10, read-only.** 12 chips across 2 tenants. 3 values are not 15 digits (digits only, lengths 7, 9 and 18; manual captures unrelated to the reader). No sign of the old bit-reversed decoder: the country codes do not match its pattern, although this check cannot rule it out for values that are 15 digits. Nothing was modified. `electronic_rfid` has a global `UNIQUE` constraint (a chip cannot exist twice, even across tenants).

## 3. HTTPS and Permissions-Policy on the real domain

- [ ] The `agro-erp` site is served over HTTPS (Web Serial needs a secure context).
- [ ] Response headers of the real domain do not block `serial`. Check with `curl -sI https://<agro-erp-domain>/ | grep -i -E "permissions-policy|feature-policy"` (use the real domain at run time). A `Permissions-Policy` that lists `serial=()` or omits it under a restrictive default must be fixed in the panel/Cloudflare, not in this PR.
- [ ] No iframe embedding the app without `allow="serial"`.

## 4. Post-deploy verification with a real login (after the merge, rollback ready)

There is no staging environment, so this smoke test can only run **after** the merge deploys the frontend. Sections 1 to 3 are pre-merge; this one is not.

- Before merging, have the rollback (section 5) ready: the previous commit noted, the revert command chosen, and the owner available to run it.
- Run it right after the panel finishes deploying. If any step below fails in a way that affects users, roll back first and investigate afterwards.
- Use a test company only, never a customer tenant.

- [ ] Log in with a real account of a test tenant. Confirm the active tenant is the expected one before anything else; if it is ambiguous, stop.
- [ ] Open the chat: the reader status line shows with the "Conectar lector" button. Connect the V8-BT2 in Chrome/Edge on desktop; the status shows the check icon.
- [ ] Scan a tag: the 15-digit number appears at once in the chat input, the input keeps focus, nothing is sent automatically.
- [ ] Send the message and confirm the AI answers (this needs the `POST /webhook/ai` workflow active; see "NOT verified"). Check that the request still sends the existing keys and only the tenant of the session.
- [ ] Open an animal, edit it, scan into `electronic_rfid`, save, and confirm the value stored belongs to that tenant only.
- [ ] Edit an animal with a legacy non-15-digit chip without touching the chip: save works and the warning shows. Type an invalid chip: save is blocked.
- [ ] Duplicate chip, **test tenants only** (two test tenants, A and B; never a customer chip):
  - In tenant A, register or edit an animal with a test chip `T` and save. Then, in tenant A, try the same chip on another animal (create/panel and edit): it must be rejected with a clear Spanish message and nothing saved.
  - Log in to tenant B and try the same chip `T` in the panel flow, the create form and the edit form. It must be rejected with a message that says only that the identifier is already registered, without any data, name, category, status or UPP of tenant A.
  - Record the exact text the n8n Postgres node returns for a duplicate: it is **still to be confirmed** in this test. The UI no longer shows it, but the response can still be seen in the browser network tab, so check it for constraint names or anything about tenant A.
  - Check that no browser alert, console log or network response in tenant B contains a constraint name, a SQL fragment or anything about tenant A.
  - Clean up the test animals through the app (soft flow), not with SQL.
- [ ] In Firefox or Safari the chat shows the "not available" message and works normally.
- [ ] Confirm the legacy xdotool reader is not running at the same time.

## 5. Rollback

- [ ] Frontend: redeploy the previous commit. The panel deploys `main`, so revert the change on `main` through the normal PR path, never with a force-push: `git revert <sha>` if the PR is squash-merged, or `git revert -m 1 <merge-commit>` if it is a normal merge. The owner must check which merge method the repository uses before choosing. Then let the panel redeploy. Verify with a real login afterwards.
- [ ] Database and n8n: nothing to roll back, because this change touches neither. If the section 2 check led to any approved data correction, that correction has its own backup and restore steps, and is not part of this PR.
- [ ] Do not roll back by editing files on the VPS or by `rm -rf` of the deployed folder.
