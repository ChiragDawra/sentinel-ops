import { assign } from "./hungarian";
import { KalmanCV } from "./kalman";
import type { Detection, Point, TrackPoint } from "./types";

export interface Track {
  key: number;
  /** Display id, given when the track is confirmed (UAV-001, UAV-002, ...). */
  id: string | null;
  filter: KalmanCV;
  hits: number;
  misses: number;
  firstSeen: number;
  lastSeen: number;
  lastUpdate: number;
  bbox: { w: number; h: number };
  confidence: number;
  history: TrackPoint[];
}

export interface TrackerOptions {
  confirmHits: number;
  /** Seconds a track may go unseen before it is dropped. */
  maxCoast: number;
  /** Chi-square gate on the Mahalanobis distance (2 dof, 99.9% ≈ 13.8). */
  gate: number;
  /** Hard cap on how far a match may be from the prediction, normalised. */
  maxJump: number;
  /** Seconds of history kept per track. */
  historySeconds: number;
}

export const DEFAULT_TRACKER: TrackerOptions = {
  confirmHits: 3,
  maxCoast: 1.0,
  gate: 13.8,
  maxJump: 0.12,
  historySeconds: 20,
};

/**
 * Multi-object tracker: one constant-velocity Kalman filter per object,
 * frame-to-frame association by the Hungarian algorithm on Mahalanobis
 * distance, and tentative/confirmed track management so a single noisy
 * blob never becomes a reported object.
 */
export class Tracker {
  private tracks: Track[] = [];
  private nextKey = 1;
  private nextId = 1;
  private lastTime: number | null = null;

  constructor(private opts: TrackerOptions = DEFAULT_TRACKER) {}

  setOptions(opts: Partial<TrackerOptions>): void {
    this.opts = { ...this.opts, ...opts };
  }

  reset(): void {
    this.tracks = [];
    this.nextKey = 1;
    this.nextId = 1;
    this.lastTime = null;
  }

  get all(): readonly Track[] {
    return this.tracks;
  }

  get confirmed(): Track[] {
    return this.tracks.filter((t) => t.id !== null);
  }

  /**
   * Advance every track to time `t` (seconds), match the detections, and
   * return what changed. A large jump in time (seek, pause) resets the tracker.
   */
  step(detections: Detection[], t: number): { born: Track[]; lost: Track[] } {
    if (this.lastTime !== null && (t < this.lastTime || t - this.lastTime > 2)) {
      this.reset();
    }
    const dt = this.lastTime === null ? 0 : t - this.lastTime;
    this.lastTime = t;

    for (const tr of this.tracks) tr.filter.predict(dt);

    const cost = this.tracks.map((tr) =>
      detections.map((d) => {
        const dx = d.cx - tr.filter.x;
        const dy = d.cy - tr.filter.y;
        const dist = Math.hypot(dx, dy);
        if (dist > this.opts.maxJump) return Infinity;
        const m2 = tr.filter.mahalanobis2(d.cx, d.cy);
        // Young tracks have no velocity yet; let them match on distance alone.
        if (tr.hits >= 3 && m2 > this.opts.gate) return Infinity;
        return dist;
      }),
    );
    const match = assign(cost);

    const used = new Set<number>();
    const born: Track[] = [];
    this.tracks.forEach((tr, i) => {
      const j = match[i];
      if (j >= 0) {
        const d = detections[j];
        used.add(j);
        tr.filter.update(d.cx, d.cy);
        tr.hits++;
        tr.misses = 0;
        tr.lastSeen = t;
        tr.bbox = {
          w: tr.bbox.w * 0.6 + d.w * 0.4,
          h: tr.bbox.h * 0.6 + d.h * 0.4,
        };
        tr.confidence = Math.round(tr.confidence * 0.7 + d.confidence * 0.3);
        if (tr.id === null && tr.hits >= this.opts.confirmHits) {
          tr.id = `UAV-${String(this.nextId++).padStart(3, "0")}`;
          born.push(tr);
        }
      } else {
        tr.misses++;
      }
      tr.lastUpdate = t;
      tr.history.push({ t, x: tr.filter.x, y: tr.filter.y });
      const cutoff = t - this.opts.historySeconds;
      while (tr.history.length > 1 && tr.history[0].t < cutoff) tr.history.shift();
    });

    detections.forEach((d, j) => {
      if (used.has(j)) return;
      this.tracks.push({
        key: this.nextKey++,
        id: null,
        filter: new KalmanCV(d.cx, d.cy),
        hits: 1,
        misses: 0,
        firstSeen: t,
        lastSeen: t,
        lastUpdate: t,
        bbox: { w: d.w, h: d.h },
        confidence: d.confidence,
        history: [{ t, x: d.cx, y: d.cy }],
      });
    });

    const lost: Track[] = [];
    this.tracks = this.tracks.filter((tr) => {
      const coast = t - tr.lastSeen;
      // Tentative tracks get one frame of grace; confirmed ones may coast.
      const dead = tr.id === null ? tr.misses > 1 : coast > this.opts.maxCoast;
      const offFrame =
        tr.filter.x < -0.05 || tr.filter.x > 1.05 || tr.filter.y < -0.05 || tr.filter.y > 1.05;
      if (dead || offFrame) {
        if (tr.id !== null) lost.push(tr);
        return false;
      }
      return true;
    });
    return { born, lost };
  }
}

/** Where the filter expects the track to be over the next `seconds`. */
export function predictPath(tr: Track, seconds = 1, steps = 5): Point[] {
  const out: Point[] = [];
  for (let k = 1; k <= steps; k++) {
    const dt = (seconds * k) / steps;
    out.push({ x: tr.filter.x + tr.filter.vx * dt, y: tr.filter.y + tr.filter.vy * dt });
  }
  return out;
}
