import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  ImageValidationError,
  MAX_EVIDENCE_BYTES,
  validateUploadedImageBytes,
} from "@/lib/server/image-validation";

function makeMinimalPng(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(32);
  // PNG signature
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR length & type
  buf.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8);
  const view = new DataView(buf.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

function makeMinimalJpeg(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(16);
  // SOI
  buf[0] = 0xff;
  buf[1] = 0xd8;
  // SOF0 marker
  buf[2] = 0xff;
  buf[3] = 0xc0;
  const view = new DataView(buf.buffer);
  view.setUint16(4, 11, false); // segment length
  buf[6] = 8; // precision
  view.setUint16(7, height, false);
  view.setUint16(9, width, false);
  return buf;
}

function makeMinimalWebpVp8x(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(32);
  buf.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  buf.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  buf.set([0x56, 0x50, 0x38, 0x58], 12); // VP8X
  const w = width - 1;
  const h = height - 1;
  buf[24] = w & 0xff;
  buf[25] = (w >> 8) & 0xff;
  buf[26] = (w >> 16) & 0xff;
  buf[27] = h & 0xff;
  buf[28] = (h >> 8) & 0xff;
  buf[29] = (h >> 16) & 0xff;
  return buf;
}

describe("Server-side image magic-byte, dimension & SHA-256 validation", () => {
  it("validates PNG magic bytes, dimensions, and deterministic SHA-256", () => {
    const pngA = makeMinimalPng(800, 600);
    const pngB = makeMinimalPng(800, 600);
    const pngModified = makeMinimalPng(800, 600);
    pngModified[31] = 0xff;

    const resA = validateUploadedImageBytes(pngA);
    const resB = validateUploadedImageBytes(pngB);
    const resMod = validateUploadedImageBytes(pngModified);

    expect(resA.mimeType).toBe("image/png");
    expect(resA.extension).toBe("png");
    expect(resA.width).toBe(800);
    expect(resA.height).toBe(600);
    expect(resA.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(resA.sha256).toBe(resB.sha256);
    expect(resA.sha256).not.toBe(resMod.sha256);
  });

  it("validates JPEG and WebP headers & dimensions accurately", () => {
    const jpeg = validateUploadedImageBytes(makeMinimalJpeg(1200, 900));
    expect(jpeg.mimeType).toBe("image/jpeg");
    expect(jpeg.width).toBe(1200);
    expect(jpeg.height).toBe(900);

    const webp = validateUploadedImageBytes(makeMinimalWebpVp8x(1024, 768));
    expect(webp.mimeType).toBe("image/webp");
    expect(webp.width).toBe(1024);
    expect(webp.height).toBe(768);
  });

  it("rejects disguised SVG/HTML/text files masquerading as images", () => {
    const svg = new TextEncoder().encode("<svg><script>alert(1)</script></svg>");
    expect(() => validateUploadedImageBytes(svg)).toThrowError(ImageValidationError);
  });

  it("rejects tiny dimensions and oversized files", () => {
    expect(() => validateUploadedImageBytes(makeMinimalPng(16, 16))).toThrow(
      /dimensions/i
    );
    const oversized = new Uint8Array(MAX_EVIDENCE_BYTES + 1);
    expect(() => validateUploadedImageBytes(oversized)).toThrow(/maximum allowed size/i);
  });
});
