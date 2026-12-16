# Bàn giao mã nguồn: nhánh `release/sneakerstore-p2-p3-final`

Nhánh này là bản mã nguồn đầy đủ của SneakerStore sau đợt triển khai phần 2 (VPS) và phần 3 (bảo mật), khớp với những gì đang chạy trên production `sneakerstore.duonghieuduc.id.vn` ngày 16/12/2026.

- **Gốc:** `6a38cdb` (`integration/zhost-p5` trước đợt tối ưu, đã có trên GitHub).
- **Không** merge vào `main`, **không** đổi CI/CD của người 4, **không** kích hoạt deploy. Workflow `ci-cd.yml` chỉ chạy khi push hoặc mở PR vào `main`.
- Tình trạng nghiệm thu 14 yêu cầu: xem [NGHIEM_THU_PHAN2_PHAN3.md](NGHIEM_THU_PHAN2_PHAN3.md). **Phần 2: 7/7. Phần 3: 5/7. 3.2 (root SSH) và 3.3 (Fail2ban) chưa đạt**, vì chưa triển khai trên VPS: thay đổi đã chuẩn bị nhưng đang chờ nhóm thống nhất.

## 1. Nguồn đã tích hợp

| Nguồn | Nội dung | Trên nhánh release |
|---|---|---|
| Worktree `exp/zhost-sharp-x64v1-upload`, chưa từng commit (tree `344b0eef`) | Sharp/libvips build cho CPU x86-64-v1 của VPS; hàng đợi upload chống OOM. Đây là mã nguồn của image backend production `f85e4e35…` | `1bba673`, `3bd2746` |
| `proposal/p5-nguoi1-image-perf` (3 commit) | WebP nhiều kích thước tạo lúc build, `srcset` có JPEG dự phòng, sửa CLS trang `/products`. Đây là mã nguồn của image frontend production `03f4e0f6…` | `3049254` → `992ab70` |
| `feat/zhost-p5-perf` (23 commit) | Healthcheck nhẹ (Window A); cache ảnh `/images/_v/`; sửa 2 nguyên nhân lỗi 503; script đo, apply/rollback, kiểm tra chỉ đọc, hardening theo bước; các báo cáo | `c16ffc4` → `88bee6b` |
| `proposal/p5-37-no-demo-passwords` (2 commit; trên GitHub qua merge `a7c1000` của `integration/zhost-p5`) | 3.7: seed, `qa-e2e.mjs`, k6 và README không còn mật khẩu demo | `25eadb7`, `de08e5a` |

Mỗi commit được đưa sang bằng cherry-pick, giữ nguyên nội dung, tác giả và ngày viết. Chỉ bỏ dòng `Co-Authored-By`, và đổi tiêu đề 2 commit 3.7 từ `proposal(3.7)` sang `fix(...)`. Các nhánh gốc giữ nguyên, không ghi đè lịch sử, không force push.

Bảng đối chiếu commit gốc → commit trên nhánh release:

| Gốc | Release | Tiêu đề |
|---|---|---|
| a61f0b9 | 3049254 | feat(frontend): build-time responsive WebP variants of public images |
| 35f3455 | 5107bae | perf(frontend): serve WebP srcset with JPEG fallback and prioritise the LCP image |
| 458b116 | 992ab70 | fix(frontend): reserve the catalog's height while it streams (CLS 0.385 on /products) |
| 603b7de | c16ffc4 | perf(zhost): cheaper healthchecks (exec form, 30 s, fast only while starting) |
| 92a282f | fa9d02d | perf(nginx): immutable one-year cache for hashed WebP variants under /images/_v/ |
| f91495e | 8d6e7a8 | feat(zhost): perf package - lab check, read-only collector, apply/rollback, web measurement |
| ab4bc95 | 9948cc3 | fix(zhost): apply-perf skips the pull of a pre-pulled frontend; measure LCP before the synthetic scroll |
| 2c07949 | 0b4895c | fix(zhost): apply-perf/rollback-perf also work for window B after window A |
| f9d85c7 | 3bae518 | chore(perf): chart legend layout, vi-VN numbers and a WebP quality SSIM script |
| be668d5 | 262c092 | docs(p5): image and resource optimisation report (window A results, window B plan) |
| bfdf5f4 | fe43236 | chore(perf): window B read-only root checks, per-image timing and wrapped chart notes |
| cbc9909 | b62515b | docs(p5): window B production results, 503 causes and follow-ups |
| 878ba8e | 5fed0ff | fix(nginx): stop the two 503 causes - upstream keepalive below Node's 5 s, 30-day cache for hashed images |
| dd363e5 | e3d9afd | feat(perf): in-place apply/rollback for the 503 fix and a sequential image cache warm-up |
| 1fb11e2 | bbc2162 | fix(perf): re-running apply-503fix keeps the original backup pointer |
| ffb959c | 1c5c5c8 | feat(perf): read-only P5 acceptance evidence and secret-free production config snapshot |
| facefde | a93e0c9 | feat(p5): read-only check round 2 and step-wise hardening with rollback |
| 8c457aa | b350d52 | docs(p5): acceptance of parts 2-3 against the 14 official requirements; 503 fix results |
| 4612e06 | ee934e7 | docs(p5): link the 3.7 proposal branch in the acceptance report |
| 8da6856 | 3c71bca | docs(p5): gateway crash test passes 2.7 (back in 1.2 s, healthy in 5.0 s) |
| 03f0bc1 | 5052a14 | feat(p5): read-only SSH access map before the Fail2ban and root-login changes |
| 5a5a799 | 4bac824 | feat(p5): vpsadmin step before disabling root SSH; fail2ban for team devices |
| c9131ee | f2ff179 | docs(p5): SSH access map, 3.7 merge, Cloudflare evidence guide and host-scoped WAF proposal |
| c4e10ae | 8f7a34d | docs(p5): 3.7 passes after the push of integration/zhost-p5; WAF probe script |
| e20dd6e | cf65ffb | docs(p5): host-scoped WAF verified (12/12 attack probes blocked at the edge, site functions intact) |
| ddf796c | 88bee6b | docs(p5): list the WAF rules among the changes made |
| 8b50922 | 25eadb7 | fix(secrets): remove demo passwords from the seed, QA script and README (3.7) |
| ff56d82 | de08e5a | fix(loadtest): k6 auth scenario reads the demo password from DEMO_PASSWORD (3.7) |

Các báo cáo cũ nhắc tới hash gốc (cột trái) vẫn đúng với nhánh gốc. Muốn tìm commit tương ứng trên nhánh này, tra bảng trên.

Bốn nguồn sửa các tập file không trùng nhau, nên không có conflict. Sau khi tích hợp, mỗi file trên nhánh release giống từng byte với bản ở nguồn của nó (đã kiểm tra bằng `git diff --quiet` cho từng file).

## 2. File thay đổi so với `6a38cdb` (59 file: 36 mới, 23 sửa)

