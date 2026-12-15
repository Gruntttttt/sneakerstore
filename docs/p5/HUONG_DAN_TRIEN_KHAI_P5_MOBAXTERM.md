# Thực hành phần 2 và 3 trên Zhost bằng MobaXterm

**Điểm bắt đầu hiện tại** · Làm bước 0.1 và giai đoạn 1 để thu bằng chứng. Đợt S3 (15/12/2026): đĩa đã đạt 7.080/6.640 MiB. RAM cần MemAvailable + A ≥ 1.135 MiB để cài kín (1.071 để cập nhật, 1.135 để bật công khai). Chỉ cài trong cửa sổ yên, khi máy chưa có shop đạt ngưỡng. Chưa có bản phát hành GHCR đã xác nhận. Dừng trước mọi thay đổi nếu chưa đủ điều kiện ở [mục 7 báo cáo](HOAN_THIEN_HA_TANG_P5_ZHOST.md#7-ngân-sách-tài-nguyên-trên-zhost). [Checklist 14 tiêu chí](CHECKLIST_NGHIEM_THU_P5.md) phân biệt kết quả local với việc cần làm trên VPS.

Đây là quy trình để người phụ trách thực hành sau khi được duyệt. P5 chưa đăng nhập VPS, chưa tạo tunnel, chưa sửa DNS, chưa phát hành. Không chạy các script cũ dưới `infra/scripts/`. Giữ nguyên HAProxy, Apache, MySQL, UFW, SSH 8686, Tailscale và Serve, tunnel lab5, toàn bộ ingress, chứng chỉ, container, volume và lịch tác vụ của lab.

## 0. Chuẩn bị trên Windows

**0.1 · Lấy đúng mã local.** Trong PowerShell tại kho chính, kiểm tra các nhánh và gói host. Cấu hình hạ tầng đã duyệt nằm trên nhánh tích hợp `integration/zhost-p5`, chưa có trên remote. Nhánh này phải chứa commit đã xác minh `58b372e` (cấu hình cuối S3). Không tạo gói từ `feat/zhost-p5-infra`: nhánh đó dừng ở bản cũ `69afdec`. Gói `P5_HOST.tar` trong thư mục bàn giao lấy từ Git, giữ quyền thực thi Linux. So SHA-256 với bảng bàn giao. Muốn tự tạo lại, dùng lệnh dưới: lệnh ghi ra thư mục tạm, không đè gói bàn giao, và dòng kiểm commit tổ tiên phải in `True` trước khi dùng gói. Không chép cả thư mục dự án, file `.env` local hoặc ZIP bằng chứng lên VPS.

```powershell
Set-Location C:\Users\ADMIN\Downloads\sneakerstore
git branch -vv --list '*p5*'
git merge-base --is-ancestor 58b372e integration/zhost-p5; $LASTEXITCODE -eq 0
git log --oneline e44af40..integration/zhost-p5
$out = "$env:TEMP\P5_HOST.tar"
git archive --format=tar --output=$out integration/zhost-p5 docker-compose.prod.yml infra/zhost infra/nginx/nginx.conf infra/nginx/shop infra/postgres infra/cloudflared/config.yml
Get-FileHash -Algorithm SHA256 -LiteralPath $out
```

**0.2–0.4 · Chỉ dành cho giai đoạn 6.** Bỏ qua hoàn toàn khi chạy kín. Chủ zone kiểm tra tên shop chưa tồn tại, danh sách tunnel và trạng thái Universal SSL. Giữ mọi bản ghi, SSL/TLS và rule toàn zone như cũ.

**0.5 · Backup.** Dùng GnuPG trên PC, tạo khóa mã hóa dự phòng có mật khẩu, lưu khóa riêng và bản khôi phục ngoài VPS. Chỉ xuất khóa công khai theo fingerprint bằng `gpg --armor --output backup-recipient.asc --export FINGERPRINT`. Không dùng chuyển hướng PowerShell để ghi file khóa.

**0.6 · SSH.** Nếu cần tài khoản mới, dùng `ssh-keygen -t ed25519 -f ssadmin_ed25519` với passphrase, giữ private key trên PC. Chỉ đưa file `.pub` lên máy chủ. Khóa CI là cặp khác, chưa cần tạo.

**0.7 · Bản phát hành.** Đối chiếu artifact `release-manifest` do nhóm duyệt hoặc lập `release.env` từ ba digest thật của cùng commit. Mẫu `infra/zhost/release.env.example` chỉ minh họa. Repo cố định `ghcr.io/gruntttttt/sneakerstore-` với hậu tố `backend`, `frontend` và `backend-migrate`, mỗi giá trị có `@sha256:` cùng 64 số hex thường. `APP_VERSION` là SHA hoặc tag của bản build. Kiểm tra linux/amd64, target runner/runner/migrate, URL frontend khi build và quyền đọc package. Chưa có digest thì dừng ở khảo sát. Không dùng digest registry mô phỏng hoặc số 0 trong mẫu.

### Thiết lập MobaXterm và ảnh

- Kết nối Tailscale hiện có trên PC. Mở **Session → SSH**, Remote host là tên hoặc IP Tailscale đã xác nhận, cổng **8686**, tài khoản quản trị hiện có. Kiểm fingerprint qua nguồn quản trị tin cậy. Dừng nếu lệch. Không bật Tailscale SSH.
- Giữ tab A làm phiên cứu hộ. Tab B để chạy lệnh Ubuntu. Dùng PowerShell Windows cho các khối ghi PowerShell. Dùng SFTP của tab SSH để gửi file vào thư mục cá nhân. Trước khi đổi quyền SSH cần mở được console Zhost.
- Lưu ảnh trong `Anh_P5/`. Tắt ghi terminal khi xử lý khóa hoặc thông tin đăng nhập. Che địa chỉ IP công khai và tailnet, hostname, email, fingerprint, Zone/Account/Tunnel ID, token, cookie, QR và nội dung bí mật. Chụp lệnh cùng kết quả, ghi thời điểm và chú thích vị trí trong Word theo bảng cuối.

## 1. Khảo sát chỉ đọc

**1.1–1.3 · Tab A.** Không cài gói hay đổi cấu hình. Ghi lại đúng đơn vị, múi giờ và thời điểm.

```bash
date -Is
uname -m
cat /etc/os-release
free -m
swapon --show
vmstat 1 10
cat /proc/pressure/{cpu,memory,io}
df -B1 / /var/lib/docker /var/lib/containerd /var/log
df -i /
sudo docker info --format '{{.ServerVersion}} {{.CgroupDriver}} {{.CgroupVersion}} {{.DockerRootDir}}'
sudo docker compose version
sudo ss -ltnp
sudo systemctl is-active haproxy apache2 mysql tailscaled docker
```

Máy khảo sát là Ubuntu 24.04 amd64, Docker cgroup v2 driver systemd. Kiểm tra HAProxy 80/443/8404, SSH 8686, Grafana 3000, Kuma 3001, Prometheus 9090, exporter 9100 và Nginx lab 8096. Cổng 8188 phải trống khi cài mới. Giữ đường Serve hiện có. So sánh trạng thái thực, không bật dịch vụ chỉ để khớp mẫu.

**1.4 · PowerShell trên PC.** Ghi mã HTTP và thời gian từng site trước, trong và sau. Dùng thêm kiểm tra nội dung cùng dashboard sẵn có. Tên hoặc đường dẫn riêng của lab cần so với danh sách chủ lab quản lý.

```powershell
$sites = 'duonghieuduc.id.vn','www.duonghieuduc.id.vn','my.duonghieuduc.id.vn','load.duonghieuduc.id.vn','lab5.duonghieuduc.id.vn'
foreach ($site in $sites) {
    curl.exe -sS --max-time 10 -o NUL -w "%{http_code} %{time_total} %{url_effective}\n" "https://$site/"
}
```

**1.5–1.6 · Tab A.** Kiểm tra quyền truy cập qua `tailscale0`, không công khai 8686. Không xuất `docker inspect` đầy đủ.

```bash
sudo ufw status numbered
sudo sshd -T | grep -E '^(port|permitrootlogin|passwordauthentication|authenticationmethods) '
sudo systemctl is-active fail2ban
sudo docker ps -a --format '{{.Names}} {{.Ports}} {{.Label "com.docker.compose.project"}}'
sudo docker volume ls --filter name=sneakerstore
sudo docker network ls
sudo docker stats --no-stream
sudo ls -ld /opt/sneakerstore /var/backups/sneakerstore
```

**Quyết định sau khảo sát.** Thiếu bất kỳ điều kiện nào thì chỉ lưu ảnh và kết quả. Với máy chưa cài, cần MemAvailable tối thiểu **1.375 MiB**, dung lượng trống **6.640 MiB** trên filesystem chung, đủ inode và mạng Docker không chồng Tailscale. Hai ngưỡng lấy mức lớn nhất của bốn pha cài mới, vận hành, cập nhật và rollback (báo cáo mục 7), để sau khi cài vẫn còn cập nhật được. Ngưỡng cũ 1.183/5.360 chỉ đủ chạy một bản, lần cập nhật đầu tiên sẽ bị preflight chặn. Thu nền 24–72 giờ gồm giờ lab bận. Số đo tức thời và `preflight.sh --install` đều cần thiết. Không hạ ngưỡng để máy đạt. Có dữ liệu, project cùng tên, port xung đột, trạng thái lab bất thường, chưa duyệt mã, thời gian thao tác hoặc bản phát hành thì dừng. Không prune, hạ trần lab, xóa log, tăng swap, restart Docker hay reboot.

## 2. SSH key, sudo và đường cứu hộ

Chỉ làm phần cần thiết sau phê duyệt của chủ máy. Nếu đã có tài khoản và chính sách phù hợp, dùng bằng chứng hiện trạng. Các bước 2.5–2.6 và 3.2 cần file ở bước 4.1. Có thể làm 4.1 trước các bước đó. Mọi thay đổi chính sách dùng chung cần duyệt riêng, không phải điều kiện để khảo sát.

**2.1–2.3.** Chỉ tạo khi `getent passwd ssadmin` xác nhận chưa có. Gửi khóa công khai vào home của tài khoản đang thao tác. Không ghi đè `authorized_keys` hiện hữu.

```bash
sudo adduser ssadmin
sudo usermod -aG sudo ssadmin
sudo install -d -m 700 -o ssadmin -g ssadmin /home/ssadmin/.ssh
sudo install -m 600 -o ssadmin -g ssadmin "$HOME/ssadmin_ed25519.pub" /home/ssadmin/.ssh/authorized_keys
```

Mở phiên **mới** trên MobaXterm, chọn *Advanced SSH settings → Use private key*, tài khoản `ssadmin`, cổng 8686. Chạy `sudo -v && id`. Chỉ nhập mật khẩu sudo trong terminal tương tác.

**2.4–2.6.** Kiểm tra console cứu hộ và khóa của mọi quản trị viên lab trước khi tắt root hoặc mật khẩu. Thiếu đường cứu hộ thì hoãn. Sau 4.1, chỉ khi file đích chưa có và đã kiểm tra các drop-in khác, chạy trong tab B.

```bash
file=/etc/ssh/sshd_config.d/10-sneakerstore-hardening.conf
sudo test ! -e "$file" && sudo install -m 644 /opt/sneakerstore/infra/zhost/ssh/10-sneakerstore-hardening.conf "$file" &&
sudo sshd -t && sudo systemctl reload ssh
sudo sshd -T | grep -E '^(port|permitrootlogin|passwordauthentication|kbdinteractiveauthentication|authenticationmethods) '
```

Cần cổng 8686, root và password đều `no`, `publickey` hoạt động trong phiên mới có sudo. Nếu lỗi, dùng tab A chuyển **riêng file vừa tạo** ra ngoài thư mục cấu hình bằng `sudo mv /etc/ssh/sshd_config.d/10-sneakerstore-hardening.conf /root/10-sneakerstore-hardening.conf.p5-disabled` rồi `sudo sshd -t && sudo systemctl reload ssh`. Không đóng tab A trước khi thử lại.

## 3. Fail2ban và UFW

**3.1–3.4.** Dùng `sudo fail2ban-client status` và `sudo fail2ban-client status sshd` nếu đã cài. Mẫu `infra/zhost/fail2ban/jail.d/sneakerstore-sshd.local` tác động jail chung `[sshd]`. Nếu jail do lab quản lý, giữ nguyên và ghi ngoại lệ. Không tự cài thêm gói trên máy đang phục vụ lab. Khi chủ lab duyệt và không có cấu hình bị ghi đè, tạo bản sao mẫu, bổ sung duy nhất IP Tailscale của máy cứu hộ với /32 vào `ignoreip`, tránh miễn trừ cả dải.

```bash
j=/etc/fail2ban/jail.d/sneakerstore-sshd.local
sudo test ! -e "$j" && sudo install -m 644 /opt/sneakerstore/infra/zhost/fail2ban/jail.d/sneakerstore-sshd.local "$j"
sudoedit "$j"
sudo fail2ban-client -t && sudo fail2ban-client reload sshd
sudo fail2ban-client status sshd
sudo ufw status numbered
```

Dừng nếu lệnh cài không thành công. Chỉ reload jail đã hoạt động. Nếu chưa có dịch vụ hoặc jail, để chủ máy quyết định lịch kích hoạt. Khi lỗi, chuyển file vừa thêm về `/root/sneakerstore-sshd.local.p5-disabled`, kiểm tra và nạp lại đúng jail. Không thử đăng nhập sai trên máy chung. Dùng log regex local và trạng thái thực. Danh sách UFW phải giữ nguyên.

## 4. Gói host và cấu hình kín

**4.1 · Tab B.** Chuyển `P5_HOST.tar` bằng SFTP vào home. So `sha256sum "$HOME/P5_HOST.tar"` với Windows, dùng `tar -tf` kiểm danh sách thành phần và xác nhận các thư mục đích chưa tồn tại. Nếu có dữ liệu cũ, dừng và lập biên bản. Không giải nén đè. Kiểm tra cả file trùng tên trong `/etc/systemd/system`.

```bash
base=/opt/sneakerstore
z=$base/infra/zhost
sudo mkdir -m 0700 "$base" &&
sudo tar --no-same-owner -xf "$HOME/P5_HOST.tar" -C "$base" &&
sudo test -x "$z/deploy.sh" && sudo test -x "$z/watchdog.sh"
```

Giữ thư mục cha thuộc root, quyền 0700 để user host trùng UID container không đọc được bí mật. Không dùng `cd` vào thư mục này từ shell thường. Sau khi mở tab mới, đặt lại `base` và `z`. Dừng nếu bất kỳ lệnh nào lỗi.

**4.2–4.5.** Gửi `backup-recipient.asc` vào home. Kiểm tra fingerprint. Tạo bảy file của shop, file thứ tám là JSON tunnel chỉ có ở giai đoạn 6. UID PostgreSQL là 70, Node là 1000, cloudflared là 65532. Không chạy tạo lại khi đã có dữ liệu và thiếu mật khẩu cũ. Không đưa khóa riêng GPG lên máy.

```bash
sudo "$z/make-secrets.sh"
sudo install -o root -g root -m 0400 "$HOME/backup-recipient.asc" "$base/secrets/backup-recipient.asc"
sudo install -o root -g root -m 0600 "$z/env.prod.example" "$base/.env.prod"
sudo grep -E '^(COMPOSE_PROFILES|SHOP_CGROUP_PARENT|GATEWAY_LOOPBACK_PORT)=' "$base/.env.prod"
sudo ls -ln "$base/secrets"
```

Phải thấy `COMPOSE_PROFILES=` trống, `sneakerstore.slice` và `8188`. Bảo toàn mode 0400 của từng secret, 0711 của thư mục con. SMTP có thể để trống cho demo kín. Trước khi nghiệm thu quên mật khẩu cần cấu hình máy chủ gửi thật và nhập mật khẩu vào đúng file qua kênh bí mật. Không ghi mật khẩu vào lịch sử terminal.

**4.6–4.7.** Cài đúng bảy unit của shop, nạp định nghĩa, khởi động slice và bật guard (preflight yêu cầu guard chạy). Không restart daemon Docker.

```bash
for unit in sneakerstore.slice sneakerstore-{backup,watchdog,guard}.{service,timer}
do
  sudo test ! -e "/etc/systemd/system/$unit" &&
  sudo install -m 0644 "$z/systemd/$unit" /etc/systemd/system/ || break
done
sudo systemctl daemon-reload
sudo systemctl start sneakerstore.slice
sudo systemctl enable --now sneakerstore-guard.timer
sudo systemctl show sneakerstore.slice -p CPUQuotaPerSecUSec -p MemoryMax -p MemorySwapMax
sudo "$z/preflight.sh" --install
```

Chỉ tiếp tục khi cả bảy file đúng, guard timer active, quota 850 ms/s, MemoryMax 587202560 (560 MiB), swap 0, không có FAIL, mọi WARN đã được đối chiếu. Nếu chưa đủ, giữ shop tắt. Khi hủy cài đặt, chỉ thu hồi đúng file đã thêm theo biên bản, giữ nguyên dữ liệu và bản sao.

## 5. Chạy kín

**5.1.** Chép manifest đã duyệt vào home, quyền 0600, đặt tên **candidate.env**. Dùng bản không chứa token. Với package private, chỉ chạy nếu đã có phương thức đọc GHCR hợp lệ, chẳng hạn token ngắn hạn trên stdin của workflow đã duyệt. Không lưu token vào manifest hoặc `.env.prod`. Không bật tác vụ CI tự động trong buổi thực hành.

```bash
chmod 600 "$HOME/candidate.env"
sudo "$z/deploy.sh" --manifest "$HOME/candidate.env"
```

Đợi dòng `deployed` đúng phiên bản. Lệnh này chỉ là phần nhận lệnh: nó kiểm manifest, giao lượt chạy cho một worker tách rời (unit tạm `sneakerstore-deploy-<run>` của systemd) rồi hiển thị log. Nếu MobaXterm hoặc Tailscale rớt giữa chừng, phần nhận lệnh tự thoát (SIGHUP hoặc kênh đã đóng), còn worker vẫn chạy tiếp tới `deployed` hoặc tự khôi phục bản đang chạy, giữ khóa vận hành suốt quá trình. Không chạy lại lệnh khi chưa biết kết quả. Mở lại tab B và đọc kết quả:

```bash
runs=/var/lib/sneakerstore/deploy
run=$(sudo ls -1t $runs | sed -n 's/\.env$//p' | head -1)
systemctl status "sneakerstore-deploy-$run" --no-pager || true
sudo tail -n 40 "$runs/$run.log"
sudo cat "$runs/$run.rc"
```

`rc` bằng 0 là đạt, 1 là thất bại đã được xử lý theo log. Chưa có `rc` mà unit còn chạy thì đợi. Chưa có `rc` mà unit đã mất (mất điện, kill, OOM) thì lượt sau bị từ chối với thông báo `stopped without a result`. Khi đó kiểm `verify.sh`, `shop ps -a` và log, khôi phục bằng `--rollback`, manifest đã duyệt hoặc `restore.sh`, rồi mới ghi nhận bằng `sudo "$z/deploy.sh" --ack-interrupted "$run"`. Script kiểm manifest, cấu hình và dung lượng, lấy image nền còn thiếu, tải ba digest, backup khi DB đang chạy, migrate và xác minh qua gateway. Lần đầu DB trống có ghi chú giới hạn nội dung. Không seed dữ liệu demo trên VPS. Nếu lỗi dừng tại đây, xem mục 8. Khi chưa có `release.env` và đã có container do lần đầu thất bại, dùng manifest ứng viên đã duyệt thay cho file release để đọc trạng thái và dừng đúng project. Không tự xóa volume hoặc bỏ kiểm tra backup.

**5.2–5.3.** Tạo hàm Bash ở tab B để tránh nhầm project. Giữ nguyên hai file môi trường và đường dẫn tuyệt đối. Nếu mở tab lại, khai báo lại biến và hàm.

```bash
base=/opt/sneakerstore
z=$base/infra/zhost
release=$base/release.env
shop() {
  sudo docker compose -p sneakerstore --env-file "$base/.env.prod" \
    --env-file "$release" -f "$base/docker-compose.prod.yml" "$@"
}
shop ps -a
sudo docker ps --filter label=com.docker.compose.project=sneakerstore --format '{{.Names}} {{.Ports}}'
sudo systemd-cgls -u sneakerstore.slice
sudo cat /sys/fs/cgroup/sneakerstore.slice/{cpu.max,memory.current,memory.events,memory.swap.max}
sudo docker network inspect sneakerstore_db --format '{{.Internal}}'
```

PostgreSQL, backend, frontend và gateway cần `healthy`. `gateway-init` phải thoát 0. Migrate chạy một lần rồi tự gỡ. Chưa có cloudflared. Chỉ `127.0.0.1:8188->8080/tcp` được ánh xạ. Phải thấy mạng DB internal và các scope thuộc slice. Nếu sai, dừng shop theo mục 9.

**5.4.** MobaXterm → Tunneling → New SSH tunnel → Local port forwarding. Bind local 127.0.0.1 cổng 18188, đích 127.0.0.1 cổng 8188, dùng SSH hiện có qua Tailscale cổng 8686. Mở `http://localhost:18188/products`, kiểm tra HTML, API và trạng thái danh mục trống. Phiên HTTP này chỉ dùng để xem. Cookie Secure, kiểm tra Origin và URL build HTTPS có thể ngăn đăng nhập. Không hạ bảo mật để thử admin.

**5.5–5.6.** Nếu cần quản trị viên đầu tiên, trong cửa sổ yên tải dùng `shop run --rm --no-deps --pull never backend npm run admin:create` với TTY. Nhập tên, email, mật khẩu và xác nhận. Mong đợi “Đã tạo quản trị viên.” Không ghi terminal. Kiểm tra bản phát hành.

```bash
version=$(sudo sed -n 's/^APP_VERSION=//p' "$base/release.env")
test -n "$version" && sudo "$z/verify.sh" "$version"
```

Cần chín dòng `ok`, cả hai endpoint phiên bản đúng. Chạy lại sau khi có sản phẩm và thương hiệu qua phiên HTTPS được duyệt. Chỉ khi có dữ liệu mới đánh giá đầy đủ nội dung. Thực hiện 7.3–7.6, so sánh lab và quan sát tối thiểu 24 giờ trước khi xét công khai.

## 6. Chỉ công khai khi chủ zone và chủ lab duyệt riêng

**Phương án A (còn lab cũ):** bỏ qua toàn bộ mục này. Đo staging S3 cho thấy khi còn lab cũ, cổng công khai 1.135 MiB thiếu khoảng 27–49 MiB sau khi shop đã chạy. **Phương án B (sau khi sao lưu và gỡ lab không cần, có duyệt):** đo lại 24 giờ, tính lại dự phòng lab theo báo cáo mục 7.5 như một thay đổi riêng, rồi mới làm mục này.

Nếu chưa được duyệt, bỏ qua toàn bộ mục này. Chưa đạt kiểm thử mua hàng thì không mở bán. Việc thử HTTPS công khai cần cửa sổ kiểm tra được chấp thuận.

**6.1 · Thực hiện 0.2–0.4 tại thời điểm này.** Trên PC, sau khi kiểm tra tài khoản và tên chưa dùng, tạo tunnel riêng `cloudflared tunnel create sneakerstore` bằng tài khoản đã đăng nhập và có quyền. Không dùng hoặc ghi đè tunnel, token, cert của lab5. Giữ cert quản trị trên PC. Chuyển JSON của đúng UUID qua SFTP vào thư mục cá nhân quyền 0700, tên `shop-tunnel.json`. Không chép vào `/tmp` dùng chung.

```bash
chmod 600 "$HOME/shop-tunnel.json"
sudo "$z/make-secrets.sh" --cloudflared "$HOME/shop-tunnel.json"
sudoedit "$base/infra/cloudflared/config.yml"
sudoedit "$base/.env.prod"
# Chế độ công khai: trần slice 624 MiB (560 + connector 64). Thiếu drop-in thì preflight báo sai trần.
sudo install -d /etc/systemd/system/sneakerstore.slice.d
sudo install -m 0644 "$z/systemd/sneakerstore.slice.d/20-public.conf" /etc/systemd/system/sneakerstore.slice.d/
sudo systemctl daemon-reload
cat /sys/fs/cgroup/sneakerstore.slice/memory.max   # mong đợi 654311424
sudo "$z/preflight.sh" --update && shop pull --policy missing cloudflared &&
shop up -d --no-deps --pull never cloudflared
shop ps cloudflared
shop logs --tail 30 cloudflared
```

Nếu preflight trượt hoặc connector không lên, trả về chế độ kín ngay, không để slice 624 khi không có connector:

```bash
shop --profile tunnel stop cloudflared 2>/dev/null || true
sudo sed -i 's/^COMPOSE_PROFILES=.*/COMPOSE_PROFILES=/' "$base/.env.prod"
sudo rm -f /etc/systemd/system/sneakerstore.slice.d/20-public.conf
sudo systemctl daemon-reload
cat /sys/fs/cgroup/sneakerstore.slice/memory.max   # mong đợi 587202560 (560 MiB)
sudo "$z/preflight.sh" --operate                  # mong đợi: mode closed, slice budget 560
```

Thay đúng `TUNNEL_ID_PLACEHOLDER` và đặt `COMPOSE_PROFILES=tunnel`. Chỉ bật trong cửa sổ yên: chờ ít nhất 10 phút sau mọi lần pull hoặc deploy, vì dockerd giữ thêm tới khoảng 115 MiB trong vài phút sau khi tải image (S3 staging). Cổng `--update` công khai cần MemAvailable + A ≥ 1.135 MiB; trượt thì giữ chế độ kín, không hạ ngưỡng. Trong triển khai kín image connector có thể chưa có. Lệnh `pull` ở trên lấy đúng bản đã ghim nếu thiếu. Thu hồi bản JSON trung chuyển sau khi xác nhận cài đúng. Xác nhận `Registered tunnel connection`, trạng thái connector ở dashboard, RAM và lab. Cloudflared không có Docker healthcheck trong Compose này. Nếu không đạt, dừng connector theo mục 9.

Chỉ khi được phép thêm tên mới, dùng PC chạy `cloudflared tunnel route dns sneakerstore sneakerstore.duonghieuduc.id.vn`. Xác nhận một CNAME proxied mới trên đúng zone. Không dùng tùy chọn ghi đè. Nếu đã có bản ghi cùng tên, dừng. Giữ SSL/TLS mode và các tunnel khác.

**6.2–6.6 · PowerShell.** Kiểm tra chứng chỉ trình duyệt, tên và ngày hết hạn. Không dùng tùy chọn bỏ kiểm tra TLS.

```powershell
$name = 'sneakerstore.duonghieuduc.id.vn'
curl.exe -sSI "https://$name/"
curl.exe -sSI "http://$name/products"
curl.exe -fsS "https://$name/api/health"
curl.exe -fsS "https://$name/api/health/live"
curl.exe -fsS "https://$name/frontend-health"
```

Cần HTTPS 200, HSTS, CSP, HTTP chuyển về HTTPS, DB up và cả hai version khớp. Xem `shop logs --tail 20 gateway` sau khi mở trang, so địa chỉ khách với IP ra của PC, peer socket `unix:`. Kiểm tra từ mạng ngoài được phép tới IP công khai của chính VPS trên ba cổng 8188, 4000, 5432 bằng `Test-NetConnection -ComputerName $vpsIp -Port 8188` từng cổng. `TcpTestSucceeded` phải là False. Không suy ra IP VPS đã ẩn vì subdomain `load` còn DNS only. Chứng chỉ edge khác với kiểm chứng cấp và gia hạn Let's Encrypt tại origin.

## 7. Bằng chứng vận hành

- **7.1–7.2.** Dùng `raw/r3/checks.log` và bảng k6 để minh họa kiểm soát tốc độ, WAF. Trên VPS chỉ đối chiếu cấu hình và log hợp lệ sẵn có. Không chạy k6 hoặc cố tạo quá tải trên máy chung. Không nhận kết quả mô phỏng là bằng chứng Cloudflare thật.
- **7.3.** Trong giờ yên tải, kiểm dung lượng trước, bật đúng hai timer và chạy thử backup. Kiểm file mã hóa, chủ sở hữu root, quyền 0600, log không có lỗi. Giữ tối đa bảy bộ và có bản ngoài VPS. Không để việc sao lưu tiêu vào biên trống 1.536 MiB.

```bash
sudo systemctl enable --now sneakerstore-backup.timer sneakerstore-watchdog.timer
sudo systemctl start sneakerstore-backup.service
sudo ls -lh /var/backups/sneakerstore
sudo systemctl list-timers 'sneakerstore*'
sudo journalctl -u sneakerstore-backup.service -u sneakerstore-watchdog.service -n 30 --no-pager
```

- **7.4.** Sao chép đúng bộ `STAMP-db.dump.gpg`, `STAMP-uploads.tgz.gpg` và `STAMP.sha256` về môi trường khôi phục cô lập được phép. Trong thư mục riêng dùng `sha256sum -c STAMP.sha256` cho cả hai tệp mã hóa, giải mã bằng GPG trên PC. Tạo lại manifest riêng cho hai file rõ bằng `sha256sum STAMP-db.dump STAMP-uploads.tgz > STAMP.sha256` trong thư mục khác. Giữ bản gốc riêng. Chạy `restore.sh verify /đường/dẫn/STAMP` trong môi trường Linux có project thử với Postgres đang chạy, `SS_PROJECT` trỏ đúng project đó. Kiểm `verify ok`, bảng, dòng, uploads. Đây là thao tác với dữ liệu nhạy cảm, không đưa dữ liệu vào báo cáo hoặc Git. Không chạy restore live để chụp ảnh.
- **7.4b.** Trong 24 giờ quan sát và trước mỗi lần bảo trì, chạy `sudo "$z/preflight.sh" --operate`. FAIL khi MemAvailable dưới 367 MiB hoặc đĩa dưới 1.536 MiB: dừng shop theo mục 9, không cập nhật. WARN khi MemAvailable cộng phần anon của shop dưới 1.183 MiB hoặc đĩa dưới 4.720 MiB: lần cập nhật kế tiếp sẽ bị chặn, ghi biên bản cho chủ lab.
- **7.5–7.6.** Dùng `recovery.json` và D7 local cho sự cố có chủ đích. Trên VPS ghi timer, health và nhật ký thực. Watchdog kiểm tra mỗi hai phút, tối đa ba lần restart mỗi tên container trong giờ gần nhất. Nếu đạt giới hạn, dừng phát hành và điều tra. Không gửi SIGSTOP/SIGKILL hoặc reboot máy chung.

## 8. CI/CD và quay lui

**8.1.** Chỉ sau khi thành viên 4 duyệt, kiểm guard của image, artifact, nguồn commit và job deploy. Workflow đề xuất có thể bỏ qua deploy khi thiếu secret. Trạng thái xanh không chứng minh đã lên VPS. Đối chiếu tài khoản `ssdeploy` không thuộc sudo/docker, forced command trong `infra/zhost/ssh/ssdeploy.authorized_keys.example`, sudoers chỉ `deploy.sh --manifest-stdin`, host key đã kiểm độc lập và đường SSH 8686 được phép. Không đổi ACL, Serve, tag hay khóa hiện có của Tailscale. Thiếu quyền riêng cho CI thì hoãn CI.

**8.2.** Khi ứng dụng mới lỗi, D3 khôi phục bản đang chạy trước lần thử. Nếu operator cần đổi về phiên bản trước, kiểm tra hai manifest, đủ image local, schema tương thích, backup đã xác minh và lịch cho phép gián đoạn. Dùng `sudo "$z/deploy.sh" --rollback` rồi kiểm mục 5.2–5.6 cùng mục 9. Rollback không tải image: worker kiểm đủ image của mốc trước ngay trên máy trước khi dừng bất cứ thứ gì, rồi chạy `preflight.sh --rollback` (chỉ chặn dưới ngưỡng dừng 367 MiB RAM, 1.536 MiB đĩa; dưới ngân sách vận hành chỉ cảnh báo). Mất kết nối giữa chừng được xử lý như mục 5.1. Lệnh thành công hoán đổi hai mốc, lần tiếp theo sẽ đổi ngược. Không dùng lệnh này để cứu lần đầu khi chưa có mốc. Không tự hạ schema. Nếu migration lỗi hoặc khôi phục thất bại, dừng lưu lượng, giữ log cùng bản sao và đánh giá riêng trước khi ghi lại dữ liệu.

## 9. Bảo toàn lab và điều kiện dừng

Chạy lại 1.1–1.6, so với mốc ban đầu. Theo dõi MemAvailable, `vmstat`, PSI, OOM, throttling, dung lượng, inode và độ trễ lab. Dừng ngay khi lab đổi mã hoặc nội dung bất thường, mất đường quản trị, container ra ngoài slice, xuất hiện OOM, MemAvailable dưới 367 MiB hay đĩa còn dưới 1.536 MiB. Tạm ngừng khi swap-in/out kéo dài 30 giây, CPU bận trên 85% trong một phút, steal/iowait trên 10% một phút hoặc p95 lab tăng trên 20% hai cửa sổ liên tiếp. Đối chiếu với chủ lab trước khi tiếp tục.

1. Nếu đã bật tunnel, chạy `shop --profile tunnel stop cloudflared`, đặt lại `COMPOSE_PROFILES=` trống, gỡ `/etc/systemd/system/sneakerstore.slice.d/20-public.conf` rồi `sudo systemctl daemon-reload` (trần về 560 MiB, `memory.max` 587202560). Chỉ chủ zone quyết định thu hồi đúng CNAME shop đã thêm.
2. Khi cần ngừng toàn shop, dừng timer đã bật bằng `sudo systemctl disable --now sneakerstore-backup.timer sneakerstore-watchdog.timer`. Xác nhận không đang backup hoặc migrate. Nếu lần đầu chưa có release, đặt `release=$HOME/candidate.env` của đúng lần thử trước khi gọi hàm `shop`.
3. Chạy `shop --profile tunnel stop`, kiểm tra `shop --profile tunnel ps -a` và lặp mục 1.4. Giữ volume, image, file cấu hình, log và manifest. Không dùng `down -v`, dọn toàn Docker hoặc tác động dịch vụ lab.
4. **Chốt chặn tài nguyên (guard).** `sneakerstore-guard.timer` chạy 20 giây một lần, ngoài slice. Khi MemAvailable dưới 367 MiB, hoặc PSI bộ nhớ full ≥ 10% trong lúc MemAvailable dưới 734 MiB (kiểm lại sau 5 giây), nó chỉ dừng container của shop, ghi chốt `/var/lib/sneakerstore/guard.stopped` và từ chối mọi deploy cho tới khi người vận hành xem nguyên nhân. Khôi phục theo thứ tự: (1) chờ lab ổn định; (2) `sudo "$z/preflight.sh" --start`: kiểm đủ RAM để chạy lại shop (ngân sách vận hành 991 MiB kín / 1.055 công khai là yêu cầu cứng, không chỉ ngưỡng dừng 367); lần này **chỉ được có đúng một FAIL là dòng chốt guard**, các dòng RAM và đĩa phải OK; (3) `sudo rm "/var/lib/sneakerstore/guard.stopped"`; (4) chạy lại `--start`, phải 0 FAIL; (5) `shop up -d --wait --pull never postgres backend frontend gateway` (thêm `cloudflared` nếu đang công khai) và `verify.sh`. Deploy và rollback đều bị từ chối khi chốt còn, watchdog không khởi động lại container nào. Không xóa chốt khi lab vẫn đang thiếu RAM.

## Ảnh và vị trí đưa vào Word

Mỗi mã đại diện một ảnh `P5-<mã>-<mô-tả>.png`. Ghi “chưa thực hiện” nếu thiếu bằng chứng, không thay bằng ảnh mô phỏng mà không ghi nguồn.

| Chương | Mã ảnh và nội dung |
|---|---|
| 2.1 Máy và mã nguồn | 0-01 Git, 1-01 RAM/đĩa, 1-02 Docker, 1-03 cổng, 4-02 preflight |
| 2.2–2.4 DNS, tunnel, HTTPS | 0-02 connector, 0-03 CNAME shop, 0-04 cert, 6-01 HTTPS, 6-02 redirect |
| 2.5 Container và phục hồi | 5-01 deploy, 5-02 Compose, 5-03 slice, 5-04 trang kín, 6-05 shop HTTPS, 7-05 D7 local, 7-06 timer |
| 2.6 Bảo toàn lab và backup | 1-04 trước, 9-01 sau, 7-03 backup, 7-04 restore verify |
| 2.7 CI/CD | 8-01 workflow, 8-02 rollback, ghi môi trường |
| 3.1–3.3 Host | 1-05 và 3-03 UFW, 2-01 sudo, 2-02 sshd, 2-03 chính sách root, 3-01 jail, 3-02 regex local |
| 3.4–3.6 Gateway | 7-01 rate limit, 7-02 WAF, 6-03 IP thực đã che, 6-04 cổng origin |
| 3.7–3.8 DB và bí mật | 5-02 mạng DB và isolation local, 4-01 quyền file, không chụp giá trị |
