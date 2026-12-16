# Nghiệm thu phần 2 (triển khai trên VPS) và phần 3 (bảo mật) – SneakerStore

Ngày đối chiếu: 16/12/2026, 05:13–07:01 UTC. Đối tượng: production `https://sneakerstore.duonghieuduc.id.vn`, VPS Zhost dùng chung với Lab5, Lab6 và các dịch vụ giám sát.

Tiêu chuẩn: 14 yêu cầu chính thức của đề bài (7 mục phần 2, 7 mục phần 3). Một mục chỉ được ghi **Đạt** khi có bằng chứng lấy từ VPS thật, từ Internet hoặc từ mã nguồn. Ràng buộc của VPS dùng chung được ghi thành **ngoại lệ**, không tính là đạt.

Mã nguồn bàn giao: nhánh `release/sneakerstore-p2-p3-final`. Bảng đối chiếu hash commit trong báo cáo này với nhánh đó, kết quả kiểm thử và việc còn tồn đọng nằm trong [BAN_GIAO_RELEASE_P2_P3.md](BAN_GIAO_RELEASE_P2_P3.md).

## 1. Cách lấy bằng chứng

| Nguồn | Cách lấy | File (thư mục `p5/` trong bộ bằng chứng) |
|---|---|---|
| VPS, chỉ đọc, quyền root | `p5-evidence-collect.sh` (C1–C14) và `p5-check2.sh` (R1–R7), người phụ trách chạy bằng `sudo`. Không in giá trị bí mật, IP khách hay IP bị chặn | `p5-evidence-20261216T051311Z.txt`, `p5-check2-20261216T053229Z.txt` |
| Cấu hình production | Bản nén không chứa bí mật (bỏ `.env.prod`, `secrets/`, khóa, JSON tunnel), có bước tự kiểm tra | `prod-config-20261216T053229Z.tgz` (59 mục, sha256 `d937227d…23c2`) |
| Từ Internet | Máy của người phụ trách: DNS, TLS, cổng IP public, header, WAF, gọi thẳng IP gốc | `external-checks.txt`, `external-checks-round2.txt` |
| Rate limit | 15–16 request đăng nhập với body rỗng (bị từ chối ở bước kiểm tra dữ liệu, không đụng tài khoản nào) | `ratelimit-test.txt` |
| Lab | `lab-check.sh` trước, trong (20 s/lần) và sau mỗi thay đổi | `monitor-during-timers.log`, `../fix503/monitor-during-503fix.log` |
| Phép thử sự cố gateway | `p5-harden.sh apply crashtest` (một lần, người phụ trách chạy bằng `sudo`) + đo gián đoạn tại gateway trên VPS (0,245 s/mẫu) và qua Internet | `crashtest/` |

## 2. Bảng tổng hợp

