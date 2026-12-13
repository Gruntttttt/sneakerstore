#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Lightweight VPS Resource, Service & Security Log Monitor
# Zero background RAM overhead — ideal for 1 vCPU / 2 GB RAM / 20 GB SSD VPS
# ==============================================================================

echo "========================================================================"
echo "  SneakerStore VPS Monitor — $(date '+%Y-%m-%d %H:%M:%S %Z')"
echo "========================================================================"

echo ""
echo "[1] CPU Load & Uptime"
uptime

echo ""
echo "[2] Memory & Swap (2 GB RAM Budget)"
free -h

echo ""
echo "[3] Disk Usage (20 GB SSD Budget)"
df -h / /var/backups 2>/dev/null || df -h /

echo ""
echo "[4] Docker Container Resource Snapshot"
docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.NetIO}}" 2>/dev/null || echo "Docker not running"

echo ""
echo "[5] System Services Status"
for svc in nginx docker fail2ban ufw cron; do
  printf "  %-10s: %s\n" "${svc}" "$(systemctl is-active "${svc}" 2>/dev/null || echo 'not-installed')"
done

echo ""
echo "[6] Fail2ban Banned IPs"
sudo fail2ban-client status sshd 2>/dev/null | grep -E "Currently banned|Total banned" || echo "  sshd jail unavailable"
sudo fail2ban-client status nginx-limit-req 2>/dev/null | grep -E "Currently banned|Total banned" || echo "  nginx-limit-req jail unavailable"

echo ""
echo "[7] Nginx Access Log Summary (Last 1000 requests)"
ACCESS_LOG="/var/log/nginx/sneakerstore.access.log"
if [[ -r "${ACCESS_LOG}" ]]; then
  echo "  Status breakdown:"
  tail -n 1000 "${ACCESS_LOG}" | awk '{print $9}' | sort | uniq -c | sort -rn | sed 's/^/    /'
  echo "  Top 5 client IPs:"
  tail -n 1000 "${ACCESS_LOG}" | awk '{print $1}' | sort | uniq -c | sort -rn | head -n 5 | sed 's/^/    /'
else
  echo "  (${ACCESS_LOG} not present on this machine)"
fi

echo ""
echo "[8] Recent Nginx Errors (Last 10 lines)"
ERROR_LOG="/var/log/nginx/sneakerstore.error.log"
if [[ -r "${ERROR_LOG}" ]]; then
  tail -n 10 "${ERROR_LOG}" | sed 's/^/  /'
else
  echo "  (${ERROR_LOG} not present on this machine)"
fi
