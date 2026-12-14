#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# SneakerStore VPS Hardening & Bootstrap Script
# Target: Ubuntu 22.04 / 24.04 LTS — 1 vCPU, 2 GB RAM, 20 GB SSD
# Fresh, dedicated hosts only. For the shared VPS use docs/HUONG_DAN_VPS_BAO_MAT_2_3.md.
# ==============================================================================

if [[ "${EUID}" -ne 0 ]]; then
  echo "Please run as root (sudo)." >&2
  exit 1
fi

# P5 guard: this script resets UFW defaults, enables UFW, creates swap and restarts services.
# On the SHARED Zhost VPS (HAProxy, labs, Tailscale SSH) that would break other sites. Refuse unless
# the operator explicitly confirms a dedicated, empty host. Shared host: use infra/zhost/ + docs/p5/.
if [[ "${SNEAKERSTORE_DEDICATED_HOST:-}" != "yes" ]] || pgrep -x haproxy >/dev/null 2>&1 \
   || { command -v docker >/dev/null 2>&1 && [[ -n "$(docker ps -q 2>/dev/null)" ]]; }; then
  echo "Refusing: shared host detected or SNEAKERSTORE_DEDICATED_HOST=yes not set. See docs/p5/HUONG_DAN_TRIEN_KHAI_P5_MOBAXTERM.md" >&2
  exit 2
fi

DOMAIN="${DOMAIN:-sneakerstore.duonghieuduc.id.vn}"
EMAIL="${EMAIL:-}"
APP_DIR="${APP_DIR:-/opt/sneakerstore}"
DEPLOY_USER="${DEPLOY_USER:-${SUDO_USER:-ubuntu}}"

if [[ "$DOMAIN" != "sneakerstore.duonghieuduc.id.vn" ]]; then
  echo "Refusing to configure a different domain." >&2
  exit 1
fi

# Never enable UFW or change authentication from an unverified root session.
connection="${SSH_CONNECTION:-}"
if [[ -z "${SUDO_USER:-}" || "${SUDO_USER:-}" == root || "${connection##* }" != 8686 ]]; then
  echo "Use a verified non-root sudo session on SSH 8686. No changes made." >&2
  exit 1
fi
if ! ss -H -lnt 'sport = :8686' | grep -q . ; then
  echo "No local SSH listener detected on TCP 8686. No changes made." >&2
  exit 1
fi
if [[ -n "$(ss -H -lnt '( sport = :80 or sport = :443 )')" || -d /var/lib/tailscale ]]; then
  echo "Existing web listener or Tailscale detected. Follow the shared VPS guide instead." >&2
  exit 1
fi

echo "==> [1/9] Creating 2 GB Swap file (safety net for 2 GB RAM VPS)..."
if [[ ! -f /swapfile ]]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl vm.swappiness=10
  echo 'vm.swappiness=10' > /etc/sysctl.d/99-sneakerstore-swap.conf
fi

echo "==> [2/9] Installing system packages (Nginx, Certbot, UFW, Fail2ban, Docker, Logrotate)..."
apt-get update -y
apt-get install -y --no-install-recommends \
  ca-certificates curl gnupg lsb-release jq ufw fail2ban nginx \
  certbot python3-certbot-nginx logrotate cron

if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
usermod -aG docker "${DEPLOY_USER}" || true
systemctl enable --now docker

echo "==> [3/9] Allowing SSH 8686, HTTP 80 and HTTPS 443 in UFW..."
ufw allow 8686/tcp comment 'SSH'
ufw default deny incoming
ufw default allow outgoing
ufw allow 80/tcp comment 'HTTP'
ufw allow 443/tcp comment 'HTTPS'
ufw --force enable
ufw status verbose

echo "==> [4/9] Hardening SSH (disable root login & password auth when SSH key exists)..."
DEPLOY_HOME="$(eval echo "~${DEPLOY_USER}")"
if [[ -s "${DEPLOY_HOME}/.ssh/authorized_keys" ]]; then
  cat > /etc/ssh/sshd_config.d/99-sneakerstore-hardening.conf <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
