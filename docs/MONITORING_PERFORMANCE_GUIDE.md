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
| VPS production dùng chung Lab5/Lab6 | Người dùng → Cloudflare Tunnel → Nginx → Next.js / Express–Prisma → PostgreSQL. Timer SneakerStore → Docker/cgroup v2, probe loopback và log gateway → Node Exporter Textfile → Prometheus → Grafana. | Node Exporter dùng chung xuất metric host và Shop. Kết quả performance production và Cloudflare E2E chưa đo. |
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

Mở **Dashboards → SneakerStore Observability → SneakerStore · Shop Telemetry**, UID `sneakerstore-shop-telemetry`. Chọn **Last 1 hour**, refresh **30s**, job `linux-server` và instance `127.0.0.1:9100`. Xem **Trạng thái Collector** và **Tuổi mẫu collector** trước khi đọc tình trạng Shop. Khi target lỗi, textfile scrape lỗi hoặc mẫu từ 90 giây trở lên, panel health mất dữ liệu và panel Collector báo quá hạn. Network và I/O hiển thị theo nguồn kernel hỗ trợ. Mở hàng **Nginx HTTP Traffic & Performance** để đọc các metric từ log gateway. [JSON Shop Dashboard](../infra/zhost/monitoring/sneakerstore-shop-dashboard.json)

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

Collector tự động chạy qua `sneakerstore-shop-collector.timer`. Chu kỳ ban đầu 30 giây, service timeout 12 giây, có khóa chống chồng lượt. Docker cung cấp inventory, restart count và health. Cgroup v2 cung cấp CPU, RAM, throttling, I/O và OOM. Probe chỉ gọi origin loopback. Publisher kiểm tra tên, nhãn, giá trị, series trùng và ghi atomically vào `/var/lib/sneakerstore-monitoring/textfile/sneakerstore.prom`. Mẫu cũ giữ nguyên khi lỗi thu thập hoặc ghi. Metric tùy nguồn bị lược bỏ khi thiếu. Các counter tài nguyên được phân biệt theo vòng đời container hoặc slice để phép tính rate tránh trộn các lần khởi tạo.

Kiểm tra trực tiếp trên VPS với quyền đã cấp.

```sh
systemctl is-enabled sneakerstore-shop-collector.timer
systemctl list-timers sneakerstore-shop-collector.timer --no-pager
systemctl show sneakerstore-shop-collector.service -p Result -p CPUUsageNSec -p MemoryPeak
journalctl -u sneakerstore-shop-collector.service --since '20 minutes ago' --no-pager
```

Trong Prometheus, kiểm tra `node_textfile_scrape_error{job="linux-server"}` bằng 0, `node_textfile_mtime_seconds{file=~".*/sneakerstore[.]prom"}` có một series và `time() - sneakerstore_sample_unixtime{job="linux-server"}` thấp hơn 90. So sánh qua ít nhất hai lần scrape cách nhau 30 giây. Tại thời điểm trước tích hợp, cờ thư mục textfile vắng mặt và Prometheus trả 0 series Shop. Thay đổi dùng chung đã duyệt thêm đúng cờ `--collector.textfile.directory=/host/var/lib/sneakerstore-monitoring/textfile` qua mount `/host` sẵn có và recreate riêng Node Exporter.

Service dùng root để đọc Docker socket hiện có, giới hạn capability, chỉ cho IP loopback, chỉ mở quyền ghi cho thư mục collector và giới hạn tốc độ ghi journal theo unit. Image và socket Docker hiện có được tái sử dụng. Installer từ chối ghi đè cài đặt cũ và tự hoàn tác nếu bước cài lỗi. Để rollback collector, chạy `bash infra/zhost/monitoring/install-shop-collector.sh rollback` trên VPS bằng root. Lệnh dừng unit rồi chuyển các file riêng vào thư mục backup. Để rollback Node Exporter khi được quản trị Lab duyệt, khôi phục `docker-compose.yml` từ `/var/backups/sneakerstore-lab6.oQwue5RB/`, chạy `docker compose config --quiet` rồi `docker compose up -d --no-deps --pull never node-exporter` từ thư mục Compose Lab6. [Installer](../infra/zhost/monitoring/install-shop-collector.sh) · [Unit timer](../infra/zhost/systemd/sneakerstore-shop-collector.timer)

