import type { Request, Response, NextFunction } from "express";
import { getCurrentUser, type AuthUser } from "../lib/auth.js";

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export async function requireAuthMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Vui lòng đăng nhập" });
      return;
    }
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

export async function requireAdminMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Vui lòng đăng nhập" });
      return;
    }
    if (user.role !== "ADMIN") {
      res.status(403).json({ error: "Bạn không có quyền truy cập chức năng quản trị" });
      return;
    }
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}
