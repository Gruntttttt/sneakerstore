# Tối ưu tài nguyên và tốc độ tải ảnh SneakerStore trên VPS Zhost

**Ngày 16/12/2026.** Đã triển khai thật hai đợt trên production, cả hai thành công, mọi lab bình thường:

- **Window A** (healthcheck và Nginx) lúc 02:52–02:53 UTC.
- **Window B** (ảnh WebP, mã frontend của người 1 đã được người 1 duyệt) lúc 04:06:25–04:07:19 UTC.

Production hiện chạy `APP_VERSION=6a38cdb-fe458b116`.

| Hạng mục | Kết quả đã kiểm chứng trên production |
|---|---|
| **LCP di động 4G, trang chủ** | **9.204 → 3.552 ms (−61,4%)**. Banner hero tải xong 9.146 → 3.410 ms (−62,7%) |
| LCP di động 4G, chi tiết / `/products` | 3.240 → 2.224 ms (−31,4%) / 4.576 → 3.960 ms (−13,5%) |
| LCP máy tính, trang chủ / `/products` | 800 → 484 ms (−39,5%) / 1.324 → 988 ms (−25,4%) |
| **CLS `/products` máy tính** | **0,385 → 0,000** (trung vị 5 lượt; trước đó 0,385 là mức "kém") |
| Dung lượng ảnh mỗi trang | Máy tính −81,0% / −88,9% / −82,3% (trang chủ / `/products` / chi tiết). Di động trang chủ −52,9%, chi tiết −61,1% |
| Thời gian tải mỗi ảnh, di động 4G | Banner hero 8.842 → 3.033 ms, banner khác −77,1%, ảnh sản phẩm −38% đến −80% |
| CPU toàn bộ shop | **3,667% → 1,988% của 1 vCPU (−45,8%)**. Window A −43,6%; Window B không làm tăng CPU (2,067% → 1,988%) |
| CPU dành cho healthcheck | **95,4 → 47,9 giây CPU mỗi giờ (−49,8%)** |
| RAM | Không giảm trần, không có OOM. MemAvailable 978–1.028 MiB sau Window B (trước tối ưu 979–984). Frontend 87 MiB / trần 160 MiB |
| Giao diện | Ảnh chụp production trước/sau Window B: cùng kích thước, ≤ 0,29% điểm ảnh lệch quá 32/255 |
| Chất lượng ảnh | WebP q86, SSIM trung bình 0,986, thấp nhất 0,966 so với JPEG gốc cùng độ rộng |
| Lab | **0 lỗi**: Window A 13 lần kiểm tra; Window B 90 lần mỗi 20 s từ 04:04:57 đến 04:35:21 UTC, cộng 2 lần trong `apply-perf.sh` và 1 lần lúc 04:45. HAProxy, Apache2, MySQL, Grafana, Uptime Kuma, Prometheus, tunnel lab5 không bị chạm tới |
| Còn tồn tại | 503 lẻ tẻ do giới hạn kết nối và keepalive Nginx → frontend, có từ trước (mục 5.7). 1/60 lượt đo bị timeout phía Cloudflare/trình duyệt |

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

## 5. Window B: tối ưu ảnh (đã triển khai 04:06–04:07 UTC)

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

### 5.5 Triển khai thực tế

**Kiểm tra trước khi pull** (chỉ đọc), 03:59–04:04 UTC:

