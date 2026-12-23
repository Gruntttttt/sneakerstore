# SneakerStore · Phần 7 Performance Testing

**Trạng thái bàn giao IN_PROGRESS.**

**Kiểm toán 23/12/2026 · 3/6 yêu cầu chính thức đã hoàn thành, 3 còn một phần.** Chiến dịch kiểm thử danh mục nhiều mức đã hoàn thành **PASS_RUNTIME**. Báo cáo ghi chiến dịch danh mục 14:30 và lượt Login 14:55 ngày 23/12/2026. [Kế hoạch và cổng phê duyệt](../PART7_PRODUCTION_TEST_PLAN.md)

Phiên 09:00–09:10 UTC+7 ngày 23/12 hoàn thành hai stage đọc danh mục `GET /api/products?limit=12` qua Origin SSH trên release `9a02cd7e089b53254eb1aaf8bc184ef3f45e0f73`. Smoke và Baseline đều **PASS_RUNTIME**, cooldown **VERIFIED**. Phiên 14:00–14:10 có riêng Smoke **PASS_RUNTIME**. Phiên 14:30–14:40 hoàn thành đủ Smoke, Baseline, Low và Controlled trên cùng release.

| Ngày giờ UTC+7 và lượt | Release | Verdict | VU cấu hình | GET 2xx / trần | req/s | TB / P50 / P95 / P99 (ms) | CPU host TB / đỉnh mẫu (%) | MemAvailable min (MiB) |
|---|---|---|---:|---:|---:|---|---|---:|
| 21/12 14:10 · DEMO_SAFE trước reset | `9399888` | PASS_RUNTIME lịch sử | 1 | 15/15 | 1,00 | — / 146,36 / 273,17 / 276,01 | 30,01 / — | 1.036,64 |
| 21/12 14:11 · Smoke trước reset | `9399888` | PASS_RUNTIME lịch sử | 1 | 30/30 | 1,00 | — / 89,06 / 200,91 / 338,81 | 23,49 / — | 1.038,08 |
| 22/12 19:57 · DEMO_SAFE | `9a02cd7` | ABORTED | 1 | 8/15 | 1,04 | 74,12 / 59,16 / 134,10 / 135,06 | 14,66 / — | 1.259,38 |
| 22/12 22:45 · DEMO_SAFE | `9a02cd7` | PASS_RUNTIME | 1 | 15/15 | 1,00 | 83,30 / 84,56 / 122,26 / 153,34 | 13,17 / 14,75 | 1.261,75 |
| **23/12 09:01 · Smoke** | `9a02cd7` | **PASS_RUNTIME** | 1 | 30/30 | 1,00 | 61,77 / 58,87 / 69,45 / 125,54 | 16,32 / 38,24 | 1.239,59 |
| **23/12 09:03 · Baseline** | `9a02cd7` | **PASS_RUNTIME** | 2 | 90/90 | 2,00 | 61,11 / 58,73 / 65,18 / 111,91 | 19,15 / 43,52 | 1.244,68 |
| **23/12 14:00 · Smoke** | `9a02cd7` | **PASS_RUNTIME** | 1 | 30/30 | 1,00 | 64,97 / 60,56 / 93,43 / 127,64 | 19,73 / 37,70 | 1.228,01 |
| 23/12 14:30 · Smoke | `9a02cd7` | **PASS_RUNTIME** | 1 | 30/30 | 1,00 | 60,37 / 57,27 / 63,79 / 128,60 | 17,08 / 33,33 | 1.217,48 |
| 23/12 14:31 · Baseline | `9a02cd7` | **PASS_RUNTIME** | 2 | 90/90 | 2,00 | 61,90 / 57,56 / 72,69 / 125,59 | 19,93 / 40,97 | 1.219,73 |
| 23/12 14:33 · Low | `9a02cd7` | **PASS_RUNTIME** | 3 | 135/135 | 3,00 | 53,41 / 55,89 / 62,23 / 73,77 | 21,71 / 39,61 | 1.223,81 |
| 23/12 14:34 · Controlled | `9a02cd7` | **PASS_RUNTIME** | 4 | 180/180 | 4,00 | 40,92 / 33,42 / 66,22 / 125,99 | 21,97 / 42,45 | 1.223,48 |

