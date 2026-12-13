# Kiến trúc Hệ thống Cloud VPS & Kịch bản Demo Bật/Tắt (SneakerStore)

Tài liệu này tổng hợp đầy đủ kiến trúc tách biệt **Frontend / Backend**, hướng dẫn triển khai lên **VPS Linux (1 vCPU, 2 GB RAM, 20 GB SSD)** kèm **Cloudflare + SSL + Security + CI/CD + Backup + k6**, và **bộ câu lệnh demo bật/tắt** để trả lời giảng viên một cách tự tin, không bị lỗi.

---

## 1. Kiến trúc hệ thống (3-Tier tách biệt + Host Reverse Proxy)

Hệ thống được thiết kế theo mô hình **Hybrid Cloud** tối ưu tối đa cho VPS cấu hình hạn chế (`1 vCPU / 2 GB RAM / 20 GB SSD`):

1. **Tầng Edge (Cloudflare):** Quản lý DNS cho tên miền riêng, bật Proxy (đám mây cam) để **ẩn địa chỉ IP gốc của VPS**, lọc lưu lượng độc hại (WAF) và hỗ trợ chống DDoS tầng mạng/ứng dụng.
2. **Tầng Host Linux (Ubuntu):**
   - **UFW Firewall:** Mặc định chặn tất cả chiều vào (`deny incoming`), chỉ mở đúng 3 cổng: `22` (SSH), `80` (HTTP redirect), `443` (HTTPS).
   - **SSH Hardening + Fail2ban:** Tắt đăng nhập `root` trực tiếp và tắt mật khẩu SSH (dùng SSH Key), Fail2ban tự chặn IP brute-force SSH và IP vượt ngưỡng Rate Limit Nginx.
   - **Nginx Reverse Proxy + Certbot SSL/TLS:**
     - Định tuyến `/api/*` → `127.0.0.1:4000` (`backend`).
     - Định tuyến `/uploads/*` → thư mục ảnh bền vững `/var/www/sneakerstore/uploads/`.
     - Định tuyến `/` → `127.0.0.1:3000` (`frontend`).
     - Tự động chuyển hướng HTTP → HTTPS và tự động gia hạn chứng chỉ Let's Encrypt qua `certbot.timer`.
     - Áp dụng **Multi-tier Rate Limiting** (`auth_zone` 5 req/s, `api_zone` 20 req/s, `web_zone` 30 req/s + `limit_conn`), nén Gzip và micro-cache tài nguyên tĩnh.
3. **Tầng Container cô lập (Docker Compose — `docker-compose.prod.yml`):**
   - `frontend` (**Next.js 16 Standalone**, giới hạn `450 MB RAM`, chỉ lắng nghe `127.0.0.1:3000`): **không cài Prisma, không kết nối DB**. Có cơ chế timeout + màn hình dự phòng `BackendUnavailable` khi backend bị tắt.
   - `backend` (**Express.js + TypeScript + Prisma ORM**, giới hạn `350 MB RAM`, chỉ lắng nghe `127.0.0.1:4000`): toàn bộ REST API, xác thực Session DB + Argon2id, chống Race Condition tồn kho bằng Prisma Transaction, Health Check (`/api/health/live` & `/api/health`).
   - `postgres` (**PostgreSQL 17 Alpine**, giới hạn `400 MB RAM`, tuned trong `infra/postgres/postgresql.conf`): **không mở cổng `5432` ra host/Internet**, chỉ tồn tại trong mạng riêng `sneaker_internal`.

---

## 2. Chạy và Debug tách biệt trên máy Local

Mở file `bgiay.code-workspace` trong VS Code để thấy 2 workspace `backend` và `frontend` riêng biệt, hoặc chạy ở 2 cửa sổ terminal:

```bash
# 1. Cài dependencies cho cả 2 workspace
npm run install:all

# 2. Tạo file .env từ mẫu (backend/.env và frontend/.env nếu cần)
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env

# 3. Khởi động PostgreSQL (nếu dùng Docker)
docker compose up -d postgres

# 4. Migration + Seed dữ liệu mẫu
npm run db:generate
npm run db:migrate
npm run db:seed

# 5. Terminal 1 — Chạy riêng Backend API (port 4000)
npm run dev:backend

# 6. Terminal 2 — Chạy riêng Frontend Next.js (port 3000)
npm run dev:frontend
```

Kiểm tra nhanh từng dịch vụ độc lập:
- Backend Liveness: `http://localhost:4000/api/health/live`
- Backend Readiness + DB: `http://localhost:4000/api/health`
- Frontend Liveness: `http://localhost:3000/frontend-health`
- Website: `http://localhost:3000` (trang quản trị: `http://localhost:3000/admin`)

---

## 3. Hướng dẫn triển khai lên Cloud VPS (Ubuntu) & Cloudflare

### Bước 1: Trỏ DNS trên Cloudflare
1. Thêm tên miền vào Cloudflare, tạo bản ghi `A` cho `@` và `www` trỏ về IP công khai của VPS.
2. Ban đầu để trạng thái **DNS Only (đám mây xám)** trong 2 phút để Certbot cấp chứng chỉ Let's Encrypt lần đầu.
3. Sau khi cài xong SSL trên VPS, chuyển bản ghi `A` sang **Proxied (đám mây cam)** và chọn **SSL/TLS mode = Full (strict)** trên Cloudflare.
4. Bật **Always Use HTTPS**, bật **Bot Fight Mode** và biết vị trí nút **Under Attack Mode** để demo chống DDoS.

### Bước 2: Khởi tạo & bảo mật VPS lần đầu
SSH vào VPS bằng tài khoản non-root có sẵn SSH key (ví dụ `ubuntu`), clone repo vào `/opt/sneakerstore` và chạy bootstrap:

```bash
sudo mkdir -p /opt/sneakerstore
sudo chown "$USER:$USER" /opt/sneakerstore
git clone <URL_REPO_CUA_BAN> /opt/sneakerstore
cd /opt/sneakerstore

# Tạo tệp cấu hình production với mật khẩu & AUTH_SECRET mạnh
cp .env.prod.example .env.prod
nano .env.prod

# Cài đặt trọn bộ: 2GB Swap, Docker, Nginx, Certbot SSL, UFW, SSH hardening, Fail2ban, Logrotate, Cron Backup
sudo DOMAIN=yourdomain.com EMAIL=you@yourdomain.com ./infra/scripts/setup-vps.sh
```

### Bước 3: Thiết lập GitHub Actions CI/CD (Build trên Runner, Deploy qua SSH)
Vào **GitHub Repository → Settings → Secrets and variables → Actions** và khai báo:

| Tên Secret | Ý nghĩa |
| --- | --- |
| `VPS_HOST` | IP gốc của VPS (không dùng domain đã qua Cloudflare Proxy vì Cloudflare không proxy SSH cổng 22!) |
| `VPS_PORT` | Cổng SSH (mặc định `22`) |
| `VPS_USER` | Tên user SSH non-root trên VPS (ví dụ `ubuntu`) |
| `VPS_SSH_KEY` | Private SSH Key dùng để GitHub Actions SSH vào VPS |
| `GHCR_READ_TOKEN` | Personal Access Token có quyền `read:packages` (nếu repo là private) |

Và trong tab **Variables**:
- `NEXT_PUBLIC_APP_URL`: `https://yourdomain.com`

