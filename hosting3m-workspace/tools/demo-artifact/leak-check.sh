#!/usr/bin/env bash
# Fails (exit 1) when the demo artifact contains anything that looks like a real host, webhook, credential, personal email, an identity term of the real
# hotel, or an identifier shaped like a tax id or a bank account.
# Usage: leak-check.sh <artifact-dir>
# Patterns are generic on purpose: no real hostname, identifier or email is written in the repository.
# Third-party author emails that ship inside vendor license comments are allowed by SHA-256 of the lowercased address
# (leak-allowed-emails.sha256), so the addresses themselves are not stored here.
# Identity terms are listed in leak-denied-terms.txt (public names, matched in file contents and in file names). Tax-id, account and bank-label checks are by SHAPE
# only: the matching value is never printed, only the file, the line and the length.
set -uo pipefail

if (($# != 1)) || [[ ! -d "$1" ]]; then
  echo "Usage: $0 <artifact-dir>" >&2
  exit 2
fi
dir="$1"
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
allowed_hosts="$here/leak-allowed-hosts.txt"
allowed_emails="$here/leak-allowed-emails.sha256"
denied_terms="$here/leak-denied-terms.txt"
allowed_numbers="$here/leak-allowed-numbers.txt"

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

mapfile -d '' -t files < <(find "$dir" -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.json' -o -name '*.webmanifest' -o -name '*.svg' -o -name '*.xml' -o -name '*.txt' -o -name '*.mjs' -o -name 'BUILD_INFO' -o -name '.htaccess' \) -print0)

report_shape() { # report_shape <rule> <file> <line> <length>: never prints the matched value
  printf 'LEAK [%s] %s: line %s, %s characters (value not shown)\n' "$1" "${2#"$dir"/}" "$3" "$4" >&2
  findings=$((findings + 1))
}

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

# 7. Identity terms of the real hotel, in file contents and in every file or folder name (images included).
mapfile -t terms < <(grep -vE '^\s*(#|$)' "$denied_terms" 2>/dev/null)
if ((${#terms[@]} == 0)); then
  echo "No identity terms found in $denied_terms: refusing to run without the denylist." >&2
  exit 2
fi
term_args=()
for t in "${terms[@]}"; do term_args+=(-e "$t"); done
for f in "${files[@]}"; do
  while IFS= read -r m; do
    [[ -n "$m" ]] && report identity-term "$f" "$m"
  done < <(grep -oiF "${term_args[@]}" -- "$f" 2>/dev/null | tr '[:upper:]' '[:lower:]' | sort -u || true)
done
while IFS= read -r -d '' f; do
  rel="${f#"$dir"/}"
  norm="${rel,,}"
  norm="${norm//[-. ]/_}"
  for t in "${terms[@]}"; do
    tn="${t,,}"
    tn="${tn//[-. ]/_}"
    if [[ "$norm" == *"$tn"* ]]; then
      report identity-filename "$f" "$t"
      break
    fi
  done
done < <(find "$dir" -type f -print0)

# 8. Identifiers by SHAPE only (the matching value is never printed).
mapfile -t numbers_ok < <(grep -vE '^\s*(#|$)' "$allowed_numbers" 2>/dev/null)
scan_shape() { # scan_shape <rule> <perl-regex> [numbers]: with "numbers", matches listed in leak-allowed-numbers.txt are skipped
  local rule="$1" re="$2" mode="${3:-}" f ln m a ok
  for f in "${files[@]}"; do
    while IFS=: read -r ln m; do
      [[ -n "$m" ]] || continue
      if [[ "$mode" == numbers ]]; then
        ok=0
        for a in "${numbers_ok[@]}"; do [[ "$m" == "$a" ]] && ok=1 && break; done
        if ((ok)); then continue; fi
      fi
      report_shape "$rule" "$f" "$ln" "${#m}"
    done < <(grep -noP -- "$re" "$f" 2>/dev/null || true)
  done
}
# Tax-id shape (13 or 12 characters: 3 or 4 letters, a valid yymmdd date, 3 letters or digits), not inside a longer word.
scan_shape rfc-shape '(?<![A-Za-z0-9])[A-Z&]{3,4}\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[A-Z0-9]{3}(?![A-Za-z0-9])'
# Bank-key shape: exactly 18 digits (not part of a longer number or a decimal).
scan_shape clabe-shape '(?<![\w.])\d{18}(?![\w.])'
# Account shape: 10 to 16 digits that stand alone in text (after a space, a quote, a backtick, ">" or at the line start). Numeric literals in minified code follow
# an operator or a bracket and are not matched.
scan_shape account-shape '(?:(?<=[\s"'"'"'`>])|^)\d{10,16}(?![\w.])' numbers
# A bank label followed by a long number.
scan_shape bank-label '(?i)\b(?:clabe|cuenta|account|iban|swift|banco)\b[^\d\n]{0,20}\d{8,}'

if ((findings > 0)); then
  echo "Leak check FAILED: $findings finding(s) in ${#files[@]} text file(s)." >&2
  exit 1
fi
echo "Leak check passed: ${#files[@]} text file(s) scanned, no findings."
