# SneakerStore · Tổng kết Phần 5 và Phần 7

**Chốt ngày 22/12/2026.** Phần 5 Monitoring và Phần 7 Performance Testing đều **COMPLETED_WITH_LIMITATIONS** trong phạm vi đồ án Điện toán đám mây. Bảng nghiệm thu bên dưới giữ trạng thái kỹ thuật của từng mục. Các lượt production còn lại đã đóng theo quyết định của người vận hành.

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

## Nghiệm thu Phần 5

**PASS_RUNTIME** là hành vi đã quan sát trên môi trường đang chạy trong cửa sổ ghi nhận. **PASS_CONFIG** là cấu hình hiệu lực đã kiểm tra. **PASS_LOCAL** áp dụng cho fixture. **PARTIAL** là đã có bằng chứng nhưng thiếu phần cần xác nhận. **NOT_TESTED** là chưa thực hiện phép thử đó. **NOT_RUN** dùng cho workload chưa chạy.

| Hạng mục | Trạng thái | Bằng chứng và giới hạn |
|---|---|---|
| Host monitoring, Prometheus, Node Exporter, Grafana | PASS_RUNTIME | Dashboard CPU, RAM, Disk, Network và host status do người vận hành xác nhận. Verify Windows có scrape Node Exporter với scrape error 0. Bốn rule CPU/RAM/Disk/Exporter Down giữ nguyên, `host_rules_unchanged=true`. |
| Shop Collector và Nginx Collector | PASS_RUNTIME | Mỗi collector đạt `runtime_pass` với ba chu kỳ liên tiếp. Shop CPU trung bình 0,461 giây/lượt, RSS đỉnh 24 MiB. Nginx 0,424 giây/lượt, RSS đỉnh 23,5 MiB. Đây là số đo trong cửa sổ lắp đặt. |
| Shop telemetry | PASS_RUNTIME | Textfile và truy vấn Windows xác nhận CPU/RAM theo container/slice, CPU throttling, health, restart, OOM, network, disk I/O và guard latch. Các bộ đếm và trạng thái phản ánh cửa sổ quan sát. Kích hoạt OOM/restart để thử trên VPS chưa thực hiện. |
| Nginx telemetry và Shop Dashboard | PASS_RUNTIME | Request count, HTTP status, latency histogram/P95/P99, cache, freshness và cross-check log ở dashboard hoặc series. Verify kiểm 53 truy vấn. Tuổi mẫu Shop 10,21 giây, Nginx 10,23 giây, parser/gap 0. Coverage 2.033,13 giây là cửa sổ log đủ liên tục tại thời điểm đo. Dashboard có dữ liệu và số đếm 163 series do người vận hành xác nhận. |
| Stage → Enable → Verify và tám rule bổ sung | PASS_RUNTIME | ZIP ghi cả ba bước đạt và tám scheduler `health=ok`, `state=inactive`, tổng 12 rule. Nginx 5xx/P95 có `LOW_TRAFFIC_OR_NO_OBSERVATIONS`. |
| Telegram Grafana và vòng đời alert thật | PARTIAL | Người vận hành xác nhận Firing/Resolved bằng rule giả lập. Vòng đời hai rule Nginx 5xx/P95 trên traffic thật chưa được kiểm thử đầy đủ. |
| Uptime Kuma | PARTIAL | Hai monitor HTTP 200 và Telegram Test theo người vận hành. DOWN/UP đợt mới **NOT_TESTED**. HTTP 200 theo snapshot và coverage log chưa đủ để tính uptime. |
| Cấu hình hiệu lực cache, gzip, WebP và log rotation | PASS_CONFIG | Đã audit directive và cấu hình logger. Hành vi tương ứng trên fixture **PASS_LOCAL**. Đo thực địa cache/WebP và vòng xoay tự nhiên trên VPS vẫn **PARTIAL**. |
| Kiểm kê tiến trình VPS | PARTIAL | Audit giới hạn trong stack Shop, các unit liên quan và Node Exporter. Kiểm kê ngoài project còn thiếu. |