- **Digest GHCR.** Tải manifest thô của image mới và cũ, tính SHA-256. Image mới khớp `03f4e0f65ae253dcd9260fe0e6a8d9059bda95480b25cda4a3c2f01c01be45ae`, image cũ khớp `0301145b…8152`. Image mới: linux/amd64, manifest v2, 10 layer.
- **Layer cần tải.** So diffID với image production: layer 0–6 trùng nội dung (cùng base `node:24-slim` đã ghim). Chỉ layer 7–9 (khoảng 21,5 MiB nén: mã ứng dụng và biến thể WebP) là mới. Layer 0 được nén lại khác nên vẫn tải 26,9 MiB, không tốn thêm đĩa. File: `windowB/layer-diff.txt`.
- **RAM và đĩa** theo đúng công thức của `preflight.sh`. Đĩa 5.540 MiB ≥ 5.360 MiB (dư 180 MiB). RAM MemAvailable + anon của shop 1.163 ≥ 1.135 MiB (dư 28 MiB). Pull guard 1.163 ≥ 991 MiB. Chỗ cho migrate 185 ≤ 368 MiB. File: `windowB/01-precheck-B.txt`.
- **`preflight.sh --update` chạy với sudo:** 0 lỗi, 0 cảnh báo. Image frontend cũ có trên host. Root chưa đăng nhập GHCR. Không có latch của Guard. Backup Window A: `/var/backups/sneakerstore-perf/20261216T025239Z`. File: `windowB/03-preB-root-check.txt`.

**Triển khai.** Người phụ trách chạy ba lệnh trong MobaXterm:

1. `sudo docker login ghcr.io` bằng token chỉ đọc.
2. `apply-perf.sh --frontend-image …@sha256:03f4e0f6…45ae --app-version 6a38cdb-fe458b116`.
3. `sudo docker logout ghcr.io`. Đã xác minh sau đó: root không còn mục `ghcr.io`.

Diễn biến của `deploy.sh` (file: `windowB/05-applyB.log`):

- **04:06:25** Preflight lần nữa: 0 lỗi. RAM 970 + 165 = 1.135 MiB, **đúng bằng cổng**. Qua cổng nhưng không còn dư.
- **04:06:31–04:06:52** Pull tuần tự dưới pull guard. Backend và migrate đã có sẵn; frontend tải 15 s.
- **04:06:55** Sao lưu CSDL vào `/var/backups/sneakerstore/20261216T040652Z`. Không có migration mới.
- **04:06:58–04:07:15** Tạo lại backend và frontend. Postgres, gateway và cloudflared không đổi.
- **04:07:17** Verify: 9/9 OK, gồm version `6a38cdb-fe458b116` ở cả API và frontend. Trạng thái 0.

Thời gian chuyển container nằm trong khoảng 04:06:55–04:07:15 (dưới 20 s). Log gateway không ghi request lỗi nào trong khoảng này.

**Rollback đã sẵn sàng:**

- `release.prev.env` giữ manifest sau Window A (frontend `0301145b…`), và image cũ vẫn trên host (file: `windowB/07-postB-root-collect.txt`).
- Về trạng thái sau Window A: `sudo bash ~/ss-perf/pkg/rollback-perf.sh`.
- Về hẳn `6a38cdb` cấu hình gốc: `sudo bash ~/ss-perf/pkg/rollback-perf.sh /var/backups/sneakerstore-perf/20261216T025239Z`.

**Cache.** Kiểm tra tại gateway (file: `windowB/06-headers-after-B.txt`):

- `/images/_v/*.webp` trả `public, max-age=31536000, immutable`: lần đầu `MISS`, sau đó `HIT`.
- JPEG gốc vẫn 200, dùng làm dự phòng.
- HTML vẫn `private, no-store` với trình duyệt. Micro-cache HTML của gateway có từ `6a38cdb`, chỉ cho khách chưa đăng nhập.
- `/api/cart` và `/api/auth/me` không cache. `/api/admin/*` trả 401 khi không có phiên.

### 5.6 Kết quả production trước và sau Window B

**Cách đo.** Dùng đúng script và lệnh của mốc `beforeB`: `PAGES=home,products,products/nike-air-velocity-1 node measure.mjs <nhãn> 5`. Đo hai lượt liền nhau.

- `afterB1` (04:09–04:15 UTC): URL WebP mới còn `MISS` ở Cloudflare. Lượt 1 trang chủ máy tính, cache lạnh, vẫn nhận HTML cũ từ micro-cache HTML của gateway (phục vụ bản cũ trong lúc cập nhật), nên hiển thị JPEG gốc. Ảnh vẫn đúng vì JPEG được giữ lại.
- `afterB2` (04:15–04:24 UTC): ảnh đã `HIT` ở Cloudflare (100% ảnh), cùng điều kiện với `beforeB`. **Bảng dưới dùng `afterB2`.**

