# Tối ưu tài nguyên và tốc độ tải ảnh SneakerStore trên VPS Zhost

**Ngày 16/12/2026.** Đã triển khai thật Window A (healthcheck và Nginx) lúc 02:52–02:53 UTC, kết quả thành công, mọi lab bình thường. Window B (ảnh WebP) mới đẩy image lên GHCR, **chưa triển khai**, chờ người phụ trách và người 1 duyệt.

| Hạng mục | Kết quả đã kiểm chứng |
|---|---|
| CPU toàn bộ shop | **3,667% → 2,067% của 1 vCPU (−43,6%)**, đo cgroup trên VPS, hai cửa sổ không có tải đo của nhóm |
| CPU dành cho healthcheck | **95,4 → 47,9 giây CPU mỗi giờ (−49,8%)** |
| PostgreSQL / Nginx | CPU −60,4% / −48,8%. Nginx vẫn bị giới hạn CPU ở 27% chu kỳ hoạt động, do chính tiến trình healthcheck (mục 4.3) |
| RAM | Không giảm trần, không có OOM. Anon của shop 172,7 MiB sau Window A. Chưa kết luận RAM giảm vì container vừa khởi động lại |
| Lab | 13 lần kiểm tra bằng `lab-check.sh`, **0 lỗi**: 1 trước, 12 sau (1 ngay sau deploy, 10 trong 10 phút theo dõi, 1 lúc 03:45 UTC), cộng 2 lần do `apply-perf.sh` tự chạy trước và sau deploy. HAProxy, Apache2, MySQL, Grafana, Uptime Kuma, Prometheus, tunnel lab5 không bị chạm tới |
| Ảnh (ước tính Window B, cục bộ) | Dung lượng ảnh mỗi trang −56% đến −89%. **LCP di động 4G trang chủ 8.312 → 2.524 ms (−69,6%)** trên cùng dữ liệu và mạng giả lập. Số production chỉ có sau khi triển khai |
| Chất lượng ảnh | WebP q86, SSIM trung bình 0,986, thấp nhất 0,966 so với JPEG gốc cùng độ rộng. Ảnh chụp toàn trang cũ/mới: cùng kích thước, ≤ 0,28% điểm ảnh lệch quá 32/255 |
| CLS /products (máy tính, lạnh) | Production đang ở 0,385, mức kém. Bản sửa nằm trong Window B |

## 1. Phạm vi và ràng buộc đã giữ

- Không đụng Lab5, Lab6 và các dịch vụ khác. Không restart Docker Engine, không reboot, không xóa volume, không prune.
- Không tắt hay hạ Resource Guard và ngưỡng preflight. Mọi thay đổi đi qua `deploy.sh` với cổng tài nguyên giữ nguyên.
- Giữ nguyên image backend `f85e4e35…`, gồm bản sửa Sharp tương thích x86-64-v1 và hàng đợi upload chống OOM. Biến môi trường backend không đổi.
- Không build image trên VPS, không stress test. Image frontend build trên máy Windows, đẩy một tag riêng lên GHCR, **không đổi tag `latest`**, không sửa CI/CD của người 4, không merge `main`.
- Không cache dữ liệu cá nhân. HTML vẫn là `private, no-store`, Cloudflare báo `DYNAMIC`. API giỏ hàng, đăng nhập, quản trị giữ nguyên. Chỉ thêm cache cho file ảnh WebP có hash trong tên.
- Truy cập VPS bằng SSH qua Tailscale với key của `ssadmin`. Key được người phụ trách nạp vào ssh-agent, Claude không biết passphrase. Fingerprint host key đã đối chiếu trong MobaXterm. Lệnh cần sudo do người phụ trách chạy trong MobaXterm.

## 2. Hiện trạng trước tối ưu, đo ngày 16/12 lúc 02:19–02:25 UTC