[Ma trận và cách vận hành Windows](../MONITORING_PERFORMANCE_GUIDE.md#9-bàn-giao-tích-hợp-windows-cuối-đợt) · [Bằng chứng Verify, scheduler, freshness](../../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json)

## Phần 7 · Phương pháp và benchmark local lịch sử

Đo trên Docker Local Staging ARM64 của MacBook, Docker 28.0.1, VM 4 CPU và khoảng 3,83 GiB RAM. Stack giới hạn tổng cộng 1 CPU/560 MiB, lần lượt gateway 0,12 CPU/32 MiB, backend 0,30/224, frontend 0,38/160 và PostgreSQL 0,20/144. Gateway bind loopback `:18188`, dữ liệu synthetic `local-perf-v1`. Freeze ghi SHA `a8f08eebde99908231e0777739083ca86a82e71c` cùng hash cấu hình working tree và manifest. Các lượt khác dùng release/commit ghi riêng trong manifest từng lượt. Không có phép đo đối chứng cùng cấu hình trên VPS.

Bắt đầu bằng Smoke Browse, Login, Cart và Checkout, sau đó đo baseline đọc, tải theo mức, stress, spike, soak và kiểm hai limiter riêng. Cache baseline ở trạng thái warm-steady. Controller thu telemetry Docker, theo dõi lỗi, dừng và kiểm hồi phục. Đối chiếu status, cache và tầng trả 429 bằng log gateway, kiểm checkout COD trên fixture, kiểm tách danh tính/cart và cleanup về stock 25, cart 0, order 0. Đọc `rps` trong bảng là tham số pacing của profile, `req/s` là thông lượng k6 ghi được. Các mức 50 VU là giới hạn profile đọc trên fixture local. Nhiều mức chỉ có một lượt và chưa xác định điểm gãy hoặc độ bền ngoài cửa sổ đã đo. [Staging và phương pháp](../MONITORING_PERFORMANCE_GUIDE.md#3-docker-local-staging) · [Baseline lock](../../artifacts/performance/local/evidence/baseline-lock.json) · [Kiểm fixture](../../artifacts/performance/local/evidence/fixture-check.txt)

| Lượt | Profile | VU / rps / s | Kết quả | HTTP | P50 / P95 / P99 (ms) | req/s | Lỗi HTTP (%) | CPU đỉnh (% 1 core) / RAM đỉnh (MiB) |
|---|---|---|---|---:|---|---:|---:|---|
| base5-1 | load | 5 / 8 / 60 | FAIL | 0 | — / — / — | — | — | 14,03 / 172,41 |
| baseline-05-1 | load | 5 / 8 / 60 | PASS | 400 | 2,71 / 33,62 / 77,93 | 6,56 | 0,00 | 13,51 / 176,05 |
| baseline-05-2 | load | 5 / 8 / 60 | PASS | 400 | 2,77 / 31,55 / 97,81 | 6,57 | 0,00 | 12,01 / 182,00 |
| baseline-05-3 | load | 5 / 8 / 60 | PASS | 400 | 2,81 / 36,25 / 85,52 | 6,57 | 0,00 | 14,44 / 187,66 |
| baseline-10-1 | load | 10 / 12 / 120 | PASS | 1280 | 3,55 / 19,85 / 42,16 | 10,35 | 0,00 | 9,80 / 191,04 |
| baseline-25-1 | load | 25 / 16 / 120 | PASS | 1800 | 3,78 / 19,77 / 51,67 | 14,74 | 0,00 | 13,18 / 191,38 |
| regress-browse | browse | 1 / 4 / 20 | PASS | 56 | 3,78 / 31,50 / 69,48 | 2,58 | 0,00 | 6,89 / 190,86 |
| regress-login | login | 2 / 4 / 30 | FAIL | 4 | 1648,64 / 3438,75 / 3460,59 | 0,89 | 0,00 | 36,12 / 203,30 |
| smoke-browse | browse | 1 / 4 / 20 | PASS | 56 | 3,72 / 77,08 / 356,07 | 2,48 | 0,00 | 31,17 / 160,10 |
| smoke-cart | cart | 1 / 4 / 30 | PASS | 9 | 18,43 / 44,30 / 55,15 | 3,64 | 0,00 | 13,28 / 166,71 |
| smoke-checkout | checkout | 1 / 4 / 30 | PASS | 10 | 20,61 / 1884,01 / 2974,32 | 1,62 | 0,00 | 52,73 / 174,93 |
| smoke-login | login | 1 / 4 / 30 | PASS | 2 | 191,63 / 354,47 / 368,94 | 2,25 | 0,00 | 4,86 / 163,59 |
| load-10-1 | load | 10 / 12 / 120 | PASS | 1280 | 3,74 / 22,02 / 47,60 | 10,34 | 0,00 | 14,88 / 196,99 |
| load-25-1 | load | 25 / 16 / 120 | PASS | 1800 | 5,13 / 23,98 / 52,20 | 14,72 | 0,00 | 23,98 / 196,74 |
| load-50-1 | load | 50 / 20 / 75 | PASS | 1488 | 2,60 / 4,94 / 18,32 | 18,60 | 0,00 | 8,36 / 196,17 |
| control-05-1 | load | 5 / 8 / 60 | PASS | 400 | 2,74 / 26,84 / 42,95 | 6,60 | 0,00 | 11,11 / 194,98 |
| control-05-2 | load | 5 / 8 / 60 | PASS | 400 | 2,72 / 29,95 / 40,98 | 6,59 | 0,00 | 8,18 / 196,31 |
| control-05-3 | load | 5 / 8 / 60 | PASS | 400 | 2,61 / 27,44 / 44,30 | 6,59 | 0,00 | 17,38 / 195,17 |
| express-rate | rate-limit | 12 / 12 / 30 | PASS | 360 | 3,79 / 5,63 / 13,54 | 12,00 | 33,33 | 5,33 / 195,58 |
| nginx-rate | rate-limit | 12 / 36 / 20 | PASS | 720 | 2,30 / 3,64 / 10,71 | 35,99 | 38,89 | 4,32 / 195,98 |
| soak-30min | soak | 10 / 12 / 1800 | PASS | 18710 | 3,31 / 17,66 / 36,09 | 10,37 | 0,00 | 24,38 / 207,21 |
| spike-peak | spike | 50 / 20 / 60 | PASS | 808 | 2,73 / 6,22 / 36,81 | 12,63 | 0,00 | 8,64 / 196,88 |
| stress-steps | stress | 50 / 20 / 60 | PASS | 733 | 2,64 / 12,22 / 33,35 | 11,28 | 0,00 | 9,48 / 197,40 |

**23 lượt, 21 PASS, 2 FAIL, 31.516 request cộng dồn.** `base5-1` bị từ chối ở setup vì run ID dài 7 ký tự, phát 0 request. `regress-login` có 4 request và P95 3.438,75 ms, vượt ngưỡng lịch sử 2.000 ms. Hai lượt được giữ nguyên trong dữ liệu. Cột lỗi HTTP thể hiện k6 `http_req_failed`. Rate limiting có 120/360 HTTP 429 từ Express và 280/720 HTTP 429 do Nginx từ chối, cả hai có 0 HTTP 5xx. [CSV k6 và mã trạng thái](../../artifacts/performance/local/evidence/results.csv) · [Đối chứng 429](../../artifacts/performance/local/evidence/gateway-429.json)

- **Load 50 VU** đo 1.488 GET, 18,60 req/s, P95 4,94 ms và P99 18,32 ms. Nginx ghi 1.407 HIT, 30 STALE và 51 UPDATING. [Summary k6](../../artifacts/performance/local/load/load-50-1/summary.json) · [Cache gateway](../../artifacts/performance/local/evidence/gateway-browse.json)
- **Soak 30 phút** đo 18.710 request, P95 17,66 ms, 10,37 req/s. 519 mẫu telemetry không ghi OOM/restart mới. PostgreSQL có 5 kết nối đầu và cuối cửa sổ. Trung vị RAM hai cửa sổ đầu/cuối từ 199,21 lên 204,74 MiB. [Summary k6](../../artifacts/performance/local/soak/soak-30min/summary.json) · [Telemetry và tài nguyên](../../artifacts/performance/local/evidence/soak-30min-summary.json)
- **Đối chứng tối ưu.** Median P95 của ba baseline 5 VU là 33,62 ms và ba control là 27,44 ms. Hai nhóm cùng cấu hình, nên chênh lệch chỉ mô tả biến thiên giữa các lượt. Trial Login/SSR là bộ riêng gồm sáu lượt, 168 POST Login và 48 SSR MISS. Với 60 mẫu POST warm hai đồng thời, P95 Login giảm từ 733,88 xuống 207,01 ms, nhưng P95 SSR MISS tăng từ 110,72 lên 510,21 ms, vượt guard 160,72 ms. Trial bị loại, quota CPU gốc đã phục hồi. [Đối chứng Browse](../../artifacts/performance/local/evidence/local-before-after.svg) · [So sánh Login/SSR](../../artifacts/performance/local/login-remediation/comparison.json) · [Quyết định rollback](../../artifacts/performance/local/login-remediation/candidate-decision.json)

![Biểu đồ hiệu năng các lượt k6 local từ dữ liệu đã lưu](../../artifacts/performance/local/evidence/local-benchmark.svg)

### Số đo bổ sung từ CSV k6

| Lượt local | Trung bình (ms) | P90 (ms) | Timeout | Iteration bị bỏ | Probe khỏe sau tải (s) |
|---|---:|---:|---:|---:|---:|
| smoke-browse | 26,79 | 45,32 | 0 | 0 | 2,032 |
| smoke-login | 191,63 | 336,37 | 0 | 0 | 2,661 |
| smoke-cart | 22,47 | 30,73 | 0 | 0 | 2,656 |
| smoke-checkout | 360,20 | 521,13 | 0 | 0 | 2,044 |
| load-50-1 | 3,11 | 3,92 | 0 | 0 | 2,648 |
| stress-steps | 4,03 | 5,06 | 0 | 0 | 2,039 |
| spike-peak | 3,74 | 4,42 | 0 | 0 | 2,663 |
| soak-30min | 5,66 | 11,63 | 0 | 0 | 2,632 |
| express-rate | 4,16 | 4,90 | 0 | 0 | 2,044 |
| nginx-rate | 2,45 | 3,24 | 0 | 0 | 2,044 |

Cột cuối là thời gian runner ghi nhận lần probe khỏe đầu tiên trong bước kiểm tra sau khi k6 kết thúc. Bốn lượt Smoke đều có business success 100% trên dữ liệu fixture. Login chỉ có 2 request và Checkout có 10 request, nên các phân vị của hai lượt này có ít mẫu. [CSV đủ 23 lượt](../../artifacts/performance/local/evidence/results.csv)

## Phần 7 · DEMO_SAFE Origin ngày 22/12/2026

| Thuộc tính | Kết quả |
|---|---|
| Run ID và release | `demo-origin-20261222T125627Z`, runner `2d750c8`, VPS `9a02cd7e089b53254eb1aaf8bc184ef3f45e0f73`. |
| Target và phạm vi | `GET /api/products?limit=12` qua SSH tunnel tới gateway Origin. 1 VU, pacing 1 req/s, tối đa 15 GET danh mục. |
| Giờ Việt Nam (UTC+7) | Cửa sổ 19:55–20:00 đã hết và phê duyệt đã dùng. Bắt đầu workload 19:57:06,849, dừng 19:57:14,605. |
| Kết quả HTTP | 8/15 GET, 8/8 HTTP 2xx, lỗi HTTP 0%. Trung bình 74,12 ms, P50 59,16 ms, P95 134,10 ms, P99 135,06 ms. Cache HIT 7, MISS 1. |
| Stop và cooldown | `telemetry_unavailable`, workload **ABORTED / PARTIAL_RUNTIME**. Tám `cooldown_verification_failed`, sau đó hai mẫu OK liên tiếp, **VERIFIED**. Mẫu lưu không ghi OOM/restart mới. |

Preflight tích hợp trước đó lúc 19:26:27 đạt bốn health check Windows và hai mẫu telemetry tươi, đúng release. Ngay trước workload, runner cũng ghi hai mẫu preflight đạt. Abort do gate telemetry kích hoạt khi 8 phản hồi HTTP vẫn thành công. Dữ liệu đo chưa đủ để kết luận về quá tải hoặc sức chứa production.

Summary k6 ghi thời lượng thực thi **7,723 giây**, **0 HTTP 429**, **0 lỗi mạng** và **0 iteration bị bỏ**. Runner kết thúc lúc **19:57:26,746** giờ Việt Nam với cooldown **VERIFIED**. [Summary và timeline đã lọc](../../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json)

### Điều tra và sửa runner

Timestamp mẫu tốt gần nhất cách abort 2,523 giây, dưới ngưỡng 10 giây. Hai mẫu nguồn bao quanh abort cách 4,960 giây. Abort xảy ra trước cutoff 20:00 và các mẫu hợp lệ sau đó vẫn OK. Runner cũ gom lỗi I/O, framing, đọc và kiểm tra sample dưới `telemetry_unavailable`. Archive thiếu frame lỗi và exception cụ thể. Fixture tái hiện input echo từ SSH PTY chen vào JSON. Nguyên nhân chính xác của sự cố production vẫn chưa xác định.

Commit `f273366` tắt echo sau sudo, đóng stdin phía collector và bỏ qua dòng rỗng trong cùng deadline. Runner ghi loại lỗi và tuổi mẫu để phân biệt timeout, parse, I/O hoặc sample cũ/trùng. Gate giữ fail-closed, kiểm lại giờ trước khi mở workload và sau giữ chỗ, chờ cửa sổ cục bộ và từ chối nếu lệch hạn. Cooldown có giới hạn và mẫu đầu sau gián đoạn chỉ lập lại baseline. Hai mẫu khỏe liên tiếp vẫn bắt buộc và các bộ đếm OOM/restart tiếp tục được so sánh. Ngưỡng an toàn giữ nguyên. Bản sửa đạt local qua 40 test Python, JavaScript harness và bốn profile k6 loopback đạt business success 100%, cart sạch. Chưa có lượt production sử dụng bản sửa. [Timeline và phân tích](../../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json) · [Runner](../../loadtest/safety-controller.py)

## Ma trận Phần 7 và đóng phạm vi

| Hạng mục | Kết quả | Phạm vi |
|---|---|---|
| Benchmark và fixture | PASS_LOCAL | Browse, Login, Cart, Checkout, các mức load, stress, spike, soak và rate limiting local. Giữ hai FAIL lịch sử và các hạn chế về số lượt lặp. |
| Preflight Windows + VPS | PASS_RUNTIME | Audit/release và hai mẫu đạt trong lượt đã đo. |
| DEMO_SAFE Origin | ABORTED / PARTIAL_RUNTIME | Gate dừng khi telemetry lỗi đã được quan sát, workload còn thiếu 7 GET so với ngân sách. |
| Cooldown DEMO_SAFE | VERIFIED | Hai mẫu OK liên tiếp cuối cùng. |
| Sửa PTY, polling và biên giờ | PASS_LOCAL | Fixture kiểm lỗi đọc, ngưỡng fail-closed và cooldown. Kiểm trên production **NOT_TESTED**. |
| DEMO_SAFE Origin 22:45 | PASS_RUNTIME | Đúng 15/15 HTTP 2xx, cooldown VERIFIED trên 9a02cd7. |
| Smoke Origin 30 giây trên 9a02cd7, Smoke E2E | NOT_RUN | Giữ riêng phép đo Smoke trên release trước reset. |
| Production Load/Stress/Soak | NOT_RUN | Ngoài phạm vi. Kết quả local 50 VU không xác lập khả năng chịu tải VPS. |

Đối chiếu AC-01…AC-06 của roadmap gốc. AC-01 có monitoring runtime, còn thiếu overhead toàn chuỗi. AC-02 ghi nhận config rotation và Telegram giả lập, còn thiếu vòng đời thật. AC-03 có fixture và baseline local, độ lặp từng mức và kịch bản coupon vẫn giới hạn. AC-04 có đối chứng và rollback local, tối ưu dưới tải VPS chưa đo. AC-05 có profile local và một lượt Origin dừng sớm, điểm gãy/production stress chưa đo. AC-06 có báo cáo và biểu đồ thật, bộ ảnh nghiệm thu riêng và dữ liệu scaling production vẫn thiếu. Giữ runner, workload, ledger và manifest lịch sử để truy vết hoặc cho phạm vi mới có phê duyệt riêng. [Sổ kế hoạch production đã đóng](../../artifacts/performance/evidence/windows-recovery-p7-plans.json)

## Bổ sung đối chiếu yêu cầu chính thức Phần 7

Nguồn yêu cầu là mục **PART 7 — PERFORMANCE & LOAD TESTING** trong đề bài kiểm toán của dự án, mã **REQ-7.1 đến REQ-7.6**. Ma trận này bổ sung cho sáu tiêu chí AC của roadmap Monitoring/Performance ở trên. Trong CSV, `k6 HTTP` là số liệu toàn lượt. Các dòng `k6 latency theo route` trích từ các lượt đã có và để trống số request để tránh đếm trùng. Cột `error_rate` lưu tỷ lệ từ 0 đến 1. [CSV tổng hợp](../../artifacts/performance/part7-performance-results.csv)

### Browse, Search và ma trận theo mức tải

Workload Browse gọi `GET /api/products?q=…&limit=12` và `GET /api/products/suggestions?q=…`. Load, Stress, Spike và Soak dùng chung luồng catalog. k6 lưu P50/P95/P99 riêng theo route và kiểm HTTP 200 cùng dạng mảng của hai phản hồi. Assertion chấp nhận mảng rỗng. Phép kiểm hồi quy fixture đã xác nhận từ khóa `Synthetic` trả về đúng sản phẩm trên cả hai API. Vì Search đã có bằng chứng ở nhiều mức tải, đợt bổ sung dùng lại workload hiện có. [Workload catalog](../../loadtest/lib/catalog.js) · [Kiểm fixture](../../artifacts/performance/local/evidence/fixture-check.txt)

| Workload | 1 VU | 2 VU | 5 VU | 10 VU | 25 VU | 50 VU |
|---|---|---|---|---|---|---|
| Browse | PASS_LOCAL · Smoke | — | PASS_LOCAL · baseline | PASS_LOCAL · load | PASS_LOCAL · load | PASS_LOCAL · load 75 giây |
| Search trong Browse | PASS_LOCAL · 7/7 giao dịch | — | PASS_LOCAL · 50/50 | PASS_LOCAL · 160/160 | PASS_LOCAL · 225/225 | PASS_LOCAL · 188/188 |
| Login | PASS_LOCAL · Smoke | FAIL lịch sử · P95 3.438,75 ms. Trial riêng có hai Login đồng thời. Hai lượt ghi mới đạt 2/2 assertion Login mỗi lượt. | — | — | — | — |
| Cart | PASS_LOCAL · Smoke | PASS_LOCAL · bổ sung | — | — | — | — |
| Checkout COD | PASS_LOCAL · Smoke | PASS_LOCAL · bổ sung, hai đơn đã hủy và dọn | — | — | — | — |

Dấu gạch chỉ mức nằm ngoài ma trận workload đã chạy. Staging hiện có hai tài khoản synthetic riêng và runner giới hạn profile ghi ở hai VU. Hai lượt mới dùng đúng stack ARM64 và quota tổng 1 CPU/560 MiB, pacing cấu hình 4 req/s, tối đa 30 giây và một iteration mỗi VU. So sánh với Smoke là đối chiếu mô tả vì số mẫu nhỏ và các lượt diễn ra ở thời điểm khác nhau. Ở 50 VU đọc, P95 Search là 3,88 ms và P95 gợi ý là 3,83 ms. [Summary 50 VU](../../artifacts/performance/local/load/load-50-1/summary.json)

| Lượt bổ sung | HTTP | TB / P50 / P95 / P99 (ms) | req/s | Lỗi HTTP / business success | CPU đỉnh (% 1 core) / RAM đỉnh (MiB) | Probe khỏe (s) |
|---|---:|---|---:|---|---|---:|
| Cart 2 VU | 17 | 127,73 / 32,73 / 465,12 / 761,27 | 2,68 | 0% / 100% | 25,72 / 178,61 | 2,730 |
| Checkout 2 VU | 19 | 78,47 / 13,44 / 591,53 / 596,90 | 3,29 | 0% / 100% | 18,75 / 222,46 | 2,886 |

Hai lượt ghi thêm 36 request local. Latency gộp các HTTP trong luồng, gồm đăng nhập và dọn dữ liệu. Business success có 6/6 assertion ở Cart và 10/10 ở Checkout. Mỗi lượt có bốn mẫu telemetry gồm mẫu hồi phục. Kiểm fixture sau khi dọn hai đơn COD đã hủy xác nhận stock 25, giỏ 0, đơn 0. [Cart](../../artifacts/performance/local/p7-supplement/p7-cart-02-20261222/summary.json) · [Checkout](../../artifacts/performance/local/p7-supplement/p7-checkout-02-20261222/summary.json) · [Kiểm fixture](../../artifacts/performance/local/p7-supplement/fixture-check.txt)

![P95 Search và luồng ghi local, CPU và RAM VPS theo pha DEMO_SAFE](../../artifacts/performance/part7-performance-supplement.svg)

### Tổng hợp telemetry VPS đã lưu

| Cửa sổ Origin | HTTP / req/s / lỗi HTTP | TB / P50 / P95 / P99 (ms) | CPU host trong workload | MemAvailable thấp nhất trong workload |
|---|---|---|---|---:|
| DEMO_SAFE 21/12 · `9399888`, trước reset | 15/15 HTTP 200 · 1,00 · 0% | — / 146,36 / 273,17 / 276,01 | TB 30,01% | 1.036,64 MiB |
| Smoke Origin 21/12 · `9399888`, trước reset | 30/30 HTTP 200 · 1,00 · 0% | — / 89,06 / 200,91 / 338,81 | TB 23,49% | 1.038,08 MiB |
| DEMO_SAFE 22/12 · `9a02cd7`, sau reset | 8/15 GET, 8/8 HTTP 2xx · 1,04 · 0% | 74,12 / 59,16 / 134,10 / 135,06 | 14,66%, một mẫu | 1.259,38 MiB |

Hai dòng 21/12 được chép từ bảng Origin của bản bàn giao release cũ, khi Kuma đang dừng theo cấu hình phép đo. Bản đó ghi 481,25 MiB swap đã dùng, đĩa trống thấp nhất 5.060 MiB và delta I/O đĩa/mạng cấp host, gồm hoạt động nền. Hai lượt hoàn thành và cooldown VERIFIED. Kết quả tương ứng với một route đọc trên release đó. [Ghi chú bằng chứng lịch sử](../MONITORING_PERFORMANCE_GUIDE.md#8-trạng-thái-bàn-giao)

Với lượt 22/12, thông lượng tính bằng 8 / 7,723 giây, còn pacing cấu hình là 1 req/s. Hai mẫu ngay trước workload ghi CPU 44,19% và 41,43%, MemAvailable 1.274,56 và 1.259,35 MiB. Ba mẫu cooldown ghi CPU 6,15–11,31% và MemAvailable 1.259,38–1.259,39 MiB. Cửa sổ chỉ có một mẫu trong tải nên chưa đủ để tính CPU/RAM đỉnh hoặc delta swap, đĩa và mạng đồng bộ. Timeline giữ trạng thái ABORTED do `telemetry_unavailable`, cooldown VERIFIED và không ghi OOM/restart mới. Hai mẫu preflight tích hợp lúc 19:26 thuộc cửa sổ riêng, ghi CPU 14,75–47,73%, MemAvailable 1.279,71–1.290,67 MiB và RAM slice 41,08–41,12%. [Artifact telemetry và k6](../../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json)

### Năng lực quan sát được và điều kiện mở rộng

Staging giới hạn stack ở 1 CPU/560 MiB và không cấp swap cho container. VPS dùng chung 1 vCPU/2 GB, với slice Shop tối đa 85% một core và 624 MiB. VM Docker ARM64, phân bổ CPU từng container, dataset nhỏ, cache warm và đường loopback làm kết quả nhạy với cấu hình. Các điểm đo làm mốc cho workload đọc đã thử, chưa xác định tải bão hòa. Với 10/25/50 VU, các lượt load đạt 10,34/14,72/18,60 req/s, P95 22,02/23,98/4,94 ms và 0% lỗi HTTP. Mức 50 VU dùng pacing và cửa sổ khác, có 1.407 cache HIT trên 1.488 request. Soak 30 phút xác nhận 10,37 req/s trên fixture. [Kết quả local](../../artifacts/performance/local/evidence/results.csv) · [Cache theo lượt](../../artifacts/performance/local/evidence/gateway-browse.json)

Login đồng thời và SSR cache MISS là hai điểm cần theo dõi khi tải ghi hoặc tỷ lệ MISS tăng. Trial chuyển quota sang backend giảm P95 Login hai đồng thời từ 733,88 xuống 207,01 ms nhưng tăng P95 SSR MISS lên 510,21 ms, vượt guard 160,72 ms, nên đã rollback. Với VPS thật, mức quan sát được là khoảng 1 req/s đọc danh mục qua Origin trong các cửa sổ ngắn. Lượt sau reset dừng sớm. Khả năng tải ghi, Cloudflare E2E, sức chứa dài hạn và điểm bão hòa VPS đều **NOT_TESTED**. [Đối chứng Login/SSR](../../artifacts/performance/local/login-remediation/comparison.json)

| Hạng mục | Tín hiệu để xem xét mở rộng | Phương án khi có nhu cầu |
|---|---|---|
| CPU | CPU host lặp lại trên 75% cùng PSI hoặc throttling tăng và P95 Login/SSR vượt mục tiêu | Kiểm tra công việc nền và quota từng container. So sánh cấu hình từ 2 vCPU trên staging với cùng dữ liệu, cache và tỷ lệ đọc/ghi. |
| RAM | MemAvailable thường xuyên dưới 500 MiB, RAM slice trên 80% hoặc có reclaim, PSI và OOM | Đo working set và leak trước. Thử cấu hình 4 GiB nếu áp lực lặp lại và chừa RAM cho OS, lab và PostgreSQL. |
| Cache | Tỷ lệ HIT của route công khai giảm và P95 MISS hoặc CPU origin tăng | Đo riêng HIT/MISS theo route rồi chỉnh TTL và key cho nội dung công khai. Duy trì bypass phiên và phản hồi private, cart, checkout. |
| Database | Truy vấn chậm từ 500 ms, pool chờ kết nối, lock hoặc I/O tăng cùng độ trễ | Lấy kế hoạch truy vấn và đo pool. Ưu tiên tối ưu truy vấn/chỉ mục. Cân nhắc PostgreSQL riêng khi DB tiếp tục tranh CPU, RAM hoặc đĩa với app. |
| CDN | TTFB công khai hoặc băng thông origin tăng theo ảnh, static và người dùng phân tán | Kiểm HIT theo loại tài nguyên và vùng. Ưu tiên ảnh WebP và static có hash. Đo riêng edge và origin trước khi mở rộng phạm vi cache. |
| Storage | Đĩa trống thường xuyên dưới mốc cảnh báo 4.720 MiB hoặc I/O chậm cùng thời điểm log/DB tăng | Kiểm tốc độ tăng log, DB, ảnh và phần dung lượng dự phòng. Chỉ tăng SSD hoặc tách lưu trữ khi xu hướng xác nhận nhu cầu. |

Các ngưỡng CPU/RAM/đĩa ở đây dùng để bắt đầu điều tra theo mốc giám sát hiện có. Quyết định nâng gói cần đối chiếu với áp lực kéo dài, tỷ lệ lỗi và P95 theo route ở các cửa sổ tương đương. [Ngưỡng vận hành](../MONITORING_PERFORMANCE_GUIDE.md#safety-controller-và-runner-phần-7)

### Ma trận REQ-7.1 đến REQ-7.6

| Mã | Yêu cầu chính thức | Staging và artifact | VPS và giới hạn |
|---|---|---|---|
| REQ-7.1 | Công cụ k6, phiên bản, env, manifest và Safety Controller chạy ngoài VPS | **PASS_LOCAL** · Manifest ghi k6, config hash, target, quota và release. Runner cùng gate đã có bằng chứng fixture. | **PARTIAL_RUNTIME** · Runner ngoài VPS đã thực hiện preflight và Origin lịch sử. Lượt 22:45 hoàn thành qua runner đã sửa, cooldown VERIFIED. |
| REQ-7.2 | Browse, Search, Login, Cart, Checkout, Smoke, Load, Stress, Spike và Soak với dữ liệu cô lập | **PASS_LOCAL** · Có đủ profile trên staging, thêm Cart/Checkout 2 VU. Login 2 VU lịch sử FAIL theo P95, phép đo riêng giữ nguyên. | **PARTIAL_RUNTIME** · Đọc danh mục Origin 15/15 thành công tại 1 req/s trên 9a02cd7. Auth, checkout và các profile tải production **NOT_TESTED**. |
| REQ-7.3 | Latency trung bình và P50/P95/P99, throughput, lỗi, business, CPU/RAM/swap/đĩa/mạng, OOM/restart và recovery đồng bộ | **PASS_LOCAL** · Summary k6, mốc thời gian, Docker stats/cgroup và recovery theo run. Trần swap container bằng trần RAM; các lượt ngắn có ít mẫu. | **PARTIAL_RUNTIME** · Có bảng HTTP và tài nguyên qua từng cửa sổ. Lượt 19:57 có một mẫu trong tải. Lượt PASS lúc 22:45 có bốn mẫu CPU/RAM trong tải. Phạm vi I/O và mạng còn giới hạn bởi cửa sổ ngắn. |
| REQ-7.4 | Phân biệt HTTP 429 theo Nginx/Express/Cloudflare với 5xx, timeout và lỗi kết nối | **PASS_LOCAL** · 280 phản hồi Nginx và 120 Express trả 429 theo chủ đích, 0 HTTP 5xx. Fixture xác nhận runner dừng khi gặp 429. | **NOT_TESTED** · Chưa đo ngưỡng 429 production ở các tầng hoặc 429 từ Cloudflare. Origin lịch sử không quan sát 429 ở pacing được duyệt. |
| REQ-7.5 | Đối chứng tối ưu trước/sau với release, dataset, workload, quota, cache và thời lượng phù hợp | **PASS_LOCAL** · Trial đổi quota có cấu hình, mẫu Login/SSR và quyết định rollback. Browse 5 VU là lặp cùng cấu hình. | **PARTIAL_RUNTIME** · A/B ảnh lịch sử với năm lượt trang chủ mobile4g ghi LCP 9.204 → 3.552 ms. k6 A/B cùng điều kiện sau reset **NOT_TESTED**. |
| REQ-7.6 | Mức tải cao nhất đã kiểm chứng, điểm nghẽn quan sát được và đề xuất mở rộng | **PASS_LOCAL** · Mốc đọc 50 VU/18,60 req/s, soak 10,37 req/s và đối chứng Login/SSR làm cơ sở ước lượng. | **PARTIAL_RUNTIME** · Mức đã hoàn thành trên 9a02cd7 là 1 req/s đọc Origin trong 15 giây. Bão hòa, tải dài hạn và xác nhận kích thước nâng cấp **NOT_TESTED**. |

[Bằng chứng 429](../../artifacts/performance/local/evidence/gateway-429.json) · [A/B ảnh lịch sử](../p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md#56-kết-quả-production-trước-và-sau-window-b) · [CSV và số đo theo route](../../artifacts/performance/part7-performance-results.csv)

## Phần 7 · Kết quả VPS lúc 22:45

| Thuộc tính | Số đo |
|---|---|
| Run ID / release | p7-20261222-2245-demo-safe-origin / 9a02cd7e089b53254eb1aaf8bc184ef3f45e0f73 |
| Workload / cooldown | **PASS_RUNTIME**, 1 VU, 15/15 HTTP 2xx trong 15,001 giây k6, 1 req/s, 0% lỗi HTTP. Cooldown **VERIFIED**. |
| Avg / P95 / P99 | 83,30 / 122,26 / 153,34 ms. |
| CPU và RAM host | Trung bình CPU 13,17%, đỉnh mẫu 14,75%. RAM dùng trung bình 699,03 MiB, đỉnh 706,41 MiB, MemAvailable thấp nhất 1.261,75 MiB. |
| Cache, health, OOM và restart | 13 HIT, 1 MISS, một phản hồi ngoài hai nhóm. Health đạt ở cả tám snapshot, delta OOM và restart bằng 0. |

Lượt 19:57 giữ **ABORTED / PARTIAL** và cooldown VERIFIED. Lượt 22:45 hoàn thành trên cùng release, với hai mẫu preflight, bốn mẫu trong tải và hai mẫu cooldown. Tổng hợp giữ bốn lượt Origin và 98 dòng telemetry. Mốc đã kiểm chứng trên release hiện hành là 1 req/s trong 15 giây cho danh mục qua Origin. Search, Login, Checkout, kiểm ngưỡng 429 và A/B k6 máy chủ production vẫn NOT_RUN. Điểm bão hòa VPS chưa được đo. [Ma trận đầy đủ](../../artifacts/performance/part7-acceptance-matrix.md) · [Báo cáo VPS](../../artifacts/performance/part7-vps-performance-summary.md) · [Biểu đồ VPS](../../artifacts/performance/part7-vps-runtime.svg)

## Kịch bản bảo vệ đồ án · 6 phút 30 giây

| Thời gian | Trình bày |
|---|---|
| 0:00–0:45 | Mở trang danh mục trên fixture local hoặc dùng ảnh hay bản ghi sẵn để giới thiệu cửa hàng. |
| 0:45–1:30 | Giới thiệu VPS 1 vCPU, gateway, app và DB, cùng luồng textfile → Node Exporter → Prometheus Windows → Grafana. |
| 1:30–2:30 | Mở Host Monitoring, chỉ CPU/RAM/Disk/Network, rồi mở Shop Telemetry để chỉ container health, freshness và số liệu Nginx. |
| 2:30–3:25 | Mở Prometheus Targets, kiểm job `linux-vps` và thời điểm scrape trên dashboard sẵn. Mở Kuma, chỉ Website Public và Backend Health. |
| 3:25–4:15 | Mở Alert Rules, chỉ bốn rule host và tám rule bổ sung. Dùng bằng chứng Telegram giả lập đã có nếu được phép hiển thị. Giải thích hai rule Nginx thiếu mẫu thật và Kuma chưa diễn tập DOWN/UP. |
| 4:15–5:35 | Mở CSV/biểu đồ k6, trình bày 23 lượt local, 50 VU và soak 30 phút. Mở hai lượt DEMO_SAFE sau reset. Đối chiếu 8 HTTP 2xx trong lượt ABORTED và 15/15 trong lượt PASS_RUNTIME. |
| 5:35–6:30 | Giải thích fail-closed và hai mẫu cooldown khỏe. Chốt giới hạn và mở tài liệu bàn giao Phần 5/7. |

Chuẩn bị các tab ở chế độ xem, chuẩn bị CSV/SVG và timeline đã lọc trên máy trình chiếu. Buổi demo mặc định dùng dữ liệu sẵn có và không phát tải hay kích hoạt lỗi, notification hoặc restart.

## Bằng chứng và bàn giao

| Nhóm | Vị trí đối chiếu |
|---|---|
| Windows 22/12, collector, audit trước và sau reset | [Bản đã lọc và hash ZIP](../../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json), gồm kết quả Stage/Enable/Verify, audit VPS, preflight WSL và xác nhận riêng của người vận hành. |
| DEMO_SAFE | Archive nguyên trạng tại `artifacts/performance/runs/demo-safe-origin-result.tar.gz` trên máy bàn giao, Git ignore. SHA-256 `fd7a9c053d3135bb3f9c0956cb466b6558cf0ff0563bfa9acc88d50577a93e38`. [Trích telemetry và summary](../../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json) |
| Fixture, baseline, benchmark, tối ưu | [CSV](../../artifacts/performance/local/evidence/results.csv) · [Baseline lock](../../artifacts/performance/local/evidence/baseline-lock.json) · [Hướng dẫn tái lập và phân tích](../MONITORING_PERFORMANCE_GUIDE.md#6-số-liệu-thực-nghiệm-đã-đối-chiếu) |
| Dữ liệu trước reset | [Snapshot Monitoring 17/12](../../artifacts/performance/evidence/phase-1-runtime-2026-12-17.json) · [Bằng chứng lịch sử](../MONITORING_PERFORMANCE_GUIDE.md#bằng-chứng-trước-reset-vps) |

Ba archive lớn khớp SHA-256 đã lưu. Hai ZIP vượt qua kiểm CRC. Baseline lock khớp 16 file cấu hình trong workspace và năm manifest cố định. Báo cáo staging, baseline, performance và optimization của bản bàn giao cũ được đối chiếu và hợp nhất vào tài liệu này và hướng dẫn kỹ thuật. Các bản gốc và số liệu lịch sử được giữ nguyên.

Hai phần đã hoàn thành theo phạm vi đồ án. Nhóm có thể dùng số liệu và kịch bản trên để bảo vệ, rồi review nhánh bàn giao qua PR. [Checklist tích hợp và CI/CD](../BAN_GIAO_SNEAKERSTORE.md#5-bàn-giao-phần-5-và-phần-7)