MaxAuthTries 4
X11Forwarding no
EOF
  sshd -t && systemctl reload ssh || systemctl reload sshd
  echo "    SSH hardened (SSH key verified for ${DEPLOY_USER})."
else
  echo "    WARNING: ${DEPLOY_HOME}/.ssh/authorized_keys is empty — skipping PasswordAuthentication=no to avoid lockout!"
  echo "    Add your SSH public key first, then re-run this script."
fi

echo "==> [5/9] Configuring Fail2ban (SSH + Nginx rate-limit & bot protection)..."
cp "${APP_DIR}/infra/fail2ban/jail.local" /etc/fail2ban/jail.local
systemctl enable --now fail2ban
systemctl restart fail2ban

echo "==> [6/9] Preparing upload, cache, log, and backup directories..."
mkdir -p /var/www/sneakerstore/uploads /var/www/certbot /var/cache/nginx/sneakerstore \
         /var/log/sneakerstore /var/backups/sneakerstore
chown -R "${DEPLOY_USER}:www-data" /var/www/sneakerstore/uploads /var/log/sneakerstore
chmod -R 775 /var/www/sneakerstore/uploads

echo "==> [7/9] Installing Nginx Reverse Proxy, toggleable snippets, and Logrotate..."
cp "${APP_DIR}/infra/nginx/snippets/"*.conf /etc/nginx/snippets/
ln -sf /etc/nginx/snippets/rate-limit-strict-on.conf /etc/nginx/snippets/sneakerstore-ratelimit-strict.conf
ln -sf /etc/nginx/snippets/rate-limit-api-on.conf    /etc/nginx/snippets/sneakerstore-ratelimit-api.conf
ln -sf /etc/nginx/snippets/rate-limit-web-on.conf    /etc/nginx/snippets/sneakerstore-ratelimit-web.conf
ln -sf /etc/nginx/snippets/perf-cache-on.conf        /etc/nginx/snippets/sneakerstore-perf.conf

cp "${APP_DIR}/infra/logrotate/sneakerstore" /etc/logrotate.d/sneakerstore

# Bootstrap HTTP-only config first so Certbot can issue SSL certificates cleanly
cat > /etc/nginx/sites-available/sneakerstore.conf <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 200 'SneakerStore bootstrap ready'; }
}
EOF
ln -sf /etc/nginx/sites-available/sneakerstore.conf /etc/nginx/sites-enabled/sneakerstore.conf
nginx -t && systemctl enable --now nginx && systemctl reload nginx

echo "==> [8/9] Issuing Let's Encrypt SSL/TLS certificate & enabling full HTTPS Reverse Proxy..."
if [[ -n "${EMAIL}" ]]; then
  certbot certonly --webroot -w /var/www/certbot \
    -d "${DOMAIN}" --email "${EMAIL}" --agree-tos --non-interactive || true
fi

if [[ -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]]; then
  install -m 644 "${APP_DIR}/infra/nginx/sneakerstore.conf" /etc/nginx/sites-available/sneakerstore.conf
  nginx -t && systemctl reload nginx
  systemctl enable --now certbot.timer || true
  echo "    HTTPS enabled with Certbot auto-renew!"
else
  echo "    SSL cert not yet issued (ensure DNS points to VPS or use Cloudflare Origin Cert)."
  echo "    Then run: sudo certbot certonly --webroot -w /var/www/certbot -d ${DOMAIN}"
fi

echo "==> [9/9] Installing daily automated backup Cron Job (02:30 AM)..."
chmod +x "${APP_DIR}/infra/scripts/"*.sh
cat > /etc/cron.d/sneakerstore-backup <<EOF
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
30 2 * * * root ${APP_DIR}/infra/scripts/backup-db.sh >> /var/log/sneakerstore/backup.log 2>&1
EOF
chmod 644 /etc/cron.d/sneakerstore-backup
systemctl enable --now cron

echo "=============================================================================="
echo "VPS bootstrap completed for ${DOMAIN}!"
echo "Next steps:"
echo "  1. Configure ${APP_DIR}/.env.prod with private credentials and the published image tag."
echo "  2. Confirm PostgreSQL is healthy before deploying the verified tag."
echo "=============================================================================="
