import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import sharp from "sharp";
import { requireAdminMiddleware } from "../middlewares/auth.js";

const router = Router();

const ALLOWED_MIME_TYPES: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

async function normalizeImage(file: Express.Multer.File) {
  const bytes = file.buffer;
  const mime = bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ? "image/jpeg"
    : bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? "image/png"
    : bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP" ? "image/webp"
    : null;
  if (!mime || mime !== file.mimetype) return null;
  // Decode and re-encode only bounded raster images, stripping embedded metadata.
  const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: "warning" });
  const output = await image.rotate().toBuffer();
  if (output.length > MAX_FILE_SIZE) return null;
  return { output, ext: ALLOWED_MIME_TYPES[mime] };
}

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

      const image = await normalizeImage(file).catch(() => null);
      if (!image) {
        res.status(400).json({ error: "Ảnh phải là JPG, PNG hoặc WebP hợp lệ, tối đa 5 MB và 16 megapixel." });
        return;
      }

      const fileName = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${image.ext}`;
      const uploadDir = getUploadDir();
      await fs.mkdir(uploadDir, { recursive: true });
      await fs.writeFile(path.join(uploadDir, fileName), image.output, { flag: "wx" });

      res.status(201).json({ url: `/uploads/${fileName}` });
    } catch (error) {
      console.error("POST /api/upload error:", error);
      res.status(500).json({ error: "Không thể tải ảnh lên" });
    }
  });
});

export default router;
