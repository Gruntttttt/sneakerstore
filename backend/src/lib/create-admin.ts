import { prisma } from "./prisma.js";
import { registerSchema } from "./validators.js";
import { hashPassword } from "./auth.js";

export async function createAdmin(input: unknown) {
  const { name, email, password } = registerSchema.parse(input);
  // The unique email constraint also protects concurrent first-run commands.
  return prisma.user.create({
    data: { name, email, role: "ADMIN", passwordHash: await hashPassword(password) },
    select: { id: true },
  });
}
