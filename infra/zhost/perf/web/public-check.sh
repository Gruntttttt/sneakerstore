#!/bin/sh
# Mã HTTP + thời gian của các site công khai trên VPS (lab và shop), chỉ GET trang chủ.
echo "== public-check $1 $(date -Is)"
for h in duonghieuduc.id.vn www.duonghieuduc.id.vn my.duonghieuduc.id.vn load.duonghieuduc.id.vn lab5.duonghieuduc.id.vn sneakerstore.duonghieuduc.id.vn; do
  printf '%-34s %s\n' "$h" "$(curl -s -o /dev/null -m 15 -w '%{http_code} %{time_total}s' "https://$h/" 2>/dev/null || echo ERR)"
done
