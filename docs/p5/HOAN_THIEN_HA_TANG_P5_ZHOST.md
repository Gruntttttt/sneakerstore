# Hoàn thiện hạ tầng P5 trên VPS Zhost dùng chung

**SneakerStore · Phần 2 triển khai Cloud VPS và phần 3 bảo mật · 14/12/2026, sửa theo review 15/12/2026**
Nhánh `feat/zhost-p5-infra` dựa trên `e44af40`. Bằng chứng từ staging local và hồ sơ khảo sát trước đó. Chưa SSH, chưa triển khai VPS, chưa thay đổi lab, DNS, Tailscale hay Cloudflare.

[Thực hành với MobaXterm](HUONG_DAN_TRIEN_KHAI_P5_MOBAXTERM.md) · [Checklist 14 tiêu chí](CHECKLIST_NGHIEM_THU_P5.md)

## 0. Quyết định bàn giao

| Việc | Kết luận và căn cứ |
|---|---|
| Duyệt mã hạ tầng | **Sẵn sàng để review local.** Đợt 15/12 sửa ba lỗi review: backup mã hóa dưới `ProtectHome=yes`, ngưỡng tài nguyên theo pha, deploy chạy tiếp khi mất SSH. D0–D9 đạt trong một lượt; B1 kiểm backup trong sandbox của unit. Hai lỗi workflow chuyển thành viên 4 (mục 12). Các nhánh đề xuất được xét riêng. |
| Bắt đầu thực hành phần 2–3 | **Đợt S3 (15/12/2026).** Đĩa trên VPS đã đạt (7.080 so với 6.640 MiB). RAM: khi còn lab cũ, máy chưa có shop ở mức bình thường khoảng 1.160 MiB đủ cài kín (1.135) nhưng không đủ bật công khai (1.135 sau khi shop đã chạy, thiếu khoảng 27–49 MiB). Mức thấp nhất 886 MiB không cho cài hay cập nhật. Xem mục 7.2 và 7.2c. |
| Cài kín | **Chưa duyệt theo số liệu hiện có.** `preflight.sh --install` sẽ từ chối máy như hồ sơ cũ. Đo lại nền, xác nhận cửa sổ với chủ lab, kiểm bản phát hành. Không xóa gì của lab để đạt ngưỡng. Giữ profile tunnel tắt và chỉ dùng loopback. |
| Cập nhật, công khai, bán hàng | **Chưa đủ bằng chứng.** Chưa kiểm GHCR, CI thật, DNS, TLS, connector và tải lab đồng thời. CD chưa bật. Đối chứng `ctl1` dừng sớm. k6 auth/checkout trượt cả ba lượt. Không cam kết số người dùng đồng thời hoặc không gián đoạn. |

## 1. Phạm vi phải bảo toàn

Giữ 1 vCPU, 2 GB RAM, 20 GB đĩa, cấu hình swap, SSH 8686 trên Tailscale, Serve, HAProxy 80/443/8404, Apache, MySQL, Grafana 3000, Kuma 3001, Prometheus 9090, exporter 9100, Nginx lab 8096 và tunnel lab5. Giữ nguyên tên miền gốc, www, my, load, lab5 và các subdomain hiện có. Không đổi firewall, SSL/TLS toàn zone, không restart Docker, reboot, prune, xóa log hoặc mượn dung lượng bằng cách dừng lab.

Các script máy riêng trước đây trong `infra/scripts` có rào bảo vệ. Chỉ dùng `infra/zhost` và project Compose riêng `sneakerstore` sau khi xác minh tên không đụng dữ liệu cũ. Khóa vận hành tránh chạy chồng backup, deploy, restore live và watchdog. Vẫn cần đối chiếu mã đáp ứng, nội dung và độ trễ lab trên VPS. Chưa có đo trước/sau trên máy thật.

## 2. Kiến trúc triển khai

```text
Khi được phép công khai
Trình duyệt → HTTPS Cloudflare → tunnel riêng của shop (kết nối ra)
                                      ↓ cloudflared, UID 65532, GID 101
                              unix:/run/gw/gw.sock
                                      ↓
Quản trị → SSH qua Tailscale → 127.0.0.1:8188 → Nginx gateway riêng
                                              ├─ Next.js :3000
                                              └─ Express :4000 → PostgreSQL :5432
```

| Điểm vào | Ranh giới |
|---|---|
| Socket Unix trên volume riêng | Thư mục 0770. Chỉ listener này dùng CF-Connecting-IP. Thiếu nguồn hợp lệ trả 400, Host lạ 444. Chỉ một hostname shop ở ingress, mặc định 404. |
| 127.0.0.1:8188 → 8080 | Điểm vận hành, không tin IP chuyển tiếp từ khách. Dùng cho đường hầm SSH và kiểm tra nội dung. Không mở cổng inbound mới. |
| app và db | Mạng internal, không publish 3000, 4000, 5432. Backend có mạng ra SMTP riêng. Frontend lấy API nội bộ qua tên service. |
| Trần tài nguyên | Dịch vụ shop nằm trong `sneakerstore.slice`. Docker daemon, thao tác host và một số container phụ trợ cần tính ngoài slice. |

## 3. Các vấn đề đã kiểm tra

| Vấn đề | Xử lý trong P5 | Bằng chứng và giới hạn |
|---|---|---|
| HTML 200 nhưng chỉ hiển thị bảng lỗi | Gateway lưu ngắn hạn trang vô danh. Verify đòi đọc trực tiếp, tìm dấu hiệu lỗi, ID thương hiệu từ API và liên kết sản phẩm khi có dữ liệu. Đề xuất 1 sửa luồng fetch/SSR | 0/86 mẫu thiếu nội dung mỗi lượt với bản đề xuất. DB trống chỉ kiểm tra được khung và lỗi. |
| Timeout đọc JSON và Prisma P2024 | Pool ứng dụng 5, timeout pool 10 s. Đề xuất 1 giới hạn đồng thời và gom truy vấn đọc | Ba lượt không thấy P2024, upstream timeout hoặc backend_fetch_failed. Chưa tách được tác động từng thay đổi do ctl1 trượt. |
| Nginx cạn kết nối và CPU bão hòa | 2.048 kết nối/worker, nofile 8.192, upstream FE 8 và BE 24, phản hồi 503 và Retry-After khi bận | Không thấy lỗi worker_connections. Bỏ cache gây nhiều 503 và vẫn có chu kỳ CPU bị throttle. |
| Upload ảnh lớn | Hạ tầng đặt MALLOC_MMAP_THRESHOLD_=131072, đề xuất 1 xếp hàng giải mã | `raw/exp-sharp-mem.log` có 2/3 lần mặc định exit 137, hai lần cấu hình thử exit 0. Upload hỗn hợp ở r1–r3 đạt. |
| Quên mật khẩu và SMTP | Kiểm SMTP STARTTLS, xác thực và nhận thư bằng máy chủ thử, giữ timeout Vitest | 16/16 Vitest mỗi lượt. Chưa chứng minh giao thư đến hộp nhận bên ngoài. |
| Checkout | Giữ ngưỡng gốc. Đề xuất 5–7 thêm kịch bản tài khoản riêng | Lỗi 400/409/429 vẫn vượt ngưỡng. Không kết luận sẵn sàng bán hàng. |

## 4. Thành phần triển khai và trách nhiệm

