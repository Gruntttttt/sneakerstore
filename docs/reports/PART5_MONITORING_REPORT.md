# SneakerStore · Phần 5 Monitoring và tối ưu tài nguyên

**Trạng thái bàn giao COMPLETED.**

**Kiểm toán ngày 23/12/2026 · 6/6 yêu cầu chính thức có bằng chứng runtime.** Hồ sơ mở rộng vẫn còn thiếu minh chứng về vòng đời cảnh báo, pool PostgreSQL và rotation thực tế của Docker.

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

Audit SSH chỉ đọc lúc **14:42–14:43 UTC+7** xác nhận backend vẫn là `9a02cd7` và limiter bật. Node Exporter ghi scrape error 0, Nginx collector ghi 1.954 request tích lũy, 0 HTTP 429, 0 parser error, 0 gap và 5 dòng error log đã lọc. Số dòng error log không phải số HTTP 5xx. Host logrotate có kết quả success lúc 07:00:14, journald active và báo 11,4 MiB. Journal nhìn thấy dưới tài khoản SSH chỉ gồm boot hiện hành. Phiên này thiếu sudo không tương tác, quyền Docker socket và quyền đọc logrotate state. Do đó chưa xác nhận rotation tự nhiên, retention hiệu lực hoặc nội dung 5 dòng error log. [Phạm vi thu thập để chốt](#việc-còn-mở-và-cách-nghiệm-thu)

## Audit đặc quyền lúc 15:06 UTC+7

Logrotate timer active, lần gần nhất chạy lúc 07:00:13 và thoát thành công lúc 07:00:14 UTC+7. Logrotate state có 0 mục khớp SneakerStore. Journald có 2 file đang ghi và 14 file archive. Tổng kích thước logic là 160 MiB, còn `journalctl --disk-usage` báo 85,5 MiB dung lượng chiếm trên đĩa. Số file archive xác nhận journald đã xoay log. Audit chưa xác định được thời gian giữ log hiệu lực và chưa thu được metadata segment Docker trong lượt này.

Nginx trên release `9a02cd7` xác nhận TTL 10 giây cho phản hồi 200 của danh mục, bypass khi có session, gzip bật và limiter API 20 req/s/IP với mã từ chối 429. Backend bật limiter và `API_RATE_LIMIT=240`. Audit ghi inventory service và 30 tiến trình theo RSS. Mẫu SSH lúc 15:01 trước đó ghi root inode dùng 7%, textfile scrape error 0, Shop up và Nginx collector có 2.228 request tích lũy, 0 HTTP 429, 0 parser error, 0 gap cùng 7 dòng error log đã lọc. Dòng error log là bộ đếm riêng với HTTP 5xx. [Bằng chứng audit](../../artifacts/performance/monitoring/vps-readonly-20261223.json)

## Grafana scheduler lúc 15:19 UTC+7

Audit xác thực chỉ đọc trả HTTP 200 từ scheduler và API provisioning. Có **12 rule, 0 rule bị pause**. Cả 12 rule trả `state=inactive` và `health=error`. Health HTTP và Grafana database vẫn đã đạt trong các lần kiểm trước đó. Đây là snapshot lịch sử. Audit 15:58 cho thấy scheduler đã đánh giá thành công trở lại. Các bằng chứng hiện có chưa xác định nguyên nhân của sự cố 15:19 hoặc HTTP 401 lúc 15:22. [Kết quả audit đã lọc](../../artifacts/performance/monitoring/vps-readonly-20261223.json)

Từ MacBook lúc 15:43 UTC+7, peer Tailscale báo Windows online, Grafana 13.4.0 trả health HTTP 200 và database `ok`. Prometheus trên cùng peer trả `up{job="linux-vps"}=1`, textfile scrape error bằng 0 và mẫu Shop/Nginx mới khoảng 40 giây. Cả tám biểu thức PromQL Shop/Nginx trong repository chạy trực tiếp trên Prometheus thành công. Hai truy vấn Nginx 5xx và latency trả vector rỗng trong cửa sổ quan sát. Cần đối chiếu UID và biểu thức thực tế qua Grafana để xác định lỗi scheduler. [Kết quả đối chiếu](../../artifacts/performance/monitoring/vps-readonly-20261223.json)

### Kiểm tra lại Grafana lúc 15:58 UTC+7

API `/api/user` qua MacBook trả 200. API datasource, provisioning, scheduler và contact point đều trả 200. Prometheus datasource báo OK, có một series `linux-vps` với giá trị up = 1. Cả **12/12 rule** đang bật, có `health=ok`, `state=inactive` và đều lấy được kết quả PromQL HTTP 200 qua cùng UID datasource. Bốn rule host định danh datasource ở trường ngoài của truy vấn. Tám rule Shop/Nginx cũng khai báo UID trong model. Chỉ hai truy vấn Nginx 5xx và P95 trả vector rỗng trong cửa sổ quan sát. [Audit xác thực đã lọc](../../artifacts/performance/monitoring/vps-readonly-20261223.json)

| Tầng xác minh | Bằng chứng |
|---|---|
| Rule đã cấu hình | 4 host (CPU, RAM, Disk, Node Exporter Down), 5 Shop (Memory High, Service Down, Restart, OOM, Collector Stale), 3 Nginx (5xx, latency, Collector Stale). Cả 12 định tuyến trực tiếp đến Telegram và bật gửi thông báo phục hồi. |
| Rule đánh giá thành công | 12/12 lúc 15:58. Lưu snapshot 12 lỗi lúc 15:19 để phản ánh sự cố lịch sử. |
| Rule chuyển trạng thái | Snapshot 15:58 chỉ xác minh `inactive`. Normal/Pending/Firing/Resolved của một vòng đời hoàn chỉnh chưa có chuỗi timestamp độc lập. |
| Telegram phát và người nhận nhận | Fixture Prometheus đã kiểm Firing/Resolved. Verify lịch sử có xác nhận của người vận hành về Firing/Resolved giả lập và Kuma Telegram Test. Chưa có receipt để khớp với các timestamp scheduler hoặc xác minh Kuma DOWN/UP. |

Danh mục 12 rule đã khớp cấu hình 4 host + 8 Shop/Nginx. Con số 14 rule trong ghi chú cũ không thuộc đề bài. [Verify lịch sử](../MONITORING_PERFORMANCE_GUIDE.md#kết-quả-đối-chiếu-bằng-chứng-ngày-2212)

## Ma trận nghiệm thu chính thức Phần 5

Nguyên văn sáu yêu cầu lấy từ đề bài do người dùng cung cấp trong phiên kiểm toán. Roadmap 59 task và ma trận lịch sử ngày 18/12 trong kho bàn giao được dùng để truy vết hồ sơ. Tên tệp gốc là `TASK_MONITORING_PERFORMANCE.md` và `reports/FINAL_ACCEPTANCE_MATRIX.md`. Các mục kỹ thuật mở rộng được đánh giá riêng.

| Mã yêu cầu | Yêu cầu chính thức | Công việc đã làm | Bằng chứng local | Bằng chứng VPS | Kết quả | Còn thiếu | File minh chứng |
|---|---|---|---|---|---|---|---|
| REQ-5.1 | Giám sát mức sử dụng CPU, RAM, dung lượng ổ đĩa, lưu lượng mạng và trạng thái hoạt động của các dịch vụ. | Thu thập host/Docker, dashboard, probe readiness và lịch sử metric. | Fixture collector và healthcheck. | Node Exporter, Prometheus, Grafana và Kuma hoạt động. Có CPU/RAM/đĩa/mạng, health 4 container và restart/OOM theo mẫu. | **PASS_RUNTIME** | Phần mở rộng gồm dẫn xuất biểu đồ Load Average và lịch sử sự cố Kuma nếu cần trình bày. | [Snapshot VPS](../../artifacts/performance/monitoring/vps-readonly-20261223.json) · [Telemetry](../../artifacts/performance/production/telemetry.csv) |
| REQ-5.2 | Theo dõi và phân tích nhật ký truy cập, nhật ký lỗi của Web Server để phát hiện sự cố và các hành vi truy cập bất thường. | Parse log Nginx JSON, phân nhóm status, RPS, cache, limiter, error và latency; phân tích sự cố 503 lịch sử. | Fixture parser, gap, cache, limiter và 429. | Collector đang đọc log; có số đếm request/error, phân loại HTTP và bằng chứng điều tra 503 trên VPS. | **PASS_RUNTIME** | Phần mở rộng gồm vòng đời Grafana/Telegram, phân tích riêng log backend/PG và đủ mẫu cửa sổ 5xx/P95. P50 hiện có trong k6, không xuất ở collector Nginx. | [Collector](../../infra/zhost/monitoring/nginx_stats.py) · [Sự cố 503](../p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md#57-sự-cố-và-ghi-chú-trong-lúc-đo) |
| REQ-5.3 | Tối ưu cấu hình Web Server và Database phù hợp với tài nguyên giới hạn của VPS (1 vCPU, 2 GB RAM, 20 GB SSD). | Nginx 1 worker, 2.048 connections, proxy/keepalive; PostgreSQL giới hạn bộ nhớ/kết nối, query chậm và quota riêng. | `nginx -t`, PostgreSQL fixture và kế hoạch lookup. | Audit hiệu lực Nginx và PostgreSQL. PostgreSQL có 20 kết nối, checkpoint 900 s, JIT tắt, truy vấn chậm từ 500 ms; bộ nhớ có snapshot lịch sử. Window A giảm CPU slice từ 3,667% xuống 2,067%. | **PASS_RUNTIME** | Phần mở rộng gồm xác minh pool/WAL và snapshot bộ nhớ hiện hành tại cùng mốc. Hạ tầng tạo secret trong Git khai báo pool ứng dụng 5 kết nối và pool timeout 10 giây. Các giá trị pool này chưa được đối chiếu trực tiếp trên VPS. | [PostgreSQL config](../../infra/postgres/postgresql.conf) · [Window A](../p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md#43-kết-quả-trên-vps) |
| REQ-5.4 | Sử dụng bộ nhớ đệm, nén dữ liệu và tối ưu hình ảnh sản phẩm nhằm giảm tải cho máy chủ và cải thiện tốc độ truy cập website. | Microcache công khai, bypass session, gzip và WebP responsive có hash. | Fixture private no-store, cache, gzip và WebP. | Origin ghi HIT/MISS, gzip/Vary, WebP immutable; Window B đo LCP trình duyệt production và dữ liệu ảnh. | **PASS_RUNTIME** | Phần mở rộng gồm đo lại edge trên release hiện hành nếu cần so sánh mới. | [Window B](../p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md#56-kết-quả-production-trước-và-sau-window-b) · [Probe Origin](../../artifacts/performance/monitoring/vps-readonly-20261223.json) |
| REQ-5.5 | Thiết lập cơ chế xoay vòng nhật ký (Log Rotation) để tránh tình trạng đầy ổ đĩa. | Docker `local` có giới hạn size/file, host logrotate timer, journald quản lý archive. | Fixture rotation và ghi tiếp sau khi xoay. | Config gateway 8 MiB × 3, backend/frontend/DB 3 MiB × 2; host timer chạy thành công; journald có 14 file archive. | **PASS_RUNTIME** | Phần mở rộng gồm dấu vết Docker xoay tự nhiên, ghi tiếp sau đó và thời hạn lưu journald hiệu lực. | [Compose](../../docker-compose.prod.yml) · [Audit log](../../artifacts/performance/monitoring/vps-readonly-20261223.json) |
| REQ-5.6 | Hạn chế các dịch vụ và tiến trình không cần thiết nhằm tiết kiệm tài nguyên hệ thống. | Chuyển Grafana/Prometheus/Kuma sang Windows; giảm healthcheck ngắn hạn và áp quota cgroup. | Fixture quota và đo chi phí healthcheck. | HAProxy/Apache/MySQL inactive trong inventory; cgroup có giới hạn/throttling. Window A giảm chi phí CPU healthcheck 95,4 xuống 47,9 giây CPU/giờ. | **PASS_RUNTIME** | Phần mở rộng gồm lượng hóa riêng tổng tài nguyên tiết kiệm do tách Monitoring và từng Lab. | [Inventory VPS](../../artifacts/performance/monitoring/vps-readonly-20261223.json) · [Đối chứng healthcheck](../p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md#43-kết-quả-trên-vps) |

**Tiến độ đề bài:** 6 yêu cầu, 6 hoàn thành, 0 một phần, 0 chưa thực hiện. **6 ÷ 6 = 100%**. Tỷ lệ này đánh giá sáu yêu cầu chính thức. Nó không bao hàm nghiệm thu lifecycle Telegram/Kuma, thời hạn retention chi tiết hoặc kiểm chứng Docker xoay thật.

## Việc còn mở và cách nghiệm thu

| Nhóm | Mục đích và điều kiện hiện tại | Cách làm và môi trường | Quyền | Ước lượng | Tiêu chí |
|---|---|---|---|---|---|
| A · Bắt buộc | Sáu yêu cầu chính thức đã có bằng chứng runtime. | Dùng hồ sơ hiện có khi bảo vệ. | — | 0 phiên kiểm thử mới | Dẫn đúng snapshot, môi trường và phạm vi. |
| B · Bằng chứng | Tập hợp receipt Telegram và lịch sử Kuma đã được người vận hành đề cập. | Đối chiếu log và receipt có sẵn trên Windows/WSL. | Đọc Grafana/Kuma và xem kênh Telegram. | 15–25 phút | Cùng rule/monitor, timestamp và trạng thái khớp. Ghi rõ kết quả do người vận hành xác nhận nếu thiếu receipt. |
| B · Bằng chứng | Đóng các khoảng trống audit PostgreSQL pool/WAL, Docker log và journald. | Audit đặc quyền chỉ đọc trên VPS. Đối chiếu archive segment với log mới sau lần xoay tự nhiên. | sudo tương tác và quyền đọc PostgreSQL. | 15–25 phút thao tác, cộng thời gian chờ nếu chưa có vòng xoay | Báo settings hiệu lực, thông số pool đã lọc, timestamps segment và cửa sổ lưu đã quan sát. |
| C · Nâng cao | Chứng minh lifecycle mới nếu lịch sử không đủ. | Rule synthetic cô lập trên Windows, theo dõi Normal → Pending → Firing → Resolved và hai receipt. | Cho phép tạo/xóa đúng rule thử và định tuyến đến kênh thử. | 15–30 phút | Tương quan bốn trạng thái và hai receipt, không gây sự cố website. |
| C · Nâng cao | Chi tiết hóa Load Average, lịch sử sự cố và overhead. | Trích series và dữ liệu lịch sử qua WSL, không đổi Lab. | Chỉ đọc Monitoring. | 20–30 phút | Có mốc, đơn vị, cửa sổ và giới hạn phép đo. |

Để nộp, giữ báo cáo này cùng snapshot Monitoring đã lọc, dashboard/rule nguồn, cấu hình collector/systemd/Compose và tài liệu Window A/B. Artifact thô và thông tin xác thực thuộc kho riêng. [Runbook](../MONITORING_PERFORMANCE_GUIDE.md) · [Phần 7](PART7_PERFORMANCE_REPORT.md)
