import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { forgotPasswordSchema } from "@/lib/validators";
import { generateSecureToken, hashToken } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { getEmailConfigStatus, sendPasswordResetEmail } from "@/lib/email";

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit(`forgot:${ip}`, 5, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Quá nhiều yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau." },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = forgotPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Email không hợp lệ." }, { status: 400 });
    }

    const emailConfig = getEmailConfigStatus();
    if (!emailConfig.configured) {
      return NextResponse.json(
        {
          error:
            "Chức năng gửi email đặt lại mật khẩu chưa thể thực hiện vì dịch vụ SMTP chưa được cấu hình trên hệ thống.",
          emailConfigured: false,
        },
        { status: 503 }
      );
    }

    const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
    if (user && !user.isLocked) {
      const rawToken = generateSecureToken(32);
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });

      const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
      const resetUrl = `${appUrl}/reset-password?token=${rawToken}`;
      const result = await sendPasswordResetEmail({ to: user.email, resetUrl });
      if (!result.sent) {
        return NextResponse.json(
          { error: result.error || "Không thể gửi email đặt lại mật khẩu." },
          { status: 503 }
        );
      }
    }

    // Generic message so we never reveal whether an email exists
    return NextResponse.json({
      message:
        "Nếu email tồn tại trong hệ thống, liên kết đặt lại mật khẩu (hiệu lực 60 phút) đã được gửi.",
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    return NextResponse.json({ error: "Lỗi xử lý yêu cầu." }, { status: 500 });
  }
}