Quy trình trong `.github/workflows/ci-cd.yml`:
1. `ci-backend`: Bật PostgreSQL 17 service trên GitHub Runner → `lint` → `typecheck` → `prisma migrate deploy` → `seed` → `vitest run` → `build`.
2. `ci-frontend`: `lint` → `typecheck` → `next build` (standalone).
3. `build-and-push`: Chỉ chạy khi push vào `main` và CI xanh → build Docker image ngay trên GitHub Runner (VPS không tốn 1% CPU/RAM build!) và đẩy lên GHCR gắn tag theo commit SHA.
4. `deploy-vps`: SSH vào VPS chạy `infra/scripts/deploy.sh <SHA>` → pull image → chạy migration → restart container → chạy **Health Check 3 lớp** (`frontend-health`, `/api/health/live`, `/api/health` kiểm tra `SELECT 1` trên DB). Nếu fail → **tự động Rollback** về `.last_good_tag`.

---

## 4. Kịch bản Demo "Bật / Tắt" khi Thầy kiểm tra thực tế

Nhóm bạn có sẵn công cụ `./infra/scripts/toggle-demo.sh` trên VPS để xử lý gọn mọi yêu cầu kiểm tra của thầy:

### Kịch bản A — Kiểm tra kiến trúc tách biệt (Tắt riêng từng tầng)
1. **Thầy yêu cầu tắt Backend:**
   ```bash
   ./infra/scripts/toggle-demo.sh stop-backend
   ```
   - Mở trình duyệt vào `https://yourdomain.com` → **Website KHÔNG sập 502 trắng**, hiển thị giao diện thông báo thân thiện *"Dịch vụ Backend API đang tạm ngưng — Frontend vẫn hoạt động độc lập"*.
   - Kiểm tra `curl -i https://yourdomain.com/frontend-health` → vẫn trả **`200 OK`**.
   - Kiểm tra `curl -i https://yourdomain.com/api/health` → trả JSON **`503`**.
   - Bật lại: `./infra/scripts/toggle-demo.sh start-backend` → F5 trình duyệt, web hoạt động lại ngay.

2. **Thầy yêu cầu tắt Frontend:**
   ```bash
   ./infra/scripts/toggle-demo.sh stop-frontend
   ```
   - Kiểm tra `curl https://yourdomain.com/api/health` và `curl https://yourdomain.com/api/products?limit=2` → **Backend API vẫn trả `200 OK` JSON bình thường**, chứng minh Backend tách rời hoàn toàn khỏi Frontend!
   - Bật lại: `./infra/scripts/toggle-demo.sh start-frontend`.

3. **Thầy yêu cầu tắt Database (PostgreSQL):**
   ```bash
   ./infra/scripts/toggle-demo.sh stop-db
   ```
   - `curl -i https://yourdomain.com/api/health/live` → **`200 OK`** (tiến trình API vẫn sống).
   - `curl -i https://yourdomain.com/api/health` → **`503 Service Unavailable`** kèm `"database":"down"` (chứng minh Health Check có truy vấn thật tới DB!).
   - Bật lại: `./infra/scripts/toggle-demo.sh start-db` → gọi lại `/api/health` trả `200 OK` (`"database":"up"`) mà không cần restart Backend.

### Kịch bản B — Tự khởi động lại khi sự cố / Reboot VPS
- Giết đột ngột container: `docker kill sneakerstore-backend` → sau vài giây chạy `docker ps`, thấy Docker tự khởi động lại (`restart: unless-stopped`).
- Hoặc `sudo reboot` VPS → sau ~30 giây truy cập lại `https://yourdomain.com`, toàn bộ `nginx`, `docker`, `postgres`, `backend`, `frontend`, `fail2ban`, `ufw` tự lên đầy đủ.

### Kịch bản C — Bật/Tắt Chống DDoS, Rate Limiting & Bảo mật mạng
1. **Kiểm tra che IP gốc & cô lập port:**
   - Từ máy cá nhân chạy `nslookup yourdomain.com` → ra IP của **Cloudflare** (không lộ IP VPS).
   - Thử kết nối trực tiếp `nc -zv <IP_VPS> 5432` hoặc `3000` hoặc `4000` → bị **UFW chặn** (`timeout`).
   - Trên VPS chạy `sudo ufw status verbose` và `sudo fail2ban-client status sshd`.