| Thành phần | Số đo |
|---|---|
| RAM | Tổng 1.968 MiB, MemAvailable 979–984 MiB, swap `/swapfile-lab6` 567/2.047 MiB |
| Đĩa | Trống 5.539 MiB (71% đã dùng), inode 11% |
| Áp lực | PSI CPU some avg300 ≈ 10,8%, memory 0, I/O ≈ 0,07%. `oom_kill` của host 0 |
| Slice shop | 304,7 MiB / trần 624 MiB, đỉnh 452 MiB. CPUQuota 85% |
| Container shop (`docker stats`) | frontend 102/160, backend 74,6/224, postgres 45,9/144, gateway 6,1/32, cloudflared 16,8/64 MiB |
| Container lab6 | grafana 151/256, uptime-kuma 120/256, prometheus 49/256, node-exporter 15,6/64, nginx 0,4/32 MiB |
| Resource Guard | Timer 20 s, các lần chạy kết thúc `SUCCESS`, không có latch dừng shop |
| Dữ liệu | 24 sản phẩm, 72 ảnh sản phẩm đều dưới `/images/shoes/`, 178 biến thể, 6 banner. Volume uploads trống. CSDL 9,35 MB, tỉ lệ đọc từ cache 99,79% |
| Bản phát hành | `APP_VERSION=6a38cdb`. Mọi file cấu hình trên host trùng byte với Git `6a38cdb`, trừ `cloudflared/config.yml` riêng của host. **Chưa có `release.prev.env`** |
| Lưu lượng 12 giờ | 3.301 request, 17 phản hồi 503. Chưa xác định thời điểm của 17 lỗi 503 |

**Phát hiện chính về CPU.** So CPU của cgroup với CPU của các tiến trình dịch vụ chạy lâu trong 10,9 giờ: **74% CPU của shop nằm ở tiến trình ngắn**. Guard và watchdog không `exec` vào container, nên phần này là healthcheck. Mỗi lần kiểm tra là một `docker exec`, tốn khoảng 85–95 ms CPU trên CPU của VPS. Nginx tự dùng 7 giây nhưng cgroup của nó tốn 235 giây. PostgreSQL chạy `sh → gosu → pg_isready` mỗi 10 giây. Mỗi lần kiểm tra vượt quota 40–60 ms/100 ms nên Nginx bị giới hạn CPU ở 31,8% chu kỳ hoạt động, PostgreSQL 15,9%.

RAM của shop đã gọn. Trần mỗi container chỉ là lưới an toàn. Hạ trần không giải phóng thêm RAM, chỉ làm tăng nguy cơ OOM, nên không làm.

## 3. Phương pháp đo

**Web.** Script `infra/zhost/perf/web/measure.mjs` dùng Chrome 159 headless trên máy Windows của người phụ trách, đo website public thật.

- Hai cấu hình. *desktop*: 1366×768, mạng thật, không giới hạn. *mobile4g*: 412×823, DPR 2,625, mạng giả lập 1,6 Mbps, RTT 150 ms, CPU chậm 4 lần, giống mức "4G chậm" của Lighthouse.
- Ba trang: `/`, `/products`, `/products/nike-air-velocity-1`. Mỗi ô 5 lượt. Mỗi lượt mở hồ sơ trình duyệt mới để có cache lạnh, rồi tải lại trong cùng hồ sơ để có cache nóng. Nghỉ 1,5 giây giữa các lượt.
- Báo trung vị kèm min–max. TTFB, FCP, LCP, CLS lấy từ Navigation Timing và PerformanceObserver. Thời gian và dung lượng từng ảnh lấy từ Resource Timing. Trạng thái cache Cloudflare lấy từ header `cf-cache-status`.
- "Cache lạnh" là cache **trình duyệt**. Ảnh đã `HIT` ở biên Cloudflare trong mọi lần đo. Muốn đo biên lạnh phải purge zone dùng chung với lab, nên không làm.

**Sai số đã phát hiện và sửa.** Bản đầu đọc LCP sau khi script tự cuộn hết trang. Cuộn bằng lệnh không tính là thao tác người dùng, nên Chrome tiếp tục nâng ảnh lazy ở cuối trang lên làm LCP. Trang chi tiết di động bị ghi 6,5 giây thay vì 1,5 giây. Từ bộ đo `beforeB`, LCP và CLS được đọc **trước** khi cuộn. Giá trị sau khi cuộn lưu riêng trong `lcpAfterScroll` và `clsAfterScroll`. Bộ `before` và `afterA` dùng cách cũ, chỉ dùng để so với nhau.

