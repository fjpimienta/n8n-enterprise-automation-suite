#!/usr/bin/env bash
# Tests for hosting3m-workspace/tools/demo-artifact (package-demo.sh, leak-check.sh and the server rule files).
# Fixtures are generated in a temp dir. They use reserved example names only: no real host, token or address.
# Optional: DEMO_BUILD_DIR=<path to a real `ng build dashboard --configuration demo` browser folder> also packages it.
set -u

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
tool_dir="$repo_root/hosting3m-workspace/tools/demo-artifact"
package_script="$tool_dir/package-demo.sh"
leak_script="$tool_dir/leak-check.sh"

temp_dir="$(mktemp -d)"
trap 'rm -rf "$temp_dir"' EXIT

failures=0
fail() {
  printf 'FAIL: %s\n' "$1" >&2
  failures=$((failures + 1))
}
assert_exit() { [[ "$3" -eq "$2" ]] || fail "$1 (expected exit $2, got $3)"; }
assert_contains() { grep -Fq -- "$3" "$2" || fail "$1 (missing '$3')"; }
assert_not_contains() { ! grep -Fq -- "$3" "$2" || fail "$1 (unexpected '$3')"; }
assert_file() { [[ -f "$2" ]] || fail "$1 (missing file $2)"; }
assert_no_file() { [[ ! -e "$2" ]] || fail "$1 (unexpected path $2)"; }

out="$temp_dir/stdout"
err="$temp_dir/stderr"
status=0
run() {
  if "$@" > "$out" 2> "$err"; then status=0; else status=$?; fi
}

htaccess="$tool_dir/htaccess"
nginx="$tool_dir/nginx.conf.snippet"
kill_switch="$tool_dir/sw-kill-switch.js"

