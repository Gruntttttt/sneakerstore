import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { calculateCouponDiscount } from "../lib/utils.js";
import { couponIssue } from "../lib/coupon-rules.js";

const router = Router();

const validateCouponSchema = z.object({
  code: z.string().trim().min(1).toUpperCase(),
  subtotal: z.number().int().min(0),
});

router.post("/validate", async (req, res) => {
  try {
    const parsed = validateCouponSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Vui lòng nhập mã giảm giá hợp lệ." });
      return;
    }

    const { code, subtotal } = parsed.data;
    const coupon = await prisma.coupon.findUnique({ where: { code } });
    const issue = couponIssue(coupon, subtotal);
    if (!coupon?.isActive || issue) {
      res.status(coupon?.isActive ? 400 : 404).json({ error: issue });
      return;
    }

    const discountAmount = calculateCouponDiscount(coupon, subtotal);
    res.json({
      valid: true,
      coupon: {
        id: coupon.id,
        code: coupon.code,
        description: coupon.description,
        type: coupon.type,
        value: coupon.value,
      },
      discountAmount,
    });
  } catch (error) {
    console.error("POST /api/coupons/validate error:", error);
    res.status(500).json({ error: "Không thể kiểm tra mã giảm giá." });
  }
});

export default router;
