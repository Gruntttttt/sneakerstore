# SneakerStore · Cấu hình thật, sơ đồ kiến trúc và cách chạy thử

**Ngày 14/12/2026** · Nhánh `feat/cloud-architecture` · Windows PowerShell tại `C:\Users\ADMIN\Downloads\sneakerstore` · VPS Ubuntu dùng chung · SSH ngoài TCP 8686.

| Bạn muốn làm gì? | Đọc mục |
|---|---|
| Mở website trên máy này ngay bây giờ | 1 |
| Hiểu cách thay các file mẫu và vai trò của từng biến | 2 |
| Nhìn sơ đồ để hiểu đường đi của dữ liệu | 3 |
| Kiểm thử sau khi sửa và chẩn đoán lỗi | 4 |
| Biết chính xác người 1 đã sửa gì, tra lại bằng Git | 5 |
| Làm phần 2–3 trong lúc chờ code và image | 6 |
| Có hai image từ phần 4 rồi, cần tạo cấu hình trên VPS | 7 |
| Đưa nội dung cho ChatGPT Web giải thích và hướng dẫn | 8 |

## 1. Chạy ngay trên máy đã thiết lập

Máy Windows dùng để kiểm tra đã có ba file local, PostgreSQL 17 trong Docker và dữ liệu thử. **Mở Docker Desktop trước.** Mỗi cửa sổ PowerShell cần ở đúng thư mục gốc. Không chạy lệnh Windows bên dưới trên VPS.

**Cửa sổ 1 · Kiểm tra file, khởi động DB và API**

```powershell
Set-Location 'C:\Users\ADMIN\Downloads\sneakerstore'
npm.cmd run env:local
docker compose config --quiet
docker compose up -d --wait postgres
docker compose ps postgres
npm.cmd run dev:backend
```

Chạy từng lệnh. Dừng nếu có lỗi. `config --quiet` thành công không in cấu hình. PostgreSQL cần hiện `healthy`, API ghi sự kiện `listening` cổng 4000. Giữ cửa sổ mở.

**Cửa sổ 2 · Mở giao diện**

```powershell
Set-Location 'C:\Users\ADMIN\Downloads\sneakerstore'
npm.cmd --prefix frontend run dev -- --hostname 127.0.0.1
```