**VPS.** `cg-snapshot.sh` đọc `cpu.stat` và `memory.*` của từng cgroup. `cg-rate.sh` chia hiệu của hai snapshot cho thời gian. Cửa sổ trước dài 1.132 giây, cửa sổ sau dài 1.947 giây, cả hai không có tải đo của nhóm. `lab-check.sh` chỉ đọc, không cần sudo.

## 4. Window A: healthcheck rẻ hơn và cache WebP (đã triển khai)

### 4.1 Thay đổi

Commit `603b7de` và `92a282f` trên nhánh `feat/zhost-p5-perf`.

| File | Thay đổi |
|---|---|
| `docker-compose.prod.yml` | Healthcheck của postgres, backend, frontend và gateway chuyển sang dạng exec, bỏ `/bin/sh` và `gosu`. `interval` 10–15 s → 30 s, `retries` 3. `start_interval: 3s` giữ kiểm tra nhanh trong lúc khởi động nên `deploy.sh --wait` vẫn nhanh. Lỗi kéo dài bị phát hiện sau 3 × 30 s, sau đó watchdog chu kỳ 2 phút khởi động lại |
| `infra/nginx/shop/locations.conf` | Thêm `location ^~ /images/_v/` cho ảnh WebP có hash: `public, max-age=31536000, immutable`, chỉ cache phản hồi 200 |

Đã kiểm tra trước trên máy local với đúng digest image.

- `nginx -t` đạt. `docker compose config` hợp lệ.
- `pg_isready` dạng exec trả mã 0 khi container giữ `cap_drop ALL` cùng các `cap_add` của production và `no-new-privileges`. Healthcheck chuyển `healthy` sau khoảng 6 giây.
- CPU mỗi lần kiểm tra trên máy local: cũ 20,6 ms, mới 17,4 ms, riêng `docker exec true` đã 16,0 ms. Phần lớn chi phí nằm ở bản thân `exec`, nên lợi ích chủ yếu đến từ giãn chu kỳ.
- Script `apply-perf.sh` và `rollback-perf.sh` được thử bằng stub trong container Linux với 7 kịch bản, tất cả đạt.

### 4.2 Cách triển khai

Người phụ trách chạy `sudo bash ~/ss-perf/pkg/apply-perf.sh` trong MobaXterm. Script lần lượt làm các bước sau.

1. Kiểm tra lab.
2. Kiểm tra checksum gói.
3. Đối chiếu file trên host với `6a38cdb`.
4. Sao lưu cấu hình và `release.env` vào `/var/backups/sneakerstore-perf/<UTC>`.
5. Cài file mới, chạy `nginx -t` trong gateway.
6. Gọi `deploy.sh` với **cùng digest, không pull**. Bước này gồm preflight, sao lưu CSDL, tạo lại container, verify và rollback tự động nếu lỗi.
7. Kiểm tra lab lần nữa.

Kết quả: trạng thái 0, `LABS_OK`. Postgres, backend, frontend và gateway được tạo lại lúc 02:52:49–02:53:08 UTC. Cloudflared không bị chạm tới.

### 4.3 Kết quả trên VPS

| Container | CPU trước | CPU sau Window A | Thay đổi | Giới hạn CPU, % chu kỳ hoạt động, trước → sau |
|---|---:|---:|---:|---:|
| Toàn bộ slice shop | 3,667% | 2,067% | **−43,6%** | — |
| postgres | 1,198% | 0,474% | −60,4% | 15,9% → 12,5% |
| gateway | 0,631% | 0,323% | −48,8% | 31,8% → 27,1% |
| frontend | 0,692% | 0,412% | −40,5% | 0,2% → 5,0% |
| backend | 0,634% | 0,405% | −36,1% | 0,0% → 5,7% |
| cloudflared, không đổi, dùng làm đối chứng | 0,511% | 0,454% | −11,2% | 0% → 0% |

