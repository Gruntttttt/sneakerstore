# SneakerStore · Làm gì trước và bàn giao cho ai?

**Website** `https://sneakerstore.duonghieuduc.id.vn` · **SSH** 8686 · **Giữ nguyên** `duonghieuduc.id.vn`, các lab, Tailscale và dịch vụ đang chạy.

Đọc [báo cáo cập nhật phần 1 và lệnh tạo admin](PHAN_1_CONG_VIEC_CAN_SUA.md) để biết kết quả thực tế trước khi phân công.

**Bạn có thể làm ngay bước 1–3 trong [hướng dẫn VPS](HUONG_DAN_VPS_BAO_MAT_2_3.md) song song với phần 1.** Chỉ khảo sát ở lượt đầu, giữ nguyên phiên root. Chờ nhận đúng commit, kết quả test, cách tạo admin và hai image cùng tag trước khi tạo cấu hình phát hành và chạy migration.

## 1. Gửi gì vào ChatGPT Web?

**Nếu cần hiểu thay đổi, chạy thử hoặc làm việc độc lập**, gửi trước [hướng dẫn cấu hình và kiến trúc](ENV_KIEN_TRUC_VA_CHAY_THU.md) và dùng một trong hai prompt cuối tài liệu. Khi bắt đầu hướng dẫn triển khai đầy đủ, dùng các file sau.

1. Mở cuộc trò chuyện mới. Đính kèm bốn file `BAN_GIAO_SNEAKERSTORE.md`, `HUONG_DAN_VPS_BAO_MAT_2_3.md`, `PHAN_1_CONG_VIEC_CAN_SUA.md` và `DANH_MUC_FILE_VA_CHUC_NANG.md`. Dán nội dung [PROMPT_CHATGPT_WEB_2_3.txt](PROMPT_CHATGPT_WEB_2_3.txt) vào ô chat. Gói `docs/SneakerStore_ChatGPT_Web_2_3.zip` trên máy đã gom tài liệu và mã liên quan. Nếu giao diện không đọc được ZIP, giải nén rồi chọn bốn file trên. Gói này là ảnh chụp tại thời điểm bàn giao, không tự cập nhật theo Git. Một số giá trị thử trong workflow đã được che. Dùng mã trong Git để triển khai.
2. Ở lượt khảo sát, chỉ gửi phiên bản Ubuntu, CPU/RAM/đĩa còn trống, cổng SSH nhận thật, tên tiến trình giữ cổng, trạng thái firewall và việc có console cứu hộ hay không. Chỉ cần nói đích SSH có trùng IP Tailscale hay không. Che địa chỉ IP, tên thiết bị, email, token, cookie và dữ liệu cá nhân.
3. Ở lượt cần đối chiếu, gửi đúng file theo bảng. Nếu phần 1 hoặc 4 vừa sửa mã, gửi bản mới từ commit thực tế. Không tải cả repo.
4. Không gửi `.env.prod`, các file env thật, khóa SSH riêng, token DNS/GHCR, ảnh GitHub Secrets, database, bản backup hoặc output đầy đủ của `docker inspect`, `nginx -T` hay `docker compose config`. Dùng `config --quiet`, `config --services` và `config --images` sau khi đã có biến thật trên VPS.

| Khi làm đến | File nguồn có thể gửi sau khi rà bí mật |
|---|---|
| Bước 1–3, khảo sát SSH 8686 | `infra/scripts/setup-vps.sh` để đọc, `infra/fail2ban/jail.local`. Không chạy setup tổng trên VPS dùng chung |
| Bước 4–5, Docker và GHCR | `docker-compose.prod.yml`, `frontend/Dockerfile`, `backend/Dockerfile`, `.github/workflows/ci-cd.yml`, `infra/scripts/deploy.sh` |
| Bước 6–8, DNS và TLS | `infra/nginx/sneakerstore.conf`, `infra/nginx/snippets/`, mô tả proxy cũ và bản ghi sneakerstore đã che IP |
| Bước 9 và kiểm thử | `backend/src/app.ts`, `backend/src/lib/rate-limit.ts`, `backend/src/routes/health.ts`, `frontend/src/app/frontend-health/route.ts`, `frontend/src/lib/api.ts` |

## 2. Thứ tự thực hiện và điều kiện chuyển bước

