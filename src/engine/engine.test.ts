import { describe, expect, it } from "vitest";
import { assign } from "./hungarian";
import { KalmanCV } from "./kalman";
import { connectedComponents, MotionDetector, thresholdFor } from "./detector";
import { Tracker } from "./tracker";
import {
  assess,
  distanceToZone,
  motionFeatures,
  pointInPolygon,
  timeToEnter,
} from "./threat";
import { rgbaToGray, processingSize } from "./frame";
import type { Detection, GrayFrame, Point, TrackPoint } from "./types";

const ZONE: Point[] = [
  { x: 0.4, y: 0.6 },
  { x: 0.6, y: 0.6 },
  { x: 0.6, y: 0.9 },
  { x: 0.4, y: 0.9 },
];

function flat(width: number, height: number, value = 150): GrayFrame {
  return { width, height, data: new Uint8Array(width * height).fill(value) };
}

function withSquare(base: GrayFrame, cx: number, cy: number, size: number, value = 30): GrayFrame {
  const data = base.data.slice();
  for (let y = cy - size; y <= cy + size; y++)
    for (let x = cx - size; x <= cx + size; x++)
      if (x >= 0 && y >= 0 && x < base.width && y < base.height) data[y * base.width + x] = value;
  return { ...base, data };
}

function det(cx: number, cy: number): Detection {
  return { x: cx - 0.01, y: cy - 0.01, w: 0.02, h: 0.02, cx, cy, area: 10, confidence: 80 };
}

/** Build a history from a position function sampled at 15 fps. */
function historyOf(fn: (t: number) => Point, seconds: number): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (let k = 0; k <= seconds * 15; k++) {
    const t = k / 15;
    out.push({ t, ...fn(t) });
  }
  return out;
}

function velocityAt(h: TrackPoint[]): Point {
  const a = h[h.length - 4];
  const b = h[h.length - 1];
  return { x: (b.x - a.x) / (b.t - a.t), y: (b.y - a.y) / (b.t - a.t) };
}

describe("hungarian assignment", () => {
  it("finds the minimum-cost matching", () => {
    const cost = [
      [4, 1, 3],
      [2, 0, 5],
      [3, 2, 2],
    ];
    // Optimal total 5: row0→col1, row1→col0, row2→col2.
    expect(assign(cost)).toEqual([1, 0, 2]);
  });

  it("leaves rows unmatched when every option is forbidden", () => {
    expect(assign([[Infinity, Infinity], [1, Infinity]])).toEqual([-1, 0]);
  });

  it("handles more detections than tracks", () => {
    expect(assign([[5, 1, 9]])).toEqual([1]);
  });
});

describe("Kalman filter", () => {
  it("learns a constant velocity from position measurements", () => {
    const kf = new KalmanCV(0.1, 0.5);
    for (let k = 1; k <= 30; k++) {
      kf.predict(1 / 15);
      kf.update(0.1 + 0.2 * (k / 15), 0.5);
    }
    expect(kf.vx).toBeCloseTo(0.2, 2);
    expect(Math.abs(kf.vy)).toBeLessThan(0.01);
  });

  it("scores far measurements as unlikely", () => {
    const kf = new KalmanCV(0.5, 0.5);
    for (let k = 0; k < 10; k++) {
      kf.predict(1 / 15);
      kf.update(0.5, 0.5);
    }
    kf.predict(1 / 15);
    expect(kf.mahalanobis2(0.501, 0.5)).toBeLessThan(kf.mahalanobis2(0.6, 0.5));
  });
});