Biểu đồ: `charts/A-cpu.png` (CPU theo container) và `charts/A-probe.png` (CPU healthcheck) trong thư mục bằng chứng.

| CPU healthcheck (giây CPU mỗi giờ) | Trước, 10,9 h | Sau, 0,7 h |
|---|---:|---:|
| postgres | 33,7 | 11,7 |
| backend | 21,3 | 12,8 |
| gateway | 20,9 | 11,0 |
| frontend | 19,5 | 12,4 |
| **Tổng** | **95,4 (2,65% của 1 vCPU)** | **47,9 (1,33%), −49,8%** |

Cách đọc kết quả:

- Số sau Window A còn gồm các lần kiểm tra 3 giây lúc khởi động, nên mức ổn định sẽ thấp hơn một chút. Cần đo lại sau 24 giờ.
- Nginx vẫn bị giới hạn CPU ở 27% chu kỳ hoạt động. Phần CPU còn lại của gateway gần như toàn bộ là healthcheck: khoảng 65 lần kiểm tra × 90 ms ≈ 5,8 giây trên 6,3 giây đo được. Mỗi lần kiểm tra vượt quota 40 ms/100 ms. Tần suất đã giảm một nửa.
- Muốn bỏ hẳn hiện tượng này phải tăng quota gateway hoặc thay `wget` bằng cơ chế không cần `exec`. Cả hai là quyết định riêng, chưa làm.
- Frontend và backend có tỉ lệ giới hạn CPU tăng do số chu kỳ hoạt động giảm mạnh, còn thời gian bị giới hạn chỉ 0,24 và 0,33 giây trong 1.947 giây.
- Cloudflared không thay đổi cấu hình nhưng vẫn giảm 11%. Đây là mức dao động tự nhiên giữa hai cửa sổ.

**RAM sau Window A.** Slice dùng 382 MiB, trong đó anon 172,7 MiB và page cache 194 MiB. Khoảng 150 MiB page cache bị tính cho chính slice chứ không thuộc container nào. Đây là dấu vết của các job sao lưu và migrate trong `deploy.sh`, có thể thu hồi và đã nằm trong MemAvailable. MemAvailable 991–1.050 MiB so với 979–984 trước đó. Không quy phần tăng này cho Window A vì container vừa khởi động lại.

**Web sau Window A.** Window A không đổi ảnh hay HTML. Ở cấu hình mobile4g có kiểm soát, các trung vị chỉ lệch khoảng ±2%, cho thấy bộ đo ổn định. TTFB không đổi ngoài dao động mạng: desktop nóng 105 → 107 ms. Ở cấu hình desktop không giới hạn, LCP lạnh lệch tới 45–58%. Không quy lệch này cho Window A vì ảnh đều được phục vụ từ biên Cloudflare (`HIT`).

## 5. Window B: tối ưu ảnh (đã chuẩn bị, chưa triển khai)

### 5.1 Thiết kế

Commit `a61f0b9`, `35f3455`, `458b116` trên nhánh `proposal/p5-nguoi1-image-perf`. Đây là mã frontend của người 1, cần người 1 duyệt.

- **Biến thể WebP lúc build.** `npm run build` chạy `prebuild`, gọi `scripts/build-image-variants.mjs`. Script tạo WebP q86 ở các độ rộng 320/480/640/800/1024/1280/1600, không vượt độ rộng ảnh gốc. Tên file chứa 10 ký tự đầu SHA-256 của ảnh gốc, kèm manifest `src/lib/image-variants.json`.
  - Không có xử lý ảnh nào chạy trên VPS. `images.unoptimized` vẫn là `true`, Next.js không bật Sharp lúc chạy, không tốn thêm RAM.
  - Hướng dùng Next.js Image Optimizer hay Cloudflare Polish/Image Resizing bị loại: cái đầu tốn RAM và CPU trên VPS, cái sau phải đổi zone dùng chung và Polish cần gói Pro.
