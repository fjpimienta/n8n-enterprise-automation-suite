#!/usr/bin/env bash
# Fails (exit 1) when the demo artifact contains anything that looks like a real host, webhook, credential or personal email.
# Usage: leak-check.sh <artifact-dir>
# Patterns are generic on purpose: no real hostname, identifier or email is written in the repository.
# Third-party author emails that ship inside vendor license comments are allowed by SHA-256 of the lowercased address
# (leak-allowed-emails.sha256), so the addresses themselves are not stored here.
set -uo pipefail

if (($# != 1)) || [[ ! -d "$1" ]]; then
  echo "Usage: $0 <artifact-dir>" >&2
  exit 2
fi
dir="$1"
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
allowed_hosts="$here/leak-allowed-hosts.txt"
allowed_emails="$here/leak-allowed-emails.sha256"

findings=0
report() { # report <rule> <file> <match>
  local shown="${3:0:48}"
  printf 'LEAK [%s] %s: %s%s\n' "$1" "${2#"$dir"/}" "$shown" "$([[ ${#3} -gt 48 ]] && echo '...')" >&2
  findings=$((findings + 1))
}

# 1. Files that must never be published.
while IFS= read -r -d '' f; do
  report forbidden-file "$f" "$(basename "$f")"
done < <(find "$dir" \( -name '*.map' -o -name '.env*' -o -name '*.pem' -o -name '*.key' -o -name '*.p12' -o -name 'id_rsa*' \) -type f -print0)

mapfile -d '' -t files < <(find "$dir" -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.json' -o -name '*.webmanifest' -o -name '*.txt' -o -name '*.mjs' -o -name 'BUILD_INFO' -o -name '.htaccess' \) -print0)

scan() { # scan <rule> <perl-regex> [filter-command...]
  local rule="$1" re="$2" f m
  for f in "${files[@]}"; do
    while IFS= read -r m; do
      [[ -n "$m" ]] && report "$rule" "$f" "$m"
    done < <(grep -oP -- "$re" "$f" 2>/dev/null || true)
  done
}

# 2. Hosts in URLs (http, https, ws, wss) that are not on the allowlist.
mapfile -t hosts_ok < <(grep -vE '^\s*(#|$)' "$allowed_hosts")
for f in "${files[@]}"; do
  while IFS= read -r host; do
    ok=0
    for a in "${hosts_ok[@]}"; do [[ "${host,,}" == "$a" ]] && ok=1 && break; done
    ((ok)) || report host "$f" "$host"
  done < <(grep -oP -- '(?i)\b(?:https?|wss?)://\K[A-Za-z0-9._-]+' "$f" 2>/dev/null | sort -u)
done

# 3. Webhook and n8n identifiers, UUID-shaped path segments after a webhook path, workflow-engine names.
scan webhook-path '(?i)/(?:webhook|webhook-test|webhook-waiting)/[^\s"'"'"'`]{0,40}'
scan n8n-name '(?i)\bn8n[A-Za-z0-9_.-]*'
# 4. Credentials and tokens.
scan jwt 'eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*'
scan bearer '(?i)\bbearer\s+[A-Za-z0-9._~+/=-]{20,}'
scan private-key '-----BEGIN [A-Z ]*PRIVATE KEY-----'
scan cloud-key '\b(?:AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}|xox[abprs]-[A-Za-z0-9-]{10,})\b'
scan secret-assignment '(?i)\b(?:api[_-]?key|secret|password|passwd|token)\b["'"'"']?\s*[:=]\s*["'"'"'][A-Za-z0-9._~+/=-]{16,}["'"'"']'
# 5. IPv4 addresses (not part of a longer dotted number).
scan ipv4 '(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])'

# 6. Emails. Known allowed shapes: the demo placeholder domains, the generated no-email-<timestamp>@<domain> value, vendor
# license addresses listed by hash.
mapfile -t emails_ok < <(grep -vE '^\s*(#|$)' "$allowed_emails" 2>/dev/null | cut -d' ' -f1)
for f in "${files[@]}"; do
  while IFS= read -r email; do
    low="${email,,}"
    case "$low" in
      *@*.invalid | *@example.com | *@example.org | *@ejemplo.com) continue ;;
    esac
    h="$(printf '%s' "$low" | sha256sum | cut -d' ' -f1)"
    ok=0
    for a in "${emails_ok[@]}"; do [[ "$h" == "$a" ]] && ok=1 && break; done
    ((ok)) || report email "$f" "$email"
  done < <(sed -E 's/no-email-\$\{[^}]*\}[^@ ]*@[A-Za-z0-9.-]+//g' "$f" | grep -oP -- '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}' | sort -u)
done

if ((findings > 0)); then
  echo "Leak check FAILED: $findings finding(s) in ${#files[@]} text file(s)." >&2
  exit 1
fi
echo "Leak check passed: ${#files[@]} text file(s) scanned, no findings."
