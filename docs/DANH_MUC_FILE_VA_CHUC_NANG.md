# SneakerStore · Danh mục chức năng và tệp nguồn

Đối chiếu mã trên nhánh `feat/cloud-architecture` ngày 14/12/2026. Bảng liệt kê những gì có trong mã. Xem [kết quả thực sự đã thử](PHAN_1_CONG_VIEC_CAN_SUA.md) trước khi đánh dấu đạt. Tất cả đường dẫn tính từ thư mục gốc của repo.

## 1. 36 trang Next.js

`[slug]` và `[id]` là tham số đường dẫn do Next.js đọc. Các trang quản trị cần quyền admin. Layout chỉ hỗ trợ điều hướng. API tự kiểm tra quyền.

| Trang | Mục đích | Tệp |
|---|---|---|
| `/about` | Giới thiệu | `frontend/src/app/about/page.tsx` |
| `/account/addresses` | Sổ địa chỉ giao hàng | `frontend/src/app/account/addresses/page.tsx` |
| `/account/orders/[id]` | Chi tiết đơn của khách | `frontend/src/app/account/orders/[id]/page.tsx` |
| `/account/orders` | Lịch sử mua hàng | `frontend/src/app/account/orders/page.tsx` |
| `/account` | Tổng quan tài khoản | `frontend/src/app/account/page.tsx` |
| `/account/profile` | Hồ sơ và đổi mật khẩu | `frontend/src/app/account/profile/page.tsx` |
| `/admin/banners` | Banner trang chủ | `frontend/src/app/admin/banners/page.tsx` |
| `/admin/brands` | Thương hiệu | `frontend/src/app/admin/brands/page.tsx` |
| `/admin/categories` | Danh mục | `frontend/src/app/admin/categories/page.tsx` |
| `/admin/coupons` | Mã giảm giá | `frontend/src/app/admin/coupons/page.tsx` |
| `/admin/customers` | Danh sách khách và trạng thái khóa | `frontend/src/app/admin/customers/page.tsx` |
| `/admin/orders/[id]` | Chi tiết đơn và cập nhật trạng thái | `frontend/src/app/admin/orders/[id]/page.tsx` |
| `/admin/orders` | Danh sách đơn | `frontend/src/app/admin/orders/page.tsx` |
| `/admin` | Tổng quan quản trị | `frontend/src/app/admin/page.tsx` |
| `/admin/products/[id]/edit` | Sửa sản phẩm và tồn theo biến thể | `frontend/src/app/admin/products/[id]/edit/page.tsx` |
| `/admin/products/new` | Thêm sản phẩm | `frontend/src/app/admin/products/new/page.tsx` |
| `/admin/products` | Danh sách sản phẩm | `frontend/src/app/admin/products/page.tsx` |
| `/admin/reviews` | Duyệt đánh giá | `frontend/src/app/admin/reviews/page.tsx` |
| `/admin/settings` | Cấu hình cửa hàng | `frontend/src/app/admin/settings/page.tsx` |
| `/cart` | Giỏ hàng | `frontend/src/app/cart/page.tsx` |
| `/categories/[slug]` | Danh mục theo đường dẫn | `frontend/src/app/categories/[slug]/page.tsx` |
| `/checkout` | Giao nhận và đặt hàng | `frontend/src/app/checkout/page.tsx` |
| `/checkout/success` | Xác nhận đơn khi có quyền xem | `frontend/src/app/checkout/success/page.tsx` |
| `/contact` | Liên hệ | `frontend/src/app/contact/page.tsx` |
| `/forgot-password` | Yêu cầu thư khôi phục | `frontend/src/app/forgot-password/page.tsx` |
| `/login` | Đăng nhập | `frontend/src/app/login/page.tsx` |
| `/` | Trang chủ | `frontend/src/app/page.tsx` |
| `/privacy-policy` | Chính sách riêng tư | `frontend/src/app/privacy-policy/page.tsx` |
| `/products/[slug]` | Chi tiết giày, chọn biến thể và thêm giỏ | `frontend/src/app/products/[slug]/page.tsx` |
| `/products` | Danh sách và bộ lọc | `frontend/src/app/products/page.tsx` |
| `/register` | Đăng ký | `frontend/src/app/register/page.tsx` |
| `/reset-password` | Đặt mật khẩu mới bằng token | `frontend/src/app/reset-password/page.tsx` |
| `/return-policy` | Chính sách đổi trả | `frontend/src/app/return-policy/page.tsx` |
| `/search` | Tìm kiếm | `frontend/src/app/search/page.tsx` |
| `/shipping-policy` | Chính sách vận chuyển | `frontend/src/app/shipping-policy/page.tsx` |
| `/wishlist` | Sản phẩm yêu thích | `frontend/src/app/wishlist/page.tsx` |