Giữ cửa sổ mở. Vào [danh sách giày](http://localhost:3000/products), [đăng nhập](http://localhost:3000/login) và [trang quản trị](http://localhost:3000/admin). Tài khoản thử chỉ dùng ở local, xem mục 3 trong [README](../README.md). Không đưa tài khoản thử lên VPS.

**Cửa sổ 3 · Đo từng tầng**

```powershell
Set-Location 'C:\Users\ADMIN\Downloads\sneakerstore'
curl.exe -fsS http://127.0.0.1:4000/api/health/live
curl.exe -fsS http://127.0.0.1:4000/api/health
curl.exe -fsS http://127.0.0.1:3000/frontend-health
curl.exe -fsS http://127.0.0.1:3000/api/health
```

Kết quả cần thấy lần lượt là tiến trình backend hoạt động, `database` bằng `up`, frontend hoạt động, cuối cùng API qua cổng frontend cũng thấy DB. Nếu ba kiểm tra đầu đạt nhưng lệnh cuối lỗi, kiểm tra `BACKEND_INTERNAL_URL`, rewrite trong `frontend/next.config.ts` và khởi động lại frontend.

**Đóng hệ thống** bằng Ctrl+C ở hai cửa sổ chạy Node. Sau đó dùng `docker compose stop postgres` nếu muốn giải phóng RAM. Dữ liệu ở volume Docker. Không xóa volume để sửa lỗi đăng nhập.

**Máy mới hoặc thư viện bị thiếu** nên dùng Node.js 24 theo môi trường Docker của dự án, npm và Docker Desktop. Trước lần thiết lập đầu tiên, kiểm tra `docker compose ls` và `docker volume ls --filter name=sneakerstore`. Nếu đã có dữ liệu hoặc file cũ cần giữ, dừng để xác nhận mật khẩu và sao lưu. Trên máy mới, tại thư mục repo chạy lần lượt rồi quay lại cửa sổ 1.

```powershell
node --version
npm.cmd --version
docker compose version
npm.cmd run env:local
npm.cmd run setup:local
```

`env:local` chỉ chuẩn bị file. `setup:local` cũng làm bước đó, khởi động DB, cài thư viện, sinh Prisma Client, chạy migration và nạp dữ liệu thử khi DB trống. Không chạy song song nhiều lần thiết lập. Nếu dùng PostgreSQL cài sẵn thay cho Docker, chỉ dùng `npm.cmd run setup:local -- --skip-docker` sau khi đã cấu hình `backend/.env` với `DATABASE_URL` của DB local chuyên dùng để thử. Khi đó bỏ lệnh Docker và dùng `npm.cmd run env:local -- --skip-docker` để kiểm tra.

## 2. Cấu hình nào đã có, ai tạo và ai sử dụng?

Đã bỏ `.env.example`, `.env.prod.example`, `backend/.env.example` và `frontend/.env.example` khỏi phiên bản hiện tại. Bạn không cần đổi đuôi hay xóa file nào nữa. File thật được tạo riêng theo môi trường. Git chỉ lưu mã tạo, tên biến, quy trình và cấu hình không chứa giá trị bí mật.

| File và người giữ | Biến và tác dụng | Khi thay đổi |
|---|---|---|
| `.env` ở gốc Windows • phần 1 | `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PASSWORD` cho Compose local. `AUTH_SECRET` dùng khi chạy backend qua Compose. Mật khẩu DB và khóa ký được sinh ngẫu nhiên độc lập trên máy mới | Đối chiếu với backend và DB hiện có. Đổi mật khẩu trong file không tự sửa mật khẩu của DB đã khởi tạo |
| `backend/.env` • phần 1 | `DATABASE_URL` kết nối PostgreSQL qua 127.0.0.1 cổng 5432. `AUTH_SECRET` ký cookie biên nhận. `HOST`, `PORT`, `NODE_ENV` đặt nơi chạy. `NEXT_PUBLIC_APP_URL` và `CORS_ORIGINS` dùng http://localhost:3000. `COOKIE_SECURE=false` dùng cho HTTP local. `UPLOAD_DIR` trỏ thư mục ảnh. `RATE_LIMIT_ENABLED`, `API_RATE_LIMIT` và `SIMULATE_UNHEALTHY` điều khiển giới hạn và trạng thái thử | Khởi động lại backend sau khi chỉnh. `backend/src/lib/env.ts` đọc file trong backend trước, sau đó mới đọc file gốc. Biến đang có trong tiến trình được giữ |
| `frontend/.env.local` • phần 1 | `NEXT_PUBLIC_APP_URL` là URL công khai. `BACKEND_INTERNAL_URL` là địa chỉ API mà Next gọi từ server. `BACKEND_FETCH_TIMEOUT_MS` là thời gian chờ tối đa 4500 ms | Khởi động lại frontend. Biến `NEXT_PUBLIC_` có thể hiển thị trong mã trình duyệt. Không đặt bí mật ở đây. Đổi URL public của bản đã build thì nhờ phần 4 build lại |
| `/opt/sneakerstore/.env.prod` • bạn, phần 2–3 | Lưu tag GHCR, thông tin PostgreSQL, khóa ký, URL HTTPS, giới hạn truy cập và SMTP nếu dùng. Compose tạo URL DB trong mạng riêng | Tạo trên VPS sau khi đủ điều kiện mục 7. Khi đổi biến runtime phải tạo lại dịch vụ chịu ảnh hưởng bằng Compose sau khi kiểm tra. Chỉ restart có thể giữ biến cũ |
| GitHub Variables và Secrets • phần 4 | Biến URL công khai khi build, quyền GHCR, host, user, port 8686 và key CI riêng khi deploy | Không đặt key cá nhân hoặc thông số SSH vào file của frontend hay Compose |

**Kiểm tra mà không in bí mật** trên Windows. Lệnh thứ nhất hiển thị tên file, lệnh tiếp theo kiểm chứng quy tắc bỏ qua, lệnh cuối phải trống.

```powershell
Get-Item -Force .env,backend/.env,frontend/.env.local | Select-Object Name,DirectoryName,LastWriteTime
git check-ignore .env backend/.env frontend/.env.local .env.prod
git ls-files -- .env backend/.env frontend/.env.local .env.prod
```

Script dùng quyền tạo mới độc quyền. Nếu cấu hình mâu thuẫn, đọc tên biến báo lỗi và đối chiếu riêng trên máy. Không gửi nội dung file cho ChatGPT. Máy đã có DB mà mất bí mật phải khôi phục từ nơi lưu an toàn trước khi chạy thiết lập. Không tự sinh lại để thử.

Tài liệu tham khảo về [thứ tự ưu tiên biến của Docker Compose](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/) và [biến trình duyệt trong Next.js](https://nextjs.org/docs/app/guides/environment-variables).

## 3. Sơ đồ để phân biệt nơi chạy và nơi cấu hình

### Trên Windows của bạn

```text
Trình duyệt tại http://localhost:3000
              │
              ▼
     Next.js trên Windows ◄──── frontend/.env.local
              │
              │ SSR hoặc rewrite /api/* và /uploads/*
              ▼
     Express 127.0.0.1:4000 ◄── backend/.env
              ├──── Ảnh tải lên nằm ở backend/uploads/
              │ Prisma qua 127.0.0.1:5432
              ▼
     PostgreSQL 17 trong Docker ◄── .env + docker-compose.yml
              │
              ▼
     Volume giữ dữ liệu qua các lần dừng container
```

### Khi triển khai trên Ubuntu

```text
Người mua → https://sneakerstore.duonghieuduc.id.vn
              │
              ▼
       Cloudflare DNS, proxy và chính sách cho riêng shop
              │ HTTPS tới origin
              ▼
┌─ Ubuntu VPS 1 vCPU · RAM 2 GB · SSD 20 GB ──────────────────────────┐
│ Nginx của host • 80 chuyển hướng sang HTTPS • 443 nhận HTTPS      │
│   ├─ / và /frontend-health → 127.0.0.1:3000 → Next.js             │
│   ├─ /api/*                → 127.0.0.1:4000 → Express             │
│   └─ /uploads/*            → /var/www/sneakerstore/uploads/       │
│                                                                    │
│ Mạng Docker của shop                                               │
│ Next.js ── SSR ──► backend:4000 ── Prisma ──► postgres:5432         │
│                       │                          │                 │
│                  /app/uploads               Volume DB riêng        │
│                       └─ mount tới thư mục ảnh Nginx đọc           │
│                                                                    │
│ /opt/sneakerstore/.env.prod + docker-compose.prod.yml               │
│                └─ cấu hình cho ba container khi tạo dịch vụ        │
└────────────────────────────────────────────────────────────────────┘

Phần 1 → GitHub → phần 4 chạy Actions → GHCR lưu hai image cùng tag
                                                 │
                    VPS kéo đúng hai image ◄─────┘
Bạn hoặc runner được cấp quyền → SSH ngoài 8686 → tài khoản phù hợp
```

**Theo dõi một lần đặt giày.** Khách chọn size rồi gửi đơn qua `/api/orders`. Nginx chuyển yêu cầu tới Express. Backend kiểm giỏ, giá và tồn trong DB, ghi đơn rồi trả mã. Trang xác nhận dùng phiên người mua hoặc cookie biên nhận khách để đọc lại đơn. Ảnh tải lên đi theo đường dẫn riêng, vì vậy phần 6 phải sao lưu cả DB và thư mục ảnh. SSH 8686 là đường quản trị, không nằm trong luồng mua hàng.

## 4. Cách tự kiểm thử và đọc lỗi

**Kết quả trực tiếp ngày 14/12/2026.** Máy Windows chạy Node 22.20.0 và npm 10.9.3. Docker báo PostgreSQL 17 healthy. Setup lần tiếp theo giữ nguyên nội dung cả ba file, không có migration chờ và bỏ qua seed khi đã có dữ liệu. Lệnh tạo file từ chối NODE_ENV=production và DATABASE_URL được đặt sẵn trong shell. Vitest đạt 16/16. Hai lệnh dev trong mục 1 đã chạy thành công, frontend và API cùng xác nhận kết nối DB, kiểm thử HTTP đạt 56/56. Đã kiểm tra cú pháp Bash của khối tạo file VPS. Chưa thực thi trên VPS, xác minh tag GHCR thật hoặc thay đổi DNS. Các kiểm tra build Docker ở báo cáo phần 1 thuộc lần kiểm thử trước khi đổi cơ chế tạo cấu hình.

**Kiểm thử cơ bản** tại thư mục gốc, với DB local đã thiết lập. Dừng dev server trước khi build vì Next ghi lại file sinh tự động. Thứ tự kiểm thử giúp phân biệt lỗi code với lỗi kết nối.

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

Bộ test ghi dữ liệu được tắt mặc định. Chỉ với DB local thử riêng, đang có dữ liệu demo, không có đơn cần giữ và không có biến kết nối khác trong PowerShell, chạy đầy đủ như sau.

```powershell
$env:ALLOW_STORE_TEST_WRITES = 'true'
try {
  npm.cmd test
} finally {
  Remove-Item Env:ALLOW_STORE_TEST_WRITES -ErrorAction SilentlyContinue
}
```

**Kiểm thử HTTP** cần mở lại hai dịch vụ như mục 1. Script có tạo và hủy đơn, dùng tài khoản demo nên chỉ chạy trên môi trường thử. Đặt URL để trỏ đúng cổng 3000 vì script vốn mặc định cổng 3006.

```powershell
$env:QA_BASE_URL = 'http://127.0.0.1:3000'
try {
  node scripts/qa-e2e.mjs
} finally {
  Remove-Item Env:QA_BASE_URL -ErrorAction SilentlyContinue
}
```

**Tự thử như người mua và người quản trị**

1. Dùng tài khoản admin local, thêm sản phẩm thử có một biến thể tồn 5. Chọn ảnh JPEG, PNG hoặc WebP tối đa 5 MiB và 16 triệu điểm ảnh.
2. Mở cửa sổ riêng tư, đăng ký khách, tìm đôi giày vừa thêm và chọn đúng size. Kiểm tra số lượng vượt tồn bị từ chối.
3. Đặt COD số lượng 2. Mở lịch sử mua hàng, kiểm tra một đơn được ghi và tồn còn 3. Mở URL biên nhận ở trình duyệt chưa đăng nhập, kiểm tra không thấy địa chỉ người mua.
4. Hủy đơn đang chờ xác nhận. Kiểm tra tồn trở về 5, không có hai lần hoàn kho. Tạo đơn khác để thử admin xác nhận và theo dõi trạng thái từ tài khoản khách.
5. Thử sửa hồ sơ, đổi địa chỉ, mã ưu đãi, sửa sản phẩm, khóa và mở khóa khách. Lưu kết quả từng mục. Với quên mật khẩu, chỉ kết luận gửi thành công sau khi hộp thư thật nhận thư.

| Khi gặp lỗi | Việc kiểm tra trước |
|---|---|
| `EPERM` ở tệp Tailwind trên Windows | Dừng cửa sổ dev của chính dự án. Chạy lại `npm.cmd run setup:local` từ thư mục gốc. Không xóa volume hoặc tắt phần mềm bảo vệ máy |
| Cổng 5432, 3000 hoặc 4000 đã dùng | Xem `Get-NetTCPConnection -State Listen -LocalPort 5432,3000,4000`. Đối chiếu tiến trình trước khi dừng dịch vụ của dự án |
| Prisma không đăng nhập được hoặc kết nối nhầm DB | Kiểm tra biến của shell, file backend, DB đã tạo và volume. Không thay mật khẩu bừa hoặc chạy lại seed |
| Thiếu thư viện, Prisma Client hoặc bảng | Dừng dev server của dự án, chạy lại setup sau khi xác nhận đúng DB thử. Xem lỗi đầu tiên |
| Website trống nhưng health đạt | Migration chỉ tạo bảng. DB local mới có seed. Production cần admin nhập sản phẩm đang bán |
| Ảnh đọc được local nhưng lỗi trên VPS | Đối chiếu quyền user node, mount ảnh, quyền đọc của Nginx và URL trả về. Không mở quyền ghi cho tất cả |

## 5. Người 1 đã sửa gì và truy lại từng thay đổi ra sao?

| Nhóm và commit | File chính | Vì sao bạn cần biết |
|---|---|---|
| Hạ tầng `9e92302` | `infra/nginx/sneakerstore.conf`, `infra/fail2ban/jail.local`, `infra/scripts/setup-vps.sh`, workflow CI | Chỉ cấu hình hostname của shop. Dùng SSH ngoài 8686, đối chiếu cổng Ubuntu thực nhận trước khi sửa firewall |
| Khởi tạo admin `c8ea6eb` | `backend/src/scripts/create-admin.ts`, `backend/src/lib/create-admin.ts`, `backend/prisma/seed.ts` | Admin đầu tiên được tạo tương tác. Không nạp seed demo lên VPS |
| Ảnh `4420d82` | `backend/src/routes/upload.ts`, biểu mẫu sản phẩm và banner | Kiểm tra và mã hóa lại ảnh. Bạn cần chuẩn bị nơi lưu bền vững |
| IP `57688be`, `6c5c0ee` | `backend/src/app.ts`, `backend/src/lib/rate-limit.ts`, `frontend/src/lib/api.ts`, Compose production | Nginx ghi đè IP chuyển tiếp, Next chuyển IP khi SSR. Phải giữ dịch vụ nội bộ và xác minh IP qua Cloudflare |
| Đặt và hủy `e4a8786` | `backend/src/routes/orders.ts`, `admin.ts` và `store.test.ts` | Giảm nguy cơ gửi trùng đơn và hoàn tồn hai lần. Kiểm tra bằng tồn 5 → 3 → 5 |
| Mật khẩu `417e72b` | `backend/src/lib/email.ts`, `routes/auth.ts` và hai trang khôi phục | Token dùng một lần và thu hồi phiên cũ. Cần SMTP thật nếu trình diễn |
| Thông tin khách `cf88870`, `38eb6c7` | `backend/src/lib/auth.ts`, route storefront, trang checkout success | Tài khoản xem đơn của mình. Khách vãng lai có cookie biên nhận gần nhất 15 phút. Không đọc được đơn thì giao diện không báo thành công |
| Build và thư viện `17e3c01`, `734eeb2` | `.gitignore`, cấu hình lint, Dockerfile và phụ thuộc | Loại kết quả build sinh tự động, cập nhật thư viện và giới hạn nơi ghi trong image |
| Cấu hình mới sau `e7a565a` | `scripts/setup-local.mjs`, `package.json`, `docker-compose.yml`, `backend/package.json`, `backend/package-lock.json` | Cấu hình riêng theo máy, ngăn ghi đè file, bỏ mật khẩu mặc định trong Compose local và liên kết npm vòng về gốc. Bản `5873852` cài từng workspace bằng `npm install --no-save` để tránh lỗi khóa Tailwind khi chạy `npm ci` trên Windows. CI vẫn dùng `npm ci` |
| File không đưa đi | `.gitignore` và hai `.dockerignore` | Loại các biến thể file env khỏi Git và Docker build. Không đưa bí mật vào nội dung chat |

Xem [danh mục 36 trang, 68 thao tác API và từng tệp](DANH_MUC_FILE_VA_CHUC_NANG.md) cùng [báo cáo kiểm thử ứng dụng trước thay đổi môi trường](PHAN_1_CONG_VIEC_CAN_SUA.md). Phần lịch sử có nhắc file cũ vì nội dung từng commit được giữ nguyên.

```powershell
git status -sb
git rev-parse HEAD
git log --reverse --oneline bb69f45..HEAD
git log --reverse --name-status --format="%h %s" e7a565a..HEAD
git show 4cfb537 -- scripts/setup-local.mjs
git log -p e7a565a..HEAD -- package.json
```

Dòng `ahead` chỉ số commit trên máy so với bản tham chiếu cuối đã lưu. Kiểm tra riêng với phần 4 về commit đã push, workflow đã chạy, tag hai image và bản đang chạy trên VPS.

## 6. Phần 2–3 bạn làm độc lập khi chờ mã nguồn hoặc image

**Lượt đầu chỉ khảo sát.** Giữ phiên SSH root hiện tại và ghi kết quả đã che thông tin. Trong Cloudflare, chỉ xem cấu hình. Có thể thực hiện hết cột công việc dưới đây mà chưa cần mật khẩu DB, tag GHCR hoặc website đã hoàn chỉnh.

| Thứ tự | Làm gì ngay | Nơi làm và bằng chứng cần ghi |
|---|---|---|
| 1 | Xác nhận quyền cứu hộ và cách vào lại nếu mất SSH | Trang nhà cung cấp VPS. Ghi trạng thái console, snapshot gần nhất và quy tắc firewall, không gửi ảnh lộ IP |
| 2 | Kiểm kê tài nguyên và phiên bản | Ubuntu. Ghi CPU, RAM, swap, dung lượng đĩa còn trống, phiên bản OS |
| 3 | Xác định SSH thật và đường Tailscale | So sánh phiên hiện tại với listener, ssh.socket, NAT và SSH trong tailnet. Ghi cổng nội bộ, cổng ngoài 8686 và có phụ thuộc root hay không |
| 4 | Lập danh sách ứng dụng cũ của từng lab | Ghi tiến trình giữ cổng 80/443/3000/4000, proxy nào đang chạy, Docker, volume cũ, Tailscale Serve/Funnel và chứng chỉ đang dùng |
| 5 | Kiểm tra zone `duonghieuduc.id.vn` | Cloudflare. Xem @, www, wildcard, bản ghi sneakerstore, rule và chế độ TLS. Chỉ ghi có trùng hay không. Chưa tạo A hoặc sửa rule toàn zone |
| 6 | Chốt phạm vi thay đổi và quay lui | Phối hợp người giữ máy để chốt lúc bảo trì, sao lưu và danh sách URL lab phải kiểm tra trước/sau |
| 7 | Chuẩn bị phối hợp | Xin phần 4 public key CI và kế hoạch build. Nhờ phần 5 xác nhận số liệu nền, phần 6 xác nhận cách sao lưu và restore, phần 7 thống nhất staging |

**Các lệnh chỉ đọc trong phiên Ubuntu hiện tại**, không dán nguyên đầu ra lên chat. Một số dịch vụ có thể chưa cài.

```bash
cat /etc/os-release
nproc
free -h
df -h /
swapon --show
printf 'SSH server port %s\n' "${SSH_CONNECTION##* }"
ss -lntp
systemctl is-active ssh ssh.socket nginx apache2 caddy docker tailscaled fail2ban
ufw status verbose
docker ps --format '{{.Names}} {{.Ports}}'
docker volume ls --format '{{.Name}}'
tailscale serve status
tailscale funnel status
```

**Sau khi có kết quả** làm bước 2–3 của [hướng dẫn VPS](HUONG_DAN_VPS_BAO_MAT_2_3.md). Chuẩn bị tài khoản sudo và key riêng. Mở một phiên mới qua 8686, xác nhận sudo và đường cứu hộ trước khi hạn chế root hay mật khẩu. Đối chiếu sshd, UFW, firewall nhà cung cấp và Fail2ban với cổng máy thực nhận. Giữ nguyên các lab. Không chạy `setup-vps.sh` trên máy dùng chung. Tham khảo [OpenSSH trên Ubuntu](https://ubuntu.com/server/docs/how-to/security/openssh-server/).

**Những việc phải chờ** gồm thay DNS, cài virtual host lên proxy đang phục vụ lab, chỉnh firewall khi chưa biết đường SSH, tạo cấu hình production khi chưa có tag, chạy migration khi chưa kiểm tra dữ liệu cũ và kích hoạt CD. Xử lý từng việc ngay khi đủ điều kiện riêng của nó.

## 7. Sau khi có cấu hình production, làm gì theo thứ tự nào?

**Điều kiện để bắt đầu.** Đúng subdomain, kiểm kê máy xong, xác minh cổng còn trống, có user deploy, có quyền đọc GHCR, đã nhận hai image cùng tag từ phần 4. Xác nhận tình trạng DB và thư mục uploads với phần 6. Chép đúng `docker-compose.prod.yml` và `infra/` từ commit đã duyệt sang `/opt/sneakerstore`. Giữ CD chưa tự triển khai vào máy thật trong lúc làm thủ công.

**Tạo file thật.** Mở [bước 4 của tài liệu VPS](HUONG_DAN_VPS_BAO_MAT_2_3.md), tìm đoạn **Chỉ với môi trường mới hoàn toàn**. Dùng Bash với user triển khai. Khối đó kiểm tra file, volume, biến shell và hai manifest GHCR, yêu cầu tag thật, sinh mật khẩu DB và khóa ký khác nhau, ghi file quyền 600. Nếu đã có DB hoặc cấu hình cũ, khôi phục và đối chiếu với người giữ dữ liệu. Không chép ba file từ Windows lên VPS.

| Thứ tự sau khi có `.env.prod` | Bạn thao tác | Xác nhận trước khi đi tiếp |
|---|---|---|
| 1. Phân giải cấu hình | Dùng ba lệnh bên dưới ở VPS | Hợp lệ, hai image đúng repo và cùng tag, file đúng chủ và quyền |
| 2. Cài dịch vụ | Bước 5. Pull hai image, khởi động PostgreSQL, đợi healthy. Đối chiếu UID node với quyền ghi thư mục ảnh. Chạy `prisma migrate deploy` đúng một luồng | DB nhận kết nối, không có lỗi migration |
| 3. Kiểm tra nội bộ | Chạy backend và frontend. Gọi live, health có DB và frontend-health theo mục 1 bằng `curl` trên Ubuntu. Thay lệnh API qua 3000 của local bằng kiểm tra qua Nginx khi đã có proxy | CPU và RAM còn đáp ứng, API báo DB up. Không có cổng 5432 công khai |
| 4. Bàn giao người 1 | Tạo admin bằng lệnh bên dưới trong terminal tương tác, nhập mật khẩu ẩn. Nếu đã có admin thì bỏ qua | Có đúng tài khoản cần dùng. Không seed production |
| 5. Mở website | Bước 6–8. Kiểm tra DNS và chứng chỉ cho subdomain, tạo virtual host riêng, kiểm tra `nginx -t`, thử origin, xác minh TLS rồi kích hoạt bản ghi shop qua Cloudflare | HTTP sang HTTPS. Mở được cửa hàng, API và ảnh. Website gốc và bài lab cũ vẫn hoạt động |
| 6. Nghiệm thu | Phần 1 nhập sản phẩm, đặt, hủy và kiểm tồn. Bạn kiểm SSH, UFW, Fail2ban, Cloudflare, gia hạn TLS, tự khởi động. Phần 5 theo dõi, 6 thử restore, 7 thử giới hạn trên staging | Có bằng chứng theo 14 yêu cầu ở cuối hướng dẫn VPS |
| 7. Cho phép CD theo kế hoạch nhóm | Phần 4 xác nhận bản tốt ban đầu và thử khôi phục trên staging. Chỉ có một luồng triển khai tại một thời điểm | Health đạt, biết ai chịu trách nhiệm khi lỗi. Đổi image không khôi phục dữ liệu DB |

**Tại VPS, user triển khai, bước kiểm tra cấu hình**

```bash
cd /opt/sneakerstore
stat -c '%a %U %n' .env.prod
docker compose --env-file .env.prod -f docker-compose.prod.yml config --quiet
docker compose --env-file .env.prod -f docker-compose.prod.yml config --images
```

**Chỉ chạy sau khi DB, migration và backend đã sẵn sàng**

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml exec backend npm run admin:create
```

**Tại Windows, sau khi đã mở web**

```powershell
curl.exe -sSI http://sneakerstore.duonghieuduc.id.vn/
curl.exe -fsS https://sneakerstore.duonghieuduc.id.vn/frontend-health
curl.exe -fsS https://sneakerstore.duonghieuduc.id.vn/api/health/live
curl.exe -fsS https://sneakerstore.duonghieuduc.id.vn/api/health
```

Đối chiếu HTTP chuyển đến đúng HTTPS và trạng thái từng dịch vụ. Không dùng tùy chọn bỏ xác minh chứng chỉ. Thử lại từ mạng khác. Đánh dấu chưa kiểm tra nếu thiếu bằng chứng thật.

## 8. Hai prompt dành cho ChatGPT Web

Dùng từng prompt ở cuộc trò chuyện riêng nếu muốn học và thực hành song song. Đính kèm tài liệu này trước. Có thể dùng gói `docs/SneakerStore_ChatGPT_Web_2_3.zip` ở máy hiện tại. Nếu chat không đọc được ZIP, giải nén và chọn đúng file gợi ý. Không gửi file môi trường, private key, quyền truy cập GitHub, địa chỉ IP gốc, cookie, bản sao DB, nội dung email reset hoặc ảnh có bí mật.

### Prompt A · Giải thích việc đã sửa và hướng dẫn chạy thật trên Windows

Gửi kèm `PHAN_1_CONG_VIEC_CAN_SUA.md`, `DANH_MUC_FILE_VA_CHUC_NANG.md`, `scripts/setup-local.mjs`, `package.json`, `docker-compose.yml`, `docker-compose.prod.yml` và `LICH_SU_GIT.txt` trong ZIP. Muốn phân tích sâu đến đâu mới gửi file của nhóm chức năng đó.

```text
Tôi phụ trách phần 2 và 3 của SneakerStore, đang học cách nhận bàn giao website từ người 1. Hãy đọc file đính kèm rồi dạy tôi từng bước bằng tiếng Việt.

Trước tiên hãy giải thích hai sơ đồ local và VPS, theo dấu một yêu cầu xem sản phẩm, một lần upload ảnh và một lần đặt hàng. Giải thích nơi nào chạy Node, Next, PostgreSQL, Nginx, Cloudflare và nơi nào chỉ dùng để quản trị. Đọc lịch sử Git, nhóm từng thay đổi theo vấn đề ban đầu, file đã sửa, cơ chế hoạt động, ảnh hưởng đến tôi và cách tự kiểm tra. Khi một file có nhiều commit, ưu tiên trạng thái cuối. Đừng suy luận đã chạy trên VPS từ kết quả local.

Giải thích từng biến theo nơi tạo, tiến trình đọc, lúc build hay khi chạy, public hay bí mật, triệu chứng khi sai và cách kiểm tra mà không lộ giá trị. Dự án đã bỏ bốn file mẫu. Tôi đang dùng PowerShell trên máy đã tạo cấu hình local. Hãy bắt đầu từ kiểm tra ba file và Docker, rồi hướng dẫn cửa sổ 1 chạy API, cửa sổ 2 chạy web, cửa sổ 3 kiểm tra. Cho tôi thử mua, hủy đơn, xem tồn kho, kiểm thử và dừng dịch vụ. Chỉ hướng dẫn thiết lập lại nếu có bằng chứng cần thiết.

Mỗi lượt đưa một chặng ngắn, vị trí chạy, lệnh sao chép được, giải thích, đầu ra mong đợi, điều kiện dừng và phần tôi có thể gửi lại sau khi che dữ liệu. Đợi kết quả của tôi. Không dùng thông tin giả, không yêu cầu đọc bí mật, không chạy vào DB thật. Nếu thiếu file để kết luận, ghi rõ tên file cần thêm.
```

### Prompt B · Chỉ làm phần 2 và 3 độc lập trong lúc chờ

Gửi kèm `HUONG_DAN_VPS_BAO_MAT_2_3.md` và `BAN_GIAO_SNEAKERSTORE.md`. Không cần gửi source website hay tệp cấu hình thật để bắt đầu.

```text
Tôi muốn thực hành NGAY các việc độc lập của phần 2 triển khai cloud và phần 3 bảo mật trong khi chờ người 1 chốt website và người 4 phát hành image. Hãy dùng mục 6 của tài liệu ENV_KIEN_TRUC_VA_CHAY_THU.md. Tôi có Windows PowerShell và Ubuntu Server dự kiến 1 vCPU, 2 GB RAM, 20 GB SSD. Tôi đang SSH bằng root và key qua cổng ngoài 8686. Có Tailscale và nhiều bài lab cũ. duonghieuduc.id.vn đã dùng, shop chỉ dùng sneakerstore.duonghieuduc.id.vn. Các dịch vụ, DNS và cổng nội bộ thực nhận còn phải xác minh.

Lượt đầu chỉ hướng dẫn khảo sát chỉ đọc. Chia rõ việc ở Windows, phiên Ubuntu hiện tại, trang nhà cung cấp VPS và Cloudflare. Xác định console cứu hộ, CPU/RAM/đĩa, SSH 8686 và NAT, Tailscale SSH, Serve/Funnel, chủ cổng 80/443/3000/4000, firewall, Docker, volume, site, DNS và chứng chỉ cũ. Hướng dẫn tôi trích kết quả tối thiểu, che IP, tên máy, khóa và thông tin cá nhân. Chờ tôi gửi kết quả trước khi chỉ thay đổi hệ thống.

Sau khảo sát, lập bảng làm ngay, chờ người 1, chờ người 4, phối hợp người 5, 6 và 7. Với từng việc nêu điều kiện bắt đầu, rủi ro mất SSH hay ảnh hưởng lab, cách quay lui và bằng chứng cần chụp. Không tắt Tailscale, không chạy setup-vps.sh trên máy dùng chung, không tự đổi cổng SSH, khóa root, reset firewall hoặc ghi đè cấu hình đang có. Chỉ hướng dẫn bước hạn chế SSH sau khi đã xác minh sudo bằng key trong phiên khác và có cách cứu hộ. Chưa tạo .env.prod, chạy migration, sửa DNS hay bật CD ở giai đoạn này. Hãy bắt đầu bằng nhóm lệnh khảo sát đầu tiên.
```

Sau khi đã có tag và đủ điều kiện triển khai, dùng [prompt cho toàn bộ quá trình VPS](PROMPT_CHATGPT_WEB_2_3.txt). Gửi kết quả đã xác minh để ChatGPT tiếp tục đúng giai đoạn.
