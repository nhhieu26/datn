// Nén ảnh ở trình duyệt trước khi gửi lên Server Action.
// Vercel giới hạn body request của function ở 4.5MB (next.config không nâng được),
// nên form nhiều ảnh chụp từ điện thoại (3–5MB/ảnh) sẽ bị 413 nếu gửi nguyên bản.

const SKIP_BELOW_BYTES = 600 * 1024;
// Chừa chỗ cho các field text và overhead multipart.
const TARGET_TOTAL_BYTES = 4 * 1024 * 1024;
const PASSES = [
  { maxSide: 1600, quality: 0.82 },
  { maxSide: 1280, quality: 0.72 },
  { maxSide: 1024, quality: 0.62 },
];

function isCompressible(file: File) {
  return file.type === "image/jpeg" || file.type === "image/png";
}

async function encodeJpeg(
  file: File,
  maxSide: number,
  quality: number
): Promise<File | null> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return null;
  }
  // PNG trong suốt → nền trắng thay vì đen khi chuyển JPEG.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality)
  );
  if (!blob) return null;
  const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
  return new File([blob], name, { type: "image/jpeg", lastModified: Date.now() });
}

/** Nén 1 ảnh; lỗi hoặc không nhỏ hơn thì trả lại file gốc (server vẫn validate như cũ). */
export async function compressImage(
  file: File,
  pass = PASSES[0],
  force = false
): Promise<File> {
  if (!isCompressible(file) || (!force && file.size <= SKIP_BELOW_BYTES)) return file;
  try {
    const out = await encodeJpeg(file, pass.maxSide, pass.quality);
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

/**
 * Trả FormData mới với mọi file ảnh đã được nén. Nếu tổng dung lượng vẫn vượt ngưỡng
 * thì nén lại mạnh hơn (giảm kích thước/chất lượng) tối đa vài lượt.
 */
export async function compressImagesInFormData(fd: FormData): Promise<FormData> {
  const entries = [...fd.entries()];
  const originals = new Map<number, File>();
  entries.forEach(([, value], i) => {
    if (value instanceof File && isCompressible(value)) originals.set(i, value);
  });
  if (originals.size === 0) return fd;

  const compressed = new Map<number, File>();
  for (let p = 0; p < PASSES.length; p++) {
    await Promise.all(
      [...originals].map(async ([i, file]) => {
        compressed.set(i, await compressImage(file, PASSES[p], p > 0));
      })
    );
    const total = [...compressed.values()].reduce((sum, f) => sum + f.size, 0);
    if (total <= TARGET_TOTAL_BYTES) break;
  }

  const out = new FormData();
  entries.forEach(([key, value], i) => {
    const file = compressed.get(i);
    if (file) out.append(key, file, file.name);
    else out.append(key, value);
  });
  return out;
}
