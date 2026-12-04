# SneakerStore — Full-Stack E-Commerce Platform

**SneakerStore** là nền tảng thương mại điện tử bán giày sneaker, giày chạy bộ và giày thời trang nam nữ được xây dựng hoàn chỉnh gồm **Website mua sắm cho khách hàng** và **Dashboard quản trị cho Admin**.

## 1. Công nghệ sử dụng

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Motion (`motion/react`), React Hook Form + Zod, Zustand, Sonner, Recharts.
- **Backend:** Next.js Route Handlers (REST API), Server Components, Zod validation, Rate Limiting.
- **Database:** PostgreSQL 17 + Prisma ORM (`prisma@6`, 22 bảng quan hệ có migration & seed).
- **Authentication & Security:**
  - Hệ thống xác thực tự quản lý lưu session bảo mật trong bảng `sessions` (PostgreSQL) kèm cookie `HttpOnly`, `SameSite=Lax`, `Secure` (production) thay cho `next-auth@beta` để đảm bảo tương thích tuyệt đối với Next.js 16.5 & React 19.3.
  - Mật khẩu băm bằng **Argon2id** (`@node-rs/argon2`).
  - Phân quyền `CUSTOMER` và `ADMIN` kiểm tra chặt chẽ ở Backend & Server Layouts.
- **Testing:** Vitest (unit + database integration tests).

## 2. Yêu cầu môi trường

- Node.js >= 20 (khuyến nghị Node 24)
- PostgreSQL 16+ (cài đặt trực tiếp hoặc chạy qua `docker compose up -d`)

## 3. Hướng dẫn cài đặt & chạy Localhost

```bash
# 1. Cài đặt dependencies
npm install

# 2. Tạo file biến môi trường từ mẫu
cp .env.example .env
# Cập nhật DATABASE_URL nếu cần (mặc định: postgresql://postgres:postgres@localhost:5432/sneakerstore?schema=public)

# 3. (Tùy chọn) Khởi chạy PostgreSQL bằng Docker nếu chưa cài Postgres trên máy
docker compose up -d

# 4. Chạy migration và tạo dữ liệu mẫu (24 sản phẩm giày demo + biến thể + banner + mã giảm giá)
npx prisma migrate dev
npm run db:seed

# 5. Khởi chạy môi trường development
npm run dev
```

Truy cập:
- Website khách hàng: http://localhost:3000
- Trang quản trị Admin: http://localhost:3000/admin

## 4. Tài khoản thử nghiệm (Demo Seed)

| Vai trò | Email | Mật khẩu |
| --- | --- | --- |
| **Admin** | `admin@sneakerstore.vn` | `Admin@Sneaker2026!` |
| **Customer (Demo)** | `customer@sneakerstore.vn` | `Customer@123!` |

> **Lưu ý bảo mật Production:** Trước khi đưa lên Internet, hãy thay đổi `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `AUTH_SECRET` mạnh (tối thiểu 32 ký tự ngẫu nhiên) và không sử dụng mật khẩu mặc định.

### Mã giảm giá mẫu để thử nghiệm
- `WELCOME10`: Giảm 10% (tối đa 250.000₫) cho đơn từ 1.000.000₫.
- `SNEAKER200K`: Giảm trực tiếp 200.000₫ cho đơn từ 2.000.000₫.
- `EXPIRED50`: Mã đã hết hạn (dùng kiểm thử lỗi).

## 5. Các lệnh kiểm tra chất lượng

```bash
npm run typecheck   # Kiểm tra TypeScript
npm run lint        # Kiểm tra ESLint
npm test            # Chạy Vitest unit + integration tests
npm run build       # Kiểm tra build production
```

## 6. Cấu hình dịch vụ mở rộng (Tùy chọn)

- **Email Quên mật khẩu (SMTP):** Thiết lập `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` trong `.env`. Khi chưa cấu hình, hệ thống sẽ báo rõ trạng thái chưa cấu hình SMTP thay vì giả lập gửi thành công.
- **Cổng thanh toán trực tuyến (VNPay / MoMo):** Hiện kích hoạt mặc định thanh toán khi nhận hàng (**COD**). VNPay và MoMo được thiết kế sẵn trong schema & backend và chỉ kích hoạt khi có đủ cấu hình khóa tích hợp trong `.env`.
- **Upload ảnh:** Hỗ trợ upload ảnh thực tế lưu vào `/public/uploads` (kiểm tra định dạng JPG/PNG/WEBP/SVG và dung lượng tối đa 5MB), có thể mở rộng sang Cloudinary bằng biến môi trường `CLOUDINARY_*`.

## 7. Chuẩn bị đưa lên Production

1. Triển khai PostgreSQL managed (Neon, Supabase, RDS hoặc VPS PostgreSQL).
2. Cấu hình biến môi trường production (`DATABASE_URL`, `AUTH_SECRET`, `NEXT_PUBLIC_APP_URL`, `SMTP_*`).
3. Chạy `npx prisma migrate deploy` để áp dụng migration.
4. Build và khởi chạy bằng `npm run build && npm start` (hoặc deploy lên Vercel / Docker).
5. Đổi mật khẩu tài khoản Admin ngay sau lần đăng nhập đầu tiên.