Bảng đầy đủ: `web/compare-beforeB-vs-afterB2.md`. Lượt `afterB1`: `web/compare-beforeB-vs-afterB1.md`.

**Cache trình duyệt lạnh**, trung vị 5 lượt kèm min–max:

| Trang | Cấu hình | LCP trước | LCP sau | Thay đổi | CLS trước → sau | Ảnh KiB trước → sau |
|---|---|---:|---:|---:|---|---|
| Trang chủ | mobile4g | 9.204 (8.668–9.416) | 3.552 (3.480–4.432) | **−61,4%** | 0 → 0 | 1.756 → 826 (−52,9%) |
| `/products` | mobile4g | 4.576 (4.348–5.832) | 3.960 (3.580–4.980) | −13,5% | 0 → 0 | 411 → 450 (+9,6%)¹ |
| Chi tiết | mobile4g | 3.240 (2.648–3.496) | 2.224 (1.860–2.760)² | −31,4% | 0 → 0 | 495 → 193 (−61,1%) |
| Trang chủ | desktop | 800 (732–1.632) | 484 (356–992) | −39,5% | 0 → 0 | 1.865 → 354 (−81,0%) |
| `/products` | desktop | 1.324 (892–1.656) | 988 (896–1.124) | −25,4% | **0,385 → 0,000** | 977 → 109 (−88,9%) |
| Chi tiết | desktop | 576 (512–656) | 552 (532–620) | −4,2% | 0 → 0 | 495 → 88 (−82,3%) |

1. Bản mới tải 11 ảnh thay vì 7 trước khi trang xong. Mỗi ảnh nhỏ hơn: trung vị 65,1 → 39,3 KiB (−39,6%).
2. 4 lượt: 1 lượt bị timeout, xem mục 5.7.

**Cache trình duyệt nóng (tải lại):**

- Trang chủ di động: LCP 1.164 → 344 ms (−70,4%).
- Trang chủ máy tính: LCP 272 → 192 ms (−29,4%).
- `/products` máy tính: LCP 572 → 456 ms (−20,3%).

**TTFB** không đổi ngoài dao động mạng: nóng 152 → 152 ms ở di động, 113 → 119 ms ở máy tính trang chủ. Window B không đổi backend hay HTML.

**Thời gian tải mỗi ảnh**, cache lạnh, trung vị mọi ảnh trong 5 lượt (file: `web/image-timing-beforeB-vs-afterB2.md`, script `infra/zhost/perf/web/image-timing.mjs`):

| Cấu hình | Loại ảnh | ms/ảnh trước | ms/ảnh sau | Thay đổi | KiB/ảnh trước → sau |
|---|---|---:|---:|---:|---|
| mobile4g | Banner hero | 8.842 | 3.033 | −65,7% | 380,2 → 95,2 |
| mobile4g | Banner khác | 6.878 | 1.574 | −77,1% | 150,7 → 48,7 |
| mobile4g | Ảnh SP, trang chủ | 2.251 | 1.065 | −52,7% | 74,3 → 32,0 |
| mobile4g | Ảnh SP, `/products` | 1.743 | 1.078 | −38,2% | 65,1 → 39,3 |
| mobile4g | Ảnh SP, chi tiết | 2.125 | 429 | −79,8% | 72,9 → 19,8 |
| desktop | Banner hero | 152 | 147 | −3,3% | 380,2 → 123,2 |
| desktop | Banner khác | 186 | 49 | −73,6% | 150,7 → 21,2 |
| desktop | Ảnh SP (3 trang) | 136–150 | 59–70 | −53% đến −57% | 73–76 → 8–9 |

