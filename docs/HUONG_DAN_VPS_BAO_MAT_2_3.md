# SneakerStore · Nhiệm vụ 2 và 3 trên Ubuntu Server

**Website mới** `https://sneakerstore.duonghieuduc.id.vn` · **SSH** TCP 8686 · **Hiện tại** root bằng khóa · **Máy dùng chung** với Tailscale và các bài lab.

**Giữ nguyên `duonghieuduc.id.vn`, www và các site khác.** Bạn xác nhận tên miền gốc đang sử dụng. Lần truy cập công khai nhận HTTP 403, chưa xác định nội dung hoặc proxy. Chưa xác minh subdomain mới có bản ghi trước đó hay chưa. Bắt đầu với [lịch bàn giao và danh sách file gửi ChatGPT](BAN_GIAO_SNEAKERSTORE.md).

**Kết luận ngày 14/12/2026.** Có thể khảo sát và chuẩn bị triển khai. **Chưa sẵn sàng chạy tự động trên VPS này.** Không chạy `infra/scripts/setup-vps.sh`. Không xóa site mặc định, tắt Tailscale, đổi cổng SSH, bật UFW hay khóa root ngay. Dùng [prompt đã cập nhật](PROMPT_CHATGPT_WEB_2_3.txt) cùng tài liệu này.

## 1. Cái gì đã kiểm tra, cái gì còn thiếu?

| Hạng mục | Bằng chứng | Quyết định |
|---|---|---|
| Mã nguồn | Remote `Gruntttttt/sneakerstore`, nhánh tại máy `feat/cloud-architecture`, SHA ngắn `bb69f4528665` là bản nền trước khi sửa. Dùng `git log -1 --oneline` để lấy commit mới nhất. Bản `origin/main` lưu tại máy là `7297e8c` và thiếu bộ infra này | GitHub yêu cầu đăng nhập. Chưa xác minh HEAD trực tuyến, tình trạng merge, workflow, package hay secrets |
| Docker Compose | `docker compose config --quiet` với bộ giá trị kiểm tra chạy thành công, mã thoát 0. Đã kiểm tra cấu hình sau khi Compose phân giải | Có ba dịch vụ, healthcheck và `unless-stopped`. Xem [kết quả thử cục bộ](PHAN_1_CONG_VIEC_CAN_SUA.md). Chưa nghiệm thu trên VPS |
| SSH | UFW trong `setup-vps.sh` đã dùng 8686. Script kiểm tra phiên sudo, listener, dấu hiệu Tailscale và máy chủ web | Chỉ dành cho máy riêng. Trên VPS này làm thủ công theo bước 1–3 |
| Fail2ban | Jail sshd đã dùng 8686 và journal. Hai jail HTTP tắt trong cấu hình dự án | Xác minh cổng nội bộ và tạo file riêng cho sshd. Không ghi đè jail của các lab |
| GitHub Actions | SSH và SCP dùng chung `VPS_PORT` mặc định 8686. Cổng khác bị từ chối khi có cấu hình deploy | Phần 4 đặt `VPS_PORT=8686` và `NEXT_PUBLIC_APP_URL=https://sneakerstore.duonghieuduc.id.vn`. Kiểm tra cả biến cũ đã lưu |
| Site và DNS | Hai server block chỉ khai báo `sneakerstore.duonghieuduc.id.vn`, không thêm www. URL build dự phòng đã đồng bộ với tên miền đã chọn | Kiểm tra chính xác tên này, wildcard, upstream, port và chứng chỉ trước khi cài. Không sửa bản ghi @ |
| VPS thật | Chưa có phiên quản trị VPS trong lần phân tích này | Cần kiểm tra Ubuntu, tài nguyên còn trống, cổng nội bộ SSH, chủ cổng 80/443, Tailscale, DB và site cũ |

### Bàn giao giữa các thành viên

| Người phụ trách | Bạn cần nhận | Bạn bàn giao |
|---|---|---|
| 1. Website | Bản chạy được, migration, cách tạo admin một lần và dữ liệu mẫu an toàn, ảnh thử | URL HTTPS, kết quả đăng nhập, tải ảnh, lỗi API nếu có |
| 4. CI/CD | Nhánh đã thống nhất, hai image cùng tag đã build, quyền pull GHCR, public key CI, cách kết nối SSH từ runner | User triển khai, đường dẫn, host và port qua kênh riêng, host key đã xác minh, quyền cần thiết, URL và 3 health check |
| 5. Giám sát | Người giữ log và cảnh báo | Vị trí log, tên service/container, giới hạn RAM, mốc kiểm tra reboot |
| 6. Sao lưu | Bản sao và cách khôi phục trước thay đổi DB | Tên volume thực tế, thư mục uploads, danh sách cấu hình cần bảo vệ. Không chuyển mật khẩu qua chat |
| 7. Hiệu năng | Thời gian và môi trường test được phép | Route, ngưỡng giới hạn, IP đã được chuẩn hóa, dấu hiệu 429 và thời gian thử |

**Tin nhắn cho phần 4**

> Phần 4 giúp mình build đúng commit phần 1 đã bàn giao với NEXT_PUBLIC_APP_URL=https://sneakerstore.duonghieuduc.id.vn. Cần hai image cùng tag, quyền pull và kết quả CI. VPS dùng SSH 8686, không dùng domain web làm host SSH. Đặt VPS_PORT là 8686 và gửi mình public key riêng của CI. Mình giữ .env.prod trên VPS. Chờ mình xác nhận đã sẵn sàng rồi mới bật job deploy.

### Ai chịu trách nhiệm về các file env?

**Bạn phụ trách `/opt/sneakerstore/.env.prod`.** Phần 2 cần file này để Compose tạo đúng dịch vụ. Phần 3 cần bảo vệ giá trị thật, quyền truy cập, sao lưu và quy trình thay khóa. Người viết ứng dụng phải mô tả biến nào cần thiết. Phần 4 quản lý giá trị phục vụ build và đăng nhập triển khai.

| Nơi lưu | Người phụ trách đề xuất | Cách dùng trong repo |
|---|---|---|
| `.env` ở gốc trên máy lập trình | Phần 1 | Docker Compose local đọc thông tin DB và khóa ký. Backend có thể đọc dự phòng. Giữ trên máy Windows |
| `backend/.env` | Phần 1 | Cấu hình backend local. `backend/src/lib/env.ts` đọc trước file gốc, không ghi đè biến đã có |
| `frontend/.env.local` | Phần 1 | Cấu hình Next.js local. `scripts/setup-local.mjs` tạo ba file local cho chế độ Docker |
| `npm.cmd run env:local` | Phần 1 | Tạo cấu hình riêng tại máy dùng Docker. Đọc [sơ đồ và hướng dẫn](ENV_KIEN_TRUC_VA_CHAY_THU.md). |
| `/opt/sneakerstore/.env.prod` | **Bạn, phần 2 và 3** | Tạo một lần trên VPS nếu chưa tồn tại, chỉ tài khoản triển khai đọc và ghi. Script deploy tự sửa `APP_TAG`. Git đã bỏ qua file này |
| GitHub Actions Secrets | Phần 4, phối hợp với bạn | `VPS_HOST`, `VPS_PORT`, `VPS_USER`, `VPS_SSH_KEY`, tùy quyền package cần `GHCR_READ_TOKEN`. Không đặt các biến SSH này trong file của Compose |
| GitHub Actions Variables | Phần 4 | `NEXT_PUBLIC_APP_URL` là URL công khai. Image đã build sai tên miền phải build lại |
| Khóa cá nhân, khóa CI, token DNS | Mỗi người giữ riêng đúng phạm vi | Khóa quản trị ở Windows, khóa CI riêng ở GitHub Secrets, public key trên VPS, token DNS riêng trong thư mục root nếu dùng DNS-01 |
| Bản sao cấu hình | Phần 6 phối hợp với bạn | Mã hóa và giới hạn người đọc, thử phục hồi riêng. Không đưa file chứa bí mật vào báo cáo |