| Mục | Yêu cầu | Hiện trạng và bằng chứng | Kết quả | Còn thiếu và phương án |
|---|---|---|---|---|
| 2.1 | VPS Linux 1 vCPU, 2 GB RAM, 20 GB SSD | Ubuntu 24.04.5 LTS trên KVM, kernel 6.8.0-31; `nproc`=1; `MemTotal` 2.015.392 kB; ổ `vda` 20G, phân vùng `/` 18.771 MiB (`p5/vps-spec.txt`, `vps/01-baseline-nosudo.txt`) | **Đạt** | Ổ ảo virtio không cho biết loại SSD/HDD từ bên trong máy; loại SSD dựa theo gói của nhà cung cấp |
| 2.2 | Môi trường máy chủ, Web Server, Backend, Database | Docker Compose: Nginx 1.30.6 (gateway), backend Node.js, frontend Next.js, PostgreSQL 17, cloudflared; tất cả `healthy`, có giới hạn RAM/CPU, `cap_drop ALL`, `no-new-privileges`; backend, frontend, gateway chạy bằng user thường và filesystem chỉ đọc (C1) | **Đạt** | – |
| 2.3 | Truy cập được qua Internet | Trang chủ, danh sách, chi tiết sản phẩm trả 200 từ Internet; 60 lượt đo hiệu năng trên site public (`web/`) | **Đạt** | – |
| 2.4 | Reverse proxy, ẩn cổng nội bộ | Mọi request đi qua gateway Nginx. Frontend 3000, backend 4000, PostgreSQL 5432 không publish ra host; gateway chỉ ở `127.0.0.1:8188` và socket Unix cho tunnel (C2). Quét từ ngoài: 3000, 3001, 4000, 5432, 8080, 8188, 9090 đều đóng | **Đạt** | – |
| 2.5 | Tên miền riêng, DNS qua Cloudflare | NS `cheryl/hassan.ns.cloudflare.com`; `sneakerstore.duonghieuduc.id.vn` trả IP anycast Cloudflare (proxied). Tunnel riêng của shop `a3d56478…`, ingress chỉ một hostname, còn lại 404 (C3) | **Đạt** | Chụp màn hình bản ghi DNS (CNAME tới tunnel, proxied) cho báo cáo Word |
| 2.6 | SSL/TLS, HTTPS, chuyển HTTP→HTTPS, tự gia hạn | Chứng chỉ biên do Cloudflare quản lý: Let's Encrypt, wildcard `*.duonghieuduc.id.vn`, 12/12/2026–12/03/2027, Cloudflare tự cấp lại. `http://` → `301` sang `https://`; HSTS `max-age=31536000` (chỉ host này). Đoạn Cloudflare → VPS đi trong tunnel mã hóa, không cần chứng chỉ ở máy chủ | **Đạt** | Đề xuất cho chủ domain: biên Cloudflare vẫn nhận TLS 1.0/1.1; nâng tối thiểu lên 1.2 là cài đặt toàn domain nên không tự đổi |
| 2.7 | Tự khởi động khi VPS khởi động lại hoặc gặp sự cố | Docker và containerd `enabled`; 5 container `restart=unless-stopped`; guard timer chạy 20 s/lần. **Đã cài thêm lúc 05:41 UTC** watchdog (2 phút/lần, tự khởi động lại container `unhealthy`, tối đa 3 lần/giờ) và backup hằng ngày, chạy thử thành công (`p5-timers.log`). **Phép thử sự cố 05:57:58 UTC:** kill -9 tiến trình chính của gateway; Docker tự khởi động lại (restart 0 → 1), phục vụ lại sau 1,2 s, `healthy` sau 5,0 s; bộ đo tại gateway thấy 5/1.716 mẫu lỗi, gián đoạn 1,24–1,61 s; sau đó website và API public đều 200, Lab LABS_OK (`crashtest/`) | **Đạt, có ngoại lệ** | **Ngoại lệ:** không thử reboot VPS dùng chung; phần khởi động cùng máy dựa trên cấu hình (`docker` enabled, `unless-stopped`, timer `WantedBy=timers.target`) |
| 3.1 | Firewall chỉ mở SSH, HTTP, HTTPS | UFW `active`, mặc định chặn chiều vào. Cho phép 80/443 (HAProxy chung), SSH 8686 **chỉ trên `tailscale0`**. Shop không cần cổng vào nào (tunnel đi ra) (C7) | **Đạt, có ngoại lệ** | **Ngoại lệ:** cổng 8404 (process `haproxy`, của Lab) đang mở ra Internet. Không thuộc shop nên không sửa; đã ghi để báo chủ Lab |
| 3.2 | SSH key, hạn chế mật khẩu, không cho root đăng nhập trực tiếp | `passwordauthentication no`, `kbdinteractiveauthentication no`, `pubkeyauthentication yes`; SSH chỉ qua Tailscale. **`permitrootlogin without-password`.** Bản đồ truy cập 30 ngày, chỉ từ journal (`p5-check3` S1–S3; lần đếm trước gộp cả auth.log nên bị trùng): root đăng nhập 43 lần bằng **một key RSA dùng chung** từ 4 thiết bị Tailscale của nhóm (có laptop người phụ trách) và 1 IP public ngày 12/12; 31 lần bằng mật khẩu từ IP public 28/11–12/12, trước khi tắt mật khẩu. Key root thứ hai không dùng trong 30 ngày | **Chưa đạt** | Hai giai đoạn để không ai mất quyền vào VPS: (1) `apply vpsadmin` tạo tài khoản `vpsadmin` chỉ đăng nhập bằng key, mang đúng key dùng chung, sudo; nhóm đổi tên đăng nhập từ `root` sang `vpsadmin` và thử; (2) `apply sshroot` đặt `PermitRootLogin no`, script từ chối chạy nếu chưa ai đăng nhập được bằng `vpsadmin`. Về lâu dài: mỗi thành viên một tài khoản và key riêng |
| 3.3 | Fail2ban phát hiện và chặn IP bất thường | Fail2ban 1.0.2, jail `sshd` chạy, chặn bằng nftables; bộ lọc nhận đúng 12/12 dòng thử. **Nhưng `ignoreip` gồm cả dải Tailscale** (100.64.0.0/10 và fd7a:115c:a1e0::/48), mà SSH chỉ vào được qua Tailscale, nên thực tế jail không chặn được ai (R5) | **Chưa đạt** | `apply fail2ban` với 8 địa chỉ (IPv4 và IPv6) của 4 thiết bị nhóm thay cho cả dải, giữ `mode = normal`, ban 1 giờ tăng dần tới 1 tuần, thử chặn và gỡ chặn bằng 203.0.113.7. Dữ liệu 30 ngày (`p5-check3` S4): thiết bị nhóm chỉ có lỗi key (không bị tính ở mode normal); cửa sổ 10 phút tệ nhất của một IP public là 7 lỗi vào ngày 12/12, trước khi giới hạn SSH qua Tailscale |
| 3.4 | Rate limiting chống spam và từ chối dịch vụ | Nginx: `ss_web` 30 r/s, `ss_api` 20 r/s, `ss_auth` 30 r/phút/IP, `ss_upload` 20 r/phút, `ss_auth_all` 8 r/s toàn site, `limit_conn` 40/IP; thêm giới hạn 240 request ở backend. Thử qua Cloudflare: 11 request đăng nhập được xử lý, 4 request sau nhận `429 RATE_LIMITED`, sau đó tự mở lại; các trang khác vẫn 200. IP khách lấy từ `CF-Connecting-IP` chỉ trên socket tin cậy (R1) | **Đạt** | – |
| 3.5 | Cloudflare chống DDoS, lọc độc hại, bảo vệ IP gốc; kiểm tra CDN, Tunnel, WAF, truy cập bỏ qua Cloudflare | Proxied qua Cloudflare (chống DDoS tự động). **CDN:** ảnh `cf-cache-status: HIT`. **Tunnel:** riêng, ra ngoài, không cổng vào. **Bỏ qua Cloudflare:** gọi thẳng IP gốc của VPS với Host của shop chỉ ra trang Lab hoặc 404, không ra shop. **WAF (16/12, 06:59 UTC):** 3 custom rule chỉ cho hostname shop (SS-1 đường dẫn dò lỗ hổng: Block; SS-2 phương thức lạ: Block; SS-3 chuỗi XSS/SQLi/traversal trong query: Managed Challenge) cùng rule có sẵn `Block-Curl-Bot`. Trước: 11/12 phép thử bị chặn ở gateway trên VPS, phép thử SQLi lọt qua cả hai lớp. Sau: **12/12 bị chặn ngay ở biên Cloudflare**, 8/8 phép thử hợp lệ vẫn qua; kiểm thử chức năng bằng trình duyệt và API không có lỗi nào do WAF; Lab LABS_OK (mục 6) | **Đạt** | Ảnh chụp dashboard (`cf-01`→`cf-14`) bổ sung theo `HUONG_DAN_BANG_CHUNG_CLOUDFLARE.md`. Sau 1 tuần xem Security Events rồi cân nhắc chuyển SS-3 từ Managed Challenge sang Block |
| 3.6 | Cô lập Database | Không publish 5432; host không nghe 5432; container chỉ ở mạng `sneakerstore_db` (`internal=true`). `pg_hba`: `postgres` chỉ qua socket (peer), 3 role ứng dụng chỉ trong mạng nội bộ bằng SCRAM, còn lại `reject`. Role ứng dụng không phải superuser, không được tạo bảng (C13, R4) | **Đạt** | – |
| 3.7 | Cấu hình và thông tin xác thực qua biến môi trường hoặc secrets | Production: mật khẩu, khóa phiên, URL DB nằm trong Docker secrets (`/opt/sneakerstore/secrets`, mode 0400), container đọc qua `*_FILE`; biến môi trường của 5 container không có giá trị bí mật nào (`p5-check3` S7); `.env.prod` (0600 root) chỉ có cấu hình (C14). Mã nguồn: đề xuất `proposal/p5-37-no-demo-passwords` (`8b50922`, `ff56d82`) đã **merge vào `integration/zhost-p5`** (`a7c1000`) và **push lên GitHub** ngày 16/12 (nhánh mới, CI chỉ chạy trên `main` nên không build/deploy): seed, `qa-e2e.mjs`, k6 và README không còn mật khẩu; `git grep` không còn chuỗi nào. Lịch sử git: không có khóa riêng, token GitHub hay JSON tunnel; chỉ có mật khẩu dev/CI cục bộ trong file mẫu cũ (đã xóa ngày 14/12) | **Đạt, có ngoại lệ** | **Ngoại lệ:** (1) nhánh `main` trên GitHub vẫn còn seed cũ cho tới khi nhóm merge `integration/zhost-p5` (không tự merge `main` theo ràng buộc); (2) `ci-cd.yml` của người 4 có `POSTGRES_PASSWORD: postgres` và `AUTH_SECRET` thử nghiệm cho database tạm trong CI, không phải thông tin production, không sửa vì là CI/CD của người 4 |