describe("motion detector", () => {
  it("maps sensitivity to a threshold that falls as sensitivity rises", () => {
    expect(thresholdFor(0)).toBe(60);
    expect(thresholdFor(100)).toBe(8);
    expect(thresholdFor(50)).toBeLessThan(thresholdFor(20));
  });

  it("labels separate blobs", () => {
    const mask = new Uint8Array(100);
    mask[11] = mask[12] = 1;
    mask[88] = 1;
    expect(connectedComponents(mask, 10, 10)).toHaveLength(2);
  });

  it("finds a dark object against a learned sky and reports its centre", () => {
    const d = new MotionDetector(160, 90);
    const sky = flat(160, 90);
    const opts = { sensitivity: 70, minBlobArea: 0.00004, maxBlobArea: 0.02 };
    d.detect(sky, opts);
    d.detect(sky, opts);
    const found = d.detect(withSquare(sky, 80, 30, 2), opts);
    expect(found).toHaveLength(1);
    expect(found[0].cx).toBeCloseTo(80.5 / 160, 2);
    expect(found[0].cy).toBeCloseTo(30.5 / 90, 2);
    expect(found[0].confidence).toBeGreaterThan(50);
  });

  it("ignores faint noise and long thin streaks", () => {
    const d = new MotionDetector(160, 90);
    const sky = flat(160, 90);
    const opts = { sensitivity: 70, minBlobArea: 0.00004, maxBlobArea: 0.02 };
    d.detect(sky, opts);
    const faint = withSquare(sky, 40, 40, 2, 145);
    expect(d.detect(faint, opts)).toHaveLength(0);
    const streak = { ...sky, data: sky.data.slice() };
    for (let x = 10; x < 120; x++) streak.data[50 * 160 + x] = 20;
    expect(d.detect(streak, opts)).toHaveLength(0);
  });

  it("re-learns the background after a scene cut instead of reporting the whole frame", () => {
    const d = new MotionDetector(80, 45);
    const opts = { sensitivity: 70, minBlobArea: 0.00004, maxBlobArea: 0.02 };
    d.detect(flat(80, 45, 150), opts);
    expect(d.detect(flat(80, 45, 40), opts)).toHaveLength(0);
    expect(d.detect(withSquare(flat(80, 45, 40), 40, 20, 2, 200), opts)).toHaveLength(1);
  });

  it("keeps a hovering object visible instead of absorbing it", () => {
    const d = new MotionDetector(80, 45);
    const opts = { sensitivity: 70, minBlobArea: 0.00004, maxBlobArea: 0.02 };
    const sky = flat(80, 45);
    d.detect(sky, opts);
    const hovering = withSquare(sky, 40, 20, 2);
    let last: Detection[] = [];
    for (let k = 0; k < 150; k++) last = d.detect(hovering, opts); // ten seconds at 15 fps
    expect(last).toHaveLength(1);
  });
});

describe("tracker", () => {
  it("confirms a track only after repeated detections", () => {
    const tr = new Tracker();
    tr.step([det(0.5, 0.5)], 0);
    tr.step([det(0.51, 0.5)], 1 / 15);
    expect(tr.confirmed).toHaveLength(0);
    const { born } = tr.step([det(0.52, 0.5)], 2 / 15);
    expect(born.map((b) => b.id)).toEqual(["UAV-001"]);
  });

  it("drops one-frame noise without ever confirming it", () => {
    const tr = new Tracker();
    tr.step([det(0.2, 0.2)], 0);
    tr.step([], 1 / 15);
    tr.step([], 2 / 15);
    expect(tr.all).toHaveLength(0);
  });

  it("keeps identities through two objects crossing", () => {
    const tr = new Tracker();
    let ids: Record<string, string> = {};
    for (let k = 0; k < 45; k++) {
      const t = k / 15;
      const a = det(0.2 + 0.2 * t, 0.3 + 0.1 * t);
      const b = det(0.8 - 0.2 * t, 0.3 + 0.1 * t + 0.03);
      tr.step([a, b], t);
      if (k === 10) {
        ids = Object.fromEntries(tr.confirmed.map((c) => [c.id!, c.filter.x < 0.5 ? "left" : "right"]));
      }
    }
    // After crossing, the track that started on the left is now on the right.
    for (const c of tr.confirmed) {
      const startedLeft = ids[c.id!] === "left";
      expect(startedLeft ? c.filter.x > 0.5 : c.filter.x < 0.5).toBe(true);
    }
    expect(tr.confirmed).toHaveLength(2);
  });

  it("coasts through a short gap and then gives up", () => {
    const tr = new Tracker();
    for (let k = 0; k < 6; k++) tr.step([det(0.3 + k * 0.01, 0.4)], k / 15);
    tr.step([], 0.5);
    expect(tr.confirmed).toHaveLength(1);
    const { lost } = tr.step([], 1.6);
    expect(lost).toHaveLength(1);
    expect(tr.confirmed).toHaveLength(0);
  });
});

describe("zone geometry", () => {
  it("tests containment and distance", () => {
    expect(pointInPolygon({ x: 0.5, y: 0.7 }, ZONE)).toBe(true);
    expect(pointInPolygon({ x: 0.2, y: 0.7 }, ZONE)).toBe(false);
    expect(distanceToZone({ x: 0.5, y: 0.7 }, ZONE)).toBe(0);
    expect(distanceToZone({ x: 0.3, y: 0.7 }, ZONE)).toBeCloseTo(0.1, 5);
  });

  it("times a straight course into the zone and ignores one that misses", () => {
    expect(timeToEnter({ x: 0.5, y: 0.2 }, { x: 0, y: 0.1 }, ZONE)).toBeCloseTo(4, 5);
    expect(timeToEnter({ x: 0.1, y: 0.2 }, { x: 0.1, y: 0 }, ZONE)).toBeNull();
  });
});

