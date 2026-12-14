#!/usr/bin/env bash
# Content-level smoke test through the gateway operator listener (127.0.0.1:8188). Read-only.
# A plain "HTTP 200" is not enough (P4: SSR answered 200 with the outage panel), so the SSR pages must
# carry data that the backend returned a moment ago, and must not show the fallback panel.
# Data-agnostic: production starts with an EMPTY catalogue (no demo seed), so the expected content is
# taken from the live API instead of hard-coded brand names.
#   verify.sh [expected APP_VERSION]          exit 0 = healthy
set -Eeuo pipefail
SS_SCRIPT=verify
. "$(dirname "$(readlink -f "$0")")/lib.sh"
BASE="${SS_VERIFY_BASE:-http://127.0.0.1:8188}"
want_version="${1:-}"
tmp="$(mktemp -d)"; trap 'rm -rf "${tmp}"' EXIT
fail=0
# Outage panel (components/layout/backend-unavailable.tsx) and generic error pages.
OUTAGE='Backend API đang tạm ngưng|không thể kết nối tới máy chủ Backend|BackendUnavailable|Application error'

get() { # prints the HTTP status, or 000 if the transfer failed (never a concatenation of both)
  local code
  # A (fake) session cookie makes the gateway BYPASS its micro-cache: otherwise stale-on-error could
  # keep serving the previous release's good HTML while the new one is broken.
  code="$(curl -sS -o "${tmp}/body" -D "${tmp}/headers" -w '%{http_code}' --max-time 15 --compressed \
    -H "X-Sneakerstore-Verify: 1" -H "Cookie: sneakerstore_session=verify-cache-bypass" "${BASE}$1" 2>/dev/null)" || code=000
  case "$1" in
    /|/products|/robots.txt|/api/products*|/api/storefront/filters)
      if [[ "$code" == 200 ]] && ! grep -Eiq '^x-cache:[[:space:]]*BYPASS[[:space:]]*' "$tmp/headers"; then
        ss_log "FAIL $1 (missing X-Cache: BYPASS)"
        code=000
      fi ;;
  esac
  echo "$code"
}
ok()  { ss_log "ok   $*"; }
bad() { ss_log "FAIL $*"; fail=1; }
check() { # name, path, extended regex that MUST match (grep -E), fixed string that must match (optional)
  local code; code="$(get "$2")"
  if [[ "${code}" != 200 ]]; then bad "$1 (${code})"; return; fi
  if grep -Eiq -- "${OUTAGE}" "${tmp}/body"; then bad "$1 (200 but outage/fallback content)"; return; fi
  if ! grep -Eq -- "$3" "${tmp}/body"; then bad "$1 (200 but expected content missing)"; return; fi
  if [[ -n "${4:-}" ]] && ! grep -Fq -- "$4" "${tmp}/body"; then bad "$1 (200 but live data '$4' missing)"; return; fi
  ok "$1 (${code}, $(wc -c < "${tmp}/body") bytes)"
}

check gateway  /healthz            '^ok'
check api-db   /api/health         '"database":"up"'

# What the database holds right now decides what the pages must show.
products=0 brand_id=""
if [[ "$(get '/api/products?limit=4')" == 200 ]] && grep -q '"products":\[' "${tmp}/body"; then
  grep -q '"products":\[{' "${tmp}/body" && products=1
  ok "api-catalog (products: $([[ ${products} == 1 ]] && echo yes || echo 'none yet'))"
else
  bad "api-catalog"
fi
if [[ "$(get /api/storefront/filters)" == 200 ]] && grep -q '"brands":\[' "${tmp}/body"; then
  brand_id="$(grep -o '"brands":\[{"id":"[^"]*"' "${tmp}/body" | sed 's/.*"id":"//; s/"$//' || true)"
  ok "api-filters (first brand id: ${brand_id:-none yet})"
else
  bad "api-filters"
fi

# /products: SSR renders the filter panel from /api/storefront/filters -> the live brand id must be in it.
check products /products '<main' "${brand_id}"
# Home: SSR renders product cards -> at least one /products/<slug> link when the catalogue is not empty.
if [[ ${products} == 1 ]]; then check home / 'href="/products/[a-z0-9]'; else check home / '<main'; fi
check robots   /robots.txt         '^User-[Aa]gent'
[[ ${products} == 1 && -n "${brand_id}" ]] || ss_log "note: catalogue empty, content checks limited to 'no outage panel' (add products in /admin, then re-run)"

if [[ -n "${want_version}" ]]; then
  for endpoint in /api/health/live /frontend-health; do
    if [[ "$(get "$endpoint")" == 200 ]] && grep -Fq "\"version\":\"$want_version\"" "$tmp/body"; then
      ok "$endpoint version $want_version"
    else
      bad "$endpoint version (want $want_version)"
    fi
  done
fi
exit "${fail}"
