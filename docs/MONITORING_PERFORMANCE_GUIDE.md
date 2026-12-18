# SneakerStore · Hướng dẫn Monitoring và Performance Testing

## Quick Start

1. [Monitoring VPS](#2-monitoring-vps-qua-quyền-chỉ-đọc) — dùng quyền SSH đã cấp để quan sát health, log và mở Grafana qua tunnel.
2. [Docker Local Staging](#3-docker-local-staging) — trên macOS Apple Silicon, chuẩn bị ENV, khởi động project riêng và seed fixture một lần cho volume mới.
3. [Chạy k6](#4-chạy-kiểm-thử-trên-docker-local-staging) — kiểm tra health, chạy Smoke Browse trước rồi chọn workload cần đo. Runner chỉ nhắm gateway loopback của staging.
4. [Kết quả kiểm thử](#6-số-liệu-thực-nghiệm-đã-đối-chiếu) — mở số liệu và artifact đã lưu nếu chỉ cần xem kết quả.

## 1. Phạm vi và kiến trúc

Phần 5 theo dõi sức khỏe, tài nguyên và log của SneakerStore, đồng thời lưu số đo để đánh giá thay đổi cấu hình. Phần 7 kiểm tra chức năng, tải đọc, burst, độ bền, giới hạn request và phục hồi trên dữ liệu fixture.

| Môi trường | Luồng chính | Phạm vi |
|---|---|---|
| VPS production dùng chung Lab5/Lab6 | Người dùng → Cloudflare Tunnel → Nginx → Next.js / Express–Prisma → PostgreSQL. Node Exporter cấp metric host cho Prometheus; Grafana hiển thị; collector đọc qua SSH. | Quan sát theo quyền được cấp. Host monitoring có bằng chứng lịch sử; hiệu năng production và Cloudflare E2E chưa đo. |
| Docker Local Staging | k6 trên máy local → `127.0.0.1:18188` → Nginx → Next.js / Express–Prisma → PostgreSQL fixture. Runner ghi health, Docker stats và cgroup cùng kết quả k6. | Project `sneakerstore-perf-local`, mạng và volume riêng. Tổng quota cấu hình 1 CPU / 560 MiB. Workload đọc và ghi fixture đều đi qua gateway loopback. |

VPS có ngân sách slice riêng. Hai môi trường khác nền tảng chạy, tuyến mạng, dữ liệu, quy tắc edge và tải nền. Số VU hay latency local chỉ áp dụng cho profile đã đo. [Compose staging](../docker-compose.perf-local.yml) · [Bằng chứng Docker isolation](../artifacts/performance/local/evidence/isolation.txt)

## 2. Monitoring VPS qua quyền chỉ đọc

### Kết nối và mở dashboard

Cần Tailscale đang kết nối, tài khoản SSH đã được cấp quyền đọc, host key được quản trị viên xác nhận và quyền Grafana phù hợp. Lấy alias hoặc tên Tailscale qua kênh nhóm. Giá trị `PERF_SSH_TARGET` có thể là alias SSH hoặc đích được cấp dưới dạng `user@host`. Dùng cổng SSH đã thống nhất; môi trường đã kiểm chứng dùng `8686`.

```sh
printf 'SSH alias hoặc đích được cấp: '
read -r PERF_SSH_TARGET
PERF_SSH_PORT=8686
ssh -o StrictHostKeyChecking=yes -o ConnectTimeout=10 -p "$PERF_SSH_PORT" "$PERF_SSH_TARGET"
```

Mở terminal local khác để chạy tunnel. Terminal mới không tự nhận hai biến từ terminal trước. Nhập lại đích và cổng đã được cấp, rồi giữ phiên forward đang mở. Cả hai listener chỉ bind loopback trên máy local.

```sh
printf 'SSH alias hoặc đích được cấp: '
read -r PERF_SSH_TARGET
PERF_SSH_PORT=8686
ssh -N -o StrictHostKeyChecking=yes -o ExitOnForwardFailure=yes \
  -p "$PERF_SSH_PORT" \
  -L 127.0.0.1:13000:127.0.0.1:3000 \
  -L 127.0.0.1:19090:127.0.0.1:9090 \
  "$PERF_SSH_TARGET"
```

Grafana mở ở `http://127.0.0.1:13000`, Prometheus ở `http://127.0.0.1:19090`. Nếu chỉ cần Grafana, bỏ dòng forward 19090. Dùng phiên đăng nhập được cấp; kết thúc tunnel bằng Ctrl+C. Quy trình import chỉ áp dụng trên instance/thư mục được phép thay đổi: mở **Dashboards → New → Import**, chọn [JSON Host Dashboard](../infra/zhost/monitoring/sneakerstore-dashboard.json), chọn datasource **Prometheus**, kiểm tra tên/UID và thực hiện Import. Nếu UID `sneakerstore-p5-observability` đã có, mở dashboard đó để tránh ghi đè. Đợt đã xác nhận dùng **Last 1 hour**, refresh **30s**, Node Exporter instance `127.0.0.1:9100`.

Trong Prometheus, xác nhận target bằng `up{job="linux-server",instance="127.0.0.1:9100"}`. Giá trị 1 là scrape thành công. Trong Grafana, chọn instance khớp nhãn thực tế. Có thể dùng các truy vấn dưới đây trong Prometheus để kiểm từng nhóm:

| Nhóm | Ví dụ PromQL | Cách đọc |
|---|---|---|
| CPU | `100 * (1 - avg(rate(node_cpu_seconds_total{instance="127.0.0.1:9100",mode="idle"}[5m])))` | % CPU host không ở idle |
| RAM | `node_memory_MemAvailable_bytes{instance="127.0.0.1:9100"} / 1024^2` | MiB RAM khả dụng |
| Swap | `(node_memory_SwapTotal_bytes{instance="127.0.0.1:9100"} - node_memory_SwapFree_bytes{instance="127.0.0.1:9100"}) / 1024^2` | MiB swap đang dùng |
| Disk | `node_filesystem_avail_bytes{instance="127.0.0.1:9100",mountpoint="/"} / 1024^3` | GiB khả dụng trên root filesystem |
| Disk I/O | `rate(node_disk_read_bytes_total{instance="127.0.0.1:9100"}[5m])` | Byte/s đọc theo device; dùng `node_disk_written_bytes_total` cho ghi |
| Network | `rate(node_network_receive_bytes_total{instance="127.0.0.1:9100",device!="lo"}[5m])` | Byte/s theo interface; dùng `node_network_transmit_bytes_total` cho chiều gửi |

Chọn thiết bị đĩa và interface thật trong chuỗi dữ liệu để tránh cộng trùng các lớp virtual. [Xác nhận dashboard host và kết quả truy vấn Shop](../artifacts/performance/evidence/grafana-host-and-shop-2026-12-17.json)

### Health Check, log và Collector

Probe origin từ chính VPS trong phiên SSH được cấp. Lệnh đọc trạng thái các tuyến shop, không phát workload:

```sh
for path in /healthz /frontend-health /api/health/live /api/health; do
  printf '%s ' "$path"
  curl --silent --show-error --max-time 5 -o /dev/null \
    -w '%{http_code}\n' "http://127.0.0.1:8188$path"
done
curl -fsS --max-time 5 http://127.0.0.1:8188/api/health
docker ps --filter label=com.docker.compose.service=gateway --format '{{.Names}}\t{{.Status}}\t{{.Ports}}'
```

Đối chiếu readiness DB ở `/api/health` bên cạnh liveness. Sau khi xác nhận đúng gateway SneakerStore, lấy log đã giới hạn cửa sổ từ **terminal local tại thư mục gốc repository**. Nếu mở terminal mới cho log hoặc collector, nhập lại `PERF_SSH_TARGET` và gán lại `PERF_SSH_PORT` theo khối mở tunnel. Đầu ra tổng hợp giúp tránh phát tán log request thô.

```sh
printf 'Tên container gateway SneakerStore đã đối chiếu: '
read -r SHOP_GATEWAY
case "$SHOP_GATEWAY" in
  ''|*[!a-zA-Z0-9_.-]*) printf 'Tên container không hợp lệ\n';;
  *)
    ssh -T -o StrictHostKeyChecking=yes -p "$PERF_SSH_PORT" "$PERF_SSH_TARGET" \
      "docker logs --since 24h --tail 2000 '$SHOP_GATEWAY' 2>&1" \
      | python3 infra/zhost/monitoring/nginx_stats.py
    ;;
esac
```

Chạy Collector từ repo trên máy local. Khoảng cách mẫu là 5 giây. Ctrl+C khi đủ mẫu; file NDJSON nằm trên máy local. Dùng `--check-telemetry` khi chỉ cần hai mẫu mới và kiểm tra timer/probe qua SSH.

```sh
mkdir -p artifacts/performance/runs
OBS_DIR="$(mktemp -d artifacts/performance/runs/vps-observe.XXXXXXXX)"
ssh -T -o StrictHostKeyChecking=yes -p "$PERF_SSH_PORT" "$PERF_SSH_TARGET" \
  'python3 -u - 5 /var/lib/docker' \
  < infra/zhost/monitoring/collect.py > "$OBS_DIR/collector.ndjson"

python3 infra/zhost/monitoring/report_export.py \
  "$OBS_DIR/collector.ndjson" "$OBS_DIR/report" --label "VPS idle read-only"
python3 loadtest/safety-controller.py --check-telemetry \
  --ssh "$PERF_SSH_TARGET" --ssh-port "$PERF_SSH_PORT"
```

Quyền đọc Docker/cgroup trên VPS là điều kiện cho collector đầy đủ. Nếu Docker root khác `/var/lib/docker`, thay đường dẫn trong lệnh `python3 -u - 5 /var/lib/docker` và truyền cùng đường dẫn qua `--docker-root` cho `safety-controller.py --check-telemetry`. `report_export.py --chart` tạo SVG khi máy local đã có Matplotlib. [Collector](../infra/zhost/monitoring/collect.py) · [Exporter](../infra/zhost/monitoring/report_export.py) · [Ví dụ telemetry nền](../artifacts/performance/evidence/shop-telemetry-idle-20261217/telemetry.svg)

### Ngưỡng cảnh báo

| Tín hiệu VPS | Cảnh báo | Điều kiện dừng |
|---|---:|---|
| CPU host hoặc CPU PSI some | Trên 75% | Trên 90% liên tục 30 giây |
| MemAvailable | Dưới 500 MiB | Dưới 400 MiB; hoặc dưới 734 MiB cùng memory PSI full từ 10% |
| RAM slice | Trên 80% | Trên 90% |
| Dung lượng trống root hoặc Docker root | Dưới 4.720 MiB | Dưới 1.536 MiB |
| Health và telemetry | Một mẫu health lỗi | Hai mẫu health lỗi liên tiếp; mẫu cũ từ 10 giây, guard latch, OOM hoặc container thay đổi |

Đây là logic phía collector/controller VPS. Các ngưỡng runner local nằm ở mục 4. Receiver cảnh báo live và chi phí toàn tuyến Grafana còn chờ nghiệm thu. [Ngưỡng cấu hình](../infra/zhost/monitoring/thresholds.json)

## 3. Docker Local Staging

### Môi trường đã kiểm chứng

**macOS Apple Silicon** là môi trường đã chạy benchmark. Manifest ghi k6 `darwin/arm64` và các image ARM64. Dùng Docker Desktop đang chạy, context `desktop-linux`, Compose v2, Python 3, k6 và OpenSSL. Node.js và Prisma của fixture chạy trong container backend. Kiểm tra `docker context ls`, `docker compose version` và `k6 version` trước khi làm tiếp. Nếu k6 ở vị trí khác mặc định `/opt/homebrew/bin/k6`, lấy đường dẫn bằng `command -v k6` và truyền `--k6` như ở mục 4. [Manifest của lượt checkout đã kiểm chứng](../artifacts/performance/local/evidence/smoke-checkout/manifest.json)

Runner Python dùng khóa `fcntl`, gọi Docker với context `desktop-linux` cố định và kiểm tra gateway đúng `127.0.0.1:18188`. Compose staging chỉ định image `linux/arm64`.

- **Windows/WSL2** — Windows native thiếu `fcntl`; các khối lệnh bên dưới dùng shell POSIX. WSL2 là môi trường có thể khảo sát khi Docker CLI và k6 chạy trong cùng distro, Docker Desktop đã tích hợp distro đó và gateway loopback truy cập được từ đó. Chưa kiểm chứng runner end-to-end trên WSL2.
- **Linux** — Có `fcntl`, nhưng cần đối chiếu context `desktop-linux` trỏ đúng Docker daemon được dành cho staging. Trên Linux x86-64 hoặc WSL2 x86-64, Docker còn phải chạy được image ARM64, thường qua giả lập. Chưa kiểm chứng runner end-to-end trên Linux; kết quả giả lập cần được ghi thành môi trường đo riêng.

### Tạo cấu hình và khởi động

Compose staging định nghĩa ba biến dưới đây. [Mẫu ENV k6](../loadtest/k6.env.example) mô tả hợp đồng của script tải, còn runner staging tự thiết lập target, VU, fixture và profile theo CLI. Tạo file bên ngoài repo từ mẫu biến Compose sau. Mỗi dòng sinh giá trị mới; nếu file đã tồn tại, tái sử dụng file đúng với volume fixture.

```sh
PERF_CONFIG_DIR="$HOME/.config/sneakerstore-perf-local"
PERF_ENV_FILE="$PERF_CONFIG_DIR/staging.env"
mkdir -p -m 700 "$PERF_CONFIG_DIR"
if [ ! -e "$PERF_ENV_FILE" ]; then
  (umask 077; set -C
    printf 'PERF_DB_PASSWORD=%s\nPERF_AUTH_SECRET=%s\nPERF_FIXTURE_PASSWORD=%s\n' \
      "$(openssl rand -hex 24)" "$(openssl rand -hex 32)" "$(openssl rand -hex 24)" > "$PERF_ENV_FILE"
  )
fi
chmod 600 "$PERF_ENV_FILE"
set -a
. "$PERF_ENV_FILE"
set +a

perf_compose() {
  docker --context desktop-linux compose --env-file "$PERF_ENV_FILE" \
    -p sneakerstore-perf-local -f docker-compose.perf-local.yml "$@"
}
perf_compose config --quiet
perf_compose up -d --build
perf_compose ps
```

Chạy các lệnh từ thư mục gốc repository, trong cùng terminal đã khai báo `perf_compose` và nạp ENV. Giữ ENV khớp với volume hiện tại. Trên volume staging mới, chạy migration và seed một lần:

```sh
perf_compose exec -T backend ./node_modules/.bin/prisma migrate deploy
perf_compose exec -T -e PERF_FIXTURE_PASSWORD backend node fixture.mjs seed
```

Fixture `local-perf-v1` có hai tài khoản synthetic, variant riêng và stock ban đầu 25. Seed từ chối bản ghi trùng, vì vậy kiểm tra dữ liệu đang có trước khi seed lại. Với profile ghi, mỗi VU cần một tài khoản và cart trống. Checkout staging đặt COD, gắn note theo run ID, hủy đơn đủ điều kiện trong bài kiểm tra và ghi kết quả cleanup.

Sau khi lượt chạy kết thúc, nhập đường dẫn tới `manifest.json` của **chính lượt checkout cần dọn**. Với lệnh Smoke ở mục 4, file nằm tại `artifacts/performance/local/manual/<RUN_BATCH>-smoke-checkout/manifest.json`; nếu đã sang terminal khác, chọn thư mục đã lưu của lượt chạy. Runner dùng tên thư mục chứa manifest làm `RUN_ID`. Manifest local hiện tại ghi scope, origin, profile, dataset và trạng thái; `summary.json` cùng thư mục ghi `run_id`. Đoạn dưới kiểm tra hai nguồn này trước khi in ID. Lượt lịch sử [smoke-checkout](../artifacts/performance/local/evidence/smoke-checkout/manifest.json) là ví dụ đối chiếu.

```sh
printf 'Đường dẫn manifest.json của lượt checkout cần đối chiếu: '
IFS= read -r CHECKOUT_MANIFEST
CHECKOUT_RUN_ID="$(python3 - "$CHECKOUT_MANIFEST" <<'PY'
import json
from pathlib import Path
import re
import sys

path = Path(sys.argv[1]).resolve()
root = Path("artifacts/performance/local").resolve()
if path.name != "manifest.json" or root not in path.parents or not path.is_file():
    sys.exit("Chọn manifest.json có sẵn dưới artifacts/performance/local/")
manifest = json.loads(path.read_text())
expected = {
    "scope": "LOCAL_RESOURCE_CONSTRAINED_BENCHMARK",
    "origin": "http://127.0.0.1:18188",
    "profile": "checkout",
    "dataset": "local-perf-v1",
}
if any(manifest.get(key) != value for key, value in expected.items()):
    sys.exit("Manifest không khớp checkout fixture của staging local.")
run_id = path.parent.name
summary = json.loads(path.with_name("summary.json").read_text())
if not re.fullmatch(r"[A-Za-z0-9_-]{8,48}", run_id) or summary.get("run_id") != run_id:
    sys.exit("Run ID trong summary không khớp thư mục chứa manifest.")
print(f"Run ID: {run_id}", file=sys.stderr)
print(f"Trạng thái: {manifest.get('status')}; stop_reason: {manifest.get('stop_reason')}", file=sys.stderr)
print(f"Log cần đối chiếu: {path.with_name('k6.log')}", file=sys.stderr)
print(run_id)
PY
)"
```

Nếu thiếu manifest/summary hoặc ID không khớp, dừng để đối soát. Khi kiểm tra thành công, xem note `k6-<run-id>-<vu>-<iteration>` trong log, đối chiếu mã đơn, chủ sở hữu, trạng thái hủy và stock. Cleanup có thể xóa các mục còn lại trong cart fixture. Chỉ thực hiện khi không có lượt khác dùng chung fixture, đơn test đã hủy, thanh toán là COD chưa trả tiền và stock đã hồi. Nhập đúng ID vừa xác minh, trong terminal đã khai báo `perf_compose`:

```sh
if [ -n "${CHECKOUT_RUN_ID:-}" ]; then
  printf 'Nhập lại Run ID sau khi đối soát đơn và stock: '
  IFS= read -r CONFIRM_CHECKOUT_RUN_ID
  if [ "$CONFIRM_CHECKOUT_RUN_ID" = "$CHECKOUT_RUN_ID" ]; then
    perf_compose exec -T backend node fixture.mjs cleanup "$CHECKOUT_RUN_ID"
  else
    printf '%s\n' 'Run ID không khớp; dừng cleanup.' >&2
  fi
else
  printf '%s\n' 'Chưa có Run ID hợp lệ; chạy lại bước xác minh manifest trong terminal này.' >&2
fi
```

Lưu dấu vết các đơn chưa hủy, đã thanh toán hoặc chưa xác định chủ sở hữu để đối soát qua API được phép trước khi chạy tiếp. [Fixture adapter](../infra/perf-local/fixture.mjs) · [Guard seed/cleanup](../loadtest/fixtures/performance.mjs)

### Kiểm tra và dừng staging

```sh
perf_compose ps
for path in /healthz /frontend-health /api/health/live /api/health; do
  printf '%s ' "$path"
  curl --silent --show-error --max-time 5 -o /dev/null \
    -w '%{http_code}\n' "http://127.0.0.1:18188$path"
done
curl -fsS --max-time 5 http://127.0.0.1:18188/api/health
perf_compose ps -q | while IFS= read -r id; do
  docker --context desktop-linux inspect \
    --format '{{.Name}} CPU-nano={{.HostConfig.NanoCpus}} memory={{.HostConfig.Memory}} memory-swap={{.HostConfig.MemorySwap}}' "$id"
done
```

Đợi bốn service healthy và readiness có `database: up`, `version: local-perf`. CPU Nginx/frontend/backend/PostgreSQL lần lượt là 0,12/0,38/0,30/0,20; RAM lần lượt 32/160/224/144 MiB. Chỉ gateway publish `127.0.0.1:18188`. Khi kết thúc runner và cleanup, dùng `perf_compose stop` để giữ các container hoặc `perf_compose down` để tháo container/network của project. Lệnh `down` mặc định giữ volume fixture; giữ lại artifact theo run. [Compose staging](../docker-compose.perf-local.yml) · [Giới hạn đã đối chiếu](../artifacts/performance/local/evidence/memory-swap-limits.txt)

## 4. Chạy kiểm thử trên Docker Local Staging

Dùng runner để giữ target loopback, kiểm tra Docker project/binding, giới hạn tài nguyên, health và trạng thái container trước khi chạy. Runner giữ một lock cho các lượt k6 local, lấy mẫu trong khi chạy và dùng cơ chế dừng của Safety Controller. Dùng run ID mới, 8–48 ký tự chữ, số, gạch dưới hoặc gạch ngang. Output phải nằm dưới `artifacts/performance/local/` và chưa tồn tại.

Khai báo các hàm sau trong terminal staging:

```sh
PERF_K6="$(command -v k6)"
RUN_BATCH="$(date -u +%Y%m%dT%H%M%SZ)"
run_local() {
  run_name="$1"
  shift
  python3 infra/perf-local/run.py --k6 "$PERF_K6" \
    --output "artifacts/performance/local/manual/$RUN_BATCH-$run_name" "$@"
}
```

Các ví dụ dưới đây là từng lựa chọn để chạy sau khi xác nhận health và fixture. Bắt đầu ở Smoke, xem P95/HTTP/business và trạng thái phục hồi rồi chọn bài tiếp theo.

```sh
# Smoke 1 VU; cart và checkout có ghi vào fixture local
run_local smoke-browse   --profile browse   --vus 1 --rps 4 --duration 20
run_local smoke-login    --profile login    --vus 1 --rps 4 --duration 30
run_local smoke-cart     --profile cart     --vus 1 --rps 4 --duration 30
run_local smoke-checkout --profile checkout --vus 1 --rps 4 --duration 30

# Baseline đọc
run_local baseline-05 --profile load --vus 5  --rps 8  --duration 60
run_local baseline-10 --profile load --vus 10 --rps 12 --duration 120
run_local baseline-25 --profile load --vus 25 --rps 16 --duration 120

# Load: 10 và 25 dùng mức tương ứng ở trên; tăng tới 50 sau khi các mức dưới đạt
run_local load-50 --profile load --vus 50 --rps 20 --duration 75

# Stress, Spike, Soak
run_local stress-steps --profile stress --vus 50 --rps 20 --duration 60
run_local spike-peak   --profile spike  --vus 50 --rps 20 --duration 60
run_local soak-30min   --profile soak   --vus 10 --rps 12 --duration 1800

# Rate Limiting: hai lượt riêng; runner chờ cửa sổ limiter trước mỗi lượt
run_local nginx-rate   --profile rate-limit --rate-layer nginx   --vus 12 --rps 36 --duration 20
run_local express-rate --profile rate-limit --rate-layer express --vus 12 --rps 12 --duration 30
```

Giữ profile, fixture, quota, pacing và trạng thái cache tương đương khi lặp Baseline. Mỗi lượt cần tên mới, ví dụ `baseline-05-r2`. Ở profile đọc, `--rps` điều khiển pacing của workload, còn thông lượng thực tế lấy từ summary. Với `rate-limit`, `--rps` đặt arrival rate và VU là nguồn cấp cho executor. Lượt test Nginx dùng route danh mục; lượt Express dùng `/api/auth/me`. Chọn `--profile login` 1 VU để kiểm tra auth smoke; lượt Login Remediation cần phương pháp đo riêng dưới đây. [Runner local](../infra/perf-local/run.py) · [Các profile k6](../loadtest/)

### Login Performance Test

Để kiểm tra ngắn với hai tài khoản fixture, có thể chạy `run_local login-two --profile login --vus 2 --rps 4 --duration 30`. Kết quả smoke này có mẫu nhỏ và không thay cho P95 của Login Remediation.

Phép đo chuyên biệt dùng [measure.py](../infra/perf-local/login/measure.py), profiler mount tạm và quota gốc cho chế độ `before`. Script có đường dẫn output cố định `artifacts/performance/local/login-remediation/before-1`, `before-2` và `before-3`. Bộ kết quả bàn giao đã dùng các thư mục đó. Nếu cần tái lập, chuẩn bị một bản workspace có đủ source/runner hiện thời và thư mục experiment trống; dùng cùng fixture local, chạy tại workspace đó, tránh hai benchmark hoặc hai project cùng cổng. Đọc dữ liệu đã lưu nếu chỉ cần trình bày kết quả.

Từ workspace tái lập, sau khi đã khai báo các biến và hàm ở mục 3, kiểm tra project đang healthy rồi chạy khối sau. Trap trả backend staging về cấu hình thường khi kết thúc hoặc khi lệnh đo lỗi.

```sh
(
  set -e
  DEST=artifacts/performance/local/login-remediation
  mkdir -p "$DEST"
  for run in before-1 before-2 before-3; do
    test ! -e "$DEST/$run" || { printf 'Run đã có: %s\n' "$DEST/$run"; exit 1; }
  done
  trap 'perf_compose up -d --no-build --no-deps --force-recreate backend' EXIT
  perf_compose -f infra/perf-local/login/profile.compose.yml \
    up -d --no-build --no-deps --force-recreate --wait backend
  python3 infra/perf-local/login/measure.py --variant before --repeat 3
)
```

Đo POST Login theo hai mức: tuần tự và hai đồng thời, kiểm tra danh tính và logout từng session. So sánh từng `requests.json` với `trace.json` và manifest; [comparison.json](../artifacts/performance/local/login-remediation/comparison.json) lưu kết quả Before/Trial lịch sử. Candidate tăng quota backend trong lần thử cũ đã rollback do SSR regression; guide dùng quota thường làm mặc định.

### Safety Controller và artifact

- Runner local dừng khi container không healthy/OOM/restart, ổ còn dưới 2 GiB, telemetry chậm hơn 10 giây, RAM container từ 95% trong hai mẫu liên tiếp hoặc vượt deadline. Kiểm tra `status`, `stop_reason`, cgroup và `first_healthy_probe_seconds` trong manifest. Probe phục hồi là thời gian đến lần lấy mẫu healthy đầu tiên sau bài, phụ thuộc nhịp poll.
- Trong thư mục run, `summary.json` ghi latency, throughput, counter HTTP và business success; `telemetry.ndjson` ghi mẫu Docker; `http-metrics.ndjson` là dữ liệu thô k6. `recovery.json` áp dụng cho Stress/Spike, `database.json` cho Soak. Raw k6 và log có thể bị Git ignore; kiểm tra quyền đọc trước khi chuyển cho nhóm.
- Sau `ABORTED`, đối chiếu nguyên nhân và trạng thái phục hồi trước khi chạy lại. Runner chặn việc tăng VU hoặc RPS so với lượt bị dừng ngay trước đó. Dùng ID mới và tải bằng hoặc thấp hơn khi đủ điều kiện. Chế độ controller VPS trong guide chỉ lấy telemetry và không phát tải. [Kiểm thử guard](../artifacts/performance/local/evidence/safety-tests.txt)

## 5. Đọc kết quả

| Chỉ số | Diễn giải |
|---|---|
| VU | Người dùng ảo phát request và chờ theo kịch bản. VU đo mức đồng thời của runner; request/giây còn phụ thuộc pacing và cách hệ thống đáp ứng. |
| Average, P95, P99 | Average là trung bình. 95%/99% mẫu có latency tại hoặc dưới P95/P99 tương ứng. Đọc theo endpoint và cỡ mẫu. Dùng dữ liệu gốc để tính percentile gộp. |
| Throughput | `metrics.requests.rate` là request/giây quan sát trong cửa sổ đo. Pacing là mục tiêu đầu vào. |
| HTTP error và business success | Tách 5xx, timeout, lỗi kết nối và 4xx không dự kiến. Business success kiểm tra đúng danh tính, cart hoặc trạng thái đơn, ngoài HTTP status. |
| CPU, RAM và throttling | So CPU với quota và RAM với trần theo container/môi trường. Tỷ lệ kỳ bị throttle lấy từ delta `nr_throttled/nr_periods` trong `cpu.stat`. Đọc cùng latency và workload. |
| Cache HIT/MISS và 429 | HIT được phục vụ từ cache; MISS phải truy cập upstream. Cache ratio Browse không đại diện checkout/login. 429 dự kiến ở bài limiter được báo riêng với 5xx/timeout. |
| Health và Recovery | Liveness kiểm tra tiến trình, readiness gồm khả năng phục vụ DB. Recovery theo poll xác nhận mốc quan sát đầu tiên và phụ thuộc chu kỳ lấy mẫu. |

## 6. Số liệu thực nghiệm đã đối chiếu

| Hạng mục | Kết quả | Artifact gốc |
|---|---|---|
| Collector VPS chỉ đọc | 61 mẫu trong khoảng 15 phút; CPU collector 0,14%, peak RSS 23,38 MiB. Không có probe lỗi trong cửa sổ. | [Runtime JSON](../artifacts/performance/evidence/phase-1-runtime-2026-12-17.json) |
| Load local Browse 50 VU | 1.488 request, 18,60 req/s, P95 4,94 ms, cache HIT 1.407/1.488. Đây là mức đọc cao nhất đã thử đạt của profile có pacing. | [Summary](../artifacts/performance/local/load/load-50-1/summary.json) · [Cache gateway](../artifacts/performance/local/evidence/gateway-browse.json) |
| Soak local 10 VU trong 30 phút | 18.710 request, P95 17,66 ms và 519 mẫu telemetry. PostgreSQL có 5 kết nối đầu/cuối cửa sổ. | [Summary k6](../artifacts/performance/local/soak/soak-30min/summary.json) · [Mẫu tài nguyên](../artifacts/performance/local/evidence/soak-30min-summary.json) |
| Rate Limit local | 280 HTTP 429 ở Nginx (REJECTED, không thấy upstream status); 120 HTTP 429 từ Express (gateway PASSED, upstream 429). Hai profile có 0 HTTP 5xx. | [Đối chứng tầng xử lý](../artifacts/performance/local/evidence/gateway-429.json) · [Nginx](../artifacts/performance/local/rate-limit/nginx-rate/summary.json) · [Express](../artifacts/performance/local/rate-limit/express-rate/summary.json) |
| Login Remediation và SSR | Login warm hai đồng thời có P95 Before/Trial 733,88/207,01 ms. SSR MISS P95 110,72/510,21 ms, vượt guard 160,72 ms. Candidate đã rollback về 0,30 CPU backend và 0,38 CPU frontend. | [So sánh](../artifacts/performance/local/login-remediation/comparison.json) · [Quyết định](../artifacts/performance/local/login-remediation/candidate-decision.json) · [Runtime sau rollback](../artifacts/performance/local/login-remediation/post-profile-runtime.txt) |

Đợt benchmark có 23 manifest k6, 21 PASS và 2 FAIL. Hai FAIL là lỗi setup với 0 request và lượt Login 2 VU lịch sử vượt ngưỡng latency. Login Remediation là bộ riêng, gồm 3 Before và 3 Trial, 168 POST Login và 48 SSR MISS. Login PASS áp dụng cho cấu hình gốc, warm, hai request đồng thời và 60 mẫu POST thuộc nhóm đó. [CSV k6](../artifacts/performance/local/evidence/results.csv) · [Baseline lock](../artifacts/performance/local/evidence/baseline-lock.json) · [Login Before freeze](../artifacts/performance/local/login-remediation/before-freeze.json)

Browse Baseline và control cùng cấu hình đo biến thiên giữa lượt. Login/SSR trial thay quota trong cùng ngân sách và bị loại do hồi quy SSR. [Biểu đồ benchmark](../artifacts/performance/local/evidence/local-benchmark.svg) · [Đối chứng Browse](../artifacts/performance/local/evidence/local-before-after.svg) · [Biểu đồ Trial](../artifacts/performance/local/login-remediation/login-cpu-trial.svg)

VPS có bằng chứng origin health và monitoring chỉ đọc. Chrome được xác nhận truy cập được trong đợt trước; curl public gặp 403 theo chính sách Cloudflare. Con số 50 VU và kết quả limiter thuộc staging local.

## 7. Xử lý sự cố

| Triệu chứng | Các bước kiểm tra |
|---|---|
| SSH không kết nối | Kiểm tra Tailscale/ACL, đích và cổng được cấp, SSH agent và fingerprint. Dùng `ssh -v` để phân biệt lỗi host key, timeout và authentication; rà log trước khi chia sẻ. Xác minh với quản trị viên nếu host key thay đổi. |
| Grafana không có dữ liệu | Kiểm tra phiên SSH forward, địa chỉ loopback, time range, datasource Prometheus, instance và `up`. Shop trả rỗng có thể do series chưa được ingest. [Kết quả kiểm tra](../artifacts/performance/evidence/shop-telemetry-ingest-2026-12-17.json) |
| Container unhealthy | Chạy `perf_compose ps`, `perf_compose logs --tail 80 backend postgres gateway` và probe readiness. Kiểm tra migration, volume/env đúng project, OOM, disk/RAM và binding 18188. |
| k6 không chạy được | Kiểm tra `command -v k6`, `--k6`, context, 4/4 health, binding loopback và run ID 8–48 ký tự còn trống. Soát `k6.log` nếu runner đã tạo thư mục. |
| Rate Limiting trả 429 | Với bài Rate Limiting, kiểm tầng trả 429 và counter 5xx riêng. Với Browse/Login, đọc `Retry-After` nếu có, giảm pacing/VU và chờ cửa sổ limiter. |
| Safety Controller tự dừng | Đọc `stop_reason`, `telemetry.ndjson` và cgroup/health trước-sau. Khắc phục trong đúng project, kiểm phục hồi rồi thử lại bằng ID mới và tải bằng hoặc thấp hơn. |
| Fixture chưa cleanup | Kiểm tra run ID, đơn test, trạng thái hủy, stock và cart. Đối chiếu chủ sở hữu trước khi xử lý qua API. Dùng cleanup ở mục 3 và kiểm lại stock 25, cart 0, order 0. |

## 8. Trạng thái bàn giao

- **LOCAL_PERFORMANCE_BENCHMARK_PASS** · Workload đã thực nghiệm trên Docker Local Staging.
- **LOGIN_PERFORMANCE_PASS** · Warm Login hai đồng thời ở quota gốc, P95 733,88 ms trong nhóm 60 POST.
- **LOCAL_FINAL_AUDIT_PASS** · Kết luận local và artifact đã đối chiếu theo phạm vi bàn giao.
- **NO_SAFE_BENEFICIAL_OPTIMIZATION_FOUND** · Trial CPU cải thiện Login nhưng SSR vượt guard, quota gốc đã khôi phục.
- **PRODUCTION_PERFORMANCE_NOT_MEASURED** · Giới hạn chịu tải VPS và Cloudflare E2E chưa có phép đo.

Host Dashboard có xác nhận live. Shop Dashboard còn BLOCKED với 0/8 query trả series tại cửa sổ kiểm tra. Alert receiver, overhead toàn tuyến Grafana, ảnh terminal/Grafana và snapshot health VPS/Lab ở thời điểm bàn giao vẫn thiếu. Bằng chứng hiện có gồm JSON/CSV/SVG và snapshot VPS theo ngày đã lưu. Tài liệu triển khai và bảo mật Phần 2/3 vẫn theo [bàn giao release](p5/BAN_GIAO_RELEASE_P2_P3.md). Khi trình chiếu, giữ timestamp và che credential, cookie/token, địa chỉ quản trị cùng dữ liệu nhận diện.