Tổng 11 lượt danh mục có 653 phản hồi 2xx. Cooldown đều VERIFIED, gồm cả lượt ABORTED. ABORTED lúc 19:57 do `telemetry_unavailable` sau 8/15 GET, với một mẫu host trong tải. Hai lượt trước reset lấy từ bản bàn giao lịch sử, với Kuma dừng trong cửa sổ đo. Dấu gạch biểu thị thiếu số liệu nguồn. [CSV chính thức, gồm cả Login](../../artifacts/performance/production/performance-results.csv) · [Ma trận nghiệm thu](#ma-trận-req-71-đến-req-76) · [Nguồn DEMO_SAFE 22:45](#nguồn-demo_safe-2245)

## Smoke và Baseline ngày 23/12

| Stage | Bắt đầu workload UTC+7 | Thời lượng k6 (s) | Lỗi HTTP / 429 / 5xx / timeout / lỗi mạng / dropped | Host trước / trong / cooldown | RAM dùng TB / đỉnh (MiB) | HIT / MISS / ngoài hai nhóm | Cooldown (s) |
|---|---|---:|---|---|---|---|---:|
| Smoke | 09:01:28,919 | 29,998 | 0% / 0 / 0 / 0 / 0 / 0 | 2 / 7 / 2 | 723,51 / 728,57 | 27 / 1 / 2 | 9,899 |
| Baseline | 09:03:38,206 | 44,995 | 0% / 0 / 0 / 0 / 0 / 0 | 2 / 10 / 2 | 712,78 / 723,48 | 85 / 0 / 5 | 9,977 |
| Smoke phiên 14:00 | 14:00:42,319 | 30,000 | 0% / 0 / 0 / — / 0 / 0 | 2 / 7 / 2 | 728,21 / 740,15 | 27 / 1 / 2 | 9,854 |

Runner `af91ef3` lưu 11 snapshot cho Smoke và 14 cho Baseline. Tám probe đều khỏe trên các snapshot host của hai lượt, guard latch OFF, delta OOM/restart quan sát bằng 0. CPU PSI some avg10 đỉnh mẫu lần lượt 19,81% và 25,45%, memory PSI full đều 0%. Swap ghi 0 MiB và dung lượng đĩa trống thấp nhất 14.414 MiB theo hai summary. Smoke 14:00 có 11 snapshot với tám probe đều khỏe, guard latch OFF, delta OOM/restart bằng 0, CPU PSI some đỉnh mẫu 25,47% và kỳ slice throttle đỉnh mẫu 2,857%. Trước phiên 14:30, CSV telemetry có 350 **dòng**, gồm 50 snapshot × 7 nhóm host/slice/container cho năm lượt sau reset. VU thực, P90, timeout và delta I/O/mạng của Smoke 14:00 không có trong bộ xuất. Bảng dùng VU cấu hình và thời lượng k6. Cửa sổ runner lấy mẫu kéo dài thêm khoảng 5 giây sau thời lượng k6 ở mỗi stage. [Telemetry theo pha](../../artifacts/performance/production/telemetry.csv)

Bộ trả về có tám tệp dữ liệu/kiểm tra, đều khớp `SHA256SUMS` và nội dung trong archive. 6 run và 273 dòng telemetry cũ khớp theo khóa. Lượt Smoke 14:00 thêm 77 dòng, không có khóa trùng. CSV 429 và A/B giữ nguyên dữ liệu. SHA-256 của tar.gz: `74f4f1eca11c1628ba9dd03a44304b3cbed1f6e012ca11948ad7afdf9571d35e`.

Ledger audit trong gói thuộc chiến dịch **09:00** và được thu trước phiên chiều. Bản đó xác nhận Smoke/Baseline COMPLETE và VERIFIED, mỗi stage một reservation; Low/Controlled không có manifest hoặc reservation. Bộ trả về phiên **14:00** chỉ ghi Smoke. Audit ledger 14:00 do người vận hành chạy trên WSL sau phiên xác nhận Smoke COMPLETE/VERIFIED, một reservation. Baseline, Low và Controlled đều không có manifest và không có reservation. Ledger không ghi lý do người vận hành dừng trước reservation. Wrapper truyền Run ID của stage hiện tại. Safety Controller hiển thị stage, Run ID, release và ngân sách, rồi yêu cầu đúng một xác nhận **Có/Không** trong terminal. Chế độ chạy trực tiếp mặc định vẫn dùng xác nhận Run ID. [Kế hoạch cho phần còn thiếu](../PART7_PRODUCTION_TEST_PLAN.md)

## Chiến dịch danh mục 14:30–14:40 UTC+7

CSV và bản tóm tắt ledger xác nhận đủ bốn stage, mỗi stage có một reservation, trạng thái COMPLETE và cooldown VERIFIED. Tổng **435/435 HTTP 2xx**, 0 lỗi HTTP, 0 HTTP 429/5xx, 0 lỗi mạng và 0 dropped iterations. Stage cuối hoàn tất cooldown lúc **14:35:21,730**. Các lượt dùng Runner `7e40123` theo manifest. Cột timeout, P90, VU thực và delta I/O/mạng vẫn trống ở bộ xuất.

| Stage | Bắt đầu UTC+7 | Giây k6 | Mẫu host trước / tải / sau | HIT / MISS / khác | Đỉnh CPU PSI some (%) | Đỉnh kỳ slice throttle (%) | Cooldown (s) |
|---|---|---:|---|---|---:|---:|---:|
| Smoke | 14:30:35,488 | 30,000 | 2 / 7 / 2 | 27 / 0 / 3 | 21,14 | 14,286 | 10,112 |
| Baseline | 14:31:46,144 | 44,998 | 2 / 10 / 2 | 85 / 0 / 5 | 28,36 | 4,878 | 10,110 |
| Low | 14:33:04,090 | 44,999 | 2 / 10 / 2 | 130 / 0 / 5 | 31,48 | 5,405 | 10,084 |
| Controlled | 14:34:21,866 | 44,996 | 2 / 10 / 2 | 175 / 0 / 5 | 34,95 | 5,000 | 9,964 |

Đối chiếu 7 run và 350 dòng telemetry cũ khớp theo khóa. Phiên mới thêm 4 run và 371 dòng, gồm 53 snapshot × 7 nhóm host/slice/container. Tổng hồ sơ **721 dòng telemetry**. Tám probe khỏe ở toàn bộ snapshot host của phiên, guard không latch và delta OOM/restart của cả bốn lượt bằng 0. CSV Rate Limiting và A/B khớp dữ liệu trước đó. Archive gốc được giữ nguyên, SHA-256 `e299304da8fc31bc4b0545cda446f3f37a271e5fd122043f5c868a9354a227c4`. [CSV kết quả](../../artifacts/performance/production/performance-results.csv) · [Telemetry](../../artifacts/performance/production/telemetry.csv)

![Thông lượng, P95, CPU và RAM theo stage phiên 14:30](../../artifacts/performance/production/charts/origin-stages.svg)

## Login production đơn lẻ · 23/12 lúc 14:55 UTC+7

`p7-20261223-145546-login` · **PASS_RUNTIME** trên `9a02cd7`. Chạy một lần qua SSH Origin bằng tài khoản customer thử. Mật khẩu nhập ẩn trong Terminal. Client dùng cookie jar trống về mặt nghiệp vụ, không gửi guest cart cookie. Không tái sử dụng phiên.

| Thao tác | HTTP | Thời gian phản hồi |
|---|---:|---:|
| POST Login | 200 | 205,71 ms |
| GET kiểm danh tính | 200 | 115,61 ms |
| POST Logout phiên thử | 200 | 102,58 ms |

Lỗi HTTP của Login **0/1**. Danh tính customer khớp và backend xác nhận Logout. Các số đo trên là một mẫu mỗi thao tác, không tính percentile. CSV performance ghi riêng request Login. Hai request phụ xác minh danh tính và dọn phiên có trạng thái trong notes. Bộ CSV hiện có **12 dòng lượt**, gồm 11 lượt danh mục lịch sử và một Login. Không gộp kết quả Login vào thông lượng danh mục.

Trong cửa sổ từ mẫu trước Login tới mẫu sau cleanup, CPU host trung bình **18,21%** theo chênh bộ đếm. RAM dùng **724,12 → 744,11 MiB**, MemAvailable **1.244,04 → 1.224,04 MiB**. OOM/restart không đổi, release và limiter xác minh lại đạt. Đây là số đo host quanh lượt, có hoạt động nền và request phụ. Bộ telemetry có **724 dòng**, gồm 721 dòng danh mục và ba mẫu host của Login. [CSV kết quả](../../artifacts/performance/production/performance-results.csv) · [Telemetry](../../artifacts/performance/production/telemetry.csv)

## Product Detail và Search · Phạm vi đã duyệt ngày 23/12

Cửa sổ 15:20–15:35 UTC+7 trên release `9a02cd7` bao gồm bốn ca Origin. Product Detail kiểm tra Adidas Forum Low Cream. Search kiểm tra tên chính xác, thương hiệu Adidas và từ khóa không có kết quả. Mỗi ca 1 VU, 1 req/s, 5 giây, tối đa 20 GET cả phiên. Controller giữ xác nhận từng ca, ledger, preflight và cooldown. k6 đạt 20/20 HTTP 200 và 20/20 assertion trên máy chủ giả lập loopback của Mac.

Audit Grafana lúc 15:19 phát hiện 12/12 rule có lỗi đánh giá. Audit sau đó lúc 15:58 ghi cả 12 rule đã trở lại `health=ok`. Người vận hành được yêu cầu hoãn xác nhận ca tiếp theo để đối chiếu nguyên nhân. Chưa nhận CSV và ledger WSL của phiên này, nên giữ trạng thái production **chưa xác minh** cho cả bốn ca. [Phạm vi URL](../../loadtest/production-cases.json) · [Audit Grafana](../../artifacts/performance/monitoring/vps-readonly-20261223.json)

### Audit bổ sung · 23/12/2026 lúc 20:59 UTC+7

- Qua SSH, hai endpoint liveness của Origin trả trạng thái `ok` và cùng báo release `9a02cd7e089b53254eb1aaf8bc184ef3f45e0f73`. Backend báo `rateLimitEnabled=true`. VPS ghi MemAvailable khoảng **1.110 MiB**, load 1 phút **0,01** và Node Exporter có hai timestamp Shop/Nginx với lỗi textfile bằng **0**.
- Từ Mac qua Tailscale, Prometheus readiness và Grafana health trả HTTP 200. Cổng Kuma từ chối kết nối qua đường này. Truy vấn Prometheus lúc 21:06 xác nhận `up=1`, tuổi mẫu Shop/Nginx lần lượt **6,38 / 4,86 giây**, lỗi textfile **0** và không ghi nhận tăng bộ đếm 429 Nginx trong giờ gần nhất. Đây là cửa sổ nền lúc audit. Kiểm tra Kuma qua loopback WSL và đối chiếu Grafana scheduler là điều kiện cho lượt bổ sung. Quyền đọc Docker qua SSH cần sudo tương tác.
- Bản lưu Mac có ledger và evidence các lượt cũ, chưa tìm thấy ledger 15:20 hoặc trace gốc để quy tầng cho 4 phản hồi 429 lịch sử. Trên mã nguồn release, Nginx đặt zone web 30 req/s, API 20 req/s và auth 30 req/phút/IP. Express dùng mặc định 240 request/phút, có thể điều chỉnh bằng ENV. Cần sudo để xác nhận cấu hình hiệu lực. Dashboard Cloudflare hiện yêu cầu đăng nhập, nên cấu hình rule edge vẫn chưa được xác minh. [Zone Nginx](../../infra/nginx/shop/limits.conf) · [Limiter Express](../../backend/src/app.ts)
- Đã chuẩn bị phạm vi Origin tối đa **100 GET Detail/Search + 225 GET cho bậc 5 req/s**. Luồng ghi và thử 429 chỉ đủ điều kiện sau audit replica riêng. Lượt audit không phát tải hoặc ghi dữ liệu ứng dụng. Bốn CSV và hai biểu đồ lịch sử giữ nguyên khi chưa có lượt đo mới. [Phạm vi bổ sung](../PART7_PRODUCTION_TEST_PLAN.md#phạm-vi-bổ-sung-đề-xuất--chờ-phê-duyệt) · [Demo Phần 7](../MONITORING_PERFORMANCE_GUIDE.md#demo-phần-7)

### Đối chiếu CPU Safety Controller

Chẩn đoán do người vận hành cung cấp trên VPS **1 vCPU** ghi Prometheus CPU busy trung bình 5 phút **14,33%**, `top` **31,8%** và Safety Controller **85,42% / 100%**. Vòng thu thập thứ hai dùng **0,182369 giây CPU** trong **0,197421 giây elapsed**. Chi phí đó tương đương khoảng **3,65 điểm phần trăm** trên một cửa sổ 5 giây của 1 vCPU. Thiếu raw tick và thời lượng từng cửa sổ của lượt cũ nên chưa quy cả hai đỉnh cho riêng collector.

Bản collector đang cài trên VPS khớp SHA-256 với mã cũ. Mẫu đầu đọc bộ đếm lần hai chỉ sau giấc chờ 0,25 giây và truy vấn Docker. Các mẫu sau đọc bộ đếm sau Docker nên độ trễ khác nhau giữa hai vòng làm dịch ranh giới. Bản sửa đo từng cửa sổ ít nhất 5 giây bằng monotonic, hạch toán CPU toàn host và báo delta tick idle/tổng. Cách tính non-idle thống nhất với Prometheus, gồm iowait và steal. Safety Controller giữ ngưỡng cũ và từ chối mẫu CPU thiếu cửa sổ hợp lệ.

Ngày 23/12/2026 từ **21:18:00 đến 21:18:30 UTC+7**, chạy mã ứng viên qua stdin trên VPS bằng quyền SSH thường. Sáu cửa sổ khoảng 5 giây lần lượt ghi **9,68%, 6,25%, 11,65%, 37,47%, 0,61%, 18,31%**. Trong cửa sổ **30,005 giây**, `/proc/stat` và hai snapshot CPU của Node Exporter cùng cho **14,02%** với **29,81 giây** CPU được hạch toán. Tại mốc cuối, Prometheus ghi **14,82% cho 5 phút**. Hai timer Guard/Watchdog active và Origin readiness đúng release với database up, limiter bật. Đây là chẩn đoán chỉ đọc. Preflight tích hợp còn chờ quản trị cập nhật collector root-owned và xác thực sudo từ WSL. [Lệnh chẩn đoán và preflight](../MONITORING_PERFORMANCE_GUIDE.md#kiểm-cpu-collector-trước-chiến-dịch-phần-7)

## Rate Limiting và trước/sau tối ưu

| Bằng chứng | Kết quả | Phạm vi |
|---|---|---|
| Origin ngày 23/12 | 0 HTTP 429 trên 585 GET | Pacing 1–4 req/s. Thử ngưỡng production hiện hành **NOT_RUN**. |
| VPS public 16/12 · Login invalid-body | 4 HTTP 429 trên 15 request, 11 request còn lại được xử lý | Quan sát lịch sử. Tầng trả 429 chưa xác định. |
| Docker Local Staging · Nginx | 280 HTTP 429 trên 720 request, 0 HTTP 5xx | Test limiter có chủ đích, **PASS_LOCAL**. |
| Docker Local Staging · Express | 120 HTTP 429 trên 360 request, 0 HTTP 5xx | Test limiter có chủ đích, **PASS_LOCAL**. |

Đối chiếu bổ sung tìm thấy dấu hiệu Nginx cho lượt lịch sử. Báo cáo Phần 2/3 ghi body `429 RATE_LIMITED`. Tại mã nguồn `6a38cdb`, chuỗi này thuộc response 429 của gateway Nginx. Hồ sơ Mac hiện thiếu `ratelimit-test.txt` và access log có `lr/us/rid` cùng thời điểm, nên vẫn giữ tầng `unattributed` trong CSV và REQ-7.4 ở **PARTIAL**. [Báo cáo phép thử](../p5/NGHIEM_THU_PHAN2_PHAN3.md#2-bảng-tổng-hợp) · [Cấu hình gateway](../../infra/nginx/shop/locations.conf)


| Window B · LCP trung vị mobile4g (ms) | Trước | Sau | Mẫu trước / sau |
|---|---:|---:|---:|
| Trang chủ | 9.204 | 3.552 | 5 / 5 |
| Danh mục | 4.576 | 3.960 | 5 / 5 |
| Chi tiết | 3.240 | 2.224 | 5 / 4 |

Window B là tối ưu ảnh và frontend. LCP giảm lần lượt 61,4%, 13,5% và 31,4% so với trước, với cache trình duyệt lạnh và CDN warm. Cặp chi tiết có một timeout sau tối ưu. Phép đo tính trên bốn mẫu sau hợp lệ.

Window A là thay đổi cấu hình **máy chủ** áp dụng trên VPS ngày 16/12: giản lược và giãn healthcheck, thêm cache WebP. CPU trung bình slice Shop **3,667% → 2,067%**, giảm **43,6%** tương đối. CPU healthcheck **95,4 → 47,9 giây CPU/giờ**, giảm **49,8%**. Hai cửa sổ không phát tải đo của nhóm, dài lần lượt 1.132 và 1.947 giây. Cloudflared không đổi cấu hình cũng dao động −11,2%. RAM khả dụng 979–984 → 991–1.050 MiB và chịu ảnh hưởng của việc khởi động lại. Đây là bằng chứng trước/sau tối ưu cấu hình thật, chưa đo tác động dưới cùng một workload k6 trên release hiện hành. Bốn stage 14:30 là các mức tải của một chiến dịch. [Đối chứng VPS Window A](../p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md#43-kết-quả-trên-vps) [CSV Rate Limiting](../../artifacts/performance/production/rate-limit-results.csv) · [CSV trước/sau](../../artifacts/performance/production/before-after.csv) · [Bằng chứng 429 local](../../artifacts/performance/local/evidence/gateway-429.json)

![HTTP 429 lịch sử và LCP trước/sau Window B](../../artifacts/performance/production/charts/historical-comparison.svg)

## Năng lực đã quan sát

Controlled xác nhận **4,00 req/s trong 45 giây** trên route danh mục qua Origin với 4 VU cấu hình và 175/180 cache HIT. P95 66,22 ms, P99 125,99 ms, CPU host trung bình 21,97%, đỉnh 42,45% và MemAvailable thấp nhất 1.223,48 MiB. P95 qua bốn mức nằm trong 62,23–72,69 ms. Số mẫu và tỷ lệ HIT cao giới hạn kết luận về nghẽn DB hoặc năng lực tối đa. Login đã đạt ở một lượt đơn lẻ qua SSH Origin. Detail, Search, Cart, Checkout, Cloudflare E2E, tải dài và điểm bão hòa vẫn thiếu phép đo trên release này. Mốc 50 VU và 18,60 req/s đã đo trên Docker Local Staging với fixture và quota riêng. [Phân tích năng lực](#năng-lực-đã-quan-sát)

Bộ gốc xuất từ `runs/p7-20261223-0900/` được giữ nguyên trong kho riêng ngoài Git trên máy bàn giao. Bản CSV trong Git chuẩn hóa đường dẫn tunnel loopback thành method và route, giữ nguyên các cột số đo và dữ liệu thiếu.

### Nguồn DEMO_SAFE 22:45

WSL ghi `PREVIOUS_SLOT_CLEAR`, preflight có hai mẫu khỏe lúc 22:40:20 UTC+7, bốn probe monitoring đạt và không có alert Pending/Firing. Lượt chạy có hai mẫu preflight mới, bốn mẫu trong tải và hai mẫu cooldown. Bốn tệp dưới đây giữ nguyên trong kho ngoài Git theo thư mục lịch sử `runs/p7-20261222-2245-demo-safe-origin/originals/`.

| Tệp gốc | SHA-256 |
|---|---|
| `part7-vps-performance-results.csv` | `98728f8c21538f875db54ceb8492df23b909c179cefc58e369e2c3a0dcba76c3` |
| `part7-vps-telemetry.csv` | `fdd9769d92a9ba44bcb46d3d051f705bbfc6cb98ee0db64b60dd88461689cc20` |
| `part7-performance-results (1).csv` | `b90ed87d88728d9d2bf702c7de769f8bef44a835a5c2d748030fb430936ba859` |
| `part7-vps-performance-summary.md` | `c8f7f4f91a02f7ecdeaa1b0845bb4b159716eb6734f3bb71da7737071b45d971` |

Checksum manifest/summary/telemetry phía runner là `7883248af19a0e3e463e1f82810a24617ae5e8c1523a5bcf7e23501cdd3192c1`. Lần hợp nhất đầu giữ 62 dòng local và bốn lượt Origin sau loại dữ liệu trùng. Các mức concurrency của Login vẫn là những dòng riêng. [CSV VPS](../../artifacts/performance/production/performance-results.csv)

### SHA-256 của bộ gốc

| Tệp | SHA-256 |
|---|---|
| `part7-final-acceptance-matrix.md` | `86b558ff45907415b6e075c036b29b86d6cff69ac9f6b3c8bbafc365df4b79fd` |
| `part7-vps-0900-stage-chart.svg` | `919541d62da38715accb2e270cfb2a9289ae85eefe860ebfccf0c1f7ec471ded` |
| `part7-vps-before-after.csv` | `0c28bf4923a472503f30f088df534d1d6e66f2967ad3b6d92f4898db75161749` |
| `part7-vps-capacity-analysis.md` | `cf4e33f2ec97f9833da51094962b3893a52c9d0ffdebcb00a0621f4cebda3131` |
| `part7-vps-full-performance-results.csv` | `3a047e56bc5c11a632f73d8bab8ec050f2f145e87fdb7a28fe1999944230e2c4` |
| `part7-vps-full-telemetry.csv` | `03acfc00ef99959303499430e61e42e6d0ecf3c86b05c4938d2db9803cb59cfe` |
| `part7-vps-rate-limit-results.csv` | `3e1910ef6dee1c72edca0495fc096f110f8a576efa2defc30b62007d29962f7c` |

## Docker Local Staging · benchmark và fixture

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

**23 lượt, 21 PASS, 2 FAIL, 31.516 request cộng dồn.** `base5-1` bị từ chối ở setup vì run ID dài 7 ký tự, phát 0 request. `regress-login` có 4 request và P95 3.438,75 ms, vượt ngưỡng lịch sử 2.000 ms. Hai lượt được giữ nguyên trong dữ liệu. Cột lỗi HTTP thể hiện k6 `http_req_failed`. Rate limiting có 120/360 HTTP 429 từ Express và 280/720 HTTP 429 do Nginx từ chối, cả hai có 0 HTTP 5xx. [CSV k6 và mã trạng thái](../../artifacts/performance/local/performance-results.csv) · [Đối chứng 429](../../artifacts/performance/local/evidence/gateway-429.json)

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

Cột cuối là thời gian runner ghi nhận lần probe khỏe đầu tiên trong bước kiểm tra sau khi k6 kết thúc. Bốn lượt Smoke đều có business success 100% trên dữ liệu fixture. Login chỉ có 2 request và Checkout có 10 request, nên các phân vị của hai lượt này có ít mẫu. [CSV hợp nhất, lọc 23 lượt lịch sử](../../artifacts/performance/local/performance-results.csv)

## Browse, Search và ma trận theo mức tải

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

![Số đo local và mẫu VPS lịch sử](../../artifacts/performance/local/evidence/workload-supplement.svg)

### Điều tra và sửa runner

Timestamp mẫu tốt gần nhất cách abort 2,523 giây, dưới ngưỡng 10 giây. Hai mẫu nguồn bao quanh abort cách 4,960 giây. Abort xảy ra trước cutoff 20:00 và các mẫu hợp lệ sau đó vẫn OK. Runner cũ gom lỗi I/O, framing, đọc và kiểm tra sample dưới `telemetry_unavailable`. Archive thiếu frame lỗi và exception cụ thể. Fixture tái hiện input echo từ SSH PTY chen vào JSON. Nguyên nhân chính xác của sự cố production vẫn chưa xác định.

Commit `f273366` tắt echo sau sudo, đóng stdin phía collector và bỏ qua dòng rỗng trong cùng deadline. Runner ghi loại lỗi và tuổi mẫu để phân biệt timeout, parse, I/O hoặc sample cũ/trùng. Gate giữ fail-closed, kiểm lại giờ trước khi mở workload và sau giữ chỗ, chờ cửa sổ cục bộ và từ chối nếu lệch hạn. Cooldown có giới hạn và mẫu đầu sau gián đoạn chỉ lập lại baseline. Hai mẫu khỏe liên tiếp vẫn bắt buộc và các bộ đếm OOM/restart tiếp tục được so sánh. Ngưỡng an toàn giữ nguyên. Bản sửa đạt local qua 40 test Python, JavaScript harness và bốn profile k6 loopback đạt business success 100%, cart sạch. Lượt production 22:45 ngày 22/12 và hai stage 23/12 cung cấp bằng chứng chạy sau khắc phục. [Timeline và phân tích](../../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json) · [Runner](../../loadtest/safety-controller.py)


## Điều kiện mở rộng

Staging giới hạn stack ở 1 CPU/560 MiB và không cấp swap cho container. VPS dùng chung 1 vCPU/2 GB, với slice Shop tối đa 85% một core và 624 MiB. VM Docker ARM64, phân bổ CPU từng container, dataset nhỏ, cache warm và đường loopback làm kết quả nhạy với cấu hình. Các điểm đo làm mốc cho workload đọc đã thử, chưa xác định tải bão hòa. Với 10/25/50 VU, các lượt load đạt 10,34/14,72/18,60 req/s, P95 22,02/23,98/4,94 ms và 0% lỗi HTTP. Mức 50 VU dùng pacing và cửa sổ khác, có 1.407 cache HIT trên 1.488 request. Soak 30 phút xác nhận 10,37 req/s trên fixture. [Kết quả local](../../artifacts/performance/local/performance-results.csv) · [Cache theo lượt](../../artifacts/performance/local/evidence/gateway-browse.json)

Login đồng thời và SSR cache MISS là hai điểm cần theo dõi khi tải ghi hoặc tỷ lệ MISS tăng. Trial chuyển quota sang backend giảm P95 Login hai đồng thời từ 733,88 xuống 207,01 ms nhưng tăng P95 SSR MISS lên 510,21 ms, vượt guard 160,72 ms, nên đã rollback. Trong các cửa sổ đến ngày 22/12, VPS ghi khoảng 1 req/s đọc danh mục qua Origin. Lượt 19:57 sau reset dừng sớm. Chiến dịch 14:30 ngày 23/12 ghi mốc cao nhất 4 req/s qua Origin trong 45 giây. Khả năng tải ghi, Cloudflare E2E, sức chứa dài hạn và điểm bão hòa VPS đều **NOT_RUN**. [Đối chứng Login/SSR](../../artifacts/performance/local/login-remediation/comparison.json)

| Hạng mục | Tín hiệu để xem xét mở rộng | Phương án khi có nhu cầu |
|---|---|---|
| CPU | CPU host lặp lại trên 75% cùng PSI hoặc throttling tăng và P95 Login/SSR vượt mục tiêu | Kiểm tra công việc nền và quota từng container. So sánh cấu hình từ 2 vCPU trên staging với cùng dữ liệu, cache và tỷ lệ đọc/ghi. |
| RAM | MemAvailable thường xuyên dưới 500 MiB, RAM slice trên 80% hoặc có reclaim, PSI và OOM | Đo working set và leak trước. Thử cấu hình 4 GiB nếu áp lực lặp lại và chừa RAM cho OS, lab và PostgreSQL. |
| Cache | Tỷ lệ HIT của route công khai giảm và P95 MISS hoặc CPU origin tăng | Đo riêng HIT/MISS theo route rồi chỉnh TTL và key cho nội dung công khai. Duy trì bypass phiên và phản hồi private, cart, checkout. |
| Database | Truy vấn chậm từ 500 ms, pool chờ kết nối, lock hoặc I/O tăng cùng độ trễ | Lấy kế hoạch truy vấn và đo pool. Ưu tiên tối ưu truy vấn/chỉ mục. Cân nhắc PostgreSQL riêng khi DB tiếp tục tranh CPU, RAM hoặc đĩa với app. |
| CDN | TTFB công khai hoặc băng thông origin tăng theo ảnh, static và người dùng phân tán | Kiểm HIT theo loại tài nguyên và vùng. Ưu tiên ảnh WebP và static có hash. Đo riêng edge và origin trước khi mở rộng phạm vi cache. |
| Storage | Đĩa trống thường xuyên dưới mốc cảnh báo 4.720 MiB hoặc I/O chậm cùng thời điểm log/DB tăng | Kiểm tốc độ tăng log, DB, ảnh và phần dung lượng dự phòng. Chỉ tăng SSD hoặc tách lưu trữ khi xu hướng xác nhận nhu cầu. |

Các ngưỡng CPU/RAM/đĩa ở đây dùng để bắt đầu điều tra theo mốc giám sát hiện có. Quyết định nâng gói cần đối chiếu với áp lực kéo dài, tỷ lệ lỗi và P95 theo route ở các cửa sổ tương đương. [Ngưỡng vận hành](../MONITORING_PERFORMANCE_GUIDE.md#safety-controller-và-runner-phần-7)

## Ma trận REQ-7.1 đến REQ-7.6

Nguyên văn sáu yêu cầu lấy từ đề bài do người dùng cung cấp trong phiên kiểm toán. **3/6 = 50%** hoàn thành đầy đủ, **3** yêu cầu một phần, **0** yêu cầu hoàn toàn chưa thực hiện. Kết quả local, các ca bổ sung và chỉ số nâng cao không được tính thêm vào mẫu số.

| Mã yêu cầu | Yêu cầu chính thức | Công việc đã làm | Bằng chứng local | Bằng chứng VPS | Kết quả | Còn thiếu | File minh chứng |
|---|---|---|---|---|---|---|---|
| REQ-7.1 | Sử dụng k6 hoặc JMeter để mô phỏng nhiều người dùng truy cập website đồng thời. | k6 ngoài VPS, pacing, ledger và xác nhận từng stage. | Smoke, load, stress, spike, soak. | 14:30 đủ 4 stage, 1–4 VU cấu hình và 435/435 HTTP 2xx, cooldown VERIFIED. | **PASS_RUNTIME** | Phạm vi hiện có đủ yêu cầu. Có thể bổ sung VU thực nếu cần nghiên cứu chuyên sâu. | [CSV](../../artifacts/performance/production/performance-results.csv) · [Controller](../../loadtest/safety-controller.py) |
| REQ-7.2 | Kiểm thử các chức năng xem sản phẩm, tìm kiếm, đăng nhập và đặt hàng dưới nhiều mức tải khác nhau. | Workload chức năng có assertion dữ liệu và cleanup. | Browse/Search/Detail nhiều mức; Login có cả FAIL lịch sử và trial; Cart/Checkout COD 1–2 VU. | List đủ 1–4 VU; Login đạt một lượt; Detail từng có browser E2E lịch sử. Phiên Detail/Search 15:20 chưa xác minh. | **PARTIAL** | Các chức năng còn lại cần bằng chứng dưới ít nhất hai mức được duyệt. Cần ledger 15:20 và fixture ghi tách biệt trước khi lập phiên. | [Local](../../artifacts/performance/local/performance-results.csv) · [Phạm vi 15:20](../../loadtest/production-cases.json) |
| REQ-7.3 | Đánh giá thời gian phản hồi, số lượng request xử lý mỗi giây, tỷ lệ lỗi và mức sử dụng CPU, RAM của VPS. | Xuất k6 và telemetry host theo pha, ghép theo run. | Có chỉ số ứng dụng, cgroup và recovery trên local. | 14:30 có Avg/P50/P95/P99, req/s, lỗi, CPU TB/đỉnh, RAM dùng/khả dụng, OOM/restart, cache và health. | **PASS_RUNTIME** | P90, VU thực và delta I/O/mạng trống ở một số lượt. Đây là chỉ số mở rộng. | [Kết quả VPS](../../artifacts/performance/production/performance-results.csv) · [Telemetry](../../artifacts/performance/production/telemetry.csv) |
| REQ-7.4 | Kiểm thử hiệu quả của cơ chế Rate Limiting khi xuất hiện lưu lượng truy cập bất thường. | Phân tầng dựa trên log, tách 429/5xx. | 280/720 HTTP 429 từ Nginx, 120/360 từ Express, 0 HTTP 5xx trong cả hai test. | Lịch sử public 4/15 HTTP 429 chưa quy tầng. Origin 23/12 có 0/585 HTTP 429 ở tải hợp lệ. | **PARTIAL** | Correlate trace lịch sử nếu còn log; nếu thiếu, xác minh chủ động trên ingress cô lập đã duyệt. Không dùng trạng thái bật limiter làm bằng chứng hiệu quả. | [Local 429](../../artifacts/performance/local/evidence/gateway-429.json) · [VPS 429](../../artifacts/performance/production/rate-limit-results.csv) |
| REQ-7.5 | So sánh hiệu năng hệ thống trước và sau khi tối ưu cấu hình máy chủ. | Window A đổi healthcheck/cache máy chủ; Window B đổi ảnh/frontend. | Trial Login/SSR và rollback có bằng chứng độc lập. | Window A so CPU và RAM VPS trước/sau; Window B so LCP E2E lịch sử. | **PASS_RUNTIME** | A/B TTL bằng k6 trên release hiện hành là phần mở rộng. Window A có biến động nền, chưa xác lập tác động riêng dưới tải. | [Window A/B](../p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md) · [CSV LCP](../../artifacts/performance/production/before-after.csv) |
| REQ-7.6 | Xác định giới hạn chịu tải của VPS và đề xuất phương án mở rộng tài nguyên theo nhu cầu thực tế. | Phân tích theo mức, cache, CPU/RAM và đề xuất CPU, RAM, DB, cache/CDN. | 50 VU, 18,60 req/s đọc; soak 10,37 req/s trên staging. | 4 req/s trong 45 s, P95 66,22 ms, 175/180 HIT. Chưa quan sát suy giảm có thể dùng để xác định giới hạn. | **PARTIAL** | Đo ngưỡng vận hành theo SLO và dừng an toàn. Nếu trần cho phép đến trước dấu hiệu suy giảm, chỉ báo mức ổn định cao nhất và giới hạn phép đo. | [Mốc VPS](#năng-lực-đã-quan-sát) · [Mở rộng](#điều-kiện-mở-rộng) |

### Phạm vi theo chức năng

| Chức năng | Local | VPS hiện có | Việc cần bổ sung |
|---|---|---|---|
| Danh sách sản phẩm | **PASS_LOCAL** nhiều mức. | **PASS_RUNTIME**, 1–4 VU trên Origin. | Dùng lại 14:30. |
| Chi tiết sản phẩm | **PASS_LOCAL** trong Browse, 150/150 assertion ở bài 50 VU. | **PASS_RUNTIME** lịch sử với browser E2E Window B. 15:20 chưa xác minh, chưa có tải nhiều mức trên VPS. | Đọc ledger 15:20 trước khi chọn ca. |
| Tìm kiếm | **PASS_LOCAL** trong Browse và fixture kết quả. | Chưa xác minh 15:20. | Kiểm tên, thương hiệu và rỗng theo scope được duyệt rồi đo nhiều mức. |
| Đăng nhập | **PASS_LOCAL** phạm vi thử; giữ nguyên **FAIL** của lần hồi quy. | **PASS_RUNTIME** một lần trên Origin, chưa có tải Login nhiều mức. | Gộp phép đo Login vào luồng có tài khoản thử riêng cho từng VU nếu phù hợp. |
| Thêm giỏ hàng | **PASS_LOCAL** ở 1 và 2 VU. | **NOT_RUN** trong bộ tải VPS. | Dùng fixture đã cách ly. |
| Cập nhật số lượng giỏ hàng | **PASS_LOCAL** ở test mô phỏng hai tài khoản độc lập. Workload opt-in PATCH 1 → 2, đọc lại và dọn giỏ. Benchmark k6 trên stack thật cho thao tác này chưa chạy. | **NOT_RUN** trong bộ tải VPS. | Dùng workload fixture đã chuẩn bị. Mở scope production chỉ sau khi tách dữ liệu và được duyệt riêng. |
| Checkout | **PASS_LOCAL** COD, 1 và 2 VU. | **NOT_RUN** trong bộ tải VPS. | Gộp với tạo đơn và cleanup sau phê duyệt. |
| Đặt hàng | **PASS_LOCAL** tạo/hủy đơn COD và đối chiếu tồn kho. | **NOT_RUN** trong bộ tải VPS. | Cần phương án cô lập đơn, fulfillment và hoàn tồn kho. |

[Summary 50 VU](../../artifacts/performance/local/load/load-50-1/summary.json) · [Mã Cart/Checkout](../../loadtest/auth-and-checkout.js) · [Cart 2 VU](../../artifacts/performance/local/p7-supplement/p7-cart-02-20261222/summary.json) · [Checkout 2 VU](../../artifacts/performance/local/p7-supplement/p7-checkout-02-20261222/summary.json)

### Đối chiếu chất lượng dữ liệu và bàn giao

- CSV performance có **12 lượt Origin**, gồm **11 PASS, 0 FAIL, 1 ABORTED**, **654/654 HTTP 2xx**, lỗi HTTP gộp **0%**. Trong đó 653 GET danh mục và 1 POST Login. Hai request xác minh/dọn phiên Login nằm ở bằng chứng gốc. 15 request Rate Limiting public và mẫu trình duyệt Window B được lưu riêng, không tính vào 654. Trạng thái ABORTED phản ánh mất telemetry dù 8 request đã gửi đều 2xx.
- CSV telemetry có **724 dòng và 106 dòng host**, gồm 53 snapshot host của 14:30. Bốn CSV đúng header, không trùng khóa. Các bản ghi trả về 14:30 khớp từng cột với bộ chính thức. Bản chính thức thêm một Login và ba dòng telemetry. Biểu đồ stage khớp nguyên byte với archive 14:30; biểu đồ lịch sử khớp số 429 và LCP trong CSV. Bản 09:00 khớp bảy SHA đã ghi. Bản 14:00 khớp tám checksum trong gói. Các giá trị thiếu vẫn để trống.
- Ledger 09:00 ghi Smoke/Baseline COMPLETE. Nhánh ledger trong archive 14:00 vẫn là bản 09:00. Trạng thái 14:00 dựa trên audit WSL do người vận hành cung cấp. Bản 14:30 ghi đúng một reservation và cooldown VERIFIED cho cả bốn stage. Phiên 15:20 chỉ có scope và gói chạy ở Mac. Chưa có ledger/kết quả đã lọc để phân loại từng ca hoặc lập kế hoạch chạy bù.
- Đợt bàn giao bắt đầu từ remote feature `7e40123` và main `9a02cd7`. So sánh SHA worktree bàn giao với remote feature trước và sau push. Dùng [nhánh bàn giao](https://github.com/Gruntttttt/sneakerstore/tree/feature/p5-p7-monitoring-performance) để xem commit mới nhất. Workflow hiện có kích hoạt push trên main và `feature/cicd`; GitHub feature bàn giao nằm ngoài hai ref đó. Giữ nguyên workflow và kiểm tra lại trigger trước bàn giao. [Workflow CI/CD](../../.github/workflows/ci-cd.yml)

### Công việc còn thiếu thực sự

| Nhóm | Mục đích và điều kiện | Cách làm và môi trường | Quyền | Ước lượng | Tiêu chí |
|---|---|---|---|---|---|
| A · REQ-7.2 | Bổ sung luồng còn thiếu theo nhiều mức. List đã đủ, Login chỉ có một lần. | Sau khi đọc ledger, gom ca Detail/Search còn thiếu và luồng Login–Cart–Checkout–Order theo hai mức nhỏ trong WSL, trên VPS qua Origin. | Duyệt cửa sổ, trần request và dữ liệu ghi. Cần tài khoản theo VU, SKU tách khỏi giao dịch thật, cleanup đã duyệt. | 20–35 phút khi fixture sẵn | Assertion và cooldown đạt ở các mức đã duyệt. Cập nhật giỏ, tạo/hủy đơn và tồn kho có log đã lọc. |
| A · REQ-7.4 | Chứng minh tầng hạn chế dưới lưu lượng bất thường. | Đọc lại trace 429 lịch sử. Nếu thiếu, chạy hai ca giới hạn trên ingress/replica cô lập trên VPS từ WSL. | Quyền đọc log và duyệt nguồn tải, scope, cap riêng. | 15–25 phút khi có ingress | Trace gán được tầng Nginx/Express liên quan, đếm 429/5xx, latency, CPU/RAM và hồi phục. |
| A · REQ-7.6 | Xác định ngưỡng chịu tải theo SLO để gắn đề xuất mở rộng với số đo. | Dùng mốc 4 req/s đã đạt. Tăng bậc nhỏ từ WSL trong phạm vi đã duyệt, dừng ở dấu hiệu suy giảm hoặc trần. Dùng tải đại diện và tách cache. | Duyệt bậc tải và gate, có giám sát độc lập. | 20–40 phút cho một cửa sổ an toàn | Có mốc đạt và dấu hiệu suy giảm nếu quan sát được, ghi điều kiện và tài nguyên. Nếu chỉ đạt trần an toàn, tiếp tục đánh dấu **PARTIAL** đối với giới hạn thực. |
| B · Bằng chứng | Biết ca 15:20 nào đã thực hiện. | Đọc ledger/manifest và CSV WSL, nhập đúng các ca đã chạy vào bộ hiện có. | Quyền đọc thư mục kết quả trên WSL. | 5–10 phút | Đối chiếu từng Run ID, reservation, mã lỗi và cooldown. |
| C · Nâng cao | A/B TTL, Cloudflare E2E, stress/spike/soak VPS và chỉ số chi tiết. | Nếu cần, đo A/B TTL trên replica cùng release, workload và quota; giữ snapshot/rollback. Dùng riêng phạm vi E2E cho bài qua edge. | Duyệt riêng tải, cấu hình replica và rollback. | A/B 15–25 phút khi replica đã sẵn | Báo P95/P99, throughput, cache, CPU/RAM và tỷ lệ thay đổi. |

**Mức tối thiểu còn lại:** ba đợt nghiệm thu chính cho Phần 7 và một đối chiếu ledger chỉ đọc. Ca 429 có thể đóng bằng log hiện hữu nếu đủ để quy tầng. Số lượt cụ thể của chức năng và tải tăng dần phụ thuộc kết quả ledger, fixture và giới hạn an toàn. Phần 5 có thể nộp theo đúng sáu yêu cầu hiện tại. Một audit sudo tổng hợp và một đối chiếu lịch sử thông báo giúp hoàn thiện hồ sơ nâng cao.

**Gói nộp:** hai báo cáo chính thức, bốn CSV VPS, CSV local hợp nhất, hai biểu đồ production, artifact fixture/summary có dẫn trong báo cáo, snapshot Monitoring đã lọc và Safety Controller/workload. Giữ archive, manifest/ledger gốc và checksum ở kho riêng để truy vết. Ưu tiên dùng lại 14:30, lượt Login đúng phạm vi một lần, bộ benchmark local và Window A/B. Các lần re-import Grafana hoặc chạy lại Smoke/Baseline/Low/Controlled chỉ cần khi có lý do vận hành hoặc scope mới được duyệt. [Chỉ mục artifact](../../artifacts/performance/README.md) · [Báo cáo Phần 5](PART5_MONITORING_REPORT.md)