**Lưu ý khi chạy Compose.** Repo hiện dùng `--env-file .env.prod` để nội suy giá trị trong `docker-compose.prod.yml`. Chỉ các biến được khai báo trong phần environment của từng service mới được truyền theo cơ chế này. Biến shell có thể ưu tiên cao hơn file, nhất là `APP_TAG`. Không `source .env.prod` và không in toàn bộ `docker compose config`. [Thứ tự ưu tiên của Docker Compose](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/).

## 2. Kiến trúc đúng với nhánh đang làm

```text
Khách truy cập
  └─ HTTPS → Cloudflare DNS + Proxy + WAF
                └─ HTTPS Full (strict) → Nginx trên Ubuntu
                       ├─ /             → 127.0.0.1:3000 → Next.js standalone
                       ├─ /api/         → 127.0.0.1:4000 → Express + Prisma
                       └─ /uploads/     → /var/www/sneakerstore/uploads/
Trong Docker Compose
  Next.js → http://backend:4000 → postgres:5432 → volume dữ liệu
Quản trị viên và CI → SSH 8686 theo đường quản trị riêng → VPS
```

| Đọc file | Điều đã có | Việc bạn cần làm |
|---|---|---|
| `docker-compose.prod.yml`, hai Dockerfile | Node 24, Next 16.5.0, Express 4, Prisma 6, PostgreSQL 17 Alpine. Giới hạn RAM lần lượt frontend 450m, backend 350m, DB 400m | Dùng Compose production. Kiểm tra tình trạng thật trên máy 2 GB, chừa chỗ cho hệ điều hành và Docker |
| `infra/scripts/setup-vps.sh` | Cài gói, swap 2 GB, UFW, SSH, Fail2ban, Nginx, Certbot và cron | Dùng làm tài liệu đối chiếu. Quy trình dưới đây thay cho chạy nguyên script |
| `infra/nginx/sneakerstore.conf` và `snippets/` | Định tuyến, IP thật, cache, rate limit, HTTP → HTTPS | Điền đúng hostname, cấp TLS, tạo đủ 4 file include và kiểm tra header |
| `.env.prod` trên VPS, `infra/postgres/postgresql.conf` | Biến môi trường và cấu hình DB | Tạo tệp riêng trên VPS, không công khai cổng DB |
| `.github/workflows/ci-cd.yml`, `infra/scripts/deploy.sh` | Build image, migration, health check, lưu tag tốt | Phối hợp phần 4 để chạy lần đầu và xác minh từ Internet |
| `backend/src/lib/rate-limit.ts`, `backend/src/app.ts`, `backend/src/routes/auth.ts` | Hạn mức theo IP, CORS, cookie và xác thực | Chuẩn hóa IP qua proxy, kiểm tra phiên đăng nhập và giới hạn thực tế |
| `infra/fail2ban/jail.local` | Có jail SSH và Nginx | Tách nguồn log và nơi thực hiện chặn cho phù hợp Cloudflare |

### Ba việc dễ làm sai ngay từ đầu

1. **Sai nhánh.** Bản tham chiếu `origin/main` tại máy khi đọc là `7297e8c`, chưa có `infra/`, `docker-compose.prod.yml` và workflow trên. Chưa xác minh GitHub trực tuyến. Trong PowerShell tại repo, chạy `git fetch origin` khi có quyền, rồi `git log -1 --oneline origin/main` và `git ls-tree -r --name-only origin/main -- infra docker-compose.prod.yml .github/workflows/ci-cd.yml`. Nếu thiếu, thống nhất merge qua PR hoặc chạy thủ công workflow trên ref phù hợp khi GitHub cho phép. Không tự merge hay đổi nhánh chung.
2. **Nhầm local với production.** `docker-compose.yml` build trực tiếp, có giá trị mặc định cho dev và map DB lên loopback. Trên VPS dùng `docker compose --env-file .env.prod -f docker-compose.prod.yml ...`. Không cần cài Node, PostgreSQL hay PM2 riêng trên host.
3. **Chạy script quá sớm.** Các script có mode `100644`. Khi cần gọi bằng `bash` sau khi rà soát. Setup vẫn có thể thay cấu hình hệ thống, SSH, UFW, jail và cron. Các điều kiện dừng sớm không thay thế kiểm tra thủ công.

## 3. Quy trình trên máy đang có bài lab

Làm từng bước. Các lệnh Bash dùng trên Ubuntu qua SSH. PowerShell dùng ở máy Windows. Các tên tài khoản mới dưới đây là đề xuất tạo riêng cho SneakerStore. Không coi chúng là tài khoản đã tồn tại. Dừng ở bước có lỗi, giữ phiên SSH cũ và khôi phục cấu hình đã lưu nếu cần.

### Bước 1 · Khảo sát chỉ đọc trong phiên root hiện tại

Chạy các lệnh sau, chỉ chia sẻ kết luận đã che thông tin. Không dán IP, email, tên thiết bị Tailscale, thông tin người dùng khác hoặc bản cấu hình đầy đủ lên chat.

```bash
cat /etc/os-release
uname -m
nproc
free -h
df -h /
swapon --show
id -un
printf 'Cổng phía máy chủ trong phiên SSH hiện tại: %s\n' "${SSH_CONNECTION##* }"
ss -lntp | grep -E ':(22|8686|80|443|3000|4000|5432)\b'
sshd -T | grep -E '^(port|permitrootlogin|passwordauthentication|kbdinteractiveauthentication|pubkeyauthentication) '
systemctl is-active ssh.service ssh.socket tailscaled nginx apache2 caddy docker ufw fail2ban
systemctl show ssh.socket -p Listen
command -v ufw && ufw status numbered
command -v docker && docker ps -a --format 'table {{.Names}}\t{{.Ports}}'
command -v docker && docker volume ls
command -v nginx && nginx -t
command -v certbot && certbot certificates
ls -ld /opt/sneakerstore /var/www/sneakerstore /etc/nginx/sites-enabled
```

Một số lệnh có thể báo dịch vụ chưa cài, đường dẫn chưa có hoặc trạng thái inactive. Ghi lại thay vì tự cài lại. So sánh cấu hình thật với yêu cầu 1 vCPU, RAM 2 GB, SSD 20 GB. Các giới hạn RAM trong Compose cộng lại khoảng 1,2 GB, chưa kể hệ điều hành, dịch vụ cũ và bộ nhớ tạm khi migration. Nếu không đủ tài nguyên, thống nhất tách VPS hoặc lịch sử dụng với nhóm.

**Kiểm tra Tailscale trên VPS nếu đã cài.**

```bash
if command -v tailscale >/dev/null; then
  tailscale status
  tailscale ip -4
  tailscale serve status
  tailscale funnel status
fi
```

