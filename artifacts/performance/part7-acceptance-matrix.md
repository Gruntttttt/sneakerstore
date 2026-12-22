# Nghiệm thu Phần 7 · SneakerStore

PASS_LOCAL áp dụng cho phép đo hoặc hồi quy cô lập. PASS_RUNTIME áp dụng cho lượt hoặc điều kiện đã xác minh trên VPS đúng phạm vi và release. PARTIAL là bằng chứng còn thiếu điều kiện hoặc phạm vi. NOT_RUN là phép đo chưa thực hiện. CSV giữ verdict gốc trong cột status và ghi trạng thái nghiệm thu trong acceptance_status. [CSV tổng hợp](part7-performance-results.csv) · [CSV VPS](part7-vps-performance-results.csv) · [CSV telemetry](part7-vps-telemetry.csv)

| Yêu cầu chính thức | Nghiệm thu local | Nghiệm thu VPS |
|---|---|---|
| 7.1. k6 mô phỏng người dùng đồng thời | **PASS_LOCAL** · Browse 1, 5, 10, 25 và 50 VU, có smoke, baseline, stress, spike và soak. Fixture kiểm ngân sách, manifest, ledger, telemetry và cooldown. | **PASS_RUNTIME** · k6 1 VU hoàn thành hai lượt Origin 15 và 30 GET trên 9399888. **PASS_RUNTIME** · Runner đã sửa chạy 15/15 GET lúc 22:45 trên 9a02cd7, cooldown VERIFIED. Lượt trước đó 8/15 vẫn ABORTED. |
| 7.2. Danh sách, chi tiết, Search, Login, Cart, Checkout ở nhiều tải | **PASS_LOCAL** · Có assertion trong bảng dưới. Một lượt Login 2 VU lịch sử FAIL tiêu chí P95. | **PASS_RUNTIME** · GET danh mục Origin 1 VU trên 9399888 và 9a02cd7. **NOT_RUN** · Chi tiết, Search, Login, Cart và Checkout trên VPS. |
| 7.3. Latency, throughput, error rate, CPU và RAM | **PASS_LOCAL** · Avg/P95/P99, throughput, lỗi HTTP và tài nguyên stack theo lượt. | **PASS_RUNTIME** · Lượt 22:45 thu đủ HTTP và bốn mẫu CPU/RAM trong tải, có health, restart và OOM. **PARTIAL** · Chuỗi ngắn và thiếu timestamp chi tiết trước reset. Lượt 19:57 chỉ có một mẫu trong tải. |
| 7.4. Rate Limiting | **PASS_LOCAL** · Express 120/360 HTTP 429, Nginx 280/720 HTTP 429, 0 HTTP 5xx. Log gateway cho thấy Express là PASSED/upstream 429, Nginx là REJECTED. Fixture dừng ở 429. | **PASS_RUNTIME** · Audit 22:16 xác nhận limiter bật. **NOT_RUN** · Đo ngưỡng Nginx, Express hoặc Cloudflare trên VPS. |
| 7.5. Trước và sau tối ưu máy chủ | **PASS_LOCAL** · Trial quota giảm P95 Login hai đồng thời 733,88 → 207,01 ms, nhưng SSR MISS 110,72 → 510,21 ms, vượt guard 160,72 ms. Trial rollback. Browse 5 VU baseline 33,62 ms và control 27,44 ms là P95 median cùng cấu hình. | **PASS_RUNTIME** cho A/B ảnh lịch sử, LCP trang chủ mobile4g 9.204 → 3.552 ms. **NOT_RUN** cho A/B k6 của server ở cùng điều kiện hiện tại. |
| 7.6. Khả năng chịu tải và mở rộng | **PASS_LOCAL** · Điểm đọc ngắn cao nhất đã thử 50 VU, 18,60 req/s và 0% lỗi HTTP. Soak 30 phút đạt 10,37 req/s. | **PARTIAL** · Mốc đọc hoàn thành khoảng 1 req/s trong 30 giây trên 9399888. Trên 9a02cd7, demo 22:45 đạt 1 req/s trong 15 giây, 15/15 HTTP 2xx. Lượt 19:57 vẫn ABORTED. **NOT_RUN** cho điểm bão hòa, tải dài và tải cao hơn. |

## Bằng chứng chức năng

