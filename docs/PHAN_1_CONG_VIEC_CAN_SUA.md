# SneakerStore · Phiếu công việc cho thành viên 1

**Phụ trách** frontend Next.js, backend Express, Prisma và chức năng bán hàng.
**Đầu ra** một commit chạy được trên database mới, có cách tạo quản trị viên, nhập sản phẩm và kiểm tra trọn luồng mua hàng.
**Website khi triển khai** https://sneakerstore.duonghieuduc.id.vn

Bản rà soát dựa trên nhánh `feat/cloud-architecture`, commit nền `bb69f4528665`. Các ô dưới đây là việc cần xác nhận. Chỉ đánh dấu sau khi đã sửa hoặc kiểm thử thành công.

## 1. Làm theo thứ tự nào?

| Thứ tự | Người thực hiện | Điều kiện chuyển bước |
|---|---|---|
| 1 | Bạn và phần 4 chốt nhánh, commit nền và database kiểm thử riêng. Phần 2–3 có thể khảo sát VPS song song | Đúng bản có `frontend/`, `backend/`, `infra/` và `docker-compose.prod.yml` |
| 2 | Bạn xử lý các mục A–D bên dưới. Chốt phạm vi gửi email ở mục E | Có cách khởi tạo dữ liệu an toàn và kết quả kiểm tra ứng dụng |
| 3 | Bạn chạy kiểm thử local, sửa lỗi, push nhánh và gửi SHA cho phần 2–3 và 4 | Gửi đủ thông tin ở mục 5. Chưa cần quyền SSH hoặc mật khẩu DB thật |
| 4 | Phần 4 build hai image từ cùng SHA. Bạn phối hợp xác nhận lệnh tạo admin chạy được trong image backend | Phần 4 giao tag và kết quả CI cho phần 2–3 |
| 5 | Phần 2–3 tạo env trên VPS, triển khai, chạy migration và thủ tục tạo admin. Bạn hướng dẫn nhập sản phẩm | Shop có HTTPS, API và database hoạt động, có sản phẩm còn hàng |
| 6 | Bạn cùng phần 2–3 kiểm tra lại trên HTTPS | Gửi kết quả, mã đơn thử, tồn kho trước và sau, lỗi còn mở |

**Phạm vi của bạn** là mã ứng dụng, migration và quy trình khởi tạo dữ liệu. Phần 2–3 giữ `.env.prod` thật, SSH 8686, Docker trên VPS, Nginx, DNS và TLS. Phần 4 giữ GitHub Secrets, build và deploy tự động. Nếu ứng dụng cần thêm biến, báo tên, mục đích, bắt buộc hay tùy chọn, thời điểm build hay chạy. Không gửi giá trị bí mật vào nhóm.

## 2. Những việc cần sửa trước khi công khai website

### A. Tách tạo admin và dữ liệu bán hàng khỏi seed demo

**Đọc** `backend/prisma/seed.ts`, `backend/src/lib/auth.ts`, `backend/package.json`, `backend/tsconfig.json` và `backend/Dockerfile`.

Seed hiện tạo tài khoản demo, in mật khẩu ra log và có thao tác thay ảnh sản phẩm, tạo lại banner. Chạy migration chỉ tạo cấu trúc database. Image backend cuối cùng cài bằng `npm ci --omit=dev` nên không thể dựa vào `tsx` chỉ có ở môi trường phát triển.