| Thành phần | File và tác dụng |
|---|---|
| Image | `backend/Dockerfile`, `backend/select.cjs`, `backend/docker-entrypoint.sh` tách runner, migrate, ci và đọc secret file. `frontend/Dockerfile` tạo Next standalone. Runner mặc định được kiểm ở `raw/image-targets.txt`. |
| Dịch vụ | `docker-compose.prod.yml` ghim image nền, giới hạn từng dịch vụ và chỉ publish loopback. Backend, frontend, gateway chạy non-root, read-only. Postgres cần quyền khởi tạo và volume ghi. |
| DB | `infra/postgres` tách ss_owner, ss_app và ss_readonly. pg_hba từ chối superuser TCP. Migrate chạy một lần. Thu hồi quyền ss_app trên bảng lịch sử migration. |
| Reverse proxy | `infra/nginx/shop` cùng `infra/nginx/nginx.conf` giới hạn IP và upstream, kiểm request, micro-cache HTML 5 s, JSON 10 s. Khi lỗi có thể trả dữ liệu cũ lâu hơn. |
| Kết nối ngoài | `infra/cloudflared/config.yml` giữ UUID mẫu. `infra/zhost/env.prod.example` mặc định kín. Chỉ bật tunnel riêng sau duyệt. |
| Vận hành | `infra/zhost` có preflight, make-secrets, deploy, verify, backup, restore và watchdog. Unit, mẫu SSH, sudoers và Fail2ban cần quản trị viên duyệt riêng. |

## 5. Bảo mật và quy trình thay đổi

- Bảo vệ thư mục cha bằng quyền root, dùng file bí mật 0400 đúng UID. Môi trường sản xuất và manifest hiện hành chỉ quản trị viên đọc. Token đọc GHCR đi qua stdin, không được ghi vào manifest. Phần nhận lệnh chuyển token cho worker qua một tệp 0600 trên tmpfs `/run/sneakerstore`, worker đọc rồi xóa ngay khi khởi động. Dùng config Docker tạm, dọn theo trap khi thoát.
- Deploy tách hai phần. Lệnh SSH hoặc MobaXterm chỉ kiểm manifest, giao lượt chạy cho worker tách rời (unit tạm `sneakerstore-deploy-<run>` của systemd) rồi hiển thị log. Mất kết nối chỉ làm dừng phần hiển thị. Worker giữ khóa vận hành suốt lượt chạy, ghi `/var/lib/sneakerstore/deploy/<run>.{env,log,pid,rc}` quyền 0600, tự khôi phục bản đang chạy khi lỗi. Lượt bị giết không để lại `rc` thì các lượt sau bị từ chối cho tới khi quản trị viên kiểm tra và chạy `--ack-interrupted`. Tài khoản CI vẫn chỉ gọi được `--manifest-stdin`.
- Chỉ nhận ba image đúng vai trò thuộc `ghcr.io/gruntttttt/sneakerstore-…`, digest SHA-256 và APP_VERSION. Không nhận khóa lặp. Cần kiểm nguồn build và tính tương thích schema trước khi duyệt digest. Xác minh digest không chứng minh nguồn phát hành đáng tin.
- Chỉ đổi SSH sau khi kiểm khóa ở phiên thứ hai, quyền sudo, đường cứu hộ và quyền truy cập lab. Fail2ban dùng jail sshd chung nên không ghi đè chính sách cũ. CI được tách thành đề xuất người 4.
- Không đưa bí mật vào ảnh. Bản sao lưu dùng public key GPG nếu có, khóa riêng giữ trên PC. Đối chiếu checksum đủ cả hai tệp và phục hồi thử ở môi trường tách biệt.

## 6. Kiểm thử

### 6.1. Cách đọc số liệu

Docker Desktop Linux amd64, cgroup v2. Slice `p5sim.slice` ghim CPU logic 3, quota 85000/100000, RAM 788529152 byte, swap 0. k6 nằm ngoài slice. Nginx giả lập edge, TLS tự ký và header khách đi qua socket. Multi mô phỏng nhiều IP theo kết nối, single dùng chung IP, nocache dùng cookie để bỏ cache HTML. Không mô phỏng được tranh chấp với lab, CPU steal, RTT Internet, SSD và chi phí connector thật.

Ba lượt `r1 → r2 → r3` chạy tuần tự với bộ `c` gồm hạ tầng và bản ứng dụng đề xuất của người 1. Dùng lại log gốc, không chạy lại ba lượt hay thay ngưỡng. Phần xác minh cache, preflight và watchdog hoàn thiện sau các lượt này được kiểm riêng. Cấu hình không khớp hoàn toàn với một lượt hồi quy đầy đủ của HEAD cuối.

**Đối chứng ctl1 trượt.** Sau migrate và seed thành công, `up --wait` báo `p5ctl1-backend-1 is unhealthy` ở +25,3 s. `logs/run-all.log` ghi exit 0 nhưng `logs/run-ctl1.log` cùng `raw/ctl1/events.jsonl` có FATAL, không có kết quả tiếp theo. D1 với image i hiện có qua smoke test. Điều này không giải thích chắc chắn nguyên nhân lần cũ hoặc thay thế đối chứng dưới tải. Không đưa ctl1 vào bảng như một lượt có 0 lỗi.

### 6.2. Chức năng

| Hạng mục | r1 | r2 | r3 |
|---|---|---|---|
| Bản chạy | hạ tầng + patch người 1 | hạ tầng + patch người 1 | hạ tầng + patch người 1 |
| Tổng kiểm tra do harness ghi nhận | 54/54 | 54/54 | 54/54 |
| QA HTTP toàn site | 56/56 | 56/56 | 56/56 |
| DOM sau hydration (sản phẩm / tìm kiếm) | 4/4 đạt (n=12 / n=5) | 4/4 đạt (n=12 / n=5) | 4/4 đạt (n=12 / n=5) |
| Probe kiểu P4: request lỗi / tổng | 0/278 | 0/278 | 0/278 |
| Probe p95 / p99, ms | 256,1 / 861,6 | 114,3 / 487,1 | 95,7 / 344,4 |
| SSR 200 nhưng thiếu nội dung | 0/86 | 0/86 | 0/86 |
| Upload (img2, img4, mixed, ảnh thật): lỗi | 0/50 | 0/50 | 0/50 |
| Upload 4 ảnh 16 MP song song p95, ms | 1216 | 678 | 597,8 |
| Tạo admin qua TTY | ADMIN | ADMIN | ADMIN |
| SMTP (TLS, auth, nhận thư) | đạt | đạt | đạt |
| Migration chạy lại | idempotent | idempotent | idempotent |
| Cô lập DB, bí mật, quyền | 14/14 | 14/14 | 14/14 |
| Vitest backend (timeout mặc định) | 16/16 | 16/16 | 16/16 |
| Nginx `worker_connections` không đủ | 0 | 0 | 0 |
| Prisma P2024 | 0 | 0 | 0 |
| Nginx upstream timed out | 0 | 0 | 0 |
| Frontend `backend_fetch_failed` | 0 | 0 | 0 |
| PostgreSQL FATAL ngoài dự kiến | 0 | 1 | 1 |
| Thời lượng lượt, phút | 26,6 | 26 | 25,5 |

Trong 54 kiểm tra có các nhóm con như DOM và cô lập nên không cộng các dòng thành tổng mới. `checks.log` riêng có 28 ca mỗi lượt. Hai dòng PostgreSQL FATAL ngoài nhóm thử từ chối là “the database system is starting up” ở r2 và r3 trong thời gian diễn tập crash. Giữ nguyên số đếm. Lint frontend ghi 14 cảnh báo, 0 lỗi, typecheck thành công.

### 6.3. k6 và phân loại lỗi

**Ngưỡng gốc.** Browse yêu cầu p95 dưới 1.500 ms và lỗi dưới 5%. Auth yêu cầu p95 dưới 2.000 ms và lỗi dưới 10%. Stress chỉ xét p95 dưới 3.000 ms. Rate-limit yêu cầu hơn 10 phản hồi 429. Từ “đạt” ở bảng là đạt điều kiện khai báo của script. Hai kịch bản stress nocache và single vẫn mất nhiều request. Bốn file gốc không bị sửa. Biến thể independent là phép thử thêm. Biến thể customers chưa chạy.

