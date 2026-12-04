export interface EmailConfigStatus {
  configured: boolean;
  provider?: string;
}

export function getEmailConfigStatus(): EmailConfigStatus {
  const configured = Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
  );
  return {
    configured,
    provider: configured ? process.env.SMTP_HOST : undefined,
  };
}

export async function sendPasswordResetEmail(params: {
  to: string;
  resetUrl: string;
}): Promise<{ sent: boolean; configured: boolean; error?: string }> {
  const status = getEmailConfigStatus();
  if (!status.configured) {
    // Per specification: do NOT fake email delivery when SMTP is not configured.
    return {
      sent: false,
      configured: false,
      error:
        "Dịch vụ gửi email (SMTP) chưa được cấu hình trên máy chủ. Vui lòng thiết lập SMTP_HOST, SMTP_USER, SMTP_PASS trong tệp .env.",
    };
  }

  // If SMTP is configured, integrate nodemailer or transactional API here.
  // Keeping this explicit so operators see exact status.
  return {
    sent: false,
    configured: true,
    error: `SMTP (${params.to}) chưa được gắn transporter thực tế. Vui lòng cài đặt nodemailer hoặc Resend API.`,
  };
}
