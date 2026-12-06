import { createHash } from "node:crypto";
import sharp from "sharp";
import { storeBytes, readStored } from "@/lib/storage";
import { HttpError } from "@/lib/security";
import type { ResultDraft } from "./results-contracts";

export const RESULT_UPLOAD_LIMIT = 20 * 1024 * 1024;
export async function resultFormData(request: Request): Promise<FormData> {
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data;"))
    throw new HttpError(415, "Expected a screenshot upload form.");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "Result form is missing.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > RESULT_UPLOAD_LIMIT + 16000) {
      await reader.cancel();
      throw new HttpError(413, "Use a screenshot smaller than 20 MB.");
    }
    chunks.push(part.value);
  }
  try {
    return await new Response(new Uint8Array(Buffer.concat(chunks)), {
      headers: { "content-type": request.headers.get("content-type")! },
    }).formData();
  } catch {
    throw new HttpError(400, "The result upload could not be read.");
  }
}
export async function resultImageBytes(file: File): Promise<Buffer> {
  if (
    !file.size ||
    file.size > RESULT_UPLOAD_LIMIT ||
    !["image/png", "image/jpeg", "image/webp"].includes(file.type)
  )
    throw new HttpError(400, "Use a PNG, JPEG or WebP screenshot up to 20 MB.");
  let bytes: Buffer;
  try {
    bytes = await sharp(Buffer.from(await file.arrayBuffer()), {
      limitInputPixels: 68000000,
      animated: false,
    })
      .rotate()
      .resize({
        width: 2560,
        height: 2560,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 88 })
      .toBuffer();
  } catch {
    throw new HttpError(400, "This screenshot could not be decoded.");
  }
  if (bytes.length > 8 * 1024 * 1024)
    throw new HttpError(400, "The processed screenshot is too large.");
  return bytes;
}
export async function storeResultImage(
  file: File,
): Promise<NonNullable<ResultDraft["image"]>> {
  const bytes = await resultImageBytes(file);
  return {
    key: await storeBytes(bytes, "webp", "image/webp"),
    sha256: createHash("sha256").update(bytes).digest("hex"),
    size: bytes.length,
  };
}
export async function verifyResultImage(
  image: NonNullable<ResultDraft["image"]>,
): Promise<void> {
  try {
    const bytes = await readStored(image.key);
    if (createHash("sha256").update(bytes).digest("hex") !== image.sha256)
      throw new Error("Screenshot checksum changed");
  } catch {
    throw new HttpError(
      409,
      "The saved screenshot is missing or changed. Upload it again before publishing.",
    );
  }
}
