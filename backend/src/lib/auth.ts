import crypto from "node:crypto";
import type { Request, Response } from "express";
import { hash, verify } from "@node-rs/argon2";
import type { UserRole } from "@prisma/client";
import { prisma } from "./prisma.js";

export const SESSION_COOKIE_NAME = "sneakerstore_session";
export const GUEST_CART_COOKIE_NAME = "sneakerstore_guest_cart";
const RECEIPT_COOKIE = "sneakerstore_receipt";
const receiptKey = process.env.AUTH_SECRET || crypto.randomBytes(32);

function signReceipt(orderId: string, expires: number) {
  return crypto.createHmac("sha256", receiptKey).update(`${orderId}:${expires}`).digest("hex");
}

export function setGuestReceipt(res: Response, orderId: string) {
  const maxAge = 15 * 60_000;
  const expires = Date.now() + maxAge;
  res.cookie(RECEIPT_COOKIE, `${expires}.${signReceipt(orderId, expires)}`, {
    httpOnly: true, secure: isCookieSecure(), sameSite: "lax", path: "/", maxAge,
  });
}

export function hasGuestReceipt(req: Request, orderId: string) {
  const raw = req.cookies?.[RECEIPT_COOKIE];
  if (typeof raw !== "string" || !/^\d{13}\.[a-f0-9]{64}$/.test(raw)) return false;
  const [timestamp, signature] = raw.split(".");
  const expires = Number(timestamp);
  return expires > Date.now() && crypto.timingSafeEqual(
    Buffer.from(signature), Buffer.from(signReceipt(orderId, expires))
  );
}
const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  isLocked: boolean;
  avatarUrl: string | null;
}

function isCookieSecure(): boolean {
  if (process.env.COOKIE_SECURE === "true") return true;
  if (process.env.COOKIE_SECURE === "false") return false;
  return process.env.NODE_ENV === "production";
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, {
    memoryCost: 19456,
    timeCost: 2,
    outputLen: 32,
    parallelism: 1,
  });
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateSecureToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("hex");
}

export async function createSession(
  res: Response,
  userId: string,
  meta?: { userAgent?: string | null; ipAddress?: string | null }
): Promise<string> {
  const rawToken = generateSecureToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  await prisma.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
      userAgent: meta?.userAgent ?? null,
      ipAddress: meta?.ipAddress ?? null,
    },
  });

  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isCookieSecure(),
    path: "/",
    expires: expiresAt,
  });

  return rawToken;
}

export async function destroyCurrentSession(req: Request, res: Response): Promise<void> {
  const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  if (rawToken) {
    const tokenHash = hashToken(rawToken);
    await prisma.session.deleteMany({ where: { tokenHash } });
  }
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: isCookieSecure(),
    path: "/",
  });
}

export async function getCurrentUser(req: Request): Promise<AuthUser | null> {
  const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          isLocked: true,
          avatarUrl: true,
        },
      },
    },
  });

  if (!session) return null;
  if (session.expiresAt < new Date()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  if (session.user.isLocked) {
    return null;
  }

  return session.user;
}

export function getGuestCartToken(req: Request): string | null {
  return (req.cookies?.[GUEST_CART_COOKIE_NAME] as string | undefined) ?? null;
}

export function getOrCreateGuestCartToken(req: Request, res: Response): string {
  const existing = getGuestCartToken(req);
  if (existing) return existing;

  const token = generateSecureToken(24);
  res.cookie(GUEST_CART_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isCookieSecure(),
    path: "/",
    maxAge: SESSION_DURATION_MS,
  });
  return token;
}

export async function mergeGuestCartToUser(
  req: Request,
  res: Response,
  userId: string
): Promise<void> {
  const guestToken = getGuestCartToken(req);
  if (!guestToken) return;

  const guestCart = await prisma.cart.findUnique({
    where: { guestToken },
    include: { items: { include: { variant: true } } },
  });

  if (!guestCart || guestCart.items.length === 0) {
    if (guestCart) {
      await prisma.cart.delete({ where: { id: guestCart.id } }).catch(() => {});
    }
    res.clearCookie(GUEST_CART_COOKIE_NAME, { path: "/" });
    return;
  }

  const userCart = await prisma.cart.upsert({
    where: { userId },
    update: {},
    create: { userId },
  });

  for (const item of guestCart.items) {
    const existing = await prisma.cartItem.findUnique({
      where: {
        cartId_variantId: {
          cartId: userCart.id,
          variantId: item.variantId,
        },
      },
    });

    const maxQty = Math.max(0, item.variant.stock);
    if (maxQty === 0) continue;

    if (existing) {
      const mergedQty = Math.min(existing.quantity + item.quantity, maxQty);
      await prisma.cartItem.update({
        where: { id: existing.id },
        data: { quantity: mergedQty },
      });
    } else {
      await prisma.cartItem.create({
        data: {
          cartId: userCart.id,
          variantId: item.variantId,
          quantity: Math.min(item.quantity, maxQty),
        },
      });
    }
  }

  await prisma.cart.delete({ where: { id: guestCart.id } }).catch(() => {});
  res.clearCookie(GUEST_CART_COOKIE_NAME, { path: "/" });
}
