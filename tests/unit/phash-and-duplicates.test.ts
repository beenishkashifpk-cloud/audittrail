import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

vi.mock("server-only", () => ({}));

import {
  computeDct64HashFromGrayscale32x32,
  evaluateDuplicateSignals,
  hammingDistance64,
  hammingToSimilarityPercent,
  PHASH_ALGORITHM_VERSION,
  phashToHex,
} from "@/lib/domain/phash";
import { computeImagePhash } from "@/lib/server/phash";
import { validateUploadedImageBytes } from "@/lib/server/image-validation";

/**
 * Generates a realistic high-structure synthetic RGB buffer (e.g., angled solar-array
 * stripes + structural frame vs. completely different circular/diagonal composition).
 */
function buildSceneRawRgb(
  width: number,
  height: number,
  scene: "solar_rows" | "substation_blocks"
): Buffer {
  const buf = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      if (scene === "solar_rows") {
        // Sky top band + angled PV panel rows + dark shadow strip on bottom-right
        const sky = y < height * 0.28;
        const rowWave = Math.sin((y / height) * Math.PI * 10 + (x / width) * 1.5);
        const rightShadow = x > width * 0.65 && y > height * 0.45;
        const lum = sky
          ? 220
          : rightShadow
          ? 35
          : rowWave > 0
          ? 165
          : 55;
        buf[idx] = lum;
        buf[idx + 1] = Math.min(255, lum + (sky ? 15 : 0));
        buf[idx + 2] = Math.min(255, lum + (sky ? 30 : 10));
      } else {
        // Completely unrelated vertical concrete columns & dark upper left corner
        const topLeftDark = x < width * 0.45 && y < height * 0.55;
        const verticalBar = Math.cos((x / width) * Math.PI * 6) > 0.2;
        const bottomBright = y > height * 0.72;
        const lum = topLeftDark
          ? 25
          : bottomBright
          ? 235
          : verticalBar
          ? 190
          : 80;
        buf[idx] = lum;
        buf[idx + 1] = lum;
        buf[idx + 2] = Math.max(0, lum - 15);
      }
    }
  }
  return buf;
}