Chạy Collector phân tích lịch sử từ repo trên máy local. Khoảng cách mẫu là 5 giây. Ctrl+C khi đủ mẫu; file NDJSON nằm trên máy local. Dùng `--check-telemetry` khi chỉ cần hai mẫu mới và kiểm tra timer/probe qua SSH.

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

### Ngưỡng Safety Controller và Resource Guard

| Tín hiệu VPS | Cảnh báo | Điều kiện dừng |
|---|---:|---|
| CPU host hoặc CPU PSI some | Trên 75% | Trên 90% liên tục 30 giây |
| MemAvailable | Dưới 500 MiB | Dưới 400 MiB; hoặc dưới 734 MiB cùng memory PSI full từ 10% |
| RAM slice | Trên 80% | Trên 90% |
| Dung lượng trống root hoặc Docker root | Dưới 4.720 MiB | Dưới 1.536 MiB |
| Health và telemetry | Một mẫu health lỗi | Hai mẫu health lỗi liên tiếp; mẫu cũ từ 10 giây, guard latch, OOM hoặc container thay đổi |

Bảng trên là chính sách Safety Controller. Resource Guard dừng Shop khi MemAvailable dưới 367 MiB hoặc khi memory PSI full avg10 từ 10% ở dưới 734 MiB. Các ngưỡng runner local nằm ở mục 4. [Ngưỡng Safety Controller](../infra/zhost/monitoring/thresholds.json) · [Resource Guard](../infra/zhost/guard.sh)

### Grafana Alerting

Mở **Alerting → Alert rules → SneakerStore Observability → SneakerStore**. Cả 11 rule đang chạy, được Grafana đánh giá mỗi 30 giây và gửi trực tiếp tới **SneakerStore Telegram**. Mở từng rule để xem truy vấn, **Preview alert rule condition** và trạng thái **Normal**, **Pending** hoặc **Firing**. Sau khi điều kiện hồi phục, rule về **Normal** và Contact Point gửi **Resolved**. [Bộ sinh cấu hình rule](../infra/zhost/monitoring/grafana_rules.py)

| Mức | Điều kiện |
|---|---|
| Warning | CPU host trên 75% trong 5 phút. RAM khả dụng dưới 500 MiB hoặc đĩa trống dưới 4.720 MiB trong 1 phút. RAM container trên 80% giới hạn trong 1 phút. Container start hoặc restart mới trong cửa sổ 5 phút. |
| Critical | CPU host trên 90% trong 1 phút. RAM khả dụng dưới 400 MiB hoặc đĩa trống dưới 1.536 MiB trong 30 giây. Probe hoặc container lỗi liên tiếp dựa trên ít nhất hai lần publish. OOM kill mới của slice trong 5 phút. Collector mất dữ liệu, scrape lỗi hoặc mẫu từ 90 giây trở lên. |

Ngưỡng Grafana dùng để thông báo. Safety Controller và Resource Guard dùng cơ chế bảo vệ đã có, gồm CPU critical 30 giây của controller và các ngưỡng PSI trong bảng trên. HTTP 5xx vẫn chờ nguồn log có cửa sổ đầy đủ và ngưỡng đã được xác minh.

Để hoàn tác lần triển khai Grafana, xuất bản sao các tài nguyên SneakerStore hiện có rồi chỉ xóa group `SneakerStore` và dashboard UID `sneakerstore-shop-telemetry` trong thư mục **SneakerStore Observability**. Giữ nguyên Host Dashboard và policy chung.

Để dừng riêng việc đánh giá và gửi alert SneakerStore, tạm dừng 11 rule trong group **SneakerStore**. Khôi phục cấu hình trước lúc bật bằng bản sao đã lưu nếu cần hoàn tác cả routing.