- **`ResponsiveImage`.** Component sinh `<picture><source type="image/webp" srcset sizes>` và giữ `<img>` JPEG gốc làm phương án dự phòng, có `width`/`height` nội tại.
  - Ảnh upload (`/uploads/…`) và URL ngoài vẫn là `<img>` như cũ.
  - `sizes` đặt riêng theo từng lưới: lưới 4 cột, lưới catalog 3 cột, ảnh chi tiết, thumbnail, hero, banner. Trình duyệt chọn biến thể nhỏ nhất mà vẫn đủ nét.
- **LCP.**
  - Banner hero đầu tiên dùng `loading="eager"` và `fetchpriority="high"`. Ảnh chính của trang chi tiết cũng vậy.
  - `AnimatePresence initial={false}` khiến hero đầu tiên hiển thị ngay trong HTML từ server, không chờ JS hydrate mới mờ dần lên.
  - Thay đổi duy nhất nhìn thấy được: lần tải đầu tiên không còn hiệu ứng mờ dần 0,45 giây của slide đầu. Các slide sau vẫn chuyển cảnh như cũ.
  - Ảnh dưới màn hình đầu dùng `loading="lazy"` và `decoding="async"`.
- **CLS.** Phần chờ của Suspense trên `/products` và `/categories/[slug]` được giữ chiều cao `min-h-screen`. Trước đây phần chờ ngắn làm footer hiện trong màn hình đầu rồi nhảy đi. CLS đo được là 0,385 trên desktop, cache lạnh.
- **Cache.** URL có hash nên dùng `immutable` một năm (Window A đã cài sẵn location Nginx). Ảnh JPEG gốc giữ `max-age=86400`. Không cần purge Cloudflare vì URL mới.

### 5.2 Chất lượng ảnh và giao diện

- **Chọn chất lượng.** So q82, q86 và q90 trên 36 ảnh gốc, ở độ rộng gốc, theo SSIM độ sáng. q82: −53% dung lượng, SSIM trung bình 0,982, thấp nhất 0,954. q86: −43%, 0,986, 0,966. q90: −27%, 0,989, 0,972. Chọn **q86**. JPEG gốc vốn đã nén mất mát. Ảnh có SSIM thấp nhất là `sneaker-02` ở q82 và `sneaker-04` ở q86/q90: ảnh nhiều vân, WebP làm mượt cả nhiễu JPEG. Số liệu: `ssim-webp-q82-q86-q90.json`, tạo lại bằng `infra/zhost/perf/web/ssim-quality.mjs <thư mục frontend>`.
- **So giao diện.** Chạy image cũ (`6a38cdb`) và mới (`458b116`) trên máy local, cùng mock API ghi từ production, cùng env production. Chụp toàn trang 3 trang × 2 màn hình. Chiều cao trang trùng khít. Tỉ lệ điểm ảnh lệch quá 32/255 nằm trong khoảng 0,001–0,282%, sai khác trung bình ≤ 1,02/255, chủ yếu ở mép ảnh do lấy mẫu lại. Không ảnh nào bị chọn biến thể nhỏ hơn ô hiển thị nhân mật độ điểm ảnh.
- **Image frontend.** Kích thước 417 → 430 MB vì thêm khoảng 6,7 MB biến thể ảnh. RAM frontend local sau cùng một kịch bản: cũ 85 MiB, mới 70 MiB. Đây là một mẫu, chỉ để tham khảo.

### 5.3 Ước tính cục bộ, cùng dữ liệu và cùng mạng giả lập

Số này **không phải số production**. Mỗi ô 3 lượt, lấy trung vị.