## 2. 68 thao tác Express trong 12 tệp định tuyến

Ghép tiền tố từ `backend/src/app.ts` với đường dẫn trong `backend/src/routes/`. Các tham số bắt đầu bằng `:` nhận giá trị từ tài nguyên thực tế. Xem middleware và schema trước khi thử thao tác ghi. Không dùng tài khoản, đơn hoặc DB thật để thử.

### Hồ sơ, đổi mật khẩu, địa chỉ

`backend/src/routes/account.ts`

```text
GET /api/account/overview
PATCH /api/account/profile
POST /api/account/change-password
GET /api/account/addresses
POST /api/account/addresses
PATCH /api/account/addresses/:id
DELETE /api/account/addresses/:id
```

### Quản trị cửa hàng, khách, tồn kho, đơn và nội dung

`backend/src/routes/admin.ts`

```text
GET /api/admin/dashboard
GET /api/admin/products
POST /api/admin/products
GET /api/admin/products/:id
PATCH /api/admin/products/:id
DELETE /api/admin/products/:id
GET /api/admin/orders
GET /api/admin/orders/:id
PATCH /api/admin/orders/:id
GET /api/admin/customers
PATCH /api/admin/customers/:id
GET /api/admin/categories
POST /api/admin/categories
PATCH /api/admin/categories/:id
DELETE /api/admin/categories/:id
GET /api/admin/brands
POST /api/admin/brands
PATCH /api/admin/brands/:id
DELETE /api/admin/brands/:id
GET /api/admin/coupons
POST /api/admin/coupons
PATCH /api/admin/coupons/:id
DELETE /api/admin/coupons/:id
GET /api/admin/reviews
PATCH /api/admin/reviews/:id
GET /api/admin/banners
POST /api/admin/banners
PATCH /api/admin/banners/:id
DELETE /api/admin/banners/:id
GET /api/admin/settings
PUT /api/admin/settings
```

### Đăng ký, phiên và khôi phục mật khẩu

`backend/src/routes/auth.ts`

```text
GET /api/auth/me
POST /api/auth/register
POST /api/auth/login
POST /api/auth/logout
POST /api/auth/forgot-password
POST /api/auth/reset-password
```

### Giỏ hàng theo phiên

`backend/src/routes/cart.ts`

```text
GET /api/cart
POST /api/cart
PATCH /api/cart/:itemId
DELETE /api/cart/:itemId
```

### Xác minh mã ưu đãi

`backend/src/routes/coupons.ts`

```text
POST /api/coupons/validate
```

### Trạng thái tiến trình và DB

`backend/src/routes/health.ts`

```text
GET /api/health/live
GET /api/health
```

### Tạo, đọc, hủy đơn

`backend/src/routes/orders.ts`

```text
GET /api/orders
POST /api/orders
GET /api/orders/:id
POST /api/orders/:id/cancel
```

### Tìm kiếm, gợi ý, lọc sản phẩm

`backend/src/routes/products.ts`

```text
GET /api/products/suggestions
GET /api/products
```

### Gửi đánh giá

`backend/src/routes/reviews.ts`

```text
POST /api/reviews
```

### Dữ liệu trang và biên nhận đơn

`backend/src/routes/storefront.ts`

```text
GET /api/storefront/home
GET /api/storefront/filters
GET /api/storefront/categories/:slug
GET /api/storefront/products/:slug
GET /api/storefront/settings
GET /api/storefront/sitemap
GET /api/storefront/orders/by-code/:code
```

### Ảnh sản phẩm và banner

`backend/src/routes/upload.ts`

```text
POST /api/upload
```

### Danh sách yêu thích

`backend/src/routes/wishlist.ts`

```text
GET /api/wishlist
POST /api/wishlist
```

## 3. Thành phần giao diện