**Vì sao dùng thời gian tải từng ảnh thay cho "banner tải xong".** Chỉ số "Banner tải xong" (ảnh banner cuối cùng xong) tăng sau Window B: máy tính 467 → 2.658 ms. Nguyên nhân là banner dưới màn hình đầu nay `loading="lazy"`, chỉ bắt đầu tải khi script cuộn tới, khoảng 2,2 s sau khi trang tải. Từng banner chỉ mất 45–53 ms thay vì 306–340 ms. Đây là hành vi mong muốn của lazy loading, không phải chậm đi, nên số đó không dùng để so sánh.

**CPU và RAM.** Cửa sổ không có tải đo 04:24:48–04:45:02 UTC (1.213 s). File: `windowB/cg-afterB-rate.txt`.

| Container | Trước tối ưu | Sau Window A | Sau Window B |
|---|---:|---:|---:|
| Toàn bộ slice | 3,667% | 2,067% | **1,988%** |
| frontend | 0,692% | 0,412% | 0,376% |
| backend | 0,634% | 0,405% | 0,336% |
| postgres | 1,198% | 0,474% | 0,487% |
| gateway | 0,631% | 0,323% | 0,318% |
| cloudflared | 0,511% | 0,454% | 0,470% |
| RAM frontend / anon | 117,7 / 95,0 MiB | 86,0 / 74,4 MiB | 87,1 / 80,9 MiB |

Cách đọc:

- **CPU.** Window B không làm tăng CPU; chênh lệch so với sau Window A nằm trong mức dao động.
- **RAM frontend** 87 MiB, còn xa trần 160 MiB. Container mới chạy 20 phút nên chưa so được mức ổn định.
- **Host.** MemAvailable 978–1.028 MiB, swap 564–565 MiB do lab, `oom_kill` 0.
- **Lúc deploy.** MemAvailable thấp nhất 897 MiB lúc 04:06:59, khi tạo lại container. Lần 884 MiB lúc 04:16 là container tạm của `admin:create` (+58 MiB trong slice).

**Giao diện production.** Chụp màn hình đầu 3 trang × 2 cấu hình, trước và sau Window B (`screenshots/production-before-B/`, `production-after-B/`): cùng kích thước, 0,000–0,291% điểm ảnh lệch quá 32/255, sai khác trung bình ≤ 1,21/255. Ảnh trình duyệt chọn đúng như thiết kế:

- Máy tính: hero WebP 1280, ảnh lưới 320, ảnh chi tiết 800.
- Di động: hero 1024, ảnh lưới và chi tiết 900.

### 5.7 Sự cố và ghi chú trong lúc đo

- **1/60 lượt đo bị timeout.** Lượt `afterB2` mobile4g, chi tiết sản phẩm, lạnh, lượt 3, 04:22:38–04:24:08: hết 90 s mà trang chưa đạt trạng thái mạng rảnh.
  - Log gateway cho thấy trang đã trả 200 trong 0,156 s lúc 04:22:34 và không có request nào chậm quá 5 s. Lượt tải lại ngay sau đó thành công.
  - Kết luận: request bị treo giữa trình duyệt và Cloudflare, không phải ở máy chủ. Lượt này bị loại, ô đó còn n=4.
- **5 phản hồi 503 trong 5.226 request** từ lúc deploy đến 04:26 UTC. File: `windowB/07-postB-root-collect.txt`, `08-gateway-errors.txt`. Có hai nguyên nhân, đều nằm trong cấu hình có từ `6a38cdb` (mốc trước tối ưu đã có 17 lỗi 503 trong 12 giờ):
  - **04:09:10, 4 ảnh WebP: `no live upstreams`.** Upstream frontend để `max_conns=8`. Đây là lượt tải lại của lượt đo đầu tiên `afterB1` (trang chủ máy tính): trang mới yêu cầu nhiều WebP cùng lúc khi cache Nginx chưa có URL nào, quá 8 kết nối tới frontend. 4 ảnh trả 503 và Cloudflare không cache lỗi, nên **4 ảnh bị thiếu trong lần xem trang đó**. Từ lượt sau, ảnh do cache Nginx (30 phút không dùng thì xóa) và Cloudflare (`HIT` 100% trong `afterB2`) phục vụ. Người dùng đầu tiên sau mỗi lần deploy, hoặc sau 30 phút không ai xem ảnh, có thể gặp lại lỗi này.
  - **04:22:37, `GET /?_rsc=…` (prefetch của Next.js, nằm đúng trong lượt đo bị timeout ở trên; chưa chứng minh được hai việc liên quan nhau): `Connection reset by peer`. Nginx giữ kết nối rảnh tới frontend 30 s, còn Node.js đóng sau 5 s mặc định, nên Nginx đôi khi dùng lại một kết nối vừa bị đóng.
  - Đã sửa trên production lúc 05:32 UTC: xem mục 5.8.
