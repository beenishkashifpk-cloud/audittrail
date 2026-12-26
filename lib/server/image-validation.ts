import "server-only";

import crypto from "node:crypto";

export const MAX_EVIDENCE_BYTES = 4 * 1024 * 1024; // 4 MiB (safe below Vercel Hobby 4.5 MB & Supabase 5 MB)
export const MIN_IMAGE_DIMENSION = 64;
export const MAX_IMAGE_DIMENSION = 8192;

export type AllowedImageMime = "image/jpeg" | "image/png" | "image/webp";

export interface ValidatedImageResult {
  mimeType: AllowedImageMime;
  extension: "jpg" | "png" | "webp";
  fileSizeBytes: number;
  width: number;
  height: number;
  sha256: string;
}

export class ImageValidationError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function parsePngDimensions(buf: Uint8Array): { width: number; height: number } | null {
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A, IHDR chunk starts at byte 12 ("IHDR")
  if (buf.length < 24) return null;
  if (
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47 ||
    buf[4] !== 0x0d ||
    buf[5] !== 0x0a ||
    buf[6] !== 0x1a ||
    buf[7] !== 0x0a
  ) {
    return null;
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  return { width, height };
}

function parseJpegDimensions(buf: Uint8Array): { width: number; height: number } | null {
  if (buf.length < 11 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return null;
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let offset = 2;
  while (offset + 3 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= buf.length) break;
    const marker = buf[offset];
    offset += 1;

    // Standalone markers without length
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > buf.length) break;
    const segmentLength = view.getUint16(offset, false);
    if (segmentLength < 2 || offset + segmentLength > buf.length) {
      return null;
    }

    // Start of Frame markers containing height/width
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSof) {
      if (segmentLength < 7 || offset + 7 > buf.length) return null;
      const height = view.getUint16(offset + 3, false);
      const width = view.getUint16(offset + 5, false);
      return { width, height };
    }

    offset += segmentLength;
  }
  return null;
}

function parseWebpDimensions(buf: Uint8Array): { width: number; height: number } | null {
  if (buf.length < 30) return null;
  const riff = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
  const webp = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]);
  if (riff !== "RIFF" || webp !== "WEBP") return null;

  const chunk = String.fromCharCode(buf[12], buf[13], buf[14], buf[15]);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  if (chunk === "VP8X") {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width, height };
  }

  if (chunk === "VP8L" && buf[20] === 0x2f) {
    const bits = view.getUint32(21, true);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }

  if (chunk === "VP8 " && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
    const width = view.getUint16(26, true) & 0x3fff;
    const height = view.getUint16(28, true) & 0x3fff;
    return { width, height };
  }

  return null;
}

/**
 * Validates actual uploaded bytes (magic header, decoded dimensions, and size cap)
 * without trusting client-declared MIME types or filenames.
 * Computes exact SHA-256 on the raw uploaded bytes.
 */
export function validateUploadedImageBytes(bytes: Uint8Array): ValidatedImageResult {
  if (!bytes || bytes.byteLength === 0) {
    throw new ImageValidationError("EMPTY_FILE", "Uploaded photo is empty.");
  }

  if (bytes.byteLength > MAX_EVIDENCE_BYTES) {
    throw new ImageValidationError(
      "FILE_TOO_LARGE",
      `Photo exceeds maximum allowed size (${Math.round(MAX_EVIDENCE_BYTES / (1024 * 1024))} MB).`
    );
  }

  let mimeType: AllowedImageMime | null = null;
  let extension: "jpg" | "png" | "webp" | null = null;
  let dims: { width: number; height: number } | null = null;

  const png = parsePngDimensions(bytes);
  if (png) {
    mimeType = "image/png";
    extension = "png";
    dims = png;
  } else {
    const jpeg = parseJpegDimensions(bytes);
    if (jpeg) {
      mimeType = "image/jpeg";
      extension = "jpg";
      dims = jpeg;
    } else {
      const webp = parseWebpDimensions(bytes);
      if (webp) {
        mimeType = "image/webp";
        extension = "webp";
        dims = webp;
      }
    }
  }

  if (!mimeType || !extension || !dims) {
    throw new ImageValidationError(
      "INVALID_IMAGE_FILE",
      "Unsupported or malformed image file. Only valid JPEG, PNG, or WebP photos are accepted."
    );
  }

  if (
    dims.width < MIN_IMAGE_DIMENSION ||
    dims.height < MIN_IMAGE_DIMENSION ||
    dims.width > MAX_IMAGE_DIMENSION ||
    dims.height > MAX_IMAGE_DIMENSION
  ) {
    throw new ImageValidationError(
      "INVALID_IMAGE_DIMENSIONS",
      `Image dimensions (${dims.width}×${dims.height}) are outside allowed bounds (${MIN_IMAGE_DIMENSION}px–${MAX_IMAGE_DIMENSION}px).`
    );
  }

  const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");

  return {
    mimeType,
    extension,
    fileSizeBytes: bytes.byteLength,
    width: dims.width,
    height: dims.height,
    sha256,
  };
}