2. **Kiểm tra Rate Limiting (chống spam / DDoS Layer 7):**
   - Đảm bảo đang bật: `./infra/scripts/toggle-demo.sh rate-limit on`
   - Từ máy cá nhân bắn 60 req/s bằng `k6`:
     ```bash
     k6 run -e BASE_URL=https://yourdomain.com loadtest/rate-limit-test.js
     ```
   - Kết quả: hệ thống chủ động trả **`429 Too Many Requests`**, VPS không bị treo CPU/RAM (`./infra/scripts/monitor.sh` để thầy xem live CPU/RAM và bộ đếm `429` trong log Nginx!).

### Kịch bản D — Kiểm thử CI/CD (Thành công / Lỗi Test / Deploy lỗi tự Rollback)
1. **Trường hợp lỗi kiểm thử:** Cố tình làm sai 1 assertion trong `backend/src/__tests__/core.test.ts` → push → GitHub Actions dừng ở bước `ci-backend`, **không chạy `deploy-vps`**.
2. **Trường hợp deploy lỗi Health Check → Auto Rollback:**
   - Trên VPS tạm bật `SIMULATE_UNHEALTHY=true` trong `.env.prod` rồi chạy `./infra/scripts/deploy.sh <new-tag>` (hoặc push bản lỗi `/api/health`).
   - Quan sát log deploy: Health Check fail sau 15 lần thử → `deploy.sh` tự động in `INITIATING AUTOMATIC ROLLBACK`, khôi phục về `.last_good_tag`! *(Nhớ đặt lại `SIMULATE_UNHEALTHY=false` trước khi rollback hoặc test bằng image thật.)*

### Kịch bản E — Kiểm thử Sao lưu & Khôi phục dữ liệu (Backup & Restore)
```bash
# 1. Chạy backup ngay lập tức (Cron chạy tự động 02:30 hằng ngày)
./infra/scripts/backup-db.sh

# 2. Xem danh sách file backup & kích thước
ls -lh /var/backups/sneakerstore/db/

# 3. Giả lập sự cố: xóa toàn bộ bảng banners (hoặc 1 sản phẩm demo)
docker exec sneakerstore-postgres psql -U sneaker_prod -d sneakerstore -c "DELETE FROM banners;"

# 4. Chạy khôi phục từ bản backup vừa tạo
./infra/scripts/restore-db.sh /var/backups/sneakerstore/db/sneakerstore_<TIMESTAMP>.sql.gz --yes
```
Mở lại trang chủ → toàn bộ banner/dữ liệu khôi phục nguyên vẹn!

### Kịch bản F — Đo hiệu năng k6 Trước & Sau tối ưu cấu hình máy chủ
1. **Đo TRƯỚC tối ưu** (tắt Gzip/Cache và tạm tắt Rate Limit để đo trần hiệu năng thô):
   ```bash
   ./infra/scripts/toggle-demo.sh perf-cache off
   ./infra/scripts/toggle-demo.sh rate-limit off
   ```
   Từ máy cá nhân chạy:
   ```bash
   k6 run -e BASE_URL=https://yourdomain.com loadtest/browse-and-search.js
   k6 run -e BASE_URL=https://yourdomain.com loadtest/stress-test.js
   ```
   Ghi lại `http_req_duration (avg, p95)`, `http_reqs (RPS)`, `data_received`, CPU/RAM từ `./infra/scripts/monitor.sh`.
2. **Bật tối ưu trở lại & đo SAU tối ưu:**
   ```bash
   ./infra/scripts/toggle-demo.sh perf-cache on
   ```
   Chạy lại đúng 2 lệnh `k6` trên để so sánh mức giảm băng thông (`data_received` nhờ Gzip + cache ảnh), giảm `p95 latency` và giảm tải CPU.
3. **Bật lại Rate Limit ngay sau khi đo xong:**
   ```bash
   ./infra/scripts/toggle-demo.sh rate-limit on
   ```