| Kịch bản · edge | r1 | r2 | r3 |
|---|---|---|---|
| auth-and-checkout-independent-multi | trượt · lỗi 12,2 % · p95 52 / p99 107,6 ms · 410 req | trượt · lỗi 12,2 % · p95 57,9 / p99 142,1 ms · 410 req | trượt · lỗi 12,2 % · p95 67,2 / p99 115 ms · 410 req |
| auth-and-checkout-multi | trượt · lỗi 25,8 % · p95 55,5 / p99 151,7 ms · 333 req | trượt · lỗi 26 % · p95 61,7 / p99 163,9 ms · 331 req | trượt · lỗi 26,3 % · p95 53,9 / p99 151,3 ms · 334 req |
| auth-and-checkout-single | trượt · lỗi 61,1 % · p95 112,8 / p99 145,7 ms · 131 req | trượt · lỗi 60,3 % · p95 108,5 / p99 141,4 ms · 131 req | trượt · lỗi 55,8 % · p95 57,8 / p99 117,2 ms · 138 req |
| browse-and-search-multi | **đạt** · lỗi 0 % · p95 2,5 / p99 5,7 ms · 9820 req | **đạt** · lỗi 0 % · p95 2,2 / p99 11,4 ms · 9820 req | **đạt** · lỗi 0 % · p95 1,6 / p99 3,7 ms · 9848 req |
| browse-and-search-nocache | trượt · lỗi 20,8 % · p95 307,1 / p99 444,7 ms · 7948 req | trượt · lỗi 17,9 % · p95 258,5 / p99 361,5 ms · 8144 req | trượt · lỗi 16,4 % · p95 228,8 / p99 328,3 ms · 8300 req |
| rate-limit-test-single | **đạt** · lỗi 62,3 % · p95 1,1 / p99 1,7 ms · 901 req | **đạt** · lỗi 62,2 % · p95 0,7 / p99 1,2 ms · 900 req | **đạt** · lỗi 62,2 % · p95 0,7 / p99 1,3 ms · 900 req |
| stress-test-multi | **đạt** · lỗi 0 % · p95 1,7 / p99 3,5 ms · 34846 req | **đạt** · lỗi 0 % · p95 2,3 / p99 4,7 ms · 34824 req | **đạt** · lỗi 0 % · p95 2,1 / p99 4,6 ms · 34834 req |
| stress-test-nocache | **đạt** · lỗi 28 % · p95 101,1 / p99 183,5 ms · 32602 req | **đạt** · lỗi 26,7 % · p95 93,5 / p99 164,9 ms · 32714 req | **đạt** · lỗi 25,4 % · p95 81,1 / p99 143 ms · 32918 req |
| stress-test-single | **đạt** · lỗi 82,1 % · p95 1,8 / p99 3,5 ms · 34848 req | **đạt** · lỗi 82,1 % · p95 1,6 / p99 3,1 ms · 34856 req | **đạt** · lỗi 82,1 % · p95 2 / p99 3,5 ms · 34852 req |

**Phân loại theo gateway.** Mã 400 ở cart và 409 ở orders phù hợp với tình huống dùng chung tài khoản. Login phát sinh 429. Bản independent có 50 lần 429/410 request mỗi lượt, phù hợp giới hạn 10 checkout/phút/IP của ứng dụng. Không nới giới hạn để đổi kết quả. Các lượt bỏ cache HTML có 503 khi upstream trả 502. Rate-limit single ghi 561/560/560 lần 429 đúng mục đích thử.

| Kịch bản · edge | r1 | r2 | r3 |
|---|---|---|---|
| auth-and-checkout-independent-multi | log đã xoay vòng (xem ghi chú r1) | 50× POST /api/orders s=429 (upstream 429) | 50× POST /api/orders s=429 (upstream 429) |
| auth-and-checkout-multi | log đã xoay vòng (xem ghi chú r1) | 62× POST /api/cart s=400 (upstream 400)<br>18× POST /api/auth/login s=429 (upstream 429)<br>6× POST /api/orders s=409 (upstream 409) | 61× POST /api/cart s=400 (upstream 400)<br>20× POST /api/auth/login s=429 (upstream 429)<br>7× POST /api/orders s=409 (upstream 409) |
| auth-and-checkout-single | 10× 400, 4× 409, 66× 429 | 56× POST /api/auth/login s=429 (upstream -)<br>10× POST /api/cart s=400 (upstream 400)<br>10× POST /api/auth/login s=429 (upstream 429)<br>3× POST /api/orders s=409 (upstream 409) | 56× POST /api/auth/login s=429 (upstream -)<br>10× POST /api/auth/login s=429 (upstream 429)<br>6× POST /api/orders s=409 (upstream 409)<br>3× POST /api/cart s=400 (upstream 400)<br>2× POST /api/orders s=429 (upstream 429) |
| browse-and-search-multi | log đã xoay vòng (xem ghi chú r1) | không có | không có |
| browse-and-search-nocache | log đã xoay vòng (xem ghi chú r1) | 736× GET /products/:slug s=503 (upstream 502)<br>723× GET / s=503 (upstream 502) | 690× GET /products/:slug s=503 (upstream 502)<br>668× GET / s=503 (upstream 502) |
| rate-limit-test-single | 561× 429 | 560× GET /api/products s=429 (upstream -) | 560× GET /api/products s=429 (upstream -) |
| stress-test-multi | log đã xoay vòng (xem ghi chú r1) | không có | không có |
| stress-test-nocache | 9126× GET /products s=503 (upstream 502) | 8733× GET /products s=503 (upstream 502) | 8360× GET /products s=503 (upstream 502) |
| stress-test-single | 28623× 429 | 14893× GET /api/products s=429 (upstream -)<br>13736× GET /products s=429 (upstream -) | 14892× GET /api/products s=429 (upstream -)<br>13735× GET /products s=429 (upstream -) |

Log gateway r1 đã xoay vòng ở một số bước. Phân loại independent r1 dựa vào ghi chú thủ công `raw/r1/k6-r1-status-notes.txt`, thiếu bản dump gốc. Không suy diễn chi tiết những dòng còn trống. r2 và r3 có tệp trạng thái theo từng bước.

### 6.4. Tài nguyên đo trên staging

| Chỉ số | r1 | r2 | r3 |
|---|---|---|---|
| Slice: RAM đỉnh lấy mẫu 0,5 s / trần, MiB | 463,1 / 752 | 461,8 / 752 | 466,1 / 752 |
| Slice: RAM nghỉ sau khởi động, MiB | 250,9 | 252,9 | 252 |
| Slice: OOM kill trong lượt | 0 | 0 | 0 |
| Slice: CPU dùng, giây (trên thời lượng lượt) | 259,5 s / 26,6 phút | 242,5 s / 26 phút | 222,5 s / 25,5 phút |
| Slice: chu kỳ bị throttle | 9,9 % (19 s) | 9,2 % (17,4 s) | 8,5 % (14,5 s) |
| Slice: CPU trung bình lúc nocache (browse / stress) | 65,9 % / 60,7 % | 63,4 % / 59,2 % | 60,1 % / 57,3 % |
| postgres: RAM đỉnh lấy mẫu / trần, MiB · OOM | 97 / 160 · 0 | 100 / 160 · 0 | 100,2 / 160 · 0 |
| backend: RAM đỉnh lấy mẫu / trần, MiB · OOM | 182,1 / 256 · 0 | 174,6 / 256 · 0 | 153,6 / 256 · 0 |
| frontend: RAM đỉnh lấy mẫu / trần, MiB · OOM | 121,2 / 192 · 0 | 119,1 / 192 · 0 | 118,2 / 192 · 0 |
| gateway: RAM đỉnh lấy mẫu / trần, MiB · OOM | 12,5 / 48 · 0 | 11,5 / 48 · 0 | 12,7 / 48 · 0 |
| edge-sim: RAM đỉnh lấy mẫu / trần, MiB · OOM | 11,5 / 96 · 0 | 11,2 / 96 · 0 | 11,3 / 96 · 0 |

Các đỉnh lấy mẫu từng dịch vụ không nhất thiết cùng lúc. Chỉ dùng dòng slice cho đỉnh tổng. OOM và throttle được tính theo chênh lệch bộ đếm trong lượt. Không lấy đỉnh edge-sim thay cho cloudflared.

### 6.5. Phục hồi sau crash