| Mốc | Ai làm | Việc cần làm | Khi nào chuyển tiếp |
|---|---|---|---|
| A · Ngay hôm nay | Bạn + 1 + 4 | Chốt hostname, nhánh, người duyệt PR, đường SSH và thời gian bảo trì. Chưa cho CD chạy tự động vào máy thật | 1 biết tiêu chí bàn giao, 4 xác nhận chỉ build trước. Nếu đã lưu SSH secrets, phần 4 phải có cơ chế dừng deploy trước khi push main |
| B · Song song | Bạn | Khảo sát VPS, kiểm tra console, xác định Tailscale/NAT, cổng, reverse proxy, DNS, wildcard, tài nguyên, tên container và dữ liệu cũ | Có sơ đồ thực tế, xác nhận hostname chưa bị chiếm. Nếu trùng site hoặc dịch vụ, giải quyết trước |
| C · Song song | Bạn + người giữ VPS | Tạo user sudo bằng key, thử phiên mới trên 8686, kiểm tra sudo. Sau khi chuyển hết phụ thuộc root mới khóa root và mật khẩu. Rà firewall, Fail2ban và chính sách Tailscale. Chuẩn bị Docker, thư mục và quyền user CI | Vào lại bằng key, lab cũ chạy, có đường khôi phục. Chưa cần image hay mật khẩu DB |
| D · Bàn giao ứng dụng | 1 → bạn và 4 | Đối chiếu báo cáo kiểm thử phần 1. Chốt SHA, migration, admin, dữ liệu và test | Có commit đã push, đủ kết quả, không còn phụ thuộc mật khẩu mẫu hoặc URL local trong production |
| E · Phát hành image | 4 → bạn | Build từ SHA đã duyệt với GitHub Variable đúng URL. Push cả hai image lên GHCR, kiểm tra quyền pull và kiến trúc | Bạn nhận hai tên image, cùng tag đã tồn tại, link run và public key CI. Không nhận private key của CI |
| F · Triển khai nội bộ | Bạn + 4 + 6 | Sao lưu khi có dữ liệu. Tạo `/opt/sneakerstore/.env.prod` quyền 600, kiểm tra Compose, pull, đợi postgres healthy, migration, chạy backend và frontend. Chọn một người chạy lần đầu | Ba health trả 200, DB up, API sản phẩm truy vấn được. Phần 4 xác nhận tag tốt sau kiểm tra |
| G · Dữ liệu đầu tiên | 1 + bạn | Bạn chạy thủ tục tạo admin và nhập danh mục đã duyệt. Phần 1 kiểm tra quyền, dữ liệu và ảnh. Nếu cần giao diện HTTPS, chờ bước H mới đăng nhập | Không có mật khẩu demo, có sản phẩm và biến thể còn hàng |
| H · Công khai shop | Bạn | Cấp TLS cho subdomain, thêm site riêng vào proxy hiện hữu, kiểm tra origin, tạo bản ghi A tên sneakerstore với Proxied, HTTPS Full (strict), thử gia hạn | Mở từ mạng ngoài, HTTP chuyển HTTPS, website gốc và lab cũ vẫn hoạt động |
| I · Nghiệm thu | Bạn + 1 + 4 + 5 + 6 + 7 | Phần 1 thử mua hàng. Phần 4 thử release tiếp và rollback trên staging. Phần 5/7 sử dụng báo cáo đã chốt. Phần 6 thử restore tách biệt | Điền 14 dòng minh chứng trong hướng dẫn. Reboot chỉ khi các lab đồng ý và có console |

## 3. Việc còn lại của phần 1 khi phối hợp triển khai

Đã có lệnh tạo admin, kiểm tra tệp ảnh, xử lý IP, hoàn kho, kiểm tra biên nhận và tích hợp SMTP. Đọc [kết quả và bản đồ chức năng](PHAN_1_CONG_VIEC_CAN_SUA.md). Trước khi đưa lên GitHub, chốt commit với phần 4 và kiểm soát thời điểm deploy. Sau khi có HTTPS, cùng thử đăng nhập, tạo sản phẩm, upload ảnh, đặt và hủy đơn, kiểm tra quyền admin, email nếu nhóm cấu hình SMTP. Không gửi thông tin đăng nhập trong chat.

