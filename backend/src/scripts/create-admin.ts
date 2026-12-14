import { input, password } from "@inquirer/prompts";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { createAdmin } from "../lib/create-admin.js";
import { prisma } from "../lib/prisma.js";

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("TTY required");
  }
  await createAdmin({
    name: await input({ message: "Họ tên quản trị viên" }),
    email: await input({ message: "Email" }),
    password: await password({ message: "Mật khẩu (ít nhất 8 ký tự, chữ hoa, chữ thường và số)" }),
    confirmPassword: await password({ message: "Nhập lại mật khẩu" }),
  });
  console.log("Đã tạo quản trị viên.");
}

main().catch((err: unknown) => {
  process.exitCode = 1;
  if (err instanceof ZodError) {
    console.error(err.issues[0]?.message);
  } else if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    console.error("Email đã tồn tại. Tài khoản cũ được giữ nguyên.");
  } else {
    console.error("Không thể tạo admin. Kiểm tra terminal tương tác, kết nối DB và migration.");
  }
}).finally(() => prisma.$disconnect());
