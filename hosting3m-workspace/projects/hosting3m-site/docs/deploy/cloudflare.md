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
| SSL/TLS mode | Full → **Full (strict)** since 2026-12-24 | Full (strict) | Changed by the owner after every proxied name passed the origin-certificate check (section 6). |
| Always Use HTTPS | Off → **On** on 2026-12-24 | On | Changed by the owner; read through the API (01:42 UTC). The origin also redirects HTTP to HTTPS (section 6). |
| Minimum TLS version | 1.0 → **1.2** on 2026-12-24 | Not set by the runbook | Changed by the owner; read through the API. |
| TLS 1.3 | On | | |
| HSTS | Off | Off | Off in Cloudflare, but the origin sends it: see section 7. |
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

- One widget, "Formulario Contacto", mode **Managed**. Hostname: only `hosting3m.com` (reported by owner, 2026-12-24;
  not re-read through the API). The 2026-12-21 reading also listed `beta.hosting3m.com`, whose site was removed on 2026-11-27.
- Bot Fight Mode off; AI-crawler blocking off; managed `robots.txt` on, AI training set to "disallow". Since Cloudflare manages `robots.txt`,
  what visitors get can differ from `public/robots.txt`: check the live file after changing either one.

## 5. Differences to resolve (owner decision, dashboard steps)

Nothing below was changed. Each item needs the owner's decision, made in the dashboard.

1. ~~**SSL/TLS mode Full → Full (strict).**~~ Done on 2026-12-24, see section 6.
2. ~~**Always Use HTTPS on.**~~ Done on 2026-12-24 (read through the API). Rollback: turn it off. Do not enable HSTS: browsers keep it for
   months and it cannot be rolled back quickly.
3. ~~**Minimum TLS 1.0 → 1.2.**~~ Done on 2026-12-24 (read through the API). Rollback: set it back to 1.0.
4. ~~**Turnstile:** remove `beta.hosting3m.com` from the widget hostnames.~~ Done (reported by owner, 2026-12-24): the widget lists only
   `hosting3m.com`. Rollback: add the hostname again in the widget settings.
5. **"Protección Webhook Contacto":** decide whether to retire it (if `v3/contact` is no longer used) or point it at the endpoint that needs it.
   Do not add a Managed Challenge on `v6/contact`: a `fetch` from the browser cannot solve a challenge, so the form would fail.
6. **Email Obfuscation:** decide whether to keep it. If it stays on, compare hashes over the CDN with it in mind (`docs/deploy/README.md`).

After each change: purge the cache, load the home page and `/jornada`, send a test from the contact form, and check that n8n still answers.

## 6. Full (strict) and origin certificates (2026-12-24)

**What changed.** The zone's SSL/TLS mode is **Full (strict)** since 2026-12-24 01:24 UTC (read through the Cloudflare API). With strict,
Cloudflare refuses an origin whose certificate is expired, self-signed or does not name the host: visitors get **526**. The mode applies to
every proxied name in the zone, n8n and the other suite sites included, not only this site.

**Why the certificates were reissued (reported by owner, from the panel log).** Every origin certificate was a wildcard Let's Encrypt
certificate (`*.name`). A wildcard can only be validated with a DNS TXT record; the zone's DNS is in Cloudflare, so the hosting panel cannot
write it and each renewal needed a manual TXT. Three origins had already expired and two more were close to expiry. One subdomain also failed
because its document root had no `.well-known/acme-challenge` folder.

**Rule: no wildcard origin certificates.** Issue each Let's Encrypt certificate in the panel for the exact names (the main name, `www` only if it
has a DNS record, mail and webmail on the main domain), with HTTP validation, and keep the panel's "keep secured" option on, so renewal runs
without manual steps. A Cloudflare Origin Certificate was considered and not used: it is trusted only behind the proxy, so it does not cover
DNS-only names (mail) and breaks if a name loses the proxy.

**State on 2026-12-24 (reported by owner, command output):** all proxied names in use answer `Verify return code: 0` with a certificate that
names the host and expires in March 2027; the public check answers 200 on every name in use (301 on `www`). The DNS records of the
removed subdomains were deleted (reported by owner; a public resolver no longer answers for them on 2026-12-24).

**HTTP to HTTPS (reported by owner, command output, 2026-12-24):** `http://` answers 301 to the matching `https://` URL on the six sites in use
(the main site, n8n, upload and the three panel sites), so the redirect does not depend on Cloudflare. HSTS was meant to stay off (section 7).

**Not yet verified:** an automatic renewal. The first one is due about 30 days before expiry (February 2027): check the panel log and the
expiry dates then.

**Check before any certificate change** [servidor], read-only: for each proxied name, `openssl s_client -connect <origin>:443 -servername <name>
-verify_hostname <name>` must print `Verify return code: 0 (ok)`, and `openssl x509 -noout -enddate -ext subjectAltName` must show the name and
a future date. After the change [laptop]: no proxied name answers 525 or 526.

**Rollback.** Cloudflare > SSL/TLS > Overview > **Full** > Save (seconds, free plan, no data loss). For one origin, select the previous
certificate in the panel's hosting settings of that domain (the panel keeps it in the list unless removed).

## 7. HSTS is on at the origin (2026-12-29)

**Verified live on 2026-12-29:** `https://hosting3m.com/` answers `strict-transport-security: max-age=15768000; includeSubDomains`. `hotelerp` and `agroerp` do not send it. This contradicts
the decision to keep HSTS off and the comment in [`../nginx-security-headers.conf`](../nginx-security-headers.conf), which asks not to use `includeSubDomains`.

**What it means.** For about six months after a visit, that browser opens `hosting3m.com` and **every subdomain** only over HTTPS, and does not let the visitor skip a certificate error. All the sites in use
already redirect to HTTPS, so nothing is known to be broken. The risk is a subdomain without a valid certificate: it cannot be reached until it is fixed.

**Where it comes from:** the web server configuration that the hosting panel generates for the domain and its webmail (command output from the owner, 2026-12-29). The block pasted by hand keeps
the line commented out, so changing that block does not turn HSTS off. It is changed with the HSTS option on the panel's SSL/TLS certificate page of `hosting3m.com`, which was on (owner's screenshot, 2026-12-29). To check the result, **[laptop]**, read-only:

```sh
for h in hosting3m.com hotelerp.hosting3m.com agroerp.hosting3m.com sanjose.hosting3m.com n8n.hosting3m.com; do
  echo "$h: $(curl -sI "https://$h/" | grep -i '^strict-transport-security')"
done
```

**Decision (owner, 2026-12-29): keep HSTS on, without `includeSubDomains`. Not applied yet.** The owner changes it in the panel. Once applied, the first line of the command above must show `max-age` without
`includeSubDomains`; then update this section and the comment in the nginx file. A browser that already stored the old rule keeps it until its next visit to `hosting3m.com`, or until the six months pass.