> Bạn phần 1 giúp mình xác nhận SHA, kiểm thử trên image mà phần 4 phát hành và thử lại qua HTTPS sau khi mình hoàn tất VPS. Tạo tài khoản bằng admin:create và nhập sản phẩm qua trang quản trị, không dùng seed demo trên VPS. Mình phụ trách env thật.

## 4. Bàn giao tiếp cho phần 4 và nghiệm thu

- Gửi **tên user triển khai**, host quản trị qua kênh riêng, port 8686 và fingerprint host đã đối chiếu qua console. Phần 4 tự lưu private key riêng và gửi bạn public key. Không dùng hostname Cloudflare của shop để SSH.
- Yêu cầu phần 4 kiểm tra `VPS_PORT=8686`, `NEXT_PUBLIC_APP_URL=https://sneakerstore.duonghieuduc.id.vn`, quyền đọc GHCR, điều kiện chặn CD trước lần chạy chính thức, pin host key và phương án runner vào mạng quản trị. Rà `--remove-orphans` và thao tác dọn image toàn máy trong deploy trước khi bật.
- Nếu workflow báo thành công nhưng bỏ qua SSH, xem log từng bước và xác minh version qua health. Không lấy trạng thái CI làm bằng chứng VPS đã cập nhật.
- Khi phát hiện lỗi web, kiểm tra từ trong ra ngoài theo thứ tự PostgreSQL → API nội bộ → Next.js → Nginx với hostname và chứng chỉ → Cloudflare → trình duyệt. Nếu cần quay lui, chỉ hoàn tác site, DNS và bản phát hành của SneakerStore. Đổi tag không phục hồi DB.

## 5. Bàn giao Phần 5 và Phần 7

Phần 5 **COMPLETED** với 6/6 yêu cầu chính thức. Phần 7 **IN_PROGRESS** với 3/6. Phiên VPS lúc 14:30 ngày 23/12 hoàn thành bốn stage danh mục, đạt 435/435 HTTP 2xx. Ledger Detail/Search 15:20 chưa có trong hồ sơ. [Báo cáo Phần 5](reports/PART5_MONITORING_REPORT.md) · [Báo cáo Phần 7](reports/PART7_PERFORMANCE_REPORT.md) · [Kế hoạch](PART7_PRODUCTION_TEST_PLAN.md)

### Lấy nhánh bàn giao

Từ một bản clone sạch của repository GitHub, chạy:

```bash
git fetch origin main feature/p5-p7-monitoring-performance
git switch --track origin/feature/p5-p7-monitoring-performance
git diff --stat origin/main...HEAD
```

Bản bàn giao tích hợp snapshot đã lọc từ `60b04ba` lên `main` tại `9a02cd7`. Lịch sử ở nhánh review được giữ tại máy làm việc. Địa chỉ quản trị, khóa và dữ liệu thô do nhóm giữ riêng.

### Thành phần và bằng chứng

