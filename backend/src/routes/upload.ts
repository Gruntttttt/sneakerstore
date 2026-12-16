import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import sharp from "sharp";
import { requireAdminMiddleware } from "../middlewares/auth.js";
import { GateRejectedError, imageGate, sendBusy } from "../lib/admission.js";

const router = Router();

const ALLOWED_MIME_TYPES: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

function envInt(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

// Uploads whose body may be held in memory at once: the one being decoded plus the gate queue.
// Further uploads get 503 BEFORE multer reads their body, so buffers cannot pile up in the 224 MiB API.
const MAX_PENDING_UPLOADS =
  envInt("UPLOAD_MAX_CONCURRENCY", 1) + envInt("UPLOAD_MAX_QUEUE", 4);
// libvips stops a decode/re-encode that runs longer than this and frees its memory.
const PROCESS_TIMEOUT_SECONDS = envInt("UPLOAD_PROCESS_TIMEOUT_S", 20);
let pendingUploads = 0;

class ImageTimeoutError extends Error {}
class ClientGoneError extends Error {}

async function normalizeImage(file: Express.Multer.File) {
  const bytes = file.buffer;
  const mime = bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ? "image/jpeg"
    : bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? "image/png"
    : bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP" ? "image/webp"
    : null;
  if (!mime || mime !== file.mimetype) return null;
  // Decode and re-encode only bounded raster images, stripping embedded metadata.
  const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: "warning" });
  let output: Buffer;
  try {
    output = await image.rotate().timeout({ seconds: PROCESS_TIMEOUT_SECONDS }).toBuffer();
  } catch (error) {
    if (error instanceof Error && /timeout/i.test(error.message)) throw new ImageTimeoutError(error.message);
    return null;
  }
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
  if (pendingUploads >= MAX_PENDING_UPLOADS) {
    sendBusy(res, 5);
    return;
  }
  pendingUploads += 1;
  // "close" fires once on every outcome (response sent, client aborted, error): the slot is always freed.
  res.once("close", () => {
    pendingUploads -= 1;
  });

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

      let image: Awaited<ReturnType<typeof normalizeImage>>;
      try {
        // One image decode at a time (16 MP JPEG ~ 50 MB of pixels); others wait briefly or get 503.
        image = await imageGate.run(() => {
          // A client that gave up while queued gets no decode: the slot goes to the next upload.
          if (res.destroyed || res.writableEnded) throw new ClientGoneError();
          return normalizeImage(file);
        });
      } catch (error) {
        if (error instanceof ClientGoneError) return;
        if (error instanceof GateRejectedError || error instanceof ImageTimeoutError) {
          sendBusy(res, 5);
          return;
        }
        image = null;
      }
      if (!image) {
        res.status(400).json({ error: "Ảnh phải là JPG, PNG hoặc WebP hợp lệ, tối đa 5 MB và 16 megapixel." });
        return;
      }
      // Client gone during the decode: nobody will reference this file, so it is not written.
      if (res.destroyed) return;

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
