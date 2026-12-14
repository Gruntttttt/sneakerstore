# SneakerStore · Bàn giao website cho phần 2 và 3

**Ngày 14/12/2026** · Nhánh `feat/cloud-architecture` · Website dự kiến `https://sneakerstore.duonghieuduc.id.vn` · Cổng SSH ngoài 8686.

**Đọc từ đây.** File này thay cho phiếu yêu cầu sửa ban đầu. Phần ứng dụng đã được chỉnh trong Git cục bộ. Các kết quả dưới đây không chứng minh VPS đã triển khai. Không thay đổi website gốc `duonghieuduc.id.vn`, các subdomain bài lab hay Tailscale.

## 1. Bạn làm gì ngay trong lúc chờ các thành viên?

| Mốc | Việc bạn thực hiện | Điều kiện qua bước |
|---|---|---|
| Ngay bây giờ | Dùng bước 1 của [hướng dẫn thực hành](HUONG_DAN_VPS_BAO_MAT_2_3.md) để khảo sát Ubuntu từ phiên root. Ghi lại CPU, RAM, đĩa, swap, cổng SSH thực nhận, ssh.socket, firewall, Docker, Tailscale Serve/Funnel, proxy giữ 80/443 và các cổng 3000/4000 | Có console cứu hộ, biết đường SSH là mạng công khai hay Tailscale, không có xung đột chưa xử lý |
| Ngay bây giờ | Xem Cloudflare zone `duonghieuduc.id.vn`, kiểm tra record `sneakerstore`, wildcard, chứng chỉ và các rule toàn zone. Lưu tình trạng website gốc và từng lab | Chưa sửa record khi có trùng tên. Chỉ dùng hostname shop đã chốt |
| Sau khảo sát | Thực hiện bước 2–3. Giữ nguyên phiên root, tạo user sudo cá nhân, thử key từ phiên mới qua 8686. Rà các tác vụ cũ cần root. Sao lưu cấu hình SSH và kiểm tra sshd trước reload. Kiểm tra UFW, firewall nhà cung cấp và Fail2ban theo cổng máy thực nhận | Đăng nhập mới và sudo thành công. Không tự khóa root trước khi đủ điều kiện. Không chạy `setup-vps.sh` trên máy dùng chung |
| Song song với phần 4 | Kiểm kê Docker, dung lượng, tên container, vị trí uploads, quyền tài khoản deploy. Nhờ phần 4 gửi public key riêng và xác nhận runner có đường vào máy. Không dùng host web proxied làm host SSH | Đã xác thực host key qua console. Phần 4 chưa cho deploy vào VPS tự động |
| Khi nhận image | Đối chiếu SHA, hai package cùng tag, xác nhận quyền pull. Nhờ phần 6 xác nhận sao lưu DB và ảnh trước khi cập nhật dữ liệu cũ. Tạo hoặc kiểm tra `/opt/sneakerstore/.env.prod` quyền 600. Chạy bước 4–5 | DB healthy, migration thành công, frontend và backend chạy nội bộ, sức khỏe DB báo up |
| Phối hợp phần 1 | Tạo admin bằng lệnh mục 2. Cấp chứng chỉ và cấu hình virtual host riêng, kiểm tra origin, sau đó mới mở bản ghi A tên sneakerstore qua Cloudflare. Đăng nhập trên HTTPS để nhập sản phẩm đầu tiên | Website và ảnh hoạt động, thử mua hàng và hủy đơn, kiểm tra lại lab |
| Nghiệm thu | Phần 4 xác nhận deploy, health và rollback trên staging. Phần 5 theo dõi. Phần 6 thử restore riêng. Phần 7 thử giới hạn 429 trên staging. Bạn kiểm tra certbot timer, gia hạn thử, Fail2ban, SSH, cổng DB và khả năng phục hồi | Lưu bằng chứng theo 14 mục trong hướng dẫn. Chỉ reboot khi đã thống nhất lịch với các lab |

## 2. Từ database mới tới đơn hàng đầu tiên

Dùng tài khoản deploy trong `/opt/sneakerstore` khi đã có file env thật, cấu hình production đúng commit và quyền pull. Đọc bước 4–5 trong hướng dẫn VPS trước để kiểm tra xung đột cổng và quyền ghi thư mục ảnh. Chạy từng lệnh, kiểm tra kết quả rồi mới chạy lệnh tiếp. Chỉ chạy một luồng triển khai. Nếu CD đã thực hiện migration và khởi động thành công thì chuyển thẳng đến kiểm tra health và tạo admin.