## 3. Thay đổi đã thực hiện trên production trong đợt này

| Giờ (UTC) | Thay đổi | Phục vụ mục | Sao lưu | Rollback | Lab |
|---|---|---|---|---|---|
| 05:32:39 | Sửa 503: keepalive 4 s, cache ảnh riêng 30 ngày, nạp sẵn 189 ảnh (chỉ reload Nginx) | 2.3, 2.4 | `/var/backups/sneakerstore-perf/20261216T053239Z-503fix` | `sudo bash /home/ssadmin/ss-perf/pkg503/rollback-503fix.sh` | 45/45 LABS_OK |
| 05:41:44 | Cài timer watchdog và backup, chạy thử mỗi cái 1 lần | 2.7 | `/var/backups/sneakerstore-perf/20261216T054144Z-p5-timers` | `sudo bash /home/ssadmin/ss-perf/pkg-p5/p5-harden.sh rollback timers` | LABS_OK trước và sau, theo dõi 20 s/lần |
| 05:57:58 | Phép thử sự cố: kill -9 gateway một lần (không phải thay đổi cấu hình) | 2.7 | Không cần | Không cần: Docker dựng lại đúng container cũ | LABS_OK trước, sau và 6 phút sau |
| khoảng 06:40–06:59 | 3 custom rule WAF trên Cloudflare chỉ cho hostname shop (người phụ trách tạo trên dashboard) | 3.5 | Không cần (rule mới, không sửa rule cũ) | Tắt công tắc rule | LABS_OK lúc 07:01 |

