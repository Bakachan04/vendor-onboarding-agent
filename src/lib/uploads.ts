// Upload rules (CLAUDE.md security notes; SPEC.md §3): allowed types are decided by the file's
// own bytes, never its name, extension or the browser's Content-Type. Uploads are never rendered as HTML.

export type AllowedMime = "application/pdf" | "image/jpeg" | "image/png";

export function sniffMime(bytes: Uint8Array): AllowedMime | null {
  const b = bytes;
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return "application/pdf"; // %PDF-
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (
    b.length >= 8 &&
    b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
    b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a
  )
    return "image/png";
  return null;
}

// Vercel caps a function request body at 4.5 MB, so the whole submission must fit under it.
export const MAX_FILE_BYTES = 4_000_000;
export const MAX_TOTAL_BYTES = 4_400_000;

export const SLOTS = {
  gst_certificate: { label: "GST registration certificate", required: true },
  gst_declaration: { label: "Declaration of non-registration under GST", required: false },
  pan_card: { label: "PAN card", required: true },
  bank_proof: { label: "Cancelled cheque or bank letter", required: true },
  msme_certificate: { label: "Udyam (MSME) certificate", required: false },
} as const;
export type Slot = keyof typeof SLOTS;