So sánh riêng trên VPS địa chỉ đích trong trường thứ ba của `SSH_CONNECTION` với địa chỉ Tailscale. Có thể xem trường đó tại chỗ bằng `printf '%s\n' "$SSH_CONNECTION" | awk '{print $3}'`. Trường thứ tư là cổng TCP mà máy nhận phiên SSH theo [OpenSSH](https://man.openbsd.org/ssh.1). Nếu qua NAT, bastion hoặc chuyển tiếp, phải đối chiếu thêm bảng chuyển tiếp và firewall nhà cung cấp.

| Quan sát | Ý nghĩa và hành động |
|---|---|
| Đích là địa chỉ mạng công khai hoặc riêng của nhà cung cấp, cổng nhận 8686 | Nhiều khả năng OpenSSH nhận trực tiếp 8686. Kiểm tra đường truy cập của CI riêng |
| Đích trùng IP Tailscale, cổng nhận 8686 | OpenSSH có thể đi qua mạng Tailscale. Runner GitHub thông thường không tự vào được mạng này |
| Windows kết nối 8686 nhưng Ubuntu nhận cổng khác | Có thể có port forwarding. Trên Windows và đường CI cùng đích dùng 8686. UFW và Fail2ban phải theo cổng thực nhận, không chạy khối thay đổi firewall bên dưới đến khi rõ sơ đồ |
| Tailscale SSH bật | Tính năng riêng này tiếp quản TCP 22 tới IP Tailscale từ bên trong tailnet. Kiểm tra quyền đăng nhập root trong policy của tailnet riêng với sshd |
| Serve hoặc Funnel trỏ đến dịch vụ nội bộ | Ghi nhận đường truy cập cũ. Xác minh chúng có vô tình công bố 3000, 4000 hoặc route shop hay không. Không tự xóa cấu hình lab |

Giữ Tailscale nguyên trạng. Không chạy `tailscale down`, đăng xuất, bật lại SSH của Tailscale hay chỉnh ACL chung để thử. Không tự mở 22 công khai. [Tailscale SSH](https://tailscale.com/docs/features/tailscale-ssh), [Serve](https://tailscale.com/docs/reference/tailscale-cli/serve) và [Funnel](https://tailscale.com/docs/reference/tailscale-cli/funnel) có cơ chế khác nhau.

**Bảo vệ các bài lab.** Trong Cloudflare ghi lại A, AAAA, CNAME ở gốc và bản ghi wildcard, trạng thái proxy, SSL mode và rule đang áp dụng. Kiểm tra bản ghi phụ nào là CNAME về tên miền gốc. Chụp trạng thái từng URL lab trước và sau. Trên VPS, tìm file có khai báo tên miền và xác định dịch vụ sở hữu port 80/443.

```bash
if test -d /etc/nginx; then
  grep -RIlF 'sneakerstore.duonghieuduc.id.vn' /etc/nginx/sites-enabled /etc/nginx/conf.d
fi
```

Kiểm tra đúng `sneakerstore.duonghieuduc.id.vn` trong cấu hình đang được nạp và trong DNS Cloudflare, kể cả wildcard. Nếu tên đó đã có người dùng, dừng trước khi sửa. Không thay site gốc. Nếu Caddy, Apache hoặc reverse proxy Docker giữ cổng 80/443, tích hợp vào proxy hiện có hoặc thống nhất lộ trình chuyển đổi. Không cài Nginx cạnh tranh cổng.

### Bước 2 · Chuyển từ root sang user sudo bằng SSH key

Giữ nguyên cửa sổ root. Xác nhận console cứu hộ đăng nhập được. Kiểm tra các cron, CI và công cụ lab đang phụ thuộc SSH root để chuyển trước. Trên Windows kiểm tra đúng khóa bạn đang dùng. Không gửi khóa riêng. Các lệnh sau sử dụng lại khóa cá nhân hiện đang hoạt động, không chép toàn bộ khóa của root.

```powershell
$VpsAddress = Read-Host 'Nhập địa chỉ SSH thực tế đang dùng với cổng 8686'
$AdminKey = Read-Host 'Nhập đường dẫn đầy đủ tới private key cá nhân đang dùng'
ssh-keygen -y -f "$AdminKey"
```

Lệnh cuối chỉ xuất public key. Trên Ubuntu trong phiên root, nếu đã có user cá nhân có sudo thì dùng user đó. Nếu chưa có, đề xuất tạo `sneakeradmin`. Kiểm tra `getent passwd sneakeradmin` trước. Nếu tên đã thuộc người khác, không sửa tài khoản đó.

```bash
adduser sneakeradmin
usermod -aG sudo sneakeradmin
install -d -m 700 -o sneakeradmin -g sneakeradmin /home/sneakeradmin/.ssh
nano /home/sneakeradmin/.ssh/authorized_keys
```

Dán đúng một dòng public key cá nhân, lưu rồi chạy tiếp trong phiên root.

```bash
chown sneakeradmin:sneakeradmin /home/sneakeradmin/.ssh/authorized_keys
chmod 600 /home/sneakeradmin/.ssh/authorized_keys
```

Tại PowerShell thứ hai, nhập đúng user mới hoặc user cá nhân có sudo đã xác nhận. Nếu thay cửa sổ, nhập lại hai biến PowerShell ở trên. Đối chiếu fingerprint host với console trước khi tin cậy. Không dùng địa chỉ web đi qua [Cloudflare Proxy thông thường](https://developers.cloudflare.com/fundamentals/reference/network-ports/) làm host SSH 8686.

```powershell
$AdminUser = Read-Host 'Nhập tên user quản trị không phải root'
ssh -p 8686 -o IdentitiesOnly=yes -o PreferredAuthentications=publickey -i "$AdminKey" "$AdminUser@$VpsAddress"
```

Trong phiên mới, `id -un` phải đúng user đã chọn, `sudo -v` thành công và `sudo whoami` trả root. Chỉ tiếp tục khi cả ba đạt. Từ đây dùng phiên mới với sudo. Sao lưu cấu hình SSH, xem thứ tự include, cloud-init và Match. Ubuntu thường dùng giá trị gặp đầu tiên. Không thêm dòng đổi Port. [Hướng dẫn OpenSSH Ubuntu](https://ubuntu.com/server/docs/how-to/security/openssh-server/).

```bash
sudo cp -a /etc/ssh "/root/ssh-before-sneakerstore-$(date +%Y%m%d-%H%M%S)"
sudo grep -nEi '^[[:space:]]*(Include|Match|Port|PasswordAuthentication|PermitRootLogin|KbdInteractiveAuthentication|PubkeyAuthentication)' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf
```

Sau khi các lab đã chuyển khỏi SSH root, dùng `sudoedit /etc/ssh/sshd_config.d/00-sneakerstore.conf` nếu file đó phù hợp thứ tự include và chưa thuộc cấu hình khác. Đặt các giá trị sau.

```text
PubkeyAuthentication yes
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
MaxAuthTries 4
```

```bash
sudo sshd -t
sudo sshd -T | grep -E '^(permitrootlogin|passwordauthentication|kbdinteractiveauthentication|pubkeyauthentication|maxauthtries) '
sudo sshd -t && sudo systemctl reload ssh
```

Nếu có `Match`, dùng thêm `sshd -T -C` với thông tin kết nối thực. Mở phiên mới lần nữa. Nếu lỗi, dùng phiên cũ hoặc console khôi phục cấu hình, kiểm tra cú pháp rồi reload. Không đóng phiên cũ trước khi kiểm tra xong.

### Bước 3 · Tường lửa và Fail2ban trên máy dùng chung

Chỉ áp dụng phần 8686 bên dưới khi bước 1 đã xác nhận Ubuntu nhận đúng 8686. Nếu firewall nhà cung cấp đang giới hạn IP nguồn, giữ nguyên nguồn được phép. Quy tắc theo IP nhà bạn có thể làm runner mất kết nối. Với Tailscale, kiểm tra cả chính sách tailnet và các quy tắc mạng hiện có. Không tạo rule mở SSH công khai nếu đang quản trị riêng qua Tailscale.

```bash
sudo apt update
sudo apt install -y ufw fail2ban curl ca-certificates openssl
sudo ufw status verbose
sudo ufw status numbered
sudo ufw show added
```

Nếu máy đã dùng firewall khác, không bật thêm UFW trước khi đối chiếu. Chỉ khi cần thêm rule cho **IP quản trị cố định đi trực tiếp tới VPS**, có thể lấy IP nguồn ngay trong phiên user vừa xác minh. Kiểm tra địa chỉ đó riêng trên máy và bảo đảm không phải proxy dùng chung.

```bash
ADMIN_SOURCE="${SSH_CONNECTION%% *}"
sudo ufw --dry-run allow proto tcp from "$ADMIN_SOURCE" to any port 8686
```

Khi nguồn đã đúng và được phép, lệnh áp dụng là `sudo ufw allow proto tcp from "$ADMIN_SOURCE" to any port 8686`. Nếu chỉ truy cập qua Tailscale, xem xét rule theo interface `tailscale0` và ACL thay vì cho phép mọi nguồn. Ghi lại toàn bộ rule trước thay đổi. Kiểm tra cả IPv6, SSH từ CI, cổng web và từng lab. Chỉ đặt mặc định chặn chiều vào và bật UFW nếu đã cho phép đủ mọi kết nối cần thiết và còn console. Không reset firewall. Kiểm tra SSH 8686 ở cửa sổ mới sau từng thay đổi. [UFW trên Ubuntu](https://ubuntu.com/server/docs/how-to/security/firewalls/).

Kiểm tra các jail có sẵn. Với SSH nhận trực tiếp 8686 và có log trong journal, dùng `sudoedit /etc/fail2ban/jail.d/sneakerstore.local` để khai báo riêng. Tránh ghi đè file cũ.

```ini
[sshd]
enabled = true
backend = systemd
port = 8686
maxretry = 5
findtime = 10m
bantime = 1h
```

```bash
sudo fail2ban-client -t
sudo systemctl enable --now fail2ban
sudo systemctl restart fail2ban
sudo fail2ban-client status sshd
sudo journalctl -u ssh -n 10 --no-pager
```

Kiểm tra cấu hình trước restart, xác minh không làm mất jail của bài cũ. Có thể dùng `sudo fail2ban-client -d` để đối chiếu action của jail sshd tại chỗ, không chia sẻ toàn bộ kết quả. Đối chiếu sự kiện journal với log ban và unban thực tế. Không thử sai mật khẩu liên tiếp trên IP quản trị. Trạng thái active chỉ chứng minh dịch vụ chạy.

**Không chép nguyên jail.local.** Repo hiện bật jail SSH dùng journal, tắt hai jail web đọc file. [Tài liệu Fail2ban](https://manpages.debian.org/bookworm/fail2ban/jail.conf.5.en.html) mô tả sự khác nhau giữa journal và logpath. Qua proxy, peer TCP là Cloudflare. Dùng Nginx và Cloudflare xử lý HTTP. Không ban dải Cloudflare tại firewall VPS.

### Bước 4 · Docker, quyền triển khai và file .env.prod

**Điểm chờ bàn giao.** Có thể chuẩn bị tài khoản, Docker và thư mục ngay sau khi kiểm kê. Chỉ chuyển cấu hình phát hành, điền tag và chạy phần tiếp theo sau khi phần 1 gửi commit đã kiểm tra và phần 4 xác nhận đủ hai image của commit đó. Phần 6 phải có phương án khôi phục trước khi đụng dữ liệu hiện có.

1. Theo [Docker Engine cho Ubuntu](https://docs.docker.com/engine/install/ubuntu/) dùng kho apt chính thức và Compose plugin. Kiểm tra `sudo systemctl enable --now docker`, `sudo docker version`, `sudo docker compose version`. Tránh trộn hai bộ gói Docker.
2. Chuẩn bị tài khoản triển khai đã thống nhất. Workflow hiện chạy Docker trực tiếp bằng user SSH. [Quyền nhóm docker tương đương root](https://docs.docker.com/engine/install/linux-postinstall/). Chỉ cấp cho tài khoản triển khai tin cậy nếu nhóm chấp nhận, bảo vệ key và nhánh deploy. Đăng nhập lại và thử `docker info`. Không cấp Docker cho mọi thành viên.

Kiểm tra `docker version`, `docker compose version`, `docker ps -a` và `docker volume ls`. Nếu Docker có sẵn, không cài lại hoặc restart toàn bộ daemon đang chạy bài cũ. Kiểm tra trùng tên `sneakerstore-postgres`, `sneakerstore-backend`, `sneakerstore-frontend`, volume và cổng 3000/4000. Nếu trùng, dừng và thống nhất sửa toàn bộ cấu hình liên quan, không dừng container khác.

**User triển khai.** Thống nhất với phần 4 một tài khoản riêng. Nếu chưa có, đề xuất `sneakerdeploy`, tạo bằng `sudo adduser --disabled-password --gecos '' sneakerdeploy` sau khi kiểm tra tên còn trống. Cài public key riêng của CI theo cách đặt quyền ở bước 2. Không chép khóa cá nhân của bạn cho GitHub. Nếu nhóm chấp nhận quyền tương đương root của Docker trên máy lab dùng chung, lệnh cấp nhóm cho tài khoản mới là `sudo usermod -aG docker sneakerdeploy`. Nếu quyền đó không phù hợp, cần thiết kế lại đường deploy với phần 4 trước khi cho CI truy cập.

Dùng tài khoản quản trị tạo thư mục mới. Không đổi chủ sở hữu thư mục có dữ liệu cũ khi chưa kiểm tra. Khối này áp dụng khi đã chọn tên `sneakerdeploy`.

```bash
id sneakerdeploy
sudo install -d -m 750 -o sneakerdeploy -g sneakerdeploy /opt/sneakerstore /var/log/sneakerstore
sudo install -d -m 755 /var/www/sneakerstore/uploads /var/cache/nginx/sneakerstore
```

**Đưa đúng file lên máy.** Phần 4 có thể đồng bộ riêng `docker-compose.prod.yml` và `infra/`. Không cho job cài đặt chạy trước khi có env. Nếu chuyển lần đầu bằng tài khoản quản trị, kiểm tra hai đường dẫn nguồn trong PowerShell tại repo và đảm bảo thư mục tạm trên VPS chưa có file cũ. Dùng đúng biến từ bước 2. Không bấm chạy cả khối. Dừng khi bất kỳ lệnh nào báo lỗi.

```powershell
git status --short --branch
git rev-parse --short=12 HEAD
git ls-remote origin refs/heads/main refs/heads/feat/cloud-architecture
ssh -p 8686 -i "$AdminKey" "$AdminUser@$VpsAddress" 'mkdir -m 700 sneakerstore-incoming'
scp -P 8686 -i "$AdminKey" -r docker-compose.prod.yml infra "${AdminUser}@${VpsAddress}:sneakerstore-incoming/"
```

Chỉ SCP sau khi mkdir thành công và bạn đã chọn đúng commit để triển khai. Kiểm tra nội dung chuyển sang, so với commit đã duyệt. Trong phiên quản trị Ubuntu, chỉ sao chép lần đầu vào thư mục chưa có bộ cấu hình cũ.

```bash
sudo -u sneakerdeploy test -w /opt/sneakerstore
sudo cp -r "$HOME/sneakerstore-incoming/infra" "$HOME/sneakerstore-incoming/docker-compose.prod.yml" /opt/sneakerstore/
sudo chown -R sneakerdeploy:sneakerdeploy /opt/sneakerstore/infra /opt/sneakerstore/docker-compose.prod.yml
sudo -iu sneakerdeploy
```

Từ đây bước 4 và 5 dùng shell của user triển khai. Chạy `id -un`, `docker info >/dev/null` và `cd /opt/sneakerstore`. Đảm bảo đọc được cấu hình, ghi được thư mục app và log. Không dùng `sudo docker` nếu CI sau này chạy bằng user thường.

#### Quyết định giá trị cho từng biến

| Biến | Giá trị hoặc nguồn chính xác | Ai xác nhận |
|---|---|---|
| `IMAGE_REGISTRY` | `ghcr.io` | Phần 4 |
| `IMAGE_REPO` | `gruntttttt/sneakerstore` nếu workflow build trong đúng repo origin hiện tại. Kiểm tra lại trên GitHub Packages nếu build ở fork | Phần 4 |
| `APP_TAG` | Tag chung đã push của hai package frontend và backend. SHA cục bộ chưa chứng minh image tồn tại | Phần 4 đưa tag, bạn ghi lần đầu, deploy tự cập nhật về sau |
| `POSTGRES_DB` và `POSTGRES_USER` | Đề xuất `sneakerstore` và `sneaker_prod` cho DB mới. Volume đã có dữ liệu phải dùng thông tin hiện hành và có bản sao lưu | Bạn, phối hợp phần 6 |
| `POSTGRES_PASSWORD` | Sinh riêng bằng nguồn ngẫu nhiên, dùng hex vì Compose ghép trực tiếp vào URL | Bạn |
| `DATABASE_URL` | Compose tự ghép trỏ `postgres:5432`. Không cần ghi thêm ở .env.prod | Phần 1 và bạn |
| `NEXT_PUBLIC_APP_URL` và `CORS_ORIGINS` | Cùng `https://sneakerstore.duonghieuduc.id.vn`, không thêm www hoặc origin các bài lab. Chỉ dùng subdomain đã chọn | Bạn và phần 4 |
| `COOKIE_SECURE` | `true` khi truy cập qua HTTPS | Bạn |
| `AUTH_SECRET` | Sinh riêng, khác mật khẩu DB. Compose bắt buộc. Dùng ký cookie biên nhận khách, session đăng nhập dùng token ngẫu nhiên được hash trong DB | Bạn |
| `RATE_LIMIT_ENABLED`, `API_RATE_LIMIT` | `true` và `240` | Bạn và phần 7 |
| `SIMULATE_UNHEALTHY` | `false` khi vận hành | Bạn và phần 4 |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Có thể bỏ khi chưa có dịch vụ gửi thư. Đã tích hợp Nodemailer. Nếu dùng, điền đủ biến và thử nhận thư thật | Phần 1 cung cấp yêu cầu, bạn lưu bí mật nếu được dùng |
| `BACKEND_INTERNAL_URL`, `UPLOAD_DIR`, `PORT` | Compose production đã thiết lập theo service. Không điền cổng SSH vào các biến này | Đã có trong repo |

**Nếu VPS đã có file hoặc DB, không tạo lại bí mật.** Kiểm tra người sở hữu và tên biến, không in giá trị.

```bash
cd /opt/sneakerstore
if test -f .env.prod; then
  stat -c '%a %U %n' .env.prod
  cut -s -d= -f1 .env.prod | grep -E '^[A-Z][A-Z0-9_]*$'
fi
```

**Chỉ với môi trường mới hoàn toàn**, sau khi xác nhận subdomain dùng được và thấy đủ hai image trên GHCR, khối Bash bên dưới tạo file riêng bằng cách nhập tag thật. Nó không dùng file mẫu, không in mật khẩu, không thay thế file có sẵn. Đăng nhập GHCR trước nếu package cần quyền đọc. Khối lệnh dùng đúng repo `gruntttttt/sneakerstore`, kiểm tra hai manifest và dừng khi thấy tên volume khớp. Tự đối chiếu cả DB có tên riêng hoặc mount khác trước khi chạy. Không thực thi nếu đã có dữ liệu của shop.

```bash
(
  set -eu
  set +x
  umask 077
  cd /opt/sneakerstore
  test -f docker-compose.prod.yml
  test ! -e .env.prod && test ! -L .env.prod || { echo 'Đã có file. Dừng để kiểm tra.'; exit 1; }
  volumes=$(docker volume ls --format '{{.Name}}')
  if grep -qi 'sneaker.*pgdata' <<< "$volumes"; then
    echo 'Có volume PostgreSQL của shop. Dừng để đối chiếu cấu hình và sao lưu.'
    exit 1
  fi
  for name in IMAGE_REGISTRY IMAGE_REPO APP_TAG POSTGRES_USER POSTGRES_DB POSTGRES_PASSWORD NEXT_PUBLIC_APP_URL CORS_ORIGINS COOKIE_SECURE AUTH_SECRET RATE_LIMIT_ENABLED API_RATE_LIMIT SIMULATE_UNHEALTHY; do
    if [[ -v "$name" ]]; then
      echo "Biến $name đã được đặt trong shell. Kiểm tra nguồn trước khi tiếp tục."
      exit 1
    fi
  done
  read -rp 'Tag chung đã phát hành trên GHCR: ' release
  [[ "$release" =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$ ]] && [[ "$release" != latest ]] || exit 1
  for service in backend frontend; do
    docker manifest inspect "ghcr.io/gruntttttt/sneakerstore-$service:$release" >/dev/null || {
      echo "Chưa xác minh được image $service. Kiểm tra tag và quyền đọc GHCR."
      exit 1
    }
  done
  db_password=$(openssl rand -hex 32)
  auth_secret=$(openssl rand -hex 32)
  set -C
  cat > .env.prod <<EOF
IMAGE_REGISTRY=ghcr.io
IMAGE_REPO=gruntttttt/sneakerstore
APP_TAG=$release
POSTGRES_USER=sneaker_prod
POSTGRES_DB=sneakerstore
POSTGRES_PASSWORD=$db_password
NEXT_PUBLIC_APP_URL=https://sneakerstore.duonghieuduc.id.vn
CORS_ORIGINS=https://sneakerstore.duonghieuduc.id.vn
COOKIE_SECURE=true
AUTH_SECRET=$auth_secret
RATE_LIMIT_ENABLED=true
API_RATE_LIMIT=240
SIMULATE_UNHEALTHY=false
EOF
  chmod 600 .env.prod
  stat -c '%a %U %n' .env.prod
  docker compose --env-file .env.prod -f docker-compose.prod.yml config --quiet
  docker compose --env-file .env.prod -f docker-compose.prod.yml config --images
)
```

Kết quả cần thấy là quyền 600, đúng user, không có lỗi thiếu biến và hai image ghcr.io có hậu tố `-frontend` và `-backend` cùng tag. Kiểm tra lại file có owner đúng sau mỗi lần deploy. Thay mật khẩu trong file không tự thay mật khẩu role của volume DB cũ. Người khởi tạo PostgreSQL có quyền cao, nên phối hợp phần 1 tách role ứng dụng và role migration trước khi vận hành dữ liệu thật.

Phối hợp phần 6 để cron root chỉ chạy tệp quản trị viên kiểm soát. Script backup đang `source` file env và nén cả secret. Không cho cron root chạy script hoặc nạp lệnh từ file mà user triển khai sửa được. Bảo vệ và mã hóa bản sao, kiểm tra cả ảnh uploads.

### Bước 5 · Chạy ứng dụng nội bộ trước khi mở web

Quyền đọc GHCR do người quản lý package cấp. Nếu cần đăng nhập thủ công, dùng `docker login ghcr.io` bằng tài khoản được phép và nhập token qua lời nhắc riêng tư. Nếu CI tự đăng nhập thì không cần chia sẻ token. Không chạy deploy thủ công và job CD đồng thời.

```bash
cd /opt/sneakerstore
docker compose --env-file .env.prod -f docker-compose.prod.yml config --quiet
docker compose --env-file .env.prod -f docker-compose.prod.yml pull backend frontend
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --wait postgres
docker compose --env-file .env.prod -f docker-compose.prod.yml run --rm --no-deps backend id
```

Khi `--wait` không khả dụng, đợi postgres healthy trong `docker compose --env-file .env.prod -f docker-compose.prod.yml ps` trước migration. [Docker Compose up](https://docs.docker.com/reference/cli/docker/compose/up/). So sánh UID thực trong kết quả `id` với owner thư mục uploads. Từ phiên quản trị khác, đặt owner theo UID đó, group của worker Nginx và quyền chỉ cho backend ghi, Nginx đọc. Xác minh bằng upload thật. Không chmod 777.

**Rà script trước khi chạy trên VPS chung.** `deploy.sh` dùng `--remove-orphans` và dọn image dangling cũ toàn Docker host sau khi thành công. Phối hợp phần 4 bỏ thao tác dọn toàn máy, kiểm tra tên project Compose không trùng lab và rà tác động trước khi chạy. Lần đầu có thể triển khai từng bước như sau, sau khi backup nếu đã có dữ liệu và duyệt migration.

```bash
cd /opt/sneakerstore
docker compose --env-file .env.prod -f docker-compose.prod.yml run --rm --no-deps backend npx prisma migrate deploy
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --wait backend frontend
docker compose --env-file .env.prod -f docker-compose.prod.yml ps
curl -fsS http://127.0.0.1:3000/frontend-health
curl -fsS http://127.0.0.1:4000/api/health/live
curl -fsS http://127.0.0.1:4000/api/health
curl -fsS 'http://127.0.0.1:4000/api/products?limit=1'
```

**Triển khai thủ công theo từng lệnh trên chưa ghi `.last_good_tag`.** Để phần 4 ghi nhận tag tốt sau khi kiểm tra đầy đủ và xác nhận quy trình deploy đã được rà soát. Nếu dùng `deploy.sh` ở các lần sau, cần hiểu hành vi sau.

- Chờ cả ba container khỏe. Hai endpoint đầu trả `status=ok`, endpoint thứ ba cần `database=up`. HTTP 200 và SELECT 1 chưa chứng minh có đủ bảng, sản phẩm hoặc tài khoản. Kiểm tra API sản phẩm và đặt một đơn thử với dữ liệu giả.
- Script gọi `prisma migrate deploy` và ghi `.last_good_tag` sau khi kiểm tra thành công. Lần đầu không có tag tốt trước đó. Đổi image không hoàn tác thay đổi cấu trúc DB. Khi lỗi, dừng và cùng phần 4 kiểm tra log đã lọc. Không chạy `down -v` hoặc reset DB.
- **DB mới có thể trống.** Sau migration và khi backend chạy, dùng `docker compose --env-file .env.prod -f docker-compose.prod.yml exec backend npm run admin:create` trong SSH tương tác. Thêm thương hiệu, danh mục và sản phẩm qua trang quản trị HTTPS. Không chạy seed demo trên VPS.

### Bước 6 · Cloudflare và TLS cho sneakerstore.duonghieuduc.id.vn

Trở về phiên quản trị có sudo. Giữ nguyên nameserver, bản ghi gốc @, www, các lab, wildcard, MX, TXT và thiết lập toàn zone. Chỉ thêm cấu hình riêng cho `sneakerstore.duonghieuduc.id.vn`.

1. Kiểm tra zone `duonghieuduc.id.vn` đang Active, đối chiếu record tên `sneakerstore` và wildcard. Lưu trạng thái hiện tại. DNS-01 có thể cấp chứng chỉ trước khi tạo A. Chưa chuyển traffic khi origin chưa sẵn sàng.
2. Kiểm tra các công cụ đang quản lý chứng chỉ. Nếu đã có chứng chỉ hợp lệ do proxy hiện hữu quản lý, tái sử dụng cơ chế đó. Không chạy hai hệ thống cấp chứng chỉ cạnh tranh. Với Ubuntu sử dụng Certbot qua apt, cài `sudo apt install -y certbot python3-certbot-dns-cloudflare` nếu phù hợp. Nếu chưa có Nginx và port 80/443 còn trống, cài `sudo apt install -y nginx` và kiểm tra site mặc định không chiếm host của lab.
3. Đề xuất DNS-01 với token [Certbot Cloudflare](https://certbot-dns-cloudflare.readthedocs.io/en/stable/) chỉ có `Zone:DNS:Edit` trong zone `duonghieuduc.id.vn`. Quyền này có tác động đến DNS các lab, giữ token riêng cho Certbot và giới hạn quyền đọc. Nếu không được cấp, xem phương án webroot cuối bước.

```bash
sudo certbot plugins
sudo install -d -m 700 /root/.secrets/certbot
sudoedit /root/.secrets/certbot/cloudflare.ini
sudo chmod 600 /root/.secrets/certbot/cloudflare.ini
```

Trong file thêm một dòng bắt đầu bằng `dns_cloudflare_api_token = ` rồi nhập token thật trong trình soạn thảo. Không dán token vào chat. Giữ token hoạt động cho lần gia hạn. Chỉ yêu cầu chứng chỉ cho đúng subdomain khi chưa có chứng chỉ phù hợp.

```bash
read -rp 'Email quản trị chứng chỉ: ' CertEmail
sudo certbot certonly --dns-cloudflare \
  --dns-cloudflare-credentials /root/.secrets/certbot/cloudflare.ini \
  --cert-name sneakerstore.duonghieuduc.id.vn -d sneakerstore.duonghieuduc.id.vn \
  --email "$CertEmail" --agree-tos
sudo certbot certificates
```

Đối chiếu SAN và đường dẫn thực tế tới `fullchain.pem`, `privkey.pem`. Không thêm www hoặc wildcard khi chưa có yêu cầu.

**Nếu không được cấp API token**, chọn HTTP-01 theo [Certbot webroot](https://eff-certbot.readthedocs.io/en/latest/using.html#webroot). Dựng trước site HTTP tạm chỉ phục vụ `/.well-known/acme-challenge/` từ `/var/www/certbot`. Mở TCP 80 cho đường xác minh đã chọn, kiểm tra file thử từ Internet trả đúng nội dung qua domain, tránh rule redirect/challenge/cache can thiệp. Dùng `sudo certbot certonly --webroot -w /var/www/certbot -d sneakerstore.duonghieuduc.id.vn`. Giữ đường challenge truy cập được khi gia hạn. Nếu dùng DNS only tạm thời, IP gốc có thể lưu trong lịch sử DNS. Sau khi chuyển sang proxy và siết firewall phải thử gia hạn lại. Không dựa vào thời gian chờ cố định.

### Bước 7 · Nginx host và tự gia hạn

Chỉ làm theo bước này khi reverse proxy là Nginx trên host và đã kiểm tra các lab. Sao lưu file hiện hành trong thư mục riêng của root bằng `sudo cp -a /etc/nginx "/root/nginx-before-sneakerstore-$(date +%Y%m%d-%H%M%S)"`. Nếu tên file, symlink, vùng cache hoặc upstream đã có, so sánh trước, không ghi đè. Các lệnh này dành cho lần tạo site mới. Chỉ cài từng file đã rà soát. Không xóa site mặc định hoặc file của lab. CI đồng bộ repo không tự cập nhật bản trong `/etc/nginx`.

```bash
cd /opt/sneakerstore
sudo install -m 644 infra/nginx/snippets/perf-cache-on.conf /etc/nginx/snippets/sneakerstore-perf.conf
sudo install -m 644 infra/nginx/snippets/rate-limit-strict-on.conf /etc/nginx/snippets/sneakerstore-ratelimit-strict.conf
sudo install -m 644 infra/nginx/snippets/rate-limit-api-on.conf /etc/nginx/snippets/sneakerstore-ratelimit-api.conf
sudo install -m 644 infra/nginx/snippets/rate-limit-web-on.conf /etc/nginx/snippets/sneakerstore-ratelimit-web.conf
sudo install -m 644 infra/nginx/sneakerstore.conf /etc/nginx/sites-available/sneakerstore.conf
sudoedit /etc/nginx/sites-available/sneakerstore.conf
```

Trước khi kích hoạt, kiểm tra các mục sau.

- Cả hai `server_name` chỉ khai báo `sneakerstore.duonghieuduc.id.vn`. So sánh đường dẫn chứng chỉ với kết quả Certbot. Giữ ngoại lệ webroot nếu đang dùng. HSTS ở site mới có thời hạn một ngày, không áp cho tên khác. Không bật HSTS toàn zone.
- Giữ `proxy_pass http://sneaker_backend;` để không bỏ mất tiền tố `/api`. Giữ mapping uploads, cache tĩnh, tránh cache trang tài khoản, giỏ hàng, checkout, API hoặc health.
- Đối chiếu `set_real_ip_from` với [dải IP Cloudflare](https://www.cloudflare.com/ips/) IPv4 và IPv6. [Nginx RealIP](https://nginx.org/en/docs/http/ngx_http_realip_module.html) đã được đặt trong server HTTPS riêng. Kiểm tra trùng tên upstream, vùng rate limit, log format và cache với site khác.
- Các location gửi request sang Express đã chuẩn hóa header IP. Kiểm tra ba dòng dưới đây có mặt đúng một lần trong mỗi location tương ứng sau khi cài.

```nginx
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header CF-Connecting-IP "";
```

Compose production đặt `TRUST_SHOP_PROXY=true` cho frontend và backend. Express tin peer loopback và mạng riêng, dùng `req.ip` với một địa chỉ đã chuẩn hóa. Next.js chuyển giá trị X-Real-IP do Nginx ghi đè sang X-Forwarded-For khi SSR. Giữ hai cổng 3000/4000 trên loopback và kiểm tra hai khách từ hai IP. [Express sau proxy](https://expressjs.com/en/guide/behind-proxies/).

Trên máy mới chỉ tạo symlink nếu chưa có. Nếu cùng tên đang tồn tại, kiểm tra đích trước. Chỉ reload khi `nginx -t` đạt.

```bash
sudo ln -s /etc/nginx/sites-available/sneakerstore.conf /etc/nginx/sites-enabled/sneakerstore.conf
sudo nginx -t && sudo systemctl enable --now nginx && sudo systemctl reload nginx
curl --resolve sneakerstore.duonghieuduc.id.vn:443:127.0.0.1 -fsS https://sneakerstore.duonghieuduc.id.vn/api/health
curl -I -H 'Host: sneakerstore.duonghieuduc.id.vn' http://127.0.0.1/
```

Lệnh đầu với curl kiểm tra chứng chỉ và proxy ở origin mà không cần mở công khai. Nếu lỗi, khôi phục site đã lưu rồi test lại trước reload. Không dùng `-k` để bỏ kiểm tra chứng chỉ.

Với Certbot cài bằng apt, kiểm tra hook đã có. Nếu chưa có hook tương đương, tạo `/etc/letsencrypt/renewal-hooks/deploy/20-reload-nginx` thuộc root, với nội dung sau.

```sh
#!/bin/sh
/usr/sbin/nginx -t && /usr/bin/systemctl reload nginx
```

```bash
sudo chmod 750 /etc/letsencrypt/renewal-hooks/deploy/20-reload-nginx
sudo systemctl enable --now certbot.timer
systemctl list-timers --all certbot.timer
sudo certbot renew --cert-name sneakerstore.duonghieuduc.id.vn --dry-run --run-deploy-hooks
```

Nếu phiên bản chưa hỗ trợ `--run-deploy-hooks`, chạy `--dry-run` riêng và kiểm tra hook bằng tay. Xác nhận lần thử thành công và log reload. [Certbot renewal hooks](https://eff-certbot.readthedocs.io/en/latest/using.html#renewing-certificates).

### Bước 8 · Mở web qua Cloudflare và kiểm thử bảo mật

- [ ] Khi origin đạt, thêm bản ghi **A**, Name **sneakerstore**, Content là IPv4 thật của VPS, Proxy **Proxied**, TTL Auto. Nếu có record hoặc CNAME trùng, dừng để xác nhận chủ sở hữu. Không sửa `@`, `www`, wildcard hoặc lab. Nếu phải hoàn tác, chỉ khôi phục bản ghi và cấu hình site vừa thay.
- [ ] Yêu cầu **Full (strict)** cho đúng hostname `sneakerstore.duonghieuduc.id.vn`. Nếu zone đã ở chế độ này thì giữ nguyên. Nếu khác, kiểm tra tính năng cấu hình theo hostname của gói, hoặc phối hợp các lab trước khi thay đổi toàn zone. Dùng redirect tại server block riêng. Không bật Always Use HTTPS, bot challenge hay cache cho cả zone để phục vụ riêng shop. [Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/).
- [ ] **Không áp allowlist Cloudflare cho cả 80/443 trên IP dùng chung nếu còn lab DNS only hoặc truy cập trực tiếp.** Tường lửa IP không phân biệt hostname. Khi tất cả site trên IP đã cho phép, có thể giới hạn nguồn ở firewall theo [danh sách Cloudflare chính thức](https://www.cloudflare.com/ips/). Nếu không, ưu tiên IP riêng hoặc giới hạn riêng tại server block của shop dựa trên địa chỉ peer gốc `$realip_remote_addr` sau khi cấu hình RealIP, kiểm tra cả IPv4/IPv6. Không lọc nhầm IP khách đã khôi phục. Xem [Nginx geo](https://nginx.org/en/docs/http/ngx_http_geo_module.html) và [RealIP](https://nginx.org/en/docs/http/ngx_http_realip_module.html). Trường hợp web trả 403 theo host, TCP 443 vẫn có thể mở cho các bài khác.
- [ ] Nếu một bản ghi lab DNS only cùng IP, IP máy chủ vẫn có thể lộ dù website bật proxy. Nêu rõ giới hạn trong báo cáo. Bảo vệ đường vào trực tiếp của shop, kiểm tra lại từng lab, duy trì danh sách IP và đường console. [Cloudflare và IP gốc](https://developers.cloudflare.com/fundamentals/concepts/cloudflare-ip-addresses/).
- [ ] Kiểm tra [WAF Managed Rules](https://developers.cloudflare.com/waf/managed-rules/) theo gói và [DDoS Protection](https://developers.cloudflare.com/ddos-protection/). Xem sự kiện bảo mật, kiểm tra rule không chặn nhầm đăng nhập, upload và health. Không thực hiện DDoS để minh họa.
- [ ] Kiểm tra `sudo ss -lntup`, `docker ps --format 'table {{.Names}}\t{{.Ports}}'` và `sudo ufw status verbose`. 3000, 4000 chỉ ở 127.0.0.1. DB có thể hiện `5432/tcp` nội bộ, không có host mapping `->5432`. Docker có thể [bỏ qua một số quy tắc UFW khi publish cổng](https://docs.docker.com/engine/install/ubuntu/). [Giới hạn publish vào loopback](https://docs.docker.com/engine/network/port-publishing/) cần Docker cập nhật. Ba container cùng bridge nên đây là cô lập DB với Internet, chưa tách mạng frontend khỏi DB.

**Kiểm tra từ Windows ở mạng khác** trên đúng VPS nhóm quản lý. Nhập IP origin thật tại máy, không dùng IP Tailscale hoặc IP của Cloudflare. Kiểm tra lại các URL lab đã lưu ở bước 1.

```powershell
Resolve-DnsName sneakerstore.duonghieuduc.id.vn
curl.exe -I http://sneakerstore.duonghieuduc.id.vn/
curl.exe -I https://sneakerstore.duonghieuduc.id.vn/
curl.exe -fsS https://sneakerstore.duonghieuduc.id.vn/frontend-health
curl.exe -fsS https://sneakerstore.duonghieuduc.id.vn/api/health/live
curl.exe -fsS https://sneakerstore.duonghieuduc.id.vn/api/health
curl.exe -fsS "https://sneakerstore.duonghieuduc.id.vn/api/products?limit=1"
$OriginIP = Read-Host 'IPv4 công khai của VPS'
Test-NetConnection $OriginIP -Port 3000 -InformationLevel Quiet
Test-NetConnection $OriginIP -Port 4000 -InformationLevel Quiet
Test-NetConnection $OriginIP -Port 5432 -InformationLevel Quiet
curl.exe --connect-timeout 5 --resolve "sneakerstore.duonghieuduc.id.vn:443:${OriginIP}" -I https://sneakerstore.duonghieuduc.id.vn/
```

Kỳ vọng domain hoạt động, HTTP chuyển HTTPS, ba cổng nội bộ trả False. Khi chặn ở firewall, kết nối thẳng từ ngoài allowlist phải bị từ chối. Khi chặn tại Nginx, mong đợi 403 hoặc từ chối có chủ đích, không trả nội dung shop. Nếu chính VPS được chặn cả loopback, kiểm tra lại kiểm thử cục bộ. Chỉ thấy IP Cloudflare trong DNS chưa đủ chứng minh đường vào origin được bảo vệ.

### Bước 9 · Rate limiting và tự khởi động

| Lớp | Cấu hình tìm thấy |
|---|---|
| Nginx auth và orders | 5 yêu cầu/giây/IP, burst 10 |
| Nginx API chung | 20 yêu cầu/giây/IP, burst 25 |
| Nginx web | 30 yêu cầu/giây/IP, burst 40, giới hạn 30 kết nối |
| Express | API 240/phút/IP, đăng nhập 15/phút, đăng ký 10/phút, quên mật khẩu 5/phút, đặt hàng 10/phút |

`burst` cho phép một đợt ngắn vượt mức. Không mặc định yêu cầu thứ 6 trả 429. [Cách Nginx giới hạn yêu cầu](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html). Các ngưỡng của Express lưu trong bộ nhớ tiến trình và độc lập với Nginx.

**Thử nhỏ, có thể lặp lại.** Trên staging riêng được phép, lưu bản gốc, tạm giảm `API_RATE_LIMIT` xuống 3, tạo lại backend để nạp biến mới, gửi 4 GET liên tiếp từ cùng một IP tới `/api/products?limit=1` trong một phút, không cache, tránh request khác. Ghi 200 rồi 429, các header giới hạn và log Express. Khôi phục 240 và tạo lại backend ngay. Để kiểm tra riêng Nginx, giữ Express ở 240, tạm đặt zone API staging 1r/s và bỏ burst trong snippet API, test cấu hình rồi reload, gửi 2 GET sát nhau. Tìm 429 cùng `limiting requests` trong error log, khôi phục cả zone lẫn snippet, test và reload lại. Phần 7 kiểm thử tải thật sau đó. Không dùng đường health để thử 429.

**Kiểm tra phục hồi.** Trên Ubuntu, kiểm tra chính sách đang áp dụng.

```bash
systemctl is-enabled docker nginx fail2ban ssh certbot.timer
systemctl is-active docker nginx fail2ban certbot.timer
systemctl show nginx docker fail2ban -p Id -p Restart
docker inspect --format '{{.Name}} {{.HostConfig.RestartPolicy.Name}} {{.RestartCount}}' sneakerstore-frontend sneakerstore-backend sneakerstore-postgres
```

Trên hệ dùng socket activation kiểm tra thêm `ssh.socket`. `enable` chỉ đảm bảo khởi động cùng hệ thống. Nếu Nginx hoặc Fail2ban thiếu tự phục hồi khi lỗi, dùng `sudo systemctl edit nginx` hoặc `sudo systemctl edit fail2ban` để tạo drop-in riêng sau khi rà unit hiện có.

```ini
[Service]
Restart=on-failure
RestartSec=5s
```

Chạy `sudo systemctl daemon-reload`, kiểm tra lại `Restart`, xác nhận service hoạt động. Với Docker, kiểm tra chính sách unit hiện có trước khi thay đổi. Compose đặt `unless-stopped` cho ba container. [Docker restart policies](https://docs.docker.com/engine/containers/start-containers-automatically/) phục hồi khi tiến trình thoát ngoài ý muốn. Container vẫn chạy nhưng unhealthy không tự khởi động lại chỉ nhờ healthcheck. Không dùng thao tác stop thủ công làm bằng chứng crash.

Để kiểm chứng lỗi tiến trình, dùng bản staging tách biệt và tài khoản thử. Sau khi backend đã ổn định, ghi `RestartCount`, cho nhóm ứng dụng mô phỏng tiến trình backend thoát bất thường trong lab, kiểm tra bộ đếm tăng và health phục hồi. Không thử trên DB đang phục vụ. Nếu chưa có môi trường thử, ghi rõ chưa kiểm chứng sự cố này.

**Thử reboot theo lịch đã thống nhất.** Không reboot khi còn lab chưa đồng ý lịch gián đoạn. Trước đó xác nhận có console, backup, SSH hoạt động và ba container đang chạy. Ghi mã sản phẩm, ảnh upload và đơn thử. Sau `sudo reboot`, chờ máy lên, đăng nhập bằng key qua 8686 và kiểm tra lại dịch vụ, `docker compose --env-file .env.prod -f docker-compose.prod.yml ps`, ba URL, ảnh và đơn. Không tự chạy `compose up` trước khi ghi nhận kết quả. Kiểm tra riêng Tailscale và từng lab sau reboot.

## 4. Hồ sơ nghiệm thu và cách trình bày

| Đánh dấu | Minh chứng cần lưu | Tiêu chí đạt |
|---|---|---|
| ☐ 2.1 | Gói máy, OS, nproc, RAM, ổ đĩa | Đúng cấu hình, giải thích chênh lệch GB và GiB |
| ☐ 2.2 | Docker version, Compose ps, Nginx test | 3 container chạy khỏe, Nginx hợp lệ |
| ☐ 2.3 | Dùng mạng di động mở URL, sản phẩm và đơn thử | Giao diện, API và dữ liệu thật hoạt động |
| ☐ 2.4 | Nginx routes, ảnh tải lên, 3 health | Đúng dịch vụ, DB up, không cần thêm port vào URL |
| ☐ 2.5 | Cloudflare DNS và kết quả phân giải | Đúng tên và Proxied |
| ☐ 2.6 | HTTPS, redirect, cert origin, timer và dry-run | Hai chặng có TLS, kiểm tra gia hạn thành công |
| ☐ 2.7 | Trước/sau reboot và thử lỗi trên staging | Dịch vụ tự lên, dữ liệu còn, ghi riêng ca chưa thử |
| ☐ 3.1 | UFW, firewall nhà cung cấp, cổng thực nhận, biên bản ngoại lệ lab | SSH ngoài 8686, web 80/443, không tự mở thêm cổng app. Nếu lab yêu cầu cổng khác, ghi rõ phạm vi và chưa đánh dấu đạt yêu cầu chỉ ba cổng cho cả máy |
| ☐ 3.2 | sshd -T, phiên user sudo bằng key trên 8686 và kiểm tra policy Tailscale | Tắt root trực tiếp và mật khẩu, không mất quyền quản trị |
| ☐ 3.3 | Jail sshd, log nhận diện và hành động ban | Phân biệt jail chạy, ban thử và ban tự động |
| ☐ 3.4 | 200 → 429 → 200, log từng lớp | Giới hạn có hiệu lực và cấu hình đã khôi phục |
| ☐ 3.5 | Full (strict), WAF, thử đường trực tiếp | Domain hoạt động, đường vào thẳng origin bị chặn |
| ☐ 3.6 | Docker ports và kiểm tra 5432 từ ngoài | Không publish DB, backend vẫn truy vấn được |
| ☐ 3.7 | `stat -c '%a %U %n' .env.prod`, tên GitHub Secrets | Quyền 600, đúng owner, không lộ giá trị |

Lưu minh chứng có thời gian, commit và môi trường, che IP gốc, email cá nhân, token, cookie, private key, dữ liệu khách hàng. Không gửi nguyên `.env.prod`, log chứa query token hoặc kết quả `docker inspect` đầy đủ.

**Demo 5 phút** — 1 phút mở tên miền và sơ đồ, 1 phút chạy ba health check và mở sản phẩm, 1 phút chứng minh cổng nội bộ đóng, 1 phút trình bày SSH, Fail2ban, WAF và 429, 1 phút đưa bằng chứng gia hạn và phục hồi đã ghi trước.

## 5. Tra lỗi nhanh

| Dấu hiệu | Kiểm tra trước |
|---|---|
| CI xanh nhưng VPS không đổi | Bước SSH có bị bỏ qua không, tag thực chạy, quyền GHCR, firewall runner và đường dẫn `/opt/sneakerstore` |
| Nginx 502 hoặc 503 | Gọi loopback từng service, kiểm tra `ps` và `/var/log/nginx/sneakerstore.error.log`. Backend dừng có thể gây 502 ở location health riêng. Backend còn sống nhưng DB lỗi mới có thể trả JSON 503 từ Express |
| HTTPS lỗi 526 | Kiểm tra cert origin, SAN, hạn dùng, chain, đúng virtual host, dùng curl --resolve nội bộ |
| Đăng nhập xong mất phiên | Đúng hostname HTTPS, cookie Secure, CORS, build URL, tránh nhảy giữa www và tên chính |
| API 200 nhưng cửa hàng trống | DB chưa có sản phẩm hoặc sản phẩm chưa active, migration không tự seed |
| Upload lỗi hoặc ảnh 404 | Kiểm tra UID node, quyền thư mục và quyền đọc Nginx, đường dẫn bind mount, file thật và URL trả về |
| Nhiều người bị 429 cùng lúc | Đối chiếu IP Nginx và Express, luồng SSR, NAT chung và hạn mức theo phút |

Khi gửi ChatGPT web, dán [prompt](PROMPT_CHATGPT_WEB_2_3.txt) và đính kèm tài liệu này cùng [bảng bàn giao](BAN_GIAO_SNEAKERSTORE.md). Không gửi cả repo hoặc ảnh chứa bí mật.
