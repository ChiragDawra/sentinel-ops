import type { Detection, GrayFrame } from "./types";

/**
 * Background model for a fixed camera.
 *
 * Each pixel keeps a running mean of its luminance. Pixels flagged as
 * foreground update far more slowly than background pixels, so a drone that
 * hovers in place is not absorbed into the background within a few seconds,
 * while a "ghost" left by an object present in the very first frame still
 * fades out over time.
 *
 * For recorded video, `seed()` builds the starting background from the
 * per-pixel median of frames sampled across the clip, which removes moving
 * objects entirely and avoids ghosts from the start.
 */
export class BackgroundModel {
  readonly width: number;
  readonly height: number;
  private mean: Float32Array | null = null;
  private frames = 0;

  constructor(
    width: number,
    height: number,
    private readonly bgRate = 0.04,
    private readonly fgRate = 0.002,
  ) {
    this.width = width;
    this.height = height;
  }

  get ready(): boolean {
    return this.mean !== null;
  }

  get frameCount(): number {
    return this.frames;
  }

  /** Start from the per-pixel median of several frames. */
  seed(frames: GrayFrame[]): void {
    if (frames.length === 0) return;
    const n = this.width * this.height;
    const mean = new Float32Array(n);
    const column = new Uint8Array(frames.length);
    const mid = frames.length >> 1;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < frames.length; k++) column[k] = frames[k].data[i];
      column.sort();
      mean[i] = frames.length % 2 ? column[mid] : (column[mid - 1] + column[mid]) / 2;
    }
    this.mean = mean;
  }

  reset(): void {
    this.mean = null;
    this.frames = 0;
  }

  /**
   * Compare a frame with the background, write the foreground mask, then
   * fold the frame into the model. Returns the absolute differences so the
   * caller can grade how strongly each blob stands out.
   */
  apply(frame: GrayFrame, threshold: number, mask: Uint8Array, diff: Uint8Array): void {
    const n = this.width * this.height;
    if (!this.mean) {
      this.mean = Float32Array.from(frame.data);
      mask.fill(0);
      diff.fill(0);
      this.frames = 1;
      return;
    }
    const mean = this.mean;
    const src = frame.data;
    for (let i = 0; i < n; i++) {
      const d = Math.abs(src[i] - mean[i]);
      diff[i] = d > 255 ? 255 : d;
      const fg = d > threshold;
      mask[i] = fg ? 1 : 0;
      const rate = fg ? this.fgRate : this.bgRate;
      mean[i] += (src[i] - mean[i]) * rate;
    }
    this.frames++;
  }
}

/** Map the 0-100 sensitivity setting to a luminance difference threshold. */
export function thresholdFor(sensitivity: number): number {
  const s = Math.min(100, Math.max(0, sensitivity)) / 100;
  // 0 → 60 grey levels (only bold, high-contrast objects); 100 → 8.
  return Math.round(60 - s * 52);
}

/** 3×3 dilation, so a drone split into a few pixels by its rotors stays one blob. */
export function dilate(mask: Uint8Array, width: number, height: number, out: Uint8Array): void {
  out.fill(0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      const y0 = y > 0 ? y - 1 : 0;
      const y1 = y < height - 1 ? y + 1 : y;
      const x0 = x > 0 ? x - 1 : 0;
      const x1 = x < width - 1 ? x + 1 : x;
      for (let yy = y0; yy <= y1; yy++) {
        const row = yy * width;
        for (let xx = x0; xx <= x1; xx++) out[row + xx] = 1;
      }
    }
  }
}

interface Blob {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  area: number;
  sumX: number;
  sumY: number;
  sumDiff: number;
}

/**
 * Label 4-connected foreground regions with an explicit stack (no recursion,
 * so a large blob cannot overflow the call stack).
 */
