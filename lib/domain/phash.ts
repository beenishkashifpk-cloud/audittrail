import type { DuplicateStatus } from "./types";

export const PHASH_ALGORITHM_VERSION = "dct64-v1";
const DCT_SIZE = 32;
const LOW_FREQ_SIZE = 8;

// Precompute 32x32 1D DCT-II cosine matrix once for fast deterministic transforms
const COS_TABLE: Float64Array = (() => {
  const table = new Float64Array(DCT_SIZE * DCT_SIZE);
  const factor = Math.PI / (2 * DCT_SIZE);
  for (let u = 0; u < DCT_SIZE; u++) {
    for (let x = 0; x < DCT_SIZE; x++) {
      table[u * DCT_SIZE + x] = Math.cos((2 * x + 1) * u * factor);
    }
  }
  return table;
})();

/**
 * Computes a deterministic 64-bit perceptual hash (2D DCT-II, top-left 8x8 block)
 * from a normalized 32x32 8-bit grayscale pixel array (length 1024).
 *
 * Returns a signed 64-bit BigInt suitable for direct storage in PostgreSQL BIGINT
 * and native bit_count((a # b)::bit(64)) Hamming distance queries.
 */
export function computeDct64HashFromGrayscale32x32(
  pixels: Uint8Array
): bigint {
  if (pixels.length !== DCT_SIZE * DCT_SIZE) {
    throw new Error(
      `Expected ${DCT_SIZE * DCT_SIZE} grayscale pixels (32x32), got ${pixels.length}.`
    );
  }

  // Separable 2D DCT-II: first transform rows (only need first 8 frequencies per row)
  const rowDct = new Float64Array(DCT_SIZE * LOW_FREQ_SIZE);
  for (let y = 0; y < DCT_SIZE; y++) {
    const rowOffset = y * DCT_SIZE;
    for (let u = 0; u < LOW_FREQ_SIZE; u++) {
      let sum = 0;
      const cosOffset = u * DCT_SIZE;
      for (let x = 0; x < DCT_SIZE; x++) {
        sum += pixels[rowOffset + x] * COS_TABLE[cosOffset + x];
      }
      const cu = u === 0 ? Math.SQRT1_2 : 1;
      rowDct[y * LOW_FREQ_SIZE + u] = sum * cu * 0.25;
    }
  }

  // Transform columns for top-left 8x8 low-frequency coefficients
  const lowFreq = new Float64Array(LOW_FREQ_SIZE * LOW_FREQ_SIZE);
  for (let v = 0; v < LOW_FREQ_SIZE; v++) {
    const cosOffset = v * DCT_SIZE;
    const cv = v === 0 ? Math.SQRT1_2 : 1;
    for (let u = 0; u < LOW_FREQ_SIZE; u++) {
      let sum = 0;
      for (let y = 0; y < DCT_SIZE; y++) {
        sum += rowDct[y * LOW_FREQ_SIZE + u] * COS_TABLE[cosOffset + y];
      }
      lowFreq[v * LOW_FREQ_SIZE + u] = sum * cv * 0.25;
    }
  }

  // Compute median of the 63 AC coefficients (excluding DC term [0][0] for brightness invariance)
  const acCoeffs = Array.from(lowFreq.slice(1)).sort((a, b) => a - b);
  const median = acCoeffs[Math.floor(acCoeffs.length / 2)];

  const ZERO = BigInt(0);
  const ONE = BigInt(1);

  let bits = ZERO;
  for (let i = 0; i < 64; i++) {
    if (lowFreq[i] > median) {
      bits |= ONE << BigInt(63 - i);
    }
  }

  // Convert unsigned 64-bit bitmask to signed int64 matching PostgreSQL BIGINT
  return BigInt.asIntN(64, bits);
}

/**
 * Exact 64-bit Hamming distance (0..64) matching PostgreSQL bit_count((a # b)::bit(64)).
 */
export function hammingDistance64(a: bigint, b: bigint): number {
  const ZERO = BigInt(0);
  const ONE = BigInt(1);
  let xor = BigInt.asUintN(64, a ^ b);
  let count = 0;
  while (xor > ZERO) {
    xor &= xor - ONE;
    count += 1;
  }
  return count;
}

export function phashToHex(hash: bigint): string {
  return BigInt.asUintN(64, hash).toString(16).padStart(16, "0");
}

export function hammingToSimilarityPercent(distance: number): number {
  const clamped = Math.max(0, Math.min(64, distance));
  return Math.round(((64 - clamped) / 64) * 100);
}

export interface DuplicateEvaluationInput {
  exactMatchSubmissionId: string | null;
  closestSimilarSubmissionId: string | null;
  closestHammingDistance: number | null;
  configuredPhashThreshold: number | null;
}

export interface DuplicateEvaluationResult {
  duplicateStatus: DuplicateStatus;
  matchedSubmissionId: string | null;
  hammingDistance: number | null;
  similarityPercent: number | null;
  similarityCheckConfigured: boolean;
  explanation: string;
}

/**
 * Strictly separates exact SHA-256 duplicates from perceptual pHash visual similarity.
 * Never invents a fixed pHash threshold when configuredPhashThreshold is NULL (UNCONFIRMED).
 */
export function evaluateDuplicateSignals(
  input: DuplicateEvaluationInput
): DuplicateEvaluationResult {
  const {
    exactMatchSubmissionId,
    closestSimilarSubmissionId,
    closestHammingDistance,
    configuredPhashThreshold,
  } = input;

  if (exactMatchSubmissionId) {
    return {
      duplicateStatus: "exact_match",
      matchedSubmissionId: exactMatchSubmissionId,
      hammingDistance: 0,
      similarityPercent: 100,
      similarityCheckConfigured: configuredPhashThreshold !== null,
      explanation:
        "Exact cryptographic SHA-256 file match detected against an earlier submission.",
    };
  }

  if (configuredPhashThreshold === null) {
    return {
      duplicateStatus: "none",
      matchedSubmissionId: null,
      hammingDistance: null,
      similarityPercent: null,
      similarityCheckConfigured: false,
      explanation:
        "No exact SHA-256 duplicate found. Perceptual similarity fingerprint stored; visual similarity threshold awaits team policy confirmation.",
    };
  }

  if (
    closestSimilarSubmissionId &&
    closestHammingDistance !== null &&
    closestHammingDistance <= configuredPhashThreshold
  ) {
    const similarityPercent = hammingToSimilarityPercent(closestHammingDistance);
    return {
      duplicateStatus: "similar_match",
      matchedSubmissionId: closestSimilarSubmissionId,
      hammingDistance: closestHammingDistance,
      similarityPercent,
      similarityCheckConfigured: true,
      explanation: `Visually similar image flagged (${similarityPercent}% match, Hamming distance ${closestHammingDistance}/${configuredPhashThreshold} threshold). Requires human Manager review—not an automatic fraud determination.`,
    };
  }

  return {
    duplicateStatus: "none",
    matchedSubmissionId: null,
    hammingDistance: null,
    similarityPercent: null,
    similarityCheckConfigured: true,
    explanation:
      "No exact file duplicate or visual similarity match detected within the configured scope.",
  };
}
