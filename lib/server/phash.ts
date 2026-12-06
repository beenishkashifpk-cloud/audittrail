import "server-only";

import sharp from "sharp";
import {
  computeDct64HashFromGrayscale32x32,
  PHASH_ALGORITHM_VERSION,
  phashToHex,
} from "@/lib/domain/phash";

export interface ComputedImagePhash {
  phash: bigint;
  /** Signed 64-bit decimal string safe for JSON / Supabase RPC BIGINT parameter */
  phashDecimalString: string;
  phashHex: string;
  version: typeof PHASH_ALGORITHM_VERSION;
}

/**
 * Decodes validated JPEG/PNG/WebP bytes via sharp, applies EXIF orientation,
 * normalizes to 32x32 8-bit grayscale, and computes the canonical 64-bit DCT pHash.
 */
export async function computeImagePhash(
  bytes: Uint8Array
): Promise<ComputedImagePhash> {
  const { data } = await sharp(bytes)
    .rotate()
    .greyscale()
    .resize(32, 32, {
      fit: "fill",
      kernel: sharp.kernel.cubic,
    })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const phash = computeDct64HashFromGrayscale32x32(new Uint8Array(data));

  return {
    phash,
    phashDecimalString: phash.toString(),
    phashHex: phashToHex(phash),
    version: PHASH_ALGORITHM_VERSION,
  };
}
