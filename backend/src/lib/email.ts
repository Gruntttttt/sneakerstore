import nodemailer from "nodemailer";

export function getEmailConfigStatus() {
  const port = Number(process.env.SMTP_PORT || 587);
  const configured = Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS &&
    process.env.SMTP_FROM && Number.isInteger(port) && port > 0 && port <= 65535
  );
  return { configured, port };
}

export async function sendPasswordResetEmail(params: { to: string; resetUrl: string }) {
  const { configured, port } = getEmailConfigStatus();
  if (!configured) throw new Error("SMTP unavailable");
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 8000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  await transport.sendMail({
    from: process.env.SMTP_FROM,
    to: params.to,
    subject: "Đặt lại mật khẩu SneakerStore",
    text: [
      "Mở liên kết dưới đây để đặt lại mật khẩu SneakerStore trong vòng 60 phút.",
      params.resetUrl,
      "Liên kết chỉ dùng được một lần. Nếu bạn không yêu cầu, hãy bỏ qua thư này.",
    ].join("\n\n"),
  });
}