Tài nguyên sau hai thay đổi: MemAvailable 982–990 MiB, slice shop 357 MiB trên trần 624 MiB, không có OOM, đĩa trống khoảng 5,4 GiB. Window A và Window B giữ nguyên (`APP_VERSION=6a38cdb-fe458b116`).

## 4. Tỷ lệ hoàn thành

Chỉ tính mục **Đạt** có bằng chứng. Mục đạt một phần không được cộng.

| Phần | Đạt | Đạt một phần | Chưa đạt | Tỷ lệ |
|---|---|---|---|---|
| Phần 2 | 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7 (có ngoại lệ) | – | – | **7/7 = 100%** |
| Phần 3 | 3.1 (có ngoại lệ), 3.4, 3.5, 3.6, 3.7 (có ngoại lệ) | – | 3.2, 3.3 | **5/7 = 71%** |

Nếu được duyệt, các bước đã chuẩn bị sẽ nâng lên:

| Bước | Điều kiện | Mục |
|---|---|---|
| `fail2ban` với IP của 4 thiết bị nhóm | Duyệt | 3.3 → Đạt |
| `vpsadmin`, nhóm thử đăng nhập, rồi `sshroot` | Duyệt và nhóm đổi tên đăng nhập | 3.2 → Đạt |

## 5. Phép thử sự cố gateway (2.7), 16/12 05:57:58 UTC

Duyệt: chỉ gateway SneakerStore, một lần, không đụng container Lab, không reboot.

| Kiểm tra | Kết quả |
|---|---|
| Trước khi thử | LABS_OK; MemAvailable 990 MiB; PSI full 0; đĩa trống 5.450 MiB; không có chốt Resource Guard; guard và watchdog đang chạy; checksum gói đúng (`crashtest/01-precheck.txt`) |
| Sự cố giả lập | `kill -9` PID chính của `sneakerstore-gateway-1` (không dùng `docker stop`, để chính sách restart có hiệu lực) |
| Tự phục hồi (script) | Phục vụ lại `/healthz` sau **1,2 s**; số lần restart 0 → 1; `healthy` sau **5,0 s**; ngưỡng dừng 120 s không bị chạm (`crashtest/02-p5-crashtest.log`) |
| Gián đoạn đo tại gateway | Mẫu 200 cuối 05:57:58.076, lỗi từ 05:57:58.314 đến 05:57:59.372 (5 mẫu), 200 lại từ 05:57:59.685: **gián đoạn 1,24–1,61 s**; 5 lỗi / 1.716 mẫu trong 7 phút (`crashtest/04-loopback-probe.log`) |
| Đo qua Internet | 201/201 mẫu `/api/health/live` đều 200, nhưng curl trên Windows chỉ lấy mẫu 1,1–2,6 s/lần nên khoảng 1,2–1,6 s rơi giữa hai mẫu; không dùng để kết luận độ dài gián đoạn (`crashtest/03-public-probe.log`) |
| Sau sự cố | `/frontend-health`, `/api/health/live`, `/products` 200 tại gateway; qua Internet `/`, `/products`, `/api/health`, `/api/products` 200; Lab LABS_OK ngay sau và 6 phút sau; watchdog `success` (`crashtest/05-postcheck.txt`) |