- [ ] Bỏ việc in mật khẩu admin và khách hàng trong seed. Giữ dữ liệu demo cho local và CI, chặn seed demo khi chạy production.
- [ ] Cung cấp lệnh tạo admin riêng chạy được trong image production. Một cách làm là thêm `backend/src/scripts/create-admin.ts` để TypeScript biên dịch vào `dist/scripts/` và đăng ký lệnh trong `backend/package.json`. Đây là đề xuất triển khai, repo hiện chưa có lệnh này.
- [ ] Nhập thông tin thật qua kênh riêng, ẩn mật khẩu khi nhập. Dùng hàm `hashPassword` hiện có. Không hardcode, không ghi mật khẩu trong tham số dòng lệnh, log, ảnh hoặc commit.
- [ ] Nếu email đã tồn tại, dừng và báo kết quả rõ ràng. Không tự nâng khách hàng thành admin hoặc đổi mật khẩu tài khoản cũ. Thử chạy lại và xác minh dữ liệu giữ nguyên.
- [ ] Chốt cách nhập danh mục đầu tiên. Cách đơn giản là vào trang quản trị, tạo thương hiệu, danh mục rồi thêm sản phẩm có ảnh, giá, màu, size và tồn kho. Nếu viết lệnh nhập riêng, chạy lại không được ghi đè đơn hàng, khách hàng hoặc tồn kho đang bán.
- [ ] Nếu thay đổi schema, commit cả `backend/prisma/schema.prisma` và migration mới trong `backend/prisma/migrations/`. Thử `npm run db:deploy` trên database thử **trống**. Không cần tạo migration mới nếu schema giữ nguyên.

**Bàn giao đạt khi** phần 2–3 có thể làm theo tài liệu trên một database mới, tạo được admin, đăng nhập, thêm sản phẩm và nhìn thấy sản phẩm ở cửa hàng mà không cần tài khoản demo. Gửi cú pháp chính xác đã chạy thử, thư mục chạy, cách nhập kín và kết quả mong đợi.

### B. Kiểm tra ảnh tải lên ở cả backend và giao diện

**Đọc** `backend/src/routes/upload.ts`, `frontend/src/components/admin/product-form.tsx` và `frontend/src/app/admin/banners/page.tsx`.

Backend hiện kiểm tra `file.mimetype`, nhận SVG và giới hạn 5 MiB. Hai màn hình quản trị đang cho chọn `image/*`.

- [ ] Thống nhất nhận JPEG, PNG và WebP. Tạm bỏ SVG tải lên nếu chưa có xử lý an toàn. Cập nhật thông báo lỗi và bộ lọc chọn tệp ở cả hai màn hình.
- [ ] Kiểm tra nội dung ảnh thật ở backend bằng thư viện đọc ảnh phù hợp. Từ chối file hỏng, sai định dạng hoặc vượt giới hạn trước khi lưu. Nếu thêm thư viện chạy production, cập nhật dependencies và lockfile.
- [ ] Giữ quyền admin, tên file ngẫu nhiên, đường dẫn trả về `/uploads/` và biến `UPLOAD_DIR`.
- [ ] Kiểm tra `POST /api/upload` với trường `file`. Chưa đăng nhập nhận 401, khách thường 403, admin gửi ảnh hợp lệ nhận 201 và URL xem được. File không hợp lệ không được lưu.

**Phối hợp phần 2–3** nếu ảnh tải lên thành công nhưng URL trả 404 hoặc ảnh mất sau khi tạo lại container. Backend ghi vào `/app/uploads`, Nginx đọc thư mục tương ứng trên VPS. Không sửa bằng cách cấp quyền 777.

### C. Thống nhất IP người dùng với phía reverse proxy

**Đọc** `backend/src/lib/rate-limit.ts`, `backend/src/app.ts` và `frontend/src/lib/api.ts`.

`getClientIp` đang ưu tiên các header IP trực tiếp. Nginx của shop đã được chỉnh để chuẩn hóa header khi chuyển tiếp. Next.js còn gọi thẳng `http://backend:4000` khi render phía máy chủ, nên luồng này cần kiểm tra riêng.

- [ ] Cùng phần 2–3 xác nhận đường đi thực tế của request từ trình duyệt và từ Next.js. Chỉ lấy IP theo chuỗi proxy đã xác minh. Không ưu tiên header do client tự khai.
- [ ] Dùng chung một cách xác định IP cho log, đăng nhập, đăng ký, đặt hàng và giới hạn API. Xác nhận hai khách có IP khác nhau không bị tính chung do IP container.
- [ ] Kiểm tra phản hồi 429 và khả năng truy cập lại sau thời gian chờ trong môi trường thử. Giữ giới hạn hoạt động. Không dùng endpoint health để thử vì chúng được miễn giới hạn.

