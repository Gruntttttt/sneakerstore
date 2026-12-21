"use client";

import { create } from "zustand";
import { requestJson, RequestError, requestMessage } from "@/lib/client-request";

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
  availability: "AVAILABLE" | "UNAVAILABLE" | "OUT_OF_STOCK" | "INSUFFICIENT_STOCK";
}

interface StoreState {
  user: ClientUser | null;
  cartItems: CartItemDTO[];
  cartSubtotal: number;
  cartCount: number;
  cartError: string | null;
  wishlistIds: string[];
  initialized: boolean;
  setUser: (user: ClientUser | null) => void;
  refreshAuth: () => Promise<void>;
  refreshCart: () => Promise<void>;
  refreshWishlist: () => Promise<void>;
  refreshAll: () => Promise<void>;
  toggleWishlist: (productId: string) => Promise<{ ok: boolean; wished?: boolean; error?: string; status?: number }>;
  addToCart: (variantId: string, quantity?: number) => Promise<{ ok: boolean; error?: string }>;
}

export const useStore = create<StoreState>((set, get) => ({
  user: null,
  cartItems: [],
  cartSubtotal: 0,
  cartCount: 0,
  cartError: null,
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
      const data = await requestJson<{ items: CartItemDTO[]; subtotal: number; totalItems: number }>("/api/cart", { cache: "no-store" });
      set({ cartItems: data.items, cartSubtotal: data.subtotal, cartCount: data.totalItems, cartError: null });
    } catch (error) {
      set({ cartError: requestMessage(error) });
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
    try {
      const data = await requestJson<{ wished: boolean }>("/api/wishlist", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId }),
      });
      set(({ wishlistIds }) => ({
        wishlistIds: data.wished ? [...new Set([...wishlistIds, productId])] : wishlistIds.filter((id) => id !== productId),
      }));
      return { ok: true, wished: data.wished };
    } catch (error) {
      const status = error instanceof RequestError ? error.status : undefined;
      if (status === 401) set({ user: null, wishlistIds: [] });
      return { ok: false, error: requestMessage(error), status };
    }
  },

  addToCart: async (variantId: string, quantity = 1) => {
    try {
      const data = await requestJson<{ items: CartItemDTO[]; subtotal: number; totalItems: number }>("/api/cart", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ variantId, quantity }),
      });
      set({ cartItems: data.items, cartSubtotal: data.subtotal, cartCount: data.totalItems, cartError: null });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: requestMessage(error) };
    }
  },
}));
