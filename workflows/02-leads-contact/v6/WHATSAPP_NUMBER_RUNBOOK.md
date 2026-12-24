> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> `main` se despliega automáticamente desde el panel de hosting (modo automático): si el frontend se despliega antes, la pantalla nueva falla en producción.

# Runbook: new WhatsApp number in the contact auto-reply (`v6/contact`)

**Status:** steps 1 to 3 and the file comparison of step 4 done on 2026-12-23 (owner output): only `SendMail` changed, the old
number is gone, and the result matches `contact.json` except the real `ccEmail`. The test with the live form was done on 2026-12-23
(reported by owner).

**Goal:** the auto-reply of the contact form gives 983 471 1729 instead of the retired number.
Only the `SendMail` node changes: its `text` and `html` parameters.

- **Part 1, database:** none.
- **Part 2, n8n:** the steps below.
- **Frontend:** does not depend on this change and can be released before or after it.

> **Do not import `contact.json`.** It is a sanitized export: `ccEmail` in `SendMailContact` and the credential ids are
> `REPLACE_ME`, and there is no `webhookId`. Importing it would lose the internal copy of every contact. Edit the node by hand.

## 1. Backup
In n8n, open `v6/contact` and use **⋯ → Download**. Keep the file outside the repo.

`[laptop]`
```sh
chmod 600 ~/backups/contact-before.json
```

## 2. Compare production with `main` (dry run)
`[laptop]`, from the repo root:
```sh
git fetch origin main
git show origin/main:workflows/02-leads-contact/v6/contact.json > /tmp/contact-main.json
cat > /tmp/compare_nodes.py <<'PY'
import json, sys
a, b = (json.load(open(p)) for p in sys.argv[1:3])
nodes = lambda d: {n["name"]: n.get("parameters", {}) for n in d["nodes"]}
x, y = nodes(a), nodes(b)
print("Changed nodes:", sorted(n for n in x.keys() | y.keys() if x.get(n) != y.get(n)))
print("Same connections:", a["connections"] == b["connections"])
PY
python3 -I /tmp/compare_nodes.py ~/backups/contact-before.json /tmp/contact-main.json
```
Expected: `Changed nodes: ['SendMailContact']` (its real `ccEmail`) and `Same connections: True`.
`Webhook Contact` may also appear if the beta origin was already removed in production.
**Stop if `SendMail` or any other node appears:** bring that difference into the repo first.

## 3. Edit
Open the `SendMail` node and replace the number in three places, nothing else:

| Field | New value |
|---|---|
| Text | `+52 983 471 1729` |
| HTML, link address | `https://wa.me/5219834711729` |
| HTML, link text | `+52 983 471 1729` |

Then **Save** and **Publish**.

## 4. Verify
Download the workflow again as `~/backups/contact-after.json`.

`[laptop]`
```sh
python3 -I /tmp/compare_nodes.py ~/backups/contact-before.json ~/backups/contact-after.json
grep -cE '390 2625|9993902625' ~/backups/contact-after.json
git fetch origin develop
git show origin/develop:workflows/02-leads-contact/v6/contact.json > /tmp/contact-develop.json
python3 -I /tmp/compare_nodes.py ~/backups/contact-after.json /tmp/contact-develop.json
```
Expected, in order:
1. `Changed nodes: ['SendMail']` and `Same connections: True`.
2. `0`.
3. The same result as in step 2, with this PR already merged to `develop`: `SendMail` must not appear.

Then send the form at https://hosting3m.com with your own email and `PRUEBA PROD` in the message. The auto-reply must
show the new number, its link must open WhatsApp, and the internal notice must still arrive.

## Rollback
Import `~/backups/contact-before.json` with **⋯ → Import from file…**, then **Save** and **Publish**. Confirm that the
workflow is still published and that the form answers.