| Chỉ số, cache lạnh | Trước | Sau | Thay đổi |
|---|---:|---:|---:|
| Di động 4G, trang chủ, LCP | 8.312 ms | 2.524 ms | −69,6% |
| Di động 4G, ảnh hero tải xong | 8.264 ms | 2.474 ms | −70,1% |
| Di động 4G, ảnh hero | 380 KiB (JPEG 1600×2400) | 95 KiB (WebP 1024) | −75,0% |
| Di động 4G, `/products`, LCP | 3.964 ms | 3.344 ms | −15,6% |
| Di động 4G, chi tiết, LCP | 2.184 ms | 1.528 ms | −30,0% |
| Máy tính, ảnh trang chủ / `/products` / chi tiết | 1.865 / 977 / 495 KiB | 354 / 109 / 88 KiB | −81,0 / −88,9 / −82,3% |
| Di động, ảnh trang chủ / chi tiết | 1.865 / 495 KiB | 826 / 193 KiB | −55,7 / −61,1% |
| Di động, `/products`, mỗi ảnh | 63,3 KiB | 46,6 KiB | −26% |

Trên di động, lưới `/products` một cột cần ảnh 900 px. Ở mật độ 2,625 lần, ảnh nguồn là độ rộng lớn nhất có sẵn. Vì vậy ở trang này chỉ lợi phần định dạng WebP. Bản cũ chỉ kịp tải 8–10 trên 12 ảnh khi cuộn, bản mới tải đủ 12.

### 5.4 Số production trước Window B, đo bằng phương pháp đã sửa

Bộ `beforeB`, 03:34–03:43 UTC, 5 lượt, 0 lỗi. Trung vị kèm min–max.

| Trang | Cấu hình | TTFB ms | LCP ms | CLS | Ảnh KiB |
|---|---|---:|---:|---:|---:|
| Trang chủ | desktop, lạnh | 273 (164–854) | 800 (732–1.632) | 0,000 | 1.865 |
| Trang chủ | desktop, nóng | 113 (104–125) | 272 (264–296) | 0,000 | 1.865, lấy từ cache |
| `/products` | desktop, lạnh | 299 (252–565) | 1.324 (892–1.656) | **0,385** (0–0,385) | 977 |
| Chi tiết | desktop, lạnh | 273 (214–363) | 576 (512–656) | 0,000 | 495 |
| Trang chủ | mobile4g, lạnh | 235 (214–313) | **9.204** (8.668–9.416), hero xong 9.146 | 0,000 | 1.756 |
| Trang chủ | mobile4g, nóng | 152 | 1.164 (496–1.372) | 0,000 | lấy từ cache |
| `/products` | mobile4g, lạnh | 268 (216–409) | 4.576 (4.348–5.832) | 0,000 | 411 |
| Chi tiết | mobile4g, lạnh | 304 (236–639) | 3.240 (2.648–3.496) | 0,000 | 495 |

Bảng đầy đủ: `web/beforeB-summary.md`.

### 5.5 Kế hoạch triển khai, chờ duyệt

| Bước | Việc | Ai làm | Gián đoạn |
|---|---|---|---|
| B0 | Người 1 duyệt nhánh `proposal/p5-nguoi1-image-perf`. Người phụ trách duyệt triển khai | Nhóm | Không |
| B1 | Ghi lại thư mục backup của Window A: `sudo cat /var/backups/sneakerstore-perf/LAST`. Lưu log deploy của Window A từ `/var/lib/sneakerstore/deploy/` | Người phụ trách | Không |
| B2 | `bash ~/ss-perf/lab-check.sh`. Kiểm tra đĩa: dự kiến tốn thêm khoảng 100 MB trong trường hợp xấu nhất, còn khoảng 5.440 MiB, đủ cổng 5.360 MiB nhưng **chỉ dư khoảng 80 MiB** | Claude hoặc người phụ trách | Không |
| B3 | Kéo image trước giờ triển khai: `sudo docker pull ghcr.io/gruntttttt/sneakerstore-frontend@sha256:03f4e0f65ae253dcd9260fe0e6a8d9059bda95480b25cda4a3c2f01c01be45ae`. Nếu báo unauthorized: `sudo docker login ghcr.io` bằng token chỉ có `read:packages`, pull, rồi `sudo docker logout ghcr.io`. Cách khác: để `deploy.sh` tự pull dưới Resource Guard | Người phụ trách | Không |
| B4 | `sudo bash ~/ss-perf/pkg/apply-perf.sh --frontend-image ghcr.io/gruntttttt/sneakerstore-frontend@sha256:03f4e0f6…45ae --app-version 6a38cdb-fe458b116` | Người phụ trách | 30–60 s. Frontend và backend được tạo lại vì `APP_VERSION` đổi. Postgres và gateway giữ nguyên vì cấu hình không đổi |
| B5 | Theo dõi 10 phút. Đo lại web bằng đúng `measure.mjs` 5 lượt, chụp màn hình, đo CPU/RAM bằng snapshot. Đo hai lần để thấy lượt đầu Cloudflare `MISS` với URL mới | Claude | Không |
| B6 | Rollback nếu cần: `sudo bash ~/ss-perf/pkg/rollback-perf.sh` đưa về sau Window A với frontend cũ. Muốn về hẳn `6a38cdb`: `rollback-perf.sh <thư mục backup Window A>` | Người phụ trách | 30–60 s |

