import type { Request, Response, NextFunction } from "express";

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  console.error("[Backend Error]", err);
  if (res.headersSent) return;

  if (err && typeof err === "object" && "type" in err && (err as { type: string }).type === "entity.parse.failed") {
    res.status(400).json({ error: "Dữ liệu JSON gửi lên không hợp lệ" });
    return;
  }

  res.status(500).json({ error: "Đã xảy ra lỗi hệ thống trên máy chủ API" });
}