```bash
cd /opt/sneakerstore
docker compose --env-file .env.prod -f docker-compose.prod.yml config --quiet
docker compose --env-file .env.prod -f docker-compose.prod.yml config --images
docker compose --env-file .env.prod -f docker-compose.prod.yml pull backend frontend
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --wait postgres
docker compose --env-file .env.prod -f docker-compose.prod.yml run --rm --no-deps backend npx prisma migrate deploy
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --wait backend frontend
curl -fsS http://127.0.0.1:3000/frontend-health
curl -fsS http://127.0.0.1:4000/api/health/live
curl -fsS http://127.0.0.1:4000/api/health
```

Dừng khi có lỗi, xem log đã che thông tin nhạy cảm và không xóa volume. Các lệnh thủ công chưa ghi `.last_good_tag`. Thống nhất với phần 4 khi xác nhận bản ổn định đầu tiên.

**Tạo admin lần đầu** trong terminal SSH tương tác. Chỉ người được phép quản trị thực hiện, không dùng `-T`. Nếu đã có tài khoản admin phù hợp thì bỏ qua lệnh này.

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml exec backend npm run admin:create
```

Nhập họ tên, email, mật khẩu và xác nhận. Mật khẩu được ẩn. Email đã đăng ký sẽ bị từ chối, không đổi mật khẩu hoặc vai trò cũ. Không chạy `db:seed` trên VPS. Migration thành công có thể để cửa hàng trống.

1. Đăng nhập ở `/login` qua HTTPS. Mở `/admin/brands` để tạo thương hiệu, `/admin/categories` để tạo danh mục.
2. Mở `/admin/products/new`. Nhập tên, mô tả, giá, thương hiệu, danh mục, ảnh JPEG/PNG/WebP tối đa 5 MiB, 16 triệu điểm ảnh và một biến thể có SKU riêng, màu, size, tồn 5. Bật trạng thái bán.
3. Mở cửa sổ riêng tư, tạo khách, tìm sản phẩm, chọn đúng size, đặt COD số lượng 2. Xác nhận tồn còn 3, mã đơn chỉ xuất hiện một lần. Hủy đơn chờ xác nhận và đối chiếu tồn trở lại 5. Không dùng dữ liệu khách thật.
4. Tạo đơn thử khác, dùng admin đổi trạng thái và kiểm tra lịch sử phía khách. Kiểm tra ảnh vẫn đọc được sau khi tạo lại container trong môi trường thử. Nếu lỗi, đối chiếu quyền user node ở `/app/uploads` và thư mục host `/var/www/sneakerstore/uploads`.

## 3. Bản đồ chức năng và file ứng dụng

Đường dẫn backend dưới đây tính từ `backend/src/`, frontend tính từ `frontend/src/`. Danh sách file cho biết chức năng được triển khai ở đâu. Cột cuối phân biệt thử nghiệp vụ với chỉ kiểm tra trang trả HTTP.

| Chức năng | Backend | Frontend | Phạm vi đã thử cục bộ |
|---|---|---|---|
| Trang chủ, danh mục, gợi ý, lọc và chi tiết giày | `routes/storefront.ts`, `routes/products.ts` | `app/page.tsx`, `app/categories/`, `app/search/`, `app/products/`, `components/storefront/` | Trang, tìm kiếm, gợi ý, giá, ảnh và biến thể |
| Đăng ký, đăng nhập, đăng xuất và phiên khách | `routes/auth.ts`, `lib/auth.ts`, `middlewares/auth.ts` | `app/login/`, `app/register/`, `components/providers/store-provider.tsx` | Tạo khách, đăng nhập, gộp giỏ khách, phân quyền và thu hồi phiên |
| Khôi phục mật khẩu | `routes/auth.ts`, `lib/email.ts` | `app/forgot-password/`, `app/reset-password/` | Giả lập gửi thư, hết hạn, lỗi gửi và token một lần. Chưa gửi thư thật |
| Tài khoản, hồ sơ, địa chỉ, đổi mật khẩu | `routes/account.ts` | `app/account/` | Trang có phiên. Chromium đã lưu địa chỉ mới. Cần thử sửa hồ sơ, đổi mật khẩu và xóa địa chỉ |
| Giỏ, yêu thích, mã giảm giá | `routes/cart.ts`, `routes/wishlist.ts`, `routes/coupons.ts`, `lib/utils.ts` | `app/cart/`, `app/wishlist/`, `store/use-store.ts` | Thêm giỏ, vượt tồn, yêu thích, công thức giảm giá. Chưa thử hết điều kiện mã giảm giá |
| Đặt đơn, lịch sử, hủy, hoàn kho, biên nhận | `routes/orders.ts`, `routes/admin.ts`, `routes/storefront.ts` | `app/checkout/`, `app/account/orders/`, `components/storefront/cancel-order-button.tsx` | COD, gửi trùng, hủy đồng thời, tồn kho, quyền xem biên nhận. Chưa nghiệm thu cổng thanh toán ngoài |
| Quản trị sản phẩm, ảnh, thương hiệu, danh mục | `routes/admin.ts`, `routes/upload.ts`, `lib/validators.ts` | `app/admin/products/`, `app/admin/brands/`, `app/admin/categories/`, `components/admin/product-form.tsx` | Tạo mới, đọc, kiểm tra ảnh và quyền. Cần kiểm tra bằng tay sửa/xóa, ảnh sau deploy thật |
| Dashboard, khách hàng, đơn hàng | `routes/admin.ts`, `lib/utils.ts` | `app/admin/`, `components/admin/` | Trang admin, khóa và mở khóa khách, chuyển trạng thái, chặn yêu cầu sai quyền |
| Đánh giá, duyệt nhận xét, mã ưu đãi, banner và cấu hình | `routes/reviews.ts`, `routes/admin.ts` | `app/admin/reviews/`, `app/admin/coupons/`, `app/admin/banners/`, `app/admin/settings/` | Kiểm tra trang HTTP. Chưa thử hết các thao tác ghi |
| Thông tin cửa hàng, liên hệ, chính sách, SEO | `routes/storefront.ts` | `app/about/`, `app/contact/`, các trang chính sách, `app/sitemap.ts`, `app/robots.ts` | Trang, sitemap và robots trả HTTP |
| Kết nối dịch vụ, IP, giới hạn tần suất và health | `app.ts`, `index.ts`, `lib/rate-limit.ts`, `routes/health.ts` | `lib/api.ts`, `app/frontend-health/route.ts` | Health nội bộ, DB và thử proxy trong ứng dụng. Cần thử qua Nginx và Cloudflare thật |

Xem [danh mục đầy đủ](DANH_MUC_FILE_VA_CHUC_NANG.md) để đối chiếu từng trang, phương thức API, tệp nguồn, cấu hình và nhiệm vụ của từng thành viên.

## 4. Đã giải quyết những gì trong phiếu của người 1?

| Mục trong phiếu | Kết quả trên nhánh cục bộ | Việc cần xác minh sau khi triển khai |
|---|---|---|
| A · Khởi tạo admin | Tách khỏi seed, ẩn mật khẩu, từ chối email trùng. Thử tạo đúng một admin trên PostgreSQL mới. Chặn seed demo khi NODE_ENV là production. Giữ schema và migration hiện có | Tạo một admin hợp lệ và nhập dữ liệu cửa hàng đã được duyệt |
| B · Ảnh | Backend kiểm MIME, chữ ký, giải mã và mã hóa lại ảnh. Đã thử lỗi quyền, ảnh hỏng và ảnh hợp lệ. Bộ chọn ảnh sản phẩm và banner thống nhất định dạng | Thử ghi từ user node vào bind mount trên Ubuntu, đọc qua Nginx, kiểm tra lại sau khi tạo lại container |
| C · IP và giới hạn | Chuẩn hóa IP từ proxy cho API và SSR. Kiểm thử hai IP riêng, 429 và miễn giới hạn health. Nginx thử cục bộ định tuyến thành công | Kiểm tra dải Cloudflare, log và 429 qua hai nguồn thực, kiểm tra truy cập trở lại sau cửa sổ chờ |
| D · Đặt, hủy và hoàn kho | Thử đồng thời, tồn 5 → 3 → 5, chỉ một lịch sử hủy. Chặn hủy sai trạng thái và dùng lại giỏ đã đặt. Chặn xem biên nhận của người khác | Đối chiếu cùng kịch bản qua HTTPS sau khi cập nhật image |
| E · Quên mật khẩu | Đã tích hợp SMTP có TLS, token có hạn 60 phút, dùng một lần và thu hồi phiên cũ. Máy chủ thiếu SMTP báo chức năng chưa sẵn sàng. Đã thử bằng bộ gửi giả lập | Nếu trình diễn, bạn cấu hình nhà cung cấp mail và phần 1 xác minh hộp thư, link đúng host, hết hạn và dùng lại. Không chuyển link cho người khác |

**Hành vi biên nhận.** Người đăng nhập chỉ xem đơn thuộc tài khoản mình. Với khách vãng lai, trình duyệt vừa đặt giữ cookie ký cho đơn gần nhất trong 15 phút. Khi không lấy được biên nhận, trang hướng dẫn kiểm tra trước khi đặt lại. Mã đơn riêng lẻ không cấp quyền xem thông tin người nhận.

**Ai quản lý biến môi trường?** Phần 1 cung cấp tên biến, ý nghĩa, code đọc biến và lệnh migration. Bạn quản lý `/opt/sneakerstore/.env.prod` ở VPS, quyền 600 và đúng owner. Phần 4 quản lý GitHub Secrets và tag image. Tên miền build và cấu hình runtime phải cùng là `https://sneakerstore.duonghieuduc.id.vn`. Compose tự tạo `DATABASE_URL` và đặt `TRUST_SHOP_PROXY=true`. Giữ 3000/4000 trên loopback và PostgreSQL trong mạng Docker. Nếu dùng mail thì cấu hình `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. Xem bảng biến, cách sinh bí mật tại bước 4 trong [hướng dẫn VPS](HUONG_DAN_VPS_BAO_MAT_2_3.md).

