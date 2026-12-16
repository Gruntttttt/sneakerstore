# Bổ sung bằng chứng Cloudflare và WAF riêng cho SneakerStore

Dùng cho mục 2.5 (DNS), 2.6 (SSL/TLS) và 3.5 (Cloudflare, WAF) của báo cáo nghiệm thu `NGHIEM_THU_PHAN2_PHAN3.md`.

Phần A chỉ xem và chụp màn hình, không đổi gì. Phần B là đề xuất WAF, chỉ áp dụng cho hostname `sneakerstore.duonghieuduc.id.vn`, và **chỉ làm khi đã duyệt**.

Tên menu có thể hơi khác tùy phiên bản giao diện Cloudflare. Nếu không thấy đúng tên, tìm mục tương đương được ghi trong ngoặc.

## A. Chụp bằng chứng (chỉ xem)

Lưu ảnh vào `C:\Users\ADMIN\Documents\SneakerStore-LuuTru\toi-uu-2026-12-16\screenshots\cloudflare\` theo đúng tên file bên dưới. Trước khi chụp, che email tài khoản Cloudflare, Account ID, Zone ID và token nếu chúng hiện trên màn hình.

| Bước | Vào đâu | Chụp gì | Tên file | Chứng minh |
|---|---|---|---|---|
| 1 | Trang chủ dashboard → chọn domain `duonghieuduc.id.vn` → **Overview** | Trạng thái **Active**, gói (Free/Pro), 2 nameserver | `cf-01-overview.png` | 2.5: domain quản lý bởi Cloudflare |
| 2 | **DNS → Records**, ô tìm kiếm gõ `sneakerstore` | Bản ghi `sneakerstore`, kiểu `CNAME`, đích `<UUID>.cfargotunnel.com`, **Proxied** (mây cam) | `cf-02-dns-record.png` | 2.5, 3.5: hostname đi qua proxy và Tunnel, không lộ IP gốc |
| 3 | **Zero Trust → Networks → Tunnels** (hoặc Connectors → Cloudflare Tunnels) | Tunnel có ID bắt đầu bằng `a3d56478`, trạng thái **Healthy**, tab Public Hostname chỉ có `sneakerstore.duonghieuduc.id.vn` | `cf-03-tunnel.png` | 3.5: Tunnel riêng của shop |
| 4 | **SSL/TLS → Overview** | Chế độ mã hóa (Full / Full strict) | `cf-04-ssl-mode.png` | 2.6 |
| 5 | **SSL/TLS → Edge Certificates** | Danh sách chứng chỉ (Universal, trạng thái Active, ngày hết hạn) và các mục **Always Use HTTPS**, **HSTS**, **Minimum TLS Version**, **TLS 1.3**, **Automatic HTTPS Rewrites** | `cf-05-edge-certs.png`, `cf-06-edge-settings.png` | 2.6: chứng chỉ do Cloudflare tự gia hạn, chuyển HTTPS ở biên |
| 6 | **Security → WAF** (hoặc Security → Security rules): tab **Custom rules**, **Rate limiting rules**, **Managed rules** | Danh sách rule đang bật và phạm vi áp dụng | `cf-07-waf-custom.png`, `cf-08-waf-ratelimit.png`, `cf-09-waf-managed.png` | 3.5: lọc lưu lượng độc hại |
| 7 | **Security → Events** (hoặc Security → Analytics → Events). Bộ lọc: **Host equals** `sneakerstore.duonghieuduc.id.vn`; thời gian **16/12/2026 12:15–12:20 giờ VN** (05:15–05:20 UTC) | Các sự kiện **Block** của phép thử ngày 16/12 (User-Agent `curl/...`). Bấm mở một sự kiện để thấy tên rule hoặc dịch vụ đã chặn | `cf-10-events-list.png`, `cf-11-event-detail.png` | 3.5: Cloudflare chặn thật, biết rõ rule nào |
| 8 | **Security → Settings** (hoặc Security → Bots) | Security Level, Bot Fight Mode, Browser Integrity Check | `cf-12-security-settings.png` | 3.5: chống bot và DDoS |
| 9 | **Caching → Overview** hoặc **Analytics & Logs → Traffic**, lọc theo host nếu có | Tỷ lệ cache, request được phục vụ từ cache | `cf-13-cache.png` | 3.5: CDN |

Sau khi chụp xong, báo lại để tôi tính checksum và đưa vào bộ bằng chứng.

Bước 7 quan trọng nhất. Hiện ta chỉ biết Cloudflare chặn User-Agent `curl`, nhưng chưa biết rule nào làm việc đó. Rule đó có thể áp dụng cho toàn domain, tức ảnh hưởng cả các Lab, nên phải ghi đúng tên vào báo cáo.

## B. Đánh giá WAF riêng cho hostname SneakerStore

### Hiện trạng đã đo

| Phép thử từ Internet (16/12, 05:17 UTC) | Kết quả | Nơi chặn |
|---|---|---|
| User-Agent `curl` | 403 "Sorry, you have been blocked" | Cloudflare (chưa rõ rule) |
| `/.env`, `/.git/config`, `/xmlrpc.php`, `?f=../../etc/passwd`, `?q=<script>` | 403 | Gateway Nginx của shop (request đã đi tới VPS) |
| `?id=1' OR '1'='1` | 200 | Không nơi nào chặn. Ứng dụng dùng truy vấn tham số hóa nên không bị ảnh hưởng |
| TRACE | 405 | Gateway |

Kết luận: phần lớn lưu lượng xấu hiện vẫn đi tới VPS rồi mới bị chặn. Chặn ngay ở biên Cloudflare sẽ tiết kiệm CPU/RAM cho VPS 1 vCPU và thêm một lớp bảo vệ.

### Khả năng của gói Free (cần xác nhận trên dashboard ở bước 6)

- **Custom rules:** tối đa 5 rule cho cả zone. Các Lab có thể đang dùng một phần, cần đếm trước.
- **Rate limiting rules:** 1 rule, chu kỳ 10 s. Nếu Lab đã dùng thì không thêm được.
- **Managed rules:** chỉ có bộ Free Managed Ruleset. Không có OWASP Core Ruleset hay điểm tấn công (WAF attack score), đó là tính năng của gói trả phí.

### Đề xuất 3 custom rule, đều giới hạn bằng `http.host`

Mọi rule đều bắt đầu bằng `http.host eq "sneakerstore.duonghieuduc.id.vn"` nên **không ảnh hưởng hostname nào của Lab**, và cũng không phải cài đặt toàn domain.

**SS-1 – Chặn đường dẫn dò lỗ hổng** (Action: Block)

```
(http.host eq "sneakerstore.duonghieuduc.id.vn" and not starts_with(http.request.uri.path, "/.well-known/") and (starts_with(http.request.uri.path, "/.") or ends_with(http.request.uri.path, ".php") or http.request.uri.path contains "/wp-" or http.request.uri.path contains "/cgi-bin" or lower(http.request.uri.path) contains "phpmyadmin"))
```

**SS-2 – Chặn phương thức HTTP lạ** (Action: Block)

```
(http.host eq "sneakerstore.duonghieuduc.id.vn" and not http.request.method in {"GET" "HEAD" "POST" "PUT" "PATCH" "DELETE" "OPTIONS"})
```

**SS-3 – Chặn chuỗi tấn công phổ biến trong query** (Action: Block. Có thể dùng Managed Challenge trong tuần đầu để quan sát)

```
(http.host eq "sneakerstore.duonghieuduc.id.vn" and (lower(url_decode(http.request.uri.query)) contains "<script" or lower(url_decode(http.request.uri.query)) contains "union select" or lower(url_decode(http.request.uri.query)) contains "' or '1'='1" or lower(url_decode(http.request.uri.query)) contains "../"))
```

**Tùy chọn – Rate limit đăng nhập ở biên**, chỉ khi zone còn trống rule rate limiting:
- Điều kiện: `(http.host eq "sneakerstore.duonghieuduc.id.vn" and http.request.method eq "POST" and starts_with(http.request.uri.path, "/api/auth/"))`
- Ngưỡng: 10 request / 10 s / IP, chặn 10 s.
- Gateway đã giới hạn 30 request/phút với burst 10, nên rule này chủ yếu để chặn sớm ở biên.

### Đánh giá rủi ro

| Rủi ro | Mức | Xử lý |
|---|---|---|
| Chặn nhầm người dùng thật | Thấp. Website không có đường dẫn `.php`, `/wp-` hay `/.xxx` (trừ `/.well-known/`, đã loại trừ). Ô tìm kiếm có thể chứa `../` hoặc `<script` nhưng không phải tìm kiếm hợp lệ | Bật SS-3 ở chế độ Managed Challenge trước, xem Events 1 tuần rồi mới chuyển sang Block |
| Ảnh hưởng các Lab | Không có, vì rule giới hạn đúng một hostname | Kiểm tra lại các Lab sau khi bật |
| Ảnh hưởng admin hay upload ảnh | Không có. `/api/upload` dùng POST, không bị SS-2 chặn; đường dẫn không khớp SS-1 | Thử upload một ảnh trên trang admin sau khi bật |
| Hết hạn mức 5 custom rule | Phụ thuộc số rule Lab đang dùng | Gộp SS-1 và SS-2 thành một rule nếu cần |
| Rollback | Tức thì | Tắt công tắc rule trên dashboard |

### Cách làm khi được duyệt

1. Vào **Security → WAF → Custom rules → Create rule**, chọn **Edit expression**, dán nguyên biểu thức ở trên, chọn Action, đặt tên `SS-1`, `SS-2`, `SS-3`. Bấm **Deploy**.
2. Chụp màn hình danh sách rule (`cf-14-ss-rules.png`).
3. Báo lại để tôi chạy phép thử từ Internet:
   - Kỳ vọng biên Cloudflare trả **403**: `/.env`, `/.git/config`, `/xmlrpc.php`, `/wp-login.php`, TRACE, `?q=<script>`, `?id=1' OR '1'='1`. Phân biệt với gateway bằng nội dung trang chặn, header `cf-mitigated` và việc request không còn xuất hiện trong log gateway.
   - Kỳ vọng vẫn **200**: `/`, `/products`, một trang chi tiết sản phẩm, `/api/products`, `/api/health`, ảnh `/images/_v/...`.
   - Kiểm tra các Lab bằng `lab-check`.
4. Chụp **Security → Events** lọc theo host để thấy các request bị SS-1, SS-2, SS-3 chặn (`cf-15-ss-events.png`).
