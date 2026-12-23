# SneakerStore · Phần 5 Monitoring và tối ưu tài nguyên

**Cập nhật hồ sơ ngày 23/12/2026.** Các kết quả runtime dưới đây giữ mốc release của bằng chứng. Phạm vi thiếu cần đối chiếu bằng WSL và audit chỉ đọc.

## Mục tiêu và kiến trúc

Triển khai giám sát tài nguyên và hành vi HTTP trên VPS dùng chung, giữ chi phí thu thập thấp, đồng thời đo hiệu năng có kiểm soát và đủ bằng chứng để truy lại từng lượt.

| Thành phần | Triển khai sau reset |
|---|---|
| VPS Linux | Gói 1 vCPU, 2 GB RAM, 20 GB SSD. Docker 29.10.2, cgroup v2 và systemd. Gateway Nginx 1.30.6 phục vụ Next.js và Express/API. PostgreSQL 17.12 nằm trong stack Shop. |
| Thu thập trên VPS | Shop Collector và Nginx Collector dùng hai timer systemd riêng, chu kỳ 30 giây. Ghi file `.prom` nguyên tử vào `/var/lib/prometheus/node-exporter/`. Node Exporter 1.7.0 xuất host metrics và textfile trên cổng 9100 qua Tailscale. Nginx Collector đọc access log JSON từ Docker logging driver `local`. |
| Monitoring Windows | Prometheus :9090 scrape job `linux-vps`. Grafana :3000 dùng datasource Prometheus cho Host Monitoring, Shop Telemetry và alert Telegram. Uptime Kuma chạy Docker :13001, hai monitor Website Public và Backend Health, có thông báo Telegram riêng. |
| Kiểm tra xuyên máy | WSL mirrored networking truy cập các endpoint Windows. Safety Controller ghép health Windows với telemetry tài nguyên và release qua SSH/sudo tương tác. DEMO_SAFE lịch sử đi tuyến SSH tunnel tới gateway Origin. |

Hai collector và Windows được nghiệm thu buổi sáng trên `a26f7cb`. Snapshot sau đó xác nhận timer active và dữ liệu tươi khi frontend/backend đã lên `9a02cd7`. Audit hiệu lực, preflight tích hợp và DEMO_SAFE buổi tối gắn với `9a02cd7e089b53254eb1aaf8bc184ef3f45e0f73`. Số đo trước reset và local nằm ở cửa sổ khác. [Artifact phục hồi và audit](../../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json)

### Cấu hình tối ưu đã rà soát

