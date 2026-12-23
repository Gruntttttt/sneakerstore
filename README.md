# SneakerStore — Cloud-Ready Separated E-Commerce Platform

**SneakerStore** là nền tảng thương mại điện tử bán giày sneaker và thể thao được tách biệt hoàn toàn thành 2 workspace độc lập (**Backend REST API** và **Frontend Next.js Standalone**), tối ưu để triển khai trên **Cloud VPS (1 vCPU, 2 GB RAM, 20 GB SSD)** kèm **Nginx Reverse Proxy, Cloudflare, Bảo mật Linux, CI/CD tự động có Health Check & Rollback, Backup/Restore và Load Testing k6**.

> Triển khai trên VPS dùng chung qua SSH 8686 cho `sneakerstore.duonghieuduc.id.vn`. Bắt đầu với [phân công và bàn giao](docs/BAN_GIAO_SNEAKERSTORE.md), [quy trình phần 2 và 3](docs/HUONG_DAN_VPS_BAO_MAT_2_3.md) và [prompt ChatGPT Web](docs/PROMPT_CHATGPT_WEB_2_3.txt). Xem [kịch bản demo](docs/CLOUD_DEPLOYMENT_AND_DEMO.md) cho môi trường thử riêng.

> Xem [kết quả kiểm thử phần 1 và các commit](docs/PHAN_1_CONG_VIEC_CAN_SUA.md) và [danh mục 36 trang, 68 thao tác API và tệp nguồn](docs/DANH_MUC_FILE_VA_CHUC_NANG.md) trước khi nhận bản triển khai.

> Bản bàn giao phần 2 và 3 (tối ưu tài nguyên và ảnh, sửa lỗi 503, bảo mật, nghiệm thu 14 yêu cầu): [BAN_GIAO_RELEASE_P2_P3.md](docs/p5/BAN_GIAO_RELEASE_P2_P3.md), [NGHIEM_THU_PHAN2_PHAN3.md](docs/p5/NGHIEM_THU_PHAN2_PHAN3.md), [TOI_UU_ANH_VA_HIEU_NANG_WEB.md](docs/p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md).

> Hướng dẫn Phần 5 và Phần 7: [Monitoring và Performance Testing](docs/MONITORING_PERFORMANCE_GUIDE.md).

> Hồ sơ chính thức gồm [Phần 5 Monitoring](docs/reports/PART5_MONITORING_REPORT.md), [Phần 7 Performance Testing](docs/reports/PART7_PERFORMANCE_REPORT.md), [CSV local](artifacts/performance/local/performance-results.csv) và [CSV VPS](artifacts/performance/production/performance-results.csv).

## 1. Cấu trúc Workspace