| Tệp | Nhiệm vụ |
|---|---|
| `frontend/src/components/admin/customer-lock-toggle.tsx` | Khóa và mở khóa khách |
| `frontend/src/components/admin/order-status-updater.tsx` | Thao tác đổi trạng thái đơn |
| `frontend/src/components/admin/product-form.tsx` | Biểu mẫu thêm, sửa sản phẩm, ảnh và tồn |
| `frontend/src/components/admin/product-table-actions.tsx` | Thao tác trên từng sản phẩm |
| `frontend/src/components/admin/revenue-chart.tsx` | Biểu đồ doanh thu |
| `frontend/src/components/admin/review-moderation-actions.tsx` | Duyệt đánh giá |
| `frontend/src/components/admin/store-settings-form.tsx` | Sửa thông tin cửa hàng |
| `frontend/src/components/layout/backend-unavailable.tsx` | Thông báo API không sẵn sàng |
| `frontend/src/components/layout/footer.tsx` | Chân trang |
| `frontend/src/components/layout/header.tsx` | Điều hướng và tìm kiếm |
| `frontend/src/components/layout/site-chrome.tsx` | Bố cục cửa hàng |
| `frontend/src/components/providers/store-provider.tsx` | Nạp phiên, giỏ và danh sách yêu thích |
| `frontend/src/components/storefront/cancel-order-button.tsx` | Yêu cầu hủy đơn |
| `frontend/src/components/storefront/hero-section.tsx` | Banner nổi bật |
| `frontend/src/components/storefront/product-card.tsx` | Thẻ sản phẩm |
| `frontend/src/components/storefront/product-catalog.tsx` | Danh sách, lọc, phân trang |
| `frontend/src/components/storefront/product-detail-client.tsx` | Chọn màu, size, thêm vào giỏ |
| `frontend/src/components/ui/primitives.tsx` | Nút, ô nhập và thành phần giao diện dùng chung |

## 4. Dịch vụ và dữ liệu

| Tệp | Nhiệm vụ |
|---|---|
| `backend/src/index.ts` | Khởi động máy chủ API theo host và cổng. |
| `backend/src/app.ts` | Tạo Express, gắn middleware, CORS, log, giới hạn truy cập, routes và thư mục ảnh. |
| `backend/src/lib/auth.ts` | Hash mật khẩu, quản lý phiên, giỏ khách và cookie ký cho biên nhận. |
| `backend/src/lib/create-admin.ts` | Kiểm tra dữ liệu và tạo mới một admin. |
| `backend/src/scripts/create-admin.ts` | Giao diện lệnh tương tác với mật khẩu ẩn cho admin:create. |
| `backend/src/lib/email.ts` | Kiểm tra cấu hình SMTP và gửi liên kết đổi mật khẩu. |
| `backend/src/lib/env.ts` | Đọc biến cấu hình khi chạy Node cục bộ. |
| `backend/src/lib/prisma.ts` | Dùng Prisma Client kết nối PostgreSQL. |
| `backend/src/lib/rate-limit.ts` | Xác định IP từ Express và đếm yêu cầu theo cửa sổ thời gian. |
| `backend/src/lib/utils.ts` | Hàm tính giảm giá, định dạng và quy tắc trạng thái đơn. |
| `backend/src/lib/validators.ts` | Kiểm tra dữ liệu đầu vào bằng schema. |
| `backend/src/middlewares/auth.ts` | Yêu cầu phiên hoặc quyền quản trị trước khi xử lý API. |
| `backend/src/middlewares/error-handler.ts` | Chuẩn hóa phản hồi lỗi API. |
| `backend/prisma/schema.prisma` | Mô hình dữ liệu, khóa và quan hệ trong PostgreSQL. |
| `backend/prisma/migrations/20261204084026_init/migration.sql` | Khởi tạo cấu trúc DB. |
| `backend/prisma/migrations/migration_lock.toml` | Ghi nhận hệ quản trị DB của migration. |
| `backend/prisma/seed.ts` | Dữ liệu trình diễn cho môi trường thử. Cấm dùng khi triển khai thật. |
| `backend/src/__tests__/core.test.ts` | Kiểm thử nghiệp vụ, xác thực, giới hạn, DB và health. |
| `backend/src/__tests__/store.test.ts` | Thử quyền, ảnh, mua hàng, trừ và hoàn tồn, biên nhận, khóa khách. |
| `backend/src/__tests__/proxy.test.ts` | Tách lượt theo IP và kiểm tra miễn giới hạn với health. |
| `backend/src/__tests__/recovery.test.ts` | Thử khôi phục mật khẩu bằng SMTP giả lập. |
| `backend/vitest.config.ts` | Cấu hình chạy Vitest. |

