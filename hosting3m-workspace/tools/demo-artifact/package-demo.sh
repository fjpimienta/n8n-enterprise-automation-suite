#!/usr/bin/env bash
# Packages the built hotel-erp `demo` configuration into a publishable artifact.
# Used by .github/workflows/hotel-demo-artifact.yml; it can also be run locally to inspect an artifact.
#
# Usage: package-demo.sh <built-dir> <out-dir> <source-commit> <source-ref>
#   <built-dir>  the `browser` folder produced by `ng build hotel-erp --configuration demo`
#   <out-dir>    must not exist or must be empty; it receives the artifact (no source maps, no secrets)
#
# What it changes in the COPY only (the build output and the hotel-erp sources are never modified):
#   - removes every source map and the sourceMappingURL comments that point to them
#   - replaces sw.js with the kill-switch service worker (the real sw.js caches unhashed files cache-first)
#   - adds a robots meta tag to index.html, robots.txt, .htaccess, BUILD_INFO and SHA256SUMS
#   - runs leak-check.sh on the result and fails if it finds anything
set -euo pipefail

if (($# != 4)); then
  echo "Usage: $0 <built-dir> <out-dir> <source-commit> <source-ref>" >&2
  exit 2
fi
built_dir="$1"
out_dir="$2"
source_commit="$3"
source_ref="$4"
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

if [[ ! "$source_commit" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Source commit must be a full 40-character lowercase hex SHA." >&2
  exit 2
fi
if [[ ! "$source_ref" =~ ^[A-Za-z0-9._/-]+$ ]]; then
  echo "Source ref contains unexpected characters." >&2
  exit 2
fi
if [[ ! -f "$built_dir/index.html" ]]; then
  echo "No index.html in '$built_dir': run the demo build first." >&2
  exit 1
fi
if [[ -e "$out_dir" ]] && [[ -n "$(ls -A "$out_dir")" ]]; then
  echo "Output directory '$out_dir' is not empty." >&2
  exit 1
fi
if find "$built_dir" -type l | grep -q .; then
  echo "The build output contains symbolic links; refusing to package it." >&2
  exit 1
fi
if find "$built_dir" -name '*\\*' -o -name '*
*' | grep -q .; then
  echo "The build output contains a file name with a backslash or a newline; refusing to package it." >&2
  exit 1
fi

mkdir -p "$out_dir"
cp -R "$built_dir"/. "$out_dir"/

# Source maps: delete them and the comments that reference them.
find "$out_dir" -name '*.map' -type f -delete
while IFS= read -r -d '' f; do
  sed -i -E '/^\/\/# sourceMappingURL=.*$/d; s|/\*# sourceMappingURL=[^*]*\*/||g' "$f"
done < <(find "$out_dir" -type f \( -name '*.js' -o -name '*.css' \) -print0)
if grep -rl 'sourceMappingURL' "$out_dir" | grep -q .; then
  echo "A sourceMappingURL reference is still present after cleaning." >&2
  exit 1
fi

# Service worker: the demo never caches.
cp "$here/sw-kill-switch.js" "$out_dir/sw.js"

# Noindex: robots.txt, the header rules (.htaccess) and a meta tag.
cp "$here/robots.txt" "$out_dir/robots.txt"
cp "$here/htaccess" "$out_dir/.htaccess"
if ! grep -q '<meta charset="utf-8">' "$out_dir/index.html"; then
  echo "index.html has no '<meta charset=\"utf-8\">' anchor to place the robots meta tag." >&2
  exit 1
fi
sed -i 's#<meta charset="utf-8">#<meta charset="utf-8">\n  <meta name="robots" content="noindex, nofollow, noarchive">#' "$out_dir/index.html"
grep -q 'name="robots" content="noindex' "$out_dir/index.html" || { echo "robots meta tag was not injected." >&2; exit 1; }

bash "$here/leak-check.sh" "$out_dir"

{
  printf 'source_commit=%s\n' "$source_commit"
  printf 'source_ref=%s\n' "$source_ref"
  printf 'config=demo\n'
  printf 'built_at_utc=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
} > "$out_dir/BUILD_INFO"

(
  cd "$out_dir"
  find . -type f ! -path ./SHA256SUMS -printf '%P\0' | LC_ALL=C sort -z | xargs -0 sha256sum > SHA256SUMS
)

count="$(wc -l < "$out_dir/SHA256SUMS")"
echo "Demo artifact ready in $out_dir: $count file(s) listed in SHA256SUMS (commit=${source_commit:0:12})."
