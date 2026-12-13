"use client";

import { create } from "zustand";

export interface ClientUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: "CUSTOMER" | "ADMIN";
}

export interface CartItemDTO {
  id: string;
  variantId: string;
  productId: string;
  productSlug: string;
  productName: string;
  brandName: string;
  imageUrl: string;
  size: string;
  color: string;
  colorHex: string | null;
  sku: string;
  stock: number;
  unitPrice: number;
  basePrice: number;
  quantity: number;
  lineTotal: number;
}

interface StoreState {
  user: ClientUser | null;
  cartItems: CartItemDTO[];
  cartSubtotal: number;
  cartCount: number;
  wishlistIds: string[];
  initialized: boolean;
  setUser: (user: ClientUser | null) => void;
  refreshAuth: () => Promise<void>;
  refreshCart: () => Promise<void>;
  refreshWishlist: () => Promise<void>;
  refreshAll: () => Promise<void>;
  toggleWishlist: (productId: string) => Promise<{ ok: boolean; wished?: boolean; error?: string }>;
  addToCart: (variantId: string, quantity?: number) => Promise<{ ok: boolean; error?: string }>;
}

export const useStore = create<StoreState>((set, get) => ({
  user: null,
  cartItems: [],
  cartSubtotal: 0,
  cartCount: 0,
  wishlistIds: [],
  initialized: false,

  setUser: (user) => set({ user }),

  refreshAuth: async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        set({ user: data.user ?? null });
      }
    } catch {
      // ignore network error
    }
  },

  refreshCart: async () => {
    try {
      const res = await fetch("/api/cart", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        set({
          cartItems: data.items ?? [],
          cartSubtotal: data.subtotal ?? 0,
          cartCount: data.totalItems ?? 0,
        });
      }
    } catch {
      // ignore
    }
  },

  refreshWishlist: async () => {
    try {
      const res = await fetch("/api/wishlist", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        set({ wishlistIds: data.productIds ?? [] });
      }
    } catch {
      // ignore
    }
  },

  refreshAll: async () => {
    await Promise.all([get().refreshAuth(), get().refreshCart(), get().refreshWishlist()]);
    set({ initialized: true });
  },

  toggleWishlist: async (productId: string) => {
    const res = await fetch("/api/wishlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, error: data.error || "Vui lòng đăng nhập" };
    }
    const current = get().wishlistIds;
    const next = data.wished
      ? Array.from(new Set([...current, productId]))
      : current.filter((id) => id !== productId);
    set({ wishlistIds: next });
    return { ok: true, wished: data.wished };
  },

  addToCart: async (variantId: string, quantity = 1) => {
    const res = await fetch("/api/cart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ variantId, quantity }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, error: data.error || "Không thể thêm vào giỏ hàng" };
    }
    set({
      cartItems: data.items ?? [],
      cartSubtotal: data.subtotal ?? 0,
      cartCount: data.totalItems ?? 0,
    });
    return { ok: true };
  },
}));