## 5. Next.js và trạng thái trình duyệt

| Tệp | Nhiệm vụ |
|---|---|
| `frontend/src/app/layout.tsx` | Bố cục chính, metadata và provider. |
| `frontend/src/app/account/layout.tsx` | Khu vực tài khoản và điều hướng khách. |
| `frontend/src/app/admin/layout.tsx` | Bố cục và kiểm tra quyền vào khu quản trị. |
| `frontend/src/app/error.tsx` | Hiển thị khi dựng trang gặp lỗi. |
| `frontend/src/app/not-found.tsx` | Trang không tìm thấy tài nguyên. |
| `frontend/src/app/globals.css` | Kiểu hiển thị toàn website. |
| `frontend/src/app/favicon.ico` | Biểu tượng tab trình duyệt. |
| `frontend/src/app/frontend-health/route.ts` | Health riêng của Next.js, không xác nhận DB. |
| `frontend/src/app/robots.ts` | Quy tắc cho trình thu thập dữ liệu. |
| `frontend/src/app/sitemap.ts` | Danh sách URL phục vụ tìm kiếm. |
| `frontend/src/lib/api.ts` | Next.js gọi backend nội bộ, chuyển cookie và IP theo cấu hình, xử lý timeout. |
| `frontend/src/lib/types.ts` | Kiểu dữ liệu nhận từ API. |
| `frontend/src/lib/utils.ts` | Nhãn trạng thái, định dạng tiền và tiện ích giao diện. |
| `frontend/src/lib/validators.ts` | Kiểm tra biểu mẫu ở trình duyệt. |
| `frontend/src/store/use-store.ts` | Trạng thái Zustand và thao tác với API từ trình duyệt. |
| `frontend/next.config.ts` | Standalone build, ảnh, CSS và rewrite khi chạy trực tiếp. |
| `frontend/next-env.d.ts` | Khai báo kiểu do Next sinh tự động. |
| `frontend/public/` | Ảnh và biểu tượng tĩnh đi cùng image. Ảnh admin tải lên nằm riêng ở uploads. |

## 6. Hạ tầng và vận hành

| Tệp | Nhiệm vụ |
|---|---|
| `docker-compose.yml` | Chạy môi trường phát triển. |
| `docker-compose.prod.yml` | Chạy ba dịch vụ đã build, cổng loopback, mount dữ liệu, health và giới hạn tài nguyên. |
| `backend/Dockerfile` | Build TypeScript, tạo Prisma Client và chạy API dưới user node. |
| `frontend/Dockerfile` | Build website standalone với URL công khai, chạy dưới user node. |
| `infra/nginx/sneakerstore.conf` | Virtual host cho riêng shop, TLS, IP Cloudflare, chuyển hướng, proxy và log. |
| `infra/nginx/snippets/perf-cache-on.conf` | Bật nén và buffering. Cấu hình cache tĩnh còn nằm ở virtual host. |
| `infra/nginx/snippets/perf-cache-off.conf` | Tắt tối ưu theo kịch bản thử. |
| `infra/nginx/snippets/rate-limit-api-on.conf` | Giới hạn API chung. |
| `infra/nginx/snippets/rate-limit-strict-on.conf` | Giới hạn nhóm API nhạy cảm. |
| `infra/nginx/snippets/rate-limit-web-on.conf` | Giới hạn lượt và kết nối web. |
| `infra/nginx/snippets/rate-limit-off.conf` | Phục vụ so sánh trong môi trường thử riêng. |
| `infra/fail2ban/jail.local` | Cấu hình tham khảo cho sshd ở 8686, cần xác minh cổng thực nhận. |
| `infra/postgres/postgresql.conf` | Điều chỉnh tài nguyên PostgreSQL. |
| `infra/logrotate/sneakerstore` | Xoay log để quản lý dung lượng đĩa. |
| `.github/workflows/ci-cd.yml` | Phần 4 chạy CI, build, đẩy image và triển khai qua SSH. |
| `infra/scripts/setup-vps.sh` | Khởi tạo máy chuyên dụng. Không chạy trên VPS đang có lab. |
| `infra/scripts/deploy.sh` | Kéo bản phát hành, migrate, kiểm tra sức khỏe và quay lại tag ổn định nếu có. |
| `infra/scripts/monitor.sh` | Phần 5 theo dõi tài nguyên và dịch vụ. |
| `infra/scripts/toggle-demo.sh` | Đổi chế độ trình diễn trong môi trường thử riêng. |
| `infra/scripts/backup-db.sh` | Phần 6 sao lưu dữ liệu và cấu hình. Bảo vệ cả bí mật trong bản sao. |
| `infra/scripts/restore-db.sh` | Phần 6 khôi phục DB, phải thử trên DB cách ly trước. |
| `loadtest/auth-and-checkout.js` | Phần 7 mô phỏng xác thực và đặt hàng. |
| `loadtest/browse-and-search.js` | Mô phỏng xem và tìm sản phẩm. |
| `loadtest/rate-limit-test.js` | Kiểm tra phản hồi khi vượt giới hạn. |
| `loadtest/stress-test.js` | Kịch bản tăng tải trong môi trường được phép. |

