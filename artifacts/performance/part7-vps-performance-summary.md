# Phần 7 · Kết quả kiểm thử trên Ubuntu VPS

**PASS_RUNTIME · DEMO_SAFE Origin ngày 22/12/2026.** Run p7-20261222-2245-demo-safe-origin nhận 15/15 HTTP 2xx trên release 9a02cd7e089b53254eb1aaf8bc184ef3f45e0f73. Cooldown **VERIFIED**. k6 chạy từ WSL với 1 VU, 1 req/s, 15 giây và trần 15 GET cho /api/products?limit=12 qua SSH tunnel tới gateway. Workload bắt đầu 22:45:37,263 UTC+7. Thời lượng k6 thực đo 15,001 giây. Runner ffff4f35a6db7c02936156db19568635c2ee1489 hoàn tất cooldown lúc 22:46:07,240 UTC+7. [CSV VPS](part7-vps-performance-results.csv) · [Nguồn và kiểm chứng](evidence/p7-demo-safe-origin-2245.md)

| Lượt Origin | Release | Workload / cooldown | GET 2xx / trần | req/s | Avg / P95 / P99 (ms) | Lỗi HTTP | CPU host TB / đỉnh trong tải | MemAvailable thấp nhất |
|---|---|---|---:|---:|---|---:|---|---:|
| DEMO_SAFE 21/12 | 9399888 | PASS / VERIFIED | 15/15 | 1,000 | — / 273,17 / 276,01 | 0% | 30,01% / — | 1.036,64 MiB |
| Smoke 21/12 | 9399888 | PASS / VERIFIED | 30/30 | 1,000 | — / 200,91 / 338,81 | 0% | 23,49% / — | 1.038,08 MiB |
| DEMO_SAFE 22/12, 19:57 | 9a02cd7 | ABORTED / VERIFIED | 8/15 | 1,036 | 74,12 / 134,10 / 135,06 | 0% | 14,66% / — | 1.259,38 MiB |
| DEMO_SAFE 22/12, 22:45 | 9a02cd7 | PASS / VERIFIED | 15/15 | 1,000 | 83,30 / 122,26 / 153,34 | 0% | 13,17% / 14,75% | 1.261,75 MiB |

Hai dòng 21/12 lấy từ bảng bàn giao trước reset, khi Kuma dừng. Hai lượt 22/12 có cùng endpoint, release và mức tải cấu hình nhưng khác cửa sổ, trạng thái cache và số mẫu HTTP. Lượt 19:57 dừng do telemetry_unavailable dù cả tám phản hồi đã gửi đều thành công. Giữ kết quả ABORTED và cooldown VERIFIED làm hai kết luận độc lập. Percentile được giữ theo từng lượt. [Bằng chứng lượt ABORTED](evidence/windows-recovery-vps-2026-12-21.json)

## Telemetry đồng bộ

CSV có **98 dòng** từ hai lượt sau reset. Lượt ABORTED có 6 snapshot × 7 nhóm quan sát. Lượt PASS có 8 snapshot × 7 nhóm gồm host, slice và năm container. Lượt PASS có hai mẫu preflight, bốn mẫu trong tải và hai mẫu cooldown. CPU host trung bình 13,17%, đỉnh mẫu 14,75%. RAM đã dùng trung bình **699,03 MiB**, đỉnh **706,41 MiB**. MemAvailable thấp nhất **1.261,75 MiB**. CPU PSI some avg10 đỉnh mẫu 21,87%, memory PSI full 0% và tỷ lệ kỳ slice bị throttle cao nhất quan sát được 8,11%. Các giá trị đỉnh thuộc các mẫu được thu cách nhau khoảng 5 giây. [CSV telemetry](part7-vps-telemetry.csv)

Lượt PASS ghi 13 X-Cache HIT, 1 MISS và một phản hồi ngoài hai nhóm HIT/MISS. HTTP 4xx, 429, 5xx, timeout, lỗi mạng và dropped iterations đều bằng 0. Delta OOM và restart quan sát là 0. Tám mẫu host đều ghi health gateway, frontend, backend, database, Grafana, Kuma, Prometheus và Node Exporter tốt cùng guard latch OFF. Thời gian từ lúc runner đánh dấu kết thúc workload đến khi hoàn tất cooldown là **9,983 giây**.

![Latency, thông lượng, CPU và RAM của VPS](part7-vps-runtime.svg)

## Khả năng chịu tải đã quan sát

Mức đọc ổn định được kiểm chứng trên 9a02cd7 là **khoảng 1 req/s trong 15 giây, 1 VU, một route danh mục qua Origin SSH**, với 13/15 phản hồi ghi nhận HIT. Mốc 30 giây ở cùng tốc độ thuộc release trước reset. Khả năng tải cao hơn, tải dài trên release hiện hành, Cloudflare E2E, Search, Login, Cart, Checkout, ngưỡng 429 và A/B k6 production vẫn **NOT_RUN**. Điểm bão hòa của VPS chưa xác định. Mức 50 VU/18,60 req/s thuộc Docker Local Staging. [Ma trận sáu yêu cầu](part7-acceptance-matrix.md) · [CSV tổng hợp](part7-performance-results.csv)

Mẫu hiện có chưa chỉ ra CPU hoặc RAM là nút thắt ở phép đo này. Nếu P95 tăng cùng CPU, PSI hoặc throttling qua nhiều cửa sổ tương đương, đánh giá 2 vCPU trên staging. Nếu MemAvailable thường xuyên dưới 500 MiB cùng reclaim, PSI hay OOM, đo working set trước khi thử 4 GiB. Đo riêng P95 HIT/MISS và tỷ lệ cache trước khi chỉnh TTL hoặc CDN. Đánh giá pool PostgreSQL, slow query, chỉ mục và I/O nếu số đo upstream cùng tăng với độ trễ. Chưa có cơ sở từ lượt 15 GET để chọn cấu hình nâng cấp.