Tham khảo [Express sau reverse proxy](https://expressjs.com/en/guide/behind-proxies/), [Nodemailer SMTP](https://nodemailer.com/smtp) và [OWASP về khôi phục mật khẩu](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).

## 5. Bằng chứng kiểm thử cục bộ ngày 14/12/2026

| Kiểm tra | Kết quả |
|---|---|
| Cài phụ thuộc và tạo Prisma Client | Thành công. Sau cập nhật, `npm audit --omit=dev` ở backend báo 0 tại thời điểm kiểm tra |
| Lint, TypeScript, build | Hai workspace build và kiểm tra kiểu đạt. Lint 0 lỗi, còn 14 cảnh báo frontend. Prisma 6 cảnh báo về vị trí cấu hình `package.json#prisma` trước khi nâng bản chính |
| Migration | Thử DB PostgreSQL 16 tách riêng và PostgreSQL 17 trong Docker. Lần chạy lại trên Docker không còn migration chờ. Không thay đổi schema |
| Vitest | 16/16 đạt, gồm test ghi dữ liệu cách ly. Chỉ bật `ALLOW_STORE_TEST_WRITES=true` cho DB thử riêng trong CI hoặc local, tuyệt đối không đặt trên VPS thật |
| `scripts/qa-e2e.mjs` | 56/56 kiểm tra HTTP đạt trên Next standalone và API thật cục bộ, gồm cả trang quản trị. Script có tạo dữ liệu, chỉ chạy với seed demo trên DB thử |
| Chromium | Đăng ký, lưu địa chỉ, danh sách, chi tiết, thêm giỏ, đặt hàng, đọc biên nhận. Mở biên nhận ở phiên khác không thấy địa chỉ hay thông báo thành công |
| Docker Linux | Build hai image Node 24, chạy API, DB, frontend trên mạng thử riêng. Health đạt, DB up, trang chủ 200. Đã chạy CLI tương tác tạo admin trong container và kiểm tra quyền ghi thư mục ảnh bên trong image |
| Nginx cục bộ | `nginx -t` đạt với chứng chỉ thử. Cảnh báo cú pháp cũ `listen ... http2` trên image stable. Khi thử luồng HTTP đã thay địa chỉ upstream loopback bằng tên container trong bản sao tạm. HTTP 301 về HTTPS, trang chủ, sản phẩm, trang xác nhận, API, health và đường dẫn ảnh thử trả 200 |

**Giới hạn nghiệm thu.** Đây là bằng chứng chạy trên máy phát triển. Chưa kết nối VPS, phát hành image qua GitHub Actions, kiểm tra firewall, DNS, chứng chỉ thật, SMTP thật, giới hạn tài nguyên VPS, khôi phục hoặc tải đồng thời trên hạ tầng thật. Các chức năng chỉ thử HTTP còn cần người 1 kiểm tra thao tác ghi và hiển thị, nhất là chỉnh sửa/xóa sản phẩm, đánh giá, banner, ưu đãi và cấu hình. Không có bằng chứng thanh toán trực tuyến qua nhà cung cấp ngoài. Đơn COD đã thử.

## 6. Lịch sử thay đổi theo nhóm file

Các mã dưới đây là commit cục bộ. Tệp được gom theo chức năng để những thay đổi phụ thuộc nhau đi cùng nhau. Dùng lệnh cuối mục để xem từng dòng trước và sau.

| Commit | Tệp hoặc nhóm tệp | Nội dung |
|---|---|---|
| `9e92302` | `.github/workflows/ci-cd.yml`, `infra/fail2ban/jail.local`, `infra/nginx/sneakerstore.conf`, `infra/scripts/setup-vps.sh`, khai báo biến production | Đồng bộ SSH 8686, cô lập hostname shop |
| `fa3db12` | `README.md` và năm tài liệu ban đầu trong `docs/` | Lưu phiếu phần 1 trước khi sửa và kế hoạch VPS ban đầu |
| `c8ea6eb` | `backend/package.json`, lockfile, `prisma/seed.ts`, `src/lib/create-admin.ts`, `src/scripts/create-admin.ts` trong backend | CLI tạo quản trị và khóa seed production, bổ sung thư viện |
| `4420d82` | `backend/src/routes/upload.ts`, `frontend/src/components/admin/product-form.tsx`, `frontend/src/app/admin/banners/page.tsx` | Kiểm tra ảnh server và bộ chọn ảnh trên giao diện |
| `57688be` | `docker-compose.prod.yml`, `backend/src/app.ts`, `backend/src/lib/rate-limit.ts`, `frontend/src/lib/api.ts` | Chuẩn hóa IP qua proxy và SSR |
| `e4a8786` | `backend/src/routes/orders.ts`, `admin.ts` cùng thư mục, `backend/src/__tests__/store.test.ts`, workflow CI | Bảo vệ đặt và hoàn kho đồng thời, thêm kiểm thử tích hợp |
| `417e72b` | `backend/src/lib/email.ts`, `backend/src/routes/auth.ts`, `backend/src/__tests__/recovery.test.ts`, hai trang forgot-password và reset-password | Gửi mail, đổi mật khẩu, kiểm tra token |
| `17e3c01` | `.gitignore`, `frontend/.dockerignore`, `frontend/eslint.config.mjs`, các file sinh tự động dưới `frontend/frontend/.next/` | Bỏ theo dõi kết quả build lồng nhau |
| `cf88870` | `backend/src/lib/auth.ts`, routes orders và storefront, store.test.ts, `frontend/src/app/checkout/success/page.tsx` | Giới hạn truy cập biên nhận theo người mua |
| `734eeb2` | `backend/package.json`, lockfile và `backend/Dockerfile` | Khóa bản vá phụ thuộc Prisma, hạn chế thư mục ghi trong image |
| `6c5c0ee` | `backend/src/__tests__/proxy.test.ts` | Kiểm tra hai IP, 429, health |
| `38eb6c7` | `frontend/src/app/checkout/success/page.tsx` | Chỉ báo thành công khi đọc được đơn hợp lệ |

**Xem lại trong PowerShell** tại thư mục gốc. Lệnh đầu trả mã chính xác của bản đang kiểm tra, kể cả khi đã có thêm commit tài liệu. Nếu nhóm đổi nhánh hoặc merge, đối chiếu lại SHA mà phần 4 dùng build.

```powershell
git rev-parse HEAD
git status -sb
git log --reverse --oneline bb69f45..HEAD
git log --reverse --name-status --format="%h %s" bb69f45..HEAD
git show --stat e4a8786
git show e4a8786 -- backend/src/routes/orders.ts
git log -p bb69f45..HEAD -- frontend/src/app/checkout/success/page.tsx
git show fa3db12:docs/PHAN_1_CONG_VIEC_CAN_SUA.md
```

**Bàn giao tiếp** bằng [kế hoạch giữa các thành viên](BAN_GIAO_SNEAKERSTORE.md). Để ChatGPT Web theo sát cấu hình, đính kèm bốn tài liệu Markdown được chỉ rõ ở mục 1 trong kế hoạch và dán [prompt](PROMPT_CHATGPT_WEB_2_3.txt). Chưa có xác nhận push, tag GHCR hay deploy thành công.
