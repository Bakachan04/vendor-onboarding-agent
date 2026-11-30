// Phone photos are usually 3–8 MB, over the 4 MB per-file cap (Assumption 9). The browser shrinks them
// before upload: longest side 2000 px, JPEG. That is plenty for OCR and well under the cap.
// The server-side 4 MB check stays as the backstop (DECISIONS #12).
//
// The trigger is bytes, not pixels. An image of 1 MB or less is uploaded byte-for-byte untouched, whatever
// its dimensions (an A4 scan at 200 dpi is 1654x2339). That matters: a fixture is recognised by its SHA-256
// (Stage 3 hash gate), and re-encoding would change the hash. Larger images are resized and re-encoded,
// aiming for 1 MB each so that four photos still fit under the 4.4 MB per-submission cap.

export const MAX_SIDE = 2000;
export const TARGET_BYTES = 1_000_000;
const QUALITIES = [0.85, 0.75, 0.65, 0.55];

export type Dimensions = { width: number; height: number };
export type Resized = { from: Dimensions & { bytes: number }; to: Dimensions & { bytes: number } };

/** Scale (w, h) so the longest side is at most `max`, keeping the aspect ratio. Never enlarges. */
export function fitWithin(width: number, height: number, max = MAX_SIDE): Dimensions {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Only touch a file when it is heavy. Small files keep their exact bytes (and so their SHA-256). */
export function needsShrink(bytes: number, target = TARGET_BYTES) {
  return bytes > target;
}

export function jpegName(name: string) {
  return `${name.replace(/\.(jpe?g|png)$/i, "") || "photo"}.jpg`;
}

/**
 * Browser only. Returns the original file when it is small or can't be decoded (the server then decides),
 * otherwise a JPEG at most 2000 px on the longest side. Re-encoding also drops EXIF metadata such as GPS location.
 */
export async function shrinkImage(file: File, target = TARGET_BYTES): Promise<{ file: File; resized?: Resized }> {
  if (file.type !== "image/jpeg" && file.type !== "image/png") return { file };
  if (!needsShrink(file.size, target)) return { file };

  let bitmap: ImageBitmap;
  try {
    // "from-image" applies the EXIF rotation, so a portrait phone photo stays upright.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return { file };
  }

  try {
    const to = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = to.width;
    canvas.height = to.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { file };
    ctx.fillStyle = "#ffffff"; // transparent PNG areas become white, not black, in JPEG
    ctx.fillRect(0, 0, to.width, to.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, to.width, to.height);

    let blob: Blob | null = null;
    for (const q of QUALITIES) {
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", q));
      if (blob && blob.size <= target) break; // else try a lower quality; the 4 MB check is the backstop
    }
    if (!blob) return { file };

    const out = new File([blob], jpegName(file.name), { type: "image/jpeg", lastModified: Date.now() });
    return {
      file: out,
      resized: {
        from: { width: bitmap.width, height: bitmap.height, bytes: file.size },
        to: { ...to, bytes: out.size },
      },
    };
  } finally {
    bitmap.close();
  }
}
