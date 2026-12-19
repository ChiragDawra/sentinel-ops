import type { Point } from "./types";

/**
 * A scripted, deterministic test scene: dusk sky over a city skyline with
 * three drones that behave differently. It drives the in-app demo when no
 * video is loaded, and the end-to-end tests, so both exercise exactly the
 * same detector, tracker and threat model as real footage.
 *
 *  - Drone A flies straight across the upper sky and leaves (benign transit).
 *  - Drone B circles over the left side of the city (loitering).
 *  - Drone C comes in from the top right, dives into the restricted zone and
 *    hovers there (intrusion).
 */

export const SCENARIO_LENGTH = 32;

export interface ScenarioDrone {
  name: "A" | "B" | "C";
  position: Point;
  /** Body size as a fraction of frame width. */
  size: number;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

export function scenarioDrones(t: number): ScenarioDrone[] {
  const out: ScenarioDrone[] = [];
  // A: straight transit, seconds 1-13, left to right.
  if (t >= 1 && t <= 13) {
    const f = (t - 1) / 12;
    out.push({ name: "A", position: { x: -0.02 + f * 1.04, y: 0.16 + f * 0.04 }, size: 0.018 });
  }
  // B: loiter in a circle from second 3 on.
  if (t >= 3) {
    const enter = Math.min(1, (t - 3) / 3);
    const phase = (t - 3) * 0.9;
    const cx = 0.17;
    const cy = 0.36;
    const r = 0.07;
    const circle = { x: cx + r * Math.cos(phase), y: cy + r * 0.8 * Math.sin(phase) };
    const start = { x: -0.03, y: 0.3 };
    out.push({
      name: "B",
      position: {
        x: start.x + (circle.x - start.x) * smooth(enter),
        y: start.y + (circle.y - start.y) * smooth(enter),
      },
      size: 0.02,
    });
  }
  // C: approach from the top right at 10 s, enter the zone, then hover.
  if (t >= 10) {
    const path: Point[] = [
      { x: 1.03, y: 0.12 },
      { x: 0.78, y: 0.3 },
      { x: 0.6, y: 0.42 },
      { x: 0.5, y: 0.55 },
    ];
    const f = Math.min(1, (t - 10) / 9);
    const seg = Math.min(path.length - 2, Math.floor(f * (path.length - 1)));
    const local = f * (path.length - 1) - seg;
    const a = path[seg];
    const b = path[seg + 1];
    const wobble = t > 19 ? 0.004 * Math.sin(t * 3.1) : 0;
    out.push({
      name: "C",
      position: { x: a.x + (b.x - a.x) * local + wobble, y: a.y + (b.y - a.y) * local + wobble * 0.5 },
      size: 0.022,
    });
  }
  return out;
}

/** Small deterministic PRNG so the sensor noise is the same on every run. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let r = Math.imul(a ^ (a >>> 15), 1 | a);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function skylineHeight(x: number): number {
  // Blocky silhouette, deterministic in x.
  const col = Math.floor(x * 38);
  const r = mulberry32(col * 7919 + 13)();
  return 0.78 - r * 0.16 - (col % 7 === 3 ? 0.08 : 0);
}

/**
 * Render the scene at time t into an RGBA buffer. `noise` adds per-pixel
 * sensor noise (grey levels), seeded by the frame time.
 */
export function renderScenario(
  t: number,
  width: number,
  height: number,
  rgba: Uint8ClampedArray,
  noise = 3,
): void {
  const rand = mulberry32(Math.floor(t * 1000) + 1);
  for (let y = 0; y < height; y++) {
    const fy = y / height;
    for (let x = 0; x < width; x++) {
      const fx = x / width;
      const i = (y * width + x) * 4;
      let r: number;
      let g: number;
      let b: number;
      if (fy > skylineHeight(fx)) {
        // Buildings, with a few lit windows.
        const lit = (Math.floor(fx * 160) + Math.floor(fy * 90) * 3) % 23 === 0;
        r = lit ? 200 : 26;
        g = lit ? 170 : 30;
        b = lit ? 90 : 42;
      } else {
        // Dusk gradient with a slow drifting haze band.
        const haze = 10 * Math.sin(fx * 5 + t * 0.05) * Math.exp(-((fy - 0.45) ** 2) / 0.01);
        r = 70 + fy * 90 + haze;
        g = 110 + fy * 70 + haze;
        b = 170 + fy * 30 + haze;
      }
      const n = noise ? (rand() - 0.5) * 2 * noise : 0;
      rgba[i] = r + n;
      rgba[i + 1] = g + n;
      rgba[i + 2] = b + n;
      rgba[i + 3] = 255;
    }
  }

  for (const d of scenarioDrones(t)) {
    const cx = d.position.x * width;
    const cy = d.position.y * height;
    const arm = (d.size * width) / 2;
    const thick = Math.max(1, arm * 0.28);
    const x0 = Math.floor(cx - arm - 1);
    const x1 = Math.ceil(cx + arm + 1);
    const y0 = Math.floor(cy - arm - 1);
    const y1 = Math.ceil(cy + arm + 1);
    for (let y = y0; y <= y1; y++) {
      if (y < 0 || y >= height) continue;
      for (let x = x0; x <= x1; x++) {
        if (x < 0 || x >= width) continue;
        const dx = x - cx;
        const dy = y - cy;
        // X-shaped airframe with rotor discs at the tips.
        const onArm = Math.abs(Math.abs(dx) - Math.abs(dy)) < thick && Math.abs(dx) <= arm * 0.75;
        const tipX = Math.abs(dx) - arm * 0.7;
        const tipY = Math.abs(dy) - arm * 0.7;
        const onRotor = tipX * tipX + tipY * tipY < (arm * 0.32) ** 2;
        const onBody = dx * dx + dy * dy < (arm * 0.3) ** 2;
        if (onArm || onRotor || onBody) {
          const i = (y * width + x) * 4;
          rgba[i] = 18;
          rgba[i + 1] = 20;
          rgba[i + 2] = 26;
        }
      }
    }
  }
}