### D. Kiểm tra hủy đơn và hoàn kho đúng một lần

**Đọc** `backend/src/routes/orders.ts` và `backend/src/routes/admin.ts`.

Cả hai luồng hủy hiện đọc trạng thái trước giao dịch rồi cập nhật đơn theo ID. Cần kiểm tra nguy cơ hoàn kho lặp khi khách và admin cùng xử lý. Đây là nhận xét khi đọc mã, chưa có kết quả tái hiện trên database.

- [ ] Bổ sung kiểm thử cho hủy đơn từ phía khách, phía admin và trường hợp hai thao tác trùng thời điểm trên cùng đơn thử.
- [ ] Bảo đảm chỉ thao tác chuyển trạng thái hợp lệ mới được hoàn tồn kho, giảm số đã bán và tạo lịch sử. Có thể cập nhật kèm điều kiện trạng thái cũ trong cùng giao dịch và kiểm tra số dòng đã thay đổi.
- [ ] Kiểm tra bằng một biến thể có tồn 5, mua 2 còn 3, hủy hợp lệ trở lại 5. Yêu cầu hủy lặp lại không được làm tồn lên 7 hoặc tạo thêm lịch sử hủy.

### E. Chốt phạm vi quên mật khẩu với nhóm

`backend/src/lib/email.ts` hiện trả `sent: false` kể cả khi đã khai báo SMTP. Chỉ điền biến môi trường chưa đủ để gửi thư.

- [ ] Nếu nhóm trình diễn chức năng này, tích hợp bộ gửi thực, kiểm tra nhận thư, đúng link HTTPS của shop, token hết hạn và không dùng lại được. Báo phần 2–3 danh sách tên biến cần cấu hình.
- [ ] Nếu ngoài phạm vi đồ án, ghi rõ chưa hỗ trợ và tránh hiển thị thông báo đã gửi thành công. Không dùng quên mật khẩu làm cách nhận admin đầu tiên.

## 3. Những phần đã có sẵn, kiểm tra trước khi sửa

| Hạng mục | Kết quả cần đạt |
|---|---|
| URL công khai | Phần 4 build với `NEXT_PUBLIC_APP_URL=https://sneakerstore.duonghieuduc.id.vn`. Phần 2–3 đặt cùng URL và `CORS_ORIGINS` trên VPS. Kiểm tra metadata, sitemap và liên kết không trỏ về localhost hoặc domain gốc |
| Frontend và API | Trình duyệt gọi `/api/...` cùng origin. SSR trong Docker dùng `BACKEND_INTERNAL_URL=http://backend:4000`. Không đưa địa chỉ nội bộ vào bundle trình duyệt |
| Phiên và phân quyền | Đăng nhập trên HTTPS, tải lại vẫn còn phiên, đăng xuất hết phiên. Cookie phiên có Secure và HttpOnly. Khách thường không vào được API quản trị |
| Health check | `GET /frontend-health` và `GET /api/health/live` trả 200. `GET /api/health` trả 200 với `"database":"up"` khi DB hoạt động. Giữ tên trường để phần 4 kiểm tra sau deploy |
| Docker | Giữ Dockerfile frontend và backend nếu build đạt. Phối hợp phần 4 thử image production vì môi trường chạy local có thêm thư viện phát triển |

Khi sửa Next.js, đọc `frontend/AGENTS.md` và hướng dẫn tương ứng trong `frontend/node_modules/next/dist/docs/` sau khi cài dependencies.

## 4. Kiểm thử trước khi gửi commit

Từ thư mục gốc repo, dùng Node.js 24 và PostgreSQL dành riêng cho local hoặc CI. Xác nhận `DATABASE_URL` không trỏ tới VPS hoặc dữ liệu dùng chung. Tách database kiểm tra khởi tạo production ở mục A khỏi database demo phục vụ bộ test.

