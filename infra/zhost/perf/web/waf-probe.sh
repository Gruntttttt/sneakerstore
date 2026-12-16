#!/bin/bash
# Who blocks what: Cloudflare edge (block page) vs the shop's gateway (nginx 403) vs nobody (200).
# Browser User-Agent so Cloudflare's bot rules do not mask the WAF rules. Read-only, about 20 requests.
#   bash waf-probe.sh <label>
H="${H:-sneakerstore.duonghieuduc.id.vn}"
UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36'
T="$(mktemp -d)"
probe() { # expect method path
  local exp="$1" m="$2" u="$3" code who
  code="$(curl -sS -A "$UA" -X "$m" -o "$T/b" -D "$T/h" -m 15 -w '%{http_code}' "https://$H$u" 2>/dev/null)"
  if grep -qiE 'Sorry, you have been blocked|Attention Required|cf-error-details|cf-mitigated' "$T/b" "$T/h"; then who=cloudflare
  elif grep -qiE '<center>nginx</center>|"code":"RATE_LIMITED"' "$T/b"; then who=gateway
  elif [[ "$code" == 405 ]]; then grep -qi 'cloudflare' "$T/b" && who=cloudflare-405 || who=gateway
  elif [[ "$code" =~ ^2|^3 ]]; then who=passed
  else who=reached-app; fi
  printf '%-8s %-4s %-60s %s %-10s expect=%s\n' "$m" "" "$u" "$code" "$who" "$exp"
}
echo "== waf-probe ${1:-} $(date -u +%FT%TZ) host=$H"
echo "-- must be blocked (ideally at cloudflare)"
probe block GET  "/.env"
probe block GET  "/.git/config"
probe block GET  "/xmlrpc.php"
probe block GET  "/wp-login.php"
probe block GET  "/phpmyadmin/"
probe block GET  "/cgi-bin/test"
probe block GET  "/?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E"
probe block GET  "/products?id=1%27%20OR%20%271%27%3D%271"
probe block GET  "/products?category=1%20UNION%20SELECT%20password"
probe block GET  "/?f=..%2F..%2F..%2Fetc%2Fpasswd"
probe block TRACE "/"
probe block PROPFIND "/"
echo "-- must pass"
probe pass GET "/"
probe pass GET "/products"
probe pass GET "/products?q=nike%20air"
probe pass GET "/api/products"
probe pass GET "/api/health"
probe pass GET "/.well-known/security.txt"
probe pass GET "/robots.txt"
probe pass OPTIONS "/api/products"
rm -rf "$T"