### Kết nối Telegram

1. Chủ hệ thống tạo hoặc chọn bot Telegram và xác nhận chat nhận cảnh báo. Lấy bot token qua BotFather và Chat ID của chat đã duyệt theo tài liệu Grafana. Lưu và nhập thông tin trong kênh quản trị được cấp quyền. [Tài liệu Telegram của Grafana](https://grafana.com/docs/grafana/latest/alerting/configure-notifications/manage-contact-points/integrations/configure-telegram/)
2. Qua tunnel, vào **Alerting → Notification configuration → Contact points**. Thêm contact point **SneakerStore Telegram**, chọn **Telegram**, nhập **BOT API Token** và **Chat ID** trực tiếp trong Grafana. Giữ thông báo phục hồi được bật. Sau khi chủ hệ thống duyệt gửi thử, dùng **Test** và xác nhận tin đến đúng chat. [Tài liệu Contact Points](https://grafana.com/docs/grafana/latest/alerting/configure-notifications/manage-contact-points/)
3. Với các rule trong group **SneakerStore**, kiểm tra gửi trực tiếp đến **SneakerStore Telegram** trong **Configure notifications**. Cấu hình đang dùng nhóm theo `alertname` và `grafana_folder`, group wait 30 giây, group interval 5 phút và repeat interval 4 giờ. Khi thay receiver, lưu routing riêng của group trước khi bật lại rule. Kiểm tra cả thông báo phục hồi với alert thử đã duyệt. [Tài liệu routing và grouping](https://grafana.com/docs/grafana/latest/alerting/fundamentals/notifications/group-alert-notifications/)
4. Nếu nhóm đã có SMTP hoạt động và người nhận được duyệt, có thể dùng **Email** làm contact point riêng và thực hiện cùng quy trình xác nhận gửi và phục hồi.


### Nginx live log monitoring

Gateway SneakerStore gửi access log JSON vào stdout và error log mức warn trở lên vào stderr. VPS dùng Docker driver `local`, với rotation tối đa 8 MiB mỗi file và 3 file. Timer `sneakerstore-nginx-collector.timer` đọc tăng dần qua Docker Logs API mỗi 30 giây. Collector kiểm tra lại timestamp cuối để bỏ phần trùng, phát hiện mất anchor và nhận biết khi gateway bị thay container. Nếu restart cùng container và Docker còn giữ anchor, collector tiếp tục đúng vị trí. Checkpoint và số liệu được ghi cùng lúc bằng thao tác rename atomically trong `sneakerstore_nginx.prom`. Lỗi transport hoặc frame làm giữ nguyên file cũ. Log bị thiếu hoặc lỗi parser làm gián đoạn cửa sổ hợp lệ cho các chỉ số traffic. [Publisher](../infra/zhost/monitoring/publish_nginx.py) · [Docker Logs API](https://docs.docker.com/reference/cli/docker/container/logs/)

Collector giữ tối đa 256 bản ghi mỗi lượt, giới hạn kích thước đọc và checkpoint, khóa chạy chồng, timeout 12 giây và giới hạn bộ nhớ systemd 32 MiB. Log thô không đi vào journal của collector hoặc metric. Route được gộp vào nhóm cố định. Tầng này quan sát những request được gateway ghi access log. Các health endpoint đã tắt access log, còn request bị Cloudflare chặn trước gateway thuộc phạm vi E2E.

Trong **Nginx HTTP Traffic & Performance**, kiểm tra **Tuổi mẫu Nginx collector** dưới 90 giây, **Parser và tính toàn vẹn log** và `node_textfile_scrape_error`. Các truy vấn rate dùng cửa sổ log đầy đủ 5 phút. Nếu đã thu thập đủ cửa sổ nhưng không có request, RPS và số status bằng 0, còn latency và tỷ lệ không có mẫu hiển thị trống. P95/P99 được ước lượng từ histogram. Upstream đo từng attempt để phản ánh cả retry. Cache hit ratio là HIT chia cho tổng cache outcome có ghi nhận, trừ BYPASS. Traffic bytes tính response body từ `body_bytes_sent`. [Dashboard JSON](../infra/zhost/monitoring/sneakerstore-shop-dashboard.json) · [Histogram Prometheus](https://prometheus.io/docs/practices/histograms/)

| Alert Nginx | Điều kiện |
|---|---|
| HTTP 5xx Error Rate High | Trên 2%, ít nhất 30 request và 3 lỗi 5xx trong 5 phút. Pending 2 phút. |
| Request Latency High | P95 request trên 1 giây và ít nhất 30 request trong 5 phút. Pending 3 phút. |
| Log Collector Stale | Thiếu timestamp, mẫu từ 90 giây trở lên hoặc target/textfile scrape lỗi. |

Group **SneakerStore Nginx** đánh giá mỗi 30 giây và gửi trực tiếp tới **SneakerStore Telegram**. Ngưỡng 1 giây là ngưỡng vận hành ban đầu. Cảnh báo **Rate Limit Anomaly** chờ số liệu nền đủ để đặt ngưỡng. [Truy vấn và rule generator](../infra/zhost/monitoring/nginx_grafana.py)

Kiểm tra và đọc tổng hợp trên VPS.

```sh
systemctl is-enabled sneakerstore-nginx-collector.timer
systemctl list-timers sneakerstore-nginx-collector.timer --no-pager
journalctl -u sneakerstore-nginx-collector.service --since '20 minutes ago' --no-pager
```

Khi cần rollback, tạm dừng hoặc gỡ riêng group **SneakerStore Nginx** để tránh báo stale do thao tác rollback. Khôi phục bản sao Shop Dashboard trước khi thêm hàng Nginx, rồi chạy `bash infra/zhost/monitoring/install-nginx-collector.sh rollback` trên VPS bằng quyền đã cấp. Script dừng timer và lưu lại file, unit và code riêng Nginx trong thư mục backup. [Installer](../infra/zhost/monitoring/install-nginx-collector.sh)

### Kiểm thử production có phê duyệt

Ghi phê duyệt với target, thời gian bắt đầu/kết thúc có múi giờ, release, phạm vi, các profile, ngân sách request và ngưỡng dừng. `VPS_ORIGIN_PERFORMANCE` chạy k6 từ Mac qua chính tunnel của Safety Controller, bind `127.0.0.1:18189` và forward tới gateway loopback. `PRODUCTION_E2E_PERFORMANCE` dùng HTTPS qua Cloudflare. Manifest dành cho production dùng `task: TASK-VPS-READ`, `profile: prod-read` ở CLI và danh sách `stages` theo thứ tự được duyệt. [Safety Controller](../loadtest/safety-controller.py) · [Workload đọc](../loadtest/production-read.js)

#### DEMO_SAFE

Sau khi chủ VPS duyệt target và khung giờ, tạo manifest mới từ terminal Mac. Runner hỏi giờ bắt đầu, giờ kết thúc và release. Nhập thời gian ISO 8601 kèm múi giờ, theo dạng `YYYY-MM-DDTHH:MM:SS+07:00`. Nếu release là tag thay vì SHA Git 40 ký tự, truyền thêm `--release-commit` với SHA đã đối chiếu. Manifest được tạo với quyền 0600 và từ chối ghi đè.

```sh
printf 'SSH alias hoặc đích được cấp: '
IFS= read -r PROD_SSH
DEMO_DIR="$(mktemp -d)"
DEMO_APPROVAL="$DEMO_DIR/approval.json"
python3 loadtest/safety-controller.py --ssh "$PROD_SSH" --ssh-port 8686 \
  --prepare-production "$DEMO_APPROVAL" --plan demo-safe \
  --measurement-scope VPS_ORIGIN_PERFORMANCE
```

Trong khung giờ đã duyệt, dùng cùng terminal để chạy demo. Safety Controller hiển thị scope, target, khung giờ và ngân sách rồi yêu cầu gõ đúng Run ID. **DEMO_SAFE** chạy một VU trong tối đa 15 giây, tối đa 1 GET đọc danh mục mỗi giây và 15 request cho cả lượt. Runner kiểm tra release, rate limiter và health Shop/Lab qua SSH trước khi k6 bắt đầu.

```sh
DEMO_RUN_ID="demo-$(date -u +%Y%m%d-%H%M%S)"
python3 loadtest/safety-controller.py --ssh "$PROD_SSH" --ssh-port 8686 \
  --approval "$DEMO_APPROVAL" --profile prod-read --stage demo-safe \
  --run-id "$DEMO_RUN_ID" --vus 1 --rps 1 --duration 15
```

Với demo E2E, tạo một manifest riêng cho `PRODUCTION_E2E_PERFORMANCE` sau khi được duyệt phạm vi đó. Với lần demo tiếp theo, tạo manifest và Run ID mới sau khi xác nhận khung giờ mới. Kết quả nằm trong `artifacts/performance/runs/<RUN_ID>/`. Một lượt demo chỉ xác nhận tuyến đọc đã chạy trong ngân sách demo.

#### Các mức tải có kiểm soát

Dùng `--plan benchmark` khi tạo manifest mới cho khung giờ đã duyệt chạy đủ các stage dưới đây. Mỗi stage yêu cầu xác nhận Run ID trên terminal.

| Stage | RPS tối đa | Thời lượng | Trần request |
|---|---:|---:|---:|
| smoke | 1 | 30 giây | 30 |
| baseline | 2 | 60 giây | 120 |
| low | 3 | 60 giây | 180 |
| controlled | 5 | 60 giây | 300 |

Chạy theo thứ tự trong cùng một thư mục output và dùng cùng một manifest cho mỗi phạm vi. Một iteration thực hiện một GET đọc danh mục, tắt redirect, không tải tài nguyên phụ và dừng khi response ngoài dự kiến. Safety Controller yêu cầu hai mẫu VPS thông suốt và kiểm tra đủ probe Shop/Lab trước khi khởi động k6. Các cảnh báo tài nguyên, lỗi health, restart, OOM, guard latch, stale telemetry, HTTP 429/5xx, lỗi kết nối và Cloudflare block/challenge kết thúc lượt. Dùng Ctrl+C để dừng thủ công. Chỉ sang stage kế tiếp khi lượt trước hoàn tất và cooldown có hai mẫu đạt. Số request, thời gian và các điều kiện thực tế nằm trong manifest và summary từng Run ID.

| Phạm vi | Đại diện workload | Cách đọc kết quả |
|---|---|---|
| Docker Local Staging ARM64 | k6 và gateway loopback, quota local, dữ liệu fixture | Dùng kết quả P7 cho browse, login và nghiệp vụ ghi fixture. |
| VPS Origin | k6 từ Mac tới gateway VPS qua SSH | Gồm đường truyền riêng SSH và xử lý origin. |
| Cloudflare E2E | k6 từ Mac bằng HTTPS qua Cloudflare | Gồm mạng, TLS, cache và policy Cloudflare. Block/challenge là kết quả phạm vi truy cập, không phải latency ứng dụng. |

Mức cao nhất đã thử thành công chỉ đại diện cho profile, thời điểm và ngân sách được phê duyệt.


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
| Shop Dashboard thiếu dữ liệu | Kiểm tra đúng job/instance, trạng thái timer, journal, `node_textfile_scrape_error` và tuổi mẫu. Nếu Node Exporter còn up nhưng không có mtime, kiểm tra đường dẫn trong container và quyền đọc file. |
| Alert chưa đánh giá hoặc chưa gửi | Kiểm tra **Paused**, Preview của từng rule và Contact Point trực tiếp trong group SneakerStore. Xem **Alert activity** sau khi test được duyệt. |
| Rate Limiting trả 429 | Với bài Rate Limiting, kiểm tầng trả 429 và counter 5xx riêng. Với Browse/Login, đọc `Retry-After` nếu có, giảm pacing/VU và chờ cửa sổ limiter. |
| Safety Controller tự dừng | Đọc `stop_reason`, `telemetry.ndjson` và cgroup/health trước-sau. Khắc phục trong đúng project, kiểm phục hồi rồi thử lại bằng ID mới và tải bằng hoặc thấp hơn. |
| Fixture chưa cleanup | Kiểm tra run ID, đơn test, trạng thái hủy, stock và cart. Đối chiếu chủ sở hữu trước khi xử lý qua API. Dùng cleanup ở mục 3 và kiểm lại stock 25, cart 0, order 0. |

## 8. Trạng thái bàn giao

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

Đo overhead Grafana theo hai pha ba phút. Pha đầu giữ scrape bình thường. Pha sau chạy một lượt dashboard và preview query/expression của 11 rule mỗi 30 giây. So với pha đầu, Prometheus tăng 17,10 MiB bộ nhớ cgroup đỉnh và Grafana tăng 0,01 MiB. MemAvailable thấp nhất 915,84 MiB trong pha preview. Grafana có lần chạm trần bộ nhớ cgroup đã cấu hình và bộ đếm OOM bằng 0. Các số đo này áp dụng cho truy vấn và chạy preview khi scheduler SneakerStore đang paused. [Overhead collector và baseline textfile](../artifacts/performance/evidence/collector-overhead-2026-12-20.json) · [Overhead query Grafana](../artifacts/performance/evidence/grafana-overhead-2026-12-20.json)

Alert thử `SneakerStore TEST Telegram 165535` dùng biểu thức thời gian tự hết hạn trong một group riêng. Điều kiện thử độc lập với metric, sức tải và trạng thái production. Ngày 20/12/2026, giờ Việt Nam, scheduler ghi Firing lúc 23:57:10 và quay về Normal lúc 23:59:10. Contact Point ghi gửi thành công lúc 23:57:15 và 23:59:15. Chủ hệ thống xác nhận đã nhận cả hai tin trong Telegram. Group thử đã được dọn sau khi kiểm chứng.

Đo scheduler thật qua hai cửa sổ 180 giây với cùng tiến trình monitoring. Cửa sổ trước khi bật kéo dài từ 23:52:09 đến 23:55:09 ngày 20/12/2026. Cửa sổ sau khi dọn group thử kéo dài từ 23:59:37 ngày 20/12 đến 00:02:37 ngày 21/12, đều theo giờ Việt Nam. CPU tính từ delta `cpu.stat`. Đỉnh bộ nhớ là giá trị cao nhất của `memory.current` trong bảy mẫu mỗi cửa sổ.

| Thành phần | CPU trung bình trước → sau (% một vCPU) | Bộ nhớ cgroup đỉnh trước → sau (MiB) |
|---|---:|---:|
| Node Exporter | 0,35 → 0,31 | 17,32 → 17,18 |
| Prometheus | 0,58 → 1,02 | 138,33 → 183,98 |
| Grafana | 2,04 → 2,49 | 255,95 → 255,89 |

Trong cửa sổ scheduler thật, MemAvailable thấp nhất là 899,37 MiB và CPU PSI some avg10 cao nhất là 11,03%. Ba container monitoring có 0 OOM và 0 OOM kill mới. Prometheus có bộ nhớ cgroup đỉnh tăng 45,65 MiB giữa hai cửa sổ. Chênh lệch phản ánh tổng hoạt động quan sát được của các tiến trình trong thời gian đo, gồm cả tải nền.

**FULL_MONITORING_INTEGRATION_PASS** · Kiểm tra cuối lúc 00:03 ngày 21/12/2026 xác nhận 11 rule có lần đánh giá gần nhất thành công và đang Normal. Cả 16 truy vấn Shop trả dữ liệu, target scrape ở trạng thái up, textfile scrape error bằng 0 và timer active/enabled. Bằng chứng giai đoạn triển khai gồm [truy vấn Prometheus và snapshot health](../artifacts/performance/evidence/live-monitoring-2026-12-20.json) và [xác nhận dashboard và rule Grafana](../artifacts/performance/evidence/grafana-shop-live-2026-12-20.json). Tài liệu triển khai và bảo mật Phần 2/3 vẫn theo [bàn giao release](p5/BAN_GIAO_RELEASE_P2_P3.md). Khi trình chiếu, giữ timestamp và che credential, cookie/token, địa chỉ quản trị cùng dữ liệu nhận diện.

### Nghiệm thu Nginx và runner production

| Gate | Kết quả |
|---|---|
| NGINX_LOG_COLLECTOR | **PASS** · Timer 30 giây active/enabled. Hai parser cùng đếm 40 access log thật trong mẫu đối chiếu. Fixture Docker `local` thực hiện rotation và restart, phát hiện mất anchor và bỏ bản ghi đọc trùng. |
| NGINX_METRICS_LIVE | **PASS** · Một GET xác minh route trả 200 và được đếm một lần. Prometheus ghi nhận tám lần đổi timestamp trong cửa sổ năm phút, textfile scrape error, parser error và log gap đều bằng 0. |
| GRAFANA_NGINX_PANELS | **PASS** · Cả 18 truy vấn trong 12 panel trả series ở cửa sổ có probe. Cửa sổ yên tĩnh trả RPS bằng 0 và để trống tỷ lệ, percentile khi thiếu quan sát. |
| NGINX_ALERTING | **PASS** · Ba rule Nginx được đánh giá thành công và có routing trực tiếp tới SneakerStore Telegram. Fixture Prometheus kiểm chứng Firing, Resolved và cổng lưu lượng thấp. Rate Limit Anomaly chờ thêm dữ liệu nền. |
| MONITORING_OVERHEAD | **PASS** · Nginx collector publish 34 lần trong 17 phút 02 giây, CPU trung bình 1,72% của một vCPU, RSS đỉnh 23,50 MiB, journal không ghi lỗi. |
| VPS_PRODUCTION_SMOKE | **CHƯA CHẠY** · Chờ khung giờ được xác nhận và xác nhận lần chạy. |
| VPS_CONTROLLED_LOAD | **CHƯA CHẠY** · Chờ Smoke đạt và cooldown được xác minh. |
| CLOUDFLARE_E2E | **CHƯA CHẠY** · Chưa có phép đo k6 qua Cloudflare trong đợt này. |
| SAFETY_CONTROLLER | **PASS cho fixture và preflight** · Preflight SSH chỉ đọc đạt sau khi CPU hạ. Mock DEMO_SAFE hoàn thành đúng 15 GET và dừng sau request đầu tiên khi gặp 429. Runner từ chối bắt đầu nếu terminal không xác nhận Run ID. |
| EXISTING_SERVICE_REGRESSION | **PASS** · Bốn probe Shop trả 200, unit và target Lab kiểm tra hoạt động. 11 rule cũ, Host Dashboard và policy chung so khớp bản sao trước triển khai. |
| DOCUMENTATION_UPDATE | **PASS** · Hướng dẫn này mô tả pipeline, rollback, DEMO_SAFE và khung giờ nhập mới. |

Trong cùng cửa sổ journal, Shop collector dùng trung bình 1,77% CPU và RSS đỉnh 23,88 MiB. So sánh bộ đếm `cpu.stat` của cùng ba tiến trình monitoring qua 8 giờ 25 phút cho CPU trung bình 0,32% ở Node Exporter, 0,90% ở Prometheus và 2,42% ở Grafana, tính theo một vCPU. Không có OOM mới ở ba tiến trình trong khoảng này. Bộ nhớ cgroup lấy từ các snapshot có sẵn. Mẫu bộ nhớ có gián đoạn, còn chênh lệch CPU qua các cửa sổ chịu ảnh hưởng của tải nền. Bằng chứng gồm số đo gốc, truy vấn, trạng thái rule, snapshot health và phạm vi kiểm thử. [Bằng chứng Nginx live](../artifacts/performance/evidence/nginx-live-2026-12-21.json)