## 7. Phát triển và bàn giao

| Tệp | Nhiệm vụ |
|---|---|
| `package.json` | Điều phối lệnh của hai workspace. |
| `scripts/setup-local.mjs` | Tạo cấu hình cục bộ nếu thiếu, kiểm tra DB local, chuẩn bị thư viện, migration và dữ liệu thử. |
| `scripts/qa-e2e.mjs` | Kiểm tra HTTP xuyên frontend và API trên dữ liệu thử. Có ghi đơn. |
| `scripts/fetch-real-images.mjs` | Lấy ảnh phục vụ dữ liệu trình diễn. |
| `scripts/generate-demo-assets.ts` | Tạo tài nguyên demo. |
| `.gitignore` | Loại bí mật và sản phẩm build khỏi Git. |
| `.gitattributes` | Quy định thuộc tính file và xuống dòng. |
| `bgiay.code-workspace` | Cấu hình workspace VS Code. |
| `README.md` | Hướng dẫn tổng quan. |
| `docs/BAN_GIAO_SNEAKERSTORE.md` | Thứ tự phối hợp với từng thành viên. |
| `docs/PHAN_1_CONG_VIEC_CAN_SUA.md` | Các thay đổi ứng dụng, kết quả kiểm thử và những việc cần xác nhận. |
| `docs/HUONG_DAN_VPS_BAO_MAT_2_3.md` | Chín bước thực hiện trên Ubuntu và danh sách bằng chứng. |
| `docs/PROMPT_CHATGPT_WEB_2_3.txt` | Nội dung dán vào cuộc trò chuyện mới. |
| `docs/CLOUD_DEPLOYMENT_AND_DEMO.md` | Kịch bản minh họa cho môi trường thử riêng. |
| `docs/ENV_KIEN_TRUC_VA_CHAY_THU.md` | Sơ đồ, cấu hình, kiểm thử và hai prompt cho ChatGPT Web. |
| `docs/DANH_MUC_FILE_VA_CHUC_NANG.md` | Tài liệu bạn đang đọc. |

## 8. Những tệp cấu hình lặp lại trong hai workspace

| Tệp hoặc vị trí | Nhiệm vụ |
|---|---|
| `backend/package.json` và `frontend/package.json` | Script và thư viện riêng của từng dịch vụ. |
| `package-lock.json` ở từng workspace | Khóa phiên bản để cài bằng npm ci. |
| `eslint.config.mjs` ở từng workspace | Luật lint và loại trừ file build. |
| `tsconfig.json` ở từng workspace và `backend/tsconfig.build.json` | Cấu hình kiểm tra kiểu và biên dịch API. |
| `.dockerignore` ở từng workspace | Hạn chế tệp đưa vào Docker build. |
| `AGENTS.md` ở gốc và trong frontend | Chỉ dẫn cho công cụ lập trình của dự án. |
| `.env`, `backend/.env` và `frontend/.env.local` | Được tạo riêng bằng `npm run env:local` trên máy dùng Docker. [Sơ đồ và cách chạy thử](ENV_KIEN_TRUC_VA_CHAY_THU.md). |
| `/opt/sneakerstore/.env.prod` | Bạn phụ trách phần 2–3 tạo trực tiếp trên máy đích. Không thuộc Git, không nằm trong gói gửi chat. |

Các API có thể trả kết quả khác nhau theo phiên, vai trò và dữ liệu. `/api/health/live` kiểm tra tiến trình, `/api/health` kiểm tra thêm kết nối DB. `/frontend-health` không nằm trong 68 thao tác Express. File ảnh tải lên ở `/uploads/` cũng không tính là API.
