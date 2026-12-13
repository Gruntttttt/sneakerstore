import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { requireAdminMiddleware } from "../middlewares/auth.js";

const router = Router();

const ALLOWED_MIME_TYPES: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/svg+xml": ".svg",
};

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
});

export function getUploadDir(): string {
  return process.env.UPLOAD_DIR || path.resolve(process.cwd(), "uploads");
}

router.post("/", requireAdminMiddleware, (req, res) => {
  upload.single("file")(req, res, async (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(400).json({ error: "Kích thước ảnh tối đa là 5MB." });
        return;
      }
      res.status(400).json({ error: "Lỗi tải tệp lên." });
      return;
    }
    if (err) {
      console.error("Upload middleware error:", err);
      res.status(500).json({ error: "Không thể tải ảnh lên" });
      return;
    }

    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: "Vui lòng chọn tệp hình ảnh." });
        return;
      }

      const ext = ALLOWED_MIME_TYPES[file.mimetype];
      if (!ext) {
        res.status(400).json({ error: "Chỉ hỗ trợ định dạng ảnh JPG, PNG, WEBP hoặc SVG." });
        return;
      }

      const fileName = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${ext}`;
      const uploadDir = getUploadDir();
      await fs.mkdir(uploadDir, { recursive: true });
      await fs.writeFile(path.join(uploadDir, fileName), file.buffer);

      res.status(201).json({ url: `/uploads/${fileName}` });
    } catch (error) {
      console.error("POST /api/upload error:", error);
      res.status(500).json({ error: "Không thể tải ảnh lên" });
    }
  });
});

export default router;