- [`backend/`](backend/) — **Express.js + TypeScript + Prisma ORM + PostgreSQL 17** (port `4000`): Toàn bộ REST API (`/api/*`), xác thực Session DB + Argon2id, chống Race Condition tồn kho bằng Prisma Transaction, upload ảnh, Health Checks (`/api/health/live`, `/api/health`) và Vitest unit/integration tests.
- [`frontend/`](frontend/) — **Next.js 16 (`output: "standalone"`) + React 19 + Tailwind CSS v4 + Zustand + Recharts** (port `3000`): Giao diện khách hàng & Admin Dashboard, **không cài Prisma / không kết nối trực tiếp DB**, hỗ trợ hiển thị fallback thân thiện khi Backend tạm ngưng và `/frontend-health`.
- [`infra/`](infra/) — Cấu hình **Nginx Reverse Proxy** (có công tắc bật/tắt Rate Limit & Gzip/Cache), tối ưu **PostgreSQL** cho VPS 2 GB RAM, **Fail2ban**, **Logrotate** và các script vận hành VPS (`setup-vps.sh`, `deploy.sh`, `backup-db.sh`, `restore-db.sh`, `toggle-demo.sh`, `monitor.sh`).
- [`loadtest/`](loadtest/) — 4 kịch bản kiểm thử tải & Rate Limit bằng **k6**.
- [`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml) — GitHub Actions chạy Docker CI và diễn tập rollback. Trên `main`, workflow phát hành ba image lên GHCR sau khi kiểm tra đạt. Để bật SSH deploy, xem [hướng dẫn quyền GHCR, GitHub Secrets và VPS](docs/CI_CD_GITHUB_ACTIONS.md).

## 2. Chạy trên máy sau khi clone

Đọc [cấu hình thật, sơ đồ kiến trúc, lệnh kiểm thử và việc độc lập của phần 2–3](docs/ENV_KIEN_TRUC_VA_CHAY_THU.md). Trên máy đã thiết lập, dùng `npm run env:local` để kiểm tra file và chạy lại dịch vụ theo hướng dẫn.

Cài Git, Node.js 24 và Docker Desktop. Nếu repo GitHub ở chế độ riêng tư, tài khoản dùng để clone cần có quyền truy cập. Sau khi clone, mở Docker Desktop, đợi Docker Engine khởi động rồi chạy từ thư mục gốc của repo:

```bash
npm run setup:local
```

Lệnh này tạo cấu hình local với bí mật ngẫu nhiên cho máy mới, khởi động PostgreSQL, cài thư viện trong từng workspace bằng `npm install --no-save`, chạy migration và nạp **24 mẫu giày có ảnh, màu, size và tồn kho** cùng tài khoản demo vào cơ sở dữ liệu mới. Khi chạy lại, lệnh giữ nguyên các file cấu hình hiện có và bỏ qua bước nạp mẫu nếu cơ sở dữ liệu đã có dữ liệu cửa hàng.

Nếu dùng PostgreSQL cài sẵn, tạo `backend/.env` với `DATABASE_URL` của DB local riêng đã có. Chạy `npm run setup:local -- --skip-docker`. Không dùng database đang bán hàng. Trên PowerShell, có thể dùng `npm.cmd` thay cho `npm`.

Sau khi thiết lập xong, mở `bgiay.code-workspace` trong VS Code hoặc chạy ở hai terminal tại thư mục gốc của repo:

```bash
# Terminal 1: Backend API (http://localhost:4000)
npm run dev:backend

# Terminal 2: Frontend Storefront & Admin (http://localhost:3000)
npm run dev:frontend
```

Mở [cửa hàng](http://localhost:3000/products) để xem các sản phẩm. Đăng nhập bằng tài khoản admin mẫu bên dưới rồi vào [Quản lý sản phẩm](http://localhost:3000/admin/products) để thêm giày.

### Lưu ý về dữ liệu và cấu hình

- Mỗi máy có cơ sở dữ liệu riêng sau khi clone. GitHub lưu mã nguồn, migration, dữ liệu seed và ảnh mẫu đi kèm repo. Muốn chuyển sản phẩm đã thêm, tài khoản hoặc đơn hàng từ máy khác, hãy sao lưu và khôi phục PostgreSQL. Với ảnh tải lên khi chạy local, sao chép thêm thư mục `backend/uploads/`.
- Khi dùng Docker, PostgreSQL lưu dữ liệu trong volume `sneakerstore_pgdata` của dự án Compose. Dùng `docker compose stop postgres` để dừng và `docker compose up -d --wait postgres` để chạy lại. Tránh dùng `docker compose down -v` khi còn cần dữ liệu vì tùy chọn `-v` xóa các volume của dự án.
- Ưu tiên `npm run setup:local` khi thiết lập máy mới. Lệnh `npm run db:seed` chạy riêng có thể cập nhật thông tin, ảnh và tồn kho của sản phẩm trùng đường dẫn với mẫu, đồng thời tạo lại banner demo.
- Không đưa cấu hình thật hoặc bản sao lưu lên GitHub. Các tài khoản demo bên dưới chỉ dùng cho môi trường local.

### Xử lý lỗi thường gặp

| Hiện tượng | Cách xử lý |
| --- | --- |
| PowerShell báo chặn `npm.ps1` | Dùng `npm.cmd`, ví dụ `npm.cmd run setup:local`. |
| Docker báo lỗi `dockerDesktopLinuxEngine` | Mở Docker Desktop, đợi Engine khởi động rồi thử lại. Xem trạng thái PostgreSQL bằng `docker compose ps postgres`. |
| Cổng `5432` đã được sử dụng | Nếu đang dùng PostgreSQL cài sẵn, cấu hình `DATABASE_URL` và dùng `--skip-docker` như hướng dẫn trên. Nếu dùng Docker, kiểm tra dịch vụ đang chiếm cổng trước khi chạy lại. |
| Cửa hàng báo mất kết nối đến backend | Kiểm tra backend đang chạy ở cổng `4000` và mở [API health check](http://localhost:4000/api/health). Nếu PostgreSQL chưa chạy, khởi động lại PostgreSQL trước. |
| Cửa hàng kết nối được nhưng danh sách giày trống | Kiểm tra `DATABASE_URL` và đầu ra của `setup:local`. Lần chạy đầu trên cơ sở dữ liệu trống sẽ nạp mẫu. Với cơ sở dữ liệu đã có dữ liệu, có thể thêm giày từ trang quản trị. |

## 3. Tài khoản thử nghiệm (Demo Seed)

| Vai trò | Email | Mật khẩu |
| --- | --- | --- |
| **Admin** | `admin@sneakerstore.vn` (đổi bằng `SEED_ADMIN_EMAIL`) | giá trị `SEED_ADMIN_PASSWORD` |
| **Customer** | `customer@sneakerstore.vn` | giá trị `SEED_CUSTOMER_PASSWORD` |

Mã nguồn không chứa mật khẩu. Đặt hai biến trên trong môi trường (hoặc `backend/.env`, không commit) trước khi chạy seed. Nếu không đặt, seed tự sinh mật khẩu và in **một lần** ra màn hình lúc nạp dữ liệu mẫu; hãy lưu lại. Mật khẩu phải có ít nhất 8 ký tự, gồm chữ hoa, chữ thường và số. Seed demo không chạy khi `NODE_ENV=production`; production tạo quản trị viên bằng `npm run admin:create`.

Script `scripts/qa-e2e.mjs` đọc `QA_ADMIN_PASSWORD`, `QA_CUSTOMER_PASSWORD` (và `QA_ADMIN_EMAIL` nếu đổi email) từ môi trường. Kịch bản k6 `loadtest/auth-and-checkout.js` cần `-e DEMO_PASSWORD=...`.

## 4. Lệnh kiểm tra chất lượng toàn dự án

```bash
npm run typecheck   # TypeScript check cả backend & frontend
npm run lint        # ESLint cả backend & frontend
npm test            # Vitest unit + API/DB integration tests (backend)
npm run build       # Build production cả backend & frontend standalone
```

## 5. Bàn giao Phần 5 và Phần 7

**Phần 5 COMPLETED với 6/6 yêu cầu chính thức. Phần 7 IN_PROGRESS với 3/6, còn REQ-7.2, REQ-7.4 và REQ-7.6 một phần.** Xem ma trận riêng trong hai báo cáo. [Kế hoạch production](docs/PART7_PRODUCTION_TEST_PLAN.md)

Nhánh bàn giao `feature/p5-p7-monitoring-performance` tích hợp kết quả review tại `60b04ba`. VPS Linux xuất Node Exporter qua Tailscale với địa chỉ do nhóm vận hành cấp. Prometheus `:9090`, Grafana `:3000` và Uptime Kuma Docker `:13001` chạy trên Windows. Prometheus dùng job `linux-vps`.

| Hạng mục | Sau reset |
|---|---|
| Host monitoring | Nhóm xác nhận CPU/RAM/Disk/Network, bốn rule CPU/RAM/Disk/Node Exporter Down và Grafana Telegram Firing/Resolved. Đọc trực tiếp exporter thấy phiên bản 1.7.0 và scrape error bằng 0. |
| Uptime Kuma | Nhóm xác nhận hai monitor HTTP 200 và Telegram Test. Diễn tập DOWN/UP thật nằm ngoài phạm vi nghiệm thu đợt này. |
| Shop/Nginx | Hai collector đạt ba chu kỳ trên VPS. Dashboard và tám rule chuyên biệt qua Windows Stage/Enable/Verify. Audit 15:58 ghi 12/12 rule có health OK. Hai rule Nginx 5xx và P95 còn thiếu quan sát để thử vòng đời cảnh báo thật. |
| Audit và P7 | Preflight tích hợp từ WSL đạt trên 9a02cd7. Lượt 19:57 **ABORTED / PARTIAL** sau 8/15 GET do telemetry, cooldown VERIFIED. Lượt 22:45 trên 9a02cd7 đạt **PASS_RUNTIME**, 15/15 HTTP 2xx, 1 VU và 1 req/s, P95 122,26 ms, cooldown VERIFIED. Phiên 14:30 ngày 23/12 hoàn thành Smoke, Baseline, Low và Controlled với 435/435 HTTP 2xx và cooldown VERIFIED. Mốc cao nhất là 4 req/s trong 45 giây qua Origin. Login một lượt đã PASS_RUNTIME. Detail/Search 15:20 chờ ledger, còn checkout và thử ngưỡng 429 trên release hiện hành chưa có bằng chứng. |

Gói Windows hỗ trợ cài lại qua stage paused, kiểm PromQL qua datasource Grafana rồi mới enable. Lần nghiệm thu 22/12 đã xong, chỉ dùng quy trình import khi cần khôi phục lại. Cách vận hành và rollback theo [bàn giao tích hợp Windows](docs/MONITORING_PERFORMANCE_GUIDE.md#9-bàn-giao-tích-hợp-windows-cuối-đợt).

Đợt recovery lấy phần đo P50, ý tưởng lập manifest Smoke riêng và Compose Kuma từ các thay đổi chưa commit của source cũ, rồi điều chỉnh cấu hình cho Windows. Các thay đổi CD, bảo mật VPS, fixture backup Phần 6 và ma trận nghiệm thu toàn dự án của source cũ thuộc phạm vi riêng. Các số đo và thông báo của VPS trước reset được giữ trong mục bằng chứng lịch sử. [Hướng dẫn Monitoring và Performance](docs/MONITORING_PERFORMANCE_GUIDE.md)

Bước tiếp theo là nghiệm thu sao lưu và khôi phục **Phần 6** trên môi trường cô lập, song song với phối hợp tích hợp và nghiệm thu Phần 1/4. [Roadmap bàn giao](docs/BAN_GIAO_SNEAKERSTORE.md#5-bàn-giao-phần-5-và-phần-7)
