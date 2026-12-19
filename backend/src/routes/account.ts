import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { hashPassword, verifyPassword } from "../lib/auth.js";
import {
  addressSchema,
  changePasswordSchema,
  profileSchema,
} from "../lib/validators.js";
import {
  requireAuthMiddleware,
  type AuthenticatedRequest,
} from "../middlewares/auth.js";

const router = Router();
router.use(requireAuthMiddleware);

router.get("/overview", async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const [orderCount, addressCount, wishlistCount, recentOrders] = await Promise.all([
      prisma.order.count({ where: { userId: user.id } }),
      prisma.address.count({ where: { userId: user.id } }),
      prisma.wishlist.count({ where: { userId: user.id } }),
      prisma.order.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: 5,
        include: { items: true },
      }),
    ]);

    res.json({ user, orderCount, addressCount, wishlistCount, recentOrders });
  } catch (error) {
    console.error("GET /api/account/overview error:", error);
    res.status(500).json({ error: "Không thể tải tổng quan tài khoản" });
  }
});

router.patch("/profile", async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ",
      });
      return;
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        name: parsed.data.name,
        phone: parsed.data.phone || null,
      },
      select: { id: true, name: true, email: true, phone: true, role: true },
    });

    res.json({ user: updated });
  } catch (error) {
    console.error("PATCH /api/account/profile error:", error);
    res.status(500).json({ error: "Không thể cập nhật thông tin" });
  }
});

router.post("/change-password", async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ",
      });
      return;
    }

    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    if (!dbUser) {
      res.status(404).json({ error: "Tài khoản không tồn tại" });
      return;
    }

    const valid = await verifyPassword(dbUser.passwordHash, parsed.data.currentPassword);
    if (!valid) {
      res.status(400).json({ error: "Mật khẩu hiện tại không chính xác." });
      return;
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: newHash },
    });

    res.json({ message: "Đổi mật khẩu thành công." });
  } catch (error) {
    console.error("POST /api/account/change-password error:", error);
    res.status(500).json({ error: "Không thể đổi mật khẩu" });
  }
});

// All address mutations for an account acquire the same existing row first.
async function lockAddressBook(tx: Prisma.TransactionClient, userId: string) {
  await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
}

async function ensureDefaultAddress(tx: Prisma.TransactionClient, userId: string) {
  const current = await tx.address.findFirst({
    where: { userId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    select: { id: true, isDefault: true },
  });
  if (current && !current.isDefault) {
    await tx.address.update({ where: { id: current.id }, data: { isDefault: true } });
  }
}

router.get("/addresses", async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const addresses = await prisma.address.findMany({
      where: { userId: user.id },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });
    res.json({ addresses });
  } catch (error) {
    console.error("GET /api/account/addresses error:", error);
    res.status(500).json({ error: "Không thể tải địa chỉ" });
  }
});

router.post("/addresses", async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const parsed = addressSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Địa chỉ không hợp lệ",
      });
      return;
    }

    const address = await prisma.$transaction(async (tx) => {
      await lockAddressBook(tx, user.id);
      const existingCount = await tx.address.count({ where: { userId: user.id } });
      const shouldBeDefault = parsed.data.isDefault || existingCount === 0;
      if (shouldBeDefault) {
        await tx.address.updateMany({
          where: { userId: user.id, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.address.create({
        data: {
          userId: user.id,
          receiverName: parsed.data.receiverName,
          phone: parsed.data.phone,
          street: parsed.data.street,
          ward: parsed.data.ward,
          province: parsed.data.province,
          isDefault: shouldBeDefault,
        },
      });
    });

    res.status(201).json({ address });
  } catch (error) {
    console.error("POST /api/account/addresses error:", error);
    res.status(500).json({ error: "Không thể thêm địa chỉ" });
  }
});

router.patch("/addresses/:id", async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const defaultOnly = req.body && Object.keys(req.body).length === 1 && req.body.isDefault === true;
    const parsed = defaultOnly ? { success: true as const, data: { isDefault: true } } : addressSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ",
      });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      await lockAddressBook(tx, user.id);
      const existing = await tx.address.findFirst({ where: { id, userId: user.id } });
      if (!existing) return null;
      if (parsed.data.isDefault) {
        await tx.address.updateMany({
          where: { userId: user.id },
          data: { isDefault: false },
        });
      }
      await tx.address.update({
        where: { id },
        data: {
          ...parsed.data,
          isDefault: parsed.data.isDefault ?? existing.isDefault,
        },
      });
      await ensureDefaultAddress(tx, user.id);
      return tx.address.findUniqueOrThrow({ where: { id } });
    });
    if (!updated) {
      res.status(404).json({ error: "Không tìm thấy địa chỉ" });
      return;
    }

    res.json({ address: updated });
  } catch (error) {
    console.error("PATCH /api/account/addresses/:id error:", error);
    res.status(500).json({ error: "Không thể cập nhật địa chỉ" });
  }
});

router.delete("/addresses/:id", async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const deleted = await prisma.$transaction(async (tx) => {
      await lockAddressBook(tx, user.id);
      const result = await tx.address.deleteMany({ where: { id, userId: user.id } });
      if (!result.count) return false;
      await ensureDefaultAddress(tx, user.id);
      return true;
    });
    if (!deleted) {
      res.status(404).json({ error: "Không tìm thấy địa chỉ" });
      return;
    }

    res.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/account/addresses/:id error:", error);
    res.status(500).json({ error: "Không thể xóa địa chỉ" });
  }
});

export default router;