### Chạy trên Windows PowerShell

Trên máy mới có Docker Desktop đang chạy, có thể dùng lệnh sau để chuẩn bị môi trường local và dữ liệu demo. Bỏ qua nếu đã có môi trường kiểm thử phù hợp.

```powershell
npm.cmd run setup:local
```

Chạy từng lệnh, dừng ở lỗi đầu tiên, sửa rồi chạy lại.

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

`backend/src/__tests__/core.test.ts` hiện yêu cầu ít nhất 20 sản phẩm chưa xóa, hơn 50 biến thể và ít nhất 2 sản phẩm có toàn bộ biến thể hết hàng trong DB test. Đây là điều kiện dữ liệu kiểm thử, không phải số lượng sản phẩm bắt buộc của shop thật.

### Kiểm thử thủ công

| Đánh dấu | Thao tác | Kết quả cần ghi nhận |
|---|---|---|
| ☐ | Đăng ký, đăng nhập, đăng xuất | Đúng tài khoản, phiên hoạt động và bị thu hồi |
| ☐ | Tìm kiếm, xem chi tiết và chọn size, màu | Ảnh, giá và số lượng đúng với biến thể đã chọn |
| ☐ | Thêm giỏ, đổi số lượng, đặt hàng COD | Tổng tiền đúng, tạo một đơn và trừ đúng số lượng |
| ☐ | Đặt vượt tồn kho | Bị từ chối, không tạo đơn lỗi, tồn kho không âm |
| ☐ | Admin xác nhận đơn và cập nhật trạng thái | Khách thấy trạng thái mới, lịch sử đúng, không trừ kho lần hai |
| ☐ | Hủy đơn đủ điều kiện và kiểm tra yêu cầu trùng | Hoàn kho đúng một lần theo mục D |
| ☐ | Admin tạo danh mục, thương hiệu, sản phẩm và tải ảnh | Sản phẩm xuất hiện ngoài cửa hàng, ảnh và tồn kho đúng |
| ☐ | Khóa và mở khóa tài khoản khách | Quyền truy cập thay đổi đúng, khách không có quyền admin |
| ☐ | Sau triển khai, thử lại mua hàng và ảnh trên HTTPS | Ghi mã đơn thử, thời điểm và tồn trước/sau. Phối hợp phần 2–3 xác nhận ảnh còn sau khi tạo lại container |

## 5. Mẫu bàn giao cho phần 2–3 và phần 4

Sao chép khối dưới vào nhóm, điền kết quả thực tế. Mục chưa làm ghi rõ **chưa kiểm thử** hoặc **đang chờ**. Không gửi mật khẩu, cookie, token, file env thật hoặc thông tin khách hàng.

```text
BÀN GIAO PHẦN 1 — SNEAKERSTORE
- Nhánh, link PR và SHA đã push
- Kết quả lint / typecheck / test / build và link log đã che bí mật
- Migration mới và kết quả thử trên DB trống
- Lệnh tạo admin đã thử trong image backend, cách nhập kín và kết quả khi chạy lại
- Cách tạo danh mục, thương hiệu, sản phẩm, size, màu và tồn kho đầu tiên
- Tên biến mới hoặc thay đổi, service sử dụng, bắt buộc hay tùy chọn, lúc build hay lúc chạy
- Kết quả kiểm tra upload, phân quyền, IP, mua hàng, hủy đơn và tồn kho
- Phạm vi gửi email, lỗi còn mở và người phụ trách
- Thời điểm sẵn sàng phối hợp test lại trên HTTPS
```

**Điểm bàn giao.** Gửi SHA và kết quả local khi sẵn sàng để phần 4 build. Sau khi có image, bổ sung kết quả chạy lệnh admin và migration trên DB thử cho phần 2–3. Sau khi có HTTPS, hoàn tất kiểm tra cuối cùng cùng người triển khai. Không cần chờ cả ba mốc mới thông báo tiến độ.