describe("Chunk 4: Real-Image SHA-256 vs. 64-bit DCT pHash & Race-Safe Detection", () => {
  it("distinguishes exact SHA-256 matches from resized/re-encoded images while flagging visual similarity via pHash", async () => {
    const rawSolar = buildSceneRawRgb(640, 480, "solar_rows");

    // 1. Original high-res PNG capture
    const originalPng = new Uint8Array(
      await sharp(rawSolar, { raw: { width: 640, height: 480, channels: 3 } })
        .png()
        .toBuffer()
    );

    // 2. Resized + lossy JPEG re-encoded version (simulates WhatsApp/re-saved screenshot reuse!)
    const resizedJpeg = new Uint8Array(
      await sharp(originalPng)
        .resize(320, 240)
        .jpeg({ quality: 60 })
        .toBuffer()
    );

    // 3. Brightness-adjusted WebP re-encoded version
    const brightenedWebp = new Uint8Array(
      await sharp(originalPng)
        .modulate({ brightness: 1.12 })
        .webp({ quality: 75 })
        .toBuffer()
    );

    // 4. Completely unrelated site scene
    const rawSubstation = buildSceneRawRgb(640, 480, "substation_blocks");
    const unrelatedJpeg = new Uint8Array(
      await sharp(rawSubstation, { raw: { width: 640, height: 480, channels: 3 } })
        .jpeg({ quality: 82 })
        .toBuffer()
    );

    const origMeta = validateUploadedImageBytes(originalPng);
    const resizedMeta = validateUploadedImageBytes(resizedJpeg);
    const brightMeta = validateUploadedImageBytes(brightenedWebp);

    // SHA-256 is byte-exact: re-encoded/resized images MUST have different SHA-256 digests
    expect(origMeta.sha256).not.toBe(resizedMeta.sha256);
    expect(origMeta.sha256).not.toBe(brightMeta.sha256);

    // Compute canonical 64-bit DCT pHash via sharp + 2D DCT-II
    const hOrig = await computeImagePhash(originalPng);
    const hOrigCopy = await computeImagePhash(originalPng);
    const hResized = await computeImagePhash(resizedJpeg);
    const hBright = await computeImagePhash(brightenedWebp);
    const hUnrelated = await computeImagePhash(unrelatedJpeg);

    expect(hOrig.version).toBe(PHASH_ALGORITHM_VERSION);
    expect(hOrig.phashHex).toMatch(/^[a-f0-9]{16}$/);
    expect(hammingDistance64(hOrig.phash, hOrigCopy.phash)).toBe(0);

    // Resized + JPEG re-encoded sample stays visually close (low Hamming distance)
    const distResized = hammingDistance64(hOrig.phash, hResized.phash);
    const distBright = hammingDistance64(hOrig.phash, hBright.phash);
    const distUnrelated = hammingDistance64(hOrig.phash, hUnrelated.phash);

    expect(distResized).toBeLessThanOrEqual(8);
    expect(distBright).toBeLessThanOrEqual(8);
    // Unrelated scene must have a substantially higher Hamming distance
    expect(distUnrelated).toBeGreaterThanOrEqual(16);
    expect(distUnrelated).toBeGreaterThan(distResized * 2);
  });

  it("handles signed 64-bit PostgreSQL BIGINT round-tripping & negative hashes accurately", () => {
    const a = BigInt.asIntN(64, BigInt("0xf0f0f0f0f0f0f0f0"));
    const b = BigInt.asIntN(64, BigInt("0xf0f0f0f0f0f0f0f5")); // differs in 2 bits (0x0 vs 0x5 = 0101)
    expect(a < BigInt(0)).toBe(true);
    expect(BigInt(a.toString())).toBe(a);
    expect(hammingDistance64(a, b)).toBe(2);
    expect(phashToHex(a)).toBe("f0f0f0f0f0f0f0f0");
    expect(hammingToSimilarityPercent(8)).toBe(88);
    expect(hammingToSimilarityPercent(0)).toBe(100);
    expect(hammingToSimilarityPercent(64)).toBe(0);
  });

  it("rejects wrong pixel array length in low-level DCT helper", () => {
    expect(() => computeDct64HashFromGrayscale32x32(new Uint8Array(100))).toThrow(
      /1024/
    );
  });

  it("separates exact SHA-256 matches from perceptual similarity and respects unconfirmed threshold", () => {
    const exact = evaluateDuplicateSignals({
      exactMatchSubmissionId: "sub-1",
      closestSimilarSubmissionId: null,
      closestHammingDistance: null,
      configuredPhashThreshold: null,
    });
    expect(exact.duplicateStatus).toBe("exact_match");
    expect(exact.hammingDistance).toBe(0);

    // Unconfirmed (NULL) threshold must NOT silently invent a threshold
    const unconfirmed = evaluateDuplicateSignals({
      exactMatchSubmissionId: null,
      closestSimilarSubmissionId: "sub-2",
      closestHammingDistance: 4,
      configuredPhashThreshold: null,
    });
    expect(unconfirmed.duplicateStatus).toBe("none");
    expect(unconfirmed.similarityCheckConfigured).toBe(false);

    // Confirmed threshold flags similar_match as non-accusatory human-review signal
    const similar = evaluateDuplicateSignals({
      exactMatchSubmissionId: null,
      closestSimilarSubmissionId: "sub-2",
      closestHammingDistance: 6,
      configuredPhashThreshold: 10,
    });
    expect(similar.duplicateStatus).toBe("similar_match");
    expect(similar.explanation).toMatch(/human Manager review/i);
    expect(similar.explanation).toMatch(/not an automatic fraud/i);
  });

  it("enforces transaction-scoped pg_advisory_xact_lock and SQL bit_count lookup in migration 0005", () => {
    const migration5 = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/0005_duplicate_detection_race_safety.sql"
      ),
      "utf8"
    );
    const uploadRoute = fs.readFileSync(
      path.resolve(process.cwd(), "app/api/worker/submissions/route.ts"),
      "utf8"
    );

    expect(migration5).toContain("pg_advisory_xact_lock");
    expect(migration5).toContain("WHERE s.sha256 = p_sha256");
    expect(migration5).toContain("bit_count((s.phash # p_phash)::bit(64)) <= v_phash_threshold");
    expect(migration5).toContain("'dct64-v1'");
    expect(uploadRoute).toContain("computeImagePhash(bytes)");
    expect(uploadRoute).toContain("computedPhash.phashDecimalString");
  });
});
