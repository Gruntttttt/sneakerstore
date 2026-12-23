# SneakerStore · Hướng dẫn Monitoring và Performance Testing

**Hướng dẫn vận hành và bằng chứng theo release.** Xem trạng thái hiện hành trong từng báo cáo. [Phần 5](reports/PART5_MONITORING_REPORT.md) · [Phần 7](reports/PART7_PERFORMANCE_REPORT.md)

## Quick Start

1. [Demo Phần 5](#demo-phần-5-trên-vps) — chạy một lượt chỉ đọc để xem monitoring Windows và VPS thật.
2. [Docker Local Staging](#3-docker-local-staging) — trên macOS Apple Silicon, chuẩn bị ENV, khởi động project riêng và seed fixture một lần cho volume mới.
3. [Chạy k6](#4-chạy-kiểm-thử-trên-docker-local-staging) — kiểm tra health, chạy Smoke Browse trước rồi chọn workload cần đo. Runner chỉ nhắm gateway loopback của staging.
4. [Kết quả kiểm thử](#6-số-liệu-thực-nghiệm-đã-đối-chiếu) — mở số liệu và artifact đã lưu nếu chỉ cần xem kết quả.

## 1. Phạm vi và kiến trúc

| Môi trường | Vai trò |
|---|---|
| VPS Linux · 1 vCPU, 2 GB RAM, 20 GB SSD theo cấu hình bàn giao | SneakerStore và Node Exporter `node-exporter.example.invalid:9100` qua Tailscale. SSH qua `VPS_SSH_TARGET`, port `8686`. Collector Shop/Nginx xuất textfile vào `/var/lib/prometheus/node-exporter/`. |
| Windows | Prometheus `:9090` scrape job `linux-vps`. Grafana `:3000` đọc Prometheus. Uptime Kuma chạy Docker, UI `:13001`, theo dõi Website Public và Backend Health từ ngoài VPS. |
| Docker Local Staging | k6 → `127.0.0.1:18188` → gateway → Shop/DB fixture. Project `sneakerstore-perf-local` có mạng và volume riêng, cấu hình 1 CPU / 560 MiB. |

Số VU và latency local chỉ áp dụng cho profile đã đo. Theo dõi lịch sử trước reset và kết quả của VPS mới ở [trạng thái bàn giao](#8-trạng-thái-bàn-giao). [Compose staging](../docker-compose.perf-local.yml)

## 2. Monitoring VPS qua quyền chỉ đọc

Thay `node-exporter.example.invalid:9100` trong các ví dụ bằng target do nhóm cấp. Đặt `P5_NODE_EXPORTER_INSTANCE` bằng đúng nhãn `instance` trong Prometheus. Khi dùng runner WSL với SSH đã được cấp, đặt `P7_VPS_SSH_TARGET` bằng đúng giá trị `VPS_SSH_TARGET`.

### Demo Phần 5 trên VPS

Chạy bằng Python 3 từ thư mục gốc repo trên macOS hoặc Windows WSL. Trên macOS, đặt `P5_MONITOR_HOST` thành IPv4 Tailscale của máy Windows. Trên WSL có mạng mirrored, dùng mặc định `127.0.0.1` nếu WSL truy cập được cả ba cổng Windows. Lấy nhãn `instance` của job `linux-vps` từ **Prometheus → Status → Targets**. Dùng SSH target và khóa do nhóm cấp, với host key của VPS đã được xác minh trong `known_hosts`. [Script demo](../infra/zhost/monitoring/part5-demo.py)

```sh
: "${P5_NODE_EXPORTER_INSTANCE:?Đặt đúng nhãn instance từ Prometheus Targets}"
: "${VPS_SSH_TARGET:?Đặt SSH target do nhóm cấp}"
: "${VPS_IDENTITY:?Đặt đường dẫn tới SSH identity do nhóm cấp}"
python3 -B infra/zhost/monitoring/part5-demo.py \
  --monitor-host "${P5_MONITOR_HOST:-127.0.0.1}" \
  --instance "$P5_NODE_EXPORTER_INSTANCE" \
  --ssh-target "$VPS_SSH_TARGET" --ssh-key "$VPS_IDENTITY"
```

- Thêm `--sudo` trong terminal tương tác nếu tài khoản đã được cấp sudo và cần quyền đọc Docker. Nhập xác thực trực tiếp tại terminal. Project mặc định là `sneakerstore`. Script tìm đúng một container đang chạy cho mỗi Compose service `gateway`, `frontend`, `backend` và `postgres`, rồi in tên thực tế từ Docker.
- Thêm `--grafana-user TEN_TAI_KHOAN` để nhập mật khẩu ẩn, hoặc `--grafana-token-file "$P5_GRAFANA_TOKEN_FILE"` với tệp token đã cấp quyền đọc scheduler. Script chỉ gửi xác thực đến loopback hoặc IPv4 Tailscale, qua kết nối trực tiếp. Mặc định dùng Prometheus `:9090/-/ready`, Grafana `:3000/api/health`, API scheduler `/api/prometheus/grafana/api/v1/rules` và Kuma `:13001/`. Nếu cổng Kuma chỉ mở trên Windows, kiểm tra hai monitor trực tiếp trên máy đó. Trạng thái scheduler và HTTP Kuma chỉ xác nhận snapshot tại thời điểm kiểm tra.
- Thêm `--webp-path` kèm đường dẫn `/images/_v/…-<width>.<hash>.webp` lấy từ `srcset` của bản đang chạy. Script mặc định gửi một GET đến trang public và một GET đến `http://127.0.0.1:8188/api/products?limit=12` qua SSH. WebP thêm tối đa một GET. Dùng `--skip-public` để bỏ qua trang public. Các GET có thể tạo access log và điền cache. Demo không chạy tải, đổi cấu hình, khởi động lại service hay ghi dữ liệu nghiệp vụ.

| Yêu cầu | Đối chiếu khi demo |
|---|---|
| 5.1 Monitoring | `up=1`, tuổi mẫu scrape dưới 60 giây, `node_textfile_scrape_error=0`, tuổi mẫu Shop/Nginx từ -2 đến dưới 90 giây. CPU và lưu lượng RX/TX dùng `rate(...[2m])`; RAM dùng `MemAvailable`; đĩa dùng mountpoint `/`. Trên VPS, xem tải nền và trạng thái Docker. |
| 5.2 Nginx log | Tối đa 200 dòng trong 5 phút, đọc HTTP status từ `s` và cache status từ `uc` của JSON format `shop`. Chỉ in số đếm. |
| 5.3 Cấu hình | Đối chiếu directive từ `nginx -T` với cấu hình production và `pg_settings` qua socket local trong phiên PostgreSQL chỉ đọc. |
| 5.4 Cache/gzip/WebP | Xem `X-Cache`, `Content-Encoding` và `Vary` của catalog. Với ảnh versioned, kỳ vọng HTTP 200, `Content-Type: image/webp` và `Cache-Control` có `immutable`. Một lần đọc header chỉ cho biết trạng thái tại thời điểm demo. |
| 5.5 Retention | Đối chiếu Docker driver `local`, gateway `8m × 3`, ba service còn lại `3m × 2`, cùng trạng thái logrotate và dung lượng journal đọc được. Xác minh rollover thực tế bằng metadata ở hai mốc tự nhiên nếu cần. |
| 5.6 Inventory | Xem trạng thái `haproxy`, `apache2`, `mysql` và nhóm tiến trình có RSS cao. |

`CHECK` báo giá trị hoặc HTTP ngoài kỳ vọng. `NOT_VERIFIED` báo thiếu quyền, thiếu kết nối hoặc thiếu mẫu. Vector PromQL rỗng được hiển thị là thiếu mẫu. Xem từng mục SSH, kể cả khi lệnh SSH kết thúc thành công.

### Kiểm tra VPS và Prometheus trên Windows

Trên Windows có Tailscale, mở Prometheus tại `http://localhost:9090/targets` và Grafana tại `http://localhost:3000`. Đối chiếu job hiện tại trong cấu hình Windows với phần tương ứng dưới đây. Thêm hoặc sửa trong job hiện có nếu cần và đã được duyệt. Grafana dùng datasource hiện có.

```yaml
scrape_configs:
  - job_name: linux-vps
    scrape_interval: 30s
    static_configs:
      - targets: ['node-exporter.example.invalid:9100']
```

Trong Prometheus, kiểm tra `up{job="linux-vps",instance="node-exporter.example.invalid:9100"} == 1` và `node_textfile_scrape_error{job="linux-vps"} == 0`. Audit ngày 21/12/2026 qua Tailscale xác nhận SSH vào `VPS đã đăng ký` và exporter 1.7.0 đọc `apt.prom`, `nvme.prom` từ `/var/lib/prometheus/node-exporter/`. Directory mode `0755 root:root`, file metric hệ thống `0644 root:root`. Chưa có timestamp Shop/Nginx.

Audit liveness qua gateway loopback `:8188` trả HTTP 200 ở `/healthz`, `/frontend-health` và `/api/health/live`. Frontend/backend cùng báo `a26f7cbd762cff9734f41f333d8e40416665cda0`. Backend báo `rateLimitEnabled: true`. VPS có 1 vCPU, 1.968 MiB RAM, 15.415 MiB trống trên root và không có swap host. Trong đợt quan sát trước, ba mẫu nền cách nhau 5 giây có 1.264,9–1.272,3 MiB RAM khả dụng, slice dùng khoảng 253–254 MiB và OOM kill host bằng 0. Cgroup v2, slice CPU 85%, RAM 624 MiB, swap slice 0. Docker, Guard, Watchdog và logrotate timer active. Ở snapshot trước khi cài, hai timer và hai service collector còn vắng mặt. Kết quả sau cài nằm ở mục 9.

Audit sudo tương tác ngày 22/12 đã xác minh Docker 29.10.2 với cgroup v2/systemd, Nginx 1.30.6, PostgreSQL 17.12 và release `a26f7cb`. Phiên SSH tự động vẫn cần xác thực sudo. Socket Docker giữ mode `0660 root:docker`. Từ máy ngoài Windows, Tailscale chưa kết nối được tới cổng 9090 hoặc 3000 của máy giám sát. Dùng loopback trên máy Windows hoặc đường truy cập đã được cấp để xác nhận dữ liệu phía Prometheus/Grafana.

Từ thư mục gốc repo, chạy audit bằng quyền Docker đã được cấp. Nếu VPS yêu cầu xác thực sudo, dùng terminal tương tác của người quản trị và nhập xác thực ngay tại terminal. Trỏ biến `VPS_IDENTITY` tới khóa hiện có trong máy thực thi.

```sh
: "${VPS_IDENTITY:?Đặt đường dẫn tới SSH identity do nhóm cấp}"
: "${VPS_SSH_TARGET:?Đặt SSH target do nhóm cấp}"
audit_payload=$(python3 -c 'from pathlib import Path; from shlex import quote; print(quote(Path("infra/zhost/monitoring/runtime-audit.sh").read_text()))')
ssh -t -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -i "$VPS_IDENTITY" \
  -p 8686 "$VPS_SSH_TARGET" "sudo bash -c $audit_payload"
```

Audit đọc metadata, config Nginx và các giá trị PostgreSQL đang hiệu lực bằng một truy vấn `pg_settings` qua socket local. Phiên PostgreSQL chỉ đọc, dùng tài khoản hệ thống postgres và timeout 2 giây. Kiểm tra Docker root, project `sneakerstore`, bốn service `gateway`, `backend`, `frontend`, `postgres`, cgroup v2 và scope tương ứng. Nginx collector cần Docker Logs kiểu stdout/stderr, gateway không bật TTY và dùng JSON log format `shop`. Đối chiếu driver và rotation trước khi triển khai.

### Áp dụng collector sau phê duyệt

Chủ VPS đã duyệt với điều kiện tài nguyên và tương thích đạt. Sau khi hoàn thành audit Docker và đối chiếu các điều kiện, chạy installer từ checkout đã review trên VPS bằng quyền quản trị hiện có.

```sh
sudo bash infra/zhost/monitoring/install-shop-collector.sh apply
sudo bash infra/zhost/monitoring/install-nginx-collector.sh apply
```

Hai installer kiểm tra thư mục textfile đã có, thuộc root và chỉ root có quyền ghi theo mode. Mỗi installer kiểm tra xung đột với đường dẫn và unit đã có. Các unit xuất `sneakerstore.prom` và `sneakerstore_nginx.prom` mỗi 30 giây, khóa chống chồng lượt, timeout 12 giây và giới hạn RAM 32 MiB. Ghi atomic mode `0644` cho Node Exporter đọc. Shop lấy Docker inventory, probe origin loopback và counters khả dụng từ cgroup. Collector Nginx đọc JSON stdout và lỗi stderr ở mức warn trở lên qua Docker Logs API, giữ checkpoint cùng file metric, phát hiện khoảng trống sau rotation và bỏ bản ghi trùng khi đọc chồng. Input và checkpoint có giới hạn kích thước, route được nhóm theo mẫu cố định. [Shop publisher](../infra/zhost/monitoring/publish_shop.py) · [Nginx publisher](../infra/zhost/monitoring/publish_nginx.py)

Kiểm tra timer, journal và hai lần scrape liên tiếp thấy mẫu mới, lỗi textfile bằng 0. Trên PowerShell Windows, đọc các series từ Prometheus chạy local sau khi cài collector:

```powershell
$selector = '{job="linux-vps",instance="' + $env:P5_NODE_EXPORTER_INSTANCE + '"}'
foreach ($metric in 'up', 'node_textfile_scrape_error', 'sneakerstore_sample_unixtime', 'sneakerstore_nginx_sample_unixtime') {
    $query = [Uri]::EscapeDataString("$metric$selector")
    $result = Invoke-RestMethod "http://127.0.0.1:9090/api/v1/query?query=$query"
    [PSCustomObject]@{ Metric = $metric; Samples = ($result.data.result.value -join ', ') }
}
```

 Dùng các truy vấn `time() - sneakerstore_sample_unixtime{job="linux-vps"}` và `time() - sneakerstore_nginx_sample_unixtime{job="linux-vps"}`. Tuổi mẫu hợp lệ từ -2 đến dưới 90 giây, tính theo đồng hồ của Prometheus Windows. Đợi cửa sổ log đầy đủ 5 phút trước khi đọc RPS, cache và latency Nginx. Khi không có observation, latency và cache ratio hiển thị trống. Xem cả `sneakerstore_nginx_parse_errors_total` và `sneakerstore_nginx_gaps_total`.

Rollback bằng `sudo bash infra/zhost/monitoring/install-nginx-collector.sh rollback` và `sudo bash infra/zhost/monitoring/install-shop-collector.sh rollback` cho các collector do đợt này cài. Các script dừng unit riêng rồi chuyển code, unit và đúng file metric của collector vào `/var/backups/`. Trước khi rollback, tạm dừng group Shop/Nginx tương ứng trong Grafana.

### Dashboard và alert Shop/Nginx

Dùng [JSON Shop Dashboard](../infra/zhost/monitoring/sneakerstore-shop-dashboard.json) trong **Dashboards → New → Import**. Chọn datasource Prometheus hiện có, job `linux-vps` và instance `node-exporter.example.invalid:9100` hoặc nhãn thực tế nếu Windows có relabel. Xác nhận UID `sneakerstore-shop-telemetry`. Nếu UID đã có, xuất bản sao và đối chiếu với nhóm trước khi cập nhật. Hàng **Nginx HTTP Traffic & Performance** nằm trong cùng dashboard. Host Dashboard và bốn rule CPU/RAM/Disk/Node Exporter Down đang được nhóm sử dụng.

Sinh payload JSON cho hai group mới. Điền UID folder riêng dành cho đợt khôi phục và UID datasource Windows từ Grafana. Lệnh chỉ sinh file local. Bỏ receiver để preview payload với rule paused. Sau khi được duyệt gửi tin, sinh lại với `--receiver` trỏ tới tên Contact Point đã có.

```sh
python3 infra/zhost/monitoring/grafana_rules.py --folder "$FOLDER_UID" --datasource "$PROM_UID" --instance "$P5_NODE_EXPORTER_INSTANCE" > shop-rules.json
python3 infra/zhost/monitoring/nginx_grafana.py --folder "$FOLDER_UID" --datasource "$PROM_UID" --instance "$P5_NODE_EXPORTER_INSTANCE" > nginx-rules.json
```

Payload là đối tượng rule group của Grafana Alerting Provisioning API. Trong folder riêng đã duyệt, xác nhận group và UID `ss-windows-*` còn trống trước khi dùng `PUT /api/v1/provisioning/folder/<folderUID>/rule-groups/<group>` với tên group đã URL encode. Nếu đã có group hoặc UID, đối chiếu bản sao và thực hiện review cập nhật trước khi ghi. Bật đủ tám rule sau khi Preview xác nhận series và Contact Point dành cho nhóm. Kiểm tra bốn rule host bằng đối chiếu snapshot trước/sau. Khi hoàn tác, tạm dừng hoặc gỡ hai group recovery và khôi phục bản sao Shop Dashboard nếu có.

| Group | Điều kiện |
|---|---|
| SneakerStore Shop Windows | Container Memory High (trên 80% trong 1 phút), Service Down (probe hoặc container lỗi dựa trên dữ liệu nhiều lần publish), Container Restart, OOM Detected, Collector Stale. |
| SneakerStore Nginx Windows | 5xx trên 2% trong 2 phút với tối thiểu 30 request và 3 lỗi 5xx trong 5 phút. P95 trên 1 giây trong 3 phút với tối thiểu 30 request trong 5 phút. Nginx Log Collector Stale. |

Shop Collector Stale phụ trách timestamp Shop và lỗi textfile chung. Nginx Log Collector Stale chỉ báo thiếu mẫu Nginx khi exporter UP và textfile scrape bình thường. Rule Node Exporter Down hiện có phụ trách khi target DOWN. 429 có panel riêng, cần dữ liệu nền trước khi đặt ngưỡng alert. Mở **Preview alert rule condition** và theo dõi đánh giá sau mỗi 30 giây. Xác minh Firing và Resolved bằng alert thử riêng đã được duyệt. Lưu cấu hình bot token trong Grafana/Kuma theo quyền của nhóm.

### Uptime Kuma trên Windows

Hai monitor production đã trả 200 và Telegram Test đã tới. Diễn tập DOWN/UP nằm ngoài đợt này. Khi cần kiểm tra luồng thật, dùng target HTTP fixture riêng trong mạng Docker của Kuma. [Compose mẫu](../infra/uptime-kuma/compose.yml)

Nếu Kuma hiện tại dùng đúng project `sneakerstore-uptime` và Compose mẫu, chạy `docker compose -f infra/uptime-kuma/compose.yml --profile fixture up -d --no-deps fixture`. Nếu project khác, xác định network bằng `docker inspect` và chạy một container Nginx fixture riêng trong cùng network, dùng tên riêng và không publish port. Tạo monitor tạm trỏ `http://fixture:8080/` hoặc tên container thực tế. Gắn notification Telegram hiện có, chờ heartbeat UP, dừng riêng fixture, chờ DOWN và tin Telegram, rồi khởi động lại fixture để xác nhận UP và tin phục hồi. Lưu timestamp và dọn monitor/container fixture sau kiểm tra.

### Kiểm tra tối ưu sau reset

| Hạng mục | Cấu hình repo cần đối chiếu với VPS |
|---|---|
| Nginx | Production gateway trong Compose dùng `infra/nginx/nginx.conf`, một worker, 2.048 worker connections, nofile 8.192, upstream keepalive 8/16. Kiểm `nginx -T` và giới hạn container bằng quyền đọc. [Gateway](../infra/nginx/nginx.conf) |
| PostgreSQL | 20 connections, `shared_buffers=40MB`, `work_mem=2MB`, JIT và parallel workers tắt, WAL tối đa cấu hình 256 MB và log query từ 500 ms. Đối chiếu mount cấu hình trên VPS. Các giá trị hiệu lực được kiểm bằng PostgreSQL fixture. [PostgreSQL](../infra/postgres/postgresql.conf) |
| Cache/gzip/WebP | Catalog GET/HEAD cache 10 giây, HTML công khai 5 giây, kiểm cả bypass session và endpoint private. Gzip level 2 với ngưỡng 1.024 byte. WebP có tên hash dùng cache public immutable 1 năm cho client. [Các tuyến gateway](../infra/nginx/shop/locations.conf) · [Đối chứng hình ảnh trước reset](p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md) |
| Log rotation | Gateway log stdout/stderr và Docker driver `local` 8 MiB × 3. Mẫu logrotate host áp dụng cho file host riêng, daily/7 bản. Đọc metadata và chờ vòng xoay tự nhiên để kiểm nghiệm VPS mới. [Production Compose](../docker-compose.prod.yml) · [Mẫu logrotate host](../infra/logrotate/sneakerstore) |

### Safety Controller và runner Phần 7

Chạy Python và k6 trên máy ngoài VPS. Với Windows, chạy controller POSIX trong WSL có mạng mirrored để `127.0.0.1` truy cập Prometheus, Grafana, Kuma Windows, hoặc dùng môi trường POSIX được nhóm cấp có sẵn các endpoint loopback tương ứng. SSH chỉ lấy telemetry Shop ở VPS. Runner xác minh Grafana health, Kuma HTTP, Prometheus readiness và một mẫu `up == 1` mới hơn 60 giây cho đúng exporter. `--check-telemetry` yêu cầu hai mẫu đạt, không gọi k6. Runner local nhận k6 từ PATH hoặc `--k6`. [Safety Controller](../loadtest/safety-controller.py) · [Runner local](../infra/perf-local/run.py)

```sh
python3 loadtest/safety-controller.py --check-telemetry \
  --ssh "$VPS_SSH_TARGET" --ssh-port 8686 --identity "$VPS_IDENTITY"
```

| Tín hiệu VPS | Cảnh báo | Điều kiện dừng |
|---|---:|---|
| CPU host hoặc CPU PSI some | Trên 75% | Trên 90% liên tục 30 giây |
| MemAvailable | Dưới 500 MiB | Dưới 400 MiB, hoặc dưới 734 MiB cùng memory PSI full từ 10% |
| RAM slice | Trên 80% | Trên 90% |
| Dung lượng trống root hoặc Docker root | Dưới 4.720 MiB | Dưới 1.536 MiB |
| Health và telemetry | Một mẫu health lỗi | Hai mẫu health lỗi liên tiếp, mẫu cũ từ 10 giây, guard latch, OOM hoặc container thay đổi |

Preflight và workload production dừng từ lần đầu thấy cảnh báo. Resource Guard có ngưỡng riêng. [Ngưỡng Safety Controller](../infra/zhost/monitoring/thresholds.json) · [Resource Guard](../infra/zhost/guard.sh)

Runner production và workload đọc được giữ để truy vết và cho phạm vi được duyệt riêng sau này. Các gate hiện có kiểm release, ngân sách, thời gian, limiter, telemetry và cooldown. Bất kỳ HTTP ngoài kỳ vọng như 403/challenge, 429, 5xx hoặc lỗi mạng đều dừng workload. Phê duyệt đã dùng thuộc lượt lịch sử, các stage còn lại chờ phê duyệt trong kế hoạch Phần 7. [Workload đọc](../loadtest/production-read.js) · [Sổ kế hoạch đã lưu trữ](../artifacts/performance/README.md#kho-ngoài-repository)

### Gói WSL và kết xuất bằng chứng

Dùng từ root checkout của repo trên Windows WSL mirrored. Lưu ledger và artifact gốc dưới `~/.local/state/sneakerstore/p7-runs`. Chỉ chuyển CSV đã lọc sang Git. [Kế hoạch, ngân sách và phê duyệt](PART7_PRODUCTION_TEST_PLAN.md)

Đối với phiên Detail/Search 15:20 ngày 23/12/2026, chạy đối chiếu bốn Run ID với ledger riêng trước khi đề xuất bất kỳ lượt bổ sung nào.

```sh
python3 -B loadtest/vps/ledger-audit.py --campaign p7-20261223-1520 --product-suite
```

Khi có phê duyệt một chiến dịch danh mục mới, dùng Bash trong WSL từ repo đã đồng bộ và nạp `P7_VPS_SSH_TARGET`, `P7_SSH_IDENTITY` và `P5_NODE_EXPORTER_INSTANCE` từ cấu hình riêng. Khối khởi động dưới đây thu audit trước, tạo draft `approved: false` và chỉ chuyển sang chế độ phát tải khi có đường dẫn manifest đã được duyệt riêng. Luồng ghi, A/B cấu hình và thử ngưỡng 429 nằm ngoài phạm vi khối này.

```bash
set -e
: "${P7_RELEASE:?Set the verified release SHA}"
: "${P7_CAMPAIGN:?Set the new campaign ID}"
: "${P7_WINDOW_START:?Set the approved start with timezone}"
: "${P7_WINDOW_END:?Set the approved end with timezone}"
release=$P7_RELEASE
campaign=(--campaign "$P7_CAMPAIGN" --release "$release"
          --start "$P7_WINDOW_START" --end "$P7_WINDOW_END")
bash loadtest/vps/session.sh audit "$release" p7-20261223-1400
bash loadtest/vps/session.sh prepare "${campaign[@]}"
if [[ -n "${P7_APPROVED_MANIFEST:-}" ]]; then
  bash loadtest/vps/session.sh run "${campaign[@]}" --approval "$P7_APPROVED_MANIFEST"
fi
```

Nếu audit thất bại hoặc lệch release, chuỗi dừng. Audit và prepare không chạy k6 workload. Khi đã chuẩn bị xong và manifest được duyệt, có thể chạy riêng dòng `session.sh run` với cùng bộ tham số. Wrapper truyền Run ID tương ứng; Safety Controller hỏi **Có/Không** đúng một lần cho mỗi stage và hiển thị ngân sách. Chọn **Không** hoặc bỏ trống sẽ dừng chuỗi. Nhập sudo tại Terminal. Controller tiếp tục quản lý ledger, ngân sách, cooldown và điều kiện dừng. Các CSV và biểu đồ sau mỗi lượt nằm ở `~/.local/state/sneakerstore/p7-results/<campaign>/`.

Lệnh kết xuất dùng bằng chứng hiện có và không phát tải.

```sh
python3 -B loadtest/vps/export_full.py --release RELEASE_SHA --run /private/run-dir --out /private/review
python3 -B loadtest/vps/chart.py /private/review p7-YYYYMMDD-HHMM
```

Bốn đầu ra là `performance-results.csv`, `telemetry.csv`, `rate-limit-results.csv` và `before-after.csv`. CSV nền ở [production](../artifacts/performance/production). Trường trống biểu thị dữ liệu thiếu. Cột tỷ lệ từ 0 đến 1. Không nhập vào CSV dữ liệu fixture, stage dự thảo, credential hoặc raw log.

### Chiến dịch bổ sung Phần 7

Chạy từ checkout trên WSL của máy Windows monitoring, với ba biến kết nối `P7_VPS_SSH_TARGET`, `P7_SSH_IDENTITY` và `P5_NODE_EXPORTER_INSTANCE` đã cấp. Chọn `P7_CAMPAIGN` khớp giờ bắt đầu UTC+7, `P7_RELEASE` là SHA đầy đủ và `P7_WINDOW_START`/`P7_WINDOW_END` là giờ ISO 8601 có múi giờ. Đặt `P7_GROUPS` thành `products`, `capacity` hoặc `products capacity` theo phạm vi. [Ngân sách, SLO và điều kiện](PART7_PRODUCTION_TEST_PLAN.md#phạm-vi-bổ-sung-đề-xuất--chờ-phê-duyệt)

```bash
(
  set -e
  python3 -B loadtest/vps/ledger-audit.py --campaign p7-20261223-1520 --product-suite
  read -r -a groups <<< "${P7_GROUPS:-products capacity}"
  scope=(--campaign "${P7_CAMPAIGN:?Đặt ID phiên UTC+7}"
         --release "${P7_RELEASE:?Đặt SHA release đã xác minh}"
         --start "${P7_WINDOW_START:?Đặt thời điểm bắt đầu có múi giờ}"
         --end "${P7_WINDOW_END:?Đặt thời điểm kết thúc có múi giờ}"
         --groups "${groups[@]}")
  if [[ -n "${P7_APPROVED_MANIFEST:-}" ]]; then
    python3 -B loadtest/vps/supplement.py run "${scope[@]}" --approval "$P7_APPROVED_MANIFEST"
  else
    python3 -B loadtest/vps/supplement.py prepare "${scope[@]}"
  fi
)
```

`prepare` đọc ledger gốc tại WSL, loại mức Detail/Search đã có bằng chứng hợp lệ, tạo draft `approved: false` và chạy preflight chỉ đọc. Draft nằm trong thư mục riêng `~/.local/state/sneakerstore/<campaign>-supplement/`. Sau khi chủ hệ thống duyệt đúng scope, người vận hành dùng bản sao manifest với `approved: true` và truyền đường dẫn qua `P7_APPROVED_MANIFEST`. Mọi trường khác phải khớp draft. Khi chạy, nhập xác thực Grafana admin và sudo tại terminal. Controller hỏi xác nhận từng stage, giữ reservation và dừng chuỗi nếu một stage không đạt hoặc cooldown chưa xác minh. Kết quả lọc nằm ở `~/.local/state/sneakerstore/p7-results/<campaign>/`. Giữ nguyên ledger gốc khi xuất và đối chiếu.

### Demo Phần 7

```bash
python3 -B loadtest/vps/part7-demo.py
python3 -B loadtest/vps/part7-demo.py --monitoring
# Chỉ chạy nếu có manifest DEMO_SAFE đã duyệt riêng và đúng cửa sổ.
python3 -B loadtest/vps/part7-demo.py --live "$P7_DEMO_APPROVAL" --run-id "$P7_DEMO_RUN_ID"
```

Mặc định script đọc CSV lịch sử. Chế độ monitoring kiểm bốn endpoint Windows. Chế độ live gửi tối đa 15 GET danh mục qua Origin bằng Safety Controller, giữ preflight, ledger và cooldown. Mở [Grafana](http://127.0.0.1:3000/) với dashboard **Host Monitoring** và **Shop Telemetry**. Chọn khoảng thời gian bắt đầu từ trước preflight. Quan sát CPU busy, MemAvailable, container restart, OOM và cache. Trong [Prometheus Targets](http://127.0.0.1:9090/targets), đối chiếu `up` cho đúng instance của `linux-vps`. Xem monitor trên [Kuma](http://127.0.0.1:13001/dashboard). Đọc HTTP 2xx/tổng, req/s, P95/P99 và cooldown từ phần tóm tắt k6.

### Kiểm CPU collector trước chiến dịch Phần 7

Từ WSL với SSH target và khóa đã cấp, chạy chẩn đoán ba cửa sổ CPU 5 giây. Lệnh chuyển mã từ checkout vào stdin của Python trên VPS, chỉ đọc `/proc/stat` và in số tick, độ dài cửa sổ, CPU non-idle. Lệnh chạy được bằng quyền SSH thường.

```bash
bash loadtest/vps/preflight-wsl.sh --cpu-only
```

Collector lấy mốc bằng đồng hồ monotonic và chốt `/proc/stat` trước truy vấn Docker/HTTP. CPU do collector dùng vẫn đi vào cửa sổ host kế tiếp. Số `collector_cpu_seconds` và `collector_wall_seconds` đo riêng công việc thu thập của vòng hiện tại. Công thức non-idle dùng tám trường đầu, giữ cả iowait và steal, tránh cộng lại guest time. Phép đo 5 giây và biểu đồ Prometheus 5 phút phản ánh hai cửa sổ khác nhau.

Sau khi quản trị VPS duyệt cập nhật tệp collector, chạy lệnh sau **trên VPS** từ checkout đã review. SHA dưới đây là bản cũ đã xác minh trên VPS ngày 23/12/2026. Nếu SHA cài thực tế khác, đối chiếu bản hiện hành trước khi thực hiện. Tiện ích thay đúng một tệp root-owned theo kiểu atomic, in đường dẫn bản sao lưu và giữ cấu hình, quyền Docker, timer và ứng dụng production.

```bash
sudo bash infra/zhost/monitoring/install-shop-collector.sh update-runtime \
  876f678fcd6b37750e879b5c2d8bbebc67452e445efbc1e59681c4c1af52758e
```

Trở lại WSL với cùng commit. Preflight đầy đủ kiểm SHA tệp root-owned trên VPS, release, collector, Kuma/Grafana/Prometheus và hai mẫu host, sau đó thoát. Nhập sudo tương tác.

```bash
bash loadtest/vps/preflight-wsl.sh 9a02cd7e089b53254eb1aaf8bc184ef3f45e0f73
```

Mẫu ngắn hơn 5 giây, mẫu từ 10 giây trở lên và CPU vượt điều kiện hiện hành đều chặn chạy thật. Chỉ tiếp tục nếu có `telemetry_check_pass` và phạm vi workload đã được duyệt. [Kết quả đối chiếu CPU trên VPS](reports/PART7_PERFORMANCE_REPORT.md#đối-chiếu-cpu-safety-controller)

### Kiểm fixture và log 429 chỉ đọc

Từ máy đã được cấp quyền, chạy truy vấn fixture bằng role PostgreSQL chỉ đọc. Nhập mã tài khoản, SKU và tag đã duyệt qua biến. Kết quả chỉ có boolean và số đếm cho bản chụp trước/sau.

```bash
psql -X -qAt -v ON_ERROR_STOP=1 \
  -v fixture_user_id="$FIXTURE_USER_ID" -v fixture_sku="$FIXTURE_SKU" \
  -v run_tag="$FIXTURE_RUN_TAG" -f loadtest/vps/fixture-audit.sql
```

Trên máy có quyền đọc log, nối cửa sổ access log cần đối chiếu vào bộ phân loại. Chỉ chuyển JSON tổng hợp đã lọc về máy bàn giao khi cả pipeline thành công. Nếu không có bản ghi Shop, cửa sổ đó thiếu bằng chứng. Ghi `upstream_429` cho tới khi ghép được bằng chứng với tầng ứng dụng cụ thể.

```bash
set -o pipefail
docker logs --since "$AUDIT_FROM_UTC" --until "$AUDIT_TO_UTC" "$GATEWAY_CONTAINER" 2>/dev/null |
  python3 -B loadtest/vps/rate-log-audit.py
```

## 3. Docker Local Staging

### Môi trường đã kiểm chứng

**macOS Apple Silicon** là môi trường đã chạy benchmark. Manifest ghi k6 `darwin/arm64` và các image ARM64. Dùng Docker Desktop đang chạy, context `desktop-linux`, Compose v2, Python 3, k6 và OpenSSL. Node.js và Prisma của fixture chạy trong container backend. Kiểm tra `docker context ls`, `docker compose version` và `k6 version` trước khi làm tiếp. Runner tìm k6 trên PATH. Dùng `--k6` nếu cần chỉ định đường dẫn riêng như ở mục 4. [Manifest của lượt checkout đã kiểm chứng](../artifacts/performance/local/evidence/smoke-checkout/manifest.json)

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
- Sau `ABORTED`, đối chiếu nguyên nhân và trạng thái phục hồi trước khi chạy lại. Runner chặn việc tăng VU hoặc RPS so với lượt bị dừng ngay trước đó. Dùng ID mới và tải bằng hoặc thấp hơn khi đủ điều kiện. Dùng `--check-telemetry` ở mục 2 để kiểm tra giám sát trước khi xin phê duyệt workload VPS. [Kiểm thử guard](../artifacts/performance/local/evidence/safety-tests.txt)

## 5. Đọc kết quả

| Chỉ số | Diễn giải |
|---|---|
| VU | Người dùng ảo phát request và chờ theo kịch bản. VU đo mức đồng thời của runner; request/giây còn phụ thuộc pacing và cách hệ thống đáp ứng. |
| Average, P50, P95, P99 | Average là trung bình. 50%/95%/99% mẫu có latency tại hoặc dưới P50/P95/P99 tương ứng. Đọc theo endpoint và cỡ mẫu. Dùng dữ liệu gốc để tính percentile gộp. |
| Throughput | `metrics.requests.rate` là request/giây quan sát trong cửa sổ đo. Pacing là mục tiêu đầu vào. |
| HTTP error và business success | Tách 5xx, timeout, lỗi kết nối và 4xx không dự kiến. Business success kiểm tra đúng danh tính, cart hoặc trạng thái đơn, ngoài HTTP status. |
| CPU, RAM và throttling | So CPU với quota và RAM với trần theo container/môi trường. Tỷ lệ kỳ bị throttle lấy từ delta `nr_throttled/nr_periods` trong `cpu.stat`. Đọc cùng latency và workload. |
| Cache HIT/MISS và 429 | HIT được phục vụ từ cache; MISS phải truy cập upstream. Cache ratio Browse không đại diện checkout/login. 429 dự kiến ở bài limiter được báo riêng với 5xx/timeout. |
| Health và Recovery | Liveness kiểm tra tiến trình, readiness gồm khả năng phục vụ DB. Recovery theo poll xác nhận mốc quan sát đầu tiên và phụ thuộc chu kỳ lấy mẫu. |

## 6. Số liệu thực nghiệm đã đối chiếu

Các số đo bên dưới là bằng chứng lịch sử của lab local hoặc VPS trước reset. Bảng 23 lượt, môi trường, pacing, percentile, thông lượng và mức tài nguyên được hợp nhất trong báo cáo tổng kết. [Bảng benchmark](reports/PART7_PERFORMANCE_REPORT.md)

| Hạng mục | Kết quả | Artifact gốc |
|---|---|---|
| Collector VPS chỉ đọc | 61 mẫu trong khoảng 15 phút; CPU collector 0,14%, peak RSS 23,38 MiB. Không có probe lỗi trong cửa sổ. | [Runtime JSON](../artifacts/performance/evidence/phase-1-runtime-2026-12-17.json) |
| Load local Browse 50 VU | 1.488 request, 18,60 req/s, P95 4,94 ms, cache HIT 1.407/1.488. Đây là mức đọc cao nhất đã thử đạt của profile có pacing. | [Summary](../artifacts/performance/local/load/load-50-1/summary.json) · [Cache gateway](../artifacts/performance/local/evidence/gateway-browse.json) |
| Soak local 10 VU trong 30 phút | 18.710 request, P95 17,66 ms và 519 mẫu telemetry. PostgreSQL có 5 kết nối đầu/cuối cửa sổ. | [Summary k6](../artifacts/performance/local/soak/soak-30min/summary.json) · [Mẫu tài nguyên](../artifacts/performance/local/evidence/soak-30min-summary.json) |
| Rate Limit local | 280 HTTP 429 ở Nginx (REJECTED, không thấy upstream status); 120 HTTP 429 từ Express (gateway PASSED, upstream 429). Hai profile có 0 HTTP 5xx. | [Đối chứng tầng xử lý](../artifacts/performance/local/evidence/gateway-429.json) · [Nginx](../artifacts/performance/local/rate-limit/nginx-rate/summary.json) · [Express](../artifacts/performance/local/rate-limit/express-rate/summary.json) |
| Login Remediation và SSR | Login warm hai đồng thời có P95 Before/Trial 733,88/207,01 ms. SSR MISS P95 110,72/510,21 ms, vượt guard 160,72 ms. Candidate đã rollback về 0,30 CPU backend và 0,38 CPU frontend. | [So sánh](../artifacts/performance/local/login-remediation/comparison.json) · [Quyết định](../artifacts/performance/local/login-remediation/candidate-decision.json) · [Runtime sau rollback](../artifacts/performance/local/login-remediation/post-profile-runtime.txt) |

Đợt benchmark có 23 manifest k6, 21 PASS và 2 FAIL. Hai FAIL là lỗi setup với 0 request và lượt Login 2 VU lịch sử vượt ngưỡng latency. Login Remediation là bộ riêng, gồm 3 Before và 3 Trial, 168 POST Login và 48 SSR MISS. Login PASS áp dụng cho cấu hình gốc, warm, hai request đồng thời và 60 mẫu POST thuộc nhóm đó. [CSV k6](../artifacts/performance/local/performance-results.csv) · [Baseline lock](../artifacts/performance/local/evidence/baseline-lock.json) · [Login Before freeze](../artifacts/performance/local/login-remediation/before-freeze.json)

Browse Baseline và control cùng cấu hình đo biến thiên giữa lượt. Login/SSR trial thay quota trong cùng ngân sách và bị loại do hồi quy SSR. [Biểu đồ benchmark](../artifacts/performance/local/evidence/local-benchmark.svg) · [Đối chứng Browse](../artifacts/performance/local/evidence/local-before-after.svg) · [Biểu đồ Trial](../artifacts/performance/local/login-remediation/login-cpu-trial.svg)

VPS có bằng chứng origin health và monitoring chỉ đọc. Chrome được xác nhận truy cập được trong đợt trước; curl public gặp 403 theo chính sách Cloudflare. Con số 50 VU và kết quả limiter thuộc staging local.

## 7. Xử lý sự cố

| Triệu chứng | Các bước kiểm tra |
|---|---|
| SSH không kết nối | Kiểm tra Tailscale/ACL, đích và cổng được cấp, SSH agent và fingerprint. Dùng `ssh -v` để phân biệt lỗi host key, timeout và authentication; rà log trước khi chia sẻ. Xác minh với quản trị viên nếu host key thay đổi. |
| Grafana không có dữ liệu | Kiểm tra phiên SSH forward, địa chỉ loopback, time range, datasource Prometheus, instance và `up`. Shop trả rỗng có thể do series chưa được ingest. [Kết quả kiểm tra](../artifacts/performance/monitoring/shop-telemetry-ingest-2026-12-17.json) |
| Container unhealthy | Chạy `perf_compose ps`, `perf_compose logs --tail 80 backend postgres gateway` và probe readiness. Kiểm tra migration, volume/env đúng project, OOM, disk/RAM và binding 18188. |
| k6 không chạy được | Kiểm tra `command -v k6`, `--k6`, context, 4/4 health, binding loopback và run ID 8–48 ký tự còn trống. Soát `k6.log` nếu runner đã tạo thư mục. |
| Shop Dashboard thiếu dữ liệu | Kiểm tra đúng job/instance, trạng thái timer, journal, `node_textfile_scrape_error` và tuổi mẫu. Nếu Node Exporter còn up nhưng không có mtime, kiểm tra đường dẫn trong container và quyền đọc file. |
| Alert chưa đánh giá hoặc chưa gửi | Kiểm tra **Paused**, Preview của từng rule và Contact Point trực tiếp trong group SneakerStore. Xem **Alert activity** sau khi test được duyệt. |
| Rate Limiting trả 429 | Với bài Rate Limiting, kiểm tầng trả 429 và counter 5xx riêng. Với Browse/Login, đọc `Retry-After` nếu có, giảm pacing/VU và chờ cửa sổ limiter. |
| Safety Controller tự dừng | Đọc `stop_reason`, `telemetry.ndjson` và cgroup/health trước-sau. Khắc phục trong đúng project, kiểm phục hồi rồi thử lại bằng ID mới và tải bằng hoặc thấp hơn. |
| Fixture chưa cleanup | Kiểm tra run ID, đơn test, trạng thái hủy, stock và cart. Đối chiếu chủ sở hữu trước khi xử lý qua API. Dùng cleanup ở mục 3 và kiểm lại stock 25, cart 0, order 0. |

## 8. Trạng thái bàn giao

### Sau reset VPS · Windows

| Hạng mục | Trạng thái |
|---|---|
| Host Dashboard và bốn rule host | Nhóm xác nhận CPU/RAM/Disk/Network có dữ liệu, bốn rule đã có và Grafana Telegram đã nhận Firing/Resolved. |
| Uptime Kuma | Nhóm xác nhận Website Public và Backend Health HTTP 200, Telegram Test thành công. DOWN/UP đợt mới **NOT_TESTED**, Kuma **PARTIAL**. |
| Exporter và SSH | SSH đã xác thực; 9100 trả exporter 1.7.0, scrape error 0 và hai textfile hệ thống. Audit sudo ngày 22/12 đã hoàn thành. WSL đã nghiệm thu preflight bằng sudo tương tác. |
| Shop/Nginx | Hai collector đạt ba chu kỳ trên VPS. Windows Stage/Enable/Verify PASS và scheduler của tám rule mới đều ok. Xem phạm vi bằng chứng ở mục 9. |
| P7 production | Lượt 19:57 trên 9a02cd7 giữ **ABORTED / PARTIAL**, cooldown VERIFIED. Lượt 22:45 trên 9a02cd7 đạt **PASS_RUNTIME**, 15/15 HTTP 2xx, 1 VU và 1 req/s, P95 122,26 ms, cooldown VERIFIED. Phiên 14:30 ngày 23/12 hoàn thành Smoke, Baseline, Low và Controlled với 435/435 HTTP 2xx và cooldown VERIFIED. Mốc cao nhất là 4 req/s trong 45 giây qua Origin. Search, Login, Checkout, kiểm ngưỡng 429 và A/B k6 máy chủ production vẫn NOT_RUN. |

### Kiểm thử khi review nhánh recovery

```sh
python3 -B -m unittest discover -s infra/zhost/monitoring
python3 -B loadtest/tests/safety.py
python3 -B infra/perf-local/test_run.py
node --experimental-vm-modules loadtest/tests/workloads.mjs
python3 -B loadtest/tests/local_k6.py
docker compose -f infra/uptime-kuma/compose.yml --profile fixture config --quiet
```

Đợt tổng kết chạy lại 40 test Python, harness JavaScript và bốn workload k6 trên loopback. Lệnh Compose ở trên dùng khi rà fixture Kuma. Fixture Docker xác nhận `nginx -t`, cache MISS/HIT, gzip và `Vary`, private no-store, MIME và cache immutable của WebP, log JSON và cấu hình driver `local` 8 MiB × 3. Vòng xoay thật được kiểm trong fixture riêng với kích thước 64 KiB để chạy nhanh. PostgreSQL fixture đọc được 20 connections, 40 MB shared buffers, 2 MB work memory, JIT off, slow query log 500 ms và WAL 256 MB. Promtool kiểm 42 biểu thức và năm tình huống cho mỗi rule Stale. Grafana fixture nhận dashboard và tám rule paused, đồng thời bốn rule host của fixture khớp snapshot trước/sau.

### Bằng chứng trước reset VPS


- **LOCAL_PERFORMANCE_BENCHMARK_PASS** · Workload đã thực nghiệm trên Docker Local Staging.
- **LOGIN_PERFORMANCE_PASS** · Warm Login hai đồng thời ở quota gốc, P95 733,88 ms trong nhóm 60 POST.
- **LOCAL_FINAL_AUDIT_PASS** · Kết luận local và artifact đã đối chiếu theo phạm vi bàn giao.
- **NO_SAFE_BENEFICIAL_OPTIMIZATION_FOUND** · Trial CPU cải thiện Login nhưng SSR vượt guard, quota gốc đã khôi phục.
- **PRODUCTION_PERFORMANCE_NOT_MEASURED** · Giới hạn chịu tải VPS và Cloudflare E2E chưa có phép đo.

| Gate monitoring | Kết quả |
|---|---|
| COLLECTOR_AUTOMATION | **PASS** · Unit chạy thành công và timer sinh mẫu mới. |
| PROMETHEUS_SHOP_METRICS | **PASS** · Target 30 giây, 11 timestamp khác nhau trong cửa sổ năm phút cuối, textfile scrape error bằng 0. |
| GRAFANA_SHOP_DASHBOARD | **PASS** · 15 panel đã triển khai, gồm 14 panel dữ liệu. Cả 16 truy vấn panel trả dữ liệu thật qua Grafana trong sáu lần refresh kiểm chứng. |
| ALERT_RULES | **PASS** · 11 rule đang được Grafana đánh giá mỗi 30 giây. Rule thử độc lập đã chuyển Normal → Pending → Firing → Normal qua scheduler thật. Fixture Prometheus đã kiểm tra mất dữ liệu, quá hạn, health, restart và OOM. |
| LIVE_NOTIFICATION | **PASS** · Contact Point **SneakerStore Telegram** gửi thành công và chủ hệ thống xác nhận nhận đủ Firing và Resolved của cùng alert thử. |
| MONITORING_OVERHEAD | **PASS** · Collector đạt 1,81% CPU trung bình và RSS đỉnh 23,88 MiB trong 15 phút 19 giây. Sau khi bật 11 rule, tổng CPU trung bình của ba container monitoring tăng 0,84 điểm phần trăm của một vCPU trong hai cửa sổ so sánh. |
| SERVICE_AUTOSTART | **PASS** · Timer active, enabled và có lịch kích hoạt sau boot. Xác nhận qua cấu hình và trạng thái systemd. |
| EXISTING_SERVICE_REGRESSION | **PASS** · Sau khi bật rule, bốn probe Shop trả 200, target Prometheus và các unit Lab kiểm tra đều hoạt động. API Grafana xác nhận Host Dashboard, rule ngoài thư mục SneakerStore và notification policy chung giữ nguyên. |
| DOCUMENTATION_UPDATE | **PASS** · Có hướng dẫn vận hành, rollback và kết nối Telegram. |

Đo overhead Grafana theo hai pha ba phút. Pha đầu giữ scrape bình thường. Pha sau chạy một lượt dashboard và preview query/expression của 11 rule mỗi 30 giây. So với pha đầu, Prometheus tăng 17,10 MiB bộ nhớ cgroup đỉnh và Grafana tăng 0,01 MiB. MemAvailable thấp nhất 915,84 MiB trong pha preview. Grafana có lần chạm trần bộ nhớ cgroup đã cấu hình và bộ đếm OOM bằng 0. Các số đo này áp dụng cho truy vấn và chạy preview khi scheduler SneakerStore đang paused. [Overhead collector và baseline textfile](../artifacts/performance/monitoring/collector-overhead-2026-12-20.json) · [Overhead query Grafana](../artifacts/performance/monitoring/grafana-overhead-2026-12-20.json)

Alert thử `SneakerStore TEST Telegram 165535` dùng biểu thức thời gian tự hết hạn trong một group riêng. Điều kiện thử độc lập với metric, sức tải và trạng thái production. Ngày 20/12/2026, giờ Việt Nam, scheduler ghi Firing lúc 23:57:10 và quay về Normal lúc 23:59:10. Contact Point ghi gửi thành công lúc 23:57:15 và 23:59:15. Chủ hệ thống xác nhận đã nhận cả hai tin trong Telegram. Group thử đã được dọn sau khi kiểm chứng.

Đo scheduler thật qua hai cửa sổ 180 giây với cùng tiến trình monitoring. Cửa sổ trước khi bật kéo dài từ 23:52:09 đến 23:55:09 ngày 20/12/2026. Cửa sổ sau khi dọn group thử kéo dài từ 23:59:37 ngày 20/12 đến 00:02:37 ngày 21/12, đều theo giờ Việt Nam. CPU tính từ delta `cpu.stat`. Đỉnh bộ nhớ là giá trị cao nhất của `memory.current` trong bảy mẫu mỗi cửa sổ.

| Thành phần | CPU trung bình trước → sau (% một vCPU) | Bộ nhớ cgroup đỉnh trước → sau (MiB) |
|---|---:|---:|
| Node Exporter | 0,35 → 0,31 | 17,32 → 17,18 |
| Prometheus | 0,58 → 1,02 | 138,33 → 183,98 |
| Grafana | 2,04 → 2,49 | 255,95 → 255,89 |

Trong cửa sổ scheduler thật, MemAvailable thấp nhất là 899,37 MiB và CPU PSI some avg10 cao nhất là 11,03%. Ba container monitoring có 0 OOM và 0 OOM kill mới. Prometheus có bộ nhớ cgroup đỉnh tăng 45,65 MiB giữa hai cửa sổ. Chênh lệch phản ánh tổng hoạt động quan sát được của các tiến trình trong thời gian đo, gồm cả tải nền.

**FULL_MONITORING_INTEGRATION_PASS** · Kiểm tra cuối lúc 00:03 ngày 21/12/2026 xác nhận 11 rule có lần đánh giá gần nhất thành công và đang Normal. Cả 16 truy vấn Shop trả dữ liệu, target scrape ở trạng thái up, textfile scrape error bằng 0 và timer active/enabled. Bằng chứng giai đoạn triển khai gồm [truy vấn Prometheus và snapshot health](../artifacts/performance/monitoring/live-monitoring-2026-12-20.json) và [xác nhận dashboard và rule Grafana](../artifacts/performance/monitoring/grafana-shop-live-2026-12-20.json). Tài liệu triển khai và bảo mật Phần 2/3 vẫn theo [bàn giao release](p5/BAN_GIAO_RELEASE_P2_P3.md). Khi trình chiếu, giữ timestamp và che credential, cookie/token, địa chỉ quản trị cùng dữ liệu nhận diện.

### Nghiệm thu Nginx và runner production trước reset

Bảng này giữ phạm vi lịch sử. Kết quả sau reset và trạng thái đóng production nằm ở mục 9.

| Gate | Kết quả |
|---|---|
| NGINX_LOG_COLLECTOR | **PASS** · Timer 30 giây active/enabled. Hai parser cùng đếm 40 access log thật trong mẫu đối chiếu. Fixture Docker `local` thực hiện rotation và restart, phát hiện mất anchor và bỏ bản ghi đọc trùng. |
| NGINX_METRICS_LIVE | **PASS** · Một GET xác minh route trả 200 và được đếm một lần. Prometheus ghi nhận tám lần đổi timestamp trong cửa sổ năm phút, textfile scrape error, parser error và log gap đều bằng 0. |
| GRAFANA_NGINX_PANELS | **PASS** · Cả 18 truy vấn trong 12 panel trả series ở cửa sổ có probe. Cửa sổ yên tĩnh trả RPS bằng 0 và để trống tỷ lệ, percentile khi thiếu quan sát. |
| NGINX_ALERTING | **PASS** · Ba rule Nginx được đánh giá thành công và có routing trực tiếp tới SneakerStore Telegram. Fixture Prometheus kiểm chứng Firing, Resolved và cổng lưu lượng thấp. Rate Limit Anomaly chờ thêm dữ liệu nền. |
| MONITORING_OVERHEAD | **PASS** · Nginx collector publish 34 lần trong 17 phút 02 giây, CPU trung bình 1,72% của một vCPU, RSS đỉnh 23,50 MiB, journal không ghi lỗi. |
| VPS_PRODUCTION_SMOKE | **Báo cáo cũ ghi PASS** · Source cũ ghi nhận DEMO_SAFE 15/15 và Smoke 30/30 GET trả 200 ở 1 req/s trên release `9399888` trước reset. Số liệu được chép từ ghi chú bàn giao nguồn cũ. Sau reset có DEMO_SAFE PASS ở release 9a02cd7. Smoke 30 giây ở release đó chưa chạy. |
| VPS_CONTROLLED_LOAD | **CHƯA CHẠY** tại đợt lịch sử. |
| CLOUDFLARE_E2E | **CHƯA CHẠY** · Chưa có phép đo k6 qua Cloudflare trong đợt này. |
| SAFETY_CONTROLLER | **PASS cho fixture và preflight** · Preflight SSH chỉ đọc đạt sau khi CPU hạ. Mock DEMO_SAFE hoàn thành đúng 15 GET và dừng sau request đầu tiên khi gặp 429. Runner từ chối bắt đầu nếu terminal không xác nhận Run ID. |
| EXISTING_SERVICE_REGRESSION | **PASS** · Bốn probe Shop trả 200, unit và target Lab kiểm tra hoạt động. 11 rule cũ, Host Dashboard và policy chung so khớp bản sao trước triển khai. |
| DOCUMENTATION_UPDATE | **PASS** tại đợt lịch sử · Hướng dẫn có pipeline, rollback và DEMO_SAFE. |

Trong cùng cửa sổ journal, Shop collector dùng trung bình 1,77% CPU và RSS đỉnh 23,88 MiB. So sánh bộ đếm `cpu.stat` của cùng ba tiến trình monitoring qua 8 giờ 25 phút cho CPU trung bình 0,32% ở Node Exporter, 0,90% ở Prometheus và 2,42% ở Grafana, tính theo một vCPU. Không có OOM mới ở ba tiến trình trong khoảng này. Bộ nhớ cgroup lấy từ các snapshot có sẵn. Mẫu bộ nhớ có gián đoạn, còn chênh lệch CPU qua các cửa sổ chịu ảnh hưởng của tải nền. Bằng chứng gồm số đo gốc, truy vấn, trạng thái rule, snapshot health và phạm vi kiểm thử. [Bằng chứng Nginx live](../artifacts/performance/monitoring/nginx-live-2026-12-21.json)

## 9. Bàn giao tích hợp Windows cuối đợt

### Phase A và B · Audit và cài collector trên VPS

**Audit sudo ngày 22/12/2026 lúc 10:35 giờ Việt Nam.** Docker 29.10.2 dùng cgroup v2/systemd và root `/var/lib/docker`. Gateway, backend, frontend và postgres đều healthy, trong scope `sneakerstore.slice`, không restart theo snapshot. Các giới hạn từng container khớp Compose. VPS còn 1.302 MiB RAM và 15.095 MiB đĩa root, slice dùng khoảng 232 MiB trên trần 624 MiB, CPU quota 85% và host/slice không dùng swap. Release trong snapshot này là `a26f7cb`.

Nginx 1.30.6 dùng non-TTY, log `shop escape=json` qua stdout và warn qua stderr, driver `local` 8 MiB × 3. Các directive cache, bypass session, gzip level 2 với ngưỡng 1.024 byte, đường dẫn WebP và limiter khớp cấu hình repo. PostgreSQL 17.12 đang chạy với 20 connections, 40 MiB shared buffers, 2 MiB work_mem, JIT và parallel workers tắt, log chậm 500 ms. Exporter 1.7.0 đọc thư mục `0755 root:root` và báo scrape error 0. Đây là **PASS_CONFIG** cho khả năng tương thích collector. Log audit gốc giữ theo member `artifacts/performance/evidence/vps-sudo-audit.log` trong [kho riêng](../artifacts/performance/README.md#kho-ngoài-repository). [Artifact tổng hợp](../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json)

Chỉ chạy khối sau nếu audit xác nhận đủ bốn service Compose `sneakerstore` healthy, scope đúng trong `sneakerstore.slice`, gateway loopback 8188, log JSON `shop` qua stdout/stderr và gateway không bật TTY. Kiểm tra Docker root, RAM và đĩa đạt ngưỡng Safety Controller, Node Exporter đang UP, textfile path thuộc root và chưa có xung đột unit hoặc file. Installer chỉ sao riêng collector và unit, mỗi lượt ghi atomic mode 0644, chạy 30 giây, CPU quota 25% và RAM tối đa 32 MiB mỗi service.

```sh
: "${VPS_IDENTITY:?Đặt đường dẫn tới SSH identity do nhóm cấp}"
: "${VPS_SSH_TARGET:?Đặt SSH target do nhóm cấp}"
VPS_TARGET="$VPS_SSH_TARGET"
(
  set -e
  staging=$(ssh -T -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
    -i "$VPS_IDENTITY" -p 8686 "$VPS_TARGET" 'mktemp -d /tmp/sneakerstore-collectors.XXXXXXXX')
  [[ "$staging" =~ ^/tmp/sneakerstore-collectors\.[A-Za-z0-9]+$ ]] || exit 1
  git archive HEAD infra/zhost/monitoring infra/zhost/systemd |
    ssh -T -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
      -i "$VPS_IDENTITY" -p 8686 "$VPS_TARGET" "tar -xf - -C '$staging'"
  release=9a02cd7e089b53254eb1aaf8bc184ef3f45e0f73
  ssh -t -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -i "$VPS_IDENTITY" -p 8686 "$VPS_TARGET" \
    "cd '$staging' && sudo bash -ec '
      python3 -B infra/zhost/monitoring/verify_collectors.py precheck --release $release
      bash infra/zhost/monitoring/install-shop-collector.sh apply
      bash infra/zhost/monitoring/install-nginx-collector.sh apply
      python3 -B infra/zhost/monitoring/verify_collectors.py verify --release $release'"
)
```

Chỉ ghi **PASS_RUNTIME** sau khi verifier in `runtime_pass`. Verifier đọc exporter để đợi ba lần timer cập nhật liên tiếp cho mỗi collector, kiểm tuổi mẫu, mtime, scrape error, parser/gap và CPU/RSS từ journal. Khi cần chẩn đoán, dùng `systemctl show sneakerstore-{shop,nginx}-collector.service -p Result -p CPUUsageNSec -p MemoryPeak` và `journalctl -u sneakerstore-shop-collector.service -u sneakerstore-nginx-collector.service --since '10 min ago' --no-pager` để kiểm lỗi và overhead. Giữ thư mục staging cho rollback bằng hai lệnh ở mục 2. Nếu lần áp dụng thứ hai lỗi, xử lý riêng Nginx theo output installer rồi quyết định giữ hoặc rollback Shop. Đối chiếu series phía Windows qua truy vấn Prometheus ở mục 2. Đợi ít nhất 5 phút dữ liệu log liên tục để kiểm các query Nginx.

### Phase C · Windows PowerShell

Tích hợp runtime ngày 22/12 đã hoàn tất. Khi cần phục hồi cấu hình, giải nén gói import và mở PowerShell tại thư mục gốc của gói. Cần Python 3 và service account Grafana được phép đọc datasource/Contact Point, tạo dashboard/folder và quản lý alert trong Grafana local. Token nhập trực tiếp tại prompt và không đi vào command line hay artifact. Có thể chạy `check` trước để lấy bằng chứng mà chưa import.

```powershell
$review = 'infra/zhost/monitoring/windows_import.py'
$out = 'artifacts/performance/windows-verification'
if (-not $env:P5_NODE_EXPORTER_INSTANCE) { throw 'Set P5_NODE_EXPORTER_INSTANCE from Prometheus Targets.' }
New-Item -ItemType Directory -Force $out | Out-Null
$run = Get-Date -Format 'yyyyMMdd-HHmmss'
py -3 $review stage --evidence "$out/$run-stage.json"
if ($LASTEXITCODE -ne 0) { throw 'Stage failed. Check the JSON evidence.' }

# Sau khi hai collector đăng mẫu thật và Nginx có ít nhất 5 phút dữ liệu liên tục và bộ đếm lỗi/gap ổn định.
py -3 $review enable --evidence "$out/$run-enable.json"
if ($LASTEXITCODE -ne 0) { throw 'Query gate failed. Keep recovery rules paused.' }
Start-Sleep -Seconds 70
py -3 $review verify --evidence "$out/$run-verify.json"
```

`stage` tạo Dashboard Shop/Nginx và các rule paused trong folder riêng. `enable` lấy UID từ datasource tên `prometheus`, kiểm tất cả panel và rule qua datasource Grafana, yêu cầu scrape tươi và timestamp đã đổi ở cả hai collector. Các điều kiện 5xx/P95 có thể trả rỗng khi chưa đủ request và được ghi rõ trong JSON. Script dừng nếu phát hiện khác biệt hoặc trùng UID/tên rule. `verify` kiểm scheduler và lưu Health/State của mỗi rule, đối chiếu snapshot bốn rule host. Trạng thái Error, No Data ngoài trường hợp thiếu lưu lượng hoặc Firing cần được kiểm tra trong Grafana. Lỗi textfile chung thuộc rule Shop Collector Stale. Nginx Log Collector Stale chỉ phụ trách thiếu mẫu Nginx khi exporter UP và textfile scrape bình thường. Hai rule stale về 0 khi Node Exporter Down để tránh gửi trùng với rule host.

Nếu một bước dừng, mở JSON cùng run ID, kiểm tra các group trong Grafana và chạy lại với file bằng chứng mới. Hoàn tác nhanh bằng `py -3 $review pause --evidence "$out/$run-pause.json"`, sau đó xử lý riêng dashboard và hai group recovery trong UI nếu cần. Host Dashboard **SneakerStore - VPS Monitoring** và group **VPS Monitoring** thuộc baseline hiện tại. Uptime Kuma **Website Public** và **Backend Health** có HTTP 200, Telegram Test đạt theo xác nhận của nhóm. Diễn tập DOWN/UP thật được để ngoài đợt tích hợp này.

### Phase D · Ma trận Phần 5 sau reset

| Yêu cầu | Kết quả | Bằng chứng và phần còn thiếu |
|---|---|---|
| CPU, RAM, Disk, Network và dịch vụ | PASS_RUNTIME | Nhóm đã xác nhận Host Dashboard và bốn alert host. Audit SSH xác nhận CPU/RAM/disk và ba liveness HTTP 200. Windows Verify xác nhận series Shop/Nginx và scheduler của tám rule mới. |
| Access log và error log | PASS_RUNTIME | Docker local/JSON được audit. Precheck đọc 20 access record và timer ghi nhận một request với parser/gap 0. Phân loại lỗi thực tế chỉ có bằng chứng fixture. |
| Tối ưu Web Server và PostgreSQL | PASS_RUNTIME | Audit sudo đã đọc cấu hình hiệu lực của Nginx 1.30.6 và PostgreSQL 17.12, cùng quota và trần bộ nhớ. |
| Cache, gzip và ảnh tối ưu | PASS_CONFIG | Audit xác nhận directive runtime. Fixture xác nhận MISS/HIT, private no-store, gzip/Vary và WebP immutable. Chưa đo các hành vi HTTP đó trên VPS sau reset. |
| Log rotation | PASS_CONFIG | `logrotate.timer` active. Docker runtime dùng driver `local`, gateway 8 MiB × 3, các container Shop còn lại 3 MiB × 2. Vòng xoay đã quan sát ở fixture, còn chờ vòng xoay tự nhiên trên VPS. |
| Hạn chế tiến trình | PARTIAL | Audit Compose và unit xác nhận stack Shop hiện có và Node Exporter. Audit Docker giới hạn theo project nên chưa kiểm kê toàn bộ tiến trình ngoài project. |

[Hai mẫu runtime VPS sau reset](../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json)

### Kết quả đối chiếu bằng chứng ngày 22/12

- **PASS_RUNTIME, VPS lúc 11:00 giờ Việt Nam.** Log cài đặt trên `a26f7cb` có `runtime_pass` và ba lần publish mỗi collector. Shop dùng trung bình 0,461 giây CPU/lượt và RSS đỉnh 24 MiB, Nginx 0,424 giây CPU/lượt và RSS đỉnh 23,5 MiB. Scrape error, parser error và log gap giữ ở 0 trong cửa sổ đo. Precheck đọc được 20 access record. Ba lượt Nginx ghi một request, nên cửa sổ này chỉ chứng minh ingest và hoạt động timer.
- **PASS_RUNTIME, Windows lúc 11:32.** ZIP có lượt Stage, Enable, Verify đạt, bốn rule host giữ nguyên và tám rule mới đều `health=ok`, `state=inactive`. Lượt Verify kiểm 53 truy vấn, Shop/Nginx lần lượt 10,21/10,23 giây tuổi, scrape/parser/gap bằng 0, coverage log 2.033,13 giây. Hai lần đầu truy cập datasource trả 400/401 và lượt sau đã đạt. Hai rule Nginx 5xx/P95 thiếu quan sát để kiểm Firing/Resolved theo điều kiện thật. Coverage là cửa sổ log đủ liên tục tại thời điểm đo. Con số 163 series, hiển thị dashboard và thử Telegram bằng rule giả lập do người vận hành xác nhận. ZIP chứa bằng chứng query và scheduler, không có kết quả đếm series riêng hay biên nhận Telegram. Hai monitor Kuma có HTTP 200 và Telegram Test theo xác nhận của người vận hành. DOWN/UP thực tế chưa được thử trong đợt này.
- **Snapshot sau đó lúc 18:21–18:23.** Hai timer collector active và Node Exporter vẫn có mẫu tươi, scrape/parser/gap bằng 0. Frontend và backend đang chạy `9a02cd7`, backend báo limiter bật, Guard và Watchdog active. Các bằng chứng cài và nghiệm thu Windows buổi sáng vẫn gắn với `a26f7cb`. [Artifact đã trích và đối chiếu](../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json)

### Bật và tắt Monitoring thủ công trên Windows

Dùng đúng bản Prometheus, file cấu hình và Grafana hiện có. Nếu chúng đang chạy trong terminal, dừng bằng Ctrl+C ở terminal tương ứng. Khi bật, chạy lại lệnh Prometheus hiện dùng với cùng config và thư mục dữ liệu, rồi chạy Grafana với cùng config/dữ liệu. Nếu đã dùng Windows Service, lấy đúng tên từ `Get-Service` rồi dùng `Start-Service -Name $tenThuc` hoặc `Stop-Service -Name $tenThuc`. Khi dừng cả hai, dừng Grafana trước để tránh lỗi datasource trong lúc Prometheus dừng. Khi bật lại, đợi Prometheus `/-/ready` trước khi bật Grafana. Không đổi StartupType. Sau khi bật kiểm `localhost:9090/targets`, `localhost:3000/api/health` và một scrape mới. Lịch dừng thủ công tạo khoảng trống giám sát.

Kuma có thể vận hành độc lập. Dùng `docker ps -a --filter publish=13001` để nhận diện container đã có, rồi `docker start <tên-thật>` hoặc `docker stop <tên-thật>` trong Docker Desktop context hiện dùng. Giữ nguyên container, volume, restart policy, hai monitor và notification. Dashboard host, bốn alert host, tám rule chuyên biệt và Contact Point tiếp tục dùng cấu hình đã nghiệm thu.

### Kiểm tra tích hợp và rollback

Mô phỏng merge với `origin/main` tại `9a02cd7` trong kho tạm, không xung đột và giữ các thay đổi CI/frontend của main. Dùng nhánh bàn giao để review diff và CI qua PR. Workflow có đường CD trên `main`, vì vậy người phụ trách CI/CD cần xác nhận điều kiện production trước khi nhóm quyết định merge. Nếu cần hoàn tác phía Git, revert commit Phần 5/7 liên quan qua review và đánh giá lại trigger CD. Việc revert Git không tự gỡ collector đang chạy. Khi phải rollback runtime, pause riêng rule của collector tương ứng trong Grafana, rồi chạy đúng lệnh rollback installer ở mục 2 với bộ staging đã dùng. Giữ nguyên host rules, Host Dashboard, Telegram và Kuma.

### Phase E · P7 và preflight ngày 22/12/2026

Preflight tích hợp **PASS_RUNTIME** lúc 19:26:27 (UTC+7) trên release `9a02cd7e089b53254eb1aaf8bc184ef3f45e0f73`. Từ WSL mirrored, `--check-windows` kiểm bốn dịch vụ Grafana, Kuma, Prometheus và Node Exporter qua loopback Windows. Lượt `--check-telemetry --sudo-telemetry` dùng SSH PTY, collector cố định do root sở hữu và hợp nhất health Windows với hai mẫu VPS cách nhau 4,97 giây. Hai mẫu đều OK, CPU 47,73% và 14,75%, RAM khả dụng 1.279,71 và 1.290,67 MiB, OOM/restart bằng 0. Audit đọc Docker 29.10.2, cgroup v2/systemd, Nginx 1.30.6, PostgreSQL 17.12 và hai collector active. Quyền Docker socket không thay đổi.

Người vận hành xác nhận SSH host fingerprint, xác thực sudo tương tác và lượt đầu nhập sai SHA. File lượt đầu trong ZIP trống. Lượt sửa SHA có `telemetry_check_pass` và `sudo_telemetry: true`. Kết quả preflight áp dụng cho hai mẫu tại thời điểm audit. Gate của lượt DEMO_SAFE sau đó ghi hai mẫu mới đạt trước workload. [Bằng chứng preflight](../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json)

Trong một đợt bảo trì chỉ đọc được giao riêng, dùng WSL mirrored với khóa SSH đã cấp. Thay biến bằng release hiện hành đã xác minh và tài khoản quản trị sẵn có. Lệnh dưới chỉ kiểm hai mẫu telemetry và health Windows, không gọi k6.

```bash
python3 -B loadtest/safety-controller.py --check-telemetry --sudo-telemetry \
  --ssh "$VPS_SSH_TARGET" --ssh-port 8686 --identity "$VPS_IDENTITY" --release "$VPS_RELEASE"
```

Các test local xác nhận gate dừng ở HTTP 403/challenge, 429, 503, lỗi mạng, cảnh báo CPU/RAM, OOM mới và lỗi telemetry. Báo cáo giữ số liệu 23 lượt lịch sử, kết quả 50 VU và soak ở phạm vi fixture, bốn workload k6 loopback và các giới hạn lấy mẫu. [Báo cáo và ma trận Phần 7](reports/PART7_PERFORMANCE_REPORT.md)

### Lượt DEMO_SAFE Origin 22/12/2026 · ABORTED, phục hồi VERIFIED

Run `demo-origin-20261222T125627Z` dùng runner `2d750c8` trên release `9a02cd7`. Hai mẫu preflight đạt. Workload bắt đầu **19:57:06,849**, phát **8/15 GET**, cả 8 phản hồi HTTP 2xx, P95 **134,10 ms** và bị dừng lúc **19:57:14,605** (UTC+7). Kết quả lượt chạy là **ABORTED**. Cooldown ghi tám lần kiểm lỗi và kết thúc **VERIFIED** nhờ hai mẫu OK liên tiếp cuối cùng. Đây là kết quả cửa sổ bị gián đoạn, không dùng để suy ra năng lực VPS hay cấp phép chạy Smoke.

| Điều tra | Kết luận |
|---|---|
| Timeout và thời gian | Mẫu tốt gần nhất mới **2,523 giây** tính theo timestamp nguồn, còn xa ngưỡng **10 giây**. Abort cũng trước điểm cắt của cửa sổ 20:00. Timeline không khớp timeout telemetry thông thường hay hết cửa sổ. |
| Đồng bộ collector | Hai mẫu nguồn bao quanh lúc abort cách **4,960 giây**, lệch đồng hồ quan sát khoảng 0,26–0,29 giây và các mẫu hợp lệ đều OK. `collector.stderr` chỉ ghi đóng kết nối. Không có bằng chứng collector dừng hẳn hoặc khởi động lại. |
| Nguyên nhân và giới hạn | Runner gom lỗi đọc/phân tích/kiểm tra sample vào một mã `telemetry_unavailable`. Archive không chứa frame bị từ chối hay exception cụ thể. Fixture PTY tái hiện input echo chen vào kênh JSON, một khả năng phù hợp nhưng chưa thể quy kết chính xác cho lượt production. |
| Sửa runner | Tắt echo sau sudo và đóng stdin của collector. Bỏ qua dòng rỗng của PTY trong cùng deadline. Frame có nội dung sai, mẫu cũ/trùng, lỗi I/O, timeout hoặc mất kết nối vẫn fail-closed. Log ghi loại lỗi an toàn và tuổi mẫu gần nhất. |
| Cooldown và biên giờ | Giới hạn cooldown trong thời lượng hiện hành và cửa sổ đã duyệt. Sau gap, mẫu mới thiết lập baseline nhưng không được tính là mẫu tốt. Vẫn giữ so sánh OOM/restart và yêu cầu hai mẫu sạch tiếp theo. Runner kiểm lại cutoff ngay trước launch và sau khi giữ chỗ. `--wait-for-window` chờ cục bộ, kiểm lại thời gian sau mỗi lần thức dậy và từ chối nếu đã hết hạn. |

Ngưỡng production giữ nguyên. Archive nguyên gốc được giữ trong `artifacts/performance/runs/demo-safe-origin-result.tar.gz`, có SHA-256 và timeline đã lọc trong [artifact nghiệm thu](../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json). Archive thô nằm trong thư mục Git ignore.

### Lượt DEMO_SAFE Origin 22/12/2026 lúc 22:45 · PASS_RUNTIME

Run p7-20261222-2245-demo-safe-origin bắt đầu 22:45:37 UTC+7. WSL chạy một VU với đúng 15 GET danh mục ở khoảng 1 req/s trên release 9a02cd7. Avg/P95/P99 lần lượt 83,30/122,26/153,34 ms. Bốn mẫu trong tải ghi CPU host trung bình 13,17%, đỉnh mẫu 14,75% và MemAvailable thấp nhất 1.261,75 MiB. Hai mẫu preflight và hai mẫu cooldown khỏe, delta OOM/restart 0. Lượt PASS cung cấp mốc đọc trong 15 giây. [CSV và phân tích](reports/PART7_PERFORMANCE_REPORT.md) · [Nguồn và checksum](reports/PART7_PERFORMANCE_REPORT.md#nguồn-demo_safe-2245)

### Đóng phạm vi production

Cửa sổ 19:40–19:45 ngày 22/12/2026 đã hủy. Cửa sổ 19:55–20:00 đã dùng cho lượt ABORTED và hết hạn. Slot 22:30–22:35 đã hủy. Slot 22:45–23:00 đã dùng cho lượt DEMO_SAFE PASS. Giữ ledger, manifest, script và archive gốc theo từng phiên. Phiên 14:30 ngày 23/12 hoàn thành cả bốn stage danh mục tại Origin. Smoke E2E và production Stress vẫn NOT_RUN. [Kho kế hoạch lịch sử](../artifacts/performance/README.md#kho-ngoài-repository)

Việc tích hợp qua PR sau này cần review lại diff với `origin/main`, CI và điều kiện triển khai trước khi đề nghị merge. Workflow có thể deploy khi chạy trên `main` với sự kiện được phép và `DEPLOY_ENABLED=true`. [Roadmap tích hợp](BAN_GIAO_SNEAKERSTORE.md#5-bàn-giao-phần-5-và-phần-7)