Rủi ro đã biết:

- Biên đĩa nhỏ. Nếu preflight từ chối, không có gì thay đổi.
- Quyền pull GHCR của root chưa được kiểm tra.
- Trình duyệt không hỗ trợ WebP nhận JPEG gốc như hiện nay.

## 6. Không làm và lý do

| Việc | Lý do |
|---|---|
| Hạ trần RAM hoặc heap Node, đổi `shared_buffers` | Mức dùng đã thấp, chưa từng OOM. Hạ trần không trả RAM cho host, chỉ tăng nguy cơ OOM |
| Đổi cloudflared sang `protocol: http2` | Có thể giảm CPU của QUIC (khoảng 0,45–0,5% CPU) nhưng làm đổi đường kết nối tunnel. Để nhóm quyết định |
| Tăng quota CPU gateway | Ảnh hưởng ngân sách slice, cần đo riêng |
| Đổi chu kỳ Guard, watchdog hay ngưỡng preflight | Bị cấm |
| Cache HTML hay API cá nhân ở Cloudflare | Bị cấm. HTML vẫn `private, no-store` |
| Đổi cấu hình zone Cloudflare | Zone dùng chung với lab |

## 7. Bằng chứng

Thư mục lưu trữ trên Windows: `C:\Users\ADMIN\Documents\SneakerStore-LuuTru\toi-uu-2026-12-16\`. Xem `README.md` trong thư mục để biết danh mục file. Các nhóm chính:

- `vps/`: số liệu nền, cgroup, kết quả thu thập chỉ đọc, các lần kiểm tra lab.
- `web/`: JSON thô, log và bảng so sánh.
- `web-local/`: số liệu đo old/new trên máy local.
- `screenshots/`: ảnh chụp production và ảnh so sánh old/new kèm diff.
- `charts/`: biểu đồ PNG và SVG kèm số liệu JSON.
- Log build, log push GHCR, kết quả thử script và SSIM.

Script tái lập nằm trong `infra/zhost/perf/`.

## 8. Git

| Nhánh | Commit | Nội dung |
|---|---|---|
| `feat/zhost-p5-perf` (từ `6a38cdb`) | `603b7de` | Healthcheck exec form, 30 s |
| | `92a282f` | Nginx `/images/_v/` immutable |
| | `f91495e`, `ab4bc95`, `2c07949` | Gói perf: lab-check, collect, apply/rollback, bộ đo web. Sửa cách đo LCP, script dùng được cho Window B |
| `proposal/p5-nguoi1-image-perf` (từ `6a38cdb`) | `a61f0b9` | Biến thể WebP lúc build, manifest, kiểm tra SSIM |
| | `35f3455` | `ResponsiveImage`, srcset/sizes, ưu tiên LCP |
| | `458b116` | Giữ chiều cao catalog để sửa CLS |

Chưa push nhánh nào, chưa merge. Chỉ có image `ghcr.io/gruntttttt/sneakerstore-frontend:proposal-imgperf-458b116` (digest `sha256:03f4e0f6…45ae`) được đẩy lên GHCR theo yêu cầu.