Ghi chú: dòng `exit code of the killed run=0` trong log là trạng thái của lần chạy mới sau khi Docker khởi động lại, không phải mã thoát của tiến trình bị kill.

## 6. WAF riêng cho hostname SneakerStore (3.5), 16/12 06:38–07:01 UTC

Rule do người phụ trách tạo trên dashboard Cloudflare, đúng biểu thức trong `HUONG_DAN_BANG_CHUNG_CLOUDFLARE.md`. Mỗi rule bắt đầu bằng `http.host eq "sneakerstore.duonghieuduc.id.vn"` nên không áp dụng cho hostname nào của Lab. Rule `Block-Curl-Bot` có sẵn được giữ nguyên.

| Phép thử từ Internet (User-Agent trình duyệt) | Trước (06:38) | Sau (06:59) |
|---|---|---|
| `/.env`, `/.git/config`, `/xmlrpc.php`, `/wp-login.php`, `/phpmyadmin/`, `/cgi-bin/test` | 403 tại gateway VPS | **403 tại Cloudflare** (SS-1, trang "Sorry, you have been blocked") |
| `?q=<script>…`, `?category=1 UNION SELECT…`, `?f=../../etc/passwd` | 403 tại gateway VPS | **403 Cloudflare Managed Challenge** (SS-3, `cf-mitigated: challenge`) |
| `?id=1' OR '1'='1` | **200, lọt qua cả hai lớp** | **403 Cloudflare Managed Challenge** (SS-3) |
| `PROPFIND /` | 405 tại gateway VPS | **403 tại Cloudflare** (SS-2) |
| `TRACE /` | 405 tại Cloudflare (Cloudflare tự từ chối) | 405 tại Cloudflare |
| `/`, `/products`, `/products?q=nike air`, `/api/products`, `/api/health`, `/robots.txt`, `OPTIONS /api/products` | 200/204 | 200/204 |
| `/.well-known/security.txt` (đường dẫn được loại trừ khỏi SS-1) | 404 từ ứng dụng | 404 từ ứng dụng (không bị chặn) |

**Kiểm thử chức năng sau khi bật WAF** (Chrome headless, `p5/waf-functional-check.txt`, ảnh `screenshots/p5-waf/`):
- Trang chủ, `/products`, chi tiết `/products/nike-air-velocity-1`, `/search?q=nike`, `/cart`, `/login`, `/admin` đều 200. Ảnh hiển thị đủ (trang chủ 13/25 vì các ảnh dưới màn hình đầu chỉ tải khi cuộn).
- 414 response, chỉ 2 lỗi và đều đúng mong đợi: `POST /api/auth/login` sai mật khẩu trả 401 (tài khoản thử không tồn tại), `POST /api/auth/register` dữ liệu sai trả 400. Như vậy POST JSON đi qua WAF bình thường.
- `/api/auth/me`, `/api/products/suggestions` 200.
- Ghi nhận ngoài phạm vi WAF: trình duyệt báo CSP chặn script `static.cloudflareinsights.com/beacon.min.js` do Cloudflare Web Analytics tự chèn. Không ảnh hưởng chức năng, không do 3 rule mới (rule chặn không chèn script). Hướng xử lý: tắt chèn tự động Web Analytics cho hostname này, hoặc thêm domain đó vào CSP. Chưa đổi.

**Lab và tài nguyên:** LABS_OK lúc 07:01 UTC; MemAvailable 988 MiB; slice shop 298 MiB; 3 timer của shop vẫn chạy. Window A/B, bản sửa 503, watchdog và backup không đổi.

**Rollback:** tắt công tắc SS-1, SS-2, SS-3 trên dashboard (Security → WAF → Custom rules), có hiệu lực ngay.

## 7. Ngoại lệ do VPS dùng chung

- Không reboot VPS để thử 2.7. Bằng chứng thay thế: cấu hình tự khởi động, watchdog, phép thử `crashtest` đã chạy (phục hồi sau 1,2 s).
- Cổng 8404 (HAProxy của Lab) mở ra Internet: thuộc Lab, không sửa UFW.
- Cài đặt toàn domain trên Cloudflare (TLS tối thiểu, các rule áp cho mọi hostname) không tự đổi.
- Đăng nhập root và danh sách IP Fail2ban bỏ qua liên quan tới người dùng khác của VPS: cần phối hợp trước khi đổi.
