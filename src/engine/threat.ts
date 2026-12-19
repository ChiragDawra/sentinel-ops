import type {
  Behavior,
  Point,
  ThreatAssessment,
  ThreatBreakdown,
  ThreatLevel,
  TrackPoint,
  Verdict,
} from "./types";

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Ray-casting point-in-polygon test. */
export function pointInPolygon(p: Point, poly: Point[]): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Distance from a point to the polygon's boundary (0 inside), with y scaled by
 * the frame's height/width ratio so distances are in frame widths.
 */
export function distanceToZone(p: Point, poly: Point[], aspect = 1): number {
  if (poly.length < 3) return Infinity;
  if (pointInPolygon(p, poly)) return 0;
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j].x;
    const ay = poly[j].y * aspect;
    const bx = poly[i].x;
    const by = poly[i].y * aspect;
    const px = p.x;
    const py = p.y * aspect;
    const vx = bx - ax;
    const vy = by - ay;
    const len2 = vx * vx + vy * vy;
    const t = len2 === 0 ? 0 : clamp01(((px - ax) * vx + (py - ay) * vy) / len2);
    const d = Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
    if (d < best) best = d;
  }
  return best;
}

export function levelFor(score: number): ThreatLevel {
  if (score >= 70) return "HIGH";
  if (score >= 40) return "MEDIUM";
  return "LOW";
}

export function verdictFor(level: ThreatLevel): Verdict {
  return level === "HIGH" ? "MALICIOUS" : level === "MEDIUM" ? "SUSPICIOUS" : "BENIGN";
}

/** Samples of the history inside the last `seconds`. */
function windowOf(history: TrackPoint[], seconds: number): TrackPoint[] {
  if (history.length === 0) return [];
  const end = history[history.length - 1].t;
  let i = history.length - 1;
  while (i > 0 && history[i - 1].t >= end - seconds) i--;
  return history.slice(i);
}

/** Resample a history to a fixed step so frame-rate jitter does not skew the motion features. */
function resample(points: TrackPoint[], step: number): TrackPoint[] {
  if (points.length < 2) return points.slice();
  const out: TrackPoint[] = [points[0]];
  let next = points[0].t + step;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    while (b.t >= next) {
      const f = b.t === a.t ? 0 : (next - a.t) / (b.t - a.t);
      out.push({ t: next, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
      next += step;
    }
  }
  return out;
}

export interface MotionFeatures {
  /** Seconds of history the features were computed over. */
  span: number;
  pathLength: number;
  netDisplacement: number;
  /** Net displacement over path length: 1 is a straight line, near 0 is circling. */
  straightness: number;
  /** Radius of gyration of the positions: how spread out the track is. */
  spread: number;
  /** Sign changes in the turn direction per second, counting only real turns. */
  turnFlipsPerSecond: number;
  /** Mean speed in frame widths per second. */
  meanSpeed: number;
}

export function motionFeatures(history: TrackPoint[], seconds: number, aspect = 1): MotionFeatures {
  const pts = resample(windowOf(history, seconds), 0.2);
  const empty: MotionFeatures = {
    span: 0,
    pathLength: 0,
    netDisplacement: 0,
    straightness: 1,
    spread: 0,
    turnFlipsPerSecond: 0,
    meanSpeed: 0,
  };
  if (pts.length < 3) return empty;
  const span = pts[pts.length - 1].t - pts[0].t;
  let path = 0;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < pts.length; i++) {
    mx += pts[i].x;
    my += pts[i].y * aspect;
    if (i > 0) path += Math.hypot(pts[i].x - pts[i - 1].x, (pts[i].y - pts[i - 1].y) * aspect);
  }
  mx /= pts.length;
  my /= pts.length;
  let g = 0;
  for (const p of pts) g += (p.x - mx) ** 2 + (p.y * aspect - my) ** 2;
  const spread = Math.sqrt(g / pts.length);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const net = Math.hypot(last.x - first.x, (last.y - first.y) * aspect);

  // Turn direction from the cross product of successive steps. A drone
  // circling turns one way all the time; an evasive one keeps reversing.
  let flips = 0;
  let prevSign = 0;
  for (let i = 2; i < pts.length; i++) {
    const ax = pts[i - 1].x - pts[i - 2].x;
    const ay = (pts[i - 1].y - pts[i - 2].y) * aspect;
    const bx = pts[i].x - pts[i - 1].x;
    const by = (pts[i].y - pts[i - 1].y) * aspect;
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    if (la < 0.002 || lb < 0.002) continue; // hovering; heading is noise
    const sinTurn = (ax * by - ay * bx) / (la * lb);
    if (Math.abs(sinTurn) < 0.35) continue; // under ~20° per step is a gentle curve
    const sign = Math.sign(sinTurn);
    if (prevSign !== 0 && sign !== prevSign) flips++;
    prevSign = sign;
  }

  return {
    span,
    pathLength: path,
    netDisplacement: net,
    straightness: path > 1e-6 ? net / path : 1,
    spread,
    turnFlipsPerSecond: span > 0 ? flips / span : 0,
    meanSpeed: span > 0 ? path / span : 0,
  };
}

