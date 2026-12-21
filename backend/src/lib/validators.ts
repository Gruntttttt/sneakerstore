import { z } from "zod";

export const passwordSchema = z
  .string()
  .min(8, "Mật khẩu phải có ít nhất 8 ký tự")
  .regex(/[A-Z]/, "Mật khẩu phải chứa ít nhất 1 chữ in hoa")
  .regex(/[a-z]/, "Mật khẩu phải chứa ít nhất 1 chữ thường")
  .regex(/[0-9]/, "Mật khẩu phải chứa ít nhất 1 chữ số");

export const registerSchema = z
  .object({
    name: z.string().trim().min(2, "Họ tên phải có ít nhất 2 ký tự").max(100),
    email: z.string().trim().email("Email không hợp lệ").toLowerCase(),
    phone: z
      .string()
      .trim()
      .regex(/^(0|\+84)[0-9]{9,10}$/, "Số điện thoại không hợp lệ")
      .optional()
      .or(z.literal("")),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Mật khẩu xác nhận không khớp",
    path: ["confirmPassword"],
  });

export const loginSchema = z.object({
  email: z.string().trim().email("Email không hợp lệ").toLowerCase(),
  password: z.string().min(1, "Vui lòng nhập mật khẩu"),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Email không hợp lệ").toLowerCase(),
});

export const resetPasswordSchema = z
  .object({
    token: z.string().min(10, "Token không hợp lệ"),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Mật khẩu xác nhận không khớp",
    path: ["confirmPassword"],
  });

export const profileSchema = z.object({
  name: z.string().trim().min(2, "Họ tên phải có ít nhất 2 ký tự").max(100),
  phone: z
    .string()
    .trim()
    .regex(/^(0|\+84)[0-9]{9,10}$/, "Số điện thoại không hợp lệ")
    .optional()
    .or(z.literal("")),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Vui lòng nhập mật khẩu hiện tại"),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Mật khẩu xác nhận không khớp",
    path: ["confirmPassword"],
  });

export const addressSchema = z.object({
  receiverName: z.string().trim().min(2, "Vui lòng nhập tên người nhận").max(100),
  phone: z
    .string()
    .trim()
    .regex(/^(0|\+84)[0-9]{9,10}$/, "Số điện thoại không hợp lệ"),
  street: z.string().trim().min(3, "Vui lòng nhập địa chỉ cụ thể").max(200),
  ward: z.string().trim().min(2, "Vui lòng nhập phường/xã").max(100),
  province: z.string().trim().min(2, "Vui lòng nhập tỉnh/thành phố").max(100),
  isDefault: z.boolean().optional(),
});

export const checkoutQuoteSchema = z.object({
  couponCode: z.string().trim().max(50).optional(),
});

export const checkoutIntentSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(100),
});

export const checkoutSchema = checkoutQuoteSchema.extend({
  receiverName: z.string().trim().min(2, "Vui lòng nhập họ tên người nhận").max(100),
  receiverPhone: z
    .string()
    .trim()
    .regex(/^(0|\+84)[0-9]{9,10}$/, "Số điện thoại không hợp lệ"),
  receiverEmail: z.string().trim().email("Email không hợp lệ"),
  shippingAddress: z.string().trim().min(3, "Vui lòng nhập địa chỉ giao hàng").max(250),
  ward: z.string().trim().min(2, "Vui lòng nhập phường/xã").max(100),
  province: z.string().trim().min(2, "Vui lòng nhập tỉnh/thành phố").max(100),
  note: z.string().trim().max(500).optional().or(z.literal("")),
  paymentMethod: z.enum(["COD", "VNPAY", "MOMO", "BANK_TRANSFER"]).default("COD"),
  quoteId: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  idempotencyKey: checkoutIntentSchema.shape.idempotencyKey.optional(),
});

export const reviewSchema = z.object({
  productId: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(120).optional().or(z.literal("")),
  comment: z.string().trim().min(5, "Nhận xét cần ít nhất 5 ký tự").max(1000),
});

export const imageUrlSchema = z.string().trim().max(2000).refine((value) => {
  if (/\s|\\/.test(value)) return false;
  if (/^\/(?!\/)/.test(value)) {
    const url = new URL(value, "https://asset.invalid");
    return url.pathname === value && url.origin === "https://asset.invalid";
  }
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
}, "URL ảnh phải là đường dẫn nội bộ hoặc địa chỉ HTTP/HTTPS hợp lệ.");

export const productFormSchema = z.object({
  inventoryVersion: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  name: z.string().trim().min(2, "Tên sản phẩm tối thiểu 2 ký tự").max(200),
  slug: z.string().trim().min(2).max(200).optional(),
  shortDesc: z.string().trim().max(300).optional().or(z.literal("")),
  description: z.string().trim().min(10, "Mô tả tối thiểu 10 ký tự"),
  gender: z.enum(["MEN", "WOMEN", "UNISEX"]),
  basePrice: z.coerce.number().int().min(10000, "Giá bán phải lớn hơn 10.000₫"),
  salePrice: z.coerce.number().int().min(0).optional().nullable(),
  brandId: z.string().min(1, "Chọn thương hiệu"),
  categoryId: z.string().min(1, "Chọn danh mục"),
  isFeatured: z.boolean().default(false),
  isBestSeller: z.boolean().default(false),
  isActive: z.boolean().default(true),
  seoTitle: z.string().trim().max(160).optional().or(z.literal("")),
  seoDescription: z.string().trim().max(320).optional().or(z.literal("")),
  images: z
    .array(
      z.object({
        url: imageUrlSchema,
        alt: z.string().optional(),
        isPrimary: z.boolean().optional(),
      })
    )
    .min(1, "Cần ít nhất 1 hình ảnh sản phẩm"),
  variants: z
    .array(
      z.object({
        id: z.string().optional(),
        sku: z.string().trim().min(2),
        size: z.string().trim().min(1),
        color: z.string().trim().min(1),
        colorHex: z.string().optional().nullable(),
        stock: z.coerce.number().int().min(0),
        priceOverride: z.coerce.number().int().min(0).optional().nullable(),
        isActive: z.boolean().default(true),
      })
    )
    .min(1, "Cần ít nhất 1 biến thể size/màu"),
});

export const couponFields = z.object({
  code: z.string().trim().min(3).max(40).toUpperCase(),
  description: z.string().trim().max(250).optional().or(z.literal("")),
  type: z.enum(["PERCENTAGE", "FIXED"]),
  value: z.coerce.number().int().min(1).max(2147483647),
  maxDiscount: z.coerce.number().int().min(0).max(2147483647).optional().nullable(),
  minOrderValue: z.coerce.number().int().min(0).max(2147483647).default(0),
  usageLimit: z.coerce.number().int().min(1).max(2147483647).optional().nullable(),
  startsAt: z.string().min(1),
  expiresAt: z.string().min(1),
  isActive: z.boolean().default(true),
});

export const couponSchema = couponFields.refine((data) => data.type !== "PERCENTAGE" || data.value <= 100, {
  path: ["value"], message: "Mức giảm phần trăm tối đa là 100.",
});