- Slice ứng dụng có giới hạn CPU 85% của một core, RAM tối đa 624 MiB và không cấp swap cho slice. Nginx dùng microcache theo route, tách cache công khai với request có session và phản hồi private, gzip mức 2 từ 1.024 byte và bản WebP cho đường dẫn ảnh áp dụng.
- PostgreSQL giới hạn 20 kết nối, `shared_buffers=40 MiB`, `work_mem=2 MiB`, tắt JIT và truy vấn song song theo cấu hình audit, ghi câu lệnh chậm từ 500 ms. Docker `local` đặt giới hạn 8 MiB × 3 file cho gateway và 3 MiB × 2 file cho backend, frontend và PostgreSQL theo audit cài đặt. Timer logrotate active tại thời điểm audit.
- Chứng cứ fixture bao gồm MISS/HIT, private no-store, gzip/Vary, WebP immutable và xoay log. Kết quả DEMO_SAFE dưới đây có cache HIT/MISS ở Origin trên một route. Hiệu năng WebP, cache ở edge và vòng xoay tự nhiên trên VPS còn thiếu số đo. [Runbook tối ưu](../MONITORING_PERFORMANCE_GUIDE.md#kiểm-tra-tối-ưu-sau-reset)

## Audit chỉ đọc ngày 23/12 trên `9a02cd7`

Origin trả HTTP 200 cho gateway, frontend, backend và readiness PostgreSQL. Backend báo limiter bật. Node Exporter cung cấp hai snapshot cách 32 giây. Tuổi mẫu Shop/Nginx khoảng 12–13 giây và textfile scrape error 0. Cả năm probe Shop đạt. Bốn container gateway, frontend, backend và PostgreSQL healthy. Cloudflared running và không khai báo Docker healthcheck. Restart/OOM quan sát bằng 0.

CPU host bận 11,54% theo chênh lệch CPU counter. RAM khả dụng từ 1.251,34 xuống 1.244,19 MiB, slice dùng 275,41 MiB ở mẫu cuối. Root/Docker còn 14.405 MiB và swap host bằng 0. Trong 32 giây, eth0 nhận 118.236 byte, gửi 151.569 byte. Đĩa đọc 8.192 byte, ghi 933.888 byte. Các delta này gồm hoạt động nền.

Nginx Collector ghi thêm 1 request HTTP 2xx giữa hai lần publish cách 31,128 giây, tương đương 0,032 req/s. Latency quan sát 160 ms thuộc một request. Số đếm parse error, gap, error log đã lọc và 429 đều bằng 0 ở mẫu cuối. Kiểm headers Origin trả gzip và Vary cho catalog, WebP trả `image/webp` cùng `public, max-age=31536000, immutable`. Cả hai probe đó ghi MISS. Lượt k6 trước đó có HIT theo route danh mục.

Logrotate timer active và service kết thúc thành công lúc 07:00:14 UTC+7. Journal hiển thị 11,4 MiB. Không thấy directive retention tường minh trong phần cấu hình đọc được. Chưa xác minh sự kiện Docker rotation tự nhiên hoặc nội dung logrotate state của Shop. Kiểm kê chỉ đọc ghi các service và timer đang chạy, cổng lắng nghe đã bỏ địa chỉ bind, cùng HAProxy, Apache2 và MySQL inactive ở 13:15 UTC+7. Chưa có đối chứng tài nguyên trước/sau dừng Lab trong cửa sổ này.

Bằng chứng WSL lúc 09:01–09:04 ngày 23/12 có 25 snapshot host trong Smoke và Baseline, gồm preflight, workload và cooldown. Cả 25 snapshot đều xác nhận health của Grafana, Prometheus, Node Exporter và Uptime Kuma. Kết quả này xác minh health trong cửa sổ sáng. Scheduler, từng rule và lifecycle notification cần dấu vết riêng. [Telemetry WSL](../../artifacts/performance/production/telemetry.csv)

Phiên SSH trên Mac thiếu quyền Docker socket và cần sudo tương tác. Audit trên WSL do người vận hành chạy để bổ sung cấu hình hiệu lực, metadata log, Grafana, Prometheus và Kuma. Lifecycle alert, retention toàn phần và tầng trả 429 vẫn cần bằng chứng. [Snapshot đã lọc](../../artifacts/performance/monitoring/vps-readonly-20261223.json)

## Audit WSL đã lọc lúc 13:33–13:34 UTC+7

Health Grafana, Prometheus, Node Exporter và Uptime Kuma đều đạt trước tải. Cả 11 snapshot host của Smoke 14:00 cũng ghi bốn health này đạt. Audit đặc quyền xác nhận gateway dùng Docker `local` 8 MiB × 3, backend/frontend/PostgreSQL dùng `local` 3 MiB × 2. Logrotate state có 0 mục khớp SneakerStore. Bộ lọc không trả metadata file log đã xoay hoặc retention journald đủ để xác nhận vòng xoay thực tế.

Nginx hiệu lực ghi 1 worker, 2.048 connections, giới hạn 8.192 FD, keepalive client 20 giây, proxy connect/read timeout mặc định 3/20 giây và gzip bật (level 2, tối thiểu 1.024 byte). Nginx ghi mã giới hạn 429, API 20 req/s/IP và auth 30 req/phút/IP. Backend xác nhận limiter bật và `API_RATE_LIMIT=240`. PostgreSQL ghi 20 connections, checkpoint 900 giây với completion target 0,9, log truy vấn chậm từ 500 ms, JIT tắt và parallel workers 0. Chưa đủ dữ liệu hiện hành cho pool, WAL và các thông số bộ nhớ bị thiếu trong bản lọc.

Audit có danh sách service và 30 tiến trình theo RSS. Dữ liệu đã xác minh checksum với tar.gz ở máy bàn giao. Ưu tiên trích lịch sử có sẵn cho scheduler, Firing/Resolved và Telegram/Kuma DOWN/UP. Nếu lịch sử thiếu, dùng rule tổng hợp cô lập đã duyệt, thay vì làm gián đoạn service. Đối với log, đối chiếu metadata segment qua hai mốc tự nhiên và policy journald/host logrotate với audit chỉ đọc. [Telemetry Smoke 14:00](../../artifacts/performance/production/telemetry.csv)

Lúc 14:16 UTC+7, từ Mac qua Tailscale, Grafana health trả HTTP 200 và database `ok`. Prometheus ready trả 200 và target `linux-vps` có `up=1`. Prometheus trả 0 alert rule và không có series ALERTS trong snapshot. Rule của Grafana thuộc scheduler riêng. Hai API rule Grafana trả 401 với phiên chưa xác thực. Cổng Kuma từ Mac từ chối kết nối. Bằng chứng loopback WSL trước đó vẫn ghi Kuma khỏe. Cần audit xác thực từ WSL để đối chiếu scheduler Grafana và lịch sử thông báo, cùng metadata Docker segment và journald retention từ VPS có quyền đọc.

Bổ sung phiên 14:30 ngày 23/12: cả **53 snapshot host** trong preflight, tải và cooldown của bốn stage có tám probe đều khỏe, gồm Grafana, Prometheus, Node Exporter và Kuma. Guard không latch, delta OOM và restart bằng 0 cho cả bốn lượt. Dữ liệu xác nhận health khi tải danh mục tăng đến 4 req/s. Bằng chứng riêng về scheduler từng rule, vòng đời thông báo, Docker rotation và retention vẫn cần bổ sung. [Telemetry chính thức](../../artifacts/performance/production/telemetry.csv)

Audit SSH chỉ đọc lúc **14:42–14:43 UTC+7** xác nhận backend vẫn là `9a02cd7` và limiter bật. Node Exporter ghi scrape error 0, Nginx collector ghi 1.954 request tích lũy, 0 HTTP 429, 0 parser error, 0 gap và 5 dòng error log đã lọc. Số dòng error log không phải số HTTP 5xx. Host logrotate có kết quả success lúc 07:00:14, journald active và báo 11,4 MiB. Journal nhìn thấy dưới tài khoản SSH chỉ gồm boot hiện hành. Phiên này thiếu sudo không tương tác, quyền Docker socket và quyền đọc logrotate state. Do đó chưa xác nhận rotation tự nhiên, retention hiệu lực hoặc nội dung 5 dòng error log. [Phạm vi thu thập để chốt](../PART7_PRODUCTION_TEST_PLAN.md#sáu-nhóm-còn-mở-và-điều-kiện-duyệt)

## Audit đặc quyền lúc 15:06 UTC+7

Logrotate timer active, lần gần nhất chạy lúc 07:00:13 và thoát thành công lúc 07:00:14 UTC+7. Logrotate state có 0 mục khớp SneakerStore. Journald có 2 file đang ghi và 14 file archive. Tổng kích thước logic là 160 MiB, còn `journalctl --disk-usage` báo 85,5 MiB dung lượng chiếm trên đĩa. Số file archive xác nhận journald đã xoay log. Audit chưa xác định được thời gian giữ log hiệu lực và chưa thu được metadata segment Docker trong lượt này.

Nginx trên release `9a02cd7` xác nhận TTL 10 giây cho phản hồi 200 của danh mục, bypass khi có session, gzip bật và limiter API 20 req/s/IP với mã từ chối 429. Backend bật limiter và `API_RATE_LIMIT=240`. Audit ghi inventory service và 30 tiến trình theo RSS. Mẫu SSH lúc 15:01 trước đó ghi root inode dùng 7%, textfile scrape error 0, Shop up và Nginx collector có 2.228 request tích lũy, 0 HTTP 429, 0 parser error, 0 gap cùng 7 dòng error log đã lọc. Dòng error log là bộ đếm riêng với HTTP 5xx. [Bằng chứng audit](../../artifacts/performance/monitoring/vps-readonly-20261223.json)

## Grafana scheduler lúc 15:19 UTC+7

Audit xác thực chỉ đọc trả HTTP 200 từ scheduler và API provisioning. Có **12 rule, 0 rule bị pause**. Cả 12 rule trả `state=inactive` và `health=error`. Health HTTP và Grafana database vẫn đã đạt trong các lần kiểm trước đó. Trạng thái đánh giá rule hiện hành đang lỗi, cần phân loại nguyên nhân trước khi kiểm thử Firing/Resolved và đối chiếu Telegram. [Kết quả audit đã lọc](../../artifacts/performance/monitoring/vps-readonly-20261223.json)

## Nghiệm thu Phần 5

**PASS_RUNTIME** là hành vi đã quan sát trên môi trường đang chạy trong cửa sổ ghi nhận. **PASS_CONFIG** là cấu hình hiệu lực đã kiểm tra. **PASS_LOCAL** áp dụng cho fixture. **PARTIAL** là đã có bằng chứng nhưng thiếu phần cần xác nhận. **NOT_TESTED** là chưa thực hiện phép thử đó. **NOT_RUN** dùng cho workload chưa chạy.

| Mã | Yêu cầu chính thức | Bằng chứng và phạm vi còn thiếu |
|---|---|---|
| REQ-5.1 | Node Exporter, Prometheus, Grafana, collector, cảnh báo và Kuma | **PARTIAL** · Host, Shop/Nginx collector, Windows scrape và tám rule bổ sung đã nghiệm thu runtime. Ghi 12 rule trong đợt Windows. Health cả bốn thành phần đạt lúc 13:33 và trong Smoke. Audit 15:19 xác nhận 12 rule đang bật, cả 12 có health error. Cần đối chiếu hai rule còn thiếu và lifecycle Kuma/TLS/Telegram. |
| REQ-5.2 | Access/error log, latency, request/status, cache, freshness và cảnh báo | **PARTIAL** · Parser/gap 0 ở cửa sổ verify, 53 truy vấn, 163 series theo người vận hành. Nginx 5xx/P95 còn thiếu traffic đủ điều kiện. Grafana cần khôi phục đánh giá rule và kiểm chứng Firing/Resolved cùng receipt. |
| REQ-5.3 | Cấu hình hiệu lực Nginx và PostgreSQL | **PARTIAL** · Audit lịch sử ghi directive, quota DB, tối đa 20 connection, 40 MiB shared buffers, 2 MiB work_mem. Audit WSL bổ sung worker/FD, timeout, giới hạn kết nối, checkpoint, JIT và log chậm. Pool, WAL và thông số bộ nhớ hiện hành vẫn thiếu. |
| REQ-5.4 | Cache, gzip, WebP, cache riêng tư và hiệu quả tải | **PARTIAL** · Fixture đạt, Origin có HIT/MISS, Window B có đối chứng trình duyệt lịch sử. Theo dõi riêng cache edge, byte và độ trễ trên release hiện hành. |
| REQ-5.5 | Driver, rotation và retention | **PARTIAL** · Audit WSL 13:34 xác nhận Docker local 8 MiB × 3 cho gateway, 3 MiB × 2 cho app/DB, logrotate timer active và fixture xoay log đạt. Journald có 14 file archive. Vòng xoay Docker và thời gian giữ log hiệu lực còn mở. |
| REQ-5.6 | Kiểm kê tiến trình, service, Lab và overhead | **PARTIAL** · Có audit stack, Node Exporter và overhead từng collector. Có inventory ngoài stack và snapshot ba Lab inactive. Còn thiếu đối chứng tài nguyên quanh thay đổi Lab và overhead toàn tuyến. |

[Ma trận và cách vận hành Windows](../MONITORING_PERFORMANCE_GUIDE.md#9-bàn-giao-tích-hợp-windows-cuối-đợt) · [Bằng chứng Verify, scheduler, freshness](../../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json)


[Thu thập chỉ đọc và điều kiện nghiệm thu](../PART7_PRODUCTION_TEST_PLAN.md#rà-soát-phần-5)