| Nhóm | File | Thay đổi | Giải quyết vấn đề |
|---|---|---|---|
| Backend: CPU x86-64-v1 | `backend/Dockerfile`, `backend/package.json`, `backend/package-lock.json` | Build libvips 8.18.8 (kiểm tra digest) và addon sharp từ mã nguồn cho x86-64 cơ bản | CPU QEMU kvm64 của VPS không chạy được bản sharp dựng sẵn (cần x86-64-v2), nên upload ảnh bị lỗi |
| Backend: chống OOM | `backend/src/lib/admission.ts` (mới), `backend/src/routes/upload.ts` | Giải mã mỗi lần 1 ảnh, hàng đợi ngắn; trả 503 + Retry-After trước khi đọc body; timeout 20 s | Nhiều upload 16 MP cùng lúc có thể làm container API 224 MiB bị OOM |
| Frontend: ảnh | `frontend/scripts/build-image-variants.mjs`, `frontend/src/lib/image-variants.json`, `frontend/src/components/ui/responsive-image.tsx` (mới); các trang/component storefront; `frontend/package.json`, `frontend/package-lock.json`; `.gitignore` | WebP tạo lúc build ở các độ rộng 320–1600 px (không lớn hơn ảnh gốc), `srcset`/`sizes`, ưu tiên ảnh LCP, lazy loading | Ảnh JPEG gốc nặng: trang chủ di động 1,7 MB ảnh, LCP 9,2 s (trước Window B) |
| Frontend: CLS | `frontend/src/app/products/page.tsx`, `frontend/src/app/categories/[slug]/page.tsx` | Giữ sẵn chiều cao danh mục khi đang stream | CLS 0,385 trên `/products` (máy tính) |
| Frontend: kiểm tra chất lượng | `frontend/scripts/check-image-variants-ssim.mjs` | So SSIM giữa biến thể WebP và ảnh gốc | Bảo đảm giữ nguyên chất lượng hình ảnh |
| Hạ tầng: RAM/CPU | `docker-compose.prod.yml` | Healthcheck dạng exec, 30 s, chỉ kiểm tra dày lúc khởi động | Healthcheck dạng shell tốn CPU trên VPS 1 vCPU (Window A: CPU của shop giảm 43,6%) |
| Hạ tầng: Nginx/CDN | `infra/nginx/nginx.conf`, `infra/nginx/shop/locations.conf` | `/images/_v/` cache 1 năm `immutable`; cache ảnh riêng `ss_img` 64 MB, 30 ngày; keepalive tới upstream 4 s | 503 do `no live upstreams` khi cache trống, và `Connection reset` vì Nginx giữ kết nối lâu hơn Node.js (5 s) |
| Vận hành: đo và triển khai | `infra/zhost/perf/apply-perf.sh`, `rollback-perf.sh`, `apply-503fix.sh`, `rollback-503fix.sh`, `warm-images.sh`, `images-458b116.txt` | Áp dụng và hoàn tác có backup, kiểm tra Lab trước/sau | Thay đổi production an toàn trên VPS dùng chung |
| Vận hành: kiểm tra chỉ đọc | `lab-check.sh`, `collect-readonly.sh`, `preB-root-check.sh`, `postB-root-collect.sh`, `p5-evidence-collect.sh`, `p5-check2.sh`, `p5-check3.sh`, `cg-snapshot.sh`, `cg-rate.sh` | Thu bằng chứng, không in bí mật hay IP khách | Bằng chứng nghiệm thu, giám sát các Lab |
| Bảo mật: hardening theo bước | `infra/zhost/perf/p5-harden.sh` | Các bước `timers`, `crashtest`, `fail2ban`, `vpsadmin`, `sshroot`, mỗi bước có backup và rollback | 2.7 (đã chạy `timers` và `crashtest`); 3.2/3.3 (đã chuẩn bị, **chưa chạy**) |
| Đo web | `infra/zhost/perf/web/*` | Đo LCP/CLS/TTFB, thời gian tải từng ảnh, chụp màn hình, biểu đồ, dò WAF | Đo trước/sau tối ưu, kiểm thử WAF |
| Bảo mật 3.7 | `backend/prisma/seed.ts`, `scripts/qa-e2e.mjs`, `loadtest/auth-and-checkout.js`, `README.md` | Mật khẩu demo đọc từ biến môi trường, nếu thiếu thì tự sinh | Mật khẩu demo nằm công khai trong mã nguồn |
| Tài liệu | `docs/p5/TOI_UU_ANH_VA_HIEU_NANG_WEB.md`, `docs/p5/NGHIEM_THU_PHAN2_PHAN3.md`, `docs/p5/HUONG_DAN_BANG_CHUNG_CLOUDFLARE.md`, tài liệu này | Báo cáo hiệu năng, nghiệm thu 14 yêu cầu, hướng dẫn lấy bằng chứng Cloudflare | Bàn giao |

## 3. Đối chiếu với production (16/12/2026)