| Dịch vụ bị SIGKILL | r1 | r2 | r3 |
|---|---|---|---|
| backend | healthy lại sau 6,2 s<br>/api/health: 2 lỗi trong 1,3 s | healthy lại sau 6,2 s<br>/api/health: 2 lỗi trong 0,3 s | healthy lại sau 6,1 s<br>/api/health: 2 lỗi trong 0,3 s |
| frontend | healthy lại sau 6,1 s<br>không request nào lỗi | healthy lại sau 5,9 s<br>không request nào lỗi | healthy lại sau 5,8 s<br>không request nào lỗi |
| postgres | healthy lại sau 6,7 s<br>/api/health: 1 lỗi trong 0 s | healthy lại sau 6,5 s<br>/api/health: 5 lỗi trong 1 s | healthy lại sau 6,3 s<br>/api/health: 4 lỗi trong 0,8 s |
| gateway | healthy lại sau 7,9 s<br>/products: 9 lỗi trong 2,1 s<br>/api/products?limit=4: 9 lỗi trong 2,1 s<br>/api/health: 9 lỗi trong 2,1 s | healthy lại sau 7,1 s<br>/products: 6 lỗi trong 1,3 s<br>/api/products?limit=4: 6 lỗi trong 1,3 s<br>/api/health: 6 lỗi trong 1,3 s | healthy lại sau 7,1 s<br>/products: 6 lỗi trong 1,3 s<br>/api/products?limit=4: 6 lỗi trong 1,3 s<br>/api/health: 6 lỗi trong 1,3 s |

Khoảng lỗi đo từ mẫu lỗi đầu tới mẫu cuối. Một mẫu đơn lẻ có độ rộng bằng 0. Không diễn giải là dịch vụ luôn khả dụng. Probe trang có thể nhận HTML cache.

### 6.6. Backup và restore

| Chỉ số | r1 | r2 | r3 |
|---|---|---|---|
| Backup (pg_dump + uploads, sha256), s | 3,5 | 2,9 | 2,2 |
| Restore live (dữ liệu bị cố ý làm hỏng), s | 19,2 | 13,9 | 13,5 |
| Restore verify vào PostgreSQL tạm, bản gpg, health sau restore | đạt | đạt | đạt |

Mỗi lượt có dump PG, tar uploads, checksum, thử GPG, phục hồi vào DB rỗng và khôi phục live trên dữ liệu thử. Ví dụ r1 đối chiếu 24 sản phẩm, 71 đơn và 16 tệp ảnh. PostgreSQL có snapshot riêng, tar uploads thực hiện sau đó. Cần ngừng ghi khi cần nhất quán giữa DB và ảnh. D2/D3/D6 dùng backup local không mã hóa để diễn tập chuyển bản.

Sau sửa lỗi 1 (15/12), hai bài chạy lại trong lượt diễn tập cuối:

| Bài | Kết quả |
|---|---|
| B1, sandbox của `sneakerstore-backup.service` (WSL Ubuntu 22.04, `systemd-run` với các thuộc tính [Service] của unit) | Bản 710972e: rc 2, `gpg: Fatal: can't create directory '/root/.gnupg': Read-only file system`, thư mục backup rỗng. Bản sửa: rc 0, `db.dump.gpg` 28.332 byte, `uploads.tgz.gpg`, `.sha256`, đều 0600, không còn thư mục tạm. Giải mã bằng khóa operator ngoài unit, checksum đạt, restore verify 23 bảng, 24 sản phẩm, 178 biến thể |
| B2, bài backup/restore đầy đủ với script đã sửa (Git Bash) | Backup rõ 5,0 s, restore verify đạt. Backup mã hóa (chỉ có khóa công khai), giải mã nơi khác, checksum và verify đạt. Restore live sau khi cố ý làm hỏng dữ liệu 19,0 s, API 200, `ss_app` vẫn không chạm được bảng migration. Giữ 7 bộ |

Bằng chứng: `raw/deploy-drill/backup-protecthome.log`, `backup-restore.log`. Lượt B1 đầu đặt khóa thử dưới `/var/tmp`, bị `PrivateTmp=yes` che nên cho kết quả giả. Đã loại và lưu ở `backup-protecthome-8-invalid-privatetmp.log` (mục 9).

### 6.7. Diễn tập D0–D9

Lượt cuối ngày 14/12/2026 (UTC) từ 17:19:16 tới 17:29:15, chạy với mã của ba commit sửa lỗi. Dùng project `p5dep`, registry tạm tại 127.0.0.1:5055 và cổng vận hành 127.0.0.1:8188. Không dùng registry bên ngoài. `raw/deploy-drill/drill.log` có `DEPLOY_DRILL_OK`, mã thoát 0, teardown `left: containers=[] registry=[] images=[]`. Lượt trên 710972e: `710972e-drill.log`. Các lượt hỏng giữ theo số: `drill-6` (D6/D7 trước sửa), `drill-7` (thư mục riêng trên NTFS), `drill-8` (B1 giả, phần nhận lệnh không tự thoát), `drill-9` (gpg-agent của B2).

| Ca | Kết quả cuối | Thời gian và gián đoạn quan sát được |
|---|---|---|
| D0 | Đạt. Từ chối 7 manifest sai và rollback khi chưa có lịch sử. Không tạo container ứng dụng | Khóa lạ, tag, version sai, repo lạ, khóa trùng, sai vai trò, thiếu migrate |
| D1 | Đạt. Bản v1 trên DB trống, chưa có previous. Nạp dữ liệu chỉ ở staging rồi kiểm lại | 34 s. API và frontend cùng v1 |
| D2 | Đạt. Backup 23 bảng, migrate v2, giữ v2/v1, đủ 6 tham chiếu, dọn image cũ | 29 s. API 2/62 mẫu lỗi (một 000, một 503), trang 0/62 |
| D3 | Đạt tình huống lỗi chủ đích. Dùng backend thay frontend, Compose báo unhealthy, deploy trả 1 và tự dựng lại v2. Previous vẫn v1 | 96 s. API 2/209 lỗi (000), trang 0/209. Hai mẫu lỗi cách nhau khoảng 65 s, không phải mất dịch vụ liên tục |
| D4 | Đạt. Operator quay v2 về v1, mốc trước thành v2 | 15 s. API 1/29 lỗi, trang 0/29 |
| D5 | Đạt. Rollback lần hai về v2, mốc trước là v1 | 15 s. Không có chuỗi probe riêng |
| D6 | **Đạt.** Gửi lại v2 qua stdin, đảo thứ tự khóa. So từng manifest và kiểm đủ 6/6 digest của hai bản sau cleanup. Current v2, previous v1 | 24 s. API 0/53 lỗi, trang 0/53. Vẫn có backup và bước migrate |
| D7 | **Đạt.** Cả docker-init và next-server chuyển sang trạng thái T. Watchdog khởi động lại một lần, StartedAt thay đổi. Thêm hai mốc giả lập rồi treo lần nữa, watchdog từ chối lần thứ tư | Unhealthy sau 55 s, healthy 6 s sau restart. Lần sau unhealthy sau 54 s. Chủ động SIGCONT, 14 s về healthy và verify v2 đạt |
| D8 | **Đạt.** Client đọc 3 dòng rồi đóng pipe giữa lúc nâng cấp v2 → v1. Phần nhận lệnh thoát lúc 17:26:03, lượt vẫn chạy; worker tự backup (17:26:05), migrate, đổi container, verify. Current v1, previous v2 | Kết quả rc 0 sau 26 s nữa. API 1/61 lỗi (000), trang 0/61 |
| D9 | **Đạt.** Client đóng pipe khi gửi bản hỏng. Phần nhận lệnh thoát, worker phát hiện bản v3 không verify được, tự dựng lại v1. Manifest giữ v1/v2 | Kết quả rc 1 sau 96 s nữa. API 5/182 lỗi (một 000, bốn 503), trang 0/182 |