- **Tạo admin production lúc khoảng 04:16 UTC.** Production chưa có tài khoản quản trị: seed demo bị chặn khi `NODE_ENV=production`. Người phụ trách tạo bằng `npm run admin:create` theo hướng dẫn P5. Việc này trùng lượt đo `afterB2` phần máy tính; tác động là một container tạm khoảng 1 phút, +58 MiB trong slice.

### 5.8 Sửa hai nguyên nhân 503 (đã triển khai 05:32:39–05:33:04 UTC)

Chỉ đổi 2 file cấu hình Nginx, không image mới, không khởi động lại container: ghi đè tại chỗ, `nginx -t`, reload êm.

| Nguyên nhân | Thay đổi |
|---|---|
| Kết nối rảnh bị Node.js đóng trước (`Connection reset by peer`) | `keepalive_timeout 30s → 4s` cho upstream `ss_frontend` và `ss_backend`, ngắn hơn 5 s mặc định của Node.js |
| Cache ảnh trống sau deploy hoặc sau 30 phút, vượt `max_conns=8` (`no live upstreams`) | Vùng cache riêng `ss_img` cho `/images/_v/` (khóa 1 MiB, tối đa 64 MiB trên đĩa, giữ 30 ngày); nạp sẵn tuần tự 189 biến thể ảnh sau mỗi lần áp dụng (`warm-images.sh`). `max_conns` giữ nguyên vì nó bảo vệ RAM của frontend |

**Kiểm thử trước khi làm trên production** (`fix503/local-reproduction.txt`, `fix503/test-apply-rollback-503fix.txt`):

- Tái hiện được nguyên nhân thứ hai trên máy local: 40 request ảnh cùng lúc khi cache trống cho 27 lỗi 503 với bản cũ. Bản mới chưa nạp sẵn vẫn có 30 lỗi, nên bước nạp sẵn là bắt buộc. Sau khi nạp sẵn, 60 và 69 request cùng lúc đều `200 HIT`.
- Không tái hiện được nguyên nhân thứ nhất sau 41 lần thử. Bản sửa dựa trên phân tích cấu hình (30 s so với 5 s).
- Kịch bản apply/rollback: 22/22 tình huống đạt.

**Trên production** (`fix503/apply503.log`, `fix503/after-503fix-verify.txt`, `fix503/monitor-during-503fix.log`):

| Kiểm tra | Kết quả |
|---|---|
| Điều kiện trước khi làm | LABS_OK; MemAvailable 990 MiB; đĩa trống 5.459 MiB; 0 dòng OOM trong 6 giờ; checksum gói đúng |
| `nginx -t`, reload | OK; `/healthz`, `/frontend-health`, `/api/health/live`, `/products` đều 200 sau 3 s |
| Nạp sẵn ảnh | 189 request trong 21 s, 189 × 200, 0 lỗi |
| 40 request ảnh song song tới gateway (trường hợp từng gây 503) | 40 × 200 (trước khi sửa: 4 × 503 ngay sau Window B) |
| Header ảnh | `X-Cache: HIT`, `Cache-Control: public, max-age=31536000, immutable`; qua Cloudflare `cf-cache-status: HIT` |
| RAM slice shop | 357 → 366 MiB ngay sau khi nạp sẵn (page cache, thu hồi được), về 357 MiB sau 9 phút |
| Lab | LABS_OK trước, trong (theo dõi 20 s/lần) và sau |