/**
 * Seconds until a straight-line course from `p` at velocity `v` first crosses
 * into the zone, or null if it never does within `horizon` seconds.
 */
export function timeToEnter(p: Point, v: Point, poly: Point[], horizon = 15): number | null {
  if (poly.length < 3 || (v.x === 0 && v.y === 0)) return null;
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j];
    const b = poly[i];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const den = v.x * ey - v.y * ex;
    if (Math.abs(den) < 1e-12) continue;
    // Solve p + v·t = a + e·s for t (time) and s (position along the edge).
    const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den;
    const s = ((a.x - p.x) * v.y - (a.y - p.y) * v.x) / den;
    if (t > 0 && s >= 0 && s <= 1 && t < best) best = t;
  }
  return best <= horizon ? best : null;
}

/** Slope of distance-to-zone over the recent history, in frame widths per second. */
function distanceTrend(history: TrackPoint[], zone: Point[], aspect: number): number {
  const pts = resample(windowOf(history, 1.5), 0.1);
  if (pts.length < 4) return 0;
  const t0 = pts[0].t;
  let st = 0;
  let sd = 0;
  let stt = 0;
  let std = 0;
  for (const p of pts) {
    const t = p.t - t0;
    const d = distanceToZone(p, zone, aspect);
    st += t;
    sd += d;
    stt += t * t;
    std += t * d;
  }
  const n = pts.length;
  const den = n * stt - st * st;
  return den === 0 ? 0 : (n * std - st * sd) / den;
}

export interface AssessInput {
  history: TrackPoint[];
  position: Point;
  velocity: Point;
  zone: Point[];
  /** Number of confirmed objects in the frame right now, this one included. */
  concurrent: number;
  /** Frame height / width. */
  aspect: number;
}

/**
 * Score one track. Each factor is graded 0-100 and the factors are combined
 * as independent pieces of evidence (a noisy-OR), so one strong signal is
 * enough to raise the alarm and several weak ones add up without any single
 * weak one crossing the line on its own.
 */