Trong D2, D3, D4, D8, D9 có tổng cộng 6 lần curl không hoàn tất (000) và 5 lần 503 ở API. Trang sản phẩm có thể được cache che gián đoạn. Verify yêu cầu X-Cache BYPASS trên năm đường dẫn, kiểm DB cùng phiên bản live của API và frontend. D7 gọi script trực tiếp. Timer thật có thể chờ thêm một chu kỳ hai phút. Không lấy RestartCount làm bằng chứng duy nhất vì lệnh restart thủ công không tăng bộ đếm. D8/D9 trên Git Bash dùng nhánh nohup và chạy không khóa (chỉ cho staging P5). Nhánh systemd-run và khóa thật được kiểm ở `raw/deploy-detach/detach-test.log` (mục 6.8).

### 6.8. Kiểm tra cấu hình và giới hạn

| Kiểm tra | Kết quả |
|---|---|
| Ubuntu thử, sshd và sudoers | `sshd -t`, `sshd -T`, `visudo -cf` đạt. Cổng 8686, publickey, root no. ssdeploy chỉ có deploy --manifest-stdin. |
| Fail2ban và systemd | 3/3 dòng mẫu khớp, nftables 8686. Có cảnh báo allowipv6 mặc định auto. Verify unit rc 0 kèm cảnh báo file slice có bit thực thi khi thử. Hướng dẫn cài 0644. Backup 03:30 Asia/Ho_Chi_Minh, có độ trễ ngẫu nhiên tối đa 10 phút. |
| Quyền bí mật | `make-secrets-test.log` kiểm UID, quyền, hành vi giữ file cũ và từ chối JSON sai. Git Bash báo release.env 644 trên Windows, cần xác minh 0600 khi cài Linux. |
| Bash, ShellCheck | Tám script qua ShellCheck mức warning, xem `raw/config-tests/shellcheck-final.txt`. Git Bash thiếu flock nên chỉ cho phép bỏ khóa ở staging P5. |
| Cổng điều kiện | `raw/config-tests/host-gates.txt`: 19 ca ngưỡng theo bốn pha (biên đạt và biên trượt 1 MiB của RAM và đĩa, swap, dư địa migration, cảnh báo rollback, thử lại sau lần cài lỗi, ngưỡng cũ 1.183/5.360 nay bị từ chối). Ubuntu 24.04 cô lập, `--network none`, docker giả. Kiểm thêm: khóa đang bận, parser nhận đúng repo và từ chối owner khác, lượt mất kết quả bị chặn tới khi `--ack-interrupted`. Bản 710972e: `host-gates-710972e.txt`. |
| Deploy tách rời | `raw/deploy-detach/detach-test.log`, Ubuntu 22.04 WSL có systemd, chạy root, `systemd-run` và `flock` thật, docker giả có bước chậm. A–G đạt: worker là unit riêng trong system.slice, giữ khóa khi client đã rời; ca A, C, G chỉ đóng pipe, phần nhận lệnh tự thoát trong 1 s; token đọc 31 byte rồi xóa, không có trong log; bản hỏng tự khôi phục; hai lượt tuần tự; kill -9 không để lại kết quả, khóa được nhả, lượt mới bị chặn tới khi xác nhận; nhánh setsid. Các file lượt chạy 0600. Không còn unit hay thư mục tạm. |
| Backup trong sandbox unit | B1 `raw/deploy-drill/backup-protecthome.log`: thuộc tính [Service] của `sneakerstore-backup.service` (trừ ExecStart, Slice) qua `systemd-run` trên WSL. /root rỗng, chỉ đọc, HOME không đặt. Bản 710972e rc 2 với `can't create directory '/root/.gnupg'`, không để lại file. Bản sửa tạo bộ `.gpg` 0600, không để lại thư mục tạm; giải mã ngoài unit, checksum và restore verify đạt. |
| Dọn staging | `raw/deploy-drill/cleanup.txt` sau lượt cuối: không còn container, volume, network `p5dep` hay tham chiếu `localhost:5055`. Giữ 10 tag nguồn `localhost/p5:*` và các lab khác. WSL không còn unit `sneakerstore-deploy-*` hay thư mục tạm. Bản 710972e: `710972e-cleanup.txt`, kèm cgroup mô phỏng đã gỡ. |

## 7. Ngân sách tài nguyên trên Zhost

### 7.1. Số liệu đầu vào

Hai tài liệu khảo sát tại kho chính, `docs/DANH_GIA_VPS_THUC_TE_VA_TAI_NGUYEN.md` và `docs/TOI_UU_SNEAKERSTORE_VPS_ZHOST_HIEN_TAI.md`, cho thấy MemAvailable khoảng 1.088–1.126 MiB, trống 5,3 GiB xấp xỉ 5.427 MiB. Docker, containerd và log cùng filesystem. Swap đã dùng khoảng 518/2.047 MiB. Chín mẫu CPU cho trung bình 91,8% idle, chưa đại diện giờ bận. Đây là dữ liệu cũ, chưa đo lại qua SSH. Ngân sách dưới đây tính lại cho P5 và là giả định vận hành để duyệt.

### 7.2. CPU và RAM

| Khoản | Ngân sách và quyết định |
|---|---|
| CPU | Tổng shop tối đa 0,85 vCPU theo chu kỳ, CPUWeight 80, IOWeight 50. Quota riêng của PG/API/FE/gateway/connector lần lượt 0,60/0,75/0,75/0,40/0,40. Không cộng thành công suất. 15% còn lại không bảo đảm độ trễ của lab. Không build trên VPS. |
| RAM | Đợt S3 (15/12/2026): PG 144 + API 224 + frontend 160 (heap 104) + gateway 32 = **560 MiB** khi kín. Connector 64 chỉ cộng khi bật tunnel bằng drop-in `sneakerstore.slice.d/20-public.conf`, thành **624 MiB**. MemorySwapMax 0. Migrate tối đa 192 MiB trong cùng trần. Helper của backup/restore chạy trong slice, 64 MiB. |
| Dự phòng lab | 367 MiB cho lab6 tăng tới tổng giới hạn của nó. Không lấy lại RAM lab đã dùng. |
| Ngoài slice | HOST_RUN 64: daemon tăng thêm khi shop chạy (đo lúc yên +35–41 MiB) và bộ nhớ kernel của slice không nằm trong anon (~23 MiB). HOST_PULL **144**: daemon, worker, page cache bẩn và trang lab bị đẩy ra swap khi tải image. Bản `69afdec` dùng 256 là ước lượng chưa đo. Đo chặt trên staging 1 vCPU/2 GiB qua 5 lần cập nhật được 76–129 MiB, cộng 12% thành 144. Đây là mức hạ so với 256, dựa trên số đo, và có pull guard làm chốt an toàn khi thực tế vượt. |
| Quy đổi | Preflight so **MemAvailable + A**, A là `anon` của slice. Bộ nhớ kernel của shop không được cộng lại nên phép so nghiêng về chặt. Ngưỡng là ngưỡng của máy khi chưa có shop. |
| Chốt chặn | `guard.sh` chạy 20 s một lần, ngoài slice. Khi MemAvailable < 367, hoặc PSI full ≥ 10% trong lúc MemAvailable < 734, nó chỉ dừng shop và ghi chốt. Trong lúc pull, deploy tự hủy khi MemAvailable + A < trần slice + 367. |

| Pha (`preflight.sh`) | RAM, kín / công khai | Đĩa | Hậu quả khi trượt |
|---|---|---|---|
| Cài mới `--install` | ≥ 560 + 367 + 144 + 64 = **1.135** / 1.199 | **6.640** | Không cài |
| Cập nhật, bật tunnel `--update` | ≥ 560 + 367 + 144 = **1.071** / **1.135**. Phần slice không thu hồi được ≤ trần − 256 cho migrate | 4.720, hoặc 5.360 khi chưa có bản trước | Không cập nhật, bản đang chạy giữ nguyên |
| Cập nhật có đổi image nền (PostgreSQL/Nginx chưa có trên máy) | ≥ 560 + 367 + 265 = **1.192** / 1.256 (HOST_PULL_BASE 265 = đỉnh cài 237 + 12%). Preflight tự nhận ra và cảnh báo | Như cập nhật | Cửa sổ bảo trì, hoặc dừng shop trước khi tải |
| Vận hành `--operate` | FAIL dưới **367**. WARN dưới 991 / 1.055 | FAIL dưới 1.536 | Dừng shop theo mục 9 |
| Khởi động lại sau guard `--start` | FAIL dưới **991** / 1.055 (yêu cầu cứng) | FAIL dưới 1.536 | Giữ shop dừng |
| Rollback `--rollback` | Như vận hành, không tải image | Như vận hành | Không đổi bản |

