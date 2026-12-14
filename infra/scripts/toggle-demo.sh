#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# SneakerStore Live Demo Toggle Helper
# Safely toggles individual architecture tiers & security/performance layers
# during Cloud Computing grading demos.
# ==============================================================================

APP_DIR="${APP_DIR:-/opt/sneakerstore}"
COMPOSE_FILE="${APP_DIR}/docker-compose.prod.yml"
ENV_FILE="${APP_DIR}/.env.prod"

if [[ ! -f "${COMPOSE_FILE}" ]]; then
  COMPOSE_FILE="$(pwd)/docker-compose.prod.yml"
  ENV_FILE="$(pwd)/.env.prod"
fi

compose_cmd() {
  if [[ -f "${ENV_FILE}" ]]; then
    docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" "$@"
  else
    docker compose -f docker-compose.yml "$@"
  fi
}

# P5: on the shared Zhost VPS 127.0.0.1:3000 is the lab's Grafana and the shop publishes only
# 127.0.0.1:8188 (gateway). The checks below target the old single-host layout.
if [[ "${SNEAKERSTORE_LEGACY_LAYOUT:-}" != "yes" ]]; then
  echo "toggle-demo.sh targets the pre-P5 layout (ports 3000/4000). Use infra/zhost/verify.sh on the shared VPS." >&2
  exit 2
fi
cmd="${1:-help}"
arg="${2:-}"

case "${cmd}" in
  status)
    echo "=== 1. Containers ==="
    compose_cmd ps || true
    echo ""
    echo "=== 2. Health Checks ==="
    echo -n "Frontend (/frontend-health): "
    curl -sS -w " [HTTP %{http_code}]\n" http://127.0.0.1:3000/frontend-health || echo "DOWN"
    echo -n "Backend Live (/api/health/live): "
    curl -sS -w " [HTTP %{http_code}]\n" http://127.0.0.1:4000/api/health/live || echo "DOWN"
    echo -n "Backend Ready+DB (/api/health): "
    curl -sS -w " [HTTP %{http_code}]\n" http://127.0.0.1:4000/api/health || echo "DOWN"
    echo ""
    echo "=== 3. Nginx Security & Optimization Toggles ==="
    ls -l /etc/nginx/snippets/sneakerstore-*.conf 2>/dev/null || echo "(Nginx snippets not installed on this host)"
    ;;

  stop-backend)
    echo "==> Stopping Backend container (Frontend & Nginx remain online)..."
    compose_cmd stop backend
    echo "Verify: Frontend still serves graceful fallback; /api/health returns 503."
    ;;

  start-backend)
    echo "==> Starting Backend container..."
    compose_cmd start backend
    ;;

  stop-frontend)
    echo "==> Stopping Frontend container (Backend API remains online independently)..."
    compose_cmd stop frontend
    echo "Verify: curl http://127.0.0.1:4000/api/products still returns 200 JSON!"
    ;;

  start-frontend)
    echo "==> Starting Frontend container..."
    compose_cmd start frontend
    ;;

  stop-db)
    echo "==> Stopping PostgreSQL container..."
    compose_cmd stop postgres
    echo "Verify: /api/health/live -> 200 OK, /api/health -> 503 (database: down)."
    ;;

  start-db)
    echo "==> Starting PostgreSQL container..."
    compose_cmd start postgres
    echo "Verify: Backend reconnects automatically without restarting backend container."
    ;;

  rate-limit)
    if [[ "${arg}" == "on" ]]; then
      sudo ln -sf /etc/nginx/snippets/rate-limit-strict-on.conf /etc/nginx/snippets/sneakerstore-ratelimit-strict.conf
      sudo ln -sf /etc/nginx/snippets/rate-limit-api-on.conf    /etc/nginx/snippets/sneakerstore-ratelimit-api.conf
      sudo ln -sf /etc/nginx/snippets/rate-limit-web-on.conf    /etc/nginx/snippets/sneakerstore-ratelimit-web.conf
      sudo nginx -t && sudo systemctl reload nginx
      echo "==> Nginx Rate Limiting ENABLED (Layer 7 anti-DDoS active)."
    elif [[ "${arg}" == "off" ]]; then
      sudo ln -sf /etc/nginx/snippets/rate-limit-off.conf /etc/nginx/snippets/sneakerstore-ratelimit-strict.conf
      sudo ln -sf /etc/nginx/snippets/rate-limit-off.conf /etc/nginx/snippets/sneakerstore-ratelimit-api.conf
      sudo ln -sf /etc/nginx/snippets/rate-limit-off.conf /etc/nginx/snippets/sneakerstore-ratelimit-web.conf
      sudo nginx -t && sudo systemctl reload nginx
      echo "==> Nginx Rate Limiting DISABLED (for before/after k6 comparison only!)."
    else
      echo "Usage: $0 rate-limit <on|off>" >&2; exit 1
    fi
    ;;

  perf-cache)
    if [[ "${arg}" == "on" ]]; then
      sudo ln -sf /etc/nginx/snippets/perf-cache-on.conf /etc/nginx/snippets/sneakerstore-perf.conf
      sudo nginx -t && sudo systemctl reload nginx
      echo "==> Nginx Gzip & Proxy Cache ENABLED."
    elif [[ "${arg}" == "off" ]]; then
      sudo ln -sf /etc/nginx/snippets/perf-cache-off.conf /etc/nginx/snippets/sneakerstore-perf.conf
      sudo nginx -t && sudo systemctl reload nginx
      echo "==> Nginx Gzip & Proxy Cache DISABLED (baseline benchmark mode)."
    else
      echo "Usage: $0 perf-cache <on|off>" >&2; exit 1
    fi
    ;;

  *)
    cat <<'EOF'
SneakerStore Demo Toggle CLI
Usage: ./infra/scripts/toggle-demo.sh <command>

Commands:
  status                 Show containers, health probes, and Nginx toggle states
  stop-backend           Stop ONLY backend (proves frontend isolation & graceful UI fallback)
  start-backend          Start backend back up
  stop-frontend          Stop ONLY frontend (proves backend REST API works independently)
  start-frontend         Start frontend back up
  stop-db                Stop ONLY PostgreSQL (proves /api/health -> 503 while /api/health/live -> 200)
  start-db               Start PostgreSQL back up (auto-reconnect)
  rate-limit on|off      Toggle Nginx Layer-7 rate limiting (for DDoS / 429 demo)
  perf-cache on|off      Toggle Nginx Gzip & caching (for before/after k6 load comparison)
EOF
    ;;
esac