| Phạm vi | Thành phần dùng để review |
|---|---|
| 5 · Monitoring | [Collector Shop/Nginx, dashboard, rule, verifier và bộ import Windows](../infra/zhost/monitoring/) · [Unit systemd](../infra/zhost/systemd/) · [Compose Uptime Kuma](../infra/uptime-kuma/compose.yml) |
| 7 · Performance Testing | [Workload k6, Safety Controller và test fixture](../loadtest/) · [Runner staging và kiểm tra hồi phục](../infra/perf-local/) · [Compose staging loopback](../docker-compose.perf-local.yml) |
| Bằng chứng | [Windows, collector, preflight và DEMO_SAFE](../artifacts/performance/evidence/windows-recovery-vps-2026-12-21.json) · [Trạng thái các lượt production đã đóng](../artifacts/performance/README.md#kho-ngoài-repository) · [CSV k6 local](../artifacts/performance/local/performance-results.csv) · [Biểu đồ benchmark](../artifacts/performance/local/evidence/local-benchmark.svg) |

### Vận hành và demo

- **Prometheus trên Windows.** Dùng job `linux-vps`, exporter port 9100 qua Tailscale và file cấu hình của máy monitoring. Mở `http://localhost:9090/targets` để kiểm tra target UP. Sao chép nhãn `instance` từ Targets vào biến `P5_NODE_EXPORTER_INSTANCE` của terminal trước khi dùng bộ import. Chạy truy vấn `up{job="linux-vps"}` và `node_textfile_scrape_error{job="linux-vps"}` để lập baseline.
- **Grafana.** Mở `http://localhost:3000`, dùng nguồn dữ liệu Prometheus tên `prometheus`. Xem Host Monitoring và Shop Telemetry. Chọn đúng exporter instance trên dashboard. Khi nhóm cần cài hoặc phục hồi, dùng thứ tự `check`, `stage`, `enable`, `verify` trong [runbook Windows](MONITORING_PERFORMANCE_GUIDE.md#phase-c--windows-powershell). `stage` tạo rule ở trạng thái paused, `enable` kiểm freshness trước khi bật, `verify` kiểm health và trạng thái scheduler. Nhập token tại prompt local. Các bộ thu Linux và timer chỉ được nhóm áp dụng trong đợt bảo trì riêng. [Runbook collector](MONITORING_PERFORMANCE_GUIDE.md#áp-dụng-collector-sau-phê-duyệt)
- **Uptime Kuma.** Trên máy Windows có Docker Desktop, dùng `docker compose -f infra/uptime-kuma/compose.yml up -d kuma` nếu cài mới. Với instance đã có, dùng đúng container và volume hiện tại. Mở `http://localhost:13001` để xem Website Public và Backend Health trong cấu hình được cấp. Buổi demo dùng màn hình sẵn có hoặc bằng chứng đã lưu.
- **k6 local.** Chạy `python3 -B loadtest/tests/local_k6.py` để thử Browse, Login, Cart và Checkout qua fixture loopback. Để tái lập staging Docker, làm theo [cách tạo cấu hình, migrate và seed](MONITORING_PERFORMANCE_GUIDE.md#3-docker-local-staging), rồi dùng [runner và profile k6](MONITORING_PERFORMANCE_GUIDE.md#4-chạy-kiểm-thử-trên-docker-local-staging) với gateway `127.0.0.1:18188` và dữ liệu synthetic. Tài khoản, đơn và giỏ hàng của profile ghi thuộc fixture local.
- **Trình bày.** Mở dashboard, Targets, rule và Kuma ở chế độ xem. Dùng CSV/SVG để trình bày benchmark rồi mở timeline DEMO_SAFE để giải thích 8/15 GET, trạng thái ABORTED và cooldown VERIFIED. [Kịch bản chi tiết](reports/PART7_PERFORMANCE_REPORT.md#kịch-bản-bảo-vệ-đồ-án--6-phút-30-giây)

### Tạo Pull Request và kiểm tra pipeline

1. Trên GitHub, chọn **Compare & pull request** với base `main` và compare `feature/p5-p7-monitoring-performance`. Đưa báo cáo, danh sách giới hạn và kết quả test local vào mô tả. Kiểm lại **Files changed** với `origin/main` mới nhất để phát hiện xung đột hoặc thay đổi mới của nhóm.
2. Mở **Checks** hoặc **Actions → SneakerStore CI/CD**. Theo dõi hai job **CI / Docker, lint, tests and smoke checks** và **Test deployment and automatic rollback in isolation**. CI build hai ứng dụng, chạy lint/typecheck, migrate và seed DB test, chạy test và smoke website/API trong Docker cô lập. Khi lỗi, xem log bước lỗi trước khi cập nhật nhánh.
3. `push` vào nhánh bàn giao nằm ngoài danh sách `main` và `feature/cicd`. Sự kiện `pull_request` vào `main` chạy kiểm tra, còn publish GHCR và deploy yêu cầu ref `refs/heads/main`. Nhóm có thể review workflow gốc và log trước khi quyết định tích hợp. [Workflow](../.github/workflows/ci-cd.yml) · [Runbook CI/CD](CI_CD_GITHUB_ACTIONS.md)
4. Trước khi merge, yêu cầu CI và review đạt, rồi để người phụ trách pipeline xác nhận trạng thái `DEPLOY_ENABLED`, bảo vệ environment `production`, điều kiện rollback và thời điểm được duyệt. Merge tạo push vào `main`, có thể publish và deploy khi các gate hiện tại cho phép. Việc phát hành do nhóm quyết định riêng. Dữ liệu production và các cửa sổ kiểm thử đã đóng được giữ làm hồ sơ.