Chuỗi đĩa nhất quán: cài ở 6.640 thì còn ít nhất 5.360 sau khi tải bộ chạy 1.280, đủ cho lần cập nhật đầu. Lần đó giữ thêm một bản (640), còn 4.720 cho mỗi lần sau, vì sau mỗi lần cleanup chỉ còn bản hiện tại và bản trước. Thử nghiệm ranh giới từng pha: `raw/config-tests/host-gates.txt` (19 ca ngưỡng, gồm ngưỡng cũ 1.183/5.360 nay bị từ chối). Bản 710972e: `host-gates-710972e.txt`.

Ranh giới ±1 MiB của các ngưỡng trên: 19/19 ca đúng trên staging. Mức 1.375 MiB cũ không còn dùng vì hai thay đổi có số đo: trần slice 752 xuống 560/624, và HOST_PULL 256 (ước lượng) xuống 144 (đo được, mức đo tạm 128 bị nâng lên sau khi thấy đỉnh 129). Dự phòng lab 367 và ngưỡng dừng 367 không đổi.

**Cài mới đo chặt 237 MiB ngoài slice** (gồm image nền PostgreSQL, Nginx, cloudflared). Con số này lớn hơn HOST_PULL + HOST_RUN = 208 nhưng vẫn nằm trong ngân sách cài, vì lúc tải shop chưa chạy: slice gần như trống (tối đa 127 MiB ở cùng thời điểm), tổng 237 + 127 = 364 MiB so với phần dành cho shop 560 + 144 + 64 = 768 MiB. Khi **cập nhật có đổi image nền** (đổi `docker-compose.prod.yml`), việc tải giống cài mới trong lúc shop đang chạy và có thể ở trần: 560 + 367 + 237 = 1.164 MiB kín, 624 + 367 + 237 = 1.228 công khai; cộng cùng dự phòng 12% như HOST_PULL thành **1.192 / 1.256**. Preflight `--update` tự dùng mức này khi image PostgreSQL/Nginx đã ghim chưa có trên máy. Image connector không tính vào đây (riêng nó đo 31 MiB). Pull guard vẫn hủy nếu thiếu. Khởi động lại shop sau khi guard dừng dùng `--start`, yêu cầu cứng ngân sách vận hành.

### 7.2c. Kết quả đợt S3 trên staging (15/12/2026)

Máy ảo KVM 1 vCPU, 2.048 MiB (MemTotal 1.967 MiB), swap 2 GiB, Ubuntu 24.04.5, kernel 6.8.0-155, Docker 29.1.3 với containerd image store. Lab giả lập gồm MySQL 8, Apache/PHP sau HAProxy và lab6 (Grafana, Uptime Kuma, Prometheus, node-exporter, Nginx) với cùng giới hạn như VPS. VM được hiệu chỉnh về MemAvailable khoảng 1.160 MiB, swap đã dùng khoảng 600 MiB như VPS. Đây là mô phỏng, không phải số đo trên VPS.

| Hạng mục | Kết quả |
|---|---|
| r1–r3 (bản c, đề xuất thành viên 1, chỉ dùng trên staging) và r4 (bản i) | Cài từ máy trống, cập nhật và rollback đều đạt. Không OOM, không container khởi động lại, lab probe 0 lỗi. Slice đỉnh 228 MiB không thu hồi được (current 346). |
| k6 | Tương đương P5 gốc: lỗi chỉ là 503 cắt tải SSR có chủ đích và 429 giới hạn tốc độ. Stress nocache 29,6–35,3% (P5 gốc 25,4–28%). |
| D0–D9, B2 | DRILL_OK |
| G1, G2 | Guard chỉ dừng shop khi MemAvailable < 367. Pull guard hủy cập nhật trước mọi thay đổi. |
| W1: máy chưa có shop chỉ còn 886 MiB | Cập nhật và deploy bị từ chối. Shop vẫn phục vụ k6 với 0% lỗi. Guard không kích hoạt. |
| W2, W3: lab6 khởi động lại, MySQL đọc lại từ swap | Shop không lỗi, guard không kích hoạt |
| Chi phí ngoài anon khi shop chạy yên | 52–74 MiB. Ngay sau pull, dockerd giữ thêm tới khoảng 115 MiB trong vài phút |
| Cloudflared thật (quick tunnel, image đã ghim, 64 MiB trong slice 624) | Tunnel đăng ký, URL công khai 200, HSTS/CSP đúng, WAF 403 cho `/.env`, `.git`, `wp-login`, UA sqlmap. Cloudflared tối đa 26 MiB anon, không OOM. Gỡ xong URL trả 530. |

Bằng chứng đã che IP và URL: `P5/raw/s3/` trong bộ bàn giao (không nằm trong Git).

### 7.2d. Hạn chế còn mở

1. **k6 chưa đạt.** Browse nocache 14,7–22% lỗi, auth multi 21,5–24,1%, auth single 56,4–58,5%, independent 11,8–12,2%: 503 cắt tải SSR và 429 giới hạn tốc độ. Stress nocache 29,6–35,3%, kém P5 gốc (25,4–28%), có thể do heap frontend 104 hoặc khác môi trường. Chưa mở bán.
2. **Upload ảnh chưa kiểm chứng với trần mới.** Kế hoạch k6 không có upload. Backend chỉ lên 92/224 MiB trong S3; P5 r1–r3 (có bước ảnh của harness) ghi đỉnh 182 MiB. Trần 224 giữ nguyên vì lý do này, chưa có bằng chứng đủ cho thao tác quản trị tải nhiều ảnh lớn.
3. **Named tunnel production chưa kiểm thử.** Quick tunnel chỉ nhận `--url` TCP, nên staging dùng cầu nối socat tới socket của gateway. Production dùng ingress `unix:/run/gw/gw.sock` trực tiếp, cần kiểm khi bật thật.
4. **RAM công khai chưa đủ khi còn lab cũ.** Mục 7.5.
5. **Staging không phải VPS.** Số đo là mô phỏng 1 vCPU/2 GiB. Hai request 27–39 s ở r3 nằm ở chuyển cổng QEMU, không ở gateway.
6. **dockerd giữ heap sau pull.** Cổng có thể trượt tạm thời trong vài phút sau mỗi lần pull; chờ rồi đo lại, không hạ ngưỡng.

### 7.5. Hai phương án vận hành

**A. Còn lab cũ (đến khi chấm điểm xong).** Máy chưa có shop ở mức bình thường khoảng 1.160 MiB (thấp nhất 886 lúc lab6 khởi động lại).

| Mức RAM khi chưa có shop | Cài kín 1.135 | Cập nhật kín 1.071 | Bật công khai 1.135 |
|---|---|---|---|
| ~1.160 | Đạt, dư ~25 | Đạt, dư 15–37 (sau cài còn 1.086–1.108) | Không đạt, thiếu 27–49 |
| 886 | Không | Không, shop vẫn chạy | Không |

Chỉ triển khai kín, trong cửa sổ yên. Bỏ qua mục 6 của hướng dẫn. Guard bảo vệ lab khi máy xuống dưới 367 MiB.

**B. Sau khi sao lưu và gỡ lab không cần.** Chỉ sau khi chủ máy duyệt việc gỡ từng lab và lab đã được sao lưu. Đo lại tối thiểu 24 giờ. `SS_LAB` (367) là dự phòng cho lab6 tăng tới tổng giới hạn của nó; chỉ được tính lại theo giới hạn của các lab còn lại, thành một thay đổi riêng có số đo và duyệt riêng. Sau đó mới xét bật công khai theo mục 6 hướng dẫn (cổng 1.135 MiB với `SS_LAB` hiện tại).

### 7.3. Ổ đĩa