export function assess(input: AssessInput): ThreatAssessment {
  const { history, position, velocity, zone, concurrent, aspect } = input;
  const reasons: string[] = [];

  const inside = pointInPolygon(position, zone);
  const dist = distanceToZone(position, zone, aspect);
  const age = history.length ? history[history.length - 1].t - history[0].t : 0;
  const m = motionFeatures(history, 8, aspect);
  const settle = clamp01((m.span - 2) / 4); // features mean little in the first seconds
  let hover = 0;
  if (m.span >= 3 && m.spread < 0.02 && m.meanSpeed < 0.03) {
    hover = 55 + 35 * clamp01((m.span - 3) / 5);
  }
  let circling = 0;
  if (m.pathLength > 0.12 && m.straightness < 0.35) {
    circling = 100 * clamp01((0.45 - m.straightness) / 0.4);
  }
  const loiter = Math.max(hover, circling) * settle;
  const erratic = 100 * clamp01(m.turnFlipsPerSecond / 1.2) * settle;
  // An approach needs three things at once: the current course crosses into
  // the zone, the distance has actually been shrinking, and the recent path
  // is close to straight. Passing tangentially or circling nearby is not an
  // approach, however close it comes.
  const trend = distanceTrend(history, zone, aspect);
  const course = motionFeatures(history, 3, aspect);
  const steady = course.span >= 1 && course.straightness > 0.85;
  const eta = inside ? null : timeToEnter(position, velocity, zone);
  // A loitering track sweeps past the zone every lap; that is loitering, not an approach.
  const timeToZone = eta !== null && trend < -0.01 && steady && loiter < 40 ? eta : null;

  let proximity = 0;
  if (inside) {
    proximity = 100;
    reasons.push("Inside the restricted zone");
  } else if (Number.isFinite(dist)) {
    const near = 60 * clamp01(1 - dist / 0.3);
    const approach = timeToZone !== null ? Math.max(0, Math.min(92, 100 - timeToZone * 8)) : 0;
    proximity = Math.max(near, approach);
    if (timeToZone !== null && timeToZone < 10) {
      reasons.push(`Closing on the restricted zone, about ${timeToZone.toFixed(1)} s out`);
    } else if (near >= 30) {
      reasons.push("Close to the restricted zone");
    }
  }

  const nearFactor = Number.isFinite(dist) ? 0.6 + 0.4 * clamp01(1 - dist / 0.4) : 0.6;
  const behaviorScore = Math.max(loiter, erratic) * nearFactor;
  if (loiter >= 40) reasons.push(hover > circling ? "Holding position (hovering)" : "Circling in one area (loitering)");
  if (erratic >= 40) reasons.push("Repeated sharp direction changes (evasive flight)");

  const speed = Math.hypot(velocity.x, velocity.y * aspect);
  const speedScore = 100 * clamp01(speed / 0.5);
  if (speedScore >= 60) reasons.push("Fast-moving");

  const density = 100 * clamp01((concurrent - 1) / 4);
  if (concurrent >= 3) reasons.push(`${concurrent} objects in the air at once`);

  const breakdown: ThreatBreakdown = {
    proximity: Math.round(proximity),
    behavior: Math.round(behaviorScore),
    speed: Math.round(speedScore),
    density: Math.round(density),
  };
  const evidence =
    1 -
    (1 - 0.9 * (proximity / 100)) *
      (1 - 0.6 * (behaviorScore / 100)) *
      (1 - 0.25 * (speedScore / 100)) *
      (1 - 0.3 * (density / 100));
  const score = Math.round(100 * evidence);
  const level = levelFor(score);

  let behavior: Behavior = "TRANSIT";
  if (inside) behavior = "INTRUSION";
  else if (timeToZone !== null && timeToZone < 10 && proximity >= 40) behavior = "APPROACH";
  else if (loiter >= 40 && loiter >= erratic) behavior = hover > circling ? "HOVER" : "LOITERING";
  else if (erratic >= 40) behavior = "ERRATIC";

  if (reasons.length === 0) reasons.push(age < 2 ? "Just acquired, still assessing" : "Steady transit away from the zone");

  return {
    score,
    level,
    verdict: verdictFor(level),
    behavior,
    breakdown,
    insideZone: inside,
    timeToZone,
    reasons,
  };
}

/**
 * Per-track smoothing so a score does not flicker frame to frame. It rises
 * fast and falls slowly, which is the safe direction for an alarm.
 */
export class ThreatSmoother {
  private scores = new Map<number, number>();

  smooth(key: number, raw: ThreatAssessment): ThreatAssessment {
    const prev = this.scores.get(key);
    const next = prev === undefined ? raw.score : raw.score > prev ? prev + (raw.score - prev) * 0.5 : prev + (raw.score - prev) * 0.08;
    // Entering the zone is decisive: never smooth that away.
    const score = Math.round(raw.insideZone ? Math.max(next, raw.score) : next);
    this.scores.set(key, score);
    const level = levelFor(score);
    return { ...raw, score, level, verdict: verdictFor(level) };
  }

  forget(key: number): void {
    this.scores.delete(key);
  }

  clear(): void {
    this.scores.clear();
  }
}
