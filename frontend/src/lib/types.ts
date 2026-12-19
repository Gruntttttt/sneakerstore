export type UserRole = "CUSTOMER" | "ADMIN";
export type Gender = "MEN" | "WOMEN" | "UNISEX";
export type OrderStatus =
  | "PENDING"
  | "CONFIRMED"
  | "PREPARING"
  | "SHIPPING"
  | "DELIVERED"
  | "CANCELLED";
export type PaymentMethod = "COD" | "VNPAY" | "MOMO" | "BANK_TRANSFER";
export type PaymentStatus = "UNPAID" | "PAID" | "FAILED" | "REFUNDED";
export type CouponType = "PERCENTAGE" | "FIXED";
export type ReviewStatus = "PUBLISHED" | "HIDDEN" | "FLAGGED";
export type BannerPosition = "HERO" | "PROMO" | "COLLECTION";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  isLocked?: boolean;
  avatarUrl?: string | null;
}

export interface BannerDTO {
  id: string;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  linkUrl: string | null;
  ctaText: string | null;
  position: BannerPosition;
  sortOrder: number;
  isActive: boolean;
}

export interface BrandDTO {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  isActive?: boolean;
}

export interface CategoryDTO {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  isActive?: boolean;
}

export interface ProductCardDTO {
  id: string;
  name: string;
  slug: string;
  basePrice: number;
  salePrice: number | null;
  catalogPrice: number;
  catalogPriceVaries: boolean;
  isFeatured: boolean;
  isBestSeller: boolean;
  ratingAvg: number;
  ratingCount: number;
  brand: { name: string; slug: string };
  images: { url: string; alt: string | null }[];
  variants: { stock: number }[];
}

export interface OrderItemDTO {
  id: string;
  productId: string | null;
  variantId: string | null;
  productName: string;
  brandName: string;
  productImage: string | null;
  sku: string;
  size: string;
  color: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderStatusHistoryDTO {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  note: string | null;
  createdAt: string;
  changedBy?: { name: string; role: UserRole } | null;
}

export interface OrderDTO {
  id: string;
  orderCode: string;
  userId: string | null;
  receiverName: string;
  receiverPhone: string;
  receiverEmail: string;
  shippingAddress: string;
  ward: string;
  province: string;
  note: string | null;
  subtotal: number;
  discountAmount: number;
  shippingFee: number;
  totalAmount: number;
  couponCode: string | null;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  createdAt: string;
  items: OrderItemDTO[];
  statusHistory?: OrderStatusHistoryDTO[];
}