Đọc `raw/image-sizes.jsonl`, khử trùng layer trong từng tập. Với image store containerd tính cả blob nén và lớp giải nén. Đây là dung lượng nội dung, không phải mức chiếm ext4 chính xác.

| Bộ image | Nén MiB | Giải nén MiB | Cộng MiB |
|---|---:|---:|---:|
| Ba image bản c | 140,2 | 402,6 | 542,8 |
| PG, Nginx, cloudflared | 167,3 | 419,9 | 587,2 |
| Bộ c và nền | 307,5 | 822,5 | 1.130,0 |
| Bộ trên và bản i để rollback | 355,6 | 967,9 | 1.323,5 |

| Khoản dự trù ngoài image | MiB | Kiểm soát |
|---|---:|---|
| Tạm pull và unpack | 512 | Tải lần lượt, vẫn phải đo đỉnh Docker/containerd |
| PostgreSQL và WAL | 768 | Dữ liệu, index, temp 384. WAL 384 cho max_wal_size 256 là mục tiêu mềm |
| Uploads và cache Nginx | 320 | Uploads 256, cache 64 |
| Log container | 48 | Gateway 24, bốn dịch vụ khác mỗi dịch vụ 6 |
| Tăng trưởng log host và lab | 384 | Không xóa lịch sử |
| Backup, bản đang tạo và mã hóa | 384 | Giữ 7 bộ. Với 7 bộ cũ, một bộ rõ, một bộ mã hóa, cần trung bình tối đa khoảng 42 MiB/bộ. Kiểm lại kích thước trước mỗi đợt |
| Cấu hình, metadata, lớp ghi và phụ trợ | 128 | Không build, không lưu mã nguồn và chứng cứ trên host |
| Biên đĩa dành cho host và lab | 1.536 | Ngừng khi sắp xâm phạm biên |
| **Tổng ngoài image** | **4.080** | Ước lượng, không phải quota cưỡng chế cho dữ liệu hay backup |

- **Chạy một bản.** Làm tròn bộ 1.130 lên 1.280 MiB. Chạy được ở 4.080 + 1.280 = 5.360 MiB, nhưng đó không còn là ngưỡng cài: cài ở mức này thì lần cập nhật đầu đã bị chặn. Ngưỡng cài là **6.640 MiB** theo bảng 7.2b. Dùng `df -B1`, kiểm inode và mount trước khi quyết định.
- **Hai bản.** Cặp c+i thực đo tăng 193,5 MiB. Dự trù chung 1.536 MiB cho hai bản tương tự, tổng từ máy trống shop **5.616 MiB**, thiếu 189 MiB. Nếu không chia sẻ layer ứng dụng, dự trù thêm 640 trên 1.280, tổng **6.000 MiB**, thiếu 573 MiB. Trong lúc chuyển có thể giữ cả ba bản trước khi cleanup.
- **Trên máy đã có shop**, preflight kiểm lượng trống hiện thời tối thiểu **4.720 MiB** cho một lần cập nhật khi đã giữ bản trước, **5.360 MiB** khi chưa, gồm 4.080 dự phòng bảo thủ và tối đa 640 tăng thêm khi giữ nguyên bộ nền. Không cộng lại image đang chiếm chỗ. Ngưỡng này dự trù lại cả vùng dữ liệu có thể tăng, có thể chặn khi số liệu hiện tại thấp. Nếu đổi base, PG, gateway, connector hay giữ thêm image lỗi, phải kiểm lại delta thực. Không xóa lab để đạt ngưỡng.

### 7.4. Điều kiện tiếp tục và dừng

1. Đo nền ít nhất 24–72 giờ có lúc lab bận, đối chiếu site, mã HTTP, độ trễ, swap-in/out, CPU, PSI, inode, disk và cgroup. Duyệt cửa sổ, mã và digest cụ thể. Dừng nếu project, dữ liệu, cổng hoặc đường mạng xung đột.
2. Chỉ cài kín khi qua ngân sách và preflight, slice hoạt động, không có lỗi cứng. Theo dõi lab và shop tối thiểu 24 giờ trước khi xét mở thử. Cần duyệt riêng cho bất kỳ thay đổi dùng chung nào, kể cả một CNAME mới.
3. Dừng khi lab bất thường, xuất hiện OOM, MemAvailable dưới 367 MiB, trống dưới 1.536 MiB, swap-in/out kéo dài 30 s, CPU bận trên 85% hoặc steal/iowait trên 10% một phút, p95 lab tăng trên 20% trong hai cửa sổ một phút. Dừng riêng shop và timer theo bước 9. Không tác động lab.
4. Chỉ nghiệm thu công khai khi có bằng chứng HTTPS, IP khách, cổng origin, quyền, sao lưu, kiểm phục hồi và tài nguyên connector thật. Các kết quả mua hàng hiện chưa đạt tiêu chí để mở bán.

## 8. IP của VPS và giới hạn bảo vệ

`load.duonghieuduc.id.vn` đang ở DNS only theo khảo sát, nên IP chung vẫn có thể tra được. Tunnel chỉ giảm bề mặt truy cập trực tiếp của shop. Sự cố mạng hoặc cạn tài nguyên máy vẫn có thể ảnh hưởng mọi site. Giữ nguyên bản ghi load, HAProxy và tunnel cũ, ghi rõ ngoại lệ khi trình bày.

## 9. Các lỗi tìm thấy trong quá trình diễn tập

| Lỗi | Xử lý và bằng chứng |
|---|---|
| Kiểm regex digest sai do dấu ngoặc, khóa lặp hoặc sai vai trò | Kiểm cố định repo, vai trò và 64 số hex, chuẩn hóa thứ tự trường. D0 và host-gates. |
| Manifest lần đầu chưa tồn tại, lỗi pipeline hoặc up bị bỏ qua | Dùng manifest ứng viên cho Compose, lấy image nền còn thiếu, kiểm exit của từng bước. Profile tunnel mặc định tắt và khi bật vẫn cần kiểm connector thật. |
| Nội dung cũ trả 200, robots bị cache | Verify yêu cầu BYPASS trên HTML, JSON và robots. So version theo chuỗi cố định trên hai dịch vụ. D1 DB trống, sau seed và D3. |
| Tự quay nhầm về bản trước nữa | Chỉ công bố manifest sau verify. D3 khôi phục current v2, D4–D5 hoán đổi v1 và v2. Hai tệp được đổi riêng, cần đối chiếu khi mất điện giữa hai lần ghi. |
| D6 ghi đè previous rồi xóa image v1 | Chỉ dịch mốc khi manifest chuẩn hóa đổi. Dọn theo repo@digest, giữ đủ cả hai bộ. D6 kiểm tệp và image. |
| Review 15/12, lỗi 1: unit backup đặt `ProtectHome=yes`, gpg không tạo được `/root/.gnupg` nên mọi backup theo lịch có mã hóa thoát 2 | gpg dùng thư mục home tạm 0700 trong thư mục tạm riêng của lượt backup, dọn khi thoát. B1 chạy đúng sandbox của unit trên Ubuntu có systemd: bản 710972e lỗi, bản sửa tạo bộ mã hóa, giải mã và restore verify đạt. B2 lặp bài backup/restore đầy đủ. |
| Review 15/12, lỗi 2: ngưỡng cài 1.183/5.360 không bảo đảm cập nhật được (cập nhật quy đổi 1.375 MiB RAM, 6.000–6.640 MiB đĩa) | Preflight chia bốn pha, ngưỡng cài lấy mức lớn nhất 1.375/6.640. Không hạ ngưỡng nào. `host-gates.txt` 19 ca ngưỡng. Mục 7.2b. |
| Review 15/12, lỗi 3: mất SSH giữa lúc deploy làm script chết ở lần ghi log kế tiếp, có thể dừng sau migrate hoặc giữa lúc đổi container mà không quay lui | Tách phần nhận lệnh và worker tách rời, khóa ở worker, log và kết quả theo lượt, chặn lượt mới khi lượt trước mất kết quả. `raw/deploy-detach/detach-test.log` 7 ca A–G (systemd-run, flock thật), D8/D9 với container thật. |
| Đợt sửa 15/12, diễn tập 8: B1 đặt khóa thử dưới `/var/tmp`. `PrivateTmp=yes` của unit che thư mục này nên bản 710972e chạy không mã hóa và trả rc 0, tức kết quả giả | Harness đặt thư mục thử dưới `/var/lib`, khẳng định unit nhìn thấy khóa và thư mục backup, buộc bản cũ phải lỗi đúng thông điệp `/root/.gnupg`. Log hỏng giữ ở `backup-protecthome-8-invalid-privatetmp.log`. |
| Diễn tập 8: client đóng pipe mà không có SIGHUP thì phần nhận lệnh vẫn theo log tới hết lượt, vì EPIPE của `cat` bị bỏ qua. D8/D9 khi đó không chứng minh worker chạy một mình | Phần nhận lệnh thoát ngay khi không ghi được cho client. Bài detach cắt pipe không tín hiệu ở ca A, C, G (tự thoát trong 1 s, lượt vẫn chạy). D8/D9 nay bắt buộc lượt còn đang chạy khi phần nhận lệnh đã thoát. Log hỏng: `drill-8-d0-d9.log`. |
| Probe trên WSL: `gpgconf --kill all` treo ở bước KILLDIRMNGR khi có agent | Trap của backup.sh chỉ dừng `gpg-agent`, giới hạn 10 s. Probe cho thấy mã hóa bằng `--recipient-file` không khởi động agent. |
| Teardown diễn tập: bộ lọc `localhost:5055/*` không khớp qua dấu `/`, báo `images=[]` dù còn một tham chiếu `repo@digest` | Lọc theo tên repo, thêm lượt gỡ thứ hai theo digest. Tham chiếu sót được gỡ theo `repo@digest`, image nguồn `localhost/p5:*` giữ nguyên. |
| Diễn tập 9: B2 sinh khóa thử trong TMPDIR dạng `C:/`, gpg-agent của Git Bash không chạy được | B2 dùng `TMPDIR=/tmp` cho khóa thử. Không liên quan backup.sh. Log: `drill-9-backup-b2-gpg-agent.log`. |
| D7 chỉ dừng tini, lần đầu đọc lịch sử chưa có làm awk lỗi | Harness gửi tín hiệu trong namespace của Frontend và qua Docker cho init. Watchdog khởi tạo tệp và lọc cửa sổ một giờ trước khi đếm, bỏ lượt khi khóa bận. |

