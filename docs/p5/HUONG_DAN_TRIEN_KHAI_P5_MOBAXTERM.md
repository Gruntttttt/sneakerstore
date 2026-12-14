# Hướng dẫn triển khai P5 lên VPS Zhost bằng MobaXterm

Tài liệu dành cho người phụ trách phần 2–3. Người đọc cần biết dùng terminal Linux và đã có quyền quản trị VPS.

Mục tiêu: chạy SneakerStore tại `https://sneakerstore.duonghieuduc.id.vn` trên VPS đang dùng chung, **không làm thay đổi** các site `duonghieuduc.id.vn`, `www.`, `my.`, `load.`, `lab5`, HAProxy 80/443, Grafana 3000, Uptime Kuma 3001, Prometheus 9090, Apache2, MySQL, tunnel `lab5` và SSH 8686 qua Tailscale.

> **Trước khi bắt đầu.**
> - Chỉ làm khi nhóm đã duyệt nhánh `feat/zhost-p5-infra`, chủ lab đồng ý thời gian bảo trì, và bạn đã đọc mục [Điều kiện dừng chung](#điều-kiện-dừng-chung).
> - Không có bước nào reboot VPS, restart Docker, sửa HAProxy, sửa UFW, xóa container, image, volume của lab hay chạy `docker system prune`.

## Cách đọc từng bước

Mỗi bước có:
- **Lệnh**: chạy trong tab MobaXterm ghi ở đầu bước.
- **Kết quả mong đợi**.
- **Dừng nếu**: gặp điều kiện này thì dừng lại, không làm tiếp.
- **Hoàn tác**.
- **Ảnh**: tên file ảnh chụp, thời điểm chụp, thông tin cần che trong ảnh, và vị trí đưa ảnh vào Word.

Đặt tên ảnh theo dạng `P5-<giai đoạn>-<số>-<mô tả>.png`. Lưu ảnh vào thư mục `Anh_P5/` trên máy Windows.

**Thông tin luôn phải che trong mọi ảnh:**
- IP công khai của VPS.
- IP Tailscale (`100.x.y.z`) và tên máy trong tailnet.
- Email tài khoản Cloudflare, GitHub và Zhost.
- Account ID và Zone ID.
- Tunnel ID: chỉ để lộ 4 ký tự đầu.
- Mọi nội dung trong `secrets/`, token, khóa riêng.
- Session cookie.

Mỗi ảnh terminal nên thấy được prompt có tên user, nhưng không thấy hostname đầy đủ nếu hostname chứa IP.

## Chuẩn bị trong MobaXterm

1. **Session SSH chính**: tạo session mới, *Remote host* là tên hoặc IP Tailscale của VPS, *Port* `8686`, user quản trị hiện tại. Tab này là **phiên cứu hộ**: luôn để mở, không đóng cho tới hết giai đoạn 2.
2. **Session thứ hai**: dùng cho các lệnh triển khai.
3. **Theo dõi lab**: mở thêm một tab local terminal trên Windows để kiểm tra các site lab từ Internet (bước 1.4 và giai đoạn 9).
4. **Bật ghi log**: vào *Settings → Terminal → Save terminal output*, ghi vào `Anh_P5/terminal-logs/`. Trước khi nộp, kiểm tra lại log, xóa các dòng chứa IP hoặc token.

---

## Giai đoạn 0 · Chuẩn bị trên máy Windows (không đụng VPS)

| Bước | Lệnh / thao tác | Kết quả mong đợi | Dừng nếu | Ảnh |
|---|---|---|---|---|
| 0.1 | `git fetch` rồi `git switch feat/zhost-p5-infra`, chạy `git log --oneline -15` | Thấy các commit P5 (build, postgres, nginx, cloudflared, compose, zhost) | Nhánh chưa được nhóm duyệt | `P5-0-01-git-log.png`. Không cần che gì. Word: Chương 2, mục 2.1 "Mã nguồn triển khai" |
| 0.2 | Tạo tunnel **riêng** cho shop: `cloudflared tunnel login`, rồi `cloudflared tunnel create sneakerstore` | Tạo file `C:\Users\<bạn>\.cloudflared\<TUNNEL_ID>.json` | Lệnh đòi ghi đè tunnel `lab5` hoặc tunnel có sẵn khác | `P5-0-02-tunnel-create.png`. Che Tunnel ID (trừ 4 ký tự đầu) và đường dẫn có tên user. Word: mục 2.3 "Cloudflare Tunnel" |
| 0.3 | **Cần nhóm đồng ý vì đây là thay đổi DNS.** Chạy `cloudflared tunnel route dns sneakerstore sneakerstore.duonghieuduc.id.vn` | Cloudflare có thêm **một** bản ghi CNAME `sneakerstore`, ở chế độ Proxied, trỏ `<id>.cfargotunnel.com`. Các bản ghi cũ giữ nguyên | Lệnh báo bản ghi đã tồn tại và trỏ chỗ khác: dừng lại, hỏi chủ zone | `P5-0-03-dns-cname.png` (chụp trang DNS chỉ lọc tên `sneakerstore`). Che Zone ID, email, Tunnel ID. Word: mục 2.2 "DNS Cloudflare" |
| 0.4 | Không đổi SSL/TLS toàn zone. Chỉ **xem** *SSL/TLS → Edge Certificates* | Universal SSL Active, Always Use HTTPS giữ nguyên như cũ | – | `P5-0-04-edge-cert.png`. Che Zone ID. Word: mục 2.4 "HTTPS" |
| 0.5 | Tạo khóa GPG dùng cho backup: `gpg --quick-gen-key "SneakerStore backup <email-nhóm>" default default 2y`, rồi `gpg --armor --export <email> > backup-recipient.asc` | Có file khóa công khai `backup-recipient.asc`. Khóa bí mật chỉ nằm trên PC | – | Không chụp |
| 0.6 | Tạo khóa SSH `ssh-keygen -t ed25519 -f ssadmin_ed25519` (khóa quản trị), và `-f sneakerstore_ci` (khóa cho CI) | Có hai cặp khóa | – | Không chụp khóa |
| 0.7 | Lấy manifest digest của bản cần triển khai: tải artifact `release-manifest` của lần chạy workflow đã duyệt (patch của thành viên 4), hoặc tự viết theo mẫu `infra/zhost/release.env.example` | File `release.env` có 3 dòng `...@sha256:<64 hex>` và `APP_VERSION` | Có dòng dùng tag `latest` hoặc không có digest | Không chụp |

## Giai đoạn 1 · Khảo sát chỉ đọc (session chính)

Các lệnh trong giai đoạn này chỉ đọc, không thay đổi gì trên máy. Lưu toàn bộ output làm mốc "trước" để so sánh ở giai đoạn 9.

| Bước | Lệnh | Kết quả mong đợi | Dừng nếu | Ảnh |
|---|---|---|---|---|
| 1.1 | `uname -m; . /etc/os-release; echo $PRETTY_NAME; free -m; df -h /; swapon --show` | `x86_64`, Ubuntu 24.04.x. MemAvailable ≥ 900 MiB. `/` còn trống ≥ 2,5 GiB | MemAvailable < 900 MiB hoặc trống < 2,5 GiB: xem lại ngân sách trong báo cáo, mục 6 | `P5-1-01-tai-nguyen.png`. Che hostname. Word: mục 2.1 "Hiện trạng VPS" |
| 1.2 | `docker info --format '{{.ServerVersion}} {{.CgroupDriver}} {{.CgroupVersion}} {{.DockerRootDir}}'; docker compose version` | Có `systemd 2` | Cgroup driver không phải `systemd`: slice không áp dụng được, phải dừng | `P5-1-02-docker.png`. Word: mục 2.1 |
| 1.3 | `sudo ss -ltnp \| grep -E ':(80\|443\|3000\|3001\|8188\|8404\|8686\|9090) '` | 80/443/8404 thuộc haproxy, 3000/3001/9090 thuộc lab, **8188 trống**, 8686 thuộc sshd | 8188 đang có tiến trình khác dùng | `P5-1-03-cong.png`. Che các IP. Word: mục 2.1 |
| 1.4 | Từ Windows: `curl.exe -s -o NUL -w "%{http_code} %{url}\n" https://duonghieuduc.id.vn https://www.duonghieuduc.id.vn https://my.duonghieuduc.id.vn https://load.duonghieuduc.id.vn https://lab5.duonghieuduc.id.vn` | Ghi lại mã trạng thái hiện tại của từng site, làm mốc trước | – | `P5-1-04-lab-truoc.png`. Word: mục 2.6 "Bảo toàn lab" |
| 1.5 | `sudo ufw status verbose; sudo systemctl is-active fail2ban; sudo sshd -T \| grep -E '^(port\|permitrootlogin\|passwordauthentication) '` | UFW active, 8686 cho phép trên tailscale0. Ghi lại trạng thái fail2ban và các tham số sshd | – | `P5-1-05-ufw-ssh.png`. Che IP. Word: mục 3.1 "UFW", mục 3.2 "SSH" |
| 1.6 | `docker ps --format '{{.Names}}\t{{.Label "com.docker.compose.project"}}'` | Danh sách container của lab. Chưa có project `sneakerstore` | Đã có project tên `sneakerstore` mà không rõ nguồn gốc | Không chụp |

## Giai đoạn 2 · Tài khoản sudo, SSH key, chuẩn bị tắt đăng nhập root

| Bước | Lệnh | Kết quả mong đợi | Dừng nếu | Hoàn tác |
|---|---|---|---|---|
| 2.1 | `sudo adduser --disabled-password --gecos "" ssadmin && sudo usermod -aG sudo ssadmin && sudo passwd ssadmin` (đặt mật khẩu sudo mạnh, chỉ dùng cho sudo) | Tạo user `ssadmin` thuộc nhóm `sudo` | – | `sudo deluser --remove-home ssadmin` |
| 2.2 | `sudo install -d -m 700 -o ssadmin -g ssadmin /home/ssadmin/.ssh`, dán **khóa công khai** `ssadmin_ed25519.pub` vào `/home/ssadmin/.ssh/authorized_keys`, rồi `chmod 600` và `chown ssadmin:` | File quyền 600, owner ssadmin | – | Xóa file |
| 2.3 | **Kiểm tra đường cứu hộ.** Mở session MobaXterm **mới** với user `ssadmin`, khóa `ssadmin_ed25519`, cổng 8686. Chạy `sudo -v && id` | Đăng nhập bằng khóa không hỏi mật khẩu SSH, `sudo` chạy được | Không đăng nhập được: **không làm bước 2.4** | – |
| 2.4 | Xác nhận còn đường cứu hộ thứ hai: web console (VNC) của Zhost đăng nhập được | Thấy được màn hình console | Không có console: chỉ làm 2.5 với `PermitRootLogin prohibit-password`, ghi rõ ngoại lệ vào báo cáo | – |
| 2.5 | Từ session `ssadmin`: `sudo install -m 644 /opt/sneakerstore/infra/zhost/ssh/10-sneakerstore-hardening.conf /etc/ssh/sshd_config.d/` (nếu chưa clone mã thì làm sau bước 4.1), rồi `sudo sshd -t && sudo systemctl reload ssh` | `sshd -t` không in gì. Reload không cắt các phiên đang mở | `sshd -t` báo lỗi | `sudo rm /etc/ssh/sshd_config.d/10-sneakerstore-hardening.conf && sudo systemctl reload ssh` |
| 2.6 | `sudo sshd -T \| grep -E '^(permitrootlogin\|passwordauthentication\|kbdinteractiveauthentication\|maxauthtries) '`. Sau đó mở session mới với root | `permitrootlogin no`, `passwordauthentication no`. Root bị từ chối, `ssadmin` vẫn vào được | `ssadmin` không vào được: hoàn tác ngay từ phiên cứu hộ | Như 2.5 |

Ảnh cho giai đoạn này (Word: Chương 3, mục 3.2 "SSH và tài khoản quản trị"; che IP Tailscale, hostname, fingerprint khóa):
- `P5-2-01-ssadmin-sudo.png`: kết quả bước 2.3.
- `P5-2-02-sshd-T.png`: kết quả bước 2.6.
- `P5-2-03-root-bi-tu-choi.png`: lỗi "Permission denied" khi đăng nhập root.

## Giai đoạn 3 · Fail2ban cho SSH 8686 và kiểm tra UFW (không sửa UFW)

| Bước | Lệnh | Kết quả mong đợi | Dừng nếu | Ảnh |
|---|---|---|---|---|
| 3.1 | `sudo apt-get install -y fail2ban` (chỉ khi chưa cài) | Cài xong, không đụng tới jail của lab | Gói này đã do lab quản lý theo cách khác: hỏi chủ lab trước khi thêm jail | – |
| 3.2 | Sửa `ignoreip` trong `infra/zhost/fail2ban/jail.d/sneakerstore-sshd.local`, thêm **IP Tailscale của máy bạn**. Sau đó `sudo install -m 644 ... /etc/fail2ban/jail.d/`, chạy `sudo fail2ban-client -t && sudo systemctl enable --now fail2ban && sudo fail2ban-client reload` | `fail2ban-client status sshd` có `Currently banned: 0`. Dòng `Journal matches` có `_SYSTEMD_UNIT=ssh.service` | `-t` báo lỗi | `P5-3-01-fail2ban-status.png`. Word: mục 3.3 |
| 3.3 | Thử chặn từ một thiết bị khác trong tailnet (không dùng máy đang quản trị): đăng nhập sai khóa 6 lần, sau đó chạy `sudo fail2ban-client status sshd` | `Total banned: 1`, IP thiết bị thử nằm trong danh sách bị chặn | – | `P5-3-02-fail2ban-ban.png`. Che IP. Word: mục 3.3. Gỡ chặn bằng `sudo fail2ban-client set sshd unbanip <ip>` |
| 3.4 | `sudo ufw status numbered` (**chỉ đọc**) | Không có rule mới nào cho shop. Shop không cần mở cổng inbound vì tunnel đi ra ngoài, còn 8188 chỉ nghe trên loopback | – | `P5-3-03-ufw.png`. Che IP. Word: mục 3.1 |

## Giai đoạn 4 · Mã nguồn, bí mật và kiểm tra trước triển khai (session `ssadmin`)

| Bước | Lệnh | Kết quả mong đợi | Dừng nếu | Hoàn tác |
|---|---|---|---|---|
| 4.1 | `sudo git clone --branch feat/zhost-p5-infra <repo-url> /opt/sneakerstore && sudo chown -R root:root /opt/sneakerstore` | Có mã tại `/opt/sneakerstore` | Thư mục `/opt/sneakerstore` đã tồn tại, chứa dữ liệu khác | `sudo rm -rf /opt/sneakerstore` (chỉ áp dụng khi chưa chạy bước 6) |
| 4.2 | `sudo /opt/sneakerstore/infra/zhost/make-secrets.sh` | Có 8 file trong `/opt/sneakerstore/secrets`: thư mục quyền 0711, mỗi file 0400, chủ sở hữu 70, 1000 hoặc 65532 | – | Xóa thư mục `secrets/` (chỉ khi DB chưa khởi tạo) |
| 4.3 | Chép `<TUNNEL_ID>.json` lên `/tmp` bằng SFTP của MobaXterm. Chạy `sudo .../make-secrets.sh --cloudflared /tmp/<TUNNEL_ID>.json && shred -u /tmp/<TUNNEL_ID>.json`, rồi sửa `TUNNEL_ID_PLACEHOLDER` trong `infra/cloudflared/config.yml` | Có file `cloudflared_credentials.json` thuộc 65532:101, quyền 0400 | – | – |
| 4.4 | Chép `backup-recipient.asc` sang `/opt/sneakerstore/secrets/` (quyền 0400 root) | Backup sẽ được mã hóa | – | – |
| 4.5 | `sudo cp infra/zhost/env.prod.example /opt/sneakerstore/.env.prod && sudo chmod 600 /opt/sneakerstore/.env.prod`, đặt `COMPOSE_PROFILES=` (để trống: **chưa bật tunnel**) | File chỉ chứa cấu hình không bí mật | – | – |
| 4.6 | `sudo install -m 644 infra/zhost/systemd/* /etc/systemd/system/ && sudo systemctl daemon-reload && systemctl show sneakerstore.slice -p CPUQuotaPerSecUSec -p MemoryMax` | `CPUQuotaPerSecUSec=850ms`, `MemoryMax=788529152` | – | `sudo rm /etc/systemd/system/sneakerstore*; sudo systemctl daemon-reload` |
| 4.7 | `sudo /opt/sneakerstore/infra/zhost/preflight.sh` | `0 hard failure(s)` | Có hard failure | – |

Ảnh:
- `P5-4-01-secrets-ls.png`: chụp `sudo ls -ln /opt/sneakerstore/secrets`, chỉ để thấy tên file, chủ sở hữu và quyền. **Không** chụp lệnh `cat` hay nội dung file. Word: mục 3.8 "Bảo vệ ENV và bí mật".
- `P5-4-02-preflight.png`: che IP. Word: mục 2.1.

## Giai đoạn 5 · Triển khai kín (chưa công khai)

| Bước | Lệnh | Kết quả mong đợi | Dừng nếu | Hoàn tác |
|---|---|---|---|---|
| 5.1 | Chép `release.env` (manifest digest) vào `/tmp`, chạy `sudo /opt/sneakerstore/infra/zhost/deploy.sh --manifest /tmp/release.env` | Log lần lượt: pulling, migrate (`All migrations have been successfully applied`), up `--wait`, verify `ok` ở 8 mục (lần đầu DB trống nên có thêm dòng `note: catalogue empty`), cuối cùng `deployed <version>` | Thiếu dung lượng, migration lỗi, hoặc verify FAIL. Nếu đã có bản đang chạy, script tự dựng lại **bản đang chạy** (`release.env`). Lần deploy đầu không có gì để quay về: container được giữ nguyên để chẩn đoán | `cd /opt/sneakerstore && sudo docker compose -p sneakerstore --env-file .env.prod --env-file release.env -f docker-compose.prod.yml down` (giữ volume) |
| 5.2 | `sudo docker compose -p sneakerstore --env-file .env.prod --env-file release.env -f docker-compose.prod.yml ps` và `sudo docker ps --format '{{.Names}} {{.Ports}}' \| grep sneakerstore` | Mọi service `healthy`. **Chỉ một** cổng được publish: `127.0.0.1:8188->8080` | Thấy cổng 3000, 4000 hoặc 5432 được publish | Như 5.1 |
| 5.3 | `systemd-cgls -u sneakerstore.slice \| head -20; systemctl status sneakerstore.slice` | Các scope `docker-<id>.scope` nằm dưới slice. Memory dưới khoảng 450 MiB khi nhàn rỗi | Container nằm ngoài slice | – |
| 5.4 | Xem shop kín bằng MobaXterm: *Tunneling → New SSH tunnel → Local port forwarding*, local `18188` → remote `127.0.0.1:8188` qua session `ssadmin`. Mở `http://localhost:18188/products` | Danh mục sản phẩm, ảnh và bộ lọc hiển thị đúng | Trang hiện "Backend unavailable" | – |
| 5.5 | Tạo tài khoản admin thật: `sudo docker compose ... run --rm backend npm run admin:create` | Có 4 prompt, in ra `ADMIN` | – | – |
| 5.6 | Sau khi thêm thương hiệu và sản phẩm đầu tiên ở `/admin` (qua tunnel 18188), chạy `sudo /opt/sneakerstore/infra/zhost/verify.sh <APP_VERSION>` | 8 dòng `ok`, không còn dòng `note: catalogue empty`. Trang `/products` chứa id thương hiệu vừa lấy từ API, trang chủ có link `/products/<slug>` | Dòng `FAIL ... outage/fallback content`: SSR trả 200 nhưng hiện bảng "Backend API đang tạm ngưng" | – |

Ảnh (Word: Chương 2, mục 2.5 "Triển khai container"; che IP):
- `P5-5-01-deploy-log.png`: lấy đoạn từ migrate tới `deployed`.
- `P5-5-02-compose-ps.png`
- `P5-5-03-slice.png`
- `P5-5-04-shop-kin.png`: trình duyệt ở `localhost:18188`.

## Giai đoạn 6 · Công khai qua Tunnel riêng

| Bước | Lệnh | Kết quả mong đợi | Dừng nếu | Hoàn tác |
|---|---|---|---|---|
| 6.1 | Sửa `/opt/sneakerstore/.env.prod` thành `COMPOSE_PROFILES=tunnel`, rồi chạy lại `sudo .../deploy.sh --manifest /tmp/release.env` (hoặc `docker compose ... up -d --wait cloudflared`) | `cloudflared` healthy. Log có `Registered tunnel connection` (thường 4 dòng) | Log báo lỗi credentials | `docker compose ... stop cloudflared`: shop lập tức không còn công khai |
| 6.2 | Từ Windows: `curl.exe -sI https://sneakerstore.duonghieuduc.id.vn/` | `HTTP/2 200`, `server: cloudflare`, có `strict-transport-security: max-age=31536000`, `content-security-policy` kết thúc bằng `upgrade-insecure-requests` | 502 hoặc 530: xem log `cloudflared` | Như 6.1 |
| 6.3 | `curl.exe -sI http://sneakerstore.duonghieuduc.id.vn/products` | `301` hoặc `308` sang `https://...` (do Cloudflare hoặc gateway) | Trả 200 qua http | – |
| 6.4 | `curl.exe -s https://sneakerstore.duonghieuduc.id.vn/api/health` | `"database":"up"` | – | – |
| 6.5 | Trên VPS: `sudo docker logs --tail 5 sneakerstore-gateway-1` | Trường `ip` là IP thật của bạn (khớp với `curl.exe -s https://ifconfig.me`), trường `peer` là `unix:` | `ip` là IP nội bộ: realip không hoạt động | – |
| 6.6 | Thử truy cập thẳng origin, bỏ qua Cloudflare, từ Windows: `curl.exe -m 5 http://<IP-VPS>:8188/`, `:4000`, `:5432` | Tất cả timeout hoặc bị từ chối. Shop chỉ đi vào được qua tunnel | Có cổng nào trả lời | Như 5.1 |

Ảnh:
- `P5-6-01-https-headers.png`: Word mục 2.4.
- `P5-6-02-redirect.png`: Word mục 2.4.
- `P5-6-03-ip-that-log.png`: che IP thật, chỉ chừa 2 octet cuối. Word mục 3.6 "Xác thực nguồn proxy và IP khách".
- `P5-6-04-origin-dong.png`: che IP VPS. Word mục 3.6.
- `P5-6-05-website.png`: chụp trình duyệt ở trang chủ và trang sản phẩm. Word mục 2.5.

**Về IP của VPS.** Subdomain `load.duonghieuduc.id.vn` đang để DNS only và trỏ thẳng IP VPS, nên IP này vẫn công khai. Tunnel giúp shop không mở cổng inbound nào, và origin không trả lời khi truy cập trực tiếp (bước 6.6). Tuy vậy, tấn công nhắm vào IP chung vẫn có thể làm nghẽn băng thông hoặc CPU của cả máy. Ghi rõ ngoại lệ này trong báo cáo, mục 3.6.

## Giai đoạn 7 · Rate limit, WAF, backup và tự phục hồi

| Bước | Lệnh (Windows PowerShell trừ khi ghi khác) | Kết quả mong đợi | Ảnh (Word) |
|---|---|---|---|
| 7.1 | `1..80 \| % { (iwr -SkipHttpErrorCheck -UseBasicParsing "https://sneakerstore.duonghieuduc.id.vn/api/products?limit=4&n=$_").StatusCode } \| group` | Có cả 200 và 429, không có 5xx. Chờ 60 giây rồi gửi lại thì trả 200 | `P5-7-01-rate-limit.png` (mục 3.4) |
| 7.2 | `curl.exe -s -o NUL -w "%{http_code}\n"` lần lượt với `/.env`, `/wp-login.php`, `"/products?q=<script>"`, và với `-A sqlmap/1.8 /` | 403 (với một số đường dẫn Cloudflare có thể chặn trước) | `P5-7-02-waf.png` (mục 3.5) |
| 7.3 | VPS: `sudo systemctl enable --now sneakerstore-backup.timer sneakerstore-watchdog.timer && sudo systemctl start sneakerstore-backup.service && sudo ls -l /var/backups/sneakerstore` | Có `*-db.dump.gpg`, `*-uploads.tgz.gpg`, `*.sha256`, quyền 0600 | `P5-7-03-backup.png` (mục 2.6) |
| 7.4 | Giải mã thử trên PC rồi chạy `restore.sh verify <prefix>` (trên VPS hoặc máy có Docker) | In ra số bảng, sản phẩm và đơn hàng, cuối cùng là `verify ok` | `P5-7-04-restore-verify.png` (mục 2.6) |
| 7.5 | Tự phục hồi: `sudo kill -9 $(docker inspect -f '{{.State.Pid}}' sneakerstore-backend-1)`, rồi `watch -n1 docker ps` | backend tự khởi động lại, khoảng 15–30 giây sau báo `healthy`. Trang `/products` vẫn trả 200 nhờ cache | `P5-7-05-self-heal.png` (mục 2.5) |
| 7.6 | `systemctl list-timers 'sneakerstore*'` | Có 2 timer active | `P5-7-06-timers.png` (mục 2.5) |

## Giai đoạn 8 · CI/CD qua Tailscale (phối hợp thành viên 4, khi patch đã được duyệt)

1. **Tailnet.** Trong admin Tailscale, thêm tag `tag:ci` vào ACL, chỉ cho phép `tag:ci → <VPS>:8686`. Tạo OAuth client có scope `auth_keys`, gắn tag `tag:ci`. Lưu vào GitHub Secrets `TS_OAUTH_CLIENT_ID` và `TS_OAUTH_SECRET`.
2. **User deploy.** `sudo adduser --disabled-password --gecos "" ssdeploy`. Dán một dòng theo mẫu `infra/zhost/ssh/ssdeploy.authorized_keys.example` (thay khóa công khai `sneakerstore_ci.pub`). Sau đó `sudo visudo -cf infra/zhost/sudoers.d/sneakerstore-deploy && sudo install -m 440 infra/zhost/sudoers.d/sneakerstore-deploy /etc/sudoers.d/`. **Không** thêm `ssdeploy` vào nhóm `docker` hay `sudo`.
3. **Host key.** Chạy `ssh-keyscan -p 8686 <tên-tailscale-VPS>` **từ máy quản trị**, so fingerprint với `sudo ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` trên VPS. Khớp thì lưu vào secret `VPS_KNOWN_HOSTS`. Lưu thêm `VPS_HOST` (tên Tailscale) và `VPS_SSH_KEY` (khóa riêng `sneakerstore_ci`).
4. **Chạy thử.** Chạy workflow bằng *Run workflow*. Job deploy in log của `deploy.sh`, bước cuối báo `live <tag>`. Ảnh `P5-8-01-actions.png`: che tên tailnet và IP. Word: mục 2.7 "CI/CD".
5. **Rollback.** Chạy `sudo /opt/sneakerstore/infra/zhost/deploy.sh --rollback`. Kết quả: bản trước (`release.prev.env`) chạy lại, `verify` đạt, và hai file được hoán đổi. Chạy `--rollback` lần nữa sẽ quay lại bản mới hơn. Nếu bản trước không qua `verify` thì script dừng và giữ nguyên `release.env`. Ảnh `P5-8-02-rollback.png`, Word mục 2.7.

## Giai đoạn 9 · Xác nhận lab không bị ảnh hưởng

Chạy lại bước 1.4, rồi trên VPS chạy:

```
free -m
docker stats --no-stream
systemctl status sneakerstore.slice
```

**Kết quả mong đợi:**
- Mọi site lab trả **đúng mã** như ở mốc trước.
- Slice của shop không vượt `MemoryMax`.
- `swapon --show` không tăng liên tục.

Ảnh `P5-9-01-lab-sau.png`. Word: mục 2.6 "Bảo toàn lab", đặt cạnh `P5-1-04`.

## Điều kiện dừng chung

Dừng ngay và hoàn tác bước gần nhất nếu xảy ra một trong các trường hợp sau:
- Một site lab đổi mã trạng thái.
- Grafana, Kuma hoặc Prometheus mất kết nối.
- `MemAvailable` dưới 250 MiB trong hơn 1 phút.
- Swap tăng liên tục.
- `dmesg` có `Out of memory` nhắm vào tiến trình **không thuộc** shop.

**Hoàn tác toàn phần** (giữ dữ liệu):
1. Chạy `docker compose -p sneakerstore ... down`.
2. Tắt timer: `systemctl disable --now sneakerstore-backup.timer sneakerstore-watchdog.timer`.
3. Nếu muốn gỡ hẳn khỏi Internet, xóa CNAME `sneakerstore` trên Cloudflare.

Lab không cần bất kỳ thao tác nào vì không có cấu hình nào của lab bị sửa.

## Vị trí ảnh trong Word (tóm tắt)

| Chương / mục | Ảnh |
|---|---|
| 2.1 Hiện trạng và mã nguồn | P5-0-01, P5-1-01, P5-1-02, P5-1-03, P5-4-02 |
| 2.2 DNS Cloudflare | P5-0-03 |
| 2.3 Cloudflare Tunnel riêng | P5-0-02 |
| 2.4 HTTPS và chuyển hướng | P5-0-04, P5-6-01, P5-6-02 |
| 2.5 Container, tự khởi động, tự phục hồi | P5-5-01..04, P5-6-05, P5-7-05, P5-7-06 |
| 2.6 Sao lưu và bảo toàn lab | P5-1-04, P5-7-03, P5-7-04, P5-9-01 |
| 2.7 CI/CD | P5-8-01, P5-8-02 |
| 3.1 UFW | P5-1-05, P5-3-03 |
| 3.2 SSH key, sudo, root login | P5-2-01..03 |
| 3.3 Fail2ban | P5-3-01, P5-3-02 |
| 3.4 Rate limiting | P5-7-01 |
| 3.5 WAF | P5-7-02 |
| 3.6 Nguồn proxy và IP khách | P5-6-03, P5-6-04 |
| 3.7 Cô lập DB và phân quyền | Ảnh `isolation.json` lấy từ bằng chứng local, cộng thêm lệnh `docker network inspect sneakerstore_db --format '{{.Internal}}'` → `true` |
| 3.8 Bảo vệ ENV và bí mật | P5-4-01 |