# ---- Static checks on the rule files ------------------------------------------------------------------------
assert_contains "htaccess disables directory listings" "$htaccess" "Options -Indexes"
assert_contains "htaccess blocks dotfiles" "$htaccess" 'RedirectMatch 404 (^|/)\.'
assert_contains "htaccess has the SPA fallback" "$htaccess" "RewriteRule . /index.html [L]"
assert_contains "htaccess sends noindex" "$htaccess" "noindex, nofollow, noarchive"
assert_contains "htaccess denies framing" "$htaccess" 'Header always set X-Frame-Options "DENY"'
assert_contains "htaccess revalidates html/js/css/manifest" "$htaccess" 'Header always set Cache-Control "no-cache"'
assert_contains "htaccess caches images and fonts for one day" "$htaccess" 'Header always set Cache-Control "public, max-age=86400"'
assert_not_contains "htaccess never uses immutable" "$htaccess" "immutable"
assert_contains "nginx snippet disables autoindex" "$nginx" "autoindex off;"
assert_contains "nginx snippet blocks dotfiles" "$nginx" 'location ~ /\. { return 404; }'
# shellcheck disable=SC2016 # single quotes are intentional: the literal nginx text contains $uri, which must not expand
assert_contains "nginx snippet has the SPA fallback" "$nginx" 'try_files $uri $uri/ /index.html;'
assert_contains "nginx snippet denies framing" "$nginx" 'add_header X-Frame-Options "DENY" always;'
assert_not_contains "nginx snippet never uses immutable" "$nginx" "immutable"
assert_contains "nginx snippet caches images and fonts for one day" "$nginx" 'Cache-Control "public, max-age=86400"'
# Both snippets must carry the same Content-Security-Policy.
csp_htaccess="$(grep -oP 'Content-Security-Policy "\K[^"]+' "$htaccess" | head -1)"
csp_nginx="$(grep -oP 'Content-Security-Policy "\K[^"]+' "$nginx" | sort -u)"
[[ -n "$csp_htaccess" && "$csp_htaccess" == "$csp_nginx" ]] || fail "the CSP differs between .htaccess and the nginx snippet"
assert_not_contains "the CSP has no wildcard source" "$htaccess" "default-src *"
assert_contains "the CSP forbids network calls to other origins" "$htaccess" "connect-src 'self'"

# ---- Kill-switch service worker: it must not navigate, reload or control clients --------------------------------
for forbidden in navigate reload 'location' 'clients.' 'openWindow' "addEventListener('fetch'" 'addEventListener("fetch"'; do
  assert_not_contains "kill switch does not use '$forbidden'" "$kill_switch" "$forbidden"
done
assert_contains "kill switch deletes caches" "$kill_switch" "caches.delete"
assert_contains "kill switch unregisters itself" "$kill_switch" "registration.unregister()"

# ---- leak-check.sh -------------------------------------------------------------------------------------------
make_clean() { # make_clean <dir>
  mkdir -p "$1/assets"
  printf '<!doctype html><html><head><meta charset="utf-8"></head><body><app-root></app-root></body></html>\n' > "$1/index.html"
  # shellcheck disable=SC2016 # single quotes are intentional: the JavaScript fixture contains ${...}, which must not expand
  printf 'const api="https://demo.invalid/crud";const d=`no-email-${Date.now()}@corp.example.test`;\n' > "$1/main.js"
  printf 'a{color:red}\n' > "$1/styles.css"
}
leak_case() { # leak_case <name> <file> <content> <expected rule>
  local d="$temp_dir/leak-$1"
  make_clean "$d"
  printf '%s\n' "$3" >> "$d/$2"
  run bash "$leak_script" "$d"
  assert_exit "leak fixture '$1' fails" 1 "$status"
  assert_contains "leak fixture '$1' names rule $4" "$err" "[$4]"
}

clean="$temp_dir/clean"
make_clean "$clean"
run bash "$leak_script" "$clean"
assert_exit "clean fixture passes" 0 "$status"
assert_contains "clean fixture message" "$out" "Leak check passed"

run bash "$leak_script"
assert_exit "no arguments" 2 "$status"

jwt_fixture="$(printf 'eyJ%s.%s.%s' 'aaaaaaaaaaaa' 'bbbbbbbbbbbb' 'cccc')"
leak_case host main.js 'fetch("https://api.example-leak.test/v1/items")' host
leak_case websocket main.js 'new WebSocket("wss://ws.example-leak.test/s")' host
leak_case webhook main.js 'const u="/webhook/00000000-0000-0000-0000-000000000000/x"' webhook-path
leak_case webhook-test main.js 'const u="/webhook-test/abc"' webhook-path
leak_case n8n-name main.js 'const N8N_WHATSAPP_WEBHOOK = ""' n8n-name
leak_case jwt main.js "const t='$jwt_fixture'" jwt
bearer_fixture="$(printf 'h="Authorization: Bearer %s%s"' 'abcdefghijklm' 'nopqrstuvwxyz0123')"
leak_case bearer main.js "$bearer_fixture" bearer
leak_case private-key main.js '-----BEGIN RSA PRIVATE KEY-----' private-key
cloud_fixture="$(printf 'k="%s%s"' 'AKIA' 'ABCDEFGHIJKLMNOP')"
leak_case cloud-key main.js "$cloud_fixture" cloud-key
secret_fixture="$(printf 'const apiKey = "%s%s"' 'abcdefgh' 'ijklmnop1234')"
leak_case secret main.js "$secret_fixture" secret-assignment
leak_case ipv4 main.js 'h="192.0.2.10"' ipv4
leak_case email main.js 'c="someone@example-leak.test"' email
leak_case email-plain main.js 'c="guest.name@corp.example.test"' email

# Identity terms of the real hotel (file contents and file names) and identifiers by SHAPE. Every fixture value below is fictional;
# the terms come from the denylist file itself, so no identity text is repeated in this test.
denied_file="$tool_dir/leak-denied-terms.txt"
first_term="$(grep -vE '^\s*(#|$)' "$denied_file" | head -1)"
name_term="$(grep -vE '^\s*(#|$)' "$denied_file" | tail -1)"
[[ -n "$first_term" && -n "$name_term" ]] || fail "the identity denylist has no terms"
leak_case identity-term main.js "const t=\"Welcome to the ${first_term^^} hotel\"" identity-term
d="$temp_dir/leak-identity-svg"
make_clean "$d"
printf '<svg xmlns="http://www.w3.org/2000/svg"><title>%s</title></svg>\n' "$first_term" > "$d/assets/mark.svg"
run bash "$leak_script" "$d"
assert_exit "an identity term inside an svg fails" 1 "$status"
assert_contains "svg identity rule" "$err" "[identity-term]"
d="$temp_dir/leak-identity-file"
make_clean "$d"
: > "$d/assets/${name_term}.png"
run bash "$leak_script" "$d"
assert_exit "an identity term in a file name fails" 1 "$status"
assert_contains "file name identity rule" "$err" "[identity-filename]"
d="$temp_dir/leak-identity-folder"
make_clean "$d"
mkdir -p "$d/${first_term// /-}-files"
: > "$d/${first_term// /-}-files/readme.txt"
run bash "$leak_script" "$d"
assert_exit "an identity term in a folder name fails" 1 "$status"
rfc_fixture="$(printf 'const r="%s%s%s"' 'ABCD' '010101' 'XYZ')"
leak_case rfc-shape main.js "$rfc_fixture" rfc-shape
rfc3_fixture="$(printf 'const r="%s%s%s"' 'ABC' '991231' '9A9')"
leak_case rfc-shape-three-letters main.js "$rfc3_fixture" rfc-shape
clabe_fixture="$(printf 'const c="Ref %s%s"' '123456789' '012345678')"
leak_case clabe-shape main.js "$clabe_fixture" clabe-shape
account_fixture="$(printf 'const n="Ref %s"' '9876543210')"
leak_case account-shape main.js "$account_fixture" account-shape
leak_case account-shape-sixteen main.js "const n='x 1234567890123456'" account-shape
leak_case bank-label main.js 'const t="CLABE: 12345678"' bank-label
leak_case bank-label-account main.js 'const t="No. Cuenta - 1234567890"' bank-label
# The matching value is never printed, only the file, the line and the length.
run bash "$leak_script" "$temp_dir/leak-clabe-shape"
assert_not_contains "a shape finding does not print the number" "$err" "123456789012345678"
run bash "$leak_script" "$temp_dir/leak-rfc-shape"
assert_not_contains "a shape finding does not print the identifier" "$err" "ABCD010101XYZ"
# Numbers that are not account-like stay allowed: code literals after an operator or a bracket, listed vendor constants, short numbers, decimals, hex words.
d="$temp_dir/leak-numbers-allowed"
make_clean "$d"
# shellcheck disable=SC2016 # the JavaScript fixture is literal text
printf 'x={ALICEBLUE:4042850303,b:[1234567890123],c:f(1234567890),d:12345678901234567890n};y=a?1234567890:0;return 4278190080;z=" 4294967295 ";p="0000000000 65535 f ";q="1.234567890123456";r="0x1234567890abcdef";s=" 123456789 ";\n' >> "$d/main.js"
run bash "$leak_script" "$d"
assert_exit "code literals, listed vendor constants and short numbers pass" 0 "$status"
# A tax-id-like word that is not a valid date does not match.
d="$temp_dir/leak-rfc-negative"
make_clean "$d"
printf 'const k="ABCD999999XYZ";const w="ABCDEFGH010101XYZ";\n' >> "$d/main.js"
run bash "$leak_script" "$d"
assert_exit "a word without a valid date and a longer word pass" 0 "$status"
# Without the denylist the check refuses to run.
d="$temp_dir/tool-copy"
mkdir -p "$d"
cp "$tool_dir"/leak-check.sh "$tool_dir"/leak-allowed-hosts.txt "$tool_dir"/leak-allowed-emails.sha256 "$tool_dir"/leak-allowed-numbers.txt "$d"/
run bash "$d/leak-check.sh" "$clean"
assert_exit "a missing denylist refuses to run" 2 "$status"

d="$temp_dir/leak-map"
make_clean "$d"
printf '{}\n' > "$d/main.js.map"
run bash "$leak_script" "$d"
assert_exit "a source map fails" 1 "$status"
assert_contains "source map rule" "$err" "[forbidden-file]"

d="$temp_dir/leak-env"
make_clean "$d"
printf 'X=1\n' > "$d/.env.local"
run bash "$leak_script" "$d"
assert_exit "an env file fails" 1 "$status"

# Allowed shapes keep passing.
d="$temp_dir/leak-allowed"
make_clean "$d"
printf 'const m="demo@example.invalid";const x="http://www.w3.org/2000/svg";const c="https://cdn.jsdelivr.net/npm/x";\n' >> "$d/main.js"
run bash "$leak_script" "$d"
assert_exit "allowed placeholders and CDN hosts pass" 0 "$status"
# The generated no-email value passes whatever domain follows it (the domain is not stored in the repository).
d="$temp_dir/leak-noemail"
make_clean "$d"
# shellcheck disable=SC2016 # single quotes are intentional: the JavaScript fixture contains ${...}, which must not expand
printf 'x=`no-email-${Date.now()}@another.example.test`;\n' >> "$d/main.js"
run bash "$leak_script" "$d"
assert_exit "the generated no-email address passes" 0 "$status"

# ---- package-demo.sh -----------------------------------------------------------------------------------------
fake_commit="0123456789abcdef0123456789abcdef01234567"
built="$temp_dir/built"
mkdir -p "$built/assets/images"
printf '<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <title>t</title>\n</head>\n<body><app-root></app-root></body>\n</html>\n' > "$built/index.html"
# shellcheck disable=SC2016 # single quotes are intentional: the JavaScript fixture contains backticks, which must not run
printf 'console.log(1);\nconst s=`a{} /*# sourceMappingURL=x.component.css.map */`;\n//# sourceMappingURL=main.js.map\n' > "$built/main.js"
printf '{"version":3,"sources":["secret/source.ts"]}\n' > "$built/main.js.map"
printf 'a{color:red}\n/*# sourceMappingURL=styles.css.map */\n' > "$built/styles.css"
printf '{}\n' > "$built/styles.css.map"
printf 'self.addEventListener("fetch",()=>{}); // the real sw.js\n' > "$built/sw.js"
printf '{"name":"x"}\n' > "$built/manifest.webmanifest"
printf 'png\n' > "$built/assets/images/icon.png"

artifact="$temp_dir/artifact"
run bash "$package_script" "$built" "$artifact" "$fake_commit" feat/test
assert_exit "packaging the fixture" 0 "$status"
assert_no_file "no source map in the artifact" "$artifact/main.js.map"
assert_no_file "no css source map in the artifact" "$artifact/styles.css.map"
if grep -rq 'sourceMappingURL' "$artifact"; then fail "sourceMappingURL references remain"; fi
assert_contains "main.js keeps its code" "$artifact/main.js" "console.log(1);"
assert_contains "robots meta tag injected" "$artifact/index.html" '<meta name="robots" content="noindex, nofollow, noarchive">'
assert_file "robots.txt shipped" "$artifact/robots.txt"
assert_contains "robots.txt disallows everything" "$artifact/robots.txt" "Disallow: /"
assert_file ".htaccess shipped" "$artifact/.htaccess"
assert_contains "BUILD_INFO commit" "$artifact/BUILD_INFO" "source_commit=$fake_commit"
assert_contains "BUILD_INFO config" "$artifact/BUILD_INFO" "config=demo"
assert_not_contains "the real sw.js is replaced" "$artifact/sw.js" "the real sw.js"
assert_contains "the kill switch is installed" "$artifact/sw.js" "registration.unregister()"
assert_contains "SHA256SUMS lists dotfiles" "$artifact/SHA256SUMS" ".htaccess"
(cd "$artifact" && sha256sum -c --quiet SHA256SUMS) || fail "SHA256SUMS does not verify"
assert_contains "the build input is untouched" "$built/main.js" "sourceMappingURL"
assert_file "the build input keeps its source maps" "$built/main.js.map"

run bash "$package_script" "$built" "$artifact" "$fake_commit" feat/test
assert_exit "a non-empty output directory is refused" 1 "$status"
run bash "$package_script" "$built" "$temp_dir/a2" "not-a-sha" feat/test
assert_exit "a bad commit is refused" 2 "$status"
run bash "$package_script" "$built" "$temp_dir/a3" "$fake_commit" 'bad ref;'
assert_exit "a bad ref is refused" 2 "$status"
run bash "$package_script" "$temp_dir/missing" "$temp_dir/a4" "$fake_commit" feat/test
assert_exit "a missing build is refused" 1 "$status"
run bash "$package_script" "$built"
assert_exit "missing arguments" 2 "$status"

linked="$temp_dir/built-link"
cp -R "$built" "$linked"
ln -s /etc/hostname "$linked/link.txt"
run bash "$package_script" "$linked" "$temp_dir/a5" "$fake_commit" feat/test
assert_exit "a symbolic link in the build is refused" 1 "$status"

leaky="$temp_dir/built-leaky"
cp -R "$built" "$leaky"
printf 'fetch("https://api.example-leak.test/webhook/abc");\n' >> "$leaky/main.js"
run bash "$package_script" "$leaky" "$temp_dir/a6" "$fake_commit" feat/test
assert_exit "a leak in the build fails the packaging" 1 "$status"
assert_contains "the packaging reports the leak" "$err" "LEAK"
assert_no_file "no BUILD_INFO is written for a leaking build" "$temp_dir/a6/BUILD_INFO"

identity="$temp_dir/built-identity"
cp -R "$built" "$identity"
printf 'const t="%s";\n' "$first_term" >> "$identity/main.js"
run bash "$package_script" "$identity" "$temp_dir/a8" "$fake_commit" feat/test
assert_exit "an identity term in the build fails the packaging" 1 "$status"
assert_contains "the packaging reports the identity term" "$err" "[identity-term]"
assert_no_file "no BUILD_INFO is written for a build with an identity term" "$temp_dir/a8/BUILD_INFO"

nometa="$temp_dir/built-nometa"
cp -R "$built" "$nometa"
printf '<html><head></head><body></body></html>\n' > "$nometa/index.html"
run bash "$package_script" "$nometa" "$temp_dir/a7" "$fake_commit" feat/test
assert_exit "an index.html without the charset anchor is refused" 1 "$status"

# ---- Optional: the real build ------------------------------------------------------------------------------------
if [[ -n "${DEMO_BUILD_DIR:-}" ]]; then
  run bash "$package_script" "$DEMO_BUILD_DIR" "$temp_dir/real-artifact" "$fake_commit" feat/test
  assert_exit "the real demo build packages and passes the leak check" 0 "$status"
  run bash "$leak_script" "$DEMO_BUILD_DIR"
  assert_exit "the raw build output (with source maps) is flagged" 1 "$status"
fi

if ((failures > 0)); then
  printf '%d failure(s).\n' "$failures" >&2
  exit 1
fi
echo "All demo artifact tests passed."