Bản sao lưu: `/var/backups/sneakerstore-perf/20261216T053239Z-503fix`. Rollback: `sudo bash /home/ssadmin/ss-perf/pkg503/rollback-503fix.sh` (ghi đè lại tại chỗ, `nginx -t`, reload).

Lưu ý vận hành: sau bản sửa này, `apply-perf.sh` sẽ coi `locations.conf` là đã bị đổi và từ chối chạy. Khi cần chạy lại, phải cập nhật danh sách checksum của gói perf trước.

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

- `vps/`: số liệu nền, cgroup, kết quả thu thập chỉ đọc, các lần kiểm tra lab trước và sau Window A.
- `windowB/`: kiểm tra trước pull, manifest GHCR và so sánh layer, log `apply-perf`, theo dõi lab 90 lần, header cache, log gateway, CPU/RAM sau Window B.
- `web/`: JSON thô, log và bảng so sánh, gồm `compare-beforeB-vs-afterB2.md` và `image-timing-beforeB-vs-afterB2.md`.
- `web-local/`: số liệu đo old/new trên máy local.
- `screenshots/`: ảnh chụp production trước và sau Window B kèm diff, ảnh so sánh old/new trên máy local.
- `charts/`: biểu đồ PNG và SVG kèm số liệu JSON. Biểu đồ production Window B: `B-prod-lcp-mobile`, `B-prod-lcp-desktop`, `B-prod-bytes`, `B-prod-per-image`.
- Log build, log push GHCR, kết quả thử script và SSIM.

Script tái lập nằm trong `infra/zhost/perf/`.

## 8. Git

| Nhánh | Commit | Nội dung |
|---|---|---|
| `feat/zhost-p5-perf` (từ `6a38cdb`) | `603b7de` | Healthcheck exec form, 30 s |
| | `92a282f` | Nginx `/images/_v/` immutable |
| | `f91495e`, `ab4bc95`, `2c07949` | Gói perf: lab-check, collect, apply/rollback, bộ đo web. Sửa cách đo LCP, script dùng được cho Window B |
| | `878ba8e` | Sửa 503: keepalive 4 s, cache riêng 30 ngày cho ảnh có hash |
| | `dd363e5`, `1fb11e2` | `apply-503fix.sh`, `rollback-503fix.sh`, `warm-images.sh`, danh sách 189 ảnh |
| | `ffb959c`, `facefde` | Script thu thập bằng chứng phần 2–3 (chỉ đọc) và `p5-harden.sh` (từng bước, có rollback) |
| `proposal/p5-nguoi1-image-perf` (từ `6a38cdb`) | `a61f0b9` | Biến thể WebP lúc build, manifest, kiểm tra SSIM |
| | `35f3455` | `ResponsiveImage`, srcset/sizes, ưu tiên LCP |
| | `458b116` | Giữ chiều cao catalog để sửa CLS |

Chưa push nhánh nào, chưa merge. Chỉ có image `ghcr.io/gruntttttt/sneakerstore-frontend:proposal-imgperf-458b116` (digest `sha256:03f4e0f6…45ae`) được đẩy lên GHCR theo yêu cầu. Image này đang chạy trên production. Tag `latest` và CI/CD của người 4 không bị đổi.

**Cần làm tiếp:**

1. Mã của `proposal/p5-nguoi1-image-perf` đã nằm trong nhánh bàn giao `release/sneakerstore-p2-p3-final` (xem [BAN_GIAO_RELEASE_P2_P3.md](BAN_GIAO_RELEASE_P2_P3.md)). Nhóm cần merge nhánh này vào `main` theo quy trình, để lần build CI tiếp theo không đưa frontend về bản chưa có WebP.
2. Theo dõi log gateway vài ngày để xác nhận không còn 503 (đã sửa lúc 05:32 UTC, mục 5.8).
3. Đo lại CPU/RAM sau 24 giờ để có mức ổn định.