| Chức năng | Mức tải và assertion local | Nguồn |
|---|---|---|
| Danh sách | Trang /products và GET API danh mục trả 200, trường products là mảng. 7/7, 50/50, 160/160, 225/225, 188/188 tại 1/5/10/25/50 VU. | [Smoke](local/evidence/smoke-browse/summary.json) · [50 VU](local/load/load-50-1/summary.json) |
| Chi tiết | Trang và GET API detail trả 200, slug trả về khớp. 7/7, 50/50, 160/160, 225/225, 150/150 tại 1/5/10/25/50 VU. | [Catalog workload](../../loadtest/lib/catalog.js) · [50 VU](local/load/load-50-1/summary.json) |
| Tìm kiếm | Search và suggestions thuộc giao dịch chung. 7/7, 50/50, 160/160, 225/225, 188/188 tại 1/5/10/25/50 VU. Fixture Synthetic xác nhận đúng sản phẩm. Profile GET Search mới nhận đủ 5/5 HTTP 200 trên loopback, 1 VU và 1 req/s. | [Fixture dữ liệu](local/evidence/fixture-check.txt) · [Hồi quy Search](local/p7-supplement/search-loopback-20261222.json) |
| Đăng nhập | Smoke 1 VU đạt 1/1 assertion. Regression 2 VU có assertion đạt nhưng FAIL ngưỡng latency, P95 3.438,75 ms. Hai lượt Cart/Checkout bổ sung đều ghi 2/2 assertion Login đạt ở 2 VU. | [Smoke](local/evidence/smoke-login/summary.json) · [Regression 2 VU](local/evidence/regress-login/summary.json) · [Cart 2 VU](local/p7-supplement/p7-cart-02-20261222/summary.json) |
| Thêm vào giỏ | Smoke 1 VU đạt 1/1. Lượt bổ sung 2 VU đạt 2/2 assertion cart và cleanup. | [Smoke](local/evidence/smoke-cart/summary.json) · [Cart 2 VU](local/p7-supplement/p7-cart-02-20261222/summary.json) |
| Đặt hàng | Smoke 1 VU đạt 1/1. Lượt bổ sung 2 VU đạt 2/2 checkout và 2/2 order cleanup. Hai đơn COD fixture đã hủy và dọn. | [Smoke](local/evidence/smoke-checkout/summary.json) · [Checkout 2 VU](local/p7-supplement/p7-checkout-02-20261222/summary.json) · [Kiểm sau cleanup](local/p7-supplement/fixture-check.txt) |

## Các mức tải đã đo

| Môi trường và lượt | VU | req/s | P95 / P99 (ms) | Lỗi HTTP | CPU | RAM |
|---|---:|---:|---:|---:|---|---|
| Docker local Load 10 | 10 | 10,34 | 22,02 / 47,60 | 0% | Đỉnh stack 14,88% một core | Đỉnh stack 196,99 MiB |
| Docker local Load 25 | 25 | 14,72 | 23,98 / 52,20 | 0% | Đỉnh stack 23,98% một core | Đỉnh stack 196,74 MiB |
| Docker local Load 50 | 50 | 18,60 | 4,94 / 18,32 | 0% | Đỉnh stack 8,36% một core | Đỉnh stack 196,17 MiB |
| Docker local Soak 30 phút | 10 | 10,37 | 17,66 / 36,09 | 0% | Đỉnh stack 24,38% một core | Đỉnh stack 207,21 MiB |
| VPS Origin DEMO_SAFE 21/12 | 1 | 1,00 | 273,17 / 276,01 | 0% | CPU host TB 30,01% | MemAvailable min 1.036,64 MiB |
| VPS Origin Smoke 21/12 | 1 | 1,00 | 200,91 / 338,81 | 0% | CPU host TB 23,49% | MemAvailable min 1.038,08 MiB |
| VPS Origin DEMO_SAFE 22/12, 19:57 ABORTED | 1 | 1,04 | 134,10 / 135,06 | 0% trên 8 GET | CPU host 14,66%, một mẫu | RAM dùng 708,78 MiB, khả dụng 1.259,38 MiB, một mẫu |
| VPS Origin DEMO_SAFE 22/12, 22:45 PASS | 1 | 1,00 | 122,26 / 153,34 | 0% | CPU host TB/đỉnh mẫu 13,17% / 14,75% | RAM dùng TB/đỉnh 699,03 / 706,41 MiB, MemAvailable min 1.261,75 MiB |

Lượt 50 VU có pacing và cửa sổ khác, với 1.407 HIT trên 1.488 request. CPU/RAM local là đỉnh của stack giới hạn tài nguyên. Số VPS đo cấp host và gồm tải nền. Lượt VPS ABORTED có 7 HIT, 1 MISS và delta restart/OOM quan sát bằng 0 từ nền đến cuối cooldown.

![So sánh VPS Origin, thông lượng local, quota CPU và Rate Limiting](part7-acceptance-comparison.svg)

Giai đoạn verify chiếm phần lớn độ trễ Login đồng thời trong thử nghiệm local. Trial quota chuyển áp lực sang SSR cache MISS, nên cần phân biệt HIT/MISS và đo P95 theo route trước khi chỉnh cache. Nếu P95 và CPU/PSI hoặc throttling tăng cùng nhau qua nhiều cửa sổ tương đương, thử 2 vCPU trên staging. Nếu MemAvailable thường xuyên dưới 500 MiB và có áp lực reclaim/PSI, đo working set rồi đánh giá 4 GiB. Ưu tiên chỉnh pool hoặc index khi thời gian chờ, slow query, query plan hay I/O chỉ ra DB là nút thắt. Chưa đủ dữ liệu để xác định nút thắt VPS. [429 theo nguồn](local/evidence/gateway-429.json) · [Trial CPU](local/login-remediation/comparison.json) · [A/B ảnh lịch sử](../../docs/p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md#56-kết-quả-production-trước-và-sau-window-b)

## Phạm vi đã kiểm chứng và giới hạn

Phiên 22:45–23:00 đã hoàn thành một lượt DEMO_SAFE Origin đọc danh mục từ WSL. Cooldown VERIFIED. Search Origin mới có thử nghiệm loopback. Chi tiết sản phẩm, luồng ghi, Search VPS, tải cao hơn, kiểm ngưỡng 429 và A/B máy chủ production chưa chạy. Dữ liệu không chứng minh điểm bão hòa hoặc năng lực 50 VU trên VPS. [Tóm tắt số liệu VPS](part7-vps-performance-summary.md) · [Nguồn và checksum](evidence/p7-demo-safe-origin-2245.md)
