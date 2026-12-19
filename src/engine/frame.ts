import type { GrayFrame } from "./types";

/**
 * Convert an RGBA image to a smaller greyscale frame by box-averaging, which
 * is both the resize and a light denoise. Luma uses the Rec. 601 weights.
 */
export function rgbaToGray(
  rgba: Uint8ClampedArray | Uint8Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  out?: Uint8Array,
): GrayFrame {
  const data = out && out.length === dstW * dstH ? out : new Uint8Array(dstW * dstH);
  const sx = srcW / dstW;
  const sy = srcH / dstH;
  for (let y = 0; y < dstH; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < dstW; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let sum = 0;
      let count = 0;
      for (let yy = y0; yy < y1 && yy < srcH; yy++) {
        let i = (yy * srcW + x0) * 4;
        for (let xx = x0; xx < x1 && xx < srcW; xx++, i += 4) {
          sum += rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114;
          count++;
        }
      }
      data[y * dstW + x] = count ? Math.round(sum / count) : 0;
    }
  }
  return { width: dstW, height: dstH, data };
}

/** Pick a processing size that keeps the source aspect ratio, 320 px wide at most. */
export function processingSize(srcW: number, srcH: number, maxW = 320): { width: number; height: number } {
  if (srcW <= 0 || srcH <= 0) return { width: maxW, height: Math.round((maxW * 9) / 16) };
  const width = Math.min(maxW, srcW);
  return { width, height: Math.max(1, Math.round((width * srcH) / srcW)) };
}
