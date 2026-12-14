import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from "../lib/validators.js";
import {
  createSession,
  destroyCurrentSession,
  generateSecureToken,
  getCurrentUser,
  hashPassword,
  hashToken,
  mergeGuestCartToUser,
  verifyPassword,
} from "../lib/auth.js";
import { checkRateLimit, getClientIp } from "../lib/rate-limit.js";
import { getEmailConfigStatus, sendPasswordResetEmail } from "../lib/email.js";

const router = Router();

router.get("/me", async (req, res, next) => {
  try {
    const user = await getCurrentUser(req);
    res.json({ user });
  } catch (error) {
    next(error);
  }
});

router.post("/register", async (req, res) => {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`register:${ip}`, 10, 60_000);
    if (!rl.allowed) {
      res.status(429).json({
        error: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.",
      });
      return;
    }

    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ",
        issues: parsed.error.issues,
      });
      return;
    }

    const { name, email, phone, password } = parsed.data;
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      res.status(409).json({
        error: "Email này đã được đăng ký. Vui lòng sử dụng email khác hoặc đăng nhập.",
      });
      return;
    }

    const passwordHash = await hashPassword(password);
    const user = await prisma.user.create({
      data: {
        name,
        email,
        phone: phone || null,
        passwordHash,
        role: "CUSTOMER",
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
      },
    });

    await createSession(res, user.id, {
      userAgent: req.header("user-agent") ?? null,
      ipAddress: ip,
    });
    await mergeGuestCartToUser(req, res, user.id);

    res.status(201).json({ user });
  } catch (error) {
    console.error("Register error:", error);
    res.status(500).json({ error: "Không thể đăng ký tài khoản lúc này." });
  }
});

router.post("/login", async (req, res) => {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`login:${ip}`, 15, 60_000);
    if (!rl.allowed) {
      res.status(429).json({
        error: "Quá nhiều lần thử đăng nhập. Vui lòng thử lại sau 1 phút.",
      });
      return;
    }

    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Thông tin đăng nhập không hợp lệ",
      });
      return;
    }

    const { email, password } = parsed.data;
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      res.status(401).json({ error: "Email hoặc mật khẩu không chính xác." });
      return;
    }

    if (user.isLocked) {
      res.status(403).json({
        error: "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ bộ phận hỗ trợ.",
      });
      return;
    }

    const valid = await verifyPassword(user.passwordHash, password);
    if (!valid) {
      res.status(401).json({ error: "Email hoặc mật khẩu không chính xác." });
      return;
    }

    await createSession(res, user.id, {
      userAgent: req.header("user-agent") ?? null,
      ipAddress: ip,
    });
    await mergeGuestCartToUser(req, res, user.id);

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ error: "Đăng nhập thất bại. Vui lòng thử lại." });
  }
});

router.post("/logout", async (req, res) => {
  try {
    await destroyCurrentSession(req, res);
    res.json({ success: true });
  } catch (error) {
    console.error("Logout error:", error);
    res.status(500).json({ error: "Không thể đăng xuất" });
  }
});

router.post("/forgot-password", async (req, res) => {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`forgot:${ip}`, 5, 60_000);
    if (!rl.allowed) {
      res.status(429).json({
        error: "Quá nhiều yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau.",
      });
      return;
    }

    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Email không hợp lệ." });
      return;
    }

    const emailConfig = getEmailConfigStatus();
    if (!emailConfig.configured) {
      res.status(503).json({
        error:
          "Chức năng gửi email đặt lại mật khẩu chưa thể thực hiện vì dịch vụ SMTP chưa được cấu hình trên hệ thống.",
        emailConfigured: false,
      });
      return;
    }

    const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
    if (user && !user.isLocked) {
      const rawToken = generateSecureToken(32);
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });

      const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
      // Keep the token in a fragment, outside HTTP access logs.
      const resetUrl = new URL("/reset-password", appUrl);
      resetUrl.hash = new URLSearchParams({ token: rawToken }).toString();
      try {
        await sendPasswordResetEmail({ to: user.email, resetUrl: resetUrl.href });
      } catch {
        await prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
        console.error("Password reset email delivery failed");
      }
    }

    res.json({
      message:
        "Nếu tài khoản hợp lệ, hãy kiểm tra hộp thư và thư rác để nhận liên kết có hiệu lực trong 60 phút.",
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    res.status(500).json({ error: "Lỗi xử lý yêu cầu." });
  }
});

router.post("/reset-password", async (req, res) => {
  try {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ",
      });
      return;
    }

    const tokenHash = hashToken(parsed.data.token);
    const resetRecord = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
    });

    if (!resetRecord || resetRecord.usedAt || resetRecord.expiresAt < new Date()) {
      res.status(400).json({
        error: "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.",
      });
      return;
    }

    const newHash = await hashPassword(parsed.data.password);

    const changed = await prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: resetRecord.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (!consumed.count) return false;
      await tx.user.update({
        where: { id: resetRecord.userId },
        data: { passwordHash: newHash },
      });
      await tx.passwordResetToken.updateMany({
        where: { userId: resetRecord.userId, usedAt: null },
        data: { usedAt: new Date() },
      });
      await tx.session.deleteMany({ where: { userId: resetRecord.userId } });
      return true;
    });
    if (!changed) {
      res.status(400).json({ error: "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn." });
      return;
    }

    res.json({
      message: "Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại bằng mật khẩu mới.",
    });
  } catch (error) {
    console.error("Reset password error:", error);
    res.status(500).json({ error: "Không thể đặt lại mật khẩu." });
  }
});

export default router;