## 10. Việc chưa xác minh

Không có thử nghiệm reboot VPS, restart Docker chung, sshd thật cắt phiên deploy (kênh SSH được mô phỏng bằng đóng pipe và SIGHUP; systemd-run thử trên Ubuntu 22.04 WSL, không phải 24.04 của VPS), mất điện giữa lượt deploy trên máy thật, kết nối thật của cloudflared, TLS và gia hạn thật, Tailscale CI, GHCR hoặc ảnh nghiệm thu VPS. Chưa chạy lại ctl1, chưa chạy k6 customers. Nếu `systemd-run` không khởi được worker, lượt đó không có kết quả và lượt sau bị chặn tới khi operator kiểm rồi `--ack-interrupted`: an toàn nhưng cần thao tác tay, chưa thử. Rollback chỉ đổi image và phiên bản, không hoàn tác schema hoặc cấu hình host. Không tự khôi phục live sau lỗi. Nếu migration không tương thích, giữ bản sao và xử lý trong cửa sổ được duyệt.

## 11. Git và phương án tích hợp

| Nhánh | Commit | Đề nghị duyệt |
|---|---|---|
| `feat/zhost-p5-infra` | Từ `e44af40` qua `b2d7edc`. Bổ sung `341d97e` xác minh, `e1bca40` preflight, `f02357e` deploy/lib, `b6b5f60` watchdog, `c3b3271` hướng dẫn và checklist, `710972e` báo cáo. Sửa theo review 15/12: `3fc6fed` backup gpg, `d24d3a4` ngưỡng theo pha, `e735f15` worker tách rời, sau đó commit tài liệu | Duyệt riêng 2–3, kiểm cấu hình host và bản phát hành trước khi tích hợp |
| `proposal/p5-nguoi1-app-resilience` | Bộ ứng dụng thử ở `8feeb9d`, đã dựng lại trên đỉnh hạ tầng mới, nội dung không đổi | Thành viên 1 xét API/SSR/upload. Cần đối chiếu nếu không nhận bản đã dùng cho r1–r3 |
| `proposal/p5-nguoi4-cicd` | Trước đồng bộ `fecda63`, đã dựng lại trên đỉnh hạ tầng mới, nội dung không đổi | Thành viên 4 duyệt workflow, target, quyền và điều kiện deploy, cùng lỗi 4–5 ở mục 12. Chưa bật CI/CD |
| `proposal/p5-nhom57-loadtest` | Trước đồng bộ `ea445ba`, đã dựng lại trên đỉnh hạ tầng mới, nội dung không đổi | Nhóm 5–7 duyệt hai biến thể, phân tích lỗi và ngưỡng. Giữ nguyên kịch bản gốc |

Trước khi dựng lại ba đề xuất đã lưu mốc dự phòng: nhánh local `backup/p5-pre-fix-2/infra` (`710972e`), `backup/p5-pre-rebase-2/{nguoi1,nguoi4,nhom57}` (`7e3646c`, `e897e11`, `dc323fa`) và `P5/proposals-before-rebase-2.bundle`. Danh mục `P5/BAN_GIAO_P5.md` bên cạnh ZIP ghi SHA cuối kể cả commit tài liệu, lý do theo từng file, đường dẫn worktree và thứ tự kiểm tra. `P5_INFRA.diff` so với e44af40. Ba file `PATCH_*.diff` chỉ chứa thay đổi của từng đề xuất. Từ kho chính dùng `git branch -vv --list '*p5*'` và `git diff --stat e44af40..feat/zhost-p5-infra`. Không áp dụng cả patch lẫn commit cho cùng một thay đổi. Chưa push, merge hoặc triển khai thật.

## 12. Chuyển thành viên 4, chưa bật CD

Hai lỗi review sau thuộc workflow, để thành viên 4 xử lý trên nhánh của mình. Đợt sửa 15/12 không đổi `.github/workflows/ci-cd.yml` ở nhánh nào. CD vẫn tắt: không đặt secret deploy, không chạy Actions.

| # | Mức | Vấn đề | Việc đề nghị |
|---|---|---|---|
| 4 | Trung bình | Nhánh hạ tầng vẫn mang workflow của `e44af40`. Job `deploy-vps` chép compose bằng scp rồi gọi `infra/scripts/deploy.sh` (nay thoát 2), không build image migrate. Nếu hạ tầng lên `main` trước đề xuất người 4 khi các secret `VPS_*` đã đặt, job sẽ đỏ hoặc cố ghi đè compose trên máy | Đưa đề xuất người 4 lên `main` cùng lúc hoặc trước hạ tầng, hoặc tắt `deploy-vps` trước. Kiểm không còn secret `VPS_*` cũ |
| 5 | Thấp | Bước kiểm công khai qua Cloudflare trượt khi tunnel còn tắt (mặc định shop kín), pipeline đỏ dù deploy kín đạt | Chỉ chạy bước này khi biến repo xác nhận đã công khai, hoặc dựa vào `verify.sh` mà worker đã chạy qua 127.0.0.1:8188 |

Thay đổi do lỗi 3 không đổi giao diện CI. Forced command vẫn là `deploy.sh --manifest-stdin`, stdin vẫn là manifest cộng `GHCR_TOKEN` tùy chọn, mã thoát vẫn là kết quả lượt chạy. Khác biệt cần biết: khi job bị hủy hoặc mất kết nối, deploy trên máy vẫn chạy tới cùng. Không tự chạy lại ngay. Dòng đầu log có `run <id>`, quản trị viên đọc `/var/lib/sneakerstore/deploy/<id>.rc` để biết kết quả. Lượt mới chờ khóa tối đa 30 phút.