export function connectedComponents(
  mask: Uint8Array,
  width: number,
  height: number,
  diff?: Uint8Array,
): Blob[] {
  const seen = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  const blobs: Blob[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    const blob: Blob = {
      minX: width,
      minY: height,
      maxX: 0,
      maxY: 0,
      area: 0,
      sumX: 0,
      sumY: 0,
      sumDiff: 0,
    };
    while (top > 0) {
      const i = stack[--top];
      const x = i % width;
      const y = (i - x) / width;
      blob.area++;
      blob.sumX += x;
      blob.sumY += y;
      if (diff) blob.sumDiff += diff[i];
      if (x < blob.minX) blob.minX = x;
      if (x > blob.maxX) blob.maxX = x;
      if (y < blob.minY) blob.minY = y;
      if (y > blob.maxY) blob.maxY = y;
      if (x > 0 && mask[i - 1] && !seen[i - 1]) {
        seen[i - 1] = 1;
        stack[top++] = i - 1;
      }
      if (x < width - 1 && mask[i + 1] && !seen[i + 1]) {
        seen[i + 1] = 1;
        stack[top++] = i + 1;
      }
      if (y > 0 && mask[i - width] && !seen[i - width]) {
        seen[i - width] = 1;
        stack[top++] = i - width;
      }
      if (y < height - 1 && mask[i + width] && !seen[i + width]) {
        seen[i + width] = 1;
        stack[top++] = i + width;
      }
    }
    blobs.push(blob);
  }
  return blobs;
}

export interface DetectorOptions {
  sensitivity: number;
  minBlobArea: number;
  maxBlobArea: number;
}

/**
 * Motion detector: background subtraction, dilation, connected components,
 * then size and shape filters. Works on small, high-contrast objects against
 * sky, which is the case that conventional radar handles worst.
 */
export class MotionDetector {
  readonly background: BackgroundModel;
  private readonly mask: Uint8Array;
  private readonly dilated: Uint8Array;
  private readonly diff: Uint8Array;
  /** Fraction of pixels flagged in the last frame; a camera shake or cut shows as a spike. */
  lastForegroundRatio = 0;

  constructor(readonly width: number, readonly height: number) {
    this.background = new BackgroundModel(width, height);
    const n = width * height;
    this.mask = new Uint8Array(n);
    this.dilated = new Uint8Array(n);
    this.diff = new Uint8Array(n);
  }

  detect(frame: GrayFrame, opts: DetectorOptions): Detection[] {
    if (frame.width !== this.width || frame.height !== this.height) {
      throw new Error(
        `Frame is ${frame.width}×${frame.height}, detector expects ${this.width}×${this.height}`,
      );
    }
    const threshold = thresholdFor(opts.sensitivity);
    const wasReady = this.background.ready;
    this.background.apply(frame, threshold, this.mask, this.diff);
    if (!wasReady) return [];

    let fg = 0;
    for (let i = 0; i < this.mask.length; i++) fg += this.mask[i];
    this.lastForegroundRatio = fg / this.mask.length;
    // More than a quarter of the frame changed at once: a cut, a lighting
    // jump or a moving camera. Re-learn the background instead of reporting
    // hundreds of false objects.
    if (this.lastForegroundRatio > 0.25) {
      this.background.reset();
      this.background.apply(frame, threshold, this.mask, this.diff);
      return [];
    }

    dilate(this.mask, this.width, this.height, this.dilated);
    const blobs = connectedComponents(this.dilated, this.width, this.height, this.diff);
    const total = this.width * this.height;
    const minArea = Math.max(2, opts.minBlobArea * total);
    const maxArea = opts.maxBlobArea * total;
    const out: Detection[] = [];
    for (const b of blobs) {
      if (b.area < minArea || b.area > maxArea) continue;
      const bw = b.maxX - b.minX + 1;
      const bh = b.maxY - b.minY + 1;
      const aspect = bw > bh ? bw / bh : bh / bw;
      // Long thin streaks are wires, contrails or rain, not airframes.
      if (aspect > 6) continue;
      const meanDiff = b.sumDiff / b.area;
      const confidence = Math.round(
        Math.min(99, 50 + ((meanDiff - threshold) / Math.max(1, 255 - threshold)) * 200),
      );
      out.push({
        x: b.minX / this.width,
        y: b.minY / this.height,
        w: bw / this.width,
        h: bh / this.height,
        cx: (b.sumX / b.area + 0.5) / this.width,
        cy: (b.sumY / b.area + 0.5) / this.height,
        area: b.area,
        confidence: Math.max(1, confidence),
      });
    }
    return out;
  }
}