describe("threat assessment", () => {
  const base = { zone: ZONE, concurrent: 1, aspect: 1 };

  it("rates an object inside the zone as malicious", () => {
    const h = historyOf(() => ({ x: 0.5, y: 0.75 }), 3);
    const a = assess({ ...base, history: h, position: { x: 0.5, y: 0.75 }, velocity: { x: 0, y: 0 } });
    expect(a.insideZone).toBe(true);
    expect(a.level).toBe("HIGH");
    expect(a.verdict).toBe("MALICIOUS");
    expect(a.behavior).toBe("INTRUSION");
  });

  it("flags a straight approach with an arrival estimate", () => {
    const h = historyOf((t) => ({ x: 0.5, y: 0.1 + 0.08 * t }), 3);
    const last = h[h.length - 1];
    const a = assess({ ...base, history: h, position: last, velocity: velocityAt(h) });
    expect(a.behavior).toBe("APPROACH");
    expect(a.timeToZone).not.toBeNull();
    expect(a.timeToZone!).toBeGreaterThan(3);
    expect(a.timeToZone!).toBeLessThan(5);
    expect(a.score).toBeGreaterThanOrEqual(40);
  });

  it("does not call a pass alongside the zone an approach", () => {
    const h = historyOf((t) => ({ x: 0.05 + 0.1 * t, y: 0.25 }), 4);
    const last = h[h.length - 1];
    const a = assess({ ...base, history: h, position: last, velocity: velocityAt(h) });
    expect(a.timeToZone).toBeNull();
    expect(a.level).toBe("LOW");
    expect(a.verdict).toBe("BENIGN");
  });

  it("recognises hovering", () => {
    const h = historyOf((t) => ({ x: 0.2 + 0.002 * Math.sin(t * 4), y: 0.2 }), 8);
    const a = assess({ ...base, history: h, position: h[h.length - 1], velocity: { x: 0, y: 0 } });
    expect(a.behavior).toBe("HOVER");
    expect(a.breakdown.behavior).toBeGreaterThan(30);
  });

  it("recognises circling as loitering", () => {
    const h = historyOf((t) => ({ x: 0.25 + 0.08 * Math.cos(t), y: 0.3 + 0.08 * Math.sin(t) }), 10);
    const a = assess({ ...base, history: h, position: h[h.length - 1], velocity: velocityAt(h) });
    expect(a.behavior).toBe("LOITERING");
  });

  it("recognises evasive zig-zag flight", () => {
    const h = historyOf((t) => {
      const leg = Math.floor(t / 0.4);
      const f = (t % 0.4) / 0.4;
      return { x: 0.1 + 0.05 * t, y: 0.2 + (leg % 2 ? 0.05 * (1 - f) : 0.05 * f) };
    }, 8);
    const m = motionFeatures(h, 8);
    expect(m.turnFlipsPerSecond).toBeGreaterThan(0.8);
    const a = assess({ ...base, history: h, position: h[h.length - 1], velocity: velocityAt(h) });
    expect(a.behavior).toBe("ERRATIC");
  });

  it("raises the score when many objects fly together", () => {
    const h = historyOf((t) => ({ x: 0.05 + 0.05 * t, y: 0.1 }), 4);
    const p = h[h.length - 1];
    const v = velocityAt(h);
    const one = assess({ ...base, history: h, position: p, velocity: v });
    const swarm = assess({ ...base, concurrent: 5, history: h, position: p, velocity: v });
    expect(swarm.score).toBeGreaterThan(one.score);
    expect(swarm.breakdown.density).toBe(100);
  });
});

describe("frame conversion", () => {
  it("averages RGBA down to greyscale", () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < 16; i++) rgba.set([255, 255, 255, 255], i * 4);
    const g = rgbaToGray(rgba, 4, 4, 2, 2);
    expect(Array.from(g.data)).toEqual([255, 255, 255, 255]);
  });

  it("keeps the aspect ratio when choosing a processing size", () => {
    expect(processingSize(1920, 1080)).toEqual({ width: 320, height: 180 });
    expect(processingSize(200, 100)).toEqual({ width: 200, height: 100 });
  });
});
