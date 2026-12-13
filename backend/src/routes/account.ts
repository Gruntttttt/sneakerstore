import { Router } from "express";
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

    const existingCount = await prisma.address.count({ where: { userId: user.id } });
    const shouldBeDefault = parsed.data.isDefault || existingCount === 0;

    const address = await prisma.$transaction(async (tx) => {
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

    const existing = await prisma.address.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) {
      res.status(404).json({ error: "Không tìm thấy địa chỉ" });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (Object.keys(body).length === 1 && body.isDefault === true) {
      const updated = await prisma.$transaction(async (tx) => {
        await tx.address.updateMany({
          where: { userId: user.id },
          data: { isDefault: false },
        });
        return tx.address.update({
          where: { id },
          data: { isDefault: true },
        });
      });
      res.json({ address: updated });
      return;
    }

    const parsed = addressSchema.safeParse(body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ",
      });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (parsed.data.isDefault) {
        await tx.address.updateMany({
          where: { userId: user.id },
          data: { isDefault: false },
        });
      }
      return tx.address.update({
        where: { id },
        data: {
          receiverName: parsed.data.receiverName,
          phone: parsed.data.phone,
          street: parsed.data.street,
          ward: parsed.data.ward,
          province: parsed.data.province,
          isDefault: parsed.data.isDefault ?? existing.isDefault,
        },
      });
    });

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

    const existing = await prisma.address.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) {
      res.status(404).json({ error: "Không tìm thấy địa chỉ" });
      return;
    }

    await prisma.address.delete({ where: { id } });

    if (existing.isDefault) {
      const nextDefault = await prisma.address.findFirst({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
      });
      if (nextDefault) {
        await prisma.address.update({
          where: { id: nextDefault.id },
          data: { isDefault: true },
        });
      }
    }

    res.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/account/addresses/:id error:", error);
    res.status(500).json({ error: "Không thể xóa địa chỉ" });
  }
});

export default router;
