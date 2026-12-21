# Cloudflare: zone settings as read on 2026-12-21

Read-only snapshot of the `hosting3m.com` zone, taken on 2026-12-21 through the Cloudflare API (read access only; nothing was changed).
The zone also serves `n8n.hosting3m.com`, so its WAF rules protect the n8n webhooks too. The site's own docs used to say the
opposite (cutover runbook, section 3.2).

This repository is public: no zone or account ids, webhook path ids, IP addresses, DNS records or tokens go in this file. Read them in the dashboard.
DNS records were not read for this snapshot.

Status vocabulary: **read on 2026-12-21** (from the API), **expected** (what the cutover runbook asks for).

## 1. Zone

| Item | Read on 2026-12-21 |
|---|---|
| Plan | Free |
| Status | Active |
| Page Rules | None |
| Cache, redirect, transform, rate-limit and origin rules | None (no ruleset in those phases) |
| Managed rulesets | Cloudflare Free Managed Ruleset, Normalization, DDoS L7 (defaults) |

## 2. SSL/TLS and edge settings

| Setting | Read on 2026-12-21 | Expected | Note |
|---|---|---|---|
| SSL/TLS mode | **Full** | Full (strict) | The runbook asks for strict (the origin has a valid Plesk certificate). See section 5. |
| Always Use HTTPS | **Off** | On | See section 5. |
| Minimum TLS version | **1.0** | Not set by the runbook | 1.2 is the usual baseline. |
| TLS 1.3 | On | | |
| HSTS | Off | Off | Intentional: not enabled until the owner decides (2026-11-27 record). |
| Automatic HTTPS Rewrites | On | | |
| Opportunistic Encryption | On | | |
| HTTP/3 | On | | |
| 0-RTT | Off | | |
| Brotli | On | | |
| Early Hints | Off | | |
| Rocket Loader | Off | Off | Must stay off: it rewrites scripts and breaks the CSP and the artifact hashes. |
| Email Obfuscation | **On** | Not set by the runbook | It rewrites `mailto:` links in HTML and adds a same-origin script under `/cdn-cgi/`. Allowed by the CSP (`'self'`), but the served HTML then differs from the artifact (`docs/deploy/README.md`, hash check). |
| Server Side Excludes | On | | |
| Caching level | Aggressive (standard default) | | No cache rules; static files are cached by extension, so purge after each deploy. |
| Browser Cache TTL | 14400 s (4 h) | | |
| Always Online | Off | | |
| Development Mode | Off | | |
| Security level | Medium | | |
| Browser Integrity Check | On | | |
| Hotlink Protection | Off | | |
| IPv6, WebSockets | On | | |

## 3. WAF custom rules (5, all enabled)

Summarized by purpose. The exact expressions name webhook path ids and an IP address, so they stay in the dashboard.

| Rule (name in the dashboard) | Action | Purpose |
|---|---|---|
| Protección Webhook Contacto | Managed Challenge | Challenges non-bot requests to the **legacy** `v3/contact` webhook. It does **not** cover `v6/contact`, the only one the site uses (the form is protected by Turnstile instead). |
| Block v5 CRUD except hotel models. | Block | Allowlist of `hotel_*` models on `crud/v5/` (suite rule; see the root `CLAUDE.md`). |
| Block v6 hotel CRUD (interim) | Block | Blocks `crud/v6/hotel_*` on the n8n host. |
| Block external MCP (interim) | Block | Allows `/mcp/` only from one source IP. |
| Fence legacy CRUD engines | Block | Blocks `crudv2` and any `crud/` path other than `v5`, `v6` and two public collections. |

None of them touches the site's three endpoints (`v6/contact`, `v6/news`, `v6/plans`) or `challenges.cloudflare.com`.

## 4. Turnstile and bots

- One widget, "Formulario Contacto", mode **Managed**. Hostnames: `hosting3m.com` and **`beta.hosting3m.com`** (beta was removed on 2026-11-27).
- Bot Fight Mode off; AI-crawler blocking off; managed `robots.txt` on, AI training set to "disallow". Since Cloudflare manages `robots.txt`,
  what visitors get can differ from `public/robots.txt`: check the live file after changing either one.

## 5. Differences to resolve (owner decision, dashboard steps)

Nothing below was changed. Each item needs the owner's decision, made in the dashboard.

1. **SSL/TLS mode Full → Full (strict).** First confirm that the origin certificate in Plesk is valid for `hosting3m.com` **and** `n8n.hosting3m.com`
   (same zone). Rollback: set it back to Full.
2. **Always Use HTTPS on.** Check first whether nginx already redirects HTTP to HTTPS (`curl -sI http://hosting3m.com/` must answer 301 to `https://`).
   If it does, this setting is defense in depth. Rollback: turn it off.
3. **Minimum TLS 1.0 → 1.2.** It affects every hostname in the zone, n8n included. Rollback: set it back.
4. **Turnstile:** remove `beta.hosting3m.com` from the widget hostnames.
5. **"Protección Webhook Contacto":** decide whether to retire it (if `v3/contact` is no longer used) or point it at the endpoint that needs it.
   Do not add a Managed Challenge on `v6/contact`: a `fetch` from the browser cannot solve a challenge, so the form would fail.
6. **Email Obfuscation:** decide whether to keep it. If it stays on, compare hashes over the CDN with it in mind (`docs/deploy/README.md`).

After each change: purge the cache, load the home page and `/jornada`, send a test from the contact form, and check that n8n still answers.