| Thành phần | Production | Nhánh release |
|---|---|---|
| Backend `ghcr.io/gruntttttt/sneakerstore-backend@sha256:f85e4e35…` | Build từ tree `344b0eef` | Tree tại `3bd2746` đúng là `344b0eef` |
| Frontend `ghcr.io/gruntttttt/sneakerstore-frontend@sha256:03f4e0f6…`, `APP_VERSION=6a38cdb-fe458b116` | Build từ `458b116` | Các file frontend giống từng byte với `458b116` |
| `docker-compose.prod.yml`, `infra/postgres/*`, `infra/nginx/shop/*` (trừ `locations.conf`), `infra/zhost/*.sh`, `infra/zhost/systemd/*` | Bản sao cấu hình 05:32:29 UTC | Giống từng byte |
| `infra/nginx/nginx.conf` `c06e5574…`, `infra/nginx/shop/locations.conf` `5040aa8e…` | Gói `pkg503` đã áp lúc 05:32:39 UTC (checksum gói trên VPS) | Cùng hash |
| `infra/cloudflared/config.yml` | Có UUID tunnel thật | Giữ `TUNNEL_ID_PLACEHOLDER`, đúng thiết kế |
| `release.env`, `.env.prod`, secrets | Chỉ có trên VPS (root, 0600) | Không đưa vào git |

## 4. Kiểm thử trước khi push (máy local, không chạy trên VPS)

| Kiểm tra | Kết quả |
|---|---|
| Backend `prisma generate`, `typecheck`, `lint`, `build` | Exit 0, lint 0 cảnh báo |
| Backend `vitest` có database (PostgreSQL 17 tạm, migrate, seed với mật khẩu ngẫu nhiên, `ALLOW_STORE_TEST_WRITES=true`) | **4/4 file, 16/16 test qua**; container tạm đã xóa |
| Frontend `lint` | Exit 0; 0 lỗi, 5 cảnh báo `no-img-element` có sẵn trong 5 file không thuộc thay đổi này |
| Frontend `typecheck` | Exit 0 |
| Frontend `build` (gồm `prebuild` tạo biến thể WebP) | Exit 0; `image-variants.json` tạo lại giống bản đã commit |
| `bash -n` cho 34 script shell | 34/34 qua |
| `node --check` cho 21 script `.mjs`/`.cjs`/k6 | 21/21 qua |
| File cấu hình host chỉ dùng LF | Không file nào có CRLF |
| Quét bí mật trong toàn bộ cây mã | 0 khóa riêng, 0 token GitHub/AWS/Slack/JWT, 0 JSON tunnel, 0 mật khẩu demo, 0 email cá nhân. IP gốc của VPS và IP Tailscale của thiết bị đã được bỏ khỏi báo cáo và script |

## 5. Còn tồn đọng

1. **3.2 root SSH và 3.3 Fail2ban: chưa đạt.** Bước `fail2ban`, `vpsadmin`, `sshroot` trong `p5-harden.sh` đã sẵn sàng nhưng chưa chạy, chờ các thành viên dùng VPS đồng ý (mục 2 của báo cáo nghiệm thu).
2. **Các đề xuất chưa tích hợp** (không nằm trong 4 nhánh được giao, cũng không chạy trên production):
   - `proposal/p5-nguoi1-app-resilience` (5 commit của người 1): admission middleware cho toàn API, cache TTL, sửa lỗi trang khi backend lỗi. Production mới chỉ dùng phần `imageGate` cho upload.
   - `proposal/p5-nguoi4-cicd` (2 commit): CI/CD của người 4. Không tự sửa CI/CD.
   - `proposal/p5-nhom57-loadtest` (1 commit): kịch bản k6.
3. `main` trên GitHub vẫn là bản đầu tiên (`7297e8c`); nhóm tự quyết định khi nào merge. Sau khi merge, CI build lại image từ mã nguồn này.
4. `ci-cd.yml` của người 4 có mật khẩu thử nghiệm cho database tạm trong CI (ngoại lệ 3.7).
5. Lịch sử chung trước `6a38cdb` (đã có trên GitHub) có 19 commit mang dòng `Co-Authored-By`. Muốn bỏ phải ghi đè lịch sử bằng force push, nên giữ nguyên. Các commit mới trên nhánh này không có dòng đó.
6. Còn thiếu ảnh chụp dashboard Cloudflare `cf-01`→`cf-14`. CSP đang chặn script Cloudflare Web Analytics, chưa quyết định cách xử lý. Đo lại CPU/RAM sau 24 giờ; sau 1 tuần xem Security Events trước khi chuyển SS-3 sang Block.
